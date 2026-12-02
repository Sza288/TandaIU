import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import * as WebBrowser from 'expo-web-browser';
import { db } from '../lib/firebase';
import { createBackendCallable } from './backendClient';
import { firestoreDateToIso } from '../utils/firestoreDate';
import {
  isFineStatus,
  isPaymentStatus,
  type CreateFinePaymentResponse,
  type Fine,
  type Payment,
  type VerifyPaymentResponse,
} from '../features/payment/payment.types';

const FINES_COLLECTION = 'fines';
const PAYMENTS_COLLECTION = 'payments';
const CACHE_PREFIX = '@tandaiu/payment/v1';
const MIDTRANS_HOST_SUFFIX = '.midtrans.com';

export type PaymentServiceErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'not-found'
  | 'failed-precondition'
  | 'unavailable'
  | 'internal'
  | 'unknown';

export class PaymentServiceError extends Error {
  constructor(
    public readonly code: PaymentServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentServiceError';
  }
}

function firebaseErrorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return '';
  return typeof (error as { code?: unknown }).code === 'string'
    ? String((error as { code?: unknown }).code)
    : '';
}

export function getPaymentErrorMessage(
  error: unknown,
  context: 'action' | 'list' = 'action',
): string {
  if (error instanceof PaymentServiceError) return error.message;
  const code = firebaseErrorCode(error);
  if (code.includes('unauthenticated')) {
    return 'Sesi login berakhir. Masuk kembali untuk melanjutkan pembayaran.';
  }
  if (code.includes('permission-denied')) {
    return context === 'list'
      ? 'Akses data tagihan/pembayaran belum tersedia untuk akun ini. Pastikan aturan Firestore terbaru sudah aktif.'
      : 'Transaksi ini bukan milik akun yang sedang masuk.';
  }
  if (code.includes('not-found')) {
    return 'Data tagihan atau transaksi tidak ditemukan.';
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'Koneksi ke server bermasalah. Periksa internet lalu coba lagi.';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return 'Terjadi kesalahan saat memproses pembayaran. Silakan coba lagi.';
}

function toPaymentServiceError(error: unknown): PaymentServiceError {
  const code = firebaseErrorCode(error);
  if (code.includes('unauthenticated')) {
    return new PaymentServiceError('unauthenticated', getPaymentErrorMessage(error));
  }
  if (code.includes('permission-denied')) {
    return new PaymentServiceError('permission-denied', getPaymentErrorMessage(error));
  }
  if (code.includes('not-found')) {
    return new PaymentServiceError('not-found', getPaymentErrorMessage(error));
  }
  if (code.includes('failed-precondition')) {
    return new PaymentServiceError('failed-precondition', getPaymentErrorMessage(error));
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return new PaymentServiceError('unavailable', getPaymentErrorMessage(error));
  }
  if (code.includes('internal')) {
    return new PaymentServiceError('internal', getPaymentErrorMessage(error));
  }
  return new PaymentServiceError('unknown', getPaymentErrorMessage(error));
}

function mapFine(id: string, data: Record<string, unknown>): Fine | null {
  if (!isFineStatus(data.status)) return null;
  const amount = typeof data.amount === 'number' ? data.amount : Number.NaN;
  if (!Number.isInteger(amount) || amount <= 0) return null;
  if (data.currency !== 'IDR') return null;
  return {
    id,
    uid: typeof data.uid === 'string' ? data.uid : '',
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : '',
    attendanceId: typeof data.attendanceId === 'string' ? data.attendanceId : '',
    amount,
    currency: 'IDR',
    status: data.status,
    createdAt: firestoreDateToIso(data.createdAt),
    ...(data.updatedAt ? { updatedAt: firestoreDateToIso(data.updatedAt) } : {}),
    ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
    ...(data.graceDeadlineAt ? { graceDeadlineAt: firestoreDateToIso(data.graceDeadlineAt) } : {}),
    ...(typeof data.lateMinutes === 'number' && Number.isFinite(data.lateMinutes) && data.lateMinutes >= 0
      ? { lateMinutes: Math.floor(data.lateMinutes) }
      : {}),
    ...(data.paidAt ? { paidAt: firestoreDateToIso(data.paidAt) } : {}),
    ...(data.cancelledAt ? { cancelledAt: firestoreDateToIso(data.cancelledAt) } : {}),
    ...(typeof data.cancelReason === 'string' ? { cancelReason: data.cancelReason } : {}),
    ...(typeof data.pendingPaymentId === 'string' ? { pendingPaymentId: data.pendingPaymentId } : {}),
    ...(typeof data.paidPaymentId === 'string' ? { paidPaymentId: data.paidPaymentId } : {}),
    ...(data.reconciliationRequired === true ? { reconciliationRequired: true } : {}),
    ...(typeof data.reconciliationReason === 'string'
      ? { reconciliationReason: data.reconciliationReason }
      : {}),
  };
}

function mapPayment(id: string, data: Record<string, unknown>): Payment | null {
  if (!isPaymentStatus(data.status)) return null;
  const amount = typeof data.amount === 'number' ? data.amount : Number.NaN;
  if (!Number.isInteger(amount) || amount <= 0) return null;
  if (data.currency !== 'IDR') return null;
  return {
    id,
    fineId: typeof data.fineId === 'string' ? data.fineId : '',
    uid: typeof data.uid === 'string' ? data.uid : '',
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : '',
    gateway: 'midtrans',
    gatewayOrderId: typeof data.gatewayOrderId === 'string' ? data.gatewayOrderId : '',
    status: data.status,
    amount,
    currency: 'IDR',
    createdAt: firestoreDateToIso(data.createdAt),
    updatedAt: firestoreDateToIso(data.updatedAt),
    ...(data.paidAt ? { paidAt: firestoreDateToIso(data.paidAt) } : {}),
    ...(typeof data.transactionToken === 'string' ? { transactionToken: data.transactionToken } : {}),
    ...(typeof data.redirectUrl === 'string' ? { redirectUrl: data.redirectUrl } : {}),
    ...(typeof data.gatewayStatus === 'string' ? { gatewayStatus: data.gatewayStatus } : {}),
    ...(typeof data.gatewayTransactionId === 'string'
      ? { gatewayTransactionId: data.gatewayTransactionId }
      : {}),
    ...(typeof data.fraudStatus === 'string' ? { fraudStatus: data.fraudStatus } : {}),
    ...(typeof data.paymentType === 'string' ? { paymentType: data.paymentType } : {}),
    ...(data.actionRequired === true ? { actionRequired: true } : {}),
    ...(data.reconciliationRequired === true ? { reconciliationRequired: true } : {}),
    ...(typeof data.reconciliationReason === 'string'
      ? { reconciliationReason: data.reconciliationReason }
      : {}),
  };
}

function byNewest<T extends { createdAt: string }>(a: T, b: T): number {
  return b.createdAt.localeCompare(a.createdAt);
}

export function subscribeToFines(
  uid: string,
  onData: (fines: Fine[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, FINES_COLLECTION), where('uid', '==', uid)),
    (snapshot) => {
      const fines = snapshot.docs
        .map((document) => mapFine(document.id, document.data()))
        .filter((fine): fine is Fine => fine !== null)
        .sort(byNewest);
      void cacheFines(uid, fines);
      onData(fines);
    },
    (error) => onError?.(getPaymentErrorMessage(error, 'list')),
  );
}

