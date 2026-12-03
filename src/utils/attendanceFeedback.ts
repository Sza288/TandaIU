import { formatTime } from './format';

export type AttendanceResultModalState = {
  tone: 'success' | 'error';
  title: string;
  message: string;
};

type SuccessModalInput = {
  practicumName?: string | null;
  className?: string | null;
  attendedAtIso: string;
  detail?: string | null;
};

export function buildAttendanceSuccessModal({
  practicumName,
  className,
  attendedAtIso,
  detail,
}: SuccessModalInput): AttendanceResultModalState {
  const normalizedName = practicumName?.trim() || 'Praktikum';
  const normalizedClass = className?.trim();
  const classLine = normalizedClass
    ? `${normalizedName} · Kelas ${normalizedClass}`
    : normalizedName;
  const timeLabel = formatTime(attendedAtIso);
  const timeLine = `Waktu presensi: ${timeLabel} WIB`;
  const normalizedDetail = detail?.trim();

  const lines = [classLine, timeLine];
  if (normalizedDetail) {
    lines.push(normalizedDetail);
  }

  return {
    tone: 'success',
    title: 'Presensi berhasil',
    message: lines.join('\n'),
  };
}

export function buildAttendanceErrorModal(
  reason?: string | null,
  title = 'Presensi tidak berhasil',
): AttendanceResultModalState {
  return {
    tone: 'error',
    title,
    message: reason?.trim() || 'Presensi tidak berhasil. Silakan coba lagi.',
  };
}

export function canStartAttendanceSubmit({
  busy,
  modalVisible,
}: {
  busy: boolean;
  modalVisible: boolean;
}): boolean {
  return !busy && !modalVisible;
}
