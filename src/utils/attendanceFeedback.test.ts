import { resolveConfirmationModalConfig } from '../components/ConfirmationModal';
import { colors } from '../theme';
import {
  buildAttendanceErrorModal,
  buildAttendanceSuccessModal,
  canStartAttendanceSubmit,
} from './attendanceFeedback';

describe('attendanceFeedback', () => {
  it('formats a success popup with class name, WIB time, and optional detail', () => {
    const modal = buildAttendanceSuccessModal({
      practicumName: 'Pembelajaran Mesin',
      className: 'D1',
      attendedAtIso: '2026-12-03T11:30:00.000Z',
      detail: 'Jarak 12 meter dari laboratorium.',
    });

    expect(modal.tone).toBe('success');
    expect(modal.title).toBe('Presensi berhasil');
    expect(modal.message).toContain('Pembelajaran Mesin · Kelas D1');
    expect(modal.message).toMatch(/Waktu presensi: \d{2}[.:]\d{2} WIB/);
    expect(modal.message).toContain('Jarak 12 meter dari laboratorium.');
  });

  it('falls back cleanly when className or detail is missing', () => {
    const modal = buildAttendanceSuccessModal({
      practicumName: 'Struktur Data',
      attendedAtIso: '2026-12-03T11:30:00.000Z',
    });

    expect(modal.tone).toBe('success');
    expect(modal.title).toBe('Presensi berhasil');
    expect(modal.message.split('\n')).toHaveLength(2);
    expect(modal.message).toContain('Struktur Data');
  });

  it('formats an error popup with custom reason or default fallback', () => {
    expect(buildAttendanceErrorModal('Lokasi di luar radius laboratorium.')).toEqual({
      tone: 'error',
      title: 'Presensi tidak berhasil',
      message: 'Lokasi di luar radius laboratorium.',
    });

    expect(buildAttendanceErrorModal('')).toEqual({
      tone: 'error',
      title: 'Presensi tidak berhasil',
      message: 'Presensi tidak berhasil. Silakan coba lagi.',
    });
  });

  it('prevents double submission while busy or when a result popup is visible', () => {
    expect(canStartAttendanceSubmit({ busy: false, modalVisible: false })).toBe(true);
    expect(canStartAttendanceSubmit({ busy: true, modalVisible: false })).toBe(false);
    expect(canStartAttendanceSubmit({ busy: false, modalVisible: true })).toBe(false);
    expect(canStartAttendanceSubmit({ busy: true, modalVisible: true })).toBe(false);
  });
});

describe('resolveConfirmationModalConfig', () => {
  it('preserves existing default ConfirmationModal appearance and cancel button', () => {
    expect(resolveConfirmationModalConfig({})).toEqual({
      iconName: 'help-circle-outline',
      iconColor: colors.primary,
      iconVariant: 'default',
      buttonVariant: 'confirm',
      showCancel: true,
    });

    expect(resolveConfirmationModalConfig({ destructive: true })).toEqual({
      iconName: 'alert-circle-outline',
      iconColor: colors.danger,
      iconVariant: 'danger',
      buttonVariant: 'destructive',
      showCancel: true,
    });
  });

  it('supports success and error tones with single primary action when hideCancel is true', () => {
    expect(resolveConfirmationModalConfig({ tone: 'success', hideCancel: true })).toEqual({
      iconName: 'checkmark-circle-outline',
      iconColor: colors.success,
      iconVariant: 'success',
      buttonVariant: 'confirm',
      showCancel: false,
    });

    expect(resolveConfirmationModalConfig({ tone: 'error', hideCancel: true })).toEqual({
      iconName: 'alert-circle-outline',
      iconColor: colors.danger,
      iconVariant: 'danger',
      buttonVariant: 'confirm',
      showCancel: false,
    });
  });
});
