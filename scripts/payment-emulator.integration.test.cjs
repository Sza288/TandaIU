/**
 * Uji integrasi nyata terhadap Cloud Firestore Emulator (127.0.0.1:8080)
 * menggabungkan:
 * - Backend terkompilasi (`functions/lib/src/payments/index.js`) via Admin SDK
 * - Client SDK (`@firebase/rules-unit-testing`) dengan `firestore.rules` asli
 * - Fixture denda uji valid (`scripts/seed-payment-emulator.cjs`) tanpa pembayaran palsu
 */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { after, before, test } = require('node:test');

const PROJECT_ID = 'demo-tandaiu-rules';
const FIRESTORE_HOST = '127.0.0.1:8080';

if (
  process.env.GCLOUD_PROJECT !== PROJECT_ID
  || process.env.FIRESTORE_EMULATOR_HOST !== FIRESTORE_HOST
) {
  throw new Error(
    `Integration test wajib memakai GCLOUD_PROJECT=${PROJECT_ID} dan FIRESTORE_EMULATOR_HOST=${FIRESTORE_HOST}.`,
  );
}

const { createRequire } = require('node:module');
const functionsRequire = createRequire(join(__dirname, '..', 'functions', 'package.json'));
const { initializeApp: initializeAdminApp, deleteApp: deleteAdminApp } = functionsRequire('firebase-admin/app');
const { getFirestore: getAdminFirestore } = functionsRequire('firebase-admin/firestore');
const {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} = require('firebase/firestore');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

const {
  buildMidtransSignature,
  handleCreateFinePayment,
  handleMidtransWebhook,
  handleVerifyPayment,
} = require('../functions/lib/src/payments/index.js');
const { seedPaymentEmulator } = require('./seed-payment-emulator.cjs');

let rulesEnv;
let adminApp;
let adminDb;

const SERVER_KEY = 'SB-Mid-server-emulator-test-only';
const SIGNATURE_SECRET_KEY = 'sandbox-signature-secret-emulator-test-only';
const silentLog = { warn: () => undefined, error: () => undefined };

