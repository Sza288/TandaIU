import { colors } from '../../theme';
import type { FineStatus, FineSummary } from '../../types';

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

export const MOCK_FINE_SUMMARIES: readonly FineSummary[] = [
  {
    fineId: 'ses-01_uid-123',
    uid: 'uid-123',
    sessionId: 'ses-01',
    attendanceId: 'ses-01_uid-123',
    amount: 25000,
    currency: 'IDR',
    status: 'unpaid',
    createdAt: '2026-12-01T08:20:00.000Z',
    reason: 'Keterlambatan presensi praktikum',
  },
  {
    fineId: 'ses-01_uid-456',
    uid: 'uid-456',
    sessionId: 'ses-01',
    attendanceId: 'ses-01_uid-456',
    amount: 30000,
    currency: 'IDR',
    status: 'paid',
    createdAt: '2026-12-01T08:21:00.000Z',
    reason: 'Keterlambatan presensi praktikum',
  },
];

export function getMockFineSummaryForSession(
  sessionId: string | null | undefined,
  uid?: string | null,
): FineSummary | null {
  const normalizedSessionId = sessionId?.trim() ?? '';
  if (!normalizedSessionId) return null;
  const normalizedUid = uid?.trim() ?? '';
  return MOCK_FINE_SUMMARIES.find(
    (fine) =>
      fine.sessionId === normalizedSessionId &&
      (!normalizedUid || fine.uid === normalizedUid),
  ) ?? null;
}
