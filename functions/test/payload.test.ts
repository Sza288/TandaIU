import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNotificationData, isSafeNotificationId } from '../src/payload';

test('menerima ID yang sesuai kontrak notificationRoute', () => {
  assert.equal(isSafeNotificationId('ses-01'), true);
  assert.equal(isSafeNotificationId('a_b-C'), true);
  assert.deepEqual(
    buildNotificationData({ type: 'session_opened', sessionId: ' ses-01 ' }),
    { type: 'session_opened', sessionId: 'ses-01' },
  );
  assert.deepEqual(
    buildNotificationData({ type: 'schedule_changed', scheduleId: 'jadwal_1' }),
    { type: 'schedule_changed', scheduleId: 'jadwal_1' },
  );
  assert.deepEqual(
    buildNotificationData({ type: 'permit_result', permitId: 'izin-1' }),
    { type: 'permit_result', permitId: 'izin-1' },
  );
});

test('menghilangkan ID yang tidak valid', () => {
  assert.equal(isSafeNotificationId('a'.repeat(129)), false);
  assert.equal(isSafeNotificationId('id dengan spasi'), false);
  assert.equal(isSafeNotificationId(123), false);

  assert.deepEqual(
    buildNotificationData({ type: 'session_opened', sessionId: 'a'.repeat(129) }),
    { type: 'session_opened' },
  );
  assert.deepEqual(
    buildNotificationData({ type: 'schedule_changed', scheduleId: 'id dengan spasi' }),
    { type: 'schedule_changed' },
  );
  assert.deepEqual(
    buildNotificationData({ type: 'permit_result', permitId: 42 }),
    { type: 'permit_result' },
  );
});

test('hanya mengirim ID sesuai tipe dan semua nilainya string', () => {
  const data = buildNotificationData({
    type: 'permit_result',
    sessionId: 'ses-01',
    scheduleId: 'jadwal_1',
    permitId: 'izin-1',
  });

  assert.deepEqual(data, { type: 'permit_result', permitId: 'izin-1' });
  assert.equal(Object.values(data).every((value) => typeof value === 'string'), true);
});

test('membangun payload S4-SRS-26 sesuai kontrak §10 tanpa entityId generik', () => {
  assert.deepEqual(
    buildNotificationData({
      type: 'fine_created',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
    }),
    { type: 'fine_created', fineId: 'ses-01_u1', sessionId: 'ses-01' },
  );

  assert.deepEqual(
    buildNotificationData({
      type: 'payment_success',
      paymentId: 'pay-1',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
    }),
    { type: 'payment_success', paymentId: 'pay-1', fineId: 'ses-01_u1', sessionId: 'ses-01' },
  );

  assert.deepEqual(
    buildNotificationData({
      type: 'payment_failed',
      paymentId: 'pay-2',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
      reasonCode: 'EXPIRED',
    }),
    {
      type: 'payment_failed',
      paymentId: 'pay-2',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
      reasonCode: 'EXPIRED',
    },
  );

  assert.deepEqual(
    buildNotificationData({
      type: 'payment_action_required',
      paymentId: 'pay-3',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
      reasonCode: 'invalid reason with space',
    }),
    {
      type: 'payment_action_required',
      paymentId: 'pay-3',
      fineId: 'ses-01_u1',
      sessionId: 'ses-01',
    },
  );
});