function createWebhookRes() {
  let statusCode = 0;
  let body = null;
  return {
    res: {
      status(code) {
        statusCode = code;
        return {
          json(payload) {
            body = payload;
          },
        };
      },
    },
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

before(async () => {
  rulesEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
  adminApp = initializeAdminApp({ projectId: PROJECT_ID }, 'payment-emu-admin');
  adminDb = getAdminFirestore(adminApp);
});

after(async () => {
  if (adminApp) await deleteAdminApp(adminApp);
  if (rulesEnv) await rulesEnv.cleanup();
});

test('collection fines & payments kosong mengembalikan 0 dokumen tanpa error dan terbentuk benar melalui backend createFinePayment + webhook', async () => {
  await rulesEnv.clearFirestore();

  const uid = 'emu-praktikan-odd-1';
  const otherUid = 'emu-praktikan-even-1';

  // 1. Sebelum ada dokumen apa pun di `fines` dan `payments`, query client milik praktikan
  //    harus mengembalikan 0 dokumen tanpa permission-denied.
  await adminDb.doc(`users/${uid}`).set({
    uid,
    name: 'Praktikan Uji Payment',
    email: `${uid}@example.com`,
    role: 'praktikan',
    authProvider: 'password',
  });
  const ownerDb = rulesEnv.authenticatedContext(uid).firestore();
  const otherDb = rulesEnv.authenticatedContext(otherUid).firestore();

  const emptyFines = await getDocs(query(collection(ownerDb, 'fines'), where('uid', '==', uid)));
  const emptyPayments = await getDocs(query(collection(ownerDb, 'payments'), where('uid', '==', uid)));
  assert.equal(emptyFines.size, 0);
  assert.equal(emptyPayments.size, 0);

  // 2. Tanam denda uji valid (unpaid, failed, cancelled) — TANPA pembayaran palsu.
  const fixtures = await seedPaymentEmulator(adminDb);
  const unpaidFineId = fixtures.fines[0].id;
  const cancelledFineId = fixtures.fines[2].id;

  const seededFines = await getDocs(query(collection(ownerDb, 'fines'), where('uid', '==', uid)));
  assert.equal(seededFines.size, 3);
  const stillNoPayments = await getDocs(query(collection(ownerDb, 'payments'), where('uid', '==', uid)));
  assert.equal(stillNoPayments.size, 0);

  // Praktikan lain tidak boleh membaca denda milik uid.
  await assert.rejects(
    () => getDoc(doc(otherDb, `fines/${unpaidFineId}`)),
    (err) => err.code === 'permission-denied',
  );
  // Client tidak boleh mengubah status denda atau memalsukan dokumen payments.
  await assert.rejects(
    () => updateDoc(doc(ownerDb, `fines/${unpaidFineId}`), { status: 'paid' }),
    (err) => err.code === 'permission-denied',
  );
  await assert.rejects(
    () => setDoc(doc(ownerDb, 'payments/fake-payment'), {
      fineId: unpaidFineId,
      uid,
      sessionId: 'emu-session-fine-unpaid',
      gateway: 'midtrans',
      gatewayOrderId: 'FAKE-1',
      status: 'success',
      amount: 15000,
      currency: 'IDR',
    }),
    (err) => err.code === 'permission-denied',
  );

  // 3. Backend createFinePayment menolak fine cancelled, dan membuat dokumen `payments`
  //    pada Firestore Emulator untuk fine `unpaid`.
  let snapCounter = 0;
  const createDeps = {
    db: adminDb,
    getServerKey: () => SERVER_KEY,
    env: { MIDTRANS_IS_PRODUCTION: 'false' },
    createSnap: async (input, config) => {
      assert.equal(config.isProduction, false);
      assert.equal(config.baseUrl, 'https://app.sandbox.midtrans.com');
      assert.equal(config.apiBaseUrl, 'https://api.sandbox.midtrans.com');
      assert.equal(Number.isInteger(input.amount), true);
      snapCounter += 1;
      return {
        token: `snap-emu-token-${snapCounter}`,
        redirectUrl: `https://app.sandbox.midtrans.com/snap/v4/redirection/snap-emu-token-${snapCounter}`,
      };
    },
  };

  await assert.rejects(
    () => handleCreateFinePayment({ uid }, { fineId: cancelledFineId }, createDeps),
    (err) => err.code === 'failed-precondition',
  );

  const created = await handleCreateFinePayment({ uid }, { fineId: unpaidFineId }, createDeps);
  assert.equal(created.paymentStatus, 'pending');
  assert.equal(created.transactionToken, 'snap-emu-token-1');
  assert.equal(snapCounter, 1);

  // Pemanggilan ulang tidak membuat transaksi ganda (double-payment prevention).
  const reused = await handleCreateFinePayment({ uid }, { fineId: unpaidFineId }, createDeps);
  assert.equal(reused.paymentId, created.paymentId);
  assert.equal(reused.gatewayOrderId, created.gatewayOrderId);
  assert.equal(snapCounter, 1);

  // Client pemilik langsung membaca dokumen `payments` yang baru terbentuk dari backend.
  const ownerPayments = await getDocs(query(collection(ownerDb, 'payments'), where('uid', '==', uid)));
  assert.equal(ownerPayments.size, 1);
  const paymentDoc = ownerPayments.docs[0].data();
  assert.equal(paymentDoc.fineId, unpaidFineId);
  assert.equal(paymentDoc.gateway, 'midtrans');
  assert.equal(paymentDoc.gatewayOrderId, created.gatewayOrderId);
  assert.equal(paymentDoc.status, 'pending');
  assert.equal(paymentDoc.amount, 15000);
  assert.equal(paymentDoc.currency, 'IDR');

  const fineAfterCreate = (await getDoc(doc(ownerDb, `fines/${unpaidFineId}`))).data();
  assert.equal(fineAfterCreate.status, 'pending');

  // Client tetap ditolak membaca paymentLocks & paymentAuditLogs maupun menulis payments.
  await assert.rejects(
    () => getDoc(doc(ownerDb, `paymentLocks/${unpaidFineId}`)),
    (err) => err.code === 'permission-denied',
  );
  await assert.rejects(
    () => updateDoc(doc(ownerDb, `payments/${created.paymentId}`), { status: 'success' }),
    (err) => err.code === 'permission-denied',
  );

  // 4. Simulasi webhook expire → payment expired, fine kembali failed (payable), lock terhapus.
  const expireSig = buildMidtransSignature(created.gatewayOrderId, '407', '15000.00', SIGNATURE_SECRET_KEY);
  const expireRes = createWebhookRes();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: created.gatewayOrderId,
      status_code: '407',
      gross_amount: '15000.00',
      transaction_status: 'expire',
      signature_key: expireSig,
    },
  }, expireRes.res, { db: adminDb, getSignatureSecretKey: () => SIGNATURE_SECRET_KEY, log: silentLog });
  assert.equal(expireRes.getStatus(), 200);
  assert.equal(expireRes.getBody().paymentStatus, 'expired');
  assert.equal(expireRes.getBody().fineStatus, 'failed');
  assert.equal((await adminDb.doc(`paymentLocks/${unpaidFineId}`).get()).exists, false);

  // 5. Retry pada denda `failed` membuat transaksi baru lalu diverifikasi lewat verifyPayment (settlement).
  const retryCreated = await handleCreateFinePayment({ uid }, { fineId: unpaidFineId }, createDeps);
  assert.notEqual(retryCreated.paymentId, created.paymentId);
  assert.equal(snapCounter, 2);

  const verified = await handleVerifyPayment({ uid }, { paymentId: retryCreated.paymentId }, {
    db: adminDb,
    getServerKey: () => SERVER_KEY,
    env: { MIDTRANS_IS_PRODUCTION: 'false' },
    getStatus: async (orderId, config) => {
      assert.equal(orderId, retryCreated.gatewayOrderId);
      assert.equal(config.apiBaseUrl, 'https://api.sandbox.midtrans.com');
      return {
        orderId,
        transactionStatus: 'settlement',
        statusCode: '200',
        grossAmount: '15000.00',
        paymentType: 'qris',
      };
    },
  });
  assert.equal(verified.paymentStatus, 'success');
  assert.equal(verified.amount, 15000);
  assert.equal(verified.currency, 'IDR');
  assert.equal((await getDoc(doc(ownerDb, `fines/${unpaidFineId}`))).data().status, 'paid');

  // Webhook replay setelah paid bersifat idempotent (duplicate: true).
  const settlementSig = buildMidtransSignature(retryCreated.gatewayOrderId, '200', '15000.00', SIGNATURE_SECRET_KEY);
  const replayRes = createWebhookRes();
  await handleMidtransWebhook({
    method: 'POST',
    body: {
      order_id: retryCreated.gatewayOrderId,
      status_code: '200',
      gross_amount: '15000.00',
      transaction_status: 'settlement',
      signature_key: settlementSig,
    },
  }, replayRes.res, { db: adminDb, getSignatureSecretKey: () => SIGNATURE_SECRET_KEY, log: silentLog });
  assert.equal(replayRes.getStatus(), 200);
  assert.equal(replayRes.getBody().duplicate, true);
  assert.equal((await adminDb.collection('paymentAuditLogs').get()).size, 3);
});
