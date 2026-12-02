export const FINE_STATUSES = [
  'unpaid',
  'pending',
  'paid',
  'failed',
  'cancelled',
] as const;

export type FineStatus = (typeof FINE_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'success',
  'failed',
  'expired',
  'cancelled',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type FineDocument = {
  uid: string;
  sessionId: string;
  attendanceId: string;
  amount: number;
  currency: 'IDR';
  status: FineStatus;
  createdAt?: unknown;
  reason?: string;
};

export type PaymentDocument = {
  fineId: string;
  uid: string;
  sessionId: string;
  gateway: 'midtrans';
  gatewayOrderId: string;
  status: PaymentStatus;
  amount: number;
  currency: 'IDR';
  createdAt: unknown;
  updatedAt: unknown;
  transactionToken?: string;
  redirectUrl?: string;
  gatewayStatus?: string;
  gatewayTransactionId?: string;
  fraudStatus?: string;
  paymentType?: string;
  paidAt?: unknown;
  lastVerifiedAt?: unknown;
  reconciliationRequired?: boolean;
  reconciliationReason?: string;
};

export type CreateFinePaymentResponse = {
  paymentId: string;
  gatewayOrderId: string;
  transactionToken: string;
  redirectUrl: string;
  paymentStatus: PaymentStatus;
};

export type VerifyPaymentResponse = {
  paymentId: string;
  paymentStatus: PaymentStatus;
  amount: number;
  currency: 'IDR';
  verifiedAt: string;
};

export type PermitDecision = 'approved' | 'rejected';

export type PermitDecisionResponse = {
  ok: true;
  permitId: string;
  status: PermitDecision;
  attendanceStatus: 'izin' | null;
  fineStatus: FineStatus | null;
  cancellation: 'cancelled' | 'not_found' | 'not_cancellable' | 'reconciliation_required';
  reconciliationRequired: boolean;
  alreadyDecided: boolean;
};

export function isFineStatus(value: unknown): value is FineStatus {
  return typeof value === 'string' && (FINE_STATUSES as readonly string[]).includes(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function isFinePayable(status: FineStatus): boolean {
  return status === 'unpaid' || status === 'failed';
}

export function isTerminalPaymentStatus(status: PaymentStatus): boolean {
  return status === 'success'
    || status === 'failed'
    || status === 'expired'
    || status === 'cancelled';
}

export function parsePositiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null;
  return value;
}

/**
 * Midtrans mengirim gross_amount sebagai string desimal ("15000.00").
 * Nilai yang diterima hanya integer Rupiah; pecahan selain .00 ditolak.
 */
export function parseRupiahAmount(value: unknown): number | null {
  if (typeof value === 'number') return parsePositiveInteger(value);
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+(?:\.00)?$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return parsePositiveInteger(amount);
}
