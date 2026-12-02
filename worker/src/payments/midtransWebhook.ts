import type { WorkerEnv } from '../env.js';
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
  type MidtransStatusResult,
} from './midtrans.js';
import { verifyMidtransSignature } from './signature.js';
import { parseRupiahAmount } from './types.js';

export type WebhookHttpResult = {
  status: number;
  body: Record<string, unknown>;
};

export type MidtransWebhookDeps = {
  db: FirestoreClient;
  env: WorkerEnv;
  getGatewayStatus?: (orderId: string) => Promise<MidtransStatusResult>;
  fetchImpl?: typeof fetch;
  fcmSender?: FcmSender;
};

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export async function handleMidtransWebhook(
  method: string,
  rawBody: unknown,
  deps: MidtransWebhookDeps,
): Promise<WebhookHttpResult> {
  if (method !== 'POST') {
    return { status: 405, body: { ok: false, error: 'METHOD_NOT_ALLOWED' } };
  }
  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return { status: 400, body: { ok: false, error: 'INVALID_PAYLOAD' } };
  }
  const body = rawBody as Record<string, unknown>;

  const orderId = readString(body.order_id).trim();
  const statusCode = readString(body.status_code).trim();
  const grossAmount = readString(body.gross_amount).trim();
  const signatureKey = readString(body.signature_key).trim();
  const transactionStatus = readString(body.transaction_status).trim();
  if (!orderId || !statusCode || !grossAmount || !signatureKey || !transactionStatus) {
    return { status: 400, body: { ok: false, error: 'INVALID_PAYLOAD' } };
  }

  const signatureSecretKey = (deps.env.MIDTRANS_SIGNATURE_SECRET_KEY ?? '').trim();
  if (!signatureSecretKey) {
    return { status: 500, body: { ok: false, error: 'WEBHOOK_SECRET_NOT_CONFIGURED' } };
  }

  const validSignature = await verifyMidtransSignature({
    orderId,
    statusCode,
    grossAmount,
    signatureSecretKey,
    signatureKey,
  });
  if (!validSignature) {
    return { status: 401, body: { ok: false, error: 'INVALID_SIGNATURE' } };
  }

  const { db, env } = deps;
  const matches = await db.query(
    'payments',
    [{ field: 'gatewayOrderId', op: '==', value: orderId }],
    1,
  );
  if (matches.length === 0) {
    return { status: 404, body: { ok: false, error: 'PAYMENT_NOT_FOUND' } };
  }

  const paymentId = matches[0].id;
  let verifiedStatus = transactionStatus;
  let verifiedStatusCode = statusCode;
  let verifiedGrossAmount = grossAmount;
  let verifiedFraudStatus = readString(body.fraud_status) || undefined;
  let verifiedTransactionId = readString(body.transaction_id) || undefined;
  let verifiedPaymentType = readString(body.payment_type) || undefined;

  // Verifikasi silang ke Midtrans Core API Sandbox menggunakan MIDTRANS_SERVER_KEY.
  const getGatewayStatus = deps.getGatewayStatus
    ?? ((id: string) =>
      getMidtransTransactionStatus(id, getMidtransConfig(env), deps.fetchImpl));

  try {
    const gateway = await getGatewayStatus(orderId);
    const payloadAmount = parseRupiahAmount(grossAmount);
    const gatewayAmount = parseRupiahAmount(gateway.grossAmount);
    if (gateway.orderId !== orderId || !gatewayAmount || payloadAmount !== gatewayAmount) {
      return { status: 400, body: { ok: false, error: 'GATEWAY_MISMATCH' } };
    }
    verifiedStatus = gateway.transactionStatus;
    verifiedStatusCode = gateway.statusCode;
    verifiedGrossAmount = gateway.grossAmount;
    verifiedFraudStatus = gateway.fraudStatus ?? verifiedFraudStatus;
    verifiedTransactionId = gateway.transactionId ?? verifiedTransactionId;
    verifiedPaymentType = gateway.paymentType ?? verifiedPaymentType;
  } catch (error) {
    const code = error instanceof MidtransRequestError ? error.safeCode : 'UNKNOWN';
    console.warn('midtransWebhook gateway status check unavailable', { orderId, code });
    return { status: 503, body: { ok: false, error: 'GATEWAY_VERIFICATION_UNAVAILABLE' } };
  }

  try {
    const result = await applyGatewayStatus(
      db,
      paymentId,
      {
        orderId,
        statusCode: verifiedStatusCode,
        grossAmount: verifiedGrossAmount,
        transactionStatus: verifiedStatus,
        fraudStatus: verifiedFraudStatus,
        transactionId: verifiedTransactionId,
        paymentType: verifiedPaymentType,
      },
      'webhook',
    );

    let notificationStatus: string | undefined;
    if (result.notificationOutboxId) {
      try {
        const delivery = await deliverNotificationOutboxEntry(
          db,
          result.notificationOutboxId,
          env,
          { fetchImpl: deps.fetchImpl, senderOverride: deps.fcmSender },
        );
        notificationStatus = delivery.status;
      } catch {
        notificationStatus = 'queued_for_retry';
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        paymentId: result.paymentId,
        fineId: result.fineId,
        paymentStatus: result.paymentStatus,
        fineStatus: result.fineStatus,
        duplicate: result.duplicate,
        reconciliationRequired: result.reconciliationRequired,
        ...(notificationStatus ? { notificationStatus } : {}),
      },
    };
  } catch (error) {
    if (error instanceof PaymentProcessingError) {
      const status = error.code === 'PAYMENT_NOT_FOUND' ? 404 : 400;
      return { status, body: { ok: false, error: error.code } };
    }
    return { status: 500, body: { ok: false, error: 'INTERNAL_ERROR' } };
  }
}
