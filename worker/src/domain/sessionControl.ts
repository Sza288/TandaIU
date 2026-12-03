import type { WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type {
  FirestoreClient,
  FirestoreData,
  FirestoreTransactionClient,
} from '../firestore/restClient.js';
import {
  buildOutboxDocument,
  buildSessionOpenedNotificationSpec,
  buildSessionRescheduledNotificationSpec,
  deliverNotificationOutboxEntry,
  OUTBOX_COLLECTION,
  type FcmSender,
} from '../notifications/fcm.js';
import { canManageSessionInTransaction, createActor } from './access.js';

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function readSessionId(data: unknown): string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const sessionId = typeof (data as Record<string, unknown>).sessionId === 'string'
    ? String((data as Record<string, unknown>).sessionId).trim()
    : '';
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    throw new ApiError('invalid-argument', 'Identitas sesi tidak valid.');
  }
  return sessionId;
}

function valueToMillis(value: unknown): number | null {
  if (value instanceof FirestoreTimestamp) {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

async function authorizeSession(
  tx: FirestoreTransactionClient,
  uid: string,
  claims: Record<string, unknown> | undefined,
  sessionId: string,
): Promise<FirestoreData> {
  const [profileSnapshot, sessionSnapshot] = await Promise.all([
    tx.get(`users/${uid}`),
    tx.get(`sessions/${sessionId}`),
  ]);
  if (!profileSnapshot.exists) {
    throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
  }
  if (!sessionSnapshot.exists || !sessionSnapshot.data) {
    throw new ApiError('not-found', 'Sesi tidak ditemukan.');
  }
  const actor = createActor(uid, profileSnapshot.data, claims);
  if (!actor) throw new ApiError('permission-denied', 'Peran akun tidak valid.');
  const session = sessionSnapshot.data;
  if (!(await canManageSessionInTransaction(tx, actor, session))) {
    throw new ApiError('permission-denied', 'Anda tidak memiliki kewenangan terhadap sesi ini.');
  }
  return session;
}

export type SessionControlAuth = {
  uid: string;
  claims?: Record<string, unknown>;
};

export async function handleOpenSession(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  deps: {
    db: FirestoreClient;
    env: WorkerEnv;
    nowMs?: number;
    fetchImpl?: typeof fetch;
    fcmSender?: FcmSender;
  },
): Promise<{ ok: true }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const sessionId = readSessionId(rawData);
  const nowMs = deps.nowMs ?? Date.now();
  const { db, env } = deps;

  const openedSession = await db.runTransaction(async (tx) => {
    const session = await authorizeSession(tx, auth.uid, auth.claims, sessionId);
    if (session.status === 'dibuka') {
      throw new ApiError('failed-precondition', 'Sesi sudah dibuka.');
    }
    if (session.status !== 'terjadwal') {
      throw new ApiError(
        'failed-precondition',
        'Sesi yang sudah ditutup atau dibatalkan tidak dapat dibuka kembali.',
      );
    }
    const startsAt = valueToMillis(session.startsAt);
    const endsAt = valueToMillis(session.endsAt);
    if (startsAt === null || endsAt === null || endsAt <= startsAt) {
      throw new ApiError('failed-precondition', 'Waktu sesi praktikum tidak valid.');
    }
    if (nowMs < startsAt) {
      throw new ApiError(
        'failed-precondition',
        'Sesi hanya dapat dibuka saat jam praktikum berlangsung.',
      );
    }
    if (endsAt <= nowMs) {
      throw new ApiError(
        'failed-precondition',
        'Sesi yang waktunya sudah berakhir tidak dapat dibuka.',
      );
    }

    tx.update(`sessions/${sessionId}`, {
      status: 'dibuka',
      ...(session.startsAt instanceof FirestoreTimestamp
        ? {}
        : { startsAt: FirestoreTimestamp.fromMillis(startsAt) }),
      ...(session.endsAt instanceof FirestoreTimestamp
        ? {}
        : { endsAt: FirestoreTimestamp.fromMillis(endsAt) }),
    });
    return session;
  });

  // Menggantikan trigger Cloud Functions `sessionOpened` pada Spark Plan.
  try {
    const classId = typeof openedSession.classId === 'string' ? openedSession.classId.trim() : '';
    if (classId) {
      const enrollments = await db.query('enrollments', [
        { field: 'classId', op: '==', value: classId },
      ]);
      const uids = enrollments
        .map((doc) => (typeof doc.data?.praktikanId === 'string' ? doc.data.praktikanId.trim() : ''))
        .filter(Boolean);
      if (uids.length > 0) {
        const spec = buildSessionOpenedNotificationSpec({
          sessionId,
          practicumName: openedSession.practicumName,
          courseId: openedSession.courseId,
          className: openedSession.className,
        });
        const outboxPath = `${OUTBOX_COLLECTION}/${spec.outboxId}`;
        const existing = await db.getDoc(outboxPath);
        if (!existing.exists) {
          await db.setDoc(
            outboxPath,
            buildOutboxDocument({
              type: 'session_opened',
              uids,
              title: spec.title,
              body: spec.body,
              data: spec.data,
              now: FirestoreTimestamp.now(),
            }),
            { createOnly: true },
          );
        }
        await deliverNotificationOutboxEntry(db, spec.outboxId, env, {
          fetchImpl: deps.fetchImpl,
          senderOverride: deps.fcmSender,
        });
      }
    }
  } catch {
    // Kegagalan notifikasi tidak boleh membatalkan pembukaan sesi.
  }

  return { ok: true };
}

const ALLOWED_RESCHEDULE_FIELDS = new Set(['startsAt', 'endsAt', 'laboratoryId']);

export async function handleNotifySessionRescheduled(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  deps: {
    db: FirestoreClient;
    env: WorkerEnv;
    fetchImpl?: typeof fetch;
    fcmSender?: FcmSender;
  },
): Promise<{ ok: true; notifiedCount: number }> {
  if (!auth?.uid) {
    throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  }
  const sessionId = readSessionId(rawData);
  const rawFields =
    typeof rawData === 'object' && rawData !== null && 'changedFields' in rawData
      ? (rawData as { changedFields?: unknown }).changedFields
      : undefined;
  const changedFields = Array.isArray(rawFields)
    ? rawFields
        .filter((item): item is string => typeof item === 'string' && ALLOWED_RESCHEDULE_FIELDS.has(item))
    : [];

  const { db, env } = deps;
  const session = await db.runTransaction(async (tx) => {
    const [profileSnapshot, sessionSnapshot] = await Promise.all([
      tx.get(`users/${auth.uid}`),
      tx.get(`sessions/${sessionId}`),
    ]);
    if (!profileSnapshot.exists || !profileSnapshot.data) {
      throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
    }
    if (!sessionSnapshot.exists || !sessionSnapshot.data) {
      throw new ApiError('not-found', 'Sesi tidak ditemukan.');
    }
    const actor = createActor(auth.uid, profileSnapshot.data, auth.claims);
    const isActiveAslab = actor?.role === 'aslab' && profileSnapshot.data.active !== false;
    const allowed = Boolean(
      actor && (isActiveAslab || (await canManageSessionInTransaction(tx, actor, sessionSnapshot.data))),
    );
    if (!allowed) {
      throw new ApiError('permission-denied', 'Akun tidak berwenang mengirim notifikasi sesi ini.');
    }
    if (sessionSnapshot.data.status !== 'terjadwal') {
      throw new ApiError('failed-precondition', 'Notifikasi pindah sesi hanya berlaku untuk sesi terjadwal.');
    }
    return sessionSnapshot.data;
  });

  const classId = typeof session.classId === 'string' ? session.classId.trim() : '';
  if (!classId) {
    return { ok: true, notifiedCount: 0 };
  }

  const enrollments = await db.query('enrollments', [
    { field: 'classId', op: '==', value: classId },
  ]);
  const uids = [...new Set(
    enrollments
      .filter((doc) => doc.data?.active !== false)
      .map((doc) => (typeof doc.data?.praktikanId === 'string' ? doc.data.praktikanId.trim() : ''))
      .filter(Boolean),
  )];
  if (uids.length === 0) {
    return { ok: true, notifiedCount: 0 };
  }

  const startsAtMs = valueToMillis(session.startsAt) ?? 0;
  const endsAtMs = valueToMillis(session.endsAt) ?? 0;
  const labId = typeof session.laboratoryId === 'string' ? session.laboratoryId.trim() : '';
  const revisionKey = `${startsAtMs}_${endsAtMs}_${labId || 'nolab'}`;
  const spec = buildSessionRescheduledNotificationSpec({
    sessionId,
    scheduleId: session.scheduleId,
    practicumName: session.practicumName,
    courseId: session.courseId,
    className: session.className,
    changedFields,
    revisionKey,
  });

  const outboxPath = `${OUTBOX_COLLECTION}/${spec.outboxId}`;
  const existing = await db.getDoc(outboxPath);
  if (!existing.exists) {
    await db.setDoc(
      outboxPath,
      buildOutboxDocument({
        type: 'schedule_changed',
        uids,
        title: spec.title,
        body: spec.body,
        data: spec.data,
        now: FirestoreTimestamp.now(),
      }),
      { createOnly: true },
    );
  }
  await deliverNotificationOutboxEntry(db, spec.outboxId, env, {
    fetchImpl: deps.fetchImpl,
    senderOverride: deps.fcmSender,
  });

  return { ok: true, notifiedCount: uids.length };
}

export async function handleCloseSession(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: FirestoreClient,
): Promise<{ ok: true }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const sessionId = readSessionId(rawData);

  await db.runTransaction(async (tx) => {
    const session = await authorizeSession(tx, auth.uid, auth.claims, sessionId);
    if (session.status !== 'dibuka') {
      throw new ApiError('failed-precondition', 'Hanya sesi yang sedang dibuka yang dapat ditutup.');
    }

    const qrPath = `attendanceQrTokens/${sessionId}`;
    const qrSnapshot = await tx.get(qrPath);
    tx.update(`sessions/${sessionId}`, { status: 'ditutup' });
    if (qrSnapshot.exists && qrSnapshot.data?.revokedAt == null) {
      tx.update(qrPath, {
        revokedAt: FirestoreTimestamp.now(),
        revokedBy: auth.uid,
      });
    }
  });

  return { ok: true };
}

