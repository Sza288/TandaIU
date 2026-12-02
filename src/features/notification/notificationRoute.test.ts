import {
  NOTIFICATION_TYPES,
  parseNotificationPayload,
  resolveNotificationNavigation,
} from './notificationRoute';

function resolve(
  data: Record<string, unknown> | null | undefined,
  role: 'asisten' | 'asprak' | 'praktikan' | null = 'praktikan',
  isAuthenticated = true,
) {
  return resolveNotificationNavigation({ data, role, isAuthenticated });
}

describe('notificationRoute', () => {
  it('mendefinisikan kontrak tipe payload', () => {
    expect(NOTIFICATION_TYPES).toEqual([
      'session_opened',
      'schedule_changed',
      'permit_result',
      'fine_created',
      'payment_success',
      'payment_failed',
      'payment_action_required',
    ]);
  });

  it('memparse payload dikenal dan membuang ID tidak aman', () => {
    expect(parseNotificationPayload({ type: ' session_opened ', sessionId: ' sess_1-2 ' })).toEqual({
      type: 'session_opened',
      sessionId: 'sess_1-2',
    });
    expect(parseNotificationPayload({ type: 'permit_result', permitId: '../auth/login' })).toEqual({
      type: 'permit_result',
      permitId: null,
    });
    expect(parseNotificationPayload(null)).toEqual({ type: 'unknown' });
    expect(parseNotificationPayload([] as unknown as Record<string, unknown>)).toEqual({
      type: 'unknown',
    });
  });

  it('memetakan session_opened ke detail sesi', () => {
    expect(resolve({ type: 'session_opened', sessionId: 'sess123' })).toEqual({
      kind: 'navigate',
      href: '/schedule/sess123',
    });
    expect(resolve({ type: 'session_opened', sessionId: 'sess_1-2', classId: 'cls1' })).toEqual({
      kind: 'navigate',
      href: '/schedule/sess_1-2',
    });
  });

  it('mengarahkan session_opened dengan ID invalid ke daftar sesi', () => {
    const invalidIds = [undefined, '', '   ', '../auth/login', 'a/b', 123, 'x'.repeat(129)];
    for (const sessionId of invalidIds) {
      expect(resolve({ type: 'session_opened', sessionId })).toEqual({
        kind: 'navigate',
        href: '/schedule',
      });
    }
  });

  it('memetakan schedule_changed ke detail jadwal bila scheduleId valid', () => {
    expect(resolve({ type: 'schedule_changed', scheduleId: 'sch123' })).toEqual({
      kind: 'navigate',
      href: '/schedule/schedule/sch123',
    });
    expect(resolve({ type: 'schedule_changed', scheduleId: 'sch_1-2' })).toEqual({
      kind: 'navigate',
      href: '/schedule/schedule/sch_1-2',
    });
  });

  it('mengarahkan schedule_changed tanpa ID valid ke daftar jadwal', () => {
    const invalidIds = [undefined, '', '   ', '../auth/login', 'a/b', 123, 'x'.repeat(129)];
    for (const scheduleId of invalidIds) {
      expect(resolve({ type: 'schedule_changed', scheduleId })).toEqual({
        kind: 'navigate',
        href: '/schedule',
      });
    }
  });

  it('memetakan permit_result ke detail izin bila permitId valid', () => {
    expect(resolve({ type: 'permit_result', permitId: 'perm123' })).toEqual({
      kind: 'navigate',
      href: '/praktikan/permit/perm123',
    });
    expect(resolve({ type: 'permit_result', permitId: 'perm_1-2' })).toEqual({
      kind: 'navigate',
      href: '/praktikan/permit/perm_1-2',
    });
  });

  it('mengarahkan permit_result tanpa ID valid ke halaman pengajuan izin', () => {
    const invalidIds = [undefined, '', '   ', '../auth/login', 'a/b', 123, 'x'.repeat(129)];
    for (const permitId of invalidIds) {
      expect(resolve({ type: 'permit_result', permitId })).toEqual({
        kind: 'navigate',
        href: '/praktikan/permit',
      });
    }
  });

  it('mengabaikan permit_result untuk role asisten', () => {
    expect(resolve({ type: 'permit_result', permitId: 'perm123' }, 'asisten')).toEqual({
      kind: 'ignore',
    });
  });

  it('memetakan fine_created ke detail tagihan', () => {
    expect(resolve({ type: 'fine_created', fineId: 'fine_1-2', sessionId: 'sess1' })).toEqual({
      kind: 'navigate',
      href: '/praktikan/fines/fine_1-2',
    });
    expect(resolve({ type: 'fine_created', fineId: '../auth/login' })).toEqual({
      kind: 'navigate',
      href: '/praktikan/fines',
    });
    expect(resolve({ type: 'fine_created', fineId: 'fine1' }, 'asisten')).toEqual({
      kind: 'ignore',
    });
  });

  it('memetakan event pembayaran ke riwayat dengan paymentId opsional', () => {
    for (const type of ['payment_success', 'payment_failed', 'payment_action_required'] as const) {
      expect(resolve({ type, paymentId: 'pay_1-2', fineId: 'fine1' })).toEqual({
        kind: 'navigate',
        href: '/praktikan/payments?paymentId=pay_1-2',
      });
      expect(resolve({ type, paymentId: '../auth/login' })).toEqual({
        kind: 'navigate',
        href: '/praktikan/payments',
      });
      expect(resolve({ type, paymentId: 'pay1' }, 'asprak')).toEqual({ kind: 'ignore' });
    }
  });

  it('menunda navigasi saat sesi belum autentikasi atau role kosong', () => {
    expect(resolve({ type: 'session_opened', sessionId: 'sess123' }, 'praktikan', false)).toEqual({
      kind: 'defer',
    });
    expect(resolve({ type: 'schedule_changed' }, null, true)).toEqual({ kind: 'defer' });
    expect(resolve({ type: 'permit_result' }, 'asisten', false)).toEqual({ kind: 'defer' });
  });

  it('memakai fallback / untuk payload tidak dikenali tanpa crash', () => {
    expect(resolve({ type: 'unknown_type', sessionId: 'sess123' })).toEqual({
      kind: 'navigate',
      href: '/',
    });
    expect(resolve(null)).toEqual({ kind: 'navigate', href: '/' });
    expect(resolve(undefined, null, false)).toEqual({ kind: 'navigate', href: '/' });
  });
});
