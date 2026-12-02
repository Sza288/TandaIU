import {
  Timestamp,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore } from '../admin.js';
import { canManageSessionInTransaction, createActor } from './access.js';
import { isFineStatus, type FineStatus } from './types.js';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export type LateStatus = 'tepat_waktu' | 'terlambat';

export type CreateFineSkipReason =
  | 'ON_TIME'
  | 'PERMIT_APPROVED'
  | 'ATTENDANCE_NOT_PRESENT'
  | 'ALREADY_EXISTS'
  | 'FINE_AMOUNT_NOT_CONFIGURED_K02';

export type CreateFineIfLateResponse = {
  ok: true;
  sessionId: string;
  uid: string;
  attendanceId: string;
  lateStatus: LateStatus;
  graceDeadlineAt: string;
  lateMinutes: number;
  fineCreated: boolean;
  fineId: string | null;
  fineStatus: FineStatus | null;
  amount: number | null;
  currency: 'IDR';
  alreadyExists: boolean;
  skippedReason: CreateFineSkipReason | null;
};

/**
 * Mem-parse konfigurasi nominal denda keterlambatan (K-02).
 * Mengembalikan `null` bila belum dikonfigurasi (TIDAK ADA nominal asumsi default).
 */
export function parseConfiguredLateFineAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function readTimestampMillis(value: unknown): number | null {
  if (value instanceof Timestamp) {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function readGracePeriodMinutes(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  return 0;
}

export function evaluateAttendanceLateness(input: {
  startsAtMs: number;
  attendedAtMs: number;
  gracePeriodMinutes: number;
  existingGraceDeadlineMs?: number | null;
}): {
  lateStatus: LateStatus;
  graceDeadlineMs: number;
  graceDeadlineAt: string;
  lateMinutes: number;
} {
  const safeGrace = readGracePeriodMinutes(input.gracePeriodMinutes);
  const graceDeadlineMs =
    typeof input.existingGraceDeadlineMs === 'number' && Number.isFinite(input.existingGraceDeadlineMs)
      ? input.existingGraceDeadlineMs
      : input.startsAtMs + safeGrace * 60_000;
  const graceDeadlineAt = new Date(graceDeadlineMs).toISOString();

  if (input.attendedAtMs <= graceDeadlineMs) {
    return {
      lateStatus: 'tepat_waktu',
      graceDeadlineMs,
      graceDeadlineAt,
      lateMinutes: 0,
    };
  }

  const lateMinutes = Math.max(1, Math.ceil((input.attendedAtMs - graceDeadlineMs) / 60_000));
  return {
    lateStatus: 'terlambat',
    graceDeadlineMs,
    graceDeadlineAt,
    lateMinutes,
  };
}

/**
 * Membuat denda keterlambatan secara atomik & idempoten di dalam transaksi Firestore
 * sesuai S4-SRS-18, S4-SRS-19, dan Aturan Bisnis 7, 8, 19, 21, 23.
 *
 * - Dapat dipanggil langsung dari transaksi check-in (dengan `inlineAttendance`)
 *   maupun secara mandiri melalui callable `createFineIfLate`.
 * - Tidak pernah membuat denda untuk ketidakhadiran (tanpa attendance).
 * - Tidak pernah membuat denda bila izin sudah `approved` atau attendance `izin`.
 * - Tidak pernah menimpa atau membuat denda ganda bila `fines/{sessionId}_{uid}` sudah ada.
 * - Tidak mengaktifkan nominal asumsi bila K-02 (`configuredAmountIdr`) belum ditetapkan.
 */
export async function createFineIfLateInTransaction(
  db: Firestore,
  transaction: Transaction,
  input: {
    sessionId: string;
    uid: string;
    actorUid: string;
    actorRole: string;
    configuredAmountIdr: number | null;
    now?: Timestamp;
    inlineAttendance?: {
      startsAtMs: number;
      attendedAtMs: number;
      gracePeriodMinutes: number;
      status: 'hadir' | 'izin' | 'dibatalkan';
      existingGraceDeadlineMs?: number | null;
    };
  },
): Promise<CreateFineIfLateResponse> {
  const { sessionId, uid, actorUid, actorRole, configuredAmountIdr } = input;
  const attendanceId = `${sessionId}_${uid}`;
  const fineId = attendanceId;
  const attendanceRef = db.doc(`attendances/${attendanceId}`);
  const permitRef = db.doc(`permits/${attendanceId}`);
  const fineRef = db.doc(`fines/${fineId}`);

  const [permitSnap, fineSnap] = await Promise.all([
    transaction.get(permitRef),
    transaction.get(fineRef),
  ]);

  let startsAtMs: number;
  let attendedAtMs: number;
  let gracePeriodMinutes: number;
  let attendanceStatus: string;
  let existingGraceDeadlineMs: number | null = null;
  let existingLateStatus: unknown = undefined;
  let existingLateMinutes: unknown = undefined;
  let hasStoredGraceDeadline = false;

  if (input.inlineAttendance) {
    startsAtMs = input.inlineAttendance.startsAtMs;
    attendedAtMs = input.inlineAttendance.attendedAtMs;
    gracePeriodMinutes = input.inlineAttendance.gracePeriodMinutes;
    attendanceStatus = input.inlineAttendance.status;
    existingGraceDeadlineMs = input.inlineAttendance.existingGraceDeadlineMs ?? null;
  } else {
    const [attendanceSnap, sessionSnap] = await Promise.all([
      transaction.get(attendanceRef),
      transaction.get(db.doc(`sessions/${sessionId}`)),
    ]);
    if (!attendanceSnap.exists) {
      throw new HttpsError('not-found', 'Data presensi tidak ditemukan.');
    }
    if (!sessionSnap.exists) {
      throw new HttpsError('not-found', 'Data sesi praktikum tidak ditemukan.');
    }
    const attendance = attendanceSnap.data() ?? {};
    const session = sessionSnap.data() ?? {};
    if (attendance.sessionId !== sessionId || attendance.praktikanId !== uid) {
      throw new HttpsError('failed-precondition', 'Relasi data presensi tidak konsisten.');
    }
    const sMs = readTimestampMillis(session.startsAt);
    const aMs = readTimestampMillis(attendance.attendedAt);
    if (sMs === null || aMs === null) {
      throw new HttpsError('failed-precondition', 'Timestamp sesi atau presensi tidak valid.');
    }
    startsAtMs = sMs;
    attendedAtMs = aMs;
    attendanceStatus = typeof attendance.status === 'string' ? attendance.status : 'hadir';
    existingGraceDeadlineMs = readTimestampMillis(attendance.graceDeadlineAt);
    existingLateStatus = attendance.lateStatus;
    existingLateMinutes = attendance.lateMinutes;
    hasStoredGraceDeadline = Boolean(attendance.graceDeadlineAt);
    gracePeriodMinutes = 0;
    if (existingGraceDeadlineMs === null) {
      const labId = typeof session.laboratoryId === 'string' ? session.laboratoryId.trim() : '';
      if (labId) {
        const labSnap = await transaction.get(db.doc(`laboratories/${labId}`));
        if (labSnap.exists) {
          gracePeriodMinutes = readGracePeriodMinutes(labSnap.data()?.gracePeriodMinutes);
        }
      }
    }
  }

  const lateness = evaluateAttendanceLateness({
    startsAtMs,
    attendedAtMs,
    gracePeriodMinutes,
    existingGraceDeadlineMs,
  });

  const shouldUpdateAttendanceMeta = !input.inlineAttendance && (
    existingLateStatus !== lateness.lateStatus
    || !hasStoredGraceDeadline
    || existingLateMinutes !== lateness.lateMinutes
  );

  const permitData = permitSnap.exists ? permitSnap.data() : null;
  const existingFine = fineSnap.exists ? fineSnap.data() : null;
  const existingFineStatus = existingFine && isFineStatus(existingFine.status)
    ? existingFine.status
    : null;
  const existingFineAmount = typeof existingFine?.amount === 'number'
    ? existingFine.amount
    : null;

  if (attendanceStatus === 'izin' || permitData?.status === 'approved') {
    return {
      ok: true,
      sessionId,
      uid,
      attendanceId,
      lateStatus: lateness.lateStatus,
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
      fineCreated: false,
      fineId: existingFine ? fineId : null,
      fineStatus: existingFineStatus,
      amount: existingFineAmount,
      currency: 'IDR',
      alreadyExists: Boolean(existingFine),
      skippedReason: 'PERMIT_APPROVED',
    };
  }

  if (attendanceStatus !== 'hadir') {
    return {
      ok: true,
      sessionId,
      uid,
      attendanceId,
      lateStatus: lateness.lateStatus,
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
      fineCreated: false,
      fineId: existingFine ? fineId : null,
      fineStatus: existingFineStatus,
      amount: existingFineAmount,
      currency: 'IDR',
      alreadyExists: Boolean(existingFine),
      skippedReason: 'ATTENDANCE_NOT_PRESENT',
    };
  }

  if (shouldUpdateAttendanceMeta) {
    transaction.update(attendanceRef, {
      lateStatus: lateness.lateStatus,
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
    });
  }

  if (lateness.lateStatus === 'tepat_waktu') {
    return {
      ok: true,
      sessionId,
      uid,
      attendanceId,
      lateStatus: 'tepat_waktu',
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: 0,
      fineCreated: false,
      fineId: null,
      fineStatus: null,
      amount: null,
      currency: 'IDR',
      alreadyExists: false,
      skippedReason: 'ON_TIME',
    };
  }

  if (existingFine) {
    return {
      ok: true,
      sessionId,
      uid,
      attendanceId,
      lateStatus: 'terlambat',
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
      fineCreated: false,
      fineId,
      fineStatus: existingFineStatus,
      amount: existingFineAmount,
      currency: 'IDR',
      alreadyExists: true,
      skippedReason: 'ALREADY_EXISTS',
    };
  }

  if (configuredAmountIdr === null) {
    return {
      ok: true,
      sessionId,
      uid,
      attendanceId,
      lateStatus: 'terlambat',
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
      fineCreated: false,
      fineId: null,
      fineStatus: null,
      amount: null,
      currency: 'IDR',
      alreadyExists: false,
      skippedReason: 'FINE_AMOUNT_NOT_CONFIGURED_K02',
    };
  }

  const now = input.now ?? Timestamp.now();
  transaction.set(fineRef, {
    uid,
    sessionId,
    attendanceId,
    amount: configuredAmountIdr,
    currency: 'IDR',
    status: 'unpaid',
    reason: `Keterlambatan presensi ${lateness.lateMinutes} menit melewati batas toleransi.`,
    graceDeadlineAt: lateness.graceDeadlineAt,
    lateMinutes: lateness.lateMinutes,
    createdAt: now,
    updatedAt: now,
  });

  transaction.set(db.collection('paymentAuditLogs').doc(), {
    action: 'fine_created',
    actorUid,
    actorRole,
    targetType: 'fine',
    targetId: fineId,
    fineId,
    paymentId: '',
    uid,
    sessionId,
    source: 'attendance',
    gatewayOrderId: '',
    gatewayStatus: '',
    paymentStatusBefore: null,
    paymentStatusAfter: null,
    fineStatusBefore: null,
    fineStatusAfter: 'unpaid',
    duplicate: false,
    reconciliationRequired: false,
    reasonCode: null,
    createdAt: now,
  });

  return {
    ok: true,
    sessionId,
    uid,
    attendanceId,
    lateStatus: 'terlambat',
    graceDeadlineAt: lateness.graceDeadlineAt,
    lateMinutes: lateness.lateMinutes,
    fineCreated: true,
    fineId,
    fineStatus: 'unpaid',
    amount: configuredAmountIdr,
    currency: 'IDR',
    alreadyExists: false,
    skippedReason: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function handleCreateFineIfLate(
  auth: { uid: string; token?: Record<string, unknown> } | undefined,
  rawData: unknown,
  deps: { db?: Firestore; configuredAmountIdr?: number | null } = {},
): Promise<CreateFineIfLateResponse> {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Autentikasi diperlukan.');
  }
  if (!isRecord(rawData)) {
    throw new HttpsError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const sessionId = typeof rawData.sessionId === 'string' ? rawData.sessionId.trim() : '';
  if (!ID_PATTERN.test(sessionId)) {
    throw new HttpsError('invalid-argument', 'Identitas sesi tidak valid.');
  }
  const requestedUid = typeof rawData.uid === 'string' && rawData.uid.trim()
    ? rawData.uid.trim()
    : auth.uid;
  if (!ID_PATTERN.test(requestedUid)) {
    throw new HttpsError('invalid-argument', 'Identitas praktikan tidak valid.');
  }

  const db = deps.db ?? getAdminFirestore();
  const configuredAmountIdr = deps.configuredAmountIdr !== undefined
    ? deps.configuredAmountIdr
    : parseConfiguredLateFineAmount(process.env.LATE_FINE_AMOUNT_IDR);

  return db.runTransaction(async (transaction) => {
    const profileSnap = await transaction.get(db.doc(`users/${auth.uid}`));
    if (!profileSnap.exists) {
      throw new HttpsError('permission-denied', 'Profil pengguna tidak ditemukan.');
    }
    const profileData = profileSnap.data() ?? {};
    if (profileData.role === 'praktikan') {
      if (requestedUid !== auth.uid) {
        throw new HttpsError(
          'permission-denied',
          'Praktikan hanya dapat mengevaluasi presensi miliknya sendiri.',
        );
      }
    } else {
      const actor = createActor(auth.uid, profileData, auth.token);
      if (!actor) {
        throw new HttpsError('permission-denied', 'Peran akun tidak valid.');
      }
      if (actor.role !== 'aslab') {
        const sessionSnap = await transaction.get(db.doc(`sessions/${sessionId}`));
        if (!sessionSnap.exists) {
          throw new HttpsError('not-found', 'Data sesi praktikum tidak ditemukan.');
        }
        const allowed = await canManageSessionInTransaction(transaction, db, actor, sessionSnap.data() ?? {});
        if (!allowed) {
          throw new HttpsError('permission-denied', 'Anda tidak memiliki kewenangan pada sesi ini.');
        }
      }
    }

    return createFineIfLateInTransaction(db, transaction, {
      sessionId,
      uid: requestedUid,
      actorUid: auth.uid,
      actorRole: typeof profileData.role === 'string' ? profileData.role : 'system',
      configuredAmountIdr,
    });
  });
}

export const createFineIfLate = onCall(async (request) => handleCreateFineIfLate(request.auth, request.data));
