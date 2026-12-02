const assert = require('node:assert/strict');
const { test } = require('node:test');
const { handleFineCreated } = require('../lib/src/fineCreated.js');
const { handlePaymentStatusChanged } = require('../lib/src/paymentStatusChanged.js');
const { createDepsMock } = require('../lib/test/depsMock.js');

test('S4-AT-27: fine_created mengirim ke fines.uid dengan payload kontrak §10', async () => {
  const mocks = createDepsMock({
    sessions: {
      'ses-1': {
        practicumName: 'Struktur Data',
        courseId: 'struktur-data',
        className: 'C',
      },
    },
  });

  await handleFineCreated(
    {
      fineId: 'ses-1_u1',
      change: {
        before: null,
        after: {
          uid: 'u1',
          sessionId: 'ses-1',
          amount: 25000,
          currency: 'IDR',
          status: 'unpaid',
          clientUid: 'forged-uid',
        },
      },
    },
    mocks.deps,
  );

  assert.deepEqual(mocks.sessionCalls, ['ses-1']);
  assert.deepEqual(mocks.queriedUids, ['u1']);
  assert.equal(mocks.sentMessages.length, 1);
  assert.equal(mocks.sentMessages[0].notification.title, 'Tagihan denda baru');
  assert.equal(
    mocks.sentMessages[0].notification.body,
    'Tagihan denda sebesar Rp25.000 dibuat untuk Struktur Data (C).',
  );
  assert.deepEqual(mocks.sentMessages[0].data, {
    type: 'fine_created',
    fineId: 'ses-1_u1',
    sessionId: 'ses-1',
  });
  assert.equal('entityId' in mocks.sentMessages[0].data, false);
});

test('fine_created tidak terkirim ulang saat dokumen fines di-update', async () => {
  const mocks = createDepsMock();

  await handleFineCreated(
    {
      fineId: 'ses-1_u1',
      change: {
        before: { uid: 'u1', sessionId: 'ses-1', status: 'unpaid' },
        after: { uid: 'u1', sessionId: 'ses-1', status: 'paid' },
      },
    },
    mocks.deps,
  );

  assert.deepEqual(mocks.sentMessages, []);
  assert.deepEqual(mocks.queriedUids, []);
});

test('S4-AT-27: paymentStatusChanged mengirim payment_action_required, payment_success, dan payment_failed ke payments.uid', async () => {
  const mocks = createDepsMock({
    sessions: {
      'ses-1': { practicumName: 'Basis Data', className: 'A' },
    },
  });

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-1',
      reasonCode: 'VA_PENDING',
      change: {
        before: null,
        after: {
          uid: 'u2',
          fineId: 'ses-1_u2',
          sessionId: 'ses-1',
          amount: 20000,
          status: 'pending',
        },
      },
    },
    mocks.deps,
  );

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-1',
      change: {
        before: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'pending' },
        after: {
          uid: 'u2',
          fineId: 'ses-1_u2',
          sessionId: 'ses-1',
          amount: 20000,
          status: 'success',
        },
      },
    },
    mocks.deps,
  );

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-2',
      change: {
        before: { uid: 'u3', fineId: 'ses-1_u3', sessionId: 'ses-1', status: 'pending' },
        after: {
          uid: 'u3',
          fineId: 'ses-1_u3',
          sessionId: 'ses-1',
          amount: 20000,
          status: 'expired',
          reasonCode: 'GATEWAY_EXPIRED',
        },
      },
    },
    mocks.deps,
  );

  assert.deepEqual(mocks.queriedUids, ['u2', 'u2', 'u3']);
  assert.equal(mocks.sentMessages.length, 3);
  assert.deepEqual(mocks.sentMessages[0].data, {
    type: 'payment_action_required',
    paymentId: 'pay-1',
    fineId: 'ses-1_u2',
    sessionId: 'ses-1',
    reasonCode: 'VA_PENDING',
  });
  assert.deepEqual(mocks.sentMessages[1].data, {
    type: 'payment_success',
    paymentId: 'pay-1',
    fineId: 'ses-1_u2',
    sessionId: 'ses-1',
  });
  assert.deepEqual(mocks.sentMessages[2].data, {
    type: 'payment_failed',
    paymentId: 'pay-2',
    fineId: 'ses-1_u3',
    sessionId: 'ses-1',
    reasonCode: 'GATEWAY_EXPIRED',
  });
});

test('paymentStatusChanged mencegah duplikat saat trigger berulang atau status tidak berubah', async () => {
  const mocks = createDepsMock();

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-1',
      change: {
        before: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'pending' },
        after: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'pending' },
      },
    },
    mocks.deps,
  );

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-1',
      change: {
        before: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'success' },
        after: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'success' },
      },
    },
    mocks.deps,
  );

  await handlePaymentStatusChanged(
    {
      paymentId: 'pay-1',
      change: {
        before: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'failed' },
        after: { uid: 'u2', fineId: 'ses-1_u2', sessionId: 'ses-1', status: 'expired' },
      },
    },
    mocks.deps,
  );

  assert.deepEqual(mocks.sentMessages, []);
  assert.deepEqual(mocks.queriedUids, []);
});

test('kegagalan kirim pada fineCreated dan paymentStatusChanged hanya dicatat ke log dan tidak melempar ulang', async () => {
  const failingMocks = createDepsMock({ failingGetSession: true });

  await assert.doesNotReject(
    handleFineCreated(
      {
        fineId: 'ses-1_u1',
        change: {
          before: null,
          after: { uid: 'u1', sessionId: 'ses-1', amount: 15000, status: 'unpaid' },
        },
      },
      failingMocks.deps,
    ),
  );

  await assert.doesNotReject(
    handlePaymentStatusChanged(
      {
        paymentId: 'pay-1',
        change: {
          before: { status: 'pending' },
          after: { uid: 'u1', fineId: 'ses-1_u1', sessionId: 'ses-1', status: 'success' },
        },
      },
      failingMocks.deps,
    ),
  );

  assert.equal(failingMocks.errorMessages.length, 2);
  assert.equal(failingMocks.errorMessages[0].includes('fineCreated gagal'), true);
  assert.equal(failingMocks.errorMessages[1].includes('paymentStatusChanged gagal'), true);
});
