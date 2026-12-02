import assert from 'node:assert/strict';
import test from 'node:test';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { handleSyncAsprakAccess } from '../src/asprakAccess';
import {
  buildMidtransSignature,
  cancelFineForApprovedPermit,
  createSnapTransaction,
  getMidtransConfig,
  getMidtransTransactionStatus,
  handleCreateFineIfLate,
  handleCreateFinePayment,
  handleMidtransWebhook,
  handleReviewPermitDecision,
  handleVerifyPayment,
  isSafeMidtransRedirectUrl,
  mapMidtransStatus,
  MIDTRANS_PRODUCTION_API_BASE_URL,
  MIDTRANS_PRODUCTION_BASE_URL,
  MIDTRANS_SANDBOX_API_BASE_URL,
  MIDTRANS_SANDBOX_BASE_URL,
  MidtransRequestError,
  resolveFineTransition,
  transitionFine,
  verifyMidtransSignature,
} from '../src/payments/index';
import { handleCloseSession, handleOpenSession } from '../src/sessionControl';

type DocMap = Map<string, Record<string, unknown>>;

/**
 * Firestore in-memory mock dengan eksekusi transaksi berseri untuk menguji
 * seluruh handler backend (pembayaran, webhook, keputusan izin, kontrol sesi,
 * serta skenario uji balapan S4-AT-21A).
 */
function createMemoryFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const store: DocMap = new Map();
  let autoIdCounter = 0;
  let txChain: Promise<unknown> = Promise.resolve();

  for (const [path, data] of Object.entries(seed)) {
    store.set(path, { ...data });
  }

  function snapshotFor(path: string) {
    const id = path.split('/').pop() ?? '';
    const existing = store.get(path);
    return {
      id,
      ref: makeDocRef(path),
      exists: existing !== undefined,
      data: () => (existing ? { ...existing } : undefined),
    };
  }

  function makeDocRef(path: string) {
    const id = path.split('/').pop() ?? '';
    return {
      id,
      path,
      async get() {
        return snapshotFor(path);
      },
      async set(data: Record<string, unknown>, options?: { merge?: boolean }) {
        if (options?.merge && store.has(path)) {
          store.set(path, { ...store.get(path)!, ...data });
        } else {
          store.set(path, { ...data });
        }
      },
      async update(data: Record<string, unknown>) {
        if (!store.has(path)) {
          throw new Error(`Document not found: ${path}`);
        }
        store.set(path, { ...store.get(path)!, ...data });
      },
      async delete() {
        store.delete(path);
      },
    };
  }

  function makeQuery(
    collectionName: string,
    filters: { field: string; value: unknown }[] = [],
    max?: number,
  ) {
    const q = {
      where(field: string, _op: string, value: unknown) {
        return makeQuery(collectionName, [...filters, { field, value }], max);
      },
      limit(count: number) {
        return makeQuery(collectionName, filters, count);
      },
      async get() {
        const prefix = `${collectionName}/`;
        let docs = [...store.entries()]
          .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
          .filter(([, data]) => filters.every((filter) => data[filter.field] === filter.value))
          .map(([path]) => snapshotFor(path));
        if (typeof max === 'number') {
          docs = docs.slice(0, max);
        }
        return {
          empty: docs.length === 0,
          size: docs.length,
          docs,
        };
      },
    };
    return q;
  }

  const db = {
    doc(path: string) {
      return makeDocRef(path);
    },
    collection(name: string) {
      return {
        ...makeQuery(name),
        doc(id?: string) {
          const docId = id ?? `auto-${++autoIdCounter}`;
          return makeDocRef(`${name}/${docId}`);
        },
      };
    },
    batch() {
      const ops: (() => void)[] = [];
      return {
        set(ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) {
          ops.push(() => {
            if (options?.merge && store.has(ref.path)) {
              store.set(ref.path, { ...store.get(ref.path)!, ...data });
            } else {
              store.set(ref.path, { ...data });
            }
          });
        },
        update(ref: { path: string }, data: Record<string, unknown>) {
          ops.push(() => {
            if (!store.has(ref.path)) throw new Error(`Document not found: ${ref.path}`);
            store.set(ref.path, { ...store.get(ref.path)!, ...data });
          });
        },
        delete(ref: { path: string }) {
          ops.push(() => {
            store.delete(ref.path);
          });
        },
        async commit() {
          ops.forEach((op) => op());
        },
      };
    },
    runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const run = txChain.then(async () => {
        const pendingWrites: (() => void)[] = [];
        let wrote = false;
        const tx = {
          async get(target: { path?: string; get: () => Promise<unknown> }) {
            if (wrote) {
              throw new Error('Firestore transactions require all reads to be executed before all writes.');
            }
            return target.get();
          },
          set(ref: { path: string }, data: Record<string, unknown>) {
            wrote = true;
            pendingWrites.push(() => {
              store.set(ref.path, { ...data });
            });
          },
          update(ref: { path: string }, data: Record<string, unknown>) {
            wrote = true;
            pendingWrites.push(() => {
              if (!store.has(ref.path)) throw new Error(`Document not found: ${ref.path}`);
              store.set(ref.path, { ...store.get(ref.path)!, ...data });
            });
          },
          delete(ref: { path: string }) {
            wrote = true;
            pendingWrites.push(() => {
              store.delete(ref.path);
            });
          },
        };
        const result = await fn(tx);
        pendingWrites.forEach((write) => write());
        return result;
      });
      txChain = run.catch(() => undefined);
      return run;
    },
  };

  return {
    db: db as unknown as Firestore,
    store,
    getDoc: (path: string) => store.get(path),
    listCollection: (name: string): (Record<string, unknown> & { id: string })[] => {
      const prefix = `${name}/`;
      return [...store.entries()]
        .filter(([path]) => path.startsWith(prefix))
        .map(([path, data]) => ({ ...data, id: path.slice(prefix.length) }));
    },
  };
}

function createWebhookResponse() {
  let statusCode = 0;
  let body: unknown = null;
  return {
    res: {
      status(code: number) {
        statusCode = code;
        return {
          json(payload: unknown) {
            body = payload;
          },
        };
      },
    },
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
  };
}

const silentLog = { warn: () => undefined, error: () => undefined };

// --- Signature & status mapping ---

test('signature Midtrans menerima SHA512 valid dan menolak signature/nominal/key salah', () => {
  const signatureSecretKey = 'sandbox-signature-secret-key';
  const serverKey = 'SB-Mid-server-test-key';
  const signature = buildMidtransSignature('TND-1', '200', '15000.00', signatureSecretKey);

  assert.equal(
    verifyMidtransSignature({
      orderId: 'TND-1',
      statusCode: '200',
      grossAmount: '15000.00',
      signatureSecretKey,
      signatureKey: signature,
    }),
    true,
  );
  assert.equal(
    verifyMidtransSignature({
      orderId: 'TND-1',
      statusCode: '200',
      grossAmount: '15000.00',
      signatureSecretKey: serverKey,
      signatureKey: signature,
    }),
    false,
  );
  assert.equal(
    verifyMidtransSignature({
      orderId: 'TND-1',
      statusCode: '200',
      grossAmount: '15000',
      signatureSecretKey,
      signatureKey: signature,
    }),
    false,
  );
  assert.equal(
    verifyMidtransSignature({
      orderId: 'TND-1',
      statusCode: '200',
      grossAmount: '15000.00',
      signatureSecretKey,
      signatureKey: 'invalid-sig',
    }),
    false,
  );
});

