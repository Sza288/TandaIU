import {
  Timestamp,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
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

/**
 * Satu-satunya jalur perubahan fines.status (Aturan Bisnis 17 & 21).
 * Status `paid` tidak pernah diturunkan dan `cancelled` tidak pernah
 * diaktifkan kembali oleh callback pembayaran.
 */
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
    reasonCode: currentStatus === 'paid' ? 'PAID_FINE_REQUIRES_REFUND' : 'ACTIVE_PAYMENT_REQUIRES_DECISION',
  };
}

export type FineTransitionContext = {
  actorUid: string;
  paymentId?: string;
  reason?: string;
  now?: Timestamp;
};

/**
 * Menulis transisi fine. Pemanggil wajib sudah membaca dokumen di dalam
 * transaksi yang sama agar keputusan memakai state terbaru.
 */
export function applyFineTransition(
  transaction: Transaction,
  fineRef: DocumentReference,
  currentStatus: FineStatus,
  event: FineTransitionEvent,
  context: FineTransitionContext,
): FineTransitionResult {
  const result = resolveFineTransition(currentStatus, event);
  if (!result.changed) return result;

  const now = context.now ?? Timestamp.now();
  const base = {
    status: result.nextStatus,
    updatedAt: now,
    updatedBy: context.actorUid,
  };

  if (event === 'payment_pending') {
    transaction.update(fineRef, {
      ...base,
      pendingPaymentId: context.paymentId ?? null,
    });
  } else if (event === 'payment_success') {
    transaction.update(fineRef, {
      ...base,
      paidAt: now,
      paidPaymentId: context.paymentId ?? null,
    });
  } else if (event === 'payment_failed') {
    transaction.update(fineRef, {
      ...base,
      lastFailedPaymentId: context.paymentId ?? null,
      failedAt: now,
    });
  } else {
    transaction.update(fineRef, {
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

/**
 * Jalur transaksional tunggal untuk transisi `fines.status` berdasarkan kontrak
 * Bagian 8 SRS (`transitionFine`).
 */
export async function transitionFine(
  db: Firestore,
  fineId: string,
  event: FineTransitionEvent,
  context: FineTransitionContext,
): Promise<FineTransitionResult & { exists: boolean }> {
  const fineRef = db.doc(`fines/${fineId}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(fineRef);
    if (!snapshot.exists) {
      return {
        exists: false,
        nextStatus: 'cancelled',
        changed: false,
        reconciliationRequired: false,
        reasonCode: 'FINE_NOT_FOUND',
      };
    }
    const status = snapshot.data()?.status;
    if (!isFineStatus(status)) {
      throw new Error('Status tagihan tidak valid.');
    }
    const result = applyFineTransition(transaction, fineRef, status, event, context);
    return { exists: true, ...result };
  });
}

/**
 * Membatalkan tagihan `fines/{sessionId}_{uid}` di dalam transaksi Firestore
 * ketika izin disetujui. Tidak mengubah status transaksi gateway; tagihan
 * `paid` atau yang masih memiliki transaksi `pending` ditandai rekonsiliasi
 * manual (K-04) tanpa mengubah `fines.status`.
 */
export async function cancelFineForApprovedPermitInTransaction(
  transaction: Transaction,
  db: Firestore,
  sessionId: string,
  uid: string,
  context: FineTransitionContext,
): Promise<FineCancellationOutcome> {
  const fineId = `${sessionId}_${uid}`;
  const fineRef = db.doc(`fines/${fineId}`);
  const fineSnapshot = await transaction.get(fineRef);
  if (!fineSnapshot.exists) {
    return {
      fineId,
      fineStatus: null,
      cancellation: 'not_found',
      reconciliationRequired: false,
    };
  }

  const fine = fineSnapshot.data() ?? {};
  const fineStatus = isFineStatus(fine.status) ? fine.status : null;
  if (!fineStatus) {
    throw new Error('Status tagihan izin tidak valid.');
  }
  if (fine.uid !== uid || fine.sessionId !== sessionId) {
    throw new Error('Tagihan tidak cocok dengan izin.');
  }

  let activePaymentPending = false;
  if (fineStatus === 'unpaid' || fineStatus === 'failed') {
    const paymentsSnapshot = await transaction.get(
      db.collection('payments').where('fineId', '==', fineId),
    );
    activePaymentPending = paymentsSnapshot.docs.some((document) => {
      const payment = document.data();
      return payment.status === 'pending';
    });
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
    const now = context.now ?? Timestamp.now();
    const reasonCode = fineStatus === 'paid'
      ? 'PAID_FINE_REQUIRES_REFUND'
      : 'ACTIVE_PAYMENT_REQUIRES_DECISION';
    // Flag metadata rekonsiliasi tanpa mengubah `fines.status` maupun transaksi gateway.
    transaction.update(fineRef, {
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

  const transition = applyFineTransition(
    transaction,
    fineRef,
    fineStatus,
    'permit_cancelled',
    {
      ...context,
      reason: context.reason ?? 'Tagihan dibatalkan karena izin disetujui.',
    },
  );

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

/**
 * Kontrak Bagian 8 SRS & skenario uji balapan S4-AT-21A:
 * membungkus pembatalan tagihan izin dalam transaksi Firestore yang aman
 * terhadap pemanggilan berulang maupun balapan dengan pembuatan tagihan.
 */
export async function cancelFineForApprovedPermit(
  db: Firestore,
  sessionId: string,
  uid: string,
  context: FineTransitionContext = { actorUid: 'system' },
): Promise<FineCancellationOutcome> {
  return db.runTransaction((transaction) =>
    cancelFineForApprovedPermitInTransaction(transaction, db, sessionId, uid, context),
  );
}
