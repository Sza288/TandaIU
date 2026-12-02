import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  isFinePayable,
  isFineStatus,
  isPaymentStatus,
  type Fine,
  type Payment,
} from '../features/payment/payment.types';
import {
  canStartPayment,
  formatRupiah,
  isOutstandingFine,
  latestPaymentForFine,
  paymentStatusHint,
  pendingPaymentForFine,
  sumOutstandingFines,
} from '../features/payment/payment.utils';
import {
  fineDetailHref,
  PAYMENT_ROUTES,
  paymentDetailHref,
  paymentHistoryHref,
} from '../features/payment/paymentRoutes';
import {
  createFinePayment,
  getPaymentErrorMessage,
  isSafeMidtransRedirectUrl,
  loadCachedFines,
  loadCachedPayments,
  openMidtransCheckout,
  PaymentServiceError,
  subscribeToFines,
  subscribeToPayments,
  verifyPayment,
} from '../services/paymentService';
import {
  decidePermit,
  describeDecisionOutcome,
} from '../services/permitDecisionService';
import { closeSession, openSession } from '../services/sessionControlService';
import { syncPendingPayments } from '../hooks/usePendingPaymentSync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(),
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((_db, name) => ({ path: name })),
  query: jest.fn((ref, ...constraints) => ({ ref, constraints })),
  where: jest.fn((field, op, value) => ({ field, op, value })),
  onSnapshot: jest.fn(),
}));

jest.mock('firebase/functions', () => {
  const callables = new Map<string, jest.Mock>();
  return {
    httpsCallable: jest.fn((_functions, name: string) => {
      const fn = jest.fn();
      callables.set(name, fn);
      return fn;
    }),
    __mockCallables: callables,
  };
});

const mockCallables = (
  jest.requireMock('firebase/functions') as { __mockCallables: Map<string, jest.Mock> }
).__mockCallables;

jest.mock('../lib/firebase', () => ({
  db: {},
  functions: {},
}));

describe('payment types, utils, and routes', () => {
  const sampleFines: Fine[] = [
    {
      id: 'ses-1_u1',
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 15000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: '2026-11-29T08:00:00.000Z',
    },
    {
      id: 'ses-2_u1',
      uid: 'u1',
      sessionId: 'ses-2',
      attendanceId: 'ses-2_u1',
      amount: 10000,
      currency: 'IDR',
      status: 'paid',
      createdAt: '2026-11-28T08:00:00.000Z',
    },
    {
      id: 'ses-3_u1',
      uid: 'u1',
      sessionId: 'ses-3',
      attendanceId: 'ses-3_u1',
      amount: 5000,
      currency: 'IDR',
      status: 'failed',
      createdAt: '2026-11-27T08:00:00.000Z',
    },
    {
      id: 'ses-4_u1',
      uid: 'u1',
      sessionId: 'ses-4',
      attendanceId: 'ses-4_u1',
      amount: 20000,
      currency: 'IDR',
      status: 'cancelled',
      createdAt: '2026-11-26T08:00:00.000Z',
    },
  ];

  const samplePayments: Payment[] = [
    {
      id: 'pay-1',
      fineId: 'ses-1_u1',
      uid: 'u1',
      sessionId: 'ses-1',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-1',
      status: 'failed',
      amount: 15000,
      currency: 'IDR',
      createdAt: '2026-11-29T08:05:00.000Z',
      updatedAt: '2026-11-29T08:06:00.000Z',
    },
    {
      id: 'pay-2',
      fineId: 'ses-1_u1',
      uid: 'u1',
      sessionId: 'ses-1',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-2',
      status: 'pending',
      amount: 15000,
      currency: 'IDR',
      createdAt: '2026-11-29T08:10:00.000Z',
      updatedAt: '2026-11-29T08:10:00.000Z',
    },
  ];

  it('validates status guards and payable flags', () => {
    expect(isFineStatus('unpaid')).toBe(true);
    expect(isFineStatus('unknown')).toBe(false);
    expect(isPaymentStatus('expired')).toBe(true);
    expect(isPaymentStatus('payment_action_required')).toBe(false);
    expect(isFinePayable('unpaid')).toBe(true);
    expect(isFinePayable('failed')).toBe(true);
    expect(isFinePayable('cancelled')).toBe(false);
    expect(isFinePayable('paid')).toBe(false);
    expect(canStartPayment('pending')).toBe(true);
    expect(canStartPayment('cancelled')).toBe(false);
  });

  it('formats Rupiah and computes outstanding totals and latest payments', () => {
    expect(formatRupiah(15000)).toBe('Rp15.000');
    expect(formatRupiah(0)).toBe('Rp0');
    expect(formatRupiah(Number.NaN)).toBe('Rp-');
    expect(isOutstandingFine(sampleFines[0])).toBe(true);
    expect(isOutstandingFine(sampleFines[1])).toBe(false);
    expect(isOutstandingFine(sampleFines[3])).toBe(false);
    expect(sumOutstandingFines(sampleFines)).toBe(20000);
    expect(latestPaymentForFine(samplePayments, 'ses-1_u1')?.id).toBe('pay-2');
    expect(pendingPaymentForFine(samplePayments, 'ses-1_u1')?.id).toBe('pay-2');
    expect(paymentStatusHint('success')).toContain('verifikasi backend');
  });

  it('builds safe payment and fine route hrefs', () => {
    expect(PAYMENT_ROUTES.fineList).toBe('/praktikan/fines');
    expect(fineDetailHref('ses-1_u1')).toBe('/praktikan/fines/ses-1_u1');
    expect(paymentHistoryHref()).toBe('/praktikan/payments');
    expect(paymentHistoryHref('pay-2')).toBe('/praktikan/payments?paymentId=pay-2');
    expect(paymentDetailHref('pay-2')).toBe('/praktikan/payments/pay-2');
  });
});

