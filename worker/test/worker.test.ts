import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearJwksCacheForTests,
  verifyFirebaseIdToken,
} from '../src/auth/firebaseJwt.js';
import {
  assertSafeEnvironment,
  type WorkerEnv,
} from '../src/env.js';
import { FirestoreTimestamp } from '../src/firestore/codec.js';
import type {
  FirestoreClient,
  FirestoreData,
  FirestoreDocSnapshot,
  FirestoreTransactionClient,
  FirestoreWriteOp,
  QueryFilter,
} from '../src/firestore/restClient.js';
import {
  clearGoogleOAuthCacheForTests,
  getGoogleAccessToken,
} from '../src/google/oauth.js';
import { handleWorkerRequest } from '../src/index.js';
import {
  MOCK_INVALID_TOKEN_PREFIX,
  OUTBOX_COLLECTION,
  type FcmSender,
} from '../src/notifications/fcm.js';
import {
  createSnapTransaction,
  getMidtransConfig,
  MidtransRequestError,
} from '../src/payments/midtrans.js';
import {
  computeMidtransSignature,
  verifyMidtransSignature,
} from '../src/payments/signature.js';
import {
  bytesToBase64,
  bytesToBase64Url,
  jsonToBase64Url,
  utf8ToBytes,
} from '../src/utils/base64.js';

function cloneData<T>(value: T): T {
  if (value instanceof FirestoreTimestamp) {
    return FirestoreTimestamp.fromMillis(value.toMillis()) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneData(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = cloneData(v);
    }
    return out as T;
  }
  return value;
}

function docId(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? '';
}

function matchesFilter(data: FirestoreData, filter: QueryFilter): boolean {
  const value = data[filter.field];
  if (filter.op === '==') return value === filter.value;
  if (filter.op === 'in') {
    return Array.isArray(filter.value) && filter.value.includes(value);
  }
  return false;
}

class InMemoryFirestore implements FirestoreClient {
  readonly store = new Map<string, FirestoreData>();

  seed(path: string, data: FirestoreData): void {
    this.store.set(path, cloneData(data));
  }

  read(path: string): FirestoreData | undefined {
    const item = this.store.get(path);
    return item ? cloneData(item) : undefined;
  }

  async getDoc(path: string): Promise<FirestoreDocSnapshot> {
    const data = this.store.get(path);
    return {
      id: docId(path),
      path,
      exists: data !== undefined,
      data: data ? cloneData(data) : null,
    };
  }

  async query(
    collectionId: string,
    filters: QueryFilter[],
    limit?: number,
  ): Promise<FirestoreDocSnapshot[]> {
    const prefix = `${collectionId}/`;
    const matches: FirestoreDocSnapshot[] = [];
    for (const [path, data] of this.store.entries()) {
      if (!path.startsWith(prefix)) continue;
      if (path.slice(prefix.length).includes('/')) continue;
      if (filters.every((filter) => matchesFilter(data, filter))) {
        matches.push({
          id: docId(path),
          path,
          exists: true,
          data: cloneData(data),
        });
      }
      if (limit && matches.length >= limit) break;
    }
    return matches;
  }

  async setDoc(
    path: string,
    data: FirestoreData,
    options?: { merge?: boolean; createOnly?: boolean },
  ): Promise<void> {
    if (options?.createOnly && this.store.has(path)) {
      throw new Error(`Document already exists: ${path}`);
    }
    const existing = options?.merge ? this.store.get(path) ?? {} : {};
    this.store.set(path, cloneData({ ...existing, ...data }));
  }

  async updateDoc(path: string, data: FirestoreData): Promise<void> {
    const existing = this.store.get(path);
    if (!existing) throw new Error(`Document does not exist: ${path}`);
    this.store.set(path, cloneData({ ...existing, ...data }));
  }

  async deleteDoc(path: string): Promise<void> {
    this.store.delete(path);
  }

  async commitBatch(writes: FirestoreWriteOp[]): Promise<void> {
    for (const write of writes) {
      if (write.kind === 'delete') {
        this.store.delete(write.path);
      } else if (write.kind === 'update') {
        await this.updateDoc(write.path, write.data);
      } else {
        await this.setDoc(write.path, write.data, {
          merge: write.merge,
          createOnly: write.precondition?.exists === false,
        });
      }
    }
  }

  async runTransaction<T>(fn: (tx: FirestoreTransactionClient) => Promise<T>): Promise<T> {
    const writes: FirestoreWriteOp[] = [];
    const tx: FirestoreTransactionClient = {
      get: (path) => this.getDoc(path),
      query: (col, filters, limit) => this.query(col, filters, limit),
      set: (path, data, opts) => {
        writes.push({
          kind: 'set',
          path,
          data: cloneData(data),
          merge: opts?.merge,
          ...(opts?.createOnly ? { precondition: { exists: false } } : {}),
        });
      },
      update: (path, data) => {
        writes.push({ kind: 'update', path, data: cloneData(data) });
      },
      delete: (path) => {
        writes.push({ kind: 'delete', path });
      },
    };
    const result = await fn(tx);
    await this.commitBatch(writes);
    return result;
  }
}

async function generateRsaPair() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
  const pem = `-----BEGIN PRIVATE KEY-----\n${bytesToBase64(pkcs8)}\n-----END PRIVATE KEY-----`;
  return { pair, publicJwk, pem };
}

async function signJwt(
  privateKey: CryptoKey,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<string> {
  const input = `${jsonToBase64Url(header)}.${jsonToBase64Url(payload)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, utf8ToBytes(input));
  return `${input}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

function createBaseEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    FIREBASE_PROJECT_ID: 'demo-tandaiu-rules',
    FIREBASE_EMULATOR_MODE: 'true',
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    FIREBASE_EMULATOR_API_KEY: 'demo-api-key',
    MIDTRANS_IS_PRODUCTION: 'false',
    MIDTRANS_SERVER_KEY: 'SB-Mid-server-TESTKEY123',
    MIDTRANS_SIGNATURE_SECRET_KEY: 'SB-Mid-server-SIGKEY456',
    FCM_MODE: 'mock',
    INTERNAL_CRON_SECRET: 'cron-secret-test',
    ...overrides,
  };
}

