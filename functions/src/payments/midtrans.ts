export const MIDTRANS_SANDBOX_BASE_URL = 'https://app.sandbox.midtrans.com';
export const MIDTRANS_PRODUCTION_BASE_URL = 'https://app.midtrans.com';
export const MIDTRANS_SANDBOX_API_BASE_URL = 'https://api.sandbox.midtrans.com';
export const MIDTRANS_PRODUCTION_API_BASE_URL = 'https://api.midtrans.com';

export type MidtransConfig = {
  serverKey: string;
  isProduction: boolean;
  baseUrl: string;
  apiBaseUrl: string;
  finishUrl?: string;
};

export type SnapTransactionInput = {
  orderId: string;
  amount: number;
  fineId: string;
  customerName?: string;
  customerEmail?: string;
};

export type SnapTransactionResult = {
  token: string;
  redirectUrl: string;
};

export type MidtransStatusResult = {
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string;
  statusCode: string;
  grossAmount: string;
  transactionId?: string;
  paymentType?: string;
};

export class MidtransRequestError extends Error {
  constructor(
    message: string,
    public readonly httpStatus: number | null,
    public readonly safeCode: string,
  ) {
    super(message);
    this.name = 'MidtransRequestError';
  }
}

/**
 * Pemetaan kunci Midtrans pada backend TandaIU:
 * - MIDTRANS_SERVER_KEY (secret): hanya untuk request API backend ke Midtrans
 *   (`createFinePayment` Snap API & `verifyPayment` Core API status).
 * - MIDTRANS_SIGNATURE_SECRET_KEY (secret): hanya untuk verifikasi signature
 *   webhook masuk pada `midtransWebhook`.
 * - MIDTRANS_CLIENT_KEY (publik/non-secret): tidak digunakan untuk Basic Auth
 *   API backend maupun verifikasi webhook; hanya untuk integrasi frontend bila
 *   Snap.js dipakai.
 */
export function getMidtransConfig(
  serverKey: string,
  env: NodeJS.ProcessEnv = process.env,
): MidtransConfig {
  const isProduction = env.MIDTRANS_IS_PRODUCTION === 'true';
  return {
    serverKey: serverKey.trim(),
    isProduction,
    baseUrl: isProduction ? MIDTRANS_PRODUCTION_BASE_URL : MIDTRANS_SANDBOX_BASE_URL,
    apiBaseUrl: isProduction ? MIDTRANS_PRODUCTION_API_BASE_URL : MIDTRANS_SANDBOX_API_BASE_URL,
    finishUrl: env.MIDTRANS_FINISH_URL?.trim() || undefined,
  };
}

function assertValidServerKeyForEnvironment(config: MidtransConfig): void {
  const key = config.serverKey.trim();
  if (!key) {
    throw new MidtransRequestError('Midtrans server key belum dikonfigurasi.', null, 'MISSING_SERVER_KEY');
  }
  if (key.startsWith('SB-Mid-client-') || key.startsWith('Mid-client-')) {
    throw new MidtransRequestError(
      'Midtrans Server Key tidak boleh diisi dengan Client Key.',
      null,
      'INVALID_SERVER_KEY',
    );
  }
  if (!config.isProduction && key.startsWith('Mid-server-')) {
    throw new MidtransRequestError(
      'Mode Sandbox tidak boleh menggunakan Production Server Key.',
      null,
      'ENVIRONMENT_KEY_MISMATCH',
    );
  }
  if (config.isProduction && key.startsWith('SB-Mid-server-')) {
    throw new MidtransRequestError(
      'Mode Production tidak boleh menggunakan Sandbox Server Key.',
      null,
      'ENVIRONMENT_KEY_MISMATCH',
    );
  }
}

function authorizationHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`, 'utf8').toString('base64')}`;
}

async function readSafeJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const payload: unknown = await response.json();
    return typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function safeMessage(payload: Record<string, unknown>): string {
  const message = typeof payload.status_message === 'string'
    ? payload.status_message
    : typeof payload.error_messages === 'object' && Array.isArray(payload.error_messages)
      ? payload.error_messages.join(', ')
      : '';
  return message.slice(0, 240);
}