test('mapMidtransStatus memetakan settlement, capture, pending, deny, expire, cancel, dan refund', () => {
  assert.equal(mapMidtransStatus('settlement').paymentStatus, 'success');
  assert.equal(mapMidtransStatus('capture', 'accept').paymentStatus, 'success');
  assert.equal(mapMidtransStatus('capture', 'challenge').paymentStatus, 'pending');
  assert.equal(mapMidtransStatus('capture', 'challenge').actionRequired, true);
  assert.equal(mapMidtransStatus('capture', 'deny').paymentStatus, 'failed');
  assert.equal(mapMidtransStatus('pending').paymentStatus, 'pending');
  assert.equal(mapMidtransStatus('deny').paymentStatus, 'failed');
  assert.equal(mapMidtransStatus('expire').paymentStatus, 'expired');
  assert.equal(mapMidtransStatus('expire').fineStatus, 'failed');
  assert.equal(mapMidtransStatus('cancel').paymentStatus, 'cancelled');
  assert.equal(mapMidtransStatus('refund').paymentStatus, null);
  assert.equal(mapMidtransStatus('refund').reconciliationRequired, true);
  assert.equal(mapMidtransStatus('weird_status').reconciliationRequired, true);
});

test('Midtrans config memisahkan host Snap API dan Core API serta memvalidasi redirect URL', async () => {
  const sandbox = getMidtransConfig('SB-Key', { MIDTRANS_IS_PRODUCTION: 'false' });
  assert.equal(sandbox.baseUrl, MIDTRANS_SANDBOX_BASE_URL);
  assert.equal(sandbox.apiBaseUrl, MIDTRANS_SANDBOX_API_BASE_URL);

  const prod = getMidtransConfig('Prod-Key', { MIDTRANS_IS_PRODUCTION: 'true' });
  assert.equal(prod.baseUrl, MIDTRANS_PRODUCTION_BASE_URL);
  assert.equal(prod.apiBaseUrl, MIDTRANS_PRODUCTION_API_BASE_URL);

  assert.equal(isSafeMidtransRedirectUrl('https://app.sandbox.midtrans.com/snap/v4/redirection/abc'), true);
  assert.equal(isSafeMidtransRedirectUrl('http://app.sandbox.midtrans.com/snap/v4/redirection/abc'), false);
  assert.equal(isSafeMidtransRedirectUrl('https://evil.example/midtrans.com'), false);

  const calledUrls: string[] = [];
  const snapResult = await createSnapTransaction(
    { orderId: 'TND-100', amount: 15000, fineId: 'ses-1_u1', customerName: 'Budi' },
    sandbox,
    (async (url: string | URL) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({
        token: 'snap-tok-1',
        redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-tok-1',
      }), { status: 201 });
    }) as typeof fetch,
  );
  assert.equal(calledUrls[0], 'https://app.sandbox.midtrans.com/snap/v1/transactions');
  assert.equal(snapResult.token, 'snap-tok-1');

  const statusResult = await getMidtransTransactionStatus(
    'TND-100',
    sandbox,
    (async (url: string | URL) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({
        order_id: 'TND-100',
        transaction_status: 'settlement',
        status_code: '200',
        gross_amount: '15000.00',
        payment_type: 'qris',
      }), { status: 200 });
    }) as typeof fetch,
  );
  assert.equal(calledUrls[1], 'https://api.sandbox.midtrans.com/v2/TND-100/status');
  assert.equal(statusResult.transactionStatus, 'settlement');
  assert.equal(statusResult.paymentType, 'qris');

  // Guard: Production Server Key di mode Sandbox, Sandbox Server Key di mode Production,
  // atau Client Key yang tidak sengaja diletakkan sebagai Server Key wajib ditolak.
  await assert.rejects(
    () => createSnapTransaction(
      { orderId: 'TND-ERR-1', amount: 15000, fineId: 'ses-1_u1' },
      getMidtransConfig('Mid-server-prod-key', { MIDTRANS_IS_PRODUCTION: 'false' }),
    ),
    (err: unknown) => err instanceof MidtransRequestError && err.safeCode === 'ENVIRONMENT_KEY_MISMATCH',
  );
  await assert.rejects(
    () => getMidtransTransactionStatus(
      'TND-ERR-2',
      getMidtransConfig('SB-Mid-server-sandbox-key', { MIDTRANS_IS_PRODUCTION: 'true' }),
    ),
    (err: unknown) => err instanceof MidtransRequestError && err.safeCode === 'ENVIRONMENT_KEY_MISMATCH',
  );
  await assert.rejects(
    () => createSnapTransaction(
      { orderId: 'TND-ERR-3', amount: 15000, fineId: 'ses-1_u1' },
      getMidtransConfig('SB-Mid-client-wrong-key', { MIDTRANS_IS_PRODUCTION: 'false' }),
    ),
    (err: unknown) => err instanceof MidtransRequestError && err.safeCode === 'INVALID_SERVER_KEY',
  );
});

// --- Fine transitions ---

test('resolveFineTransition dan transitionFine menjaga paid dan cancelled tidak berubah mundur', async () => {
  assert.equal(resolveFineTransition('unpaid', 'payment_pending').nextStatus, 'pending');
  assert.equal(resolveFineTransition('pending', 'payment_success').nextStatus, 'paid');
  assert.equal(resolveFineTransition('paid', 'payment_failed').nextStatus, 'paid');
  assert.equal(resolveFineTransition('paid', 'payment_failed').reconciliationRequired, true);
  assert.equal(resolveFineTransition('cancelled', 'payment_success').nextStatus, 'cancelled');
  assert.equal(resolveFineTransition('cancelled', 'payment_success').reconciliationRequired, true);

  const mem = createMemoryFirestore({
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 10000,
      currency: 'IDR',
      status: 'unpaid',
    },
  });
  const res = await transitionFine(mem.db, 'ses-1_u1', 'payment_pending', {
    actorUid: 'system',
    paymentId: 'pay-1',
  });
  assert.equal(res.exists, true);
  assert.equal(res.nextStatus, 'pending');
  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'pending');
});

// --- createFinePayment ---