function makeUnsignedEmulatorJwt(uid: string, projectId = 'demo-tandaiu-rules', extra: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = jsonToBase64Url({ alg: 'none', typ: 'JWT' });
  const payload = jsonToBase64Url({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: uid,
    iat: now - 10,
    auth_time: now - 10,
    exp: now + 3600,
    email: `${uid}@tandaiu.com`,
    ...extra,
  });
  return `${header}.${payload}.`;
}

describe('Cloudflare Worker security, crypto, and OAuth2', () => {
  it('blocks unsafe environment combinations (Emulator on Production project / Prod Midtrans on Emulator)', () => {
    assert.throws(() =>
      assertSafeEnvironment({
        FIREBASE_PROJECT_ID: 'presensi-praktikum-80d68',
        FIREBASE_EMULATOR_MODE: 'true',
        FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
        FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      }),
    );
    assert.throws(() =>
      assertSafeEnvironment(createBaseEnv({ MIDTRANS_IS_PRODUCTION: 'true' })),
    );
  });

  it('verifies Firebase ID Token RS256 via JWKS and rejects expired/wrong-aud/tampered tokens', async () => {
    clearJwksCacheForTests();
    const { pair, publicJwk } = await generateRsaPair();
    const now = Math.floor(Date.now() / 1000);
    const prodEnv: WorkerEnv = {
      FIREBASE_PROJECT_ID: 'presensi-praktikum-80d68',
      FIREBASE_EMULATOR_MODE: 'false',
      MIDTRANS_IS_PRODUCTION: 'false',
    };

    const jwksFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ keys: [{ ...publicJwk, kid: 'kid-1', alg: 'RS256' }] }),
        { status: 200, headers: { 'Cache-Control': 'public, max-age=3600' } },
      );

    const validToken = await signJwt(
      pair.privateKey,
      { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      {
        aud: 'presensi-praktikum-80d68',
        iss: 'https://securetoken.google.com/presensi-praktikum-80d68',
        sub: 'uid-fajar',
        iat: now - 10,
        auth_time: now - 10,
        exp: now + 1800,
        assistantSemesterParity: 'ganjil',
      },
    );

    const verified = await verifyFirebaseIdToken(`Bearer ${validToken}`, prodEnv, {
      fetchImpl: jwksFetch,
      nowMs: now * 1000,
    });
    assert.equal(verified.uid, 'uid-fajar');
    assert.equal(verified.claims.assistantSemesterParity, 'ganjil');

    // Expired token rejected
    const expiredToken = await signJwt(
      pair.privateKey,
      { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      {
        aud: 'presensi-praktikum-80d68',
        iss: 'https://securetoken.google.com/presensi-praktikum-80d68',
        sub: 'uid-fajar',
        iat: now - 7200,
        auth_time: now - 7200,
        exp: now - 300,
      },
    );
    await assert.rejects(() =>
      verifyFirebaseIdToken(`Bearer ${expiredToken}`, prodEnv, {
        fetchImpl: jwksFetch,
        nowMs: now * 1000,
      }),
    );

    // Wrong audience rejected
    const wrongAudToken = await signJwt(
      pair.privateKey,
      { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      {
        aud: 'other-project',
        iss: 'https://securetoken.google.com/other-project',
        sub: 'uid-fajar',
        iat: now - 10,
        auth_time: now - 10,
        exp: now + 1800,
      },
    );
    await assert.rejects(() =>
      verifyFirebaseIdToken(`Bearer ${wrongAudToken}`, prodEnv, {
        fetchImpl: jwksFetch,
        nowMs: now * 1000,
      }),
    );

    // Tampered signature rejected
    const tampered = `${validToken.slice(0, -4)}AAAA`;
    await assert.rejects(() =>
      verifyFirebaseIdToken(`Bearer ${tampered}`, prodEnv, {
        fetchImpl: jwksFetch,
        nowMs: now * 1000,
      }),
    );
  });

  it('signs Google Service Account JWT and caches OAuth2 access token', async () => {
    clearGoogleOAuthCacheForTests();
    const { pem } = await generateRsaPair();
    let callCount = 0;
    const oauthFetch: typeof fetch = async (_url, init) => {
      callCount += 1;
      const body = String(init?.body ?? '');
      assert.ok(body.includes('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer'));
      return new Response(
        JSON.stringify({ access_token: 'ya29.mock-access-token', expires_in: 3600 }),
        { status: 200 },
      );
    };

    const t1 = await getGoogleAccessToken(
      { clientEmail: 'worker@presensi-praktikum-80d68.iam.gserviceaccount.com', privateKey: pem },
      { fetchImpl: oauthFetch, nowMs: 1_700_000_000_000 },
    );
    const t2 = await getGoogleAccessToken(
      { clientEmail: 'worker@presensi-praktikum-80d68.iam.gserviceaccount.com', privateKey: pem },
      { fetchImpl: oauthFetch, nowMs: 1_700_000_060_000 },
    );
    assert.equal(t1, 'ya29.mock-access-token');
    assert.equal(t2, 'ya29.mock-access-token');
    assert.equal(callCount, 1);
  });

  it('verifies Midtrans SHA-512 signatures and rejects Production keys in Sandbox mode', async () => {
    const sig = await computeMidtransSignature({
      orderId: 'TND-TEST-1',
      statusCode: '200',
      grossAmount: '5000.00',
      signatureSecretKey: 'SB-Mid-server-SIGKEY456',
    });
    assert.equal(
      await verifyMidtransSignature({
        orderId: 'TND-TEST-1',
        statusCode: '200',
        grossAmount: '5000.00',
        signatureSecretKey: 'SB-Mid-server-SIGKEY456',
        signatureKey: sig,
      }),
      true,
    );
    assert.equal(
      await verifyMidtransSignature({
        orderId: 'TND-TEST-1',
        statusCode: '200',
        grossAmount: '1000.00',
        signatureSecretKey: 'SB-Mid-server-SIGKEY456',
        signatureKey: sig,
      }),
      false,
    );

    const badProdConfig = getMidtransConfig({
      MIDTRANS_SERVER_KEY: 'Mid-server-LIVEKEY',
      MIDTRANS_IS_PRODUCTION: 'false',
    });
    await assert.rejects(
      () =>
        createSnapTransaction(
          { orderId: 'TND-1', amount: 5000, fineId: 's1_u1' },
          badProdConfig,
        ),
      (error: unknown) =>
        error instanceof MidtransRequestError && error.safeCode === 'ENVIRONMENT_KEY_MISMATCH',
    );
  });
});

