import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getAdminFirestore } from '../admin.js';
import { applyGatewayStatus, PaymentProcessingError } from './applyStatus.js';
import {
  getMidtransConfig,
  getMidtransTransactionStatus,
  MidtransRequestError,
  type MidtransConfig,
  type MidtransStatusResult,
} from './midtrans.js';
import {
  isPaymentStatus,
  type PaymentStatus,
  type VerifyPaymentResponse,
} from './types.js';

const midtransServerKey = defineSecret('MIDTRANS_SERVER_KEY');
const REGION = 'us-central1';
const PAYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

export type VerifyPaymentDeps = {
  db: Firestore;
  getServerKey: () => string;
  getStatus: (orderId: string, config: MidtransConfig) => Promise<MidtransStatusResult>;
  env?: NodeJS.ProcessEnv;
};

function reject(
  code:
    | 'unauthenticated'
    | 'invalid-argument'
    | 'permission-denied'
    | 'not-found'
    | 'failed-precondition'
    | 'unavailable'
    | 'internal',
  message: string,
): never {
  throw new HttpsError(code, message);
}

export async function handleVerifyPayment(
  auth: { uid: string } | undefined,
  rawData: unknown,
  deps: VerifyPaymentDeps,
): Promise<VerifyPaymentResponse> {
  if (!auth) reject('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  const data = rawData;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    reject('invalid-argument', 'Data permintaan tidak valid.');
  }
  const paymentId = typeof (data as Record<string, unknown>).paymentId === 'string'
    ? String((data as Record<string, unknown>).paymentId).trim()
    : '';
  if (!PAYMENT_ID_PATTERN.test(paymentId)) {
    reject('invalid-argument', 'Identitas transaksi tidak valid.');
  }

  const { db } = deps;
  const profileSnapshot = await db.doc(`users/${uid}`).get();
  if (!profileSnapshot.exists || profileSnapshot.data()?.role !== 'praktikan') {
    reject('permission-denied', 'Hanya praktikan pemilik transaksi yang dapat memverifikasi pembayaran.');
  }

  const paymentRef = db.doc(`payments/${paymentId}`);
  const paymentSnapshot = await paymentRef.get();
  if (!paymentSnapshot.exists) {
    reject('not-found', 'Transaksi pembayaran tidak ditemukan.');
  }
  const payment = paymentSnapshot.data() ?? {};
  if (payment.uid !== uid) {
    reject('permission-denied', 'Transaksi ini bukan milik akun yang sedang masuk.');
  }
  if (!isPaymentStatus(payment.status)) {
    reject('failed-precondition', 'Status transaksi lokal tidak valid.');
  }
  const orderId = typeof payment.gatewayOrderId === 'string'
    ? payment.gatewayOrderId
    : '';
  if (!orderId) {
    reject('failed-precondition', 'Transaksi tidak memiliki nomor gateway.');
  }

  // Terminal state tidak perlu diverifikasi ulang; tetap mengembalikan data
  // lokal agar UI dapat menampilkan riwayat tanpa memanggil Midtrans.
  const currentStatus = payment.status as PaymentStatus;
  if (currentStatus === 'success' || currentStatus === 'failed'
    || currentStatus === 'expired' || currentStatus === 'cancelled') {
    return {
      paymentId,
      paymentStatus: currentStatus,
      amount: Number(payment.amount),
      currency: 'IDR',
      verifiedAt: new Date().toISOString(),
    };
  }

  const config = getMidtransConfig(deps.getServerKey(), deps.env);
  let gateway: MidtransStatusResult;
  try {
    gateway = await deps.getStatus(orderId, config);
  } catch (error) {
    if (error instanceof MidtransRequestError && error.httpStatus === 404) {
      // Midtrans belum mengenali order (mis. Snap baru dibuat). Jangan
      // menebak gagal; biarkan transaksi pending dan minta pengguna mencoba
      // lagi setelah beberapa saat.
      return {
        paymentId,
        paymentStatus: currentStatus,
        amount: Number(payment.amount),
        currency: 'IDR',
        verifiedAt: new Date().toISOString(),
      };
    }
    const message = error instanceof MidtransRequestError
      ? 'Status pembayaran belum dapat diverifikasi. Silakan coba lagi.'
      : 'Terjadi kesalahan saat memverifikasi pembayaran.';
    reject('unavailable', message);
  }

  try {
    const result = await applyGatewayStatus(db, paymentRef, {
      orderId: gateway.orderId || orderId,
      transactionStatus: gateway.transactionStatus,
      fraudStatus: gateway.fraudStatus,
      statusCode: gateway.statusCode,
      grossAmount: gateway.grossAmount,
      transactionId: gateway.transactionId,
      paymentType: gateway.paymentType,
    }, 'verify');

    return {
      paymentId,
      paymentStatus: result.paymentStatus,
      amount: Number(payment.amount),
      currency: 'IDR',
      verifiedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof PaymentProcessingError) {
      const code = error.code === 'PAYMENT_NOT_FOUND' ? 'not-found' : 'failed-precondition';
      reject(code, error.message);
    }
    reject('internal', 'Status pembayaran tidak dapat disimpan. Silakan coba lagi.');
  }
}

/**
 * Verifikasi status transaksi ke Midtrans memakai server key.
 *
 * Client hanya mengirim paymentId miliknya. Status sukses tidak pernah
 * diterima dari payload client; hasil akhir berasal dari respons Midtrans
 * yang diautentikasi dengan server key dan ditulis oleh backend.
 */
export const verifyPayment = onCall(
  { region: REGION, secrets: [midtransServerKey] },
  async (request): Promise<VerifyPaymentResponse> => handleVerifyPayment(
    request.auth ? { uid: request.auth.uid } : undefined,
    request.data,
    {
      db: getAdminFirestore(),
      getServerKey: () => midtransServerKey.value(),
      getStatus: getMidtransTransactionStatus,
    },
  ),
);
