import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore } from '../admin.js';
import {
  canManageSessionInTransaction,
  createActor,
  readSessionIdFromPermit,
} from './access.js';
import { cancelFineForApprovedPermitInTransaction } from './fineTransitions.js';
import {
  isFineStatus,
  type FineStatus,
  type PermitDecision,
  type PermitDecisionResponse,
} from './types.js';

const REGION = 'us-central1';
const PERMIT_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function reject(
  code: 'unauthenticated' | 'invalid-argument' | 'permission-denied' | 'not-found' | 'failed-precondition',
  message: string,
): never {
  throw new HttpsError(code, message);
}

function readDecision(data: Record<string, unknown>): PermitDecision {
  const value = data.decision ?? data.status;
  if (value === 'approved' || value === 'rejected') return value;
  reject('invalid-argument', 'Keputusan izin harus approved atau rejected.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ReviewPermitAuth = {
  uid: string;
  token?: Record<string, unknown>;
};

export async function handleReviewPermitDecision(
  auth: ReviewPermitAuth | undefined,
  rawData: unknown,
  db: Firestore,
): Promise<PermitDecisionResponse> {
  if (!auth) reject('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  if (!isRecord(rawData)) reject('invalid-argument', 'Data permintaan tidak valid.');
  const data = rawData;
  const permitId = typeof data.permitId === 'string' ? data.permitId.trim() : '';
  if (!PERMIT_ID_PATTERN.test(permitId)) {
    reject('invalid-argument', 'Identitas izin tidak valid.');
  }
  const decision = readDecision(data);

  return db.runTransaction(async (transaction): Promise<PermitDecisionResponse> => {
    const permitRef = db.doc(`permits/${permitId}`);
    const profileRef = db.doc(`users/${uid}`);
    const [permitSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(permitRef),
      transaction.get(profileRef),
    ]);
    if (!permitSnapshot.exists) reject('not-found', 'Pengajuan izin tidak ditemukan.');
    if (!profileSnapshot.exists) reject('permission-denied', 'Profil pengguna tidak ditemukan.');

    const actor = createActor(uid, profileSnapshot.data(), auth.token);
    if (!actor) reject('permission-denied', 'Peran akun tidak valid.');

    const permit = permitSnapshot.data() ?? {};
    const sessionId = readSessionIdFromPermit(permit);
    if (!sessionId) reject('failed-precondition', 'Izin tidak terhubung dengan sesi.');
    const praktikanId = typeof permit.studentId === 'string' && permit.studentId
      ? permit.studentId
      : typeof permit.praktikanId === 'string' ? permit.praktikanId : '';
    if (!praktikanId) reject('failed-precondition', 'Izin tidak memiliki praktikan.');

    const sessionSnapshot = await transaction.get(db.doc(`sessions/${sessionId}`));
    if (!sessionSnapshot.exists) reject('not-found', 'Sesi izin tidak ditemukan.');
    const session = sessionSnapshot.data() ?? {};
    if (!(await canManageSessionInTransaction(transaction, db, actor, session))) {
      reject('permission-denied', 'Anda tidak memiliki kewenangan terhadap izin ini.');
    }

    const currentStatus = permit.status;
    const alreadyDecided = currentStatus === decision;
    if (currentStatus !== 'pending' && !alreadyDecided) {
      reject('failed-precondition', 'Pengajuan izin ini sudah direview dengan keputusan lain.');
    }

    const now = Timestamp.now();
    const nowIso = now.toDate().toISOString();
    const attendanceId = `${sessionId}_${praktikanId}`;
    const attendanceRef = db.doc(`attendances/${attendanceId}`);
    const attendanceSnapshot = await transaction.get(attendanceRef);

    let attendanceStatus: 'izin' | null = null;
    let nextFineStatus: FineStatus | null = null;
    let cancellation: PermitDecisionResponse['cancellation'] = 'not_found';
    let reconciliationRequired = false;
    let reconciliationReason: string | undefined;

    if (decision === 'approved') {
      // Baca dan evaluasi tagihan dulu sebelum penulisan permit/attendance
      // agar seluruh transaction.get terjadi sebelum transaction.update/set.
      try {
        const outcome = await cancelFineForApprovedPermitInTransaction(
          transaction,
          db,
          sessionId,
          praktikanId,
          {
            actorUid: uid,
            reason: 'Tagihan dibatalkan karena izin disetujui.',
            now,
          },
        );
        nextFineStatus = outcome.fineStatus;
        cancellation = outcome.cancellation;
        reconciliationRequired = outcome.reconciliationRequired;
        reconciliationReason = outcome.reasonCode;
      } catch (error) {
        reject(
          'failed-precondition',
          error instanceof Error ? error.message : 'Status tagihan izin tidak valid.',
        );
      }

      attendanceStatus = 'izin';
      const attendance = attendanceSnapshot.exists ? attendanceSnapshot.data() ?? {} : null;
      const attendanceBase = {
        sessionId,
        praktikanId,
        praktikanName:
          typeof permit.studentName === 'string' && permit.studentName
            ? permit.studentName
            : typeof attendance?.praktikanName === 'string' ? attendance.praktikanName : '',
        attendedAt: typeof attendance?.attendedAt === 'string'
          ? attendance.attendedAt
          : nowIso,
        status: 'izin' as const,
        excuseReason: 'izin-lainnya',
        excusedAt: nowIso,
        excusedBy: uid,
        permitId,
        updatedAt: now,
      };
      if (attendanceSnapshot.exists) {
        transaction.update(attendanceRef, attendanceBase);
      } else {
        transaction.set(attendanceRef, attendanceBase);
      }
    } else {
      const fineRef = db.doc(`fines/${sessionId}_${praktikanId}`);
      const fineSnapshot = await transaction.get(fineRef);
      const fine = fineSnapshot.exists ? fineSnapshot.data() ?? {} : null;
      nextFineStatus = fine && isFineStatus(fine.status) ? fine.status : null;
    }

    if (currentStatus === 'pending') {
      transaction.update(permitRef, {
        status: decision,
        reviewedAt: nowIso,
        reviewedBy: actor.name,
        decidedAt: nowIso,
        decidedBy: uid,
      });
    }

    if (decision === 'approved' && reconciliationRequired) {
      // Catat kebutuhan keputusan pada permit agar admin/PM dapat menindak
      // lanjuti K-04 tanpa mengubah status gateway atau menurunkan paid.
      transaction.update(permitRef, {
        reconciliationRequired: true,
        reconciliationReason: reconciliationReason
          ?? (nextFineStatus === 'paid'
            ? 'PAID_FINE_REQUIRES_REFUND'
            : 'ACTIVE_PAYMENT_REQUIRES_DECISION'),
        reconciliationUpdatedAt: now,
      });
    }

    return {
      ok: true,
      permitId,
      status: decision,
      attendanceStatus,
      fineStatus: nextFineStatus,
      cancellation,
      reconciliationRequired,
      alreadyDecided,
    };
  });
}

/**
 * Keputusan izin oleh Asprak pemilik/ditugaskan.
 *
 * Satu transaksi Firestore:
 * 1. memperbarui `permits.status`;
 * 2. menetapkan `attendances/{sessionId}_{uid}.status=izin` (upsert);
 * 3. membatalkan `fines/{sessionId}_{uid}` hanya jika tagihan masih
 *    `unpaid`/`failed` dan tidak ada transaksi `pending`.
 *
 * Status transaksi gateway tidak diubah. Tagihan `paid` atau yang masih
 * memiliki transaksi aktif hanya ditandai rekonsiliasi (K-04).
 */
export const reviewPermitDecision = onCall(
  { region: REGION },
  async (request): Promise<PermitDecisionResponse> => handleReviewPermitDecision(
    request.auth
      ? {
        uid: request.auth.uid,
        token: request.auth.token as Record<string, unknown> | undefined,
      }
      : undefined,
    request.data,
    getAdminFirestore(),
  ),
);