const ATTENDANCE_QR_PREFIX = 'TANDAIU-ATTENDANCE:1:';
const ATTENDANCE_QR_TTL_MS = 2 * 60 * 1000;

function generateQrToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function handleIssueAttendanceQr(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: FirestoreClient,
  nowMs: number = Date.now(),
): Promise<{ ok: true; qrPayload: string; expiresAt: string }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const sessionId = readSessionId(rawData);
  const token = generateQrToken();
  const expiresAt = FirestoreTimestamp.fromMillis(nowMs + ATTENDANCE_QR_TTL_MS);
  const issuedAt = FirestoreTimestamp.fromMillis(nowMs);

  await db.runTransaction(async (tx) => {
    const session = await authorizeSession(tx, auth.uid, auth.claims, sessionId);
    if (session.status !== 'dibuka') {
      throw new ApiError('failed-precondition', 'QR hanya dapat diterbitkan ketika sesi dibuka.');
    }
    tx.set(`attendanceQrTokens/${sessionId}`, {
      sessionId,
      token,
      issuedBy: auth.uid,
      issuedAt,
      expiresAt,
      revokedAt: null,
      revokedBy: null,
    });
  });

  return {
    ok: true,
    qrPayload: `${ATTENDANCE_QR_PREFIX}${token}`,
    expiresAt: new Date(nowMs + ATTENDANCE_QR_TTL_MS).toISOString(),
  };
}

