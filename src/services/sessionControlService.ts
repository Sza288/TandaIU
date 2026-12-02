import { createBackendCallable } from './backendClient';
import type { MutationResult } from '../types';

type SessionActionResponse = { ok: true };

const openSessionBackend = createBackendCallable<{ sessionId: string }, SessionActionResponse>(
  'openSession',
);
const closeSessionBackend = createBackendCallable<{ sessionId: string }, SessionActionResponse>(
  'closeSession',
);

function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return '';
  return typeof (error as { code?: unknown }).code === 'string'
    ? String((error as { code?: unknown }).code)
    : '';
}

export function mapSessionError(error: unknown, fallback: string): string {
  const code = errorCode(error);
  if (code.includes('permission-denied')) {
    return 'Anda tidak memiliki kewenangan terhadap sesi ini.';
  }
  if (code.includes('unauthenticated')) {
    return 'Sesi login berakhir. Masuk kembali untuk mengelola sesi.';
  }
  if (code.includes('not-found')) {
    const message = error instanceof Error ? error.message.trim() : '';
    if (/^Sesi\b/i.test(message)) {
      return message;
    }
    return 'Layanan buka sesi tidak ditemukan di server. Hubungi admin.';
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'Koneksi ke server bermasalah. Periksa internet lalu coba lagi.';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

async function runSessionAction(
  action: typeof openSessionBackend,
  sessionId: string,
  fallback: string,
): Promise<MutationResult> {
  const id = sessionId.trim();
  if (!id) return { ok: false, reason: 'Identitas sesi tidak valid.' };
  try {
    await action({ sessionId: id });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: mapSessionError(error, fallback) };
  }
}

/** Buka sesi lewat backend (otorisasi assignment Asprak/legacy asisten). */
export function openSession(sessionId: string): Promise<MutationResult> {
  return runSessionAction(openSessionBackend, sessionId, 'Sesi tidak dapat dibuka. Silakan coba lagi.');
}

/** Tutup sesi lewat backend dan cabut QR aktif. */
export function closeSession(sessionId: string): Promise<MutationResult> {
  return runSessionAction(closeSessionBackend, sessionId, 'Sesi tidak dapat ditutup. Silakan coba lagi.');
}
