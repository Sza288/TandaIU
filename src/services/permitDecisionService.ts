import { createBackendCallable } from './backendClient';
import type {
  PermitDecision,
  PermitDecisionResponse,
} from '../features/payment/payment.types';

export type PermitDecisionResult =
  | { ok: true; result: PermitDecisionResponse }
  | { ok: false; reason: string };

const reviewPermitDecisionBackend = createBackendCallable<
  { permitId: string; decision: PermitDecision },
  PermitDecisionResponse
>('reviewPermitDecision');

function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return '';
  return typeof (error as { code?: unknown }).code === 'string'
    ? String((error as { code?: unknown }).code)
    : '';
}

function mapDecisionError(error: unknown): string {
  const code = errorCode(error);
  if (code.includes('permission-denied')) {
    return 'Anda tidak memiliki kewenangan untuk memutuskan izin ini.';
  }
  if (code.includes('unauthenticated')) {
    return 'Sesi login berakhir. Masuk kembali untuk memutuskan izin.';
  }
  if (code.includes('not-found')) {
    return 'Pengajuan izin tidak ditemukan.';
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'Koneksi ke server bermasalah. Periksa internet lalu coba lagi.';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return 'Keputusan izin tidak dapat disimpan. Silakan coba lagi.';
}

/**
 * Keputusan izin lewat backend. Backend menetapkan attendance `izin` dan
 * membatalkan tagihan yang memenuhi syarat dalam satu transaksi.
 */
export async function decidePermit(
  permitId: string,
  decision: PermitDecision,
): Promise<PermitDecisionResult> {
  if (!permitId.trim()) {
    return { ok: false, reason: 'Pengajuan izin tidak ditemukan.' };
  }
  try {
    const result = await reviewPermitDecisionBackend({
      permitId: permitId.trim(),
      decision,
    });
    return { ok: true, result };
  } catch (error) {
    return { ok: false, reason: mapDecisionError(error) };
  }
}

export function describeDecisionOutcome(result: PermitDecisionResponse): string {
  if (result.status === 'rejected') return 'Izin ditolak.';
  if (result.cancellation === 'cancelled') {
    return 'Izin disetujui, presensi dicatat sebagai izin, dan tagihan terkait dibatalkan.';
  }
  if (result.cancellation === 'not_found') {
    return 'Izin disetujui dan presensi dicatat sebagai izin. Tidak ada tagihan aktif.';
  }
  if (result.cancellation === 'reconciliation_required' || result.reconciliationRequired) {
    return 'Izin disetujui. Tagihan sudah dibayar atau masih memiliki transaksi aktif, sehingga perlu rekonsiliasi manual (K-04).';
  }
  return 'Izin disetujui dan presensi dicatat sebagai izin.';
}
