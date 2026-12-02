import type { FineStatus, PaymentStatus } from './types.js';

export type GatewayStatusMapping = {
  paymentStatus: PaymentStatus | null;
  fineStatus: FineStatus | null;
  success: boolean;
  actionRequired: boolean;
  reconciliationRequired: boolean;
  reasonCode?: string;
};

/**
 * Memetakan transaction_status/fraud_status Midtrans ke status lokal.
 *
 * `success` hanya untuk settlement, atau capture dengan fraud_status accept.
 * Refund/chargeback dan status tak dikenal tidak menebak transisi; backend
 * menandai reconciliation agar tidak menurunkan tagihan yang sudah paid.
 */
export function mapMidtransStatus(
  transactionStatus: unknown,
  fraudStatus?: unknown,
): GatewayStatusMapping {
  const status = typeof transactionStatus === 'string'
    ? transactionStatus.trim().toLowerCase()
    : '';
  const fraud = typeof fraudStatus === 'string' ? fraudStatus.trim().toLowerCase() : '';

  if (status === 'settlement') {
    return {
      paymentStatus: 'success',
      fineStatus: 'paid',
      success: true,
      actionRequired: false,
      reconciliationRequired: false,
    };
  }
  if (status === 'capture') {
    if (fraud === 'accept') {
      return {
        paymentStatus: 'success',
        fineStatus: 'paid',
        success: true,
        actionRequired: false,
        reconciliationRequired: false,
      };
    }
    if (fraud === 'challenge') {
      return {
        paymentStatus: 'pending',
        fineStatus: 'pending',
        success: false,
        actionRequired: true,
        reconciliationRequired: false,
        reasonCode: 'FRAUD_CHALLENGE',
      };
    }
    if (fraud === 'deny') {
      return {
        paymentStatus: 'failed',
        fineStatus: 'failed',
        success: false,
        actionRequired: false,
        reconciliationRequired: false,
        reasonCode: 'FRAUD_DENIED',
      };
    }
    return {
      paymentStatus: null,
      fineStatus: null,
      success: false,
      actionRequired: true,
      reconciliationRequired: true,
      reasonCode: 'CAPTURE_FRAUD_UNKNOWN',
    };
  }
  if (status === 'pending' || status === 'authorize') {
    return {
      paymentStatus: 'pending',
      fineStatus: 'pending',
      success: false,
      actionRequired: true,
      reconciliationRequired: false,
    };
  }
  if (status === 'deny' || status === 'failure') {
    return {
      paymentStatus: 'failed',
      fineStatus: 'failed',
      success: false,
      actionRequired: false,
      reconciliationRequired: false,
      reasonCode: status === 'deny' ? 'GATEWAY_DENIED' : 'GATEWAY_FAILURE',
    };
  }
  if (status === 'expire') {
    return {
      paymentStatus: 'expired',
      fineStatus: 'failed',
      success: false,
      actionRequired: false,
      reconciliationRequired: false,
      reasonCode: 'GATEWAY_EXPIRED',
    };
  }
  if (status === 'cancel') {
    return {
      paymentStatus: 'cancelled',
      fineStatus: 'failed',
      success: false,
      actionRequired: false,
      reconciliationRequired: false,
      reasonCode: 'GATEWAY_CANCELLED',
    };
  }
  if (status === 'refund' || status === 'partial_refund'
    || status === 'chargeback' || status === 'partial_chargeback') {
    return {
      paymentStatus: null,
      fineStatus: null,
      success: false,
      actionRequired: false,
      reconciliationRequired: true,
      reasonCode: `GATEWAY_${status.toUpperCase()}`,
    };
  }

  return {
    paymentStatus: null,
    fineStatus: null,
    success: false,
    actionRequired: false,
    reconciliationRequired: true,
    reasonCode: 'GATEWAY_STATUS_UNKNOWN',
  };
}