describe('paymentService, sessionControlService, and permitDecisionService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('validates Midtrans redirect URLs strictly', async () => {
    expect(isSafeMidtransRedirectUrl('https://app.sandbox.midtrans.com/snap/v4/redirection/tok')).toBe(true);
    expect(isSafeMidtransRedirectUrl('http://app.sandbox.midtrans.com/snap/v4/redirection/tok')).toBe(false);
    expect(isSafeMidtransRedirectUrl('https://phishing.example/midtrans.com')).toBe(false);

    await expect(openMidtransCheckout('https://evil.example/pay')).rejects.toBeInstanceOf(
      PaymentServiceError,
    );
    await openMidtransCheckout('https://app.sandbox.midtrans.com/snap/v4/redirection/tok');
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(1);
  });

  it('calls backend callables for createFinePayment and verifyPayment', async () => {
    expect(httpsCallable).toBeDefined();
    const createFn = mockCallables.get('createFinePayment')!;
    const verifyFn = mockCallables.get('verifyPayment')!;

    createFn.mockResolvedValueOnce({
      data: {
        paymentId: 'pay-1',
        gatewayOrderId: 'TND-1',
        transactionToken: 'tok-1',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/tok-1',
        paymentStatus: 'pending',
      },
    });
    const created = await createFinePayment('ses-1_u1');
    expect(created.paymentId).toBe('pay-1');
    expect(createFn).toHaveBeenCalledWith({ fineId: 'ses-1_u1' });

    verifyFn.mockResolvedValueOnce({
      data: {
        paymentId: 'pay-1',
        paymentStatus: 'success',
        amount: 15000,
        currency: 'IDR',
        verifiedAt: '2026-11-29T09:00:00.000Z',
      },
    });
    const verified = await verifyPayment('pay-1');
    expect(verified.paymentStatus).toBe('success');
    expect(verified.currency).toBe('IDR');

    createFn.mockRejectedValueOnce({ code: 'functions/permission-denied', message: 'Forbidden' });
    await expect(createFinePayment('ses-1_u2')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(getPaymentErrorMessage({ code: 'functions/unauthenticated' })).toContain('Sesi login');
  });

  it('filters invalid Firestore records and persists caches for offline history', async () => {
    const onSnapshotMock = onSnapshot as jest.Mock;
    onSnapshotMock.mockImplementationOnce((_q, onNext) => {
      onNext({
        docs: [
          {
            id: 'ses-1_u1',
            data: () => ({
              uid: 'u1',
              sessionId: 'ses-1',
              attendanceId: 'ses-1_u1',
              amount: 15000,
              currency: 'IDR',
              status: 'unpaid',
              createdAt: '2026-11-29T08:00:00.000Z',
            }),
          },
          {
            id: 'bad-fine',
            data: () => ({
              uid: 'u1',
              amount: 15.5,
              currency: 'USD',
              status: 'unpaid',
            }),
          },
        ],
      });
      return jest.fn();
    });

    const receivedFines: Fine[] = [];
    subscribeToFines('u1', (items) => receivedFines.push(...items));
    expect(receivedFines).toHaveLength(1);
    expect(receivedFines[0].id).toBe('ses-1_u1');
    expect(AsyncStorage.setItem).toHaveBeenCalled();

    onSnapshotMock.mockImplementationOnce((_q, onNext) => {
      onNext({
        docs: [
          {
            id: 'pay-1',
            data: () => ({
              fineId: 'ses-1_u1',
              uid: 'u1',
              sessionId: 'ses-1',
              gateway: 'midtrans',
              gatewayOrderId: 'TND-1',
              status: 'success',
              amount: 15000,
              currency: 'IDR',
              createdAt: '2026-11-29T08:10:00.000Z',
              updatedAt: '2026-11-29T08:12:00.000Z',
              paymentType: 'qris',
            }),
          },
        ],
      });
      return jest.fn();
    });

    const receivedPayments: Payment[] = [];
    subscribeToPayments('u1', (items) => receivedPayments.push(...items));
    expect(receivedPayments).toHaveLength(1);
    expect(receivedPayments[0].paymentType).toBe('qris');

    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(receivedFines));
    expect(await loadCachedFines('u1')).toHaveLength(1);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(receivedPayments));
    expect(await loadCachedPayments('u1')).toHaveLength(1);
  });

  it('calls backend callables for openSession, closeSession, and decidePermit', async () => {
    const openFn = mockCallables.get('openSession')!;
    const closeFn = mockCallables.get('closeSession')!;
    const permitFn = mockCallables.get('reviewPermitDecision')!;

    openFn.mockResolvedValueOnce({ data: { ok: true } });
    expect(await openSession('ses-1')).toEqual({ ok: true });
    expect(await openSession('   ')).toEqual({ ok: false, reason: 'Identitas sesi tidak valid.' });

    closeFn.mockRejectedValueOnce({ code: 'functions/permission-denied' });
    expect(await closeSession('ses-1')).toEqual({
      ok: false,
      reason: 'Anda tidak memiliki kewenangan terhadap sesi ini.',
    });

    permitFn.mockResolvedValueOnce({
      data: {
        ok: true,
        permitId: 'ses-1_u1',
        status: 'approved',
        attendanceStatus: 'izin',
        fineStatus: 'cancelled',
        cancellation: 'cancelled',
        reconciliationRequired: false,
        alreadyDecided: false,
      },
    });
    const decision = await decidePermit('ses-1_u1', 'approved');
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(describeDecisionOutcome(decision.result)).toContain('tagihan terkait dibatalkan');
    }
  });

  it('auto-verifies pending payments via backend with cooldown deduplication and never fabricates success on error', async () => {
    const verifyMock = jest
      .fn()
      .mockResolvedValueOnce({
        paymentId: 'pay-pending-1',
        paymentStatus: 'success',
        amount: 5000,
        currency: 'IDR',
        verifiedAt: '2026-12-01T15:37:00.000Z',
      })
      .mockRejectedValueOnce(new Error('network unavailable'));

    const lastAttemptById = new Map<string, number>();
    const paymentsList = [
      { id: 'pay-pending-1', status: 'pending' as const },
      { id: 'pay-done-2', status: 'success' as const },
      { id: 'pay-failed-3', status: 'failed' as const },
    ];

    const first = await syncPendingPayments({
      payments: paymentsList,
      verify: verifyMock,
      lastAttemptById,
      nowMs: 10_000,
      cooldownMs: 5_000,
    });
    expect(verifyMock).toHaveBeenCalledTimes(1);
    expect(verifyMock).toHaveBeenCalledWith('pay-pending-1');
    expect(first).toHaveLength(1);
    expect(first[0].paymentStatus).toBe('success');

    // Within cooldown: skipped without hammering backend
    const throttled = await syncPendingPayments({
      payments: paymentsList,
      verify: verifyMock,
      lastAttemptById,
      nowMs: 12_000,
      cooldownMs: 5_000,
    });
    expect(verifyMock).toHaveBeenCalledTimes(1);
    expect(throttled).toHaveLength(0);

    // After cooldown & backend error: returns empty (never fabricates success)
    const afterError = await syncPendingPayments({
      payments: paymentsList,
      verify: verifyMock,
      lastAttemptById,
      nowMs: 20_000,
      cooldownMs: 5_000,
    });
    expect(verifyMock).toHaveBeenCalledTimes(2);
    expect(afterError).toHaveLength(0);
  });
});
