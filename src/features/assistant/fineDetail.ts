import { colors } from '../../theme';
import type { FineStatus, FineSummary } from '../../types';
import type { Fine } from '../payment/payment.types';

export type FineStatusTone = 'warning' | 'primary' | 'success' | 'danger' | 'neutral';

export type FineStatusPresentation = {
  label: string;
  tone: FineStatusTone;
};

export const FINE_STATUS_TONES: Record<
  FineStatusTone,
  { background: string; text: string }
> = {
  warning: { background: colors.warningBg, text: colors.warning },
  primary: { background: colors.primarySoft, text: colors.primaryDark },
  success: { background: colors.successBg, text: colors.success },
  danger: { background: colors.dangerBg, text: colors.danger },
  neutral: { background: colors.neutralBg, text: colors.neutral },
};

export function getFineStatusPresentation(
  status: FineStatus | string | null | undefined,
): FineStatusPresentation | null {
  if (status === 'unpaid') return { label: 'Belum dibayar', tone: 'warning' };
  if (status === 'pending') return { label: 'Menunggu pembayaran', tone: 'primary' };
  if (status === 'paid') return { label: 'Lunas', tone: 'success' };
  if (status === 'failed') return { label: 'Gagal', tone: 'danger' };
  if (status === 'cancelled') return { label: 'Dibatalkan', tone: 'neutral' };
  return null;
}

export function formatFineAmount(amount: unknown): string | null {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) return null;
  return `Rp${amount.toLocaleString('id-ID')}`;
}

const FINE_PRIORITY: Record<FineStatus, number> = {
  unpaid: 0,
  pending: 1,
  failed: 2,
  paid: 3,
  cancelled: 4,
};

/**
 * Memetakan dokumen `fines` Firestore (dibaca read-only) ke kontrak `FineSummary`
 * yang dipakai panel detail tagihan (S4-UI-18). Tidak ada nominal/status yang
 * dihitung ulang di frontend.
 */
export function toFineSummary(fine: Fine): FineSummary {
  return {
    fineId: fine.id,
    uid: fine.uid,
    sessionId: fine.sessionId,
    attendanceId: fine.attendanceId,
    amount: fine.amount,
    currency: fine.currency,
    status: fine.status,
    createdAt: fine.createdAt,
    reason: fine.reason?.trim() ?? '',
  };
}

/**
 * Memilih satu tagihan representatif untuk panel ringkas sesi: prioritaskan
 * tagihan yang masih perlu ditindaklanjuti, lalu yang paling baru.
 */
export function selectSessionFineSummary(fines: readonly Fine[]): FineSummary | null {
  if (fines.length === 0) return null;
  const [primary] = [...fines].sort((a, b) => {
    const priorityDiff = FINE_PRIORITY[a.status] - FINE_PRIORITY[b.status];
    if (priorityDiff !== 0) return priorityDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
  return toFineSummary(primary);
}
