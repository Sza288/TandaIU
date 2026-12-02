import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreTransactionClient } from '../firestore/restClient.js';
import { isFinePayable, isFineStatus, type FineStatus } from './types.js';

export type FineTransitionEvent =
  | 'payment_pending'
  | 'payment_success'
  | 'payment_failed'
  | 'permit_cancelled';

export type FineTransitionResult = {
  nextStatus: FineStatus;
  changed: boolean;
  reconciliationRequired: boolean;
  reasonCode?: string;
};

export function resolveFineTransition(
  currentStatus: FineStatus,
  event: FineTransitionEvent,
): FineTransitionResult {
  if (event === 'payment_pending') {
    if (currentStatus === 'unpaid' || currentStatus === 'failed') {
      return { nextStatus: 'pending', changed: true, reconciliationRequired: false };
    }
    if (currentStatus === 'pending') {
      return { nextStatus: 'pending', changed: false, reconciliationRequired: false };
    }
    return {
      nextStatus: currentStatus,
      changed: false,
      reconciliationRequired: currentStatus === 'cancelled',
      reasonCode: currentStatus === 'cancelled' ? 'FINE_CANCELLED' : 'FINE_ALREADY_PAID',
    };
  }

  if (event === 'payment_success') {
    if (currentStatus === 'pending') {
      return { nextStatus: 'paid', changed: true, reconciliationRequired: false };
    }
    if (currentStatus === 'paid') {
      return { nextStatus: 'paid', changed: false, reconciliationRequired: false };
    }
    if (currentStatus === 'cancelled') {
      return {
        nextStatus: 'cancelled',
        changed: false,
        reconciliationRequired: true,
        reasonCode: 'FINE_CANCELLED',
      };
    }
    return {
      nextStatus: currentStatus,
      changed: false,
      reconciliationRequired: true,
      reasonCode: 'SUCCESS_WITHOUT_PENDING_FINE',
    };
  }

  if (event === 'payment_failed') {
    if (currentStatus === 'pending') {
      return { nextStatus: 'failed', changed: true, reconciliationRequired: false };
    }
    if (currentStatus === 'failed') {
      return { nextStatus: 'failed', changed: false, reconciliationRequired: false };
    }
    if (currentStatus === 'paid') {
      return {
        nextStatus: 'paid',
        changed: false,
        reconciliationRequired: true,
        reasonCode: 'PAID_NOT_DOWNGRADED',
      };
    }
    if (currentStatus === 'cancelled') {
      return { nextStatus: 'cancelled', changed: false, reconciliationRequired: false };
    }
    return {
      nextStatus: currentStatus,
      changed: false,
      reconciliationRequired: true,
      reasonCode: 'FAILED_WITHOUT_PENDING_FINE',
    };
  }

  // permit_cancelled
  if (isFinePayable(currentStatus)) {
    return { nextStatus: 'cancelled', changed: true, reconciliationRequired: false };
  }
  if (currentStatus === 'cancelled') {
    return { nextStatus: 'cancelled', changed: false, reconciliationRequired: false };
  }
  return {
    nextStatus: currentStatus,
    changed: false,
    reconciliationRequired: true,
    reasonCode: currentStatus === 'paid'
      ? 'PAID_FINE_REQUIRES_REFUND'
      : 'ACTIVE_PAYMENT_REQUIRES_DECISION',
  };
}

export type FineTransitionContext = {
  actorUid: string;
  paymentId?: string;
  reason?: string;
  now?: FirestoreTimestamp;
};

export function applyFineTransition(
  tx: FirestoreTransactionClient,
  finePath: string,
  currentStatus: FineStatus,
  event: FineTransitionEvent,
  context: FineTransitionContext,
): FineTransitionResult {
  const result = resolveFineTransition(currentStatus, event);
  if (!result.changed) return result;

  const now = context.now ?? FirestoreTimestamp.now();
  const base = {
    status: result.nextStatus,
    updatedAt: now,
    updatedBy: context.actorUid,
  };

  if (event === 'payment_pending') {
    tx.update(finePath, {
      ...base,
      pendingPaymentId: context.paymentId ?? null,
    });
  } else if (event === 'payment_success') {
    tx.update(finePath, {
      ...base,
      paidAt: now,
      paidPaymentId: context.paymentId ?? null,
    });
  } else if (event === 'payment_failed') {
    tx.update(finePath, {
      ...base,
      lastFailedPaymentId: context.paymentId ?? null,
      failedAt: now,
    });
  } else {
    tx.update(finePath, {
      ...base,
      cancelledAt: now,
      cancelledBy: context.actorUid,
      cancelReason: context.reason ?? 'Tagihan dibatalkan karena izin disetujui.',
    });
  }

  return result;
}

export type FineCancellationOutcome = {
  fineId: string;
  fineStatus: FineStatus | null;
  cancellation: 'cancelled' | 'not_found' | 'not_cancellable' | 'reconciliation_required';
  reconciliationRequired: boolean;
  reasonCode?: string;
};

export async function cancelFineForApprovedPermitInTransaction(
  tx: FirestoreTransactionClient,
  sessionId: string,
  uid: string,
  context: FineTransitionContext,
): Promise<FineCancellationOutcome> {
  const fineId = `${sessionId}_${uid}`;
  const finePath = `fines/${fineId}`;
  const fineSnapshot = await tx.get(finePath);
  if (!fineSnapshot.exists) {
    return {
      fineId,
      fineStatus: null,
      cancellation: 'not_found',
      reconciliationRequired: false,
    };
  }

  const fine = fineSnapshot.data ?? {};
  const fineStatus = isFineStatus(fine.status) ? fine.status : null;
  if (!fineStatus) {
    throw new Error('Status tagihan izin tidak valid.');
  }
  if (fine.uid !== uid || fine.sessionId !== sessionId) {
    throw new Error('Tagihan tidak cocok dengan izin.');
  }

  let activePaymentPending = false;
  if (fineStatus === 'unpaid' || fineStatus === 'failed') {
    const payments = await tx.query('payments', [{ field: 'fineId', op: '==', value: fineId }]);
    activePaymentPending = payments.some((doc) => doc.data?.status === 'pending');
  }

  if (fineStatus === 'cancelled') {
    return {
      fineId,
      fineStatus: 'cancelled',
      cancellation: 'cancelled',
      reconciliationRequired: false,
    };
  }

  if (fineStatus === 'paid' || fineStatus === 'pending' || activePaymentPending) {
    const now = context.now ?? FirestoreTimestamp.now();
    const reasonCode = fineStatus === 'paid'
      ? 'PAID_FINE_REQUIRES_REFUND'
      : 'ACTIVE_PAYMENT_REQUIRES_DECISION';
    tx.update(finePath, {
      reconciliationRequired: true,
      reconciliationReason: reasonCode,
      updatedAt: now,
    });
    return {
      fineId,
      fineStatus,
      cancellation: 'reconciliation_required',
      reconciliationRequired: true,
      reasonCode,
    };
  }

  const transition = applyFineTransition(tx, finePath, fineStatus, 'permit_cancelled', {
    ...context,
    reason: context.reason ?? 'Tagihan dibatalkan karena izin disetujui.',
  });

  if (transition.reconciliationRequired) {
    return {
      fineId,
      fineStatus: transition.nextStatus,
      cancellation: 'reconciliation_required',
      reconciliationRequired: true,
      ...(transition.reasonCode ? { reasonCode: transition.reasonCode } : {}),
    };
  }

  return {
    fineId,
    fineStatus: transition.nextStatus,
    cancellation: transition.changed ? 'cancelled' : 'not_cancellable',
    reconciliationRequired: false,
  };
}
