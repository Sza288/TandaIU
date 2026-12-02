import {
  BILLING_NOTIFICATION_TYPES,
  parseBillingNotificationPayload,
  resolveBillingNotificationNavigation,
  type BillingNotificationRoutes,
} from './billingNotificationRoute';

const injectedRoutes: BillingNotificationRoutes = {
  fineDetailHref: (fineId) => `/injected-fines/${encodeURIComponent(fineId)}`,
  finesListHref: () => '/injected-fines',
  paymentHistoryHref: (paymentId) =>
    paymentId
      ? `/injected-payments?paymentId=${encodeURIComponent(paymentId)}`
      : '/injected-payments',
};

describe('billingNotificationRoute', () => {
  it('mendefinisikan 4 tipe event tagihan dan pembayaran sesuai kontrak §10', () => {
    expect(BILLING_NOTIFICATION_TYPES).toEqual([
      'fine_created',
      'payment_success',
      'payment_failed',
      'payment_action_required',
    ]);
  });

  it('memparse payload fine dan payment serta membuang ID atau reasonCode tidak aman', () => {
    expect(
      parseBillingNotificationPayload({
        type: 'fine_created',
        fineId: 'ses-1_u1',
        sessionId: 'ses-1',
      }),
    ).toEqual({
      type: 'fine_created',
      fineId: 'ses-1_u1',
      sessionId: 'ses-1',
    });

    expect(
      parseBillingNotificationPayload({
        type: 'payment_failed',
        paymentId: '../evil',
        fineId: 'ses-1_u1',
        sessionId: 'ses-1',
        reasonCode: 'EXPIRED',
      }),
    ).toEqual({
      type: 'payment_failed',
      paymentId: null,
      fineId: 'ses-1_u1',
      sessionId: 'ses-1',
      reasonCode: 'EXPIRED',
    });
  });

  it('mengarahkan via rute injeksi untuk praktikan yang terautentikasi', () => {
    expect(
      resolveBillingNotificationNavigation({
        data: { type: 'fine_created', fineId: 'ses-1_u1', sessionId: 'ses-1' },
        role: 'praktikan',
        isAuthenticated: true,
        routes: injectedRoutes,
      }),
    ).toEqual({ kind: 'navigate', href: '/injected-fines/ses-1_u1' });

    expect(
      resolveBillingNotificationNavigation({
        data: {
          type: 'payment_success',
          paymentId: 'pay-1',
          fineId: 'ses-1_u1',
          sessionId: 'ses-1',
        },
        role: 'praktikan',
        isAuthenticated: true,
        routes: injectedRoutes,
      }),
    ).toEqual({ kind: 'navigate', href: '/injected-payments?paymentId=pay-1' });
  });

  it('tidak menebak rute saat konstanta rute Olivia belum diinjeksi (blocker)', () => {
    expect(
      resolveBillingNotificationNavigation({
        data: { type: 'fine_created', fineId: 'ses-1_u1', sessionId: 'ses-1' },
        role: 'praktikan',
        isAuthenticated: true,
      }),
    ).toEqual({ kind: 'ignore' });
  });

  it('menunda saat belum autentikasi dan mengabaikan role non-praktikan', () => {
    expect(
      resolveBillingNotificationNavigation({
        data: { type: 'payment_action_required', paymentId: 'pay-1' },
        role: null,
        isAuthenticated: false,
        routes: injectedRoutes,
      }),
    ).toEqual({ kind: 'defer' });

    expect(
      resolveBillingNotificationNavigation({
        data: { type: 'fine_created', fineId: 'ses-1_u1', sessionId: 'ses-1' },
        role: 'asprak',
        isAuthenticated: true,
        routes: injectedRoutes,
      }),
    ).toEqual({ kind: 'ignore' });
  });
});