test('createFinePayment memvalidasi auth, role, kepemilikan, status, nominal, dan mencegah double payment', async () => {
  const mem = createMemoryFirestore({
    'users/u1': { role: 'praktikan', name: 'Praktikan Satu', email: 'u1@example.test' },
    'users/u2': { role: 'praktikan', name: 'Praktikan Dua', email: 'u2@example.test' },
    'users/asprak1': { role: 'asprak', name: 'Asprak Satu', email: 'asprak@example.test' },
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 15000,
      currency: 'IDR',
      status: 'unpaid',
    },
    'fines/ses-2_u1': {
      uid: 'u1',
      sessionId: 'ses-2',
      attendanceId: 'ses-2_u1',
      amount: 15000,
      currency: 'IDR',
      status: 'cancelled',
    },
    'fines/ses-3_u1': {
      uid: 'u1',
      sessionId: 'ses-3',
      attendanceId: 'ses-3_u1',
      amount: 15000,
      currency: 'IDR',
      status: 'paid',
    },
  });

  let snapCalls = 0;
  const deps = {
    db: mem.db,
    getServerKey: () => 'SB-Mid-server-test',
    createSnap: async () => {
      snapCalls += 1;
      return {
        token: `tok-${snapCalls}`,
        redirectUrl: `https://app.sandbox.midtrans.com/snap/v4/redirection/tok-${snapCalls}`,
      };
    },
  };

  await assert.rejects(
    () => handleCreateFinePayment(undefined, { fineId: 'ses-1_u1' }, deps),
    (err: { code?: string }) => err.code === 'unauthenticated',
  );
  await assert.rejects(
    () => handleCreateFinePayment({ uid: 'asprak1' }, { fineId: 'ses-1_u1' }, deps),
    (err: { code?: string }) => err.code === 'permission-denied',
  );
  await assert.rejects(
    () => handleCreateFinePayment({ uid: 'u2' }, { fineId: 'ses-1_u1' }, deps),
    (err: { code?: string }) => err.code === 'permission-denied',
  );
  await assert.rejects(
    () => handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-2_u1' }, deps),
    (err: { code?: string }) => err.code === 'failed-precondition',
  );
  await assert.rejects(
    () => handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-3_u1' }, deps),
    (err: { code?: string }) => err.code === 'failed-precondition',
  );

  // Pembuatan pertama berhasil.
  const first = await handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-1_u1' }, deps);
  assert.equal(first.paymentStatus, 'pending');
  assert.equal(first.transactionToken, 'tok-1');
  assert.equal(snapCalls, 1);
  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'pending');
  assert.equal(mem.getDoc('paymentLocks/ses-1_u1')?.activePaymentId, first.paymentId);

  // Pemanggilan kedua saat transaksi masih pending harus memakai transaksi aktif yang sama.
  const second = await handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-1_u1' }, deps);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(second.gatewayOrderId, first.gatewayOrderId);
  assert.equal(snapCalls, 1);

  // Permintaan paralel (double-click) tetap tidak membuat dua transaksi aktif.
  const [c1, c2] = await Promise.all([
    handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-1_u1' }, deps),
    handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-1_u1' }, deps),
  ]);
  assert.equal(c1.paymentId, first.paymentId);
  assert.equal(c2.paymentId, first.paymentId);
  assert.equal(snapCalls, 1);
});

test('webhook cancel/deny mengembalikan denda ke failed agar dapat dibayar ulang, serta capture+accept dan pending replay bekerja benar', async () => {
  const serverKey = 'SB-Mid-server-secret';
  const signatureSecretKey = 'sandbox-signature-secret-separate';
  const mem = createMemoryFirestore({
    'users/u1': { role: 'praktikan', name: 'Praktikan Satu', email: 'u1@example.test' },
    'fines/ses-retry_u1': {
      uid: 'u1',
      sessionId: 'ses-retry',
      attendanceId: 'ses-retry_u1',
      amount: 12000,
      currency: 'IDR',
      status: 'unpaid',
    },
  });

  let snapCount = 0;
  const createDeps = {
    db: mem.db,
    getServerKey: () => serverKey,
    createSnap: async () => {
      snapCount += 1;
      return {
        token: `tok-r-${snapCount}`,
        redirectUrl: `https://app.sandbox.midtrans.com/snap/v4/redirection/tok-r-${snapCount}`,
      };
    },
  };

  // Percobaan 1 dibuat lalu dibatalkan di checkout (webhook cancel)
  const attempt1 = await handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-retry_u1' }, createDeps);

  // Webhook pending pertama & duplikat pending replay
  const pendingSig = buildMidtransSignature(attempt1.gatewayOrderId, '201', '12000.00', signatureSecretKey);
  const rp1 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: attempt1.gatewayOrderId,
      status_code: '201',
      gross_amount: '12000.00',
      transaction_status: 'pending',
      signature_key: pendingSig,
    },
  }, rp1.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rp1.getStatus(), 200);
  assert.equal(rp1.getBody().paymentStatus, 'pending');
  assert.equal(rp1.getBody().duplicate, false);

  const rp2 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: attempt1.gatewayOrderId,
      status_code: '201',
      gross_amount: '12000.00',
      transaction_status: 'pending',
      signature_key: pendingSig,
    },
  }, rp2.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rp2.getStatus(), 200);
  assert.equal(rp2.getBody().duplicate, true);

  // Pembatalan checkout (cancel) -> payment cancelled, fine failed, lock terhapus
  const cancelSig = buildMidtransSignature(attempt1.gatewayOrderId, '200', '12000.00', signatureSecretKey);
  const rc = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: attempt1.gatewayOrderId,
      status_code: '200',
      gross_amount: '12000.00',
      transaction_status: 'cancel',
      signature_key: cancelSig,
    },
  }, rc.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rc.getStatus(), 200);
  assert.equal(rc.getBody().paymentStatus, 'cancelled');
  assert.equal(rc.getBody().fineStatus, 'failed');
  assert.equal(mem.getDoc('paymentLocks/ses-retry_u1'), undefined);

  // Percobaan 2 (retry setelah failed) berhasil dengan capture + fraud_status accept
  const attempt2 = await handleCreateFinePayment({ uid: 'u1' }, { fineId: 'ses-retry_u1' }, createDeps);
  assert.notEqual(attempt2.paymentId, attempt1.paymentId);
  assert.notEqual(attempt2.gatewayOrderId, attempt1.gatewayOrderId);

  const captureSig = buildMidtransSignature(attempt2.gatewayOrderId, '200', '12000.00', signatureSecretKey);
  const rCap = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: attempt2.gatewayOrderId,
      status_code: '200',
      gross_amount: '12000.00',
      transaction_status: 'capture',
      fraud_status: 'accept',
      payment_type: 'credit_card',
      signature_key: captureSig,
    },
  }, rCap.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rCap.getStatus(), 200);
  assert.equal(rCap.getBody().paymentStatus, 'success');
  assert.equal(rCap.getBody().fineStatus, 'paid');
  assert.equal(mem.getDoc('fines/ses-retry_u1')?.status, 'paid');
  assert.equal(mem.getDoc('paymentLocks/ses-retry_u1'), undefined);
});

