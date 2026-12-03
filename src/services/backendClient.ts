import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../lib/firebase';

export type BackendCallableName =
  | 'createFineIfLate'
  | 'createFinePayment'
  | 'verifyPayment'
  | 'openSession'
  | 'closeSession'
  | 'issueAttendanceQr'
  | 'revokeAttendanceQr'
  | 'cancelAttendance'
  | 'reviewPermitDecision'
  | 'syncAsprakAccess'
  | 'addStudentToSchedule'
  | 'removeStudentFromSchedule'
  | 'transferStudentSchedule'
  | 'readSessionRoster';

const WORKER_PATH_MAP: Record<BackendCallableName, string> = {
  createFineIfLate: '/api/fines/evaluate-late',
  createFinePayment: '/api/payments/create',
  verifyPayment: '/api/payments/verify',
  openSession: '/api/sessions/open',
  closeSession: '/api/sessions/close',
  issueAttendanceQr: '/api/sessions/qr/issue',
  revokeAttendanceQr: '/api/sessions/qr/revoke',
  cancelAttendance: '/api/attendances/cancel',
  reviewPermitDecision: '/api/permits/decision',
  syncAsprakAccess: '/api/asprak/sync-access',
  addStudentToSchedule: '/api/enrollments/add',
  removeStudentFromSchedule: '/api/enrollments/remove',
  transferStudentSchedule: '/api/enrollments/transfer',
  readSessionRoster: '/api/enrollments/roster',
};

const REQUEST_TIMEOUT_MS = 20_000;

export class BackendClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'BackendClientError';
  }
}

export type BackendTransportMode = 'worker' | 'functions';

export function resolveBackendBaseUrl(
  rawUrl: string | undefined = process.env.EXPO_PUBLIC_BACKEND_BASE_URL,
  isDev: boolean = typeof __DEV__ === 'boolean' ? __DEV__ : process.env.NODE_ENV !== 'production',
): string | null {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BackendClientError(
      'functions/failed-precondition',
      'EXPO_PUBLIC_BACKEND_BASE_URL tidak valid.',
    );
  }

  const isLocalHost =
    parsed.hostname === 'localhost'
    || parsed.hostname === '127.0.0.1'
    || /^10\.\d+\.\d+\.\d+$/.test(parsed.hostname)
    || /^192\.168\.\d+\.\d+$/.test(parsed.hostname)
    || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(parsed.hostname);

  if (!isDev) {
    if (parsed.protocol !== 'https:' || isLocalHost) {
      throw new BackendClientError(
        'functions/failed-precondition',
        'Production build wajib menggunakan URL HTTPS publik untuk EXPO_PUBLIC_BACKEND_BASE_URL.',
      );
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new BackendClientError(
      'functions/failed-precondition',
      'EXPO_PUBLIC_BACKEND_BASE_URL harus menggunakan protokol http atau https.',
    );
  }

  return trimmed.replace(/\/+$/, '');
}

export function getBackendTransportMode(
  rawUrl: string | undefined = process.env.EXPO_PUBLIC_BACKEND_BASE_URL,
): BackendTransportMode {
  return resolveBackendBaseUrl(rawUrl) ? 'worker' : 'functions';
}

function normalizeErrorCode(rawCode: unknown, httpStatus: number): string {
  if (typeof rawCode === 'string' && rawCode.trim()) {
    const clean = rawCode.trim();
    return clean.startsWith('functions/') ? clean : `functions/${clean}`;
  }
  if (httpStatus === 401) return 'functions/unauthenticated';
  if (httpStatus === 403) return 'functions/permission-denied';
  if (httpStatus === 404) return 'functions/not-found';
  if (httpStatus === 400) return 'functions/invalid-argument';
  if (httpStatus === 409) return 'functions/already-exists';
  if (httpStatus === 412) return 'functions/failed-precondition';
  if (httpStatus === 504) return 'functions/deadline-exceeded';
  if (httpStatus === 503) return 'functions/unavailable';
  return 'functions/internal';
}

type WorkerErrorPayload = {
  error?: {
    code?: unknown;
    message?: unknown;
    details?: Record<string, unknown>;
  };
};

