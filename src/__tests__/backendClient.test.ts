import {
  BackendClientError,
  getBackendTransportMode,
  invokeBackend,
  resolveBackendBaseUrl,
} from '../services/backendClient';
import { mapSessionError } from '../services/sessionControlService';

jest.mock('firebase/functions', () => ({
  httpsCallable: jest.fn(() => jest.fn().mockResolvedValue({ data: { ok: true, via: 'functions' } })),
}));

jest.mock('../lib/firebase', () => ({
  auth: { currentUser: null },
  db: {},
  functions: {},
}));

describe('backendClient transport adapter', () => {
  it('validates EXPO_PUBLIC_BACKEND_BASE_URL for dev and production', () => {
    expect(resolveBackendBaseUrl('', true)).toBeNull();
    expect(resolveBackendBaseUrl('http://127.0.0.1:8787/', true)).toBe('http://127.0.0.1:8787');
    expect(resolveBackendBaseUrl('https://tandaiu-worker.example.workers.dev/', false)).toBe(
      'https://tandaiu-worker.example.workers.dev',
    );
    expect(() => resolveBackendBaseUrl('http://127.0.0.1:8787', false)).toThrow(BackendClientError);
    expect(() => resolveBackendBaseUrl('http://tandaiu.example.com', false)).toThrow(BackendClientError);
    expect(() => resolveBackendBaseUrl('not-a-url', true)).toThrow(BackendClientError);
    expect(getBackendTransportMode('')).toBe('functions');
    expect(getBackendTransportMode('http://127.0.0.1:8787')).toBe('worker');
  });

  it('sends Bearer ID token to Worker endpoints and returns parsed JSON', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          paymentId: 'pay-1',
          gatewayOrderId: 'TND-1',
          transactionToken: 'tok-1',
          redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/tok-1',
          paymentStatus: 'pending',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const getIdToken = jest.fn().mockResolvedValue('firebase-id-token-1');

    const result = await invokeBackend<{ fineId: string }, { paymentId: string }>(
      'createFinePayment',
      { fineId: 's1_u1' },
      {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: fetchMock as unknown as typeof fetch,
        getIdToken,
      },
    );

    expect(result.paymentId).toBe('pay-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/api/payments/create',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer firebase-id-token-1',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ fineId: 's1_u1' }),
      }),
    );
  });

  it('retries once with force-refreshed token on 401 unauthorized', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'unauthenticated', message: 'Token expired' } }),
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            paymentId: 'pay-1',
            paymentStatus: 'success',
            amount: 5000,
            currency: 'IDR',
            verifiedAt: '2026-12-01T10:00:00.000Z',
          }),
          { status: 200 },
        ),
      );
    const getIdToken = jest
      .fn()
      .mockResolvedValueOnce('expired-token')
      .mockResolvedValueOnce('fresh-token');

    const result = await invokeBackend<{ paymentId: string }, { paymentStatus: string }>(
      'verifyPayment',
      { paymentId: 'pay-1' },
      {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: fetchMock as unknown as typeof fetch,
        getIdToken,
      },
    );

    expect(result.paymentStatus).toBe('success');
    expect(getIdToken).toHaveBeenNthCalledWith(1, false);
    expect(getIdToken).toHaveBeenNthCalledWith(2, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps backend errors, network errors, and timeouts to Firebase-compatible codes', async () => {
    const forbiddenFetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'permission-denied', message: 'Bukan milik akun ini.' },
        }),
        { status: 403 },
      ),
    );
    await expect(
      invokeBackend('createFinePayment', { fineId: 's1_other' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: forbiddenFetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue('tok'),
      }),
    ).rejects.toMatchObject({
      code: 'functions/permission-denied',
      message: 'Bukan milik akun ini.',
    });

    const networkFetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      invokeBackend('verifyPayment', { paymentId: 'pay-1' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: networkFetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue('tok'),
      }),
    ).rejects.toMatchObject({ code: 'functions/unavailable' });

    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    const timeoutFetch = jest.fn().mockRejectedValue(abortErr);
    await expect(
      invokeBackend('verifyPayment', { paymentId: 'pay-1' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: timeoutFetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue('tok'),
      }),
    ).rejects.toMatchObject({ code: 'functions/deadline-exceeded' });

    await expect(
      invokeBackend('verifyPayment', { paymentId: 'pay-1' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: forbiddenFetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue(null),
      }),
    ).rejects.toMatchObject({ code: 'functions/unauthenticated' });
  });

  it('maps HTTP 404 endpoint vs session-not-found distinctly in backendClient and mapSessionError', async () => {
    const endpoint404Fetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'not-found', message: 'Endpoint tidak ditemukan.' } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(
      invokeBackend('openSession', { sessionId: 's1' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: endpoint404Fetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue('tok'),
      }),
    ).rejects.toMatchObject({
      code: 'functions/not-found',
      message: 'Endpoint tidak ditemukan.',
    });

    const session404Fetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'not-found', message: 'Sesi tidak ditemukan.' } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(
      invokeBackend('openSession', { sessionId: 's-missing' }, {
        baseUrl: 'http://127.0.0.1:8787',
        fetchImpl: session404Fetch as unknown as typeof fetch,
        getIdToken: jest.fn().mockResolvedValue('tok'),
      }),
    ).rejects.toMatchObject({
      code: 'functions/not-found',
      message: 'Sesi tidak ditemukan.',
    });

    expect(
      mapSessionError(
        new BackendClientError('functions/not-found', 'Endpoint tidak ditemukan.'),
        'Fallback',
      ),
    ).toBe('Layanan buka sesi tidak ditemukan di server. Hubungi admin.');

    expect(
      mapSessionError(
        new BackendClientError('functions/not-found', 'Sesi tidak ditemukan.'),
        'Fallback',
      ),
    ).toBe('Sesi tidak ditemukan.');

    expect(
      mapSessionError(new BackendClientError('functions/permission-denied', 'Denied'), 'Fallback'),
    ).toBe('Anda tidak memiliki kewenangan terhadap sesi ini.');
    expect(
      mapSessionError(new BackendClientError('functions/unauthenticated', 'Auth'), 'Fallback'),
    ).toBe('Sesi login berakhir. Masuk kembali untuk mengelola sesi.');
    expect(
      mapSessionError(new BackendClientError('functions/unavailable', 'Down'), 'Fallback'),
    ).toBe('Koneksi ke server bermasalah. Periksa internet lalu coba lagi.');
  });
});
