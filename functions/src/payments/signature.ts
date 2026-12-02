import { createHash, timingSafeEqual } from 'node:crypto';

export type MidtransSignatureInput = {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureSecretKey: string;
  signatureKey: string;
};

/**
 * Formula resmi Midtrans untuk verifikasi webhook notification:
 * SHA512(order_id + status_code + gross_amount + signature_secret_key).
 *
 * Menggunakan Signature Secret Key khusus dari Midtrans Dashboard
 * (Settings -> Access Keys -> Payment), terpisah dari Server Key API.
 * gross_amount memakai string persis seperti payload notifikasi karena
 * perubahan format (mis. "15000" vs "15000.00") akan mengubah signature.
 */
export function buildMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureSecretKey: string,
): string {
  return createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${signatureSecretKey}`)
    .digest('hex');
}

export function verifyMidtransSignature(input: MidtransSignatureInput): boolean {
  if (!input.orderId || !input.statusCode || !input.grossAmount
    || !input.signatureSecretKey || !input.signatureKey) {
    return false;
  }

  const expected = buildMidtransSignature(
    input.orderId,
    input.statusCode,
    input.grossAmount,
    input.signatureSecretKey,
  );
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const actualBuffer = Buffer.from(input.signatureKey.toLowerCase(), 'utf8');
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}