test('midtransWebhook menolak transaksi bila nominal payment tidak cocok dengan fines.amount', async () => {
  const signatureSecretKey = 'sandbox-signature-secret-separate';
  const mem = createMemoryFirestore({
    'fines/ses-mismatch_u1': {
      uid: 'u1',
      sessionId: 'ses-mismatch',
      attendanceId: 'ses-mismatch_u1',
      amount: 25000,
      currency: 'IDR',
      status: 'pending',
    },
    'payments/pay-mis': {
      fineId: 'ses-mismatch_u1',
      uid: 'u1',
      sessionId: 'ses-mismatch',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-MIS-1',
      status: 'pending',
      amount: 20000,
      currency: 'IDR',
    },
  });
  const sig = buildMidtransSignature('TND-MIS-1', '200', '20000.00', signatureSecretKey);
  const res = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-MIS-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: sig,
    },
  }, res.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(res.getStatus(), 400);
  assert.equal(res.getBody().error, 'AMOUNT_MISMATCH');
  assert.equal(mem.getDoc('fines/ses-mismatch_u1')?.status, 'pending');
});

test('createFinePayment rollback ke failed dan menghapus lock bila Snap gagal', async () => {
  const mem = createMemoryFirestore({
    'users/u1': { role: 'praktikan', name: 'Praktikan Satu', email: 'u1@example.test' },
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 15000,
      currency: 'IDR',
      status: 'unpaid',
    },
  });

  await assert.rejects(
    () => handleCreateFinePayment(
      { uid: 'u1' },
      { fineId: 'ses-1_u1' },
      {
        db: mem.db,
        getServerKey: () => 'SB-Mid-server-test',
        createSnap: async () => {
          throw new MidtransRequestError('Down', 503, 'SNAP_REJECTED');
        },
      },
    ),
    (err: { code?: string }) => err.code === 'unavailable',
  );

  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'failed');
  assert.equal(mem.getDoc('paymentLocks/ses-1_u1'), undefined);
  const payments = mem.listCollection('payments');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].status, 'failed');
});

// --- verifyPayment & midtransWebhook ---

test('midtransWebhook memverifikasi Signature Secret Key terpisah, settlement, replay idempotent, nominal, dan fine cancelled', async () => {
  const serverKey = 'SB-Mid-server-secret';
  const signatureSecretKey = 'sandbox-signature-secret-separate';
  const mem = createMemoryFirestore({
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 20000,
      currency: 'IDR',
      status: 'pending',
    },
    'payments/pay-1': {
      fineId: 'ses-1_u1',
      uid: 'u1',
      sessionId: 'ses-1',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-ORDER-1',
      status: 'pending',
      amount: 20000,
      currency: 'IDR',
    },
    'paymentLocks/ses-1_u1': {
      fineId: 'ses-1_u1',
      uid: 'u1',
      activePaymentId: 'pay-1',
    },
  });

  // Non-POST ditolak 405
  const r405 = createWebhookResponse();
  await handleMidtransWebhook({ method: 'GET', body: {} }, r405.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    log: silentLog,
  });
  assert.equal(r405.getStatus(), 405);

  // Secret webhook belum dikonfigurasi ditolak 500
  const r500 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: 'any-signature',
    },
  }, r500.res, { db: mem.db, getSignatureSecretKey: () => '   ', log: silentLog });
  assert.equal(r500.getStatus(), 500);
  assert.equal(r500.getBody().error, 'WEBHOOK_SECRET_NOT_CONFIGURED');

  // Signature yang di-hash dengan Server Key (bukan Signature Secret Key) wajib ditolak 401
  const serverKeySig = buildMidtransSignature('TND-ORDER-1', '200', '20000.00', serverKey);
  const r401ServerKey = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: serverKeySig,
    },
  }, r401ServerKey.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(r401ServerKey.getStatus(), 401);

  // Signature salah ditolak 401
  const r401 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: 'bad-signature',
    },
  }, r401.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(r401.getStatus(), 401);

  // Nominal tidak cocok ditolak 400
  const wrongAmountSig = buildMidtransSignature('TND-ORDER-1', '200', '99999.00', signatureSecretKey);
  const r400 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '99999.00',
      transaction_status: 'settlement',
      signature_key: wrongAmountSig,
    },
  }, r400.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(r400.getStatus(), 400);
  assert.equal(r400.getBody().error, 'AMOUNT_MISMATCH');

  // Settlement valid -> payment success, fine paid, lock terhapus
  const validSig = buildMidtransSignature('TND-ORDER-1', '200', '20000.00', signatureSecretKey);
  const r200 = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      payment_type: 'qris',
      signature_key: validSig,
    },
  }, r200.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(r200.getStatus(), 200);
  assert.equal(r200.getBody().paymentStatus, 'success');
  assert.equal(r200.getBody().fineStatus, 'paid');
  assert.equal(r200.getBody().duplicate, false);
  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'paid');
  assert.equal(mem.getDoc('payments/pay-1')?.status, 'success');
  assert.equal(mem.getDoc('paymentLocks/ses-1_u1'), undefined);

  // Replay settlement -> idempotent duplicate=true, tidak menduplikasi transaksi
  const rReplay = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-1',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: validSig,
    },
  }, rReplay.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rReplay.getStatus(), 200);
  assert.equal(rReplay.getBody().duplicate, true);
  assert.equal(mem.listCollection('paymentAuditLogs').length, 2);

  // Webhook pada tagihan cancelled tidak boleh mengaktifkan kembali tagihan
  mem.store.set('fines/ses-2_u1', {
    uid: 'u1',
    sessionId: 'ses-2',
    attendanceId: 'ses-2_u1',
    amount: 20000,
    currency: 'IDR',
    status: 'cancelled',
  });
  mem.store.set('payments/pay-2', {
    fineId: 'ses-2_u1',
    uid: 'u1',
    sessionId: 'ses-2',
    gateway: 'midtrans',
    gatewayOrderId: 'TND-ORDER-2',
    status: 'pending',
    amount: 20000,
    currency: 'IDR',
  });
  const sig2 = buildMidtransSignature('TND-ORDER-2', '200', '20000.00', signatureSecretKey);
  const rCancelled = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-ORDER-2',
      status_code: '200',
      gross_amount: '20000.00',
      transaction_status: 'settlement',
      signature_key: sig2,
    },
  }, rCancelled.res, { db: mem.db, getSignatureSecretKey: () => signatureSecretKey, log: silentLog });
  assert.equal(rCancelled.getStatus(), 200);
  assert.equal(rCancelled.getBody().fineStatus, 'cancelled');
  assert.equal(rCancelled.getBody().reconciliationRequired, true);
  assert.equal(mem.getDoc('fines/ses-2_u1')?.status, 'cancelled');
});

