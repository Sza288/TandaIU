import type { WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import type { FirestoreClient } from '../firestore/restClient.js';
import {
  deliverNotificationOutboxEntry,
  type FcmSender,
} from '../notifications/fcm.js';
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

const PAYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

export type VerifyPaymentDeps = {
  db: FirestoreClient;
  env: WorkerEnv;
  getStatus?: (orderId: string, config: MidtransConfig) => Promise<MidtransStatusResult>;
  fetchImpl?: typeof fetch;
  fcmSender?: FcmSender;
};

export async function handleVerifyPayment(
  auth: { uid: string } | undefined,
  rawData: unknown,
  deps: VerifyPaymentDeps,
): Promise<VerifyPaymentResponse> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  if (typeof rawData !== 'object' || rawData === null || Array.isArray(rawData)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const paymentId = typeof (rawData as Record<string, unknown>).paymentId === 'string'
    ? String((rawData as Record<string, unknown>).paymentId).trim()
    : '';
  if (!PAYMENT_ID_PATTERN.test(paymentId)) {
    throw new ApiError('invalid-argument', 'Identitas transaksi tidak valid.');
  }

  const { db, env } = deps;
  const profileSnapshot = await db.getDoc(`users/${uid}`);
  if (!profileSnapshot.exists || profileSnapshot.data?.role !== 'praktikan') {
    throw new ApiError('permission-denied', 'Hanya praktikan pemilik transaksi yang dapat memverifikasi pembayaran.');
  }

  const paymentSnapshot = await db.getDoc(`payments/${paymentId}`);
  if (!paymentSnapshot.exists || !paymentSnapshot.data) {
    throw new ApiError('not-found', 'Transaksi pembayaran tidak ditemukan.');
  }
  const payment = paymentSnapshot.data;
  if (payment.uid !== uid) {
    throw new ApiError('permission-denied', 'Transaksi ini bukan milik akun yang sedang masuk.');
  }
  if (!isPaymentStatus(payment.status)) {
    throw new ApiError('failed-precondition', 'Status transaksi lokal tidak valid.');
  }
  const orderId = typeof payment.gatewayOrderId === 'string' ? payment.gatewayOrderId : '';
  if (!orderId) {
    throw new ApiError('failed-precondition', 'Transaksi tidak memiliki nomor gateway.');
  }

  const currentStatus = payment.status as PaymentStatus;
  if (
    currentStatus === 'success'
    || currentStatus === 'failed'
    || currentStatus === 'expired'
    || currentStatus === 'cancelled'
  ) {
    return {
      paymentId,
      paymentStatus: currentStatus,
      amount: Number(payment.amount),
      currency: 'IDR',
      verifiedAt: new Date().toISOString(),
    };
  }

  const config = getMidtransConfig(env);
  const getStatus = deps.getStatus
    ?? ((id: string, cfg: MidtransConfig) =>
      getMidtransTransactionStatus(id, cfg, deps.fetchImpl));

  let gateway: MidtransStatusResult;
  try {
    gateway = await getStatus(orderId, config);
  } catch (error) {
    if (error instanceof MidtransRequestError && error.httpStatus === 404) {
      // Midtrans belum mencatat transaksi (pengguna menutup Snap sebelum memilih metode).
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
    throw new ApiError('unavailable', message);
  }

  try {
    const result = await applyGatewayStatus(
      db,
      paymentId,
      {
        orderId: gateway.orderId || orderId,
        transactionStatus: gateway.transactionStatus,
        fraudStatus: gateway.fraudStatus,
        statusCode: gateway.statusCode,
        grossAmount: gateway.grossAmount,
        transactionId: gateway.transactionId,
        paymentType: gateway.paymentType,
      },
      'verify',
    );

    if (result.notificationOutboxId) {
      try {
        await deliverNotificationOutboxEntry(db, result.notificationOutboxId, env, {
          fetchImpl: deps.fetchImpl,
          senderOverride: deps.fcmSender,
        });
      } catch {
        // Outbox tetap tercatat di Firestore untuk retry.
      }
    }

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
      throw new ApiError(code, error.message);
    }
    throw new ApiError('internal', 'Status pembayaran tidak dapat disimpan. Silakan coba lagi.');
  }
}
