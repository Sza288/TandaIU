const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const WORKER_BASE_URL = (process.env.WORKER_BASE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-tandaiu-rules';
const EMULATOR_API_KEY = process.env.FIREBASE_EMULATOR_API_KEY || 'demo-api-key';

const FIRESTORE_BASE = `http://${FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function loadDevVar(key) {
  if (process.env[key]) return process.env[key].trim();
  const candidates = [
    path.join(__dirname, '..', 'worker', '.dev.vars'),
    path.join(__dirname, '..', 'functions', '.secret.local'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      if (trimmed.slice(0, idx).trim() === key) {
        return trimmed.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

async function signUpOrSignInEmulatorUser(email, password) {
  const signUpRes = await fetch(
    `http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${EMULATOR_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  if (signUpRes.ok) {
    const body = await signUpRes.json();
    return { uid: body.localId, idToken: body.idToken };
  }
  const signInRes = await fetch(
    `http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${EMULATOR_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  assert.equal(signInRes.ok, true, `Failed to sign in Emulator user ${email}`);
  const body = await signInRes.json();
  return { uid: body.localId, idToken: body.idToken };
}

async function fsSet(docPath, fields) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer owner',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  assert.equal(res.ok, true, `Firestore set failed for ${docPath}: HTTP ${res.status}`);
}

async function fsGet(docPath) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  if (res.status === 404) return null;
  assert.equal(res.ok, true, `Firestore get failed for ${docPath}: HTTP ${res.status}`);
  return res.json();
}

async function fsDelete(docPath) {
  await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  });
}

describe('Cloudflare Worker (local wrangler dev) + Firebase Emulator + Midtrans Sandbox integration', () => {
  it('verifies /health, Auth Emulator token, ownership, real Midtrans Snap Sandbox, double-pay lock, close-before-pay verify, and tampered webhook rejection', async () => {
    const healthRes = await fetch(`${WORKER_BASE_URL}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.emulatorMode, true);
    assert.equal(health.firebaseProjectId, PROJECT_ID);
    assert.equal(health.midtransEnvironment, 'sandbox');

    const suffix = Date.now().toString(36);
    const owner = await signUpOrSignInEmulatorUser(
      `worker.owner.${suffix}@tandaiu.local`,
      'EmulatorTest123!',
    );
    const intruder = await signUpOrSignInEmulatorUser(
      `worker.intruder.${suffix}@tandaiu.local`,
      'EmulatorTest123!',
    );

    const sessionId = `s_worker_${suffix}`;
    const fineId = `${sessionId}_${owner.uid}`;
    let createdPaymentId = '';

    try {
      await fsSet(`users/${owner.uid}`, {
        uid: { stringValue: owner.uid },
        name: { stringValue: 'Praktikan Uji Worker' },
        email: { stringValue: `worker.owner.${suffix}@tandaiu.local` },
        role: { stringValue: 'praktikan' },
      });
      await fsSet(`users/${intruder.uid}`, {
        uid: { stringValue: intruder.uid },
        name: { stringValue: 'Praktikan Lain' },
        email: { stringValue: `worker.intruder.${suffix}@tandaiu.local` },
        role: { stringValue: 'praktikan' },
      });
      await fsSet(`fines/${fineId}`, {
        uid: { stringValue: owner.uid },
        sessionId: { stringValue: sessionId },
        attendanceId: { stringValue: fineId },
        amount: { integerValue: '5000' },
        currency: { stringValue: 'IDR' },
        status: { stringValue: 'unpaid' },
        reason: { stringValue: 'Pengujian integrasi Worker lokal' },
        createdAt: { timestampValue: new Date().toISOString() },
      });

      // 1. Unauthenticated request rejected (401)
      const unauthRes = await fetch(`${WORKER_BASE_URL}/api/payments/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fineId }),
      });
      assert.equal(unauthRes.status, 401);

      // 2. Intruder cannot pay owner's fine (403)
      const intruderRes = await fetch(`${WORKER_BASE_URL}/api/payments/create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${intruder.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId }),
      });
      assert.equal(intruderRes.status, 403);

      // 3. Owner creates real Midtrans Sandbox Snap transaction (spoofed client amount ignored!)
      const createRes = await fetch(`${WORKER_BASE_URL}/api/payments/create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${owner.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId, amount: 1 }),
      });
      assert.equal(createRes.status, 200, `createFinePayment failed: ${createRes.status}`);
      const created = await createRes.json();
      createdPaymentId = created.paymentId;
      assert.ok(created.paymentId);
      assert.ok(created.gatewayOrderId.startsWith('TND-'));
      assert.ok(created.transactionToken.length > 10);
      assert.ok(created.redirectUrl.startsWith('https://app.sandbox.midtrans.com/'));
      assert.equal(created.paymentStatus, 'pending');

      // Verify Firestore Emulator state
      const fineDoc = await fsGet(`fines/${fineId}`);
      assert.equal(fineDoc.fields.status.stringValue, 'pending');
      const paymentDoc = await fsGet(`payments/${created.paymentId}`);
      assert.equal(paymentDoc.fields.amount.integerValue, '5000');
      assert.equal(paymentDoc.fields.status.stringValue, 'pending');
      const lockDoc = await fsGet(`paymentLocks/${fineId}`);
      assert.equal(lockDoc.fields.activePaymentId.stringValue, created.paymentId);

      // 4. Double payment attempt reuses the same pending payment
      const retryCreateRes = await fetch(`${WORKER_BASE_URL}/api/payments/create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${owner.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fineId }),
      });
      assert.equal(retryCreateRes.status, 200);
      const reused = await retryCreateRes.json();
      assert.equal(reused.paymentId, created.paymentId);
      assert.equal(reused.gatewayOrderId, created.gatewayOrderId);

      // 5. Intruder cannot verify owner's payment (403)
      const intruderVerify = await fetch(`${WORKER_BASE_URL}/api/payments/verify`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${intruder.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentId: created.paymentId }),
      });
      assert.equal(intruderVerify.status, 403);

      // 6. Owner verifies immediately (simulates closing Midtrans before completing payment)
      const verifyRes = await fetch(`${WORKER_BASE_URL}/api/payments/verify`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${owner.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentId: created.paymentId }),
      });
      assert.equal(verifyRes.status, 200);
      const verified = await verifyRes.json();
      assert.equal(verified.paymentStatus, 'pending');
      assert.equal(verified.amount, 5000);

      // 7. Tampered webhook signature rejected (401)
      const badWebhookRes = await fetch(`${WORKER_BASE_URL}/api/webhooks/midtrans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: created.gatewayOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          transaction_status: 'settlement',
          signature_key: 'a'.repeat(128),
        }),
      });
      assert.equal(badWebhookRes.status, 401);

      // 8. If Fajar's real settled Sandbox payment exists in Emulator, test idempotent webhook replay against real Midtrans Core API!
      const settledDoc = await fsGet('payments/ZLRzGykivdtyzpkjJ6We');
      const sigSecret = loadDevVar('MIDTRANS_SIGNATURE_SECRET_KEY');
      if (settledDoc && sigSecret) {
        const orderId = settledDoc.fields.gatewayOrderId.stringValue;
        const grossAmount = `${settledDoc.fields.amount.integerValue}.00`;
        const signatureKey = crypto
          .createHash('sha512')
          .update(`${orderId}200${grossAmount}${sigSecret}`)
          .digest('hex');

        const replayRes = await fetch(`${WORKER_BASE_URL}/api/webhooks/midtrans`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_id: orderId,
            status_code: '200',
            gross_amount: grossAmount,
            transaction_status: 'settlement',
            fraud_status: 'accept',
            signature_key: signatureKey,
          }),
        });
        assert.equal(replayRes.status, 200);
        const replayBody = await replayRes.json();
        assert.equal(replayBody.ok, true);
        assert.equal(replayBody.paymentStatus, 'success');
        assert.equal(replayBody.fineStatus, 'paid');
        assert.equal(replayBody.duplicate, true);
      }
    } finally {
      await fsDelete(`paymentLocks/${fineId}`);
      if (createdPaymentId) await fsDelete(`payments/${createdPaymentId}`);
      await fsDelete(`fines/${fineId}`);
      await fsDelete(`users/${owner.uid}`);
      await fsDelete(`users/${intruder.uid}`);
    }
  });
});
