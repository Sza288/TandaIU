import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getAdminFirestore } from '../admin.js';
import { applyGatewayStatus, PaymentProcessingError } from './applyStatus.js';
import {
  getMidtransConfig,
  getMidtransTransactionStatus,
  MidtransRequestError,
  type MidtransStatusResult,
} from './midtrans.js';
import { verifyMidtransSignature } from './signature.js';
import { parseRupiahAmount } from './types.js';

const midtransSignatureSecretKey = defineSecret('MIDTRANS_SIGNATURE_SECRET_KEY');
const midtransServerKey = defineSecret('MIDTRANS_SERVER_KEY');
const REGION = 'us-central1';

type WebhookBody = Record<string, unknown>;

export type WebhookRequestLike = {
  method: string;
  body: unknown;
};

export type WebhookResponseLike = {
  status: (code: number) => { json: (body: unknown) => void };
};

export type WebhookDeps = {
  db: Firestore;
  getSignatureSecretKey: () => string;
  getGatewayStatus?: (orderId: string) => Promise<MidtransStatusResult>;
  log?: Pick<typeof logger, 'warn' | 'error'>;
};

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function sendJson(
  response: WebhookResponseLike,
  status: number,
  body: Record<string, unknown>,
): void {
  response.status(status).json(body);
}

export async function handleMidtransWebhook(
  request: WebhookRequestLike,
  response: WebhookResponseLike,
  deps: WebhookDeps,
): Promise<void> {
  const log = deps.log ?? logger;
  if (request.method !== 'POST') {
    sendJson(response, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const body = (request.body ?? {}) as WebhookBody;
  if (typeof body !== 'object' || Array.isArray(body)) {
    sendJson(response, 400, { ok: false, error: 'INVALID_PAYLOAD' });
    return;
  }

  const orderId = readString(body.order_id).trim();
  const statusCode = readString(body.status_code).trim();
  const grossAmount = readString(body.gross_amount).trim();
  const signatureKey = readString(body.signature_key).trim();
  const transactionStatus = readString(body.transaction_status).trim();
  if (!orderId || !statusCode || !grossAmount || !signatureKey || !transactionStatus) {
    sendJson(response, 400, { ok: false, error: 'INVALID_PAYLOAD' });
    return;
  }

  const signatureSecretKey = deps.getSignatureSecretKey().trim();
  if (!signatureSecretKey) {
    log.error('midtransWebhook signature secret key is not configured');
    sendJson(response, 500, { ok: false, error: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
    return;
  }
  if (!verifyMidtransSignature({
    orderId,
    statusCode,
    grossAmount,
    signatureSecretKey,
    signatureKey,
  })) {
    log.warn('midtransWebhook signature rejected', { orderId });
    sendJson(response, 401, { ok: false, error: 'INVALID_SIGNATURE' });
    return;
  }

  const { db } = deps;
  const snapshot = await db
    .collection('payments')
    .where('gatewayOrderId', '==', orderId)
    .limit(1)
    .get();
  if (snapshot.empty) {
    sendJson(response, 404, { ok: false, error: 'PAYMENT_NOT_FOUND' });
    return;
  }

  const paymentRef = snapshot.docs[0].ref;
  let verifiedStatus = transactionStatus;
  let verifiedStatusCode = statusCode;
  let verifiedGrossAmount = grossAmount;
  let verifiedFraudStatus = readString(body.fraud_status) || undefined;
  let verifiedTransactionId = readString(body.transaction_id) || undefined;
  let verifiedPaymentType = readString(body.payment_type) || undefined;

  // Verifikasi silang ke Midtrans Core API agar pembaruan status tidak hanya
  // bergantung pada payload webhook HTTP.
  if (deps.getGatewayStatus) {
    try {
      const gateway = await deps.getGatewayStatus(orderId);
      const payloadAmount = parseRupiahAmount(grossAmount);
      const gatewayAmount = parseRupiahAmount(gateway.grossAmount);
      if (gateway.orderId !== orderId || !gatewayAmount || payloadAmount !== gatewayAmount) {
        log.warn('midtransWebhook gateway verification mismatch', { orderId });
        sendJson(response, 400, { ok: false, error: 'GATEWAY_MISMATCH' });
        return;
      }
      verifiedStatus = gateway.transactionStatus;
      verifiedStatusCode = gateway.statusCode;
      verifiedGrossAmount = gateway.grossAmount;
      verifiedFraudStatus = gateway.fraudStatus ?? verifiedFraudStatus;
      verifiedTransactionId = gateway.transactionId ?? verifiedTransactionId;
      verifiedPaymentType = gateway.paymentType ?? verifiedPaymentType;
    } catch (error) {
      log.warn('midtransWebhook gateway status check unavailable', {
        orderId,
        code: error instanceof MidtransRequestError ? error.safeCode : 'UNKNOWN',
      });
      sendJson(response, 503, { ok: false, error: 'GATEWAY_VERIFICATION_UNAVAILABLE' });
      return;
    }
  }

  try {
    const result = await applyGatewayStatus(db, paymentRef, {
      orderId,
      statusCode: verifiedStatusCode,
      grossAmount: verifiedGrossAmount,
      transactionStatus: verifiedStatus,
      fraudStatus: verifiedFraudStatus,
      transactionId: verifiedTransactionId,
      paymentType: verifiedPaymentType,
    }, 'webhook');

    sendJson(response, 200, {
      ok: true,
      paymentId: result.paymentId,
      paymentStatus: result.paymentStatus,
      fineStatus: result.fineStatus,
      duplicate: result.duplicate,
      reconciliationRequired: result.reconciliationRequired,
    });
  } catch (error) {
    if (error instanceof PaymentProcessingError) {
      const status = error.code === 'PAYMENT_NOT_FOUND' ? 404 : 400;
      log.warn('midtransWebhook rejected payment update', {
        orderId,
        code: error.code,
      });
      sendJson(response, status, { ok: false, error: error.code });
      return;
    }
    log.error('midtransWebhook failed', {
      orderId,
      message: error instanceof Error ? error.message : String(error),
    });
    sendJson(response, 500, { ok: false, error: 'INTERNAL_ERROR' });
  }
}

/**
 * Callback HTTP Midtrans.
 *
 * - Signature wajib valid menggunakan MIDTRANS_SIGNATURE_SECRET_KEY
 *   (SHA512 order_id + status_code + gross_amount + signature_secret_key).
 * - Status transaksi diverifikasi ulang ke Midtrans Core API menggunakan
 *   MIDTRANS_SERVER_KEY sebelum diterapkan ke Firestore.
 * - Payment dicari dari gatewayOrderId yang terdaftar, bukan dari data client.
 * - Replay sukses tidak membuat transaksi baru; audit log tetap dicatat.
 * - Secret tidak pernah dikembalikan pada respons.
 */
export const midtransWebhook = onRequest(
  { region: REGION, secrets: [midtransSignatureSecretKey, midtransServerKey] },
  async (request, response) => handleMidtransWebhook(request, response, {
    db: getAdminFirestore(),
    getSignatureSecretKey: () => midtransSignatureSecretKey.value(),
    getGatewayStatus: (orderId) => getMidtransTransactionStatus(
      orderId,
      getMidtransConfig(midtransServerKey.value()),
    ),
  }),
);
