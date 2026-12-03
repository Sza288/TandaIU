import type { FineSummary, PaymentResult } from '../../types';

export type FinancialHistoryMode = 'hari' | 'minggu' | 'bulan';

export type FinancialHistoryFilter = {
  from: string;
  to: string;
  mode: FinancialHistoryMode;
};

export type FinancialHistoryData = {
  fines: FineSummary[];
  payments: PaymentResult[];
};

export type FinancialHistoryListener = (data: FinancialHistoryData) => void;
export type FinancialHistoryErrorHandler = (message: string) => void;

function daysAgo(days: number, now = new Date()): string {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

const MOCK_DIRECTORY: Record<string, { name: string; studentCode: string }> = {
  'uid-1': { name: 'Aisyah Putri', studentCode: '24060124120001' },
  'uid-2': { name: 'Bima Saputra', studentCode: '24060124120002' },
  'uid-3': { name: 'Citra Lestari', studentCode: '24060124120003' },
  'uid-4': { name: 'Dimas Anggara', studentCode: '24060124120004' },
  'uid-5': { name: 'Eka Wulandari', studentCode: '24060124120005' },
  'uid-6': { name: 'Fajar Ramadhan', studentCode: '24060124120006' },
};

const MOCK_SESSIONS: Record<string, { sessionLabel: string; laboratoryName: string }> = {
  'session-1': { sessionLabel: 'Basis Data · Pertemuan 4', laboratoryName: 'Lab Basis Data B' },
  'session-2': { sessionLabel: 'Struktur Data · Pertemuan 3', laboratoryName: 'Lab Pemrograman C' },
  'session-3': { sessionLabel: 'Jaringan Komputer · Pertemuan 2', laboratoryName: 'Lab Jaringan D' },
  'session-4': { sessionLabel: 'Basis Data · Pertemuan 2', laboratoryName: 'Lab Basis Data B' },
  'session-5': { sessionLabel: 'Pemrograman Web · Pertemuan 1', laboratoryName: 'Lab Pemrograman C' },
  'session-6': { sessionLabel: 'Sistem Operasi · Pertemuan 1', laboratoryName: 'Lab Jaringan D' },
};

export function resolveMockStudentName(uid: string): string {
  return MOCK_DIRECTORY[uid]?.name ?? uid;
}

export function resolveMockSessionMeta(sessionId: string): {
  sessionLabel: string;
  laboratoryName: string;
} {
  return MOCK_SESSIONS[sessionId] ?? {
    sessionLabel: `Sesi ${sessionId}`,
    laboratoryName: 'Laboratorium',
  };
}

export function buildMockFinancialHistory(now = new Date()): FinancialHistoryData {
  const fines: FineSummary[] = [
    {
      fineId: 'session-1_uid-1',
      uid: 'uid-1',
      sessionId: 'session-1',
      attendanceId: 'session-1_uid-1',
      amount: 25000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: daysAgo(1, now),
      reason: 'Keterlambatan presensi',
    },
    {
      fineId: 'session-2_uid-2',
      uid: 'uid-2',
      sessionId: 'session-2',
      attendanceId: 'session-2_uid-2',
      amount: 15000,
      currency: 'IDR',
      status: 'paid',
      createdAt: daysAgo(4, now),
      reason: 'Keterlambatan presensi',
    },
    {
      fineId: 'session-3_uid-3',
      uid: 'uid-3',
      sessionId: 'session-3',
      attendanceId: 'session-3_uid-3',
      amount: 30000,
      currency: 'IDR',
      status: 'pending',
      createdAt: daysAgo(9, now),
      reason: 'Keterlambatan presensi',
    },
    {
      fineId: 'session-4_uid-4',
      uid: 'uid-4',
      sessionId: 'session-4',
      attendanceId: 'session-4_uid-4',
      amount: 20000,
      currency: 'IDR',
      status: 'failed',
      createdAt: daysAgo(16, now),
      reason: 'Keterlambatan presensi',
    },
    {
      fineId: 'session-5_uid-5',
      uid: 'uid-5',
      sessionId: 'session-5',
      attendanceId: 'session-5_uid-5',
      amount: 10000,
      currency: 'IDR',
      status: 'paid',
      createdAt: daysAgo(22, now),
      reason: 'Keterlambatan presensi',
    },
    {
      fineId: 'session-6_uid-6',
      uid: 'uid-6',
      sessionId: 'session-6',
      attendanceId: 'session-6_uid-6',
      amount: 35000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: daysAgo(33, now),
      reason: 'Keterlambatan presensi',
    },
  ];

  const payments: PaymentResult[] = [
    {
      paymentId: 'payment-1',
      fineId: 'session-2_uid-2',
      uid: 'uid-2',
      sessionId: 'session-2',
      amount: 15000,
      currency: 'IDR',
      status: 'success',
      updatedAt: daysAgo(3, now),
    },
    {
      paymentId: 'payment-2',
      fineId: 'session-3_uid-3',
      uid: 'uid-3',
      sessionId: 'session-3',
      amount: 30000,
      currency: 'IDR',
      status: 'pending',
      updatedAt: daysAgo(8, now),
    },
    {
      paymentId: 'payment-3',
      fineId: 'session-4_uid-4',
      uid: 'uid-4',
      sessionId: 'session-4',
      amount: 20000,
      currency: 'IDR',
      status: 'failed',
      updatedAt: daysAgo(15, now),
    },
    {
      paymentId: 'payment-4',
      fineId: 'session-5_uid-5',
      uid: 'uid-5',
      sessionId: 'session-5',
      amount: 10000,
      currency: 'IDR',
      status: 'success',
      updatedAt: daysAgo(21, now),
    },
  ];

  return { fines, payments };
}

export function filterFinancialHistory(
  data: FinancialHistoryData,
  filter: FinancialHistoryFilter,
): FinancialHistoryData {
  const fromTime = Date.parse(filter.from);
  const toTime = Date.parse(filter.to);

  if (Number.isNaN(fromTime) || Number.isNaN(toTime)) {
    return data;
  }

  const inRange = (value: string) => {
    const time = Date.parse(value);
    return time >= fromTime && time <= toTime;
  };

  return {
    fines: data.fines.filter((item) => inRange(item.createdAt)),
    payments: data.payments.filter((item) => inRange(item.updatedAt)),
  };
}

export function subscribeToFinancialHistory(
  filter: FinancialHistoryFilter,
  onData: FinancialHistoryListener,
  onError?: FinancialHistoryErrorHandler,
): () => void {
  let active = true;
  let latestFines: FineSummary[] = [];
  let latestPayments: PaymentResult[] = [];
  const unsubs: (() => void)[] = [];

  const emit = () => {
    if (!active) return;
    onData(
      filterFinancialHistory(
        { fines: latestFines, payments: latestPayments },
        filter,
      ),
    );
  };

  void import('../../services/reportingService')
    .then(({ subscribeToAllFines, subscribeToAllPayments }) => {
      if (!active) return;
      unsubs.push(
        subscribeToAllFines(
          (fines) => {
            latestFines = fines.map((fine) => ({
              fineId: fine.id,
              uid: fine.uid,
              sessionId: fine.sessionId,
              attendanceId: fine.attendanceId,
              amount: fine.amount,
              currency: fine.currency,
              status: fine.status,
              createdAt: fine.createdAt,
              reason: fine.reason ?? 'Denda keterlambatan praktikum',
            }));
            emit();
          },
          onError,
        ),
        subscribeToAllPayments(
          (payments) => {
            latestPayments = payments.map((payment) => ({
              paymentId: payment.id,
              fineId: payment.fineId,
              uid: payment.uid,
              sessionId: payment.sessionId,
              amount: payment.amount,
              currency: payment.currency,
              status: payment.status,
              updatedAt: payment.updatedAt,
            }));
            emit();
          },
          onError,
        ),
      );
    })
    .catch(() => {
      if (active) {
        onError?.('Gagal memuat layanan riwayat keuangan.');
      }
    });

  return () => {
    active = false;
    unsubs.forEach((unsub) => unsub());
  };
}
