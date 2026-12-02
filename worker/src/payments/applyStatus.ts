import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient } from '../firestore/restClient.js';
import {
  buildOutboxDocument,
  buildPaymentNotificationSpec,
  OUTBOX_COLLECTION,
  type PaymentNotificationType,
} from '../notifications/fcm.js';
import { randomFirestoreId } from '../utils/base64.js';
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
  fineId: string;
  paymentStatus: PaymentStatus;
  fineStatus: FineStatus | null;
  duplicate: boolean;
  reconciliationRequired: boolean;
  reasonCode?: string;
  notificationOutboxId?: string;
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

function resolveNotificationType(
  previousStatus: PaymentStatus,
  previousGatewayStatus: string,
  nextStatus: PaymentStatus,
  actionRequired: boolean,
  duplicate: boolean,
  reasonCode?: string,
): PaymentNotificationType | null {
  if (duplicate) return null;
  if (nextStatus === 'success' && previousStatus !== 'success') {
    return 'payment_success';
  }
  if (
    (nextStatus === 'failed' || nextStatus === 'expired' || nextStatus === 'cancelled')
    && previousStatus === 'pending'
  ) {
    return 'payment_failed';
  }
  if (
    nextStatus === 'pending'
    && actionRequired
    && (reasonCode === 'FRAUD_CHALLENGE' || !previousGatewayStatus)
  ) {
    return 'payment_action_required';
  }
  return null;
}

export async function applyGatewayStatus(
  db: FirestoreClient,
  paymentId: string,
  update: GatewayStatusUpdate,
  source: PaymentProcessingSource,
): Promise<ApplyGatewayResult> {
  const paymentPath = `payments/${paymentId}`;
  return db.runTransaction(async (tx) => {
    const paymentSnapshot = await tx.get(paymentPath);
    if (!paymentSnapshot.exists || !paymentSnapshot.data) {
      throw new PaymentProcessingError('PAYMENT_NOT_FOUND', 'Transaksi pembayaran tidak ditemukan.');
    }
    const payment = paymentSnapshot.data;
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
    const finePath = fineId ? `fines/${fineId}` : '';
    const lockPath = fineId ? `paymentLocks/${fineId}` : '';
    const fineSnapshot = finePath ? await tx.get(finePath) : null;
    const lockSnapshot = lockPath ? await tx.get(lockPath) : null;
    const fine = fineSnapshot?.exists ? fineSnapshot.data : null;
    const currentFineStatus = fine?.status;
    const validFineStatus = isFineStatus(currentFineStatus) ? currentFineStatus : null;
    if (fine && !validFineStatus) {
      throw new PaymentProcessingError('INVALID_FINE_DOCUMENT', 'Status tagihan tidak valid.');
    }
    if (
      fine
      && (safeString(fine.uid) !== safeString(payment.uid)
        || safeString(fine.sessionId) !== safeString(payment.sessionId))
    ) {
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
    const now = FirestoreTimestamp.now();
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
      activeFinePaymentId && activeFinePaymentId !== paymentId,
    );

    if (fine && validFineStatus && mapping.paymentStatus !== null) {
      if (isStalePaymentForFine && !mapping.success) {
        if (!reasonCode) reasonCode = 'STALE_PAYMENT_FINE_PRESERVED';
      } else if (mapping.success && nextPaymentStatus === 'success' && !duplicate) {
        const transition = applyFineTransition(tx, finePath, validFineStatus, 'payment_success', {
          actorUid: 'system',
          paymentId,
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
        const transition = applyFineTransition(tx, finePath, validFineStatus, 'payment_pending', {
          actorUid: 'system',
          paymentId,
          now,
        });
        nextFineStatus = transition.nextStatus;
        if (transition.reconciliationRequired) {
          reconciliationRequired = true;
          reasonCode = transition.reasonCode ?? 'FINE_TRANSITION_REQUIRES_REVIEW';
          paymentUpdates.reconciliationRequired = true;
          paymentUpdates.reconciliationReason = reasonCode;
        }
      } else if (!mapping.success && mapping.paymentStatus !== 'pending' && !duplicate) {
        const transition = applyFineTransition(tx, finePath, validFineStatus, 'payment_failed', {
          actorUid: 'system',
          paymentId,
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

    // Tentukan apakah notifikasi pembayaran (S4-SRS-26) perlu dimasukkan ke outbox.
    // ID outbox deterministik menjamin webhook duplikat tidak mengirim notifikasi ganda.
    const notificationType = resolveNotificationType(
      paymentStatus,
      safeString(payment.gatewayStatus),
      nextPaymentStatus,
      mapping.actionRequired,
      duplicate,
      reasonCode,
    );
    let notificationOutboxId: string | undefined;
    const uid = safeString(payment.uid);
    const sessionId = safeString(payment.sessionId);

    if (notificationType && uid) {
      const spec = buildPaymentNotificationSpec({
        type: notificationType,
        paymentId,
        fineId,
        sessionId,
        amount,
        paymentStatus: nextPaymentStatus,
      });
      const existingOutbox = await tx.get(`${OUTBOX_COLLECTION}/${spec.outboxId}`);
      if (!existingOutbox.exists) {
        tx.set(
          `${OUTBOX_COLLECTION}/${spec.outboxId}`,
          buildOutboxDocument({
            type: notificationType,
            uids: [uid],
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

    if (!duplicate || reconciliationRequired) {
      paymentUpdates.updatedAt = now;
      tx.update(paymentPath, paymentUpdates);
    }

    if (
      lockPath
      && lockSnapshot?.exists
      && safeString(lockSnapshot.data?.activePaymentId) === paymentId
      && isTerminalPaymentStatus(nextPaymentStatus)
    ) {
      tx.delete(lockPath);
    }

    // Hindari pencatatan ganda akibat webhook duplikat (hanya catat bila ada perubahan atau perlu rekonsiliasi).
    if (!duplicate || reconciliationRequired) {
      const auditId = randomFirestoreId();
      tx.set(`paymentAuditLogs/${auditId}`, {
        action: source === 'webhook' ? 'webhook_status_update' : 'verify_payment_status',
        actorUid: source === 'webhook' ? 'midtrans' : uid || 'system',
        actorRole: source === 'webhook' ? 'gateway' : 'praktikan',
        targetType: 'payment',
        targetId: paymentId,
        paymentId,
        fineId,
        uid,
        sessionId,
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
    }

    return {
      paymentId,
      fineId,
      paymentStatus: nextPaymentStatus,
      fineStatus: nextFineStatus,
      duplicate,
      reconciliationRequired,
      ...(reasonCode ? { reasonCode } : {}),
      ...(notificationOutboxId ? { notificationOutboxId } : {}),
    };
  });
}
