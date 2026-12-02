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