test('verifyPayment menolak akun lain dan role non-praktikan, menangani 404 pending, dan memverifikasi expire agar dapat dibayar ulang', async () => {
  const mem = createMemoryFirestore({
    'users/u1': { role: 'praktikan', name: 'Praktikan Satu', email: 'u1@example.test' },
    'users/u2': { role: 'praktikan', name: 'Praktikan Dua', email: 'u2@example.test' },
    'users/asprak-1': { role: 'asprak', name: 'Asprak Satu', email: 'asprak1@example.test' },
    'users/aslab-1': { role: 'aslab', name: 'Aslab Satu', email: 'aslab1@example.test' },
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 10000,
      currency: 'IDR',
      status: 'pending',
    },
    'payments/pay-1': {
      fineId: 'ses-1_u1',
      uid: 'u1',
      sessionId: 'ses-1',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-EXP-1',
      status: 'pending',
      amount: 10000,
      currency: 'IDR',
    },
    'paymentLocks/ses-1_u1': {
      fineId: 'ses-1_u1',
      uid: 'u1',
      activePaymentId: 'pay-1',
    },
  });

  await assert.rejects(
    () => handleVerifyPayment(
      { uid: 'u2' },
      { paymentId: 'pay-1' },
      {
        db: mem.db,
        getServerKey: () => 'SB-Key',
        getStatus: async () => {
          throw new Error('should not call');
        },
      },
    ),
    (err: { code?: string }) => err.code === 'permission-denied',
  );

  for (const nonPraktikanUid of ['asprak-1', 'aslab-1']) {
    await assert.rejects(
      () => handleVerifyPayment(
        { uid: nonPraktikanUid },
        { paymentId: 'pay-1' },
        {
          db: mem.db,
          getServerKey: () => 'SB-Key',
          getStatus: async () => {
            throw new Error('should not call for non-praktikan');
          },
        },
      ),
      (err: { code?: string }) => err.code === 'permission-denied',
    );
  }

  const notFoundYet = await handleVerifyPayment(
    { uid: 'u1' },
    { paymentId: 'pay-1' },
    {
      db: mem.db,
      getServerKey: () => 'SB-Key',
      getStatus: async () => {
        throw new MidtransRequestError('Not found', 404, 'STATUS_REJECTED');
      },
    },
  );
  assert.equal(notFoundYet.paymentStatus, 'pending');

  const expired = await handleVerifyPayment(
    { uid: 'u1' },
    { paymentId: 'pay-1' },
    {
      db: mem.db,
      getServerKey: () => 'SB-Key',
      getStatus: async () => ({
        orderId: 'TND-EXP-1',
        transactionStatus: 'expire',
        statusCode: '407',
        grossAmount: '10000.00',
      }),
    },
  );
  assert.equal(expired.paymentStatus, 'expired');
  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'failed');
  assert.equal(mem.getDoc('paymentLocks/ses-1_u1'), undefined);
});

// --- reviewPermitDecision & S4-AT-21A race test ---

test('reviewPermitDecision menetapkan attendance=izin, membatalkan denda unpaid/failed, dan menandai K-04 untuk pending/paid', async () => {
  const mem = createMemoryFirestore({
    'users/asprak1': { role: 'asprak', name: 'Asprak A', email: 'a@example.test' },
    'users/asprak2': { role: 'asprak', name: 'Asprak B', email: 'b@example.test' },
    'users/u1': { role: 'praktikan', name: 'Mhs 1', email: 'u1@example.test' },
    'asprakAssignments/lab1_asprak1': {
      uid: 'asprak1',
      laboratoryId: 'lab1',
      classIds: ['cls-1'],
      scheduleIds: ['sch-1'],
      active: true,
    },
    'sessions/ses-1': {
      classId: 'cls-1',
      scheduleId: 'sch-1',
      status: 'dibuka',
      startsAt: Timestamp.fromMillis(Date.now() - 60_000),
      endsAt: Timestamp.fromMillis(Date.now() + 60_000),
    },
    'permits/ses-1_u1': {
      sessionId: 'ses-1',
      studentId: 'u1',
      studentName: 'Mhs 1',
      reason: 'Sakit demam',
      status: 'pending',
    },
    'fines/ses-1_u1': {
      uid: 'u1',
      sessionId: 'ses-1',
      attendanceId: 'ses-1_u1',
      amount: 10000,
      currency: 'IDR',
      status: 'unpaid',
    },
  });

  // Asprak di luar assignment ditolak
  await assert.rejects(
    () => handleReviewPermitDecision({ uid: 'asprak2' }, { permitId: 'ses-1_u1', decision: 'approved' }, mem.db),
    (err: { code?: string }) => err.code === 'permission-denied',
  );

  // Approve membatalkan tagihan unpaid & mencatat attendance=izin
  const approved = await handleReviewPermitDecision(
    { uid: 'asprak1' },
    { permitId: 'ses-1_u1', decision: 'approved' },
    mem.db,
  );
  assert.equal(approved.attendanceStatus, 'izin');
  assert.equal(approved.fineStatus, 'cancelled');
  assert.equal(approved.cancellation, 'cancelled');
  assert.equal(mem.getDoc('attendances/ses-1_u1')?.status, 'izin');
  assert.equal(mem.getDoc('fines/ses-1_u1')?.status, 'cancelled');

  // Repeat approve bersifat idempotent
  const repeat = await handleReviewPermitDecision(
    { uid: 'asprak1' },
    { permitId: 'ses-1_u1', decision: 'approved' },
    mem.db,
  );
  assert.equal(repeat.alreadyDecided, true);
  assert.equal(repeat.fineStatus, 'cancelled');

  // Kasus K-04: tagihan sudah paid tidak diubah statusnya, hanya flag reconciliationRequired
  mem.store.set('permits/ses-1_u2', {
    sessionId: 'ses-1',
    studentId: 'u2',
    studentName: 'Mhs 2',
    reason: 'Keperluan keluarga',
    status: 'pending',
  });
  mem.store.set('fines/ses-1_u2', {
    uid: 'u2',
    sessionId: 'ses-1',
    attendanceId: 'ses-1_u2',
    amount: 10000,
    currency: 'IDR',
    status: 'paid',
  });
  const k04 = await handleReviewPermitDecision(
    { uid: 'asprak1' },
    { permitId: 'ses-1_u2', decision: 'approved' },
    mem.db,
  );
  assert.equal(k04.reconciliationRequired, true);
  assert.equal(k04.cancellation, 'reconciliation_required');
  assert.equal(mem.getDoc('fines/ses-1_u2')?.status, 'paid');
  assert.equal(mem.getDoc('fines/ses-1_u2')?.reconciliationRequired, true);
});

