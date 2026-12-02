import { ApiError } from '../errors.js';
import {
  base64ToBytes,
  bytesToBase64Url,
  jsonToBase64Url,
  utf8ToBytes,
} from '../utils/base64.js';

const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const DEFAULT_SCOPES = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/firebase.messaging',
].join(' ');

type CachedToken = {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
};

let cachedToken: CachedToken | null = null;
const importedKeyCache = new Map<string, CryptoKey>();

export function clearGoogleOAuthCacheForTests(): void {
  cachedToken = null;
  importedKeyCache.clear();
}

function normalizePem(rawKey: string): string {
  return rawKey.replace(/\\n/g, '\n').trim();
}

function pemToPkcs8Bytes(pem: string): Uint8Array {
  const cleaned = normalizePem(pem)
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  if (!cleaned) {
    throw new ApiError('internal', 'FIREBASE_PRIVATE_KEY tidak valid.');
  }
  return base64ToBytes(cleaned);
}

async function importServiceAccountKey(rawPrivateKey: string): Promise<CryptoKey> {
  const normalized = normalizePem(rawPrivateKey);
  const existing = importedKeyCache.get(normalized);
  if (existing) return existing;

  try {
    const pkcs8 = pemToPkcs8Bytes(normalized);
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    importedKeyCache.set(normalized, key);
    return key;
  } catch {
    throw new ApiError('internal', 'FIREBASE_PRIVATE_KEY gagal dimuat (harus format PKCS#8 PEM).');
  }
}

export async function getGoogleAccessToken(
  input: {
    clientEmail?: string;
    privateKey?: string;
    scopes?: string;
  },
  options: { fetchImpl?: typeof fetch; nowMs?: number } = {},
): Promise<string> {
  const clientEmail = (input.clientEmail ?? '').trim();
  const privateKey = (input.privateKey ?? '').trim();
  const scopes = input.scopes ?? DEFAULT_SCOPES;
  if (!clientEmail || !privateKey) {
    throw new ApiError(
      'internal',
      'FIREBASE_CLIENT_EMAIL dan FIREBASE_PRIVATE_KEY wajib dikonfigurasi sebagai Worker Secrets.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  const cacheKey = `${clientEmail}:${scopes}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs > nowMs + 60_000) {
    return cachedToken.accessToken;
  }

  const signingKey = await importServiceAccountKey(privateKey);
  const nowSeconds = Math.floor(nowMs / 1000);
  const headerSegment = jsonToBase64Url({ alg: 'RS256', typ: 'JWT' });
  const payloadSegment = jsonToBase64Url({
    iss: clientEmail,
    scope: scopes,
    aud: GOOGLE_TOKEN_URI,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  });
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    utf8ToBytes(signingInput),
  );
  const assertion = `${signingInput}.${bytesToBase64Url(new Uint8Array(signatureBuffer))}`;

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
  } catch {
    throw new ApiError('unavailable', 'Layanan OAuth2 Google tidak dapat dihubungi.');
  }

  if (!response.ok) {
    throw new ApiError('unavailable', 'Gagal memperoleh akses OAuth2 Service Account.');
  }

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
  const expiresInSeconds = typeof payload.expires_in === 'number' && payload.expires_in > 120
    ? payload.expires_in
    : 3600;
  if (!accessToken) {
    throw new ApiError('unavailable', 'Respons OAuth2 Google tidak memuat access token.');
  }

  cachedToken = {
    cacheKey,
    accessToken,
    expiresAtMs: nowMs + expiresInSeconds * 1000,
  };
  return accessToken;
}
