import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { applyFineTransition } from './fineTransitions.js';
import { mapMidtransStatus } from './status.js';
import {
  isFineStatus,
  isPaymentStatus,
  isTerminalPaymentStatus,
  parseRupiahAmount,
  type FineStatus,
  type PaymentStatus,
} from './types.js';

export type GatewayStatusUpdate = {
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string;
  statusCode: string;
  grossAmount: string;
  transactionId?: string;
  paymentType?: string;
};

export type ApplyGatewayResult = {
  paymentId: string;
  paymentStatus: PaymentStatus;
  fineStatus: FineStatus | null;
  duplicate: boolean;
  reconciliationRequired: boolean;
  reasonCode?: string;
};

export type PaymentProcessingSource = 'webhook' | 'verify';

export class PaymentProcessingError extends Error {
  constructor(
    public readonly code:
      | 'PAYMENT_NOT_FOUND'
      | 'ORDER_MISMATCH'
      | 'AMOUNT_MISMATCH'
      | 'INVALID_PAYMENT_DOCUMENT'
      | 'INVALID_FINE_DOCUMENT',
    message: string,
  ) {
    super(message);
    this.name = 'PaymentProcessingError';
  }
}

function safeString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export async function applyGatewayStatus(
  db: Firestore,
  paymentRef: DocumentReference,
  update: GatewayStatusUpdate,
  source: PaymentProcessingSource,
): Promise<ApplyGatewayResult> {
  return db.runTransaction(async (transaction) => {
    const paymentSnapshot = await transaction.get(paymentRef);
    if (!paymentSnapshot.exists) {
      throw new PaymentProcessingError('PAYMENT_NOT_FOUND', 'Transaksi pembayaran tidak ditemukan.');
    }
    const payment = paymentSnapshot.data() ?? {};
    const paymentStatus = payment.status;
    if (!isPaymentStatus(paymentStatus)) {
      throw new PaymentProcessingError(
        'INVALID_PAYMENT_DOCUMENT',
        'Status transaksi pembayaran tidak valid.',
      );
    }
    if (safeString(payment.gatewayOrderId) !== update.orderId) {
      throw new PaymentProcessingError('ORDER_MISMATCH', 'Nomor transaksi tidak cocok.');
    }
    const amount = parseRupiahAmount(payment.amount);
    if (!amount || safeString(payment.currency) !== 'IDR') {
      throw new PaymentProcessingError(
        'INVALID_PAYMENT_DOCUMENT',
        'Nominal atau mata uang transaksi tidak valid.',
      );
    }
    const grossAmount = parseRupiahAmount(update.grossAmount);
    if (grossAmount !== amount) {
      throw new PaymentProcessingError('AMOUNT_MISMATCH', 'Nominal transaksi tidak cocok.');
    }

    const fineId = safeString(payment.fineId);
    const fineRef = db.doc(`fines/${fineId}`);
    const lockRef = fineId ? db.doc(`paymentLocks/${fineId}`) : null;
    const fineSnapshot = fineId ? await transaction.get(fineRef) : null;
    const lockSnapshot = lockRef ? await transaction.get(lockRef) : null;
    const fine = fineSnapshot?.exists ? fineSnapshot.data() ?? {} : null;
    const currentFineStatus = fine?.status;
    const validFineStatus = isFineStatus(currentFineStatus) ? currentFineStatus : null;
    if (fine && !validFineStatus) {
      throw new PaymentProcessingError(
        'INVALID_FINE_DOCUMENT',
        'Status tagihan tidak valid.',
      );
    }
    if (fine && (safeString(fine.uid) !== safeString(payment.uid)
      || safeString(fine.sessionId) !== safeString(payment.sessionId))) {
      throw new PaymentProcessingError(
        'INVALID_FINE_DOCUMENT',
        'Tagihan tidak cocok dengan transaksi.',
      );
    }
    if (fine) {
      const fineAmount = parseRupiahAmount(fine.amount);
      if (fineAmount !== amount || safeString(fine.currency) !== 'IDR') {
        throw new PaymentProcessingError(
          'AMOUNT_MISMATCH',
          'Nominal transaksi tidak cocok dengan tagihan.',
        );
      }
    }

    const mapping = mapMidtransStatus(update.transactionStatus, update.fraudStatus);
    const now = Timestamp.now();
    const paymentUpdates: Record<string, unknown> = {
      gatewayStatus: update.transactionStatus,
      lastGatewayUpdateAt: now,
      lastGatewaySource: source,
    };
    if (update.transactionId) paymentUpdates.gatewayTransactionId = update.transactionId;
    if (update.fraudStatus) paymentUpdates.fraudStatus = update.fraudStatus;
    if (update.paymentType) paymentUpdates.paymentType = update.paymentType;

    let nextPaymentStatus: PaymentStatus = paymentStatus;
    let duplicate = false;
    let reconciliationRequired = mapping.reconciliationRequired;
    let reasonCode = mapping.reasonCode;

    if (mapping.paymentStatus === null) {
      if (mapping.reconciliationRequired) {
        paymentUpdates.reconciliationRequired = true;
        paymentUpdates.reconciliationReason = reasonCode ?? 'GATEWAY_STATUS_REQUIRES_REVIEW';
      }
    } else if (paymentStatus === 'success') {
      if (mapping.success) {
        duplicate = true;
      } else {
        reconciliationRequired = true;
        reasonCode = 'PAID_PAYMENT_NOT_DOWNGRADED';
        paymentUpdates.reconciliationRequired = true;
        paymentUpdates.reconciliationReason = reasonCode;
      }
    } else if (mapping.success) {
      if (paymentStatus === 'pending') {
        nextPaymentStatus = 'success';
        paymentUpdates.status = 'success';
        paymentUpdates.paidAt = now;
        paymentUpdates.actionRequired = false;
      } else {
        reconciliationRequired = true;
        reasonCode = 'SUCCESS_AFTER_TERMINAL_PAYMENT';
        paymentUpdates.reconciliationRequired = true;
        paymentUpdates.reconciliationReason = reasonCode;
      }
    } else if (paymentStatus === 'pending') {
      if (
        mapping.paymentStatus === 'pending'
        && safeString(payment.gatewayStatus) === update.transactionStatus
        && safeString(payment.fraudStatus) === safeString(update.fraudStatus)
      ) {
        duplicate = true;
      } else {
        nextPaymentStatus = mapping.paymentStatus;
        paymentUpdates.status = mapping.paymentStatus;
        paymentUpdates.actionRequired = mapping.actionRequired;
      }
    } else if (paymentStatus === mapping.paymentStatus) {
      duplicate = true;
    } else {
      reconciliationRequired = true;
      reasonCode = 'TERMINAL_STATUS_CONFLICT';
      paymentUpdates.reconciliationRequired = true;
      paymentUpdates.reconciliationReason = reasonCode;
    }

    let nextFineStatus: FineStatus | null = validFineStatus;
    const activeFinePaymentId = fine ? safeString(fine.pendingPaymentId) : '';
    const isStalePaymentForFine = Boolean(
      activeFinePaymentId && activeFinePaymentId !== paymentRef.id,
    );
    if (fine && validFineStatus && mapping.paymentStatus !== null) {
      if (isStalePaymentForFine && !mapping.success) {
        // Pembayaran lama yang gagal/kedaluwarsa/pending tidak boleh menimpa
        // status tagihan milik transaksi aktif yang lebih baru.
        if (!reasonCode) reasonCode = 'STALE_PAYMENT_FINE_PRESERVED';
      } else if (mapping.success && nextPaymentStatus === 'success' && !duplicate) {
        const transition = applyFineTransition(transaction, fineRef, validFineStatus, 'payment_success', {
          actorUid: 'system',
          paymentId: paymentRef.id,
          now,
        });
        nextFineStatus = transition.nextStatus;
        if (transition.reconciliationRequired) {
          reconciliationRequired = true;
          reasonCode = transition.reasonCode ?? 'FINE_TRANSITION_REQUIRES_REVIEW';
          paymentUpdates.reconciliationRequired = true;
          paymentUpdates.reconciliationReason = reasonCode;
        } else if (isStalePaymentForFine) {
          reconciliationRequired = true;
          reasonCode = 'NON_ACTIVE_PAYMENT_SETTLED';
          paymentUpdates.reconciliationRequired = true;
          paymentUpdates.reconciliationReason = reasonCode;
        }
      } else if (mapping.paymentStatus === 'pending' && !duplicate) {
        const transition = applyFineTransition(transaction, fineRef, validFineStatus, 'payment_pending', {
          actorUid: 'system',
          paymentId: paymentRef.id,
          now,
        });
        nextFineStatus = transition.nextStatus;
        if (transition.reconciliationRequired) {
          reconciliationRequired = true;
          reasonCode = transition.reasonCode ?? 'FINE_TRANSITION_REQUIRES_REVIEW';
          paymentUpdates.reconciliationRequired = true;
          paymentUpdates.reconciliationReason = reasonCode;
        }
      } else if (!mapping.success
        && mapping.paymentStatus !== 'pending'
        && !duplicate) {
        const transition = applyFineTransition(transaction, fineRef, validFineStatus, 'payment_failed', {
          actorUid: 'system',
          paymentId: paymentRef.id,
          now,
        });
        nextFineStatus = transition.nextStatus;
        if (transition.reconciliationRequired) {
          reconciliationRequired = true;
          reasonCode = transition.reasonCode ?? 'FINE_TRANSITION_REQUIRES_REVIEW';
          paymentUpdates.reconciliationRequired = true;
          paymentUpdates.reconciliationReason = reasonCode;
        }
      }
    }

    if (reconciliationRequired && !paymentUpdates.reconciliationRequired) {
      paymentUpdates.reconciliationRequired = true;
      paymentUpdates.reconciliationReason = reasonCode ?? 'RECONCILIATION_REQUIRED';
    }

    if (!duplicate || reconciliationRequired) {
      paymentUpdates.updatedAt = now;
      transaction.update(paymentRef, paymentUpdates);
    }

    if (
      lockRef
      && lockSnapshot?.exists
      && safeString(lockSnapshot.data()?.activePaymentId) === paymentRef.id
      && isTerminalPaymentStatus(nextPaymentStatus)
    ) {
      transaction.delete(lockRef);
    }

    const auditRef = db.collection('paymentAuditLogs').doc();
    transaction.set(auditRef, {
      paymentId: paymentRef.id,
      fineId,
      uid: safeString(payment.uid),
      sessionId: safeString(payment.sessionId),
      source,
      gatewayOrderId: update.orderId,
      gatewayStatus: update.transactionStatus,
      gatewayStatusCode: update.statusCode,
      fraudStatus: update.fraudStatus ?? null,
      paymentStatusBefore: paymentStatus,
      paymentStatusAfter: nextPaymentStatus,
      fineStatusBefore: validFineStatus,
      fineStatusAfter: nextFineStatus,
      duplicate,
      reconciliationRequired,
      reasonCode: reasonCode ?? null,
      createdAt: now,
    });

    return {
      paymentId: paymentRef.id,
      paymentStatus: nextPaymentStatus,
      fineStatus: nextFineStatus,
      duplicate,
      reconciliationRequired,
      ...(reasonCode ? { reasonCode } : {}),
    };
  });
}