test('S4-AT-21A uji balapan pembuatan tagihan dan pembatalan izin menghasilkan keadaan akhir identik pada 3 urutan', async () => {
  async function simulatedCreateFineIfLate(db: Firestore, sessionId: string, uid: string) {
    const fineId = `${sessionId}_${uid}`;
    const permitRef = db.doc(`permits/${fineId}`);
    const attendanceRef = db.doc(`attendances/${fineId}`);
    const fineRef = db.doc(`fines/${fineId}`);
    await db.runTransaction(async (tx) => {
      const [permitSnap, attendanceSnap, fineSnap] = await Promise.all([
        tx.get(permitRef),
        tx.get(attendanceRef),
        tx.get(fineRef),
      ]);
      if (permitSnap.data()?.status === 'approved' || attendanceSnap.data()?.status === 'izin') {
        return;
      }
      if (fineSnap.exists) return;
      tx.set(fineRef, {
        uid,
        sessionId,
        attendanceId: fineId,
        amount: 10000,
        currency: 'IDR',
        status: 'unpaid',
      });
    });
  }

  function makeSeed() {
    return createMemoryFirestore({
      'users/asprak1': { role: 'asprak', name: 'Asprak A', email: 'a@example.test' },
      'asprakAssignments/lab1_asprak1': {
        uid: 'asprak1',
        laboratoryId: 'lab1',
        classIds: ['cls-1'],
        scheduleIds: ['sch-1'],
        active: true,
      },
      'sessions/ses-race': { classId: 'cls-1', scheduleId: 'sch-1', status: 'dibuka' },
      'permits/ses-race_u1': {
        sessionId: 'ses-race',
        studentId: 'u1',
        studentName: 'Mhs 1',
        reason: 'Sakit',
        status: 'pending',
      },
    });
  }

  // 1. Izin lebih dulu
  const firstOrder = makeSeed();
  await handleReviewPermitDecision({ uid: 'asprak1' }, { permitId: 'ses-race_u1', decision: 'approved' }, firstOrder.db);
  await simulatedCreateFineIfLate(firstOrder.db, 'ses-race', 'u1');
  assert.equal(firstOrder.getDoc('attendances/ses-race_u1')?.status, 'izin');
  assert.equal(firstOrder.getDoc('fines/ses-race_u1'), undefined);

  // 2. Tagihan lebih dulu
  const secondOrder = makeSeed();
  await simulatedCreateFineIfLate(secondOrder.db, 'ses-race', 'u1');
  await handleReviewPermitDecision({ uid: 'asprak1' }, { permitId: 'ses-race_u1', decision: 'approved' }, secondOrder.db);
  assert.equal(secondOrder.getDoc('attendances/ses-race_u1')?.status, 'izin');
  assert.equal(secondOrder.getDoc('fines/ses-race_u1')?.status, 'cancelled');

  // 3. Bersamaan (20 iterasi)
  for (let i = 0; i < 20; i += 1) {
    const concurrent = makeSeed();
    const tasks = i % 2 === 0
      ? [
        simulatedCreateFineIfLate(concurrent.db, 'ses-race', 'u1'),
        handleReviewPermitDecision({ uid: 'asprak1' }, { permitId: 'ses-race_u1', decision: 'approved' }, concurrent.db),
      ]
      : [
        handleReviewPermitDecision({ uid: 'asprak1' }, { permitId: 'ses-race_u1', decision: 'approved' }, concurrent.db),
        simulatedCreateFineIfLate(concurrent.db, 'ses-race', 'u1'),
      ];
    await Promise.all(tasks);
    assert.equal(concurrent.getDoc('attendances/ses-race_u1')?.status, 'izin');
    const fine = concurrent.getDoc('fines/ses-race_u1');
    assert.equal(fine === undefined || fine.status === 'cancelled', true);
  }

  // Standalone cancelFineForApprovedPermit idempotent
  const standalone = makeSeed();
  await simulatedCreateFineIfLate(standalone.db, 'ses-race', 'u1');
  const cancelRes = await cancelFineForApprovedPermit(standalone.db, 'ses-race', 'u1', { actorUid: 'asprak1' });
  assert.equal(cancelRes.cancellation, 'cancelled');
  assert.equal(standalone.getDoc('fines/ses-race_u1')?.status, 'cancelled');
});

// --- sessionControl & asprakAccess ---

test('openSession dan closeSession menegakkan transisi status, scope Asprak, dan mencabut QR', async () => {
  const now = Date.now();
  const mem = createMemoryFirestore({
    'users/asprak1': { role: 'asprak', name: 'Asprak A', email: 'a@example.test' },
    'users/asprak2': { role: 'asprak', name: 'Asprak B', email: 'b@example.test' },
    'asprakAssignments/lab1_asprak1': {
      uid: 'asprak1',
      laboratoryId: 'lab1',
      classIds: ['cls-1'],
      scheduleIds: ['sch-1'],
      active: true,
    },
    'sessions/ses-1': {
      classId: 'cls-1',
      scheduleId: 'sch-1',
      status: 'terjadwal',
      startsAt: Timestamp.fromMillis(now - 5 * 60_000),
      endsAt: Timestamp.fromMillis(now + 55 * 60_000),
    },
    'attendanceQrTokens/ses-1': {
      tokenHash: 'abc',
      revokedAt: null,
    },
  });

  await assert.rejects(
    () => handleOpenSession(undefined, { sessionId: 'ses-1' }, mem.db, now),
    (err: { code?: string }) => err.code === 'unauthenticated',
  );
  await assert.rejects(
    () => handleOpenSession({ uid: 'asprak2' }, { sessionId: 'ses-1' }, mem.db, now),
    (err: { code?: string }) => err.code === 'permission-denied',
  );

  await handleOpenSession({ uid: 'asprak1' }, { sessionId: 'ses-1' }, mem.db, now);
  assert.equal(mem.getDoc('sessions/ses-1')?.status, 'dibuka');

  await assert.rejects(
    () => handleOpenSession({ uid: 'asprak1' }, { sessionId: 'ses-1' }, mem.db, now),
    (err: { code?: string }) => err.code === 'failed-precondition',
  );

  await handleCloseSession({ uid: 'asprak1' }, { sessionId: 'ses-1' }, mem.db);
  assert.equal(mem.getDoc('sessions/ses-1')?.status, 'ditutup');
  assert.equal(mem.getDoc('attendanceQrTokens/ses-1')?.revokedBy, 'asprak1');

  await assert.rejects(
    () => handleOpenSession({ uid: 'asprak1' }, { sessionId: 'ses-1' }, mem.db, now),
    (err: { code?: string }) => err.code === 'failed-precondition',
  );
});

test('syncAsprakAccess menurunkan akses kelas/jadwal dan menghapus akses yang sudah dicabut', async () => {
  const mem = createMemoryFirestore({
    'users/asprak1': { role: 'asprak', name: 'Asprak A', email: 'a@example.test' },
    'asprakAssignments/lab1_asprak1': {
      uid: 'asprak1',
      laboratoryId: 'lab1',
      classIds: ['cls-1'],
      scheduleIds: ['sch-1'],
      active: true,
    },
    'asprakClassAccess/cls-old_asprak1': {
      uid: 'asprak1',
      classId: 'cls-old',
      active: true,
    },
  });

  const synced = await handleSyncAsprakAccess({ uid: 'asprak1' }, mem.db);
  assert.deepEqual(synced.classIds, ['cls-1']);
  assert.deepEqual(synced.scheduleIds, ['sch-1']);
  assert.notEqual(mem.getDoc('asprakClassAccess/cls-1_asprak1'), undefined);
  assert.notEqual(mem.getDoc('asprakScheduleAccess/sch-1_asprak1'), undefined);
  assert.equal(mem.getDoc('asprakClassAccess/cls-old_asprak1'), undefined);
});

