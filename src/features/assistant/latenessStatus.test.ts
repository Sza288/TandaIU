import { colors } from '../../theme';
import {
  formatGraceDeadlineLabel,
  getLateStatusPresentation,
  LATE_STATUS_TONES,
} from './latenessStatus';

describe('getLateStatusPresentation', () => {
  it('memetakan tepat_waktu ke label dan tone sukses', () => {
    expect(getLateStatusPresentation('tepat_waktu')).toEqual({
      label: 'Tepat waktu',
      tone: 'success',
    });
  });

  it('memetakan terlambat ke label dan tone peringatan', () => {
    expect(getLateStatusPresentation('terlambat')).toEqual({
      label: 'Terlambat',
      tone: 'warning',
    });
  });

  it.each([undefined, null, '', 'unknown', 'hadir', 'TEPAT_WAKTU'])(
    'mengembalikan null untuk lateStatus lama atau tidak dikenal: %p',
    (lateStatus) => {
      expect(getLateStatusPresentation(lateStatus)).toBeNull();
    },
  );

  it('memakai token warna tema untuk kedua tone', () => {
    expect(LATE_STATUS_TONES.success).toEqual({
      background: colors.successBg,
      text: colors.success,
    });
    expect(LATE_STATUS_TONES.warning).toEqual({
      background: colors.warningBg,
      text: colors.warning,
    });
  });
});

describe('formatGraceDeadlineLabel', () => {
  it('menampilkan batas grace dalam WIB', () => {
    expect(formatGraceDeadlineLabel('2026-12-01T02:00:00.000Z')).toBe('Batas grace: 09:00 WIB');
  });

  it.each([undefined, null, '', '   ', 'bukan-tanggal'])(
    'mengembalikan null untuk batas grace kosong atau invalid: %p',
    (value) => {
      expect(formatGraceDeadlineLabel(value)).toBeNull();
    },
  );
});
