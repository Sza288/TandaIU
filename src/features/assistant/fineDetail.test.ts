import { colors } from '../../theme';
import {
  FINE_STATUS_TONES,
  formatFineAmount,
  getFineStatusPresentation,
  getMockFineSummaryForSession,
  MOCK_FINE_SUMMARIES,
} from './fineDetail';

describe('getFineStatusPresentation', () => {
  it.each([
    ['unpaid', 'Belum dibayar', 'warning'],
    ['pending', 'Menunggu pembayaran', 'primary'],
    ['paid', 'Lunas', 'success'],
    ['failed', 'Gagal', 'danger'],
    ['cancelled', 'Dibatalkan', 'neutral'],
  ] as const)('memetakan %s ke label dan tone', (status, label, tone) => {
    expect(getFineStatusPresentation(status)).toEqual({ label, tone });
  });

  it('mengembalikan null untuk status tidak dikenal', () => {
    expect(getFineStatusPresentation(undefined)).toBeNull();
    expect(getFineStatusPresentation('success')).toBeNull();
  });

  it('memakai token warna tema', () => {
    expect(FINE_STATUS_TONES.warning).toEqual({
      background: colors.warningBg,
      text: colors.warning,
    });
    expect(FINE_STATUS_TONES.primary).toEqual({
      background: colors.primarySoft,
      text: colors.primaryDark,
    });
    expect(FINE_STATUS_TONES.success).toEqual({
      background: colors.successBg,
      text: colors.success,
    });
    expect(FINE_STATUS_TONES.danger).toEqual({
      background: colors.dangerBg,
      text: colors.danger,
    });
    expect(FINE_STATUS_TONES.neutral).toEqual({
      background: colors.neutralBg,
      text: colors.neutral,
    });
  });
});

describe('formatFineAmount', () => {
  it('memformat integer Rupiah tanpa desimal', () => {
    expect(formatFineAmount(25000)).toBe('Rp25.000');
    expect(formatFineAmount(1000000)).toBe('Rp1.000.000');
  });

  it.each([undefined, null, 0, -1, 1000.5, Number.NaN, '25000'])(
    'menolak amount bukan integer positif: %p',
    (amount) => {
      expect(formatFineAmount(amount)).toBeNull();
    },
  );
});

describe('mock FineSummary', () => {
  it('hanya berisi fixture IDR integer', () => {
    expect(MOCK_FINE_SUMMARIES.length).toBeGreaterThan(0);
    for (const fine of MOCK_FINE_SUMMARIES) {
      expect(Number.isSafeInteger(fine.amount)).toBe(true);
      expect(fine.currency).toBe('IDR');
      expect(['unpaid', 'pending', 'paid', 'failed', 'cancelled']).toContain(fine.status);
    }
  });

  it('mengambil fixture berdasarkan sesi dan uid', () => {
    expect(getMockFineSummaryForSession('ses-01')?.uid).toBe('uid-123');
    expect(getMockFineSummaryForSession('ses-01', 'uid-456')?.status).toBe('paid');
    expect(getMockFineSummaryForSession('ses-02')).toBeNull();
    expect(getMockFineSummaryForSession('')).toBeNull();
  });
});