test('midtransWebhook memverifikasi silang ke Midtrans Core API dan menolak mismatch atau unavailable', async () => {
  const signatureSecretKey = 'sandbox-signature-secret-separate';
  const mem = createMemoryFirestore({
    'fines/ses-cv_u1': {
      uid: 'u1',
      sessionId: 'ses-cv',
      attendanceId: 'ses-cv_u1',
      amount: 5000,
      currency: 'IDR',
      status: 'pending',
      pendingPaymentId: 'pay-cv',
    },
    'payments/pay-cv': {
      fineId: 'ses-cv_u1',
      uid: 'u1',
      sessionId: 'ses-cv',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-CV-1',
      status: 'pending',
      amount: 5000,
      currency: 'IDR',
    },
    'paymentLocks/ses-cv_u1': {
      fineId: 'ses-cv_u1',
      uid: 'u1',
      activePaymentId: 'pay-cv',
    },
  });

  const sig = buildMidtransSignature('TND-CV-1', '200', '5000.00', signatureSecretKey);
  const body = {
    order_id: 'TND-CV-1',
    status_code: '200',
    gross_amount: '5000.00',
    transaction_status: 'settlement',
    signature_key: sig,
  };

  // 1. Jika Core API sementara gagal -> 503 agar Midtrans retry tanpa menulis status palsu.
  const r503 = createWebhookResponse();
  await handleMidtransWebhook({ method: 'POST', body }, r503.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    getGatewayStatus: async () => {
      throw new MidtransRequestError('Timeout', null, 'STATUS_TIMEOUT');
    },
    log: silentLog,
  });
  assert.equal(r503.getStatus(), 503);
  assert.equal(r503.getBody().error, 'GATEWAY_VERIFICATION_UNAVAILABLE');
  assert.equal(mem.getDoc('fines/ses-cv_u1')?.status, 'pending');

  // 2. Jika nominal di Core API tidak cocok dengan payload -> 400 GATEWAY_MISMATCH.
  const rMismatch = createWebhookResponse();
  await handleMidtransWebhook({ method: 'POST', body }, rMismatch.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    getGatewayStatus: async () => ({
      orderId: 'TND-CV-1',
      transactionStatus: 'settlement',
      statusCode: '200',
      grossAmount: '9999.00',
    }),
    log: silentLog,
  });
  assert.equal(rMismatch.getStatus(), 400);
  assert.equal(rMismatch.getBody().error, 'GATEWAY_MISMATCH');
  assert.equal(mem.getDoc('fines/ses-cv_u1')?.status, 'pending');

  // 3. Jika payload mengklaim settlement tetapi Core API masih pending -> ikuti status otoritatif pending.
  const rPendingAuth = createWebhookResponse();
  await handleMidtransWebhook({ method: 'POST', body }, rPendingAuth.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    getGatewayStatus: async () => ({
      orderId: 'TND-CV-1',
      transactionStatus: 'pending',
      statusCode: '201',
      grossAmount: '5000.00',
      paymentType: 'qris',
    }),
    log: silentLog,
  });
  assert.equal(rPendingAuth.getStatus(), 200);
  assert.equal(rPendingAuth.getBody().paymentStatus, 'pending');
  assert.equal(mem.getDoc('fines/ses-cv_u1')?.status, 'pending');

  // 4. Ketika Core API mengonfirmasi settlement -> payment success, fine paid, lock terhapus.
  const rSettled = createWebhookResponse();
  await handleMidtransWebhook({ method: 'POST', body }, rSettled.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    getGatewayStatus: async () => ({
      orderId: 'TND-CV-1',
      transactionStatus: 'settlement',
      statusCode: '200',
      grossAmount: '5000.00',
      paymentType: 'qris',
      transactionId: 'tx-cv-1',
    }),
    log: silentLog,
  });
  assert.equal(rSettled.getStatus(), 200);
  assert.equal(rSettled.getBody().paymentStatus, 'success');
  assert.equal(rSettled.getBody().fineStatus, 'paid');
  assert.equal(mem.getDoc('payments/pay-cv')?.status, 'success');
  assert.equal(mem.getDoc('fines/ses-cv_u1')?.status, 'paid');
  assert.equal(mem.getDoc('paymentLocks/ses-cv_u1'), undefined);
});

test('webhook terlambat dari transaksi lama tidak menimpa status denda milik transaksi aktif yang lebih baru', async () => {
  const signatureSecretKey = 'sandbox-signature-secret-separate';
  const mem = createMemoryFirestore({
    'fines/ses-order_u1': {
      uid: 'u1',
      sessionId: 'ses-order',
      attendanceId: 'ses-order_u1',
      amount: 5000,
      currency: 'IDR',
      status: 'pending',
      pendingPaymentId: 'pay-new',
    },
    'payments/pay-old': {
      fineId: 'ses-order_u1',
      uid: 'u1',
      sessionId: 'ses-order',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-OLD-1',
      status: 'pending',
      amount: 5000,
      currency: 'IDR',
    },
    'payments/pay-new': {
      fineId: 'ses-order_u1',
      uid: 'u1',
      sessionId: 'ses-order',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-NEW-2',
      status: 'pending',
      amount: 5000,
      currency: 'IDR',
    },
    'paymentLocks/ses-order_u1': {
      fineId: 'ses-order_u1',
      uid: 'u1',
      activePaymentId: 'pay-new',
    },
  });

  const sigOld = buildMidtransSignature('TND-OLD-1', '407', '5000.00', signatureSecretKey);
  const resOld = createWebhookResponse();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: 'TND-OLD-1',
      status_code: '407',
      gross_amount: '5000.00',
      transaction_status: 'expire',
      signature_key: sigOld,
    },
  }, resOld.res, {
    db: mem.db,
    getSignatureSecretKey: () => signatureSecretKey,
    log: silentLog,
  });

  assert.equal(resOld.getStatus(), 200);
  assert.equal(mem.getDoc('payments/pay-old')?.status, 'expired');
  // Status denda dan lock milik pay-new wajib tetap utuh (pending)!
  assert.equal(mem.getDoc('fines/ses-order_u1')?.status, 'pending');
  assert.equal(mem.getDoc('paymentLocks/ses-order_u1')?.activePaymentId, 'pay-new');
});

