import { colors } from '../../theme';
import type { LateStatus } from '../../types';
import { formatTime } from '../../utils/format';

export type LateStatusTone = 'success' | 'warning';

export type LateStatusPresentation = {
  label: string;
  tone: LateStatusTone;
};

export const LATE_STATUS_TONES: Record<LateStatusTone, { background: string; text: string }> = {
  success: { background: colors.successBg, text: colors.success },
  warning: { background: colors.warningBg, text: colors.warning },
};

export function getLateStatusPresentation(
  lateStatus: LateStatus | string | null | undefined,
): LateStatusPresentation | null {
  if (lateStatus === 'tepat_waktu') return { label: 'Tepat waktu', tone: 'success' };
  if (lateStatus === 'terlambat') return { label: 'Terlambat', tone: 'warning' };
  return null;
}

export function formatGraceDeadlineLabel(
  graceDeadlineAt: string | null | undefined,
): string | null {
  if (typeof graceDeadlineAt !== 'string' || !graceDeadlineAt.trim()) return null;
  const time = formatTime(graceDeadlineAt);
  if (time === '--:--') return null;
  return `Batas grace: ${time} WIB`;
}