export async function handleRevokeAttendanceQr(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: FirestoreClient,
  nowMs: number = Date.now(),
): Promise<{ ok: true; revoked: boolean }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const sessionId = readSessionId(rawData);
  const now = FirestoreTimestamp.fromMillis(nowMs);

  return db.runTransaction(async (tx) => {
    await authorizeSession(tx, auth.uid, auth.claims, sessionId);
    const qrSnapshot = await tx.get(`attendanceQrTokens/${sessionId}`);
    if (!qrSnapshot.exists || !qrSnapshot.data || qrSnapshot.data.revokedAt != null) {
      return { ok: true as const, revoked: false };
    }
    tx.update(`attendanceQrTokens/${sessionId}`, {
      revokedAt: now,
      revokedBy: auth.uid,
    });
    return { ok: true as const, revoked: true };
  });
}

export async function handleCancelAttendance(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: FirestoreClient,
  nowMs: number = Date.now(),
): Promise<{ ok: true }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  if (typeof rawData !== 'object' || rawData === null || Array.isArray(rawData)) {
    throw new ApiError('invalid-argument', 'Data pembatalan tidak valid.');
  }
  const obj = rawData as Record<string, unknown>;
  const sessionId = readSessionId(rawData);
  const attendanceId = typeof obj.attendanceId === 'string' ? obj.attendanceId.trim() : '';
  if (!attendanceId || attendanceId.includes('/')) {
    throw new ApiError('invalid-argument', 'Data pembatalan tidak lengkap.');
  }
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  if (reason.length > 300) {
    throw new ApiError('invalid-argument', 'Alasan pembatalan maksimal 300 karakter.');
  }
  const now = FirestoreTimestamp.fromMillis(nowMs);

  await db.runTransaction(async (tx) => {
    await authorizeSession(tx, auth.uid, auth.claims, sessionId);
    const attendanceSnapshot = await tx.get(`attendances/${attendanceId}`);
    if (!attendanceSnapshot.exists || !attendanceSnapshot.data) {
      throw new ApiError('not-found', 'Data presensi tidak ditemukan.');
    }
    const attendance = attendanceSnapshot.data;
    if (attendance.sessionId !== sessionId) {
      throw new ApiError('failed-precondition', 'Presensi tidak termasuk dalam sesi ini.');
    }
    if (attendance.status !== 'hadir') {
      throw new ApiError('failed-precondition', 'Hanya presensi berhasil yang dapat dibatalkan.');
    }
    tx.update(`attendances/${attendanceId}`, {
      status: 'dibatalkan',
      cancelledAt: now,
      cancelledBy: auth.uid,
      cancelReason: reason || null,
    });
  });

  return { ok: true };
}
