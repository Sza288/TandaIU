import { isEmulatorMode, type WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { base64UrlToBytes, base64UrlToJson, utf8ToBytes } from '../utils/base64.js';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const CLOCK_SKEW_SECONDS = 60;

export type VerifiedAuthContext = {
  uid: string;
  email?: string;
  claims: Record<string, unknown>;
};

type JwtHeader = {
  alg?: unknown;
  kid?: unknown;
  typ?: unknown;
};

type JwkKey = JsonWebKey & {
  kid?: string;
  alg?: string;
};

type JwksCacheEntry = {
  keys: Map<string, CryptoKey>;
  expiresAtMs: number;
};

let jwksCache: JwksCacheEntry | null = null;

export function clearJwksCacheForTests(): void {
  jwksCache = null;
}

function parseCacheMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 60 ? seconds : 3600;
}

async function loadFirebaseJwks(
  fetchImpl: typeof fetch,
  nowMs: number,
  forceRefresh = false,
): Promise<Map<string, CryptoKey>> {
  if (!forceRefresh && jwksCache && jwksCache.expiresAtMs > nowMs) {
    return jwksCache.keys;
  }

  let response: Response;
  try {
    response = await fetchImpl(FIREBASE_JWKS_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ApiError('unavailable', 'Layanan verifikasi autentikasi tidak dapat dihubungi.');
  }

  if (!response.ok) {
    throw new ApiError('unavailable', 'Kunci publik Firebase Auth tidak tersedia.');
  }

  const body = (await response.json()) as { keys?: JwkKey[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid) continue;
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    keys.set(jwk.kid, cryptoKey);
  }

  const maxAgeSeconds = parseCacheMaxAgeSeconds(response.headers.get('cache-control'));
  jwksCache = {
    keys,
    expiresAtMs: nowMs + maxAgeSeconds * 1000,
  };
  return keys;
}

export function extractBearerToken(authorizationHeader: string | null): string {
  if (!authorizationHeader) {
    throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  }
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorizationHeader.trim());
  if (!match || !match[1]) {
    throw new ApiError('unauthenticated', 'Format header Authorization tidak valid.');
  }
  return match[1];
}

function parseJwtParts(token: string): {
  header: JwtHeader;
  payload: Record<string, unknown>;
  signingInput: string;
  signatureSegment: string;
} {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ApiError('unauthenticated', 'Token autentikasi tidak valid.');
  }
  try {
    const header = base64UrlToJson<JwtHeader>(parts[0]);
    const payload = base64UrlToJson<Record<string, unknown>>(parts[1]);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('invalid payload');
    }
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signatureSegment: parts[2],
    };
  } catch {
    throw new ApiError('unauthenticated', 'Token autentikasi tidak dapat dibaca.');
  }
}

function validateCommonClaims(
  payload: Record<string, unknown>,
  projectId: string,
  nowSeconds: number,
): VerifiedAuthContext {
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;

  if (aud !== projectId) {
    throw new ApiError('unauthenticated', 'Audience token tidak cocok dengan project.');
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    throw new ApiError('unauthenticated', 'Issuer token tidak valid.');
  }
  if (!sub || sub.length > 128) {
    throw new ApiError('unauthenticated', 'Subject token tidak valid.');
  }
  if (exp <= nowSeconds - CLOCK_SKEW_SECONDS) {
    throw new ApiError('unauthenticated', 'Sesi login telah kedaluwarsa. Silakan masuk kembali.');
  }
  if (iat > nowSeconds + CLOCK_SKEW_SECONDS) {
    throw new ApiError('unauthenticated', 'Waktu penerbitan token tidak valid.');
  }
  if (authTime > nowSeconds + CLOCK_SKEW_SECONDS) {
    throw new ApiError('unauthenticated', 'Waktu autentikasi token tidak valid.');
  }

  return {
    uid: sub,
    ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
    claims: payload,
  };
}

async function verifyEmulatorIdToken(
  token: string,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
  nowSeconds: number,
): Promise<VerifiedAuthContext> {
  const { payload } = parseJwtParts(token);
  const projectId = env.FIREBASE_PROJECT_ID.trim();
  const parsed = validateCommonClaims(payload, projectId, nowSeconds);

  const authHost = (env.FIREBASE_AUTH_EMULATOR_HOST ?? '').trim();
  const apiKey = (env.FIREBASE_EMULATOR_API_KEY ?? 'demo-api-key').trim();
  const lookupUrl = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;

  let response: Response;
  try {
    response = await fetchImpl(lookupUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    });
  } catch {
    throw new ApiError('unavailable', 'Firebase Auth Emulator tidak dapat dihubungi.');
  }

  if (!response.ok) {
    throw new ApiError('unauthenticated', 'Token autentikasi Emulator tidak valid atau kedaluwarsa.');
  }

  const body = (await response.json()) as {
    users?: { localId?: string; email?: string; customAttributes?: string }[];
  };
  const user = body.users?.[0];
  if (!user || user.localId !== parsed.uid) {
    throw new ApiError('unauthenticated', 'Akun pengguna tidak ditemukan di Auth Emulator.');
  }

  let extraClaims: Record<string, unknown> = {};
  if (typeof user.customAttributes === 'string' && user.customAttributes.trim()) {
    try {
      const parsedAttrs: unknown = JSON.parse(user.customAttributes);
      if (parsedAttrs && typeof parsedAttrs === 'object' && !Array.isArray(parsedAttrs)) {
        extraClaims = parsedAttrs as Record<string, unknown>;
      }
    } catch {
      // Abaikan customAttributes yang tidak valid
    }
  }

  return {
    uid: user.localId,
    ...(user.email ? { email: user.email } : parsed.email ? { email: parsed.email } : {}),
    claims: { ...extraClaims, ...parsed.claims },
  };
}

export async function verifyFirebaseIdToken(
  authorizationHeader: string | null,
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch; nowMs?: number } = {},
): Promise<VerifiedAuthContext> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  const token = extractBearerToken(authorizationHeader);

  if (isEmulatorMode(env)) {
    return verifyEmulatorIdToken(token, env, fetchImpl, nowSeconds);
  }

  const { header, payload, signingInput, signatureSegment } = parseJwtParts(token);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new ApiError('unauthenticated', 'Header tanda tangan token tidak valid.');
  }

  const projectId = env.FIREBASE_PROJECT_ID.trim();
  const verifiedClaims = validateCommonClaims(payload, projectId, nowSeconds);

  let keys = await loadFirebaseJwks(fetchImpl, nowMs, false);
  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    keys = await loadFirebaseJwks(fetchImpl, nowMs, true);
    publicKey = keys.get(header.kid);
  }
  if (!publicKey) {
    throw new ApiError('unauthenticated', 'Kunci verifikasi token tidak dikenali.');
  }

  let signatureBytes: Uint8Array;
  try {
    signatureBytes = base64UrlToBytes(signatureSegment);
  } catch {
    throw new ApiError('unauthenticated', 'Tanda tangan token tidak valid.');
  }

  const signatureOk = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    publicKey,
    signatureBytes,
    utf8ToBytes(signingInput),
  );
  if (!signatureOk) {
    throw new ApiError('unauthenticated', 'Tanda tangan token autentikasi tidak valid.');
  }

  return verifiedClaims;
}
