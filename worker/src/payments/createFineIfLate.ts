import type { WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient, FirestoreTransactionClient } from '../firestore/restClient.js';
import {
  buildFineCreatedNotificationSpec,
  buildOutboxDocument,
  deliverNotificationOutboxEntry,
  OUTBOX_COLLECTION,
  type FcmSender,
} from '../notifications/fcm.js';
import { canManageSessionInTransaction, createActor } from '../domain/access.js';
import { randomFirestoreId } from '../utils/base64.js';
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

export type CreateFineAuth = {
  uid: string;
  claims?: Record<string, unknown>;
};

export type CreateFineDeps = {
  db: FirestoreClient;
  env: WorkerEnv;
  fetchImpl?: typeof fetch;
  fcmSender?: FcmSender;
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
  if (value instanceof FirestoreTimestamp) {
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

function readGracePeriodMinutes(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  return 0;
}

/**
 * Menghitung status keterlambatan sesuai S4-SRS-18 & Aturan Bisnis 2–3:
 * - Presensi sebelum/tepat pada `startsAt + gracePeriodMinutes` = `tepat_waktu`.
 * - Presensi setelah batas grace (`attendedAt > graceDeadlineAt`) = `terlambat`.
 * - Bila `existingGraceDeadlineMs` sudah tersimpan di attendance, nilai lama
 *   dipertahankan agar perubahan `gracePeriodMinutes` di masa depan tidak
 *   mengubah presensi lama (S4-AT-07/19).
 */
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
  const safeGrace = Number.isSafeInteger(input.gracePeriodMinutes) && input.gracePeriodMinutes >= 0
    ? input.gracePeriodMinutes
    : 0;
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

export async function createFineIfLateInTransaction(
  tx: FirestoreTransactionClient,
  input: {
    sessionId: string;
    uid: string;
    actorUid: string;
    actorRole: string;
    configuredAmountIdr: number | null;
    now?: FirestoreTimestamp;
  },
): Promise<{
  response: CreateFineIfLateResponse;
  notificationOutboxId: string | null;
}> {
  const { sessionId, uid, actorUid, actorRole, configuredAmountIdr } = input;
  const attendanceId = `${sessionId}_${uid}`;
  const fineId = attendanceId;
  const attendancePath = `attendances/${attendanceId}`;
  const sessionPath = `sessions/${sessionId}`;
  const permitPath = `permits/${attendanceId}`;
  const finePath = `fines/${fineId}`;

  const [attendanceSnap, sessionSnap, permitSnap, fineSnap] = await Promise.all([
    tx.get(attendancePath),
    tx.get(sessionPath),
    tx.get(permitPath),
    tx.get(finePath),
  ]);

  // Aturan SRS: Tidak ada denda otomatis hanya karena tidak hadir (tanpa attendance).
  if (!attendanceSnap.exists || !attendanceSnap.data) {
    throw new ApiError('not-found', 'Data presensi tidak ditemukan.');
  }
  if (!sessionSnap.exists || !sessionSnap.data) {
    throw new ApiError('not-found', 'Data sesi praktikum tidak ditemukan.');
  }

  const attendance = attendanceSnap.data;
  const session = sessionSnap.data;
  const permit = permitSnap.exists ? permitSnap.data : null;
  const existingFine = fineSnap.exists ? fineSnap.data : null;

  if (attendance.sessionId !== sessionId || attendance.praktikanId !== uid) {
    throw new ApiError('failed-precondition', 'Relasi data presensi tidak konsisten.');
  }

  const startsAtMs = readTimestampMillis(session.startsAt);
  const attendedAtMs = readTimestampMillis(attendance.attendedAt);
  if (startsAtMs === null || attendedAtMs === null) {
    throw new ApiError('failed-precondition', 'Timestamp sesi atau presensi tidak valid.');
  }

  let gracePeriodMinutes = 0;
  const existingGraceDeadlineMs = readTimestampMillis(attendance.graceDeadlineAt);
  if (existingGraceDeadlineMs === null) {
    const labId = typeof session.laboratoryId === 'string' ? session.laboratoryId.trim() : '';
    if (labId) {
      const labSnap = await tx.get(`laboratories/${labId}`);
      if (labSnap.exists && labSnap.data) {
        gracePeriodMinutes = readGracePeriodMinutes(labSnap.data.gracePeriodMinutes);
      }
    }
  }

  const lateness = evaluateAttendanceLateness({
    startsAtMs,
    attendedAtMs,
    gracePeriodMinutes,
    existingGraceDeadlineMs,
  });

  const existingFineStatus = existingFine && isFineStatus(existingFine.status)
    ? existingFine.status
    : null;
  const existingFineAmount = typeof existingFine?.amount === 'number'
    ? existingFine.amount
    : null;

  // S4-SRS-19 & S4-SRS-20 (Aturan Bisnis 6, 7, 23):
  // Jika izin disetujui (`permits.status === 'approved'`) atau attendance berstatus `izin`,
  // tagihan keterlambatan TIDAK boleh dibuat.
  if (attendance.status === 'izin' || permit?.status === 'approved') {
    return {
      notificationOutboxId: null,
      response: {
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
      },
    };
  }

  // Presensi yang dibatalkan tidak membuat denda baru.
  if (attendance.status !== 'hadir') {
    return {
      notificationOutboxId: null,
      response: {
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
      },
    };
  }

  // Simpan `lateStatus`, `graceDeadlineAt`, dan `lateMinutes` pada attendance sekali saja (immutability S4-SRS-18).
  if (
    attendance.lateStatus !== lateness.lateStatus
    || !attendance.graceDeadlineAt
    || attendance.lateMinutes !== lateness.lateMinutes
  ) {
    tx.update(attendancePath, {
      lateStatus: lateness.lateStatus,
      graceDeadlineAt: lateness.graceDeadlineAt,
      lateMinutes: lateness.lateMinutes,
    });
  }

  // Tepat waktu (<= startsAt + gracePeriodMinutes): TIDAK ada denda.
  if (lateness.lateStatus === 'tepat_waktu') {
    return {
      notificationOutboxId: null,
      response: {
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
      },
    };
  }

  // Idempotensi S4-SRS-19 & Aturan Bisnis 8, 21:
  // Jika dokumen fines/{sessionId}_{uid} sudah ada, JANGAN membuat dokumen kedua
  // dan JANGAN mengubah status denda.
  if (existingFine) {
    return {
      notificationOutboxId: null,
      response: {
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
      },
    };
  }

  // K-02 Guard: Jangan mengarang nominal asumsi jika keputusan K-02 belum ditetapkan.
  if (configuredAmountIdr === null) {
    return {
      notificationOutboxId: null,
      response: {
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
      },
    };
  }

  const now = input.now ?? FirestoreTimestamp.now();
  const reason = `Keterlambatan presensi ${lateness.lateMinutes} menit melewati batas toleransi.`;
  tx.set(finePath, {
    uid,
    sessionId,
    attendanceId,
    amount: configuredAmountIdr,
    currency: 'IDR',
    status: 'unpaid',
    reason,
    graceDeadlineAt: lateness.graceDeadlineAt,
    lateMinutes: lateness.lateMinutes,
    createdAt: now,
    updatedAt: now,
  });

  tx.set(`paymentAuditLogs/${randomFirestoreId()}`, {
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

  const notifSpec = buildFineCreatedNotificationSpec({
    fineId,
    sessionId,
    amount: configuredAmountIdr,
    practicumName: typeof session.practicumName === 'string' ? session.practicumName : undefined,
  });
  const outboxDoc = buildOutboxDocument({
    type: 'fine_created',
    uids: [uid],
    title: notifSpec.title,
    body: notifSpec.body,
    data: notifSpec.data,
    now,
  });
  tx.set(`${OUTBOX_COLLECTION}/${notifSpec.outboxId}`, outboxDoc);

  return {
    notificationOutboxId: notifSpec.outboxId,
    response: {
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
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Endpoint backend `createFineIfLate` (`POST /api/fines/evaluate-late`):
 * - Hanya menerima `{ sessionId, uid? }`; nominal, status, dan waktu keterlambatan
 *   SELALU dihitung dari dokumen otoritatif Firestore & konfigurasi backend (K-02).
 * - Praktikan hanya boleh memicu evaluasi untuk presensi miliknya sendiri.
 */
export async function handleCreateFineIfLate(
  auth: CreateFineAuth | undefined,
  rawData: unknown,
  deps: CreateFineDeps,
): Promise<CreateFineIfLateResponse> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  if (!isRecord(rawData)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }

  const sessionId = typeof rawData.sessionId === 'string' ? rawData.sessionId.trim() : '';
  if (!ID_PATTERN.test(sessionId)) {
    throw new ApiError('invalid-argument', 'Identitas sesi tidak valid.');
  }
  const requestedUid = typeof rawData.uid === 'string' && rawData.uid.trim()
    ? rawData.uid.trim()
    : auth.uid;
  if (!ID_PATTERN.test(requestedUid)) {
    throw new ApiError('invalid-argument', 'Identitas praktikan tidak valid.');
  }

  const { db, env } = deps;
  const configuredAmountIdr = parseConfiguredLateFineAmount(env.LATE_FINE_AMOUNT_IDR);

  const txResult = await db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(`users/${auth.uid}`);
    if (!profileSnap.exists || !profileSnap.data) {
      throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
    }
    const role = profileSnap.data.role;
    if (role === 'praktikan') {
      if (requestedUid !== auth.uid) {
        throw new ApiError(
          'permission-denied',
          'Praktikan hanya dapat mengevaluasi presensi miliknya sendiri.',
        );
      }
    } else {
      const actor = createActor(auth.uid, profileSnap.data, auth.claims);
      if (!actor) {
        throw new ApiError('permission-denied', 'Peran akun tidak valid.');
      }
      if (actor.role !== 'aslab') {
        const sessionSnap = await tx.get(`sessions/${sessionId}`);
        if (!sessionSnap.exists || !sessionSnap.data) {
          throw new ApiError('not-found', 'Data sesi praktikum tidak ditemukan.');
        }
        const allowed = await canManageSessionInTransaction(tx, actor, sessionSnap.data);
        if (!allowed) {
          throw new ApiError('permission-denied', 'Anda tidak memiliki kewenangan pada sesi ini.');
        }
      }
    }

    return createFineIfLateInTransaction(tx, {
      sessionId,
      uid: requestedUid,
      actorUid: auth.uid,
      actorRole: typeof role === 'string' ? role : 'system',
      configuredAmountIdr,
    });
  });

  if (txResult.notificationOutboxId) {
    try {
      await deliverNotificationOutboxEntry(db, txResult.notificationOutboxId, env, {
        fetchImpl: deps.fetchImpl,
        senderOverride: deps.fcmSender,
      });
    } catch {
      // Kegagalan notifikasi tidak mengubah status tagihan (S4-SRS-26).
    }
  }

  return txResult.response;
}
