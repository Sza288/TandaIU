import { colors } from '../../theme';
import type { Fine, FineStatus, Payment, PaymentStatus } from './payment.types';

export type StatusTone = {
  backgroundColor: string;
  borderColor: string;
  textColor: string;
};

/** Format integer Rupiah tanpa bergantung pada Intl perangkat. */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp-';
  const rounded = Math.max(0, Math.trunc(amount));
  return `Rp${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export const FINE_STATUS_TONES: Record<FineStatus, StatusTone> = {
  unpaid: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
    textColor: colors.warning,
  },
  pending: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.borderStrong,
    textColor: colors.primaryDark,
  },
  paid: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
    textColor: colors.success,
  },
  failed: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
    textColor: colors.danger,
  },
  cancelled: {
    backgroundColor: colors.neutralBg,
    borderColor: colors.neutralBorder,
    textColor: colors.neutral,
  },
};

export const PAYMENT_STATUS_TONES: Record<PaymentStatus, StatusTone> = {
  pending: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
    textColor: colors.warning,
  },
  success: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
    textColor: colors.success,
  },
  failed: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
    textColor: colors.danger,
  },
  expired: {
    backgroundColor: colors.neutralBg,
    borderColor: colors.neutralBorder,
    textColor: colors.neutral,
  },
  cancelled: {
    backgroundColor: colors.neutralBg,
    borderColor: colors.neutralBorder,
    textColor: colors.neutral,
  },
};

/** Tagihan masih dapat membuka transaksi baru atau melanjutkan transaksi aktif. */
export function canStartPayment(status: FineStatus): boolean {
  return status === 'unpaid' || status === 'failed' || status === 'pending';
}

/** Tagihan dianggap belum selesai untuk ringkasan. */
export function isOutstandingFine(fine: Fine): boolean {
  return fine.status === 'unpaid' || fine.status === 'failed' || fine.status === 'pending';
}

export function sumOutstandingFines(fines: Fine[]): number {
  return fines.filter(isOutstandingFine).reduce((total, fine) => total + fine.amount, 0);
}

export function latestPaymentForFine(
  payments: Payment[],
  fineId: string,
): Payment | undefined {
  return payments
    .filter((payment) => payment.fineId === fineId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

export function pendingPaymentForFine(
  payments: Payment[],
  fineId: string,
): Payment | undefined {
  return payments
    .filter((payment) => payment.fineId === fineId && payment.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

export function paymentStatusHint(status: PaymentStatus): string {
  switch (status) {
    case 'pending':
      return 'Transaksi masih menunggu penyelesaian di Midtrans.';
    case 'success':
      return 'Pembayaran sudah diverifikasi backend.';
    case 'failed':
      return 'Transaksi gagal. Tagihan tetap dapat dibayar ulang.';
    case 'expired':
      return 'Transaksi kedaluwarsa. Tagihan tetap dapat dibayar ulang.';
    case 'cancelled':
      return 'Transaksi dibatalkan. Tagihan tetap dapat dibayar ulang bila belum lunas.';
    default:
      return '';
  }
}