export async function createSnapTransaction(
  input: SnapTransactionInput,
  config: MidtransConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<SnapTransactionResult> {
  assertValidServerKeyForEnvironment(config);
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new MidtransRequestError('Nominal transaksi tidak valid.', null, 'INVALID_AMOUNT');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(`${config.baseUrl}/snap/v1/transactions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(config.serverKey),
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: input.orderId,
          gross_amount: input.amount,
        },
        item_details: [{
          id: input.fineId.slice(0, 50),
          price: input.amount,
          quantity: 1,
          name: 'Denda Praktikum',
        }],
        customer_details: {
          first_name: (input.customerName?.trim() || 'Praktikan').slice(0, 50),
          ...(input.customerEmail?.trim()
            ? { email: input.customerEmail.trim().slice(0, 120) }
            : {}),
        },
        ...(config.finishUrl ? { callbacks: { finish: config.finishUrl } } : {}),
      }),
      signal: controller.signal,
    });

    const payload = await readSafeJson(response);
    if (!response.ok) {
      throw new MidtransRequestError(
        safeMessage(payload) || 'Midtrans menolak pembuatan transaksi.',
        response.status,
        'SNAP_REJECTED',
      );
    }

    const token = typeof payload.token === 'string' ? payload.token.trim() : '';
    const redirectUrl = typeof payload.redirect_url === 'string'
      ? payload.redirect_url.trim()
      : '';
    if (!token || !redirectUrl || !isSafeMidtransRedirectUrl(redirectUrl)) {
      throw new MidtransRequestError(
        'Respons Midtrans tidak lengkap.',
        response.status,
        'SNAP_INVALID_RESPONSE',
      );
    }
    return { token, redirectUrl };
  } catch (error) {
    if (error instanceof MidtransRequestError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new MidtransRequestError('Midtrans tidak merespons tepat waktu.', null, 'SNAP_TIMEOUT');
    }
    throw new MidtransRequestError('Midtrans tidak dapat dihubungi.', null, 'SNAP_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

export async function getMidtransTransactionStatus(
  orderId: string,
  config: MidtransConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<MidtransStatusResult> {
  assertValidServerKeyForEnvironment(config);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(
      `${config.apiBaseUrl}/v2/${encodeURIComponent(orderId)}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: authorizationHeader(config.serverKey),
        },
        signal: controller.signal,
      },
    );
    const payload = await readSafeJson(response);
    const payloadStatusCode = typeof payload.status_code === 'string'
      ? payload.status_code.trim()
      : payload.status_code !== undefined
        ? String(payload.status_code)
        : '';
    if (response.status === 404 || payloadStatusCode === '404') {
      throw new MidtransRequestError(
        safeMessage(payload) || 'Transaksi belum tercatat di Midtrans.',
        404,
        'STATUS_NOT_FOUND',
      );
    }
    if (!response.ok) {
      throw new MidtransRequestError(
        safeMessage(payload) || 'Status transaksi Midtrans tidak tersedia.',
        response.status,
        'STATUS_REJECTED',
      );
    }

    const transactionStatus = typeof payload.transaction_status === 'string'
      ? payload.transaction_status
      : '';
    const statusCode = payloadStatusCode;
    const grossAmount = typeof payload.gross_amount === 'string'
      ? payload.gross_amount
      : String(payload.gross_amount ?? '');
    if (!transactionStatus || !statusCode || !grossAmount) {
      throw new MidtransRequestError(
        'Respons status Midtrans tidak lengkap.',
        response.status,
        'STATUS_INVALID_RESPONSE',
      );
    }

    return {
      orderId: typeof payload.order_id === 'string' ? payload.order_id : orderId,
      transactionStatus,
      ...(typeof payload.fraud_status === 'string'
        ? { fraudStatus: payload.fraud_status }
        : {}),
      statusCode,
      grossAmount,
      ...(typeof payload.transaction_id === 'string'
        ? { transactionId: payload.transaction_id }
        : {}),
      ...(typeof payload.payment_type === 'string'
        ? { paymentType: payload.payment_type }
        : {}),
    };
  } catch (error) {
    if (error instanceof MidtransRequestError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new MidtransRequestError('Midtrans tidak merespons tepat waktu.', null, 'STATUS_TIMEOUT');
    }
    throw new MidtransRequestError('Midtrans tidak dapat dihubungi.', null, 'STATUS_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

export function isSafeMidtransRedirectUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (url.hostname === 'midtrans.com' || url.hostname.endsWith('.midtrans.com'));
  } catch {
    return false;
  }
}
