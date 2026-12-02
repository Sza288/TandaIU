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

export type Fine = {
  id: string;
  uid: string;
  sessionId: string;
  attendanceId: string;
  amount: number;
  currency: 'IDR';
  status: FineStatus;
  createdAt: string;
  updatedAt?: string;
  reason?: string;
  graceDeadlineAt?: string;
  lateMinutes?: number;
  paidAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  pendingPaymentId?: string;
  paidPaymentId?: string;
  reconciliationRequired?: boolean;
  reconciliationReason?: string;
};

export type Payment = {
  id: string;
  fineId: string;
  uid: string;
  sessionId: string;
  gateway: 'midtrans';
  gatewayOrderId: string;
  status: PaymentStatus;
  amount: number;
  currency: 'IDR';
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  transactionToken?: string;
  redirectUrl?: string;
  gatewayStatus?: string;
  gatewayTransactionId?: string;
  fraudStatus?: string;
  paymentType?: string;
  actionRequired?: boolean;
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

export const FINE_STATUS_LABELS: Record<FineStatus, string> = {
  unpaid: 'Belum dibayar',
  pending: 'Menunggu pembayaran',
  paid: 'Lunas',
  failed: 'Pembayaran gagal',
  cancelled: 'Dibatalkan',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Menunggu',
  success: 'Berhasil',
  failed: 'Gagal',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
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
