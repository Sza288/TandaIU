import { bytesToHex, constantTimeEqualStrings, utf8ToBytes } from '../utils/base64.js';

export type MidtransSignatureInput = {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureSecretKey: string;
  signatureKey: string;
};

/**
 * Spesifikasi Midtrans Webhook Signature:
 * SHA-512(order_id + status_code + gross_amount + signature_secret_key)
 * Menggunakan Web Crypto API (crypto.subtle.digest) agar kompatibel penuh
 * di Cloudflare Workers Free tanpa Node crypto.
 */
export async function computeMidtransSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureSecretKey: string;
}): Promise<string> {
  const payload = `${input.orderId}${input.statusCode}${input.grossAmount}${input.signatureSecretKey}`;
  const digest = await crypto.subtle.digest('SHA-512', utf8ToBytes(payload));
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyMidtransSignature(input: MidtransSignatureInput): Promise<boolean> {
  const secret = input.signatureSecretKey.trim();
  const provided = input.signatureKey.trim().toLowerCase();
  if (!secret || !/^[0-9a-f]{128}$/.test(provided)) {
    return false;
  }
  const expected = await computeMidtransSignature({
    orderId: input.orderId,
    statusCode: input.statusCode,
    grossAmount: input.grossAmount,
    signatureSecretKey: secret,
  });
  return constantTimeEqualStrings(expected, provided);
}