describe('Cloudflare Worker full payment flow, webhook, notifications, and security scenarios', () => {
  function setupMockEnvAndDb() {
    const db = new InMemoryFirestore();
    const env = createBaseEnv();
    db.seed('users/u-fajar', { name: 'Fajar Nugroho', email: 'fajar@tandaiu.com', role: 'praktikan' });
    db.seed('users/u-other', { name: 'Praktikan Lain', email: 'other@tandaiu.com', role: 'praktikan' });
    db.seed('users/u-asprak', { name: 'Asprak 2', email: 'asprak2@tandaiu.com', role: 'asprak' });
    db.seed('asprakAssignments/assign-1', {
      uid: 'u-asprak',
      active: true,
      classIds: ['class-a1'],
      scheduleIds: ['sched-1'],
    });
    db.seed('sessions/s1', {
      classId: 'class-a1',
      scheduleId: 'sched-1',
      className: 'A1',
      practicumName: 'Praktikum Basis Data',
      status: 'terjadwal',
      startsAt: FirestoreTimestamp.fromMillis(Date.now() - 60_000),
      endsAt: FirestoreTimestamp.fromMillis(Date.now() + 3_600_000),
    });
    db.seed('enrollments/class-a1_u-fajar', { classId: 'class-a1', praktikanId: 'u-fajar' });
    db.seed('fines/s1_u-fajar', {
      uid: 'u-fajar',
      sessionId: 's1',
      attendanceId: 's1_u-fajar',
      amount: 5000,
      currency: 'IDR',
      status: 'unpaid',
      reason: 'Terlambat praktikum',
    });
    db.seed('deviceTokens/dev-valid', {
      uid: 'u-fajar',
      token: 'valid-fcm-token-fajar',
      platform: 'android',
    });
    db.seed('deviceTokens/dev-invalid', {
      uid: 'u-fajar',
      token: `${MOCK_INVALID_TOKEN_PREFIX}dead-device`,
      platform: 'android',
    });
    return { db, env };
  }

  function createRouterFetch(handlers: {
    snap?: (body: Record<string, unknown>) => Response;
    coreStatus?: (orderId: string) => Response;
  }): typeof fetch {
    return async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/identitytoolkit.googleapis.com/v1/accounts:lookup')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { idToken?: string };
        const parts = (parsed.idToken ?? '').split('.');
        const payload = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as {
          sub?: string;
          email?: string;
        };
        return new Response(
          JSON.stringify({ users: [{ localId: payload.sub, email: payload.email }] }),
          { status: 200 },
        );
      }
      if (url.includes('/snap/v1/transactions')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        if (handlers.snap) return handlers.snap(body);
        return new Response(
          JSON.stringify({
            token: 'snap-tok-123',
            redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-tok-123',
          }),
          { status: 201 },
        );
      }
      if (url.includes('/v2/') && url.endsWith('/status')) {
        const match = /\/v2\/([^/]+)\/status$/.exec(url);
        const orderId = decodeURIComponent(match?.[1] ?? '');
        if (handlers.coreStatus) return handlers.coreStatus(orderId);
        return new Response(JSON.stringify({ status_code: '404' }), { status: 404 });
      }
      throw new Error(`Unexpected fetch URL in test: ${url}`);
    };
  }

  it('covers create, spoofed amount rejection, ownership check, double-payment lock, close-before-pay, webhook settlement, FCM notification, invalid token cleanup, and duplicate replay', async () => {
    const { db, env } = setupMockEnvAndDb();
    const sentMessages: { token: string; type: string; paymentId?: string }[] = [];
    const fcmSender: FcmSender = async (msg) => {
      if (msg.token.startsWith(MOCK_INVALID_TOKEN_PREFIX)) {
        return { ok: false, errorCode: 'UNREGISTERED', invalidToken: true };
      }
      sentMessages.push({ token: msg.token, type: msg.data.type, paymentId: msg.data.paymentId });
      return { ok: true };
    };

    let snapGrossAmountSeen = 0;
    let gatewayMode: '404' | 'pending' | 'settlement' = '404';
    const fetchImpl = createRouterFetch({
      snap: (body) => {
        snapGrossAmountSeen = Number(
          (body.transaction_details as { gross_amount?: number })?.gross_amount ?? 0,
        );
        return new Response(
          JSON.stringify({
            token: 'snap-tok-fajar',
            redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-tok-fajar',
          }),
          { status: 201 },
        );
      },
      coreStatus: (orderId) => {
        if (gatewayMode === '404') {
          return new Response(JSON.stringify({ status_code: '404', status_message: 'Not found' }), { status: 404 });
        }
        if (gatewayMode === 'pending') {
          return new Response(
            JSON.stringify({
              order_id: orderId,
              transaction_status: 'pending',
              status_code: '201',
              gross_amount: '5000.00',
              payment_type: 'qris',
              transaction_id: 'tx-qris-1',
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            order_id: orderId,
            transaction_status: 'settlement',
            fraud_status: 'accept',
            status_code: '200',
            gross_amount: '5000.00',
            payment_type: 'qris',
            transaction_id: 'tx-qris-1',
          }),
          { status: 200 },
        );
      },
    });

    // Scenario 16: Another user cannot pay Fajar's fine
    const otherRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeUnsignedEmulatorJwt('u-other')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId: 's1_u-fajar' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(otherRes.status, 403);

    // Scenario 3, 4, 17: Create payment ignores client-supplied amount (always uses Firestore 5000)
    const fajarToken = makeUnsignedEmulatorJwt('u-fajar');
    const createRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fajarToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId: 's1_u-fajar', amount: 1 }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(createRes.status, 200);
    const created = (await createRes.json()) as {
      paymentId: string;
      gatewayOrderId: string;
      transactionToken: string;
      redirectUrl: string;
    };
    assert.equal(snapGrossAmountSeen, 5000);
    assert.equal(created.transactionToken, 'snap-tok-fajar');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'pending');
    assert.equal(db.read('paymentLocks/s1_u-fajar')?.activePaymentId, created.paymentId);

    // Scenario 19: Double payment prevented (reuses active pending payment, no duplicate order)
    const createAgainRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fajarToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId: 's1_u-fajar' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(createAgainRes.status, 200);
    const reused = (await createAgainRes.json()) as { paymentId: string; gatewayOrderId: string };
    assert.equal(reused.paymentId, created.paymentId);
    assert.equal(reused.gatewayOrderId, created.gatewayOrderId);

    // Scenario 21: User closes Midtrans page before selecting method (404 from Core API) -> stays pending
    const verifyEarlyRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fajarToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentId: created.paymentId }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(verifyEarlyRes.status, 200);
    const verifyEarly = (await verifyEarlyRes.json()) as { paymentStatus: string };
    assert.equal(verifyEarly.paymentStatus, 'pending');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'pending');

    // Scenario 13: Pending webhook triggers payment_action_required once
    gatewayMode = 'pending';
    const pendingSig = await computeMidtransSignature({
      orderId: created.gatewayOrderId,
      statusCode: '201',
      grossAmount: '5000.00',
      signatureSecretKey: env.MIDTRANS_SIGNATURE_SECRET_KEY!,
    });
    const pendingWebhookRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/webhooks/midtrans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: created.gatewayOrderId,
          status_code: '201',
          gross_amount: '5000.00',
          transaction_status: 'pending',
          payment_type: 'qris',
          signature_key: pendingSig,
        }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(pendingWebhookRes.status, 200);
    assert.equal(sentMessages.filter((m) => m.type === 'payment_action_required').length, 1);
    // Invalid device token was cleaned up!
    assert.equal(db.read('deviceTokens/dev-invalid'), undefined);

    // Tampered webhook signature rejected (401)
    const badSigRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/webhooks/midtrans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: created.gatewayOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          transaction_status: 'settlement',
          signature_key: '0'.repeat(128),
        }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(badSigRes.status, 401);

    // Scenario 5, 6, 7, 8, 11: Settlement webhook updates payment=success, fine=paid, deletes lock, sends payment_success notification
    gatewayMode = 'settlement';
    const settleSig = await computeMidtransSignature({
      orderId: created.gatewayOrderId,
      statusCode: '200',
      grossAmount: '5000.00',
      signatureSecretKey: env.MIDTRANS_SIGNATURE_SECRET_KEY!,
    });
    const settleRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/webhooks/midtrans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: created.gatewayOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          transaction_status: 'settlement',
          fraud_status: 'accept',
          payment_type: 'qris',
          transaction_id: 'tx-qris-1',
          signature_key: settleSig,
        }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(settleRes.status, 200);
    const settledBody = (await settleRes.json()) as {
      ok: boolean;
      paymentStatus: string;
      fineStatus: string;
      duplicate: boolean;
      notificationStatus: string;
    };
    assert.equal(settledBody.paymentStatus, 'success');
    assert.equal(settledBody.fineStatus, 'paid');
    assert.equal(settledBody.duplicate, false);
    assert.equal(settledBody.notificationStatus, 'sent');
    assert.equal(db.read(`payments/${created.paymentId}`)?.status, 'success');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'paid');
    assert.equal(db.read('paymentLocks/s1_u-fajar'), undefined);
    assert.equal(sentMessages.filter((m) => m.type === 'payment_success').length, 1);

    // Scenario 15: Duplicate webhook is idempotent, does NOT re-send notification, and does NOT duplicate audit log
    const auditLogsBeforeDup = await db.query('paymentAuditLogs', []);
    const dupRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/webhooks/midtrans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: created.gatewayOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          transaction_status: 'settlement',
          fraud_status: 'accept',
          signature_key: settleSig,
        }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as { duplicate: boolean };
    assert.equal(dupBody.duplicate, true);
    assert.equal(sentMessages.filter((m) => m.type === 'payment_success').length, 1);
    const auditLogsAfterDup = await db.query('paymentAuditLogs', []);
    assert.equal(auditLogsAfterDup.length, auditLogsBeforeDup.length);
    assert.ok(auditLogsAfterDup.some((doc) => doc.data?.action === 'payment_created' && doc.data?.actorRole === 'praktikan'));
    assert.ok(auditLogsAfterDup.some((doc) => doc.data?.action === 'webhook_status_update' && doc.data?.actorRole === 'gateway'));

    // Scenario 22: Re-verify returns actual success status
    const verifyAfterRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fajarToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentId: created.paymentId }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(verifyAfterRes.status, 200);
    const verifyAfter = (await verifyAfterRes.json()) as { paymentStatus: string; amount: number };
    assert.equal(verifyAfter.paymentStatus, 'success');
    assert.equal(verifyAfter.amount, 5000);
  });

  it('covers failed, expired, network failure rollback, stale-payment guard, and outbox notification retry', async () => {
    const { db, env } = setupMockEnvAndDb();
    const fajarToken = makeUnsignedEmulatorJwt('u-fajar');

    // Scenario 20: Network failure on Snap creation rolls back lock & never sets success
    const failingSnapFetch = createRouterFetch({
      snap: () => new Response(JSON.stringify({ status_message: 'Gateway down' }), { status: 503 }),
    });
    const failCreate = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/create', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fineId: 's1_u-fajar' }),
      }),
      env,
      { db, fetchImpl: failingSnapFetch },
    );
    assert.equal(failCreate.status, 503);
    assert.equal(db.read('paymentLocks/s1_u-fajar'), undefined);
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'failed');

    // Scenario 14: Expired payment + FCM transient failure -> outbox retry succeeds
    let fcmFailOnce = true;
    const retryableFcm: FcmSender = async (msg) => {
      if (msg.token.startsWith(MOCK_INVALID_TOKEN_PREFIX)) {
        return { ok: false, errorCode: 'UNREGISTERED', invalidToken: true };
      }
      if (fcmFailOnce) {
        fcmFailOnce = false;
        return { ok: false, errorCode: 'UNAVAILABLE', invalidToken: false };
      }
      return { ok: true };
    };
    const expireFetch = createRouterFetch({
      coreStatus: (orderId) =>
        new Response(
          JSON.stringify({
            order_id: orderId,
            transaction_status: 'expire',
            status_code: '202',
            gross_amount: '5000.00',
          }),
          { status: 200 },
        ),
    });
    const createdExp = (await (
      await handleWorkerRequest(
        new Request('http://127.0.0.1:8787/api/payments/create', {
          method: 'POST',
          headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fineId: 's1_u-fajar' }),
        }),
        env,
        { db, fetchImpl: expireFetch, fcmSender: retryableFcm },
      )
    ).json()) as { paymentId: string; gatewayOrderId: string };

    const expSig = await computeMidtransSignature({
      orderId: createdExp.gatewayOrderId,
      statusCode: '202',
      grossAmount: '5000.00',
      signatureSecretKey: env.MIDTRANS_SIGNATURE_SECRET_KEY!,
    });
    const expWebhook = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/webhooks/midtrans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: createdExp.gatewayOrderId,
          status_code: '202',
          gross_amount: '5000.00',
          transaction_status: 'expire',
          signature_key: expSig,
        }),
      }),
      env,
      { db, fetchImpl: expireFetch, fcmSender: retryableFcm },
    );
    assert.equal(expWebhook.status, 200);
    assert.equal(db.read(`payments/${createdExp.paymentId}`)?.status, 'expired');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'failed');
    const outboxId = `payment_${createdExp.paymentId}_payment_failed`;
    assert.equal(db.read(`${OUTBOX_COLLECTION}/${outboxId}`)?.status, 'failed');

    // Reset nextRetryAt to now and invoke retry endpoint with X-Internal-Secret
    await db.updateDoc(`${OUTBOX_COLLECTION}/${outboxId}`, {
      nextRetryAt: FirestoreTimestamp.fromMillis(Date.now() - 1000),
    });
    const retryRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/internal/notifications/retry', {
        method: 'POST',
        headers: { 'X-Internal-Secret': 'cron-secret-test' },
      }),
      env,
      { db, fetchImpl: expireFetch, fcmSender: retryableFcm },
    );
    assert.equal(retryRes.status, 200);
    assert.equal(db.read(`${OUTBOX_COLLECTION}/${outboxId}`)?.status, 'sent');

    // Scenario 12: New retry attempt succeeds while old failed attempt cannot overwrite newer fine
    const denyFetch = createRouterFetch({
      coreStatus: (orderId) =>
        new Response(
          JSON.stringify({
            order_id: orderId,
            transaction_status: 'deny',
            status_code: '202',
            gross_amount: '5000.00',
          }),
          { status: 200 },
        ),
    });
    const createdDeny = (await (
      await handleWorkerRequest(
        new Request('http://127.0.0.1:8787/api/payments/create', {
          method: 'POST',
          headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fineId: 's1_u-fajar' }),
        }),
        env,
        { db, fetchImpl: denyFetch, fcmSender: retryableFcm },
      )
    ).json()) as { paymentId: string; gatewayOrderId: string };
    const verifyDeny = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: createdDeny.paymentId }),
      }),
      env,
      { db, fetchImpl: denyFetch, fcmSender: retryableFcm },
    );
    assert.equal(verifyDeny.status, 200);
    assert.equal(db.read(`payments/${createdDeny.paymentId}`)?.status, 'failed');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'failed');
  });

  it('handles Asprak sync-access, session open/close, and permit decision with fine cancellation + FCM outbox', async () => {
    const { db, env } = setupMockEnvAndDb();
    const asprakToken = makeUnsignedEmulatorJwt('u-asprak');
    const fetchImpl = createRouterFetch({});
    const fcmSent: string[] = [];
    const fcmSender: FcmSender = async (msg) => {
      if (msg.token.startsWith(MOCK_INVALID_TOKEN_PREFIX)) {
        return { ok: false, errorCode: 'UNREGISTERED', invalidToken: true };
      }
      fcmSent.push(msg.data.type);
      return { ok: true };
    };

    const syncRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/asprak/sync-access', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(syncRes.status, 200);
    assert.equal(db.read('asprakClassAccess/class-a1_u-asprak')?.active, true);

    const openRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/open', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's1' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(openRes.status, 200);
    assert.equal(db.read('sessions/s1')?.status, 'dibuka');
    assert.ok(fcmSent.includes('session_opened'));

    const issueQrRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/qr/issue', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's1' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(issueQrRes.status, 200);
    const issueQrBody = (await issueQrRes.json()) as { ok: boolean; qrPayload: string; expiresAt: string };
    assert.equal(issueQrBody.ok, true);
    assert.ok(issueQrBody.qrPayload.startsWith('TANDAIU-ATTENDANCE:1:'));

    const revokeQrRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/qr/revoke', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's1' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(revokeQrRes.status, 200);
    const revokeQrBody = (await revokeQrRes.json()) as { ok: boolean; revoked: boolean };
    assert.equal(revokeQrBody.revoked, true);

    db.seed('attendances/s1_u-cancel', {
      sessionId: 's1',
      praktikanId: 'u-cancel',
      status: 'hadir',
    });
    const cancelRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/attendances/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's1', attendanceId: 's1_u-cancel', reason: 'duplikat' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(db.read('attendances/s1_u-cancel')?.status, 'dibatalkan');

    db.seed('permits/s1_u-fajar', {
      sessionId: 's1',
      studentId: 'u-fajar',
      studentName: 'Fajar Nugroho',
      status: 'pending',
    });
    const permitRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/permits/decision', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ permitId: 's1_u-fajar', decision: 'approved' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(permitRes.status, 200);
    const permitBody = (await permitRes.json()) as { cancellation: string; fineStatus: string };
    assert.equal(permitBody.cancellation, 'cancelled');
    assert.equal(permitBody.fineStatus, 'cancelled');
    assert.equal(db.read('fines/s1_u-fajar')?.status, 'cancelled');
    assert.equal(db.read('attendances/s1_u-fajar')?.status, 'izin');
    assert.ok(fcmSent.includes('permit_result'));

    const closeRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/close', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's1' }),
      }),
      env,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(closeRes.status, 200);
    assert.equal(db.read('sessions/s1')?.status, 'ditutup');
  });

  it('S4-SRS-18/19/20 + K-02: createFineIfLate handles on-time, late, idempotency, absent, K-02 unset, permit race, and cross-user denial', async () => {
    const { db, env: baseEnv } = setupMockEnvAndDb();
    const fcmSent: string[] = [];
    const fcmSender = async (msg: { data: Record<string, string> }) => {
      fcmSent.push(msg.data.type);
      return { ok: true as const };
    };
    const fetchImpl = createRouterFetch({});

    db.seed('users/u-fajar', { role: 'praktikan', name: 'Fajar Nugroho', email: 'fajar@tandaiu.com' });
    db.seed('users/u-other', { role: 'praktikan', name: 'Praktikan Lain', email: 'other@tandaiu.com' });
    db.seed('users/u-asprak', { role: 'asprak', name: 'Asprak A1', email: 'asprak@tandaiu.com' });
    db.seed('asprakAssignments/lab-1_u-asprak', {
      uid: 'u-asprak',
      laboratoryId: 'lab-1',
      classIds: ['c1'],
      scheduleIds: [],
      active: true,
    });
    db.seed('asprakClassAccess/c1_u-asprak', { uid: 'u-asprak', classId: 'c1', active: true });
    db.seed('deviceTokens/tok-fajar', { uid: 'u-fajar', token: 'fcm-tok-fajar', platform: 'android' });
    db.seed('laboratories/lab-1', { name: 'Lab PBO', gracePeriodMinutes: 15, isActive: true });

    const startsAt = FirestoreTimestamp.fromDate(new Date('2026-12-01T08:00:00.000Z'));
    const endsAt = FirestoreTimestamp.fromDate(new Date('2026-12-01T10:00:00.000Z'));
    db.seed('sessions/s-ontime', {
      classId: 'c1',
      courseId: 'pbo',
      practicumName: 'PBO',
      className: 'A1',
      laboratoryId: 'lab-1',
      startsAt,
      endsAt,
      status: 'dibuka',
    });
    db.seed('sessions/s-late', {
      classId: 'c1',
      courseId: 'pbo',
      practicumName: 'PBO',
      className: 'A1',
      laboratoryId: 'lab-1',
      startsAt,
      endsAt,
      status: 'dibuka',
    });
    db.seed('sessions/s-absent', {
      classId: 'c1',
      courseId: 'pbo',
      practicumName: 'PBO',
      className: 'A1',
      laboratoryId: 'lab-1',
      startsAt,
      endsAt,
      status: 'ditutup',
    });
    db.seed('sessions/s-permit-first', {
      classId: 'c1',
      courseId: 'pbo',
      practicumName: 'PBO',
      className: 'A1',
      laboratoryId: 'lab-1',
      startsAt,
      endsAt,
      status: 'dibuka',
    });

    // 1. Check-in tepat waktu (tepat pada startsAt + 15 menit) -> TIDAK ada denda
    db.seed('attendances/s-ontime_u-fajar', {
      sessionId: 's-ontime',
      praktikanId: 'u-fajar',
      status: 'hadir',
      attendedAt: FirestoreTimestamp.fromDate(new Date('2026-12-01T08:15:00.000Z')),
    });
    const envWithK02 = { ...baseEnv, LATE_FINE_AMOUNT_IDR: '5000' };
    const fajarToken = makeUnsignedEmulatorJwt('u-fajar');
    const asprakToken = makeUnsignedEmulatorJwt('u-asprak');

    const onTimeRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-ontime' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(onTimeRes.status, 200);
    const onTimeBody = (await onTimeRes.json()) as {
      lateStatus: string;
      fineCreated: boolean;
      skippedReason: string;
    };
    assert.equal(onTimeBody.lateStatus, 'tepat_waktu');
    assert.equal(onTimeBody.fineCreated, false);
    assert.equal(onTimeBody.skippedReason, 'ON_TIME');
    assert.equal(db.read('fines/s-ontime_u-fajar'), undefined);

    // 2a. Check-in terlambat (1 detik lewat batas grace) saat K-02 BELUM dikonfigurasi -> TIDAK mengarang nominal!
    db.seed('attendances/s-late_u-fajar', {
      sessionId: 's-late',
      praktikanId: 'u-fajar',
      status: 'hadir',
      attendedAt: FirestoreTimestamp.fromDate(new Date('2026-12-01T08:15:01.000Z')),
    });
    const envNoK02 = { ...baseEnv, LATE_FINE_AMOUNT_IDR: '' };
    const noK02Res = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-late', amount: 1 }),
      }),
      envNoK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(noK02Res.status, 200);
    const noK02Body = (await noK02Res.json()) as {
      lateStatus: string;
      fineCreated: boolean;
      skippedReason: string;
    };
    assert.equal(noK02Body.lateStatus, 'terlambat');
    assert.equal(noK02Body.fineCreated, false);
    assert.equal(noK02Body.skippedReason, 'FINE_AMOUNT_NOT_CONFIGURED_K02');
    assert.equal(db.read('fines/s-late_u-fajar'), undefined);
    // graceDeadlineAt & lateMinutes tersimpan & tidak berubah walau gracePeriodMinutes lab diubah nanti
    assert.equal(db.read('attendances/s-late_u-fajar')?.lateStatus, 'terlambat');
    assert.equal(db.read('attendances/s-late_u-fajar')?.graceDeadlineAt, '2026-12-01T08:15:00.000Z');
    assert.equal(db.read('attendances/s-late_u-fajar')?.lateMinutes, 1);
    assert.equal(db.read('attendances/s-ontime_u-fajar')?.lateStatus, 'tepat_waktu');
    assert.equal(db.read('attendances/s-ontime_u-fajar')?.lateMinutes, 0);
    db.seed('laboratories/lab-1', { name: 'Lab PBO', gracePeriodMinutes: 60, isActive: true });

    // 2b. Check-in terlambat dengan K-02 terkonfigurasi -> buat denda otomatis (abaikan spoofed amount)
    const lateRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-late', amount: 1 }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(lateRes.status, 200);
    const lateBody = (await lateRes.json()) as {
      lateStatus: string;
      fineCreated: boolean;
      fineId: string;
      amount: number;
      fineStatus: string;
    };
    assert.equal(lateBody.lateStatus, 'terlambat');
    assert.equal(lateBody.fineCreated, true);
    assert.equal(lateBody.fineId, 's-late_u-fajar');
    assert.equal(lateBody.amount, 5000);
    assert.equal(lateBody.fineStatus, 'unpaid');
    assert.equal(db.read('fines/s-late_u-fajar')?.status, 'unpaid');
    assert.equal(db.read('fines/s-late_u-fajar')?.amount, 5000);
    assert.ok(fcmSent.includes('fine_created'));

    // 3. Idempotensi: pemanggilan ulang tidak membuat denda ganda
    const dupRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-late' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as {
      fineCreated: boolean;
      alreadyExists: boolean;
      skippedReason: string;
    };
    assert.equal(dupBody.fineCreated, false);
    assert.equal(dupBody.alreadyExists, true);
    assert.equal(dupBody.skippedReason, 'ALREADY_EXISTS');

    // 4. Tidak hadir (tanpa record attendance) -> tidak dibuatkan denda
    const absentRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-absent' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(absentRes.status, 404);
    assert.equal(db.read('fines/s-absent_u-fajar'), undefined);

    // 5a. Izin disetujui setelah denda unpaid -> attendance menjadi `izin` & denda `cancelled` atomik
    db.seed('permits/s-late_u-fajar', {
      sessionId: 's-late',
      studentId: 'u-fajar',
      studentName: 'Fajar Nugroho',
      status: 'pending',
    });
    const approveRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/permits/decision', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ permitId: 's-late_u-fajar', decision: 'approved' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(approveRes.status, 200);
    assert.equal(db.read('attendances/s-late_u-fajar')?.status, 'izin');
    assert.equal(db.read('fines/s-late_u-fajar')?.status, 'cancelled');

    // 5b. Izin disetujui terlebih dahulu -> createFineIfLate tidak boleh membuat denda
    db.seed('permits/s-permit-first_u-fajar', {
      sessionId: 's-permit-first',
      studentId: 'u-fajar',
      status: 'approved',
    });
    db.seed('attendances/s-permit-first_u-fajar', {
      sessionId: 's-permit-first',
      praktikanId: 'u-fajar',
      status: 'hadir',
      attendedAt: FirestoreTimestamp.fromDate(new Date('2026-12-01T08:30:00.000Z')),
    });
    const raceRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fajarToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-permit-first' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(raceRes.status, 200);
    const raceBody = (await raceRes.json()) as { fineCreated: boolean; skippedReason: string };
    assert.equal(raceBody.fineCreated, false);
    assert.equal(raceBody.skippedReason, 'PERMIT_APPROVED');
    assert.equal(db.read('fines/s-permit-first_u-fajar'), undefined);

    // 6. Praktikan lain ditolak mengevaluasi presensi milik Fajar
    const otherRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeUnsignedEmulatorJwt('u-other')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId: 's-late', uid: 'u-fajar' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(otherRes.status, 403);

    // 7. S4-SRS-22/27: Asprak dilarang membuat transaksi checkout maupun memverifikasi pembayaran Praktikan
    db.seed('fines/s-pay-check_u-fajar', {
      uid: 'u-fajar',
      sessionId: 's-ontime',
      attendanceId: 's-ontime_u-fajar',
      amount: 5000,
      currency: 'IDR',
      status: 'unpaid',
    });
    db.seed('payments/pay-check-1', {
      fineId: 's-pay-check_u-fajar',
      uid: 'u-fajar',
      sessionId: 's-ontime',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-ASPRAK-BLOCK-1',
      status: 'pending',
      amount: 5000,
      currency: 'IDR',
    });
    const asprakPayCreate = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/create', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fineId: 's-pay-check_u-fajar' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(asprakPayCreate.status, 403);

    const asprakPayVerify = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/payments/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: 'pay-check-1' }),
      }),
      envWithK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(asprakPayVerify.status, 403);

    // 8. Presensi lama pada sesi yang sudah ditutup dapat dievaluasi Asprak in-scope (persists lateStatus, graceDeadlineAt, lateMinutes)
    db.seed('laboratories/lab-legacy', { name: 'Lab Legacy', gracePeriodMinutes: 10, isActive: true });
    db.seed('sessions/s-closed-legacy', {
      classId: 'c1',
      laboratoryId: 'lab-legacy',
      practicumName: 'PBO',
      status: 'ditutup',
      startsAt: FirestoreTimestamp.fromDate(new Date('2026-10-20T03:00:00.000Z')),
      endsAt: FirestoreTimestamp.fromDate(new Date('2026-10-20T05:00:00.000Z')),
    });
    db.seed('attendances/s-closed-legacy_u-fajar', {
      sessionId: 's-closed-legacy',
      praktikanId: 'u-fajar',
      praktikanName: 'Fajar Nugroho',
      status: 'hadir',
      attendedAt: FirestoreTimestamp.fromDate(new Date('2026-10-20T03:17:00.000Z')),
    });
    const legacyEvalRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/fines/evaluate-late', {
        method: 'POST',
        headers: { Authorization: `Bearer ${asprakToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-closed-legacy', uid: 'u-fajar' }),
      }),
      envNoK02,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(legacyEvalRes.status, 200);
    const legacyEval = (await legacyEvalRes.json()) as {
      lateStatus: string;
      lateMinutes: number;
      graceDeadlineAt: string;
      fineCreated: boolean;
      skippedReason: string;
    };
    assert.equal(legacyEval.lateStatus, 'terlambat');
    assert.equal(legacyEval.lateMinutes, 7);
    assert.equal(legacyEval.graceDeadlineAt, '2026-10-20T03:10:00.000Z');
    assert.equal(legacyEval.fineCreated, false);
    assert.equal(legacyEval.skippedReason, 'FINE_AMOUNT_NOT_CONFIGURED_K02');
    assert.equal(db.read('attendances/s-closed-legacy_u-fajar')?.lateStatus, 'terlambat');
    assert.equal(db.read('attendances/s-closed-legacy_u-fajar')?.lateMinutes, 7);
    assert.equal(db.read('attendances/s-closed-legacy_u-fajar')?.graceDeadlineAt, '2026-10-20T03:10:00.000Z');
  });

  it('notify-rescheduled: Aslab mengirim push notifikasi pindah sesi ke praktikan aktif dan praktikan ditolak', async () => {
    const { db, env: baseEnv } = setupMockEnvAndDb();
    db.seed('users/u-aslab', { role: 'aslab', name: 'Aslab Uji', email: 'aslab@example.test', active: true });
    db.seed('users/u-fajar', { role: 'praktikan', name: 'Fajar Nugroho', email: 'fajar@example.test' });
    db.seed('sessions/s-moved', {
      classId: 'class-a1',
      courseId: 'dasar-pemrograman',
      practicumName: 'Dasar Pemrograman',
      className: 'A1',
      scheduleId: 'sch-a1',
      laboratoryId: 'lab-baru',
      status: 'terjadwal',
      startsAt: FirestoreTimestamp.fromDate(new Date('2026-10-29T06:00:00.000Z')),
      endsAt: FirestoreTimestamp.fromDate(new Date('2026-10-29T08:00:00.000Z')),
      semester: 1,
      semesterParity: 'ganjil',
      assistantUid: 'u-asprak',
    });
    db.seed('enrollments/class-a1_u-fajar', {
      classId: 'class-a1',
      praktikanId: 'u-fajar',
      active: true,
    });
    db.seed('enrollments/class-a1_u-nonaktif', {
      classId: 'class-a1',
      praktikanId: 'u-nonaktif',
      active: false,
    });
    db.seed('deviceTokens/tok-fajar', {
      uid: 'u-fajar',
      token: 'fcm-token-fajar-valid',
      platform: 'android',
    });

    const sent: Array<{ token: string; title: string; body: string; data: Record<string, string> }> = [];
    const fcmSender: FcmSender = async (message) => {
      sent.push(message);
      return { ok: true };
    };
    const fetchImpl = createRouterFetch({});
    const aslabToken = makeUnsignedEmulatorJwt('u-aslab');
    const praktikanToken = makeUnsignedEmulatorJwt('u-fajar');

    const deniedRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/notify-rescheduled', {
        method: 'POST',
        headers: { Authorization: `Bearer ${praktikanToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-moved', changedFields: ['startsAt'] }),
      }),
      baseEnv,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(deniedRes.status, 403);

    const okRes = await handleWorkerRequest(
      new Request('http://127.0.0.1:8787/api/sessions/notify-rescheduled', {
        method: 'POST',
        headers: { Authorization: `Bearer ${aslabToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-moved', changedFields: ['startsAt', 'laboratoryId'] }),
      }),
      baseEnv,
      { db, fetchImpl, fcmSender },
    );
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { ok: boolean; notifiedCount: number };
    assert.equal(body.ok, true);
    assert.equal(body.notifiedCount, 1);
    const fajarMsg = sent.find((m) => m.token === 'fcm-token-fajar-valid');
    assert.ok(fajarMsg, 'FCM notification harus terkirim ke token praktikan aktif');
    assert.equal(fajarMsg.title, 'Jadwal praktikum berubah');
    assert.equal(fajarMsg.data.type, 'schedule_changed');
    assert.equal(fajarMsg.data.scheduleId, 'sch-a1');
    assert.equal(fajarMsg.data.sessionId, 's-moved');
  });
});