test('S4-SRS-18/19/20 + K-02: handleCreateFineIfLate tepat waktu, terlambat, idempoten, tidak hadir, K-02 kosong, dan permit approved', async () => {
  const startsAt = Timestamp.fromDate(new Date('2026-12-01T08:00:00.000Z'));
  const endsAt = Timestamp.fromDate(new Date('2026-12-01T10:00:00.000Z'));
  const mem = createMemoryFirestore({
    'users/u1': { role: 'praktikan', name: 'Fajar', email: 'u1@example.test' },
    'users/u2': { role: 'praktikan', name: 'Budi', email: 'u2@example.test' },
    'laboratories/lab-1': { name: 'Lab A', gracePeriodMinutes: 15, isActive: true },
    'sessions/s-ontime': { classId: 'c1', laboratoryId: 'lab-1', startsAt, endsAt, status: 'dibuka' },
    'sessions/s-late': { classId: 'c1', laboratoryId: 'lab-1', startsAt, endsAt, status: 'dibuka' },
    'sessions/s-absent': { classId: 'c1', laboratoryId: 'lab-1', startsAt, endsAt, status: 'ditutup' },
    'sessions/s-permit': { classId: 'c1', laboratoryId: 'lab-1', startsAt, endsAt, status: 'dibuka' },
    'attendances/s-ontime_u1': {
      sessionId: 's-ontime',
      praktikanId: 'u1',
      status: 'hadir',
      attendedAt: Timestamp.fromDate(new Date('2026-12-01T08:15:00.000Z')),
    },
    'attendances/s-late_u1': {
      sessionId: 's-late',
      praktikanId: 'u1',
      status: 'hadir',
      attendedAt: Timestamp.fromDate(new Date('2026-12-01T08:20:00.000Z')),
    },
    'attendances/s-permit_u1': {
      sessionId: 's-permit',
      praktikanId: 'u1',
      status: 'hadir',
      attendedAt: Timestamp.fromDate(new Date('2026-12-01T08:25:00.000Z')),
    },
    'permits/s-permit_u1': {
      sessionId: 's-permit',
      studentId: 'u1',
      status: 'approved',
    },
  });

  // 1. Tepat waktu (tepat pada batas grace period 08:15:00Z) -> tidak dibuatkan denda, simpan lateMinutes=0
  const rOnTime = await handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-ontime' }, { db: mem.db, configuredAmountIdr: 5000 });
  assert.equal(rOnTime.lateStatus, 'tepat_waktu');
  assert.equal(rOnTime.lateMinutes, 0);
  assert.equal(rOnTime.fineCreated, false);
  assert.equal(mem.getDoc('fines/s-ontime_u1'), undefined);
  assert.equal(mem.getDoc('attendances/s-ontime_u1')?.lateStatus, 'tepat_waktu');
  assert.equal(mem.getDoc('attendances/s-ontime_u1')?.lateMinutes, 0);
  assert.equal(mem.getDoc('attendances/s-ontime_u1')?.graceDeadlineAt, '2026-12-01T08:15:00.000Z');

  // 2a. Terlambat saat K-02 belum ditetapkan -> tetap simpan lateStatus, graceDeadlineAt, lateMinutes, tanpa mengarang nominal
  const rNoK02 = await handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-late' }, { db: mem.db, configuredAmountIdr: null });
  assert.equal(rNoK02.lateStatus, 'terlambat');
  assert.equal(rNoK02.lateMinutes, 5);
  assert.equal(rNoK02.fineCreated, false);
  assert.equal(rNoK02.skippedReason, 'FINE_AMOUNT_NOT_CONFIGURED_K02');
  assert.equal(mem.getDoc('fines/s-late_u1'), undefined);
  assert.equal(mem.getDoc('attendances/s-late_u1')?.lateStatus, 'terlambat');
  assert.equal(mem.getDoc('attendances/s-late_u1')?.lateMinutes, 5);
  assert.equal(mem.getDoc('attendances/s-late_u1')?.graceDeadlineAt, '2026-12-01T08:15:00.000Z');

  // Ubah gracePeriodMinutes lab -> graceDeadlineAt lama tetap konsisten (tidak berubah)
  mem.store.set('laboratories/lab-1', { name: 'Lab A', gracePeriodMinutes: 60, isActive: true });

  // 2b. Terlambat dengan K-02 terkonfigurasi -> buat denda unpaid dengan graceDeadlineAt konsisten
  const rLate = await handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-late' }, { db: mem.db, configuredAmountIdr: 5000 });
  assert.equal(rLate.fineCreated, true);
  assert.equal(rLate.fineId, 's-late_u1');
  assert.equal(rLate.amount, 5000);
  assert.equal(rLate.lateMinutes, 5);
  assert.equal(rLate.graceDeadlineAt, '2026-12-01T08:15:00.000Z');
  assert.equal(mem.getDoc('fines/s-late_u1')?.status, 'unpaid');
  assert.equal(mem.getDoc('fines/s-late_u1')?.lateMinutes, 5);

  // 3. Panggilan ulang -> idempoten, tanpa denda ganda
  const rDup = await handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-late' }, { db: mem.db, configuredAmountIdr: 5000 });
  assert.equal(rDup.fineCreated, false);
  assert.equal(rDup.alreadyExists, true);

  // 4. Tidak hadir -> ditolak not-found, tidak ada denda ketidakhadiran
  await assert.rejects(
    () => handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-absent' }, { db: mem.db, configuredAmountIdr: 5000 }),
    /Data presensi tidak ditemukan/i,
  );
  assert.equal(mem.getDoc('fines/s-absent_u1'), undefined);

  // 5. Permit approved -> denda tidak dibuat
  const rPermit = await handleCreateFineIfLate({ uid: 'u1' }, { sessionId: 's-permit' }, { db: mem.db, configuredAmountIdr: 5000 });
  assert.equal(rPermit.fineCreated, false);
  assert.equal(rPermit.skippedReason, 'PERMIT_APPROVED');
  assert.equal(mem.getDoc('fines/s-permit_u1'), undefined);

  // 6. Praktikan lain ditolak
  await assert.rejects(
    () => handleCreateFineIfLate({ uid: 'u2' }, { sessionId: 's-late', uid: 'u1' }, { db: mem.db, configuredAmountIdr: 5000 }),
    /miliknya sendiri/i,
  );

  // 7. Presensi lama pada sesi yang sudah ditutup dapat dievaluasi ulang secara konsisten
  mem.store.set('laboratories/lab-closed', { name: 'Lab Closed', gracePeriodMinutes: 10, isActive: true });
  mem.store.set('sessions/s-closed-old', {
    classId: 'c1',
    laboratoryId: 'lab-closed',
    startsAt: Timestamp.fromDate(new Date('2026-10-20T03:00:00.000Z')),
    endsAt: Timestamp.fromDate(new Date('2026-10-20T05:00:00.000Z')),
    status: 'ditutup',
  });
  mem.store.set('attendances/s-closed-old_u1', {
    sessionId: 's-closed-old',
    praktikanId: 'u1',
    status: 'hadir',
    attendedAt: Timestamp.fromDate(new Date('2026-10-20T03:18:00.000Z')),
  });
  const rClosed = await handleCreateFineIfLate(
    { uid: 'u1' },
    { sessionId: 's-closed-old' },
    { db: mem.db, configuredAmountIdr: null },
  );
  assert.equal(rClosed.lateStatus, 'terlambat');
  assert.equal(rClosed.lateMinutes, 8);
  assert.equal(rClosed.graceDeadlineAt, '2026-10-20T03:10:00.000Z');
  assert.equal(mem.getDoc('attendances/s-closed-old_u1')?.lateStatus, 'terlambat');
  assert.equal(mem.getDoc('attendances/s-closed-old_u1')?.lateMinutes, 8);
});
