import { ApiError } from './errors.js';

export interface WorkerEnv {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_EMULATOR_MODE?: string;
  FIRESTORE_EMULATOR_HOST?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
  FIREBASE_EMULATOR_API_KEY?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  MIDTRANS_SERVER_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_IS_PRODUCTION?: string;
  MIDTRANS_FINISH_URL?: string;
  FCM_MODE?: string;
  ALLOWED_ORIGINS?: string;
  INTERNAL_CRON_SECRET?: string;
  /**
   * Nominal denda keterlambatan (K-02, integer Rupiah > 0).
   * WAJIB dibiarkan kosong di Production sampai PM + dosen pengampu
   * menetapkan nominal final K-02. Tidak ada nominal asumsi default.
   */
  LATE_FINE_AMOUNT_IDR?: string;
}

export const PRODUCTION_FIREBASE_PROJECT_ID = 'presensi-praktikum-80d68';
export const EMULATOR_FIREBASE_PROJECT_ID = 'demo-tandaiu-rules';

export function isEmulatorMode(env: WorkerEnv): boolean {
  return env.FIREBASE_EMULATOR_MODE === 'true';
}

export function isMidtransProduction(env: WorkerEnv): boolean {
  return env.MIDTRANS_IS_PRODUCTION === 'true';
}

export function assertSafeEnvironment(env: WorkerEnv): void {
  const projectId = (env.FIREBASE_PROJECT_ID ?? '').trim();
  if (!projectId) {
    throw new ApiError('internal', 'FIREBASE_PROJECT_ID belum dikonfigurasi.');
  }

  if (isEmulatorMode(env)) {
    if (projectId === PRODUCTION_FIREBASE_PROJECT_ID) {
      throw new ApiError(
        'failed-precondition',
        'FIREBASE_EMULATOR_MODE tidak boleh aktif untuk Firebase project Production.',
      );
    }
    const firestoreHost = (env.FIRESTORE_EMULATOR_HOST ?? '').trim();
    const authHost = (env.FIREBASE_AUTH_EMULATOR_HOST ?? '').trim();
    if (!firestoreHost || !authHost) {
      throw new ApiError(
        'internal',
        'FIRESTORE_EMULATOR_HOST dan FIREBASE_AUTH_EMULATOR_HOST wajib diisi pada mode Emulator.',
      );
    }
    if (isMidtransProduction(env)) {
      throw new ApiError(
        'failed-precondition',
        'Midtrans Production tidak diizinkan saat FIREBASE_EMULATOR_MODE aktif.',
      );
    }
  }
}

export function resolveAllowedOrigins(env: WorkerEnv): string[] {
  const raw = (env.ALLOWED_ORIGINS ?? '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