/**
 * Langganan read-only denda dalam lingkup satu sesi untuk monitoring Asprak (S4-UI-18).
 * Tidak pernah membaca koleksi `payments` dan hanya mengambil `fines` untuk `sessionId` terpilih.
 */
export function subscribeToSessionFines(
  sessionId: string,
  onData: (fines: Fine[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, FINES_COLLECTION), where('sessionId', '==', sessionId)),
    (snapshot) => {
      const fines = snapshot.docs
        .map((document) => mapFine(document.id, document.data()))
        .filter((fine): fine is Fine => fine !== null)
        .sort(byNewest);
      onData(fines);
    },
    (error) => onError?.(getPaymentErrorMessage(error, 'list')),
  );
}

export function subscribeToPayments(
  uid: string,
  onData: (payments: Payment[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, PAYMENTS_COLLECTION), where('uid', '==', uid)),
    (snapshot) => {
      const payments = snapshot.docs
        .map((document) => mapPayment(document.id, document.data()))
        .filter((payment): payment is Payment => payment !== null)
        .sort(byNewest);
      void cachePayments(uid, payments);
      onData(payments);
    },
    (error) => onError?.(getPaymentErrorMessage(error, 'list')),
  );
}

function cacheKey(kind: 'fines' | 'payments', uid: string): string {
  return `${CACHE_PREFIX}/${kind}/${uid}`;
}

async function readCache<T>(key: string): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}

async function writeCache(key: string, value: unknown[]): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Cache bersifat best-effort; kegagalan penyimpanan tidak boleh
    // menggagalkan pembayaran atau menampilkan error ke pengguna.
  }
}

export function loadCachedFines(uid: string): Promise<Fine[]> {
  return readCache<Fine>(cacheKey('fines', uid));
}

export function loadCachedPayments(uid: string): Promise<Payment[]> {
  return readCache<Payment>(cacheKey('payments', uid));
}

function cacheFines(uid: string, fines: Fine[]): Promise<void> {
  return writeCache(cacheKey('fines', uid), fines);
}

function cachePayments(uid: string, payments: Payment[]): Promise<void> {
  return writeCache(cacheKey('payments', uid), payments);
}

const callCreateFinePayment = createBackendCallable<
  { fineId: string },
  CreateFinePaymentResponse
>('createFinePayment');

const callVerifyPayment = createBackendCallable<
  { paymentId: string },
  VerifyPaymentResponse
>('verifyPayment');

export async function createFinePayment(fineId: string): Promise<CreateFinePaymentResponse> {
  try {
    const data = await callCreateFinePayment({ fineId });
    if (!data || typeof data.redirectUrl !== 'string' || typeof data.paymentId !== 'string') {
      throw new PaymentServiceError('internal', 'Respons pembayaran dari server tidak lengkap.');
    }
    return data;
  } catch (error) {
    throw toPaymentServiceError(error);
  }
}

export async function verifyPayment(paymentId: string): Promise<VerifyPaymentResponse> {
  try {
    return await callVerifyPayment({ paymentId });
  } catch (error) {
    throw toPaymentServiceError(error);
  }
}

export function isSafeMidtransRedirectUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (url.hostname === 'midtrans.com' || url.hostname.endsWith(MIDTRANS_HOST_SUFFIX));
  } catch {
    return false;
  }
}

/**
 * Membuka halaman Snap di browser. Status pembayaran tidak pernah dibaca
 * dari halaman redirect; setelah browser ditutup UI memanggil verifyPayment.
 */
export async function openMidtransCheckout(redirectUrl: string): Promise<void> {
  if (!isSafeMidtransRedirectUrl(redirectUrl)) {
    throw new PaymentServiceError('failed-precondition', 'Tautan pembayaran tidak valid.');
  }
  await WebBrowser.openBrowserAsync(redirectUrl, {
    showTitle: true,
    enableBarCollapsing: true,
    toolbarColor: '#FFF6F8',
    controlsColor: '#E8407A',
  });
}