async function postWorkerEndpoint<TRequest>(
  baseUrl: string,
  path: string,
  payload: TRequest,
  idToken: string,
  fetchImpl: typeof fetch,
): Promise<{ status: number; ok: boolean; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload ?? {}),
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = {};
      }
    }
    return { status: response.status, ok: response.ok, body: parsed };
  } catch (error) {
    if (typeof __DEV__ === 'boolean' && __DEV__) {
      console.warn('[backendClient] Worker request error', {
        path,
        status: null,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new BackendClientError(
        'functions/deadline-exceeded',
        'Permintaan ke server melebihi batas waktu. Periksa koneksi lalu coba lagi.',
      );
    }
    throw new BackendClientError(
      'functions/unavailable',
      'Koneksi ke server pembayaran bermasalah. Periksa internet lalu coba lagi.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export type InvokeBackendOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
};

async function defaultGetIdToken(forceRefresh = false): Promise<string | null> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return null;
  return currentUser.getIdToken(forceRefresh);
}

type AnyCallable = (data?: unknown) => Promise<{ data: unknown }>;
const callableCache = new Map<BackendCallableName, AnyCallable>();

export function createBackendCallable<TRequest, TResponse>(
  name: BackendCallableName,
): (payload: TRequest, options?: InvokeBackendOptions) => Promise<TResponse> {
  if (!callableCache.has(name)) {
    callableCache.set(name, httpsCallable<TRequest, TResponse>(functions, name) as AnyCallable);
  }
  return (payload: TRequest, options: InvokeBackendOptions = {}) =>
    invokeBackend<TRequest, TResponse>(name, payload, options);
}

/**
 * Transport adapter tunggal untuk seluruh pemanggilan backend TandaIU.
 *
 * - Jika `EXPO_PUBLIC_BACKEND_BASE_URL` diisi (Cloudflare Worker lokal atau
 *   Production Spark), request dikirim via HTTPS/HTTP POST dengan Firebase ID
 *   Token di header `Authorization: Bearer <token>` + auto-refresh 1x saat 401.
 * - Jika `EXPO_PUBLIC_BACKEND_BASE_URL` kosong (Firebase Emulator default),
 *   request diteruskan ke `httpsCallable(functions, name)` seperti sebelumnya.
 */
export async function invokeBackend<TRequest, TResponse>(
  name: BackendCallableName,
  payload: TRequest,
  options: InvokeBackendOptions = {},
): Promise<TResponse> {
  const baseUrl = resolveBackendBaseUrl(
    options.baseUrl !== undefined ? options.baseUrl : process.env.EXPO_PUBLIC_BACKEND_BASE_URL,
  );

  if (!baseUrl) {
    let callable = callableCache.get(name);
    if (!callable) {
      callable = httpsCallable<TRequest, TResponse>(functions, name) as AnyCallable;
      callableCache.set(name, callable);
    }
    const response = await callable(payload);
    return response.data as TResponse;
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const getIdToken = options.getIdToken ?? defaultGetIdToken;
  const path = WORKER_PATH_MAP[name];

  const token = await getIdToken(false);
  if (!token) {
    throw new BackendClientError(
      'functions/unauthenticated',
      'Sesi login berakhir. Masuk kembali untuk melanjutkan.',
    );
  }

  let result = await postWorkerEndpoint<TRequest>(baseUrl, path, payload, token, fetchImpl);
  if (result.status === 401) {
    const refreshedToken = await getIdToken(true);
    if (refreshedToken && refreshedToken !== token) {
      result = await postWorkerEndpoint<TRequest>(
        baseUrl,
        path,
        payload,
        refreshedToken,
        fetchImpl,
      );
    }
  }

  if (!result.ok) {
    const errPayload = (result.body ?? {}) as WorkerErrorPayload;
    const code = normalizeErrorCode(errPayload.error?.code, result.status);
    const message =
      typeof errPayload.error?.message === 'string' && errPayload.error.message.trim()
        ? errPayload.error.message.trim()
        : 'Permintaan ke server gagal diproses. Silakan coba lagi.';
    if (typeof __DEV__ === 'boolean' && __DEV__) {
      console.warn('[backendClient] Worker response error', {
        path,
        status: result.status,
        code,
        message,
      });
    }
    throw new BackendClientError(code, message, errPayload.error?.details);
  }

  return result.body as TResponse;
}
