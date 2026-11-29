import type { FineSummary, PaymentSummary } from '../../types';

export type FinancialHistoryMode = 'hari' | 'minggu' | 'bulan';

export type FinancialHistoryFilter = {
  from: string;
  to: string;
  mode: FinancialHistoryMode;
};

export type FinancialHistoryData = {
  fines: FineSummary[];
  payments: PaymentSummary[];
};

export type FinancialHistoryListener = (data: FinancialHistoryData) => void;
export type FinancialHistoryErrorHandler = (message: string) => void;

function daysAgo(days: number, now = new Date()): string {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

export function buildMockFinancialHistory(now = new Date()): FinancialHistoryData {
  const fines: FineSummary[] = [
    {
      fineId: 'session-1_uid-1',
      sessionId: 'session-1',
      praktikanId: 'uid-1',
      praktikanName: 'Aisyah Putri',
      amount: 25000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: daysAgo(1, now),
    },
    {
      fineId: 'session-2_uid-2',
      sessionId: 'session-2',
      praktikanId: 'uid-2',
      praktikanName: 'Bima Saputra',
      amount: 15000,
      currency: 'IDR',
      status: 'paid',
      createdAt: daysAgo(4, now),
    },
    {
      fineId: 'session-3_uid-3',
      sessionId: 'session-3',
      praktikanId: 'uid-3',
      praktikanName: 'Citra Lestari',
      amount: 30000,
      currency: 'IDR',
      status: 'pending',
      createdAt: daysAgo(9, now),
    },
    {
      fineId: 'session-4_uid-4',
      sessionId: 'session-4',
      praktikanId: 'uid-4',
      praktikanName: 'Dimas Anggara',
      amount: 20000,
      currency: 'IDR',
      status: 'failed',
      createdAt: daysAgo(16, now),
    },
    {
      fineId: 'session-5_uid-5',
      sessionId: 'session-5',
      praktikanId: 'uid-5',
      praktikanName: 'Eka Wulandari',
      amount: 10000,
      currency: 'IDR',
      status: 'paid',
      createdAt: daysAgo(22, now),
    },
    {
      fineId: 'session-6_uid-6',
      sessionId: 'session-6',
      praktikanId: 'uid-6',
      praktikanName: 'Fajar Ramadhan',
      amount: 35000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: daysAgo(33, now),
    },
  ];

  const payments: PaymentSummary[] = [
    {
      paymentId: 'payment-1',
      fineId: 'session-2_uid-2',
      amount: 15000,
      currency: 'IDR',
      status: 'success',
      createdAt: daysAgo(3, now),
    },
    {
      paymentId: 'payment-2',
      fineId: 'session-3_uid-3',
      amount: 30000,
      currency: 'IDR',
      status: 'pending',
      createdAt: daysAgo(8, now),
    },
    {
      paymentId: 'payment-3',
      fineId: 'session-4_uid-4',
      amount: 20000,
      currency: 'IDR',
      status: 'failed',
      createdAt: daysAgo(15, now),
    },
    {
      paymentId: 'payment-4',
      fineId: 'session-5_uid-5',
      amount: 10000,
      currency: 'IDR',
      status: 'success',
      createdAt: daysAgo(21, now),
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
    payments: data.payments.filter((item) => inRange(item.createdAt)),
  };
}

export function subscribeToFinancialHistory(
  filter: FinancialHistoryFilter,
  onData: FinancialHistoryListener,
  _onError?: FinancialHistoryErrorHandler,
): () => void {
  // Mock contract: data dibangun lokal sampai adapter fines/payments nyata dari
  // Olive/Jura tersedia.
  onData(filterFinancialHistory(buildMockFinancialHistory(), filter));
  return () => undefined;
}
