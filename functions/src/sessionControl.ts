import {
  FieldValue,
  Timestamp,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore } from './admin.js';
import { canManageSessionInTransaction, createActor } from './payments/access.js';

const REGION = 'us-central1';
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function reject(
  code: 'unauthenticated' | 'invalid-argument' | 'permission-denied' | 'not-found' | 'failed-precondition',
  message: string,
): never {
  throw new HttpsError(code, message);
}

function readSessionId(data: unknown): string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    reject('invalid-argument', 'Data permintaan tidak valid.');
  }
  const sessionId = typeof (data as Record<string, unknown>).sessionId === 'string'
    ? String((data as Record<string, unknown>).sessionId).trim()
    : '';
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    reject('invalid-argument', 'Identitas sesi tidak valid.');
  }
  return sessionId;
}

function valueToMillis(value: unknown): number | null {
  if (value instanceof Timestamp) {
    const millis = value.toMillis();
    return Number.isFinite(millis) ? millis : null;
  }
  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof value === 'string') {
    const millis = Date.parse(value);
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const toMillis = (value as { toMillis?: unknown }).toMillis;
    if (typeof toMillis === 'function') {
      const millis = toMillis.call(value);
      return typeof millis === 'number' && Number.isFinite(millis) ? millis : null;
    }
  }
  return null;
}

async function authorizeSession(
  transaction: Transaction,
  db: Firestore,
  uid: string,
  token: Record<string, unknown> | undefined,
  sessionId: string,
) {
  const [profileSnapshot, sessionSnapshot] = await Promise.all([
    transaction.get(db.doc(`users/${uid}`)),
    transaction.get(db.doc(`sessions/${sessionId}`)),
  ]);
  if (!profileSnapshot.exists) reject('permission-denied', 'Profil pengguna tidak ditemukan.');
  if (!sessionSnapshot.exists) reject('not-found', 'Sesi tidak ditemukan.');
  const actor = createActor(uid, profileSnapshot.data(), token);
  if (!actor) reject('permission-denied', 'Peran akun tidak valid.');
  const session = sessionSnapshot.data() ?? {};
  if (!(await canManageSessionInTransaction(transaction, db, actor, session))) {
    reject('permission-denied', 'Anda tidak memiliki kewenangan terhadap sesi ini.');
  }
  return session;
}

export type SessionControlAuth = {
  uid: string;
  token?: Record<string, unknown>;
};

export async function handleOpenSession(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: Firestore,
  nowMs = Date.now(),
): Promise<{ ok: true }> {
  if (!auth) reject('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  const sessionId = readSessionId(rawData);

  await db.runTransaction(async (transaction) => {
    const session = await authorizeSession(
      transaction,
      db,
      uid,
      auth.token,
      sessionId,
    );
    if (session.status === 'dibuka') {
      reject('failed-precondition', 'Sesi sudah dibuka.');
    }
    if (session.status !== 'terjadwal') {
      reject('failed-precondition', 'Sesi yang sudah ditutup atau dibatalkan tidak dapat dibuka kembali.');
    }
    const startsAt = valueToMillis(session.startsAt);
    const endsAt = valueToMillis(session.endsAt);
    if (startsAt === null || endsAt === null || endsAt <= startsAt) {
      reject('failed-precondition', 'Waktu sesi praktikum tidak valid.');
    }
    if (nowMs < startsAt) {
      reject('failed-precondition', 'Sesi hanya dapat dibuka saat jam praktikum berlangsung.');
    }
    if (endsAt <= nowMs) {
      reject('failed-precondition', 'Sesi yang waktunya sudah berakhir tidak dapat dibuka.');
    }

    transaction.update(db.doc(`sessions/${sessionId}`), {
      status: 'dibuka',
      ...(session.startsAt instanceof Timestamp ? {} : { startsAt: Timestamp.fromMillis(startsAt) }),
      ...(session.endsAt instanceof Timestamp ? {} : { endsAt: Timestamp.fromMillis(endsAt) }),
    });
  });

  return { ok: true };
}

export async function handleCloseSession(
  auth: SessionControlAuth | undefined,
  rawData: unknown,
  db: Firestore,
): Promise<{ ok: true }> {
  if (!auth) reject('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  const sessionId = readSessionId(rawData);

  await db.runTransaction(async (transaction) => {
    const session = await authorizeSession(
      transaction,
      db,
      uid,
      auth.token,
      sessionId,
    );
    if (session.status !== 'dibuka') {
      reject('failed-precondition', 'Hanya sesi yang sedang dibuka yang dapat ditutup.');
    }

    const qrRef = db.doc(`attendanceQrTokens/${sessionId}`);
    const qrSnapshot = await transaction.get(qrRef);
    transaction.update(db.doc(`sessions/${sessionId}`), { status: 'ditutup' });
    if (qrSnapshot.exists && qrSnapshot.data()?.revokedAt == null) {
      transaction.update(qrRef, {
        revokedAt: FieldValue.serverTimestamp(),
        revokedBy: uid,
      });
    }
  });

  return { ok: true };
}

/**
 * Membuka sesi: `terjadwal` -> `dibuka`.
 * Hanya Asprak yang ditugaskan (atau asisten legacy pemilik sesi) yang boleh.
 */
export const openSession = onCall({ region: REGION }, async (request) => handleOpenSession(
  request.auth
    ? {
      uid: request.auth.uid,
      token: request.auth.token as Record<string, unknown> | undefined,
    }
    : undefined,
  request.data,
  getAdminFirestore(),
));

/**
 * Menutup sesi: `dibuka` -> `ditutup`. Token QR aktif dicabut agar
 * check-in baru langsung ditolak.
 */
export const closeSession = onCall({ region: REGION }, async (request) => handleCloseSession(
  request.auth
    ? {
      uid: request.auth.uid,
      token: request.auth.token as Record<string, unknown> | undefined,
    }
    : undefined,
  request.data,
  getAdminFirestore(),
));
