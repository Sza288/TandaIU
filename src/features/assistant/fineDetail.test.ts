import { colors } from '../../theme';
import type { Fine } from '../payment/payment.types';
import {
  FINE_STATUS_TONES,
  formatFineAmount,
  getFineStatusPresentation,
  selectSessionFineSummary,
  toFineSummary,
} from './fineDetail';

const paidFine: Fine = {
  id: 'ses-01_uid-456',
  uid: 'uid-456',
  sessionId: 'ses-01',
  attendanceId: 'ses-01_uid-456',
  amount: 30000,
  currency: 'IDR',
  status: 'paid',
  createdAt: '2026-12-01T08:21:00.000Z',
  reason: 'Keterlambatan presensi praktikum',
};

const unpaidFine: Fine = {
  id: 'ses-01_uid-123',
  uid: 'uid-123',
  sessionId: 'ses-01',
  attendanceId: 'ses-01_uid-123',
  amount: 25000,
  currency: 'IDR',
  status: 'unpaid',
  createdAt: '2026-12-01T08:20:00.000Z',
  reason: 'Keterlambatan presensi praktikum',
};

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

describe('toFineSummary', () => {
  it('memetakan dokumen Fine ke kontrak FineSummary tanpa mengubah nominal/status', () => {
    expect(toFineSummary(unpaidFine)).toEqual({
      fineId: 'ses-01_uid-123',
      uid: 'uid-123',
      sessionId: 'ses-01',
      attendanceId: 'ses-01_uid-123',
      amount: 25000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: '2026-12-01T08:20:00.000Z',
      reason: 'Keterlambatan presensi praktikum',
    });
  });

  it('mengosongkan alasan bila dokumen tidak menyimpannya', () => {
    expect(toFineSummary({ ...unpaidFine, reason: undefined }).reason).toBe('');
    expect(toFineSummary({ ...unpaidFine, reason: '  ' }).reason).toBe('');
  });
});

describe('selectSessionFineSummary', () => {
  it('mengembalikan null saat sesi belum memiliki tagihan', () => {
    expect(selectSessionFineSummary([])).toBeNull();
  });

  it('memprioritaskan tagihan yang masih perlu ditindaklanjuti', () => {
    expect(selectSessionFineSummary([paidFine, unpaidFine])?.fineId).toBe(unpaidFine.id);
  });

  it('memilih tagihan terbaru bila prioritas status sama', () => {
    const newerUnpaid: Fine = {
      ...unpaidFine,
      id: 'ses-01_uid-789',
      createdAt: '2026-12-02T08:20:00.000Z',
    };
    expect(selectSessionFineSummary([unpaidFine, newerUnpaid])?.fineId).toBe(newerUnpaid.id);
  });
});
