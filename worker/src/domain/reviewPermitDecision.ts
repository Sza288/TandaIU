import type { WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient } from '../firestore/restClient.js';
import {
  buildOutboxDocument,
  buildPermitResultNotificationSpec,
  deliverNotificationOutboxEntry,
  OUTBOX_COLLECTION,
  type FcmSender,
} from '../notifications/fcm.js';
import { cancelFineForApprovedPermitInTransaction } from '../payments/fineTransitions.js';
import {
  isFineStatus,
  type FineStatus,
  type PermitDecision,
  type PermitDecisionResponse,
} from '../payments/types.js';
import { randomFirestoreId } from '../utils/base64.js';
import {
  canManageSessionInTransaction,
  createActor,
  readSessionIdFromPermit,
} from './access.js';

const PERMIT_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function readDecision(data: Record<string, unknown>): PermitDecision {
  const value = data.decision ?? data.status;
  if (value === 'approved' || value === 'rejected') return value;
  throw new ApiError('invalid-argument', 'Keputusan izin harus approved atau rejected.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ReviewPermitAuth = {
  uid: string;
  claims?: Record<string, unknown>;
};

export async function handleReviewPermitDecision(
  auth: ReviewPermitAuth | undefined,
  rawData: unknown,
  deps: {
    db: FirestoreClient;
    env: WorkerEnv;
    fetchImpl?: typeof fetch;
    fcmSender?: FcmSender;
  },
): Promise<PermitDecisionResponse> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  if (!isRecord(rawData)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const permitId = typeof rawData.permitId === 'string' ? rawData.permitId.trim() : '';
  if (!PERMIT_ID_PATTERN.test(permitId)) {
    throw new ApiError('invalid-argument', 'Identitas izin tidak valid.');
  }
  const decision = readDecision(rawData);
  const { db, env } = deps;

  const txResult = await db.runTransaction(async (tx) => {
    const permitPath = `permits/${permitId}`;
    const [permitSnapshot, profileSnapshot] = await Promise.all([
      tx.get(permitPath),
      tx.get(`users/${uid}`),
    ]);
    if (!permitSnapshot.exists || !permitSnapshot.data) {
      throw new ApiError('not-found', 'Pengajuan izin tidak ditemukan.');
    }
    if (!profileSnapshot.exists) {
      throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
    }

    const actor = createActor(uid, profileSnapshot.data, auth.claims);
    if (!actor) throw new ApiError('permission-denied', 'Peran akun tidak valid.');

    const permit = permitSnapshot.data;
    const sessionId = readSessionIdFromPermit(permit);
    if (!sessionId) throw new ApiError('failed-precondition', 'Izin tidak terhubung dengan sesi.');
    const praktikanId = typeof permit.studentId === 'string' && permit.studentId
      ? permit.studentId
      : typeof permit.praktikanId === 'string'
        ? permit.praktikanId
        : '';
    if (!praktikanId) throw new ApiError('failed-precondition', 'Izin tidak memiliki praktikan.');

    const sessionSnapshot = await tx.get(`sessions/${sessionId}`);
    if (!sessionSnapshot.exists || !sessionSnapshot.data) {
      throw new ApiError('not-found', 'Sesi izin tidak ditemukan.');
    }
    const session = sessionSnapshot.data;
    if (!(await canManageSessionInTransaction(tx, actor, session))) {
      throw new ApiError('permission-denied', 'Anda tidak memiliki kewenangan terhadap izin ini.');
    }

    const currentStatus = permit.status;
    const alreadyDecided = currentStatus === decision;
    if (currentStatus !== 'pending' && !alreadyDecided) {
      throw new ApiError(
        'failed-precondition',
        'Pengajuan izin ini sudah direview dengan keputusan lain.',
      );
    }

    const now = FirestoreTimestamp.now();
    const nowIso = now.toIsoString();
    const attendancePath = `attendances/${sessionId}_${praktikanId}`;
    const attendanceSnapshot = await tx.get(attendancePath);

    let attendanceStatus: 'izin' | null = null;
    let nextFineStatus: FineStatus | null = null;
    let cancellation: PermitDecisionResponse['cancellation'] = 'not_found';
    let reconciliationRequired = false;
    let reconciliationReason: string | undefined;

    if (decision === 'approved') {
      try {
        const outcome = await cancelFineForApprovedPermitInTransaction(
          tx,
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
        throw new ApiError(
          'failed-precondition',
          error instanceof Error ? error.message : 'Status tagihan izin tidak valid.',
        );
      }

      attendanceStatus = 'izin';
      const attendance = attendanceSnapshot.exists ? attendanceSnapshot.data : null;
      const attendanceBase = {
        sessionId,
        praktikanId,
        praktikanName:
          typeof permit.studentName === 'string' && permit.studentName
            ? permit.studentName
            : typeof attendance?.praktikanName === 'string'
              ? attendance.praktikanName
              : '',
        attendedAt: typeof attendance?.attendedAt === 'string' ? attendance.attendedAt : nowIso,
        status: 'izin' as const,
        excuseReason: 'izin-lainnya',
        excusedAt: nowIso,
        excusedBy: uid,
        permitId,
        updatedAt: now,
      };
      if (attendanceSnapshot.exists) {
        tx.update(attendancePath, attendanceBase);
      } else {
        tx.set(attendancePath, attendanceBase);
      }
    } else {
      const fineSnapshot = await tx.get(`fines/${sessionId}_${praktikanId}`);
      const fine = fineSnapshot.exists ? fineSnapshot.data : null;
      nextFineStatus = fine && isFineStatus(fine.status) ? fine.status : null;
    }

    if (currentStatus === 'pending') {
      tx.update(permitPath, {
        status: decision,
        reviewedAt: nowIso,
        reviewedBy: actor.name,
        decidedAt: nowIso,
        decidedBy: uid,
      });

      const auditAction = decision === 'rejected'
        ? 'permit_rejected'
        : reconciliationRequired
          ? 'permit_approved_reconciliation'
          : 'permit_approved_fine_cancelled';
      tx.set(`paymentAuditLogs/${randomFirestoreId()}`, {
        action: auditAction,
        actorUid: uid,
        actorRole: actor.role,
        targetType: 'permit',
        targetId: permitId,
        permitId,
        fineId: `${sessionId}_${praktikanId}`,
        paymentId: '',
        uid: praktikanId,
        sessionId,
        source: 'permit',
        gatewayOrderId: '',
        gatewayStatus: '',
        paymentStatusBefore: null,
        paymentStatusAfter: null,
        fineStatusBefore: null,
        fineStatusAfter: nextFineStatus,
        duplicate: false,
        reconciliationRequired,
        reasonCode: reconciliationReason ?? null,
        createdAt: now,
      });
    }

    if (decision === 'approved' && reconciliationRequired) {
      tx.update(permitPath, {
        reconciliationRequired: true,
        reconciliationReason: reconciliationReason
          ?? (nextFineStatus === 'paid'
            ? 'PAID_FINE_REQUIRES_REFUND'
            : 'ACTIVE_PAYMENT_REQUIRES_DECISION'),
        reconciliationUpdatedAt: now,
      });
    }

    let notificationOutboxId: string | undefined;
    if (currentStatus === 'pending') {
      const spec = buildPermitResultNotificationSpec({
        permitId,
        decision,
        practicumName: session.practicumName,
        courseId: session.courseId ?? permit.courseId,
        className: session.className,
      });
      const existingOutbox = await tx.get(`${OUTBOX_COLLECTION}/${spec.outboxId}`);
      if (!existingOutbox.exists) {
        tx.set(
          `${OUTBOX_COLLECTION}/${spec.outboxId}`,
          buildOutboxDocument({
            type: 'permit_result',
            uids: [praktikanId],
            title: spec.title,
            body: spec.body,
            data: spec.data,
            now,
          }),
          { createOnly: true },
        );
        notificationOutboxId = spec.outboxId;
      }
    }

    return {
      response: {
        ok: true as const,
        permitId,
        status: decision,
        attendanceStatus,
        fineStatus: nextFineStatus,
        cancellation,
        reconciliationRequired,
        alreadyDecided,
      },
      notificationOutboxId,
    };
  });

  if (txResult.notificationOutboxId) {
    try {
      await deliverNotificationOutboxEntry(db, txResult.notificationOutboxId, env, {
        fetchImpl: deps.fetchImpl,
        senderOverride: deps.fcmSender,
      });
    } catch {
      // Outbox tetap tercatat untuk retry.
    }
  }

  return txResult.response;
}
