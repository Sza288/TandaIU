import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSessionOpened } from '../src/sessionOpened';
import { createDepsMock } from './depsMock';

const sessionAfter = {
  status: 'dibuka',
  classId: 'c1',
  courseId: 'dasar-pemrograman',
  practicumName: 'Dasar Pemrograman',
  className: 'A',
};

test('sessionOpened mengirim notifikasi untuk terjadwal ke dibuka', async () => {
  const mocks = createDepsMock({
    enrollments: {
      c1: [
        { classId: 'c1', praktikanId: 'u1' },
        { classId: 'c1', praktikanId: 'u2' },
        { classId: 'c1', praktikanId: 'u1' },
      ],
    },
  });

  await handleSessionOpened(
    { sessionId: 'ses-1', change: { before: { status: 'terjadwal' }, after: sessionAfter } },
    mocks.deps,
  );

  assert.deepEqual(mocks.enrollmentCalls, ['c1']);
  assert.deepEqual(mocks.queriedUids, ['u1', 'u2']);
  assert.equal(mocks.sentMessages.length, 2);
  assert.equal(mocks.sentMessages[0].notification.title, 'Sesi dibuka');
  assert.equal(mocks.sentMessages[0].notification.body, 'Dasar Pemrograman (A) sudah dibuka.');
  assert.deepEqual(mocks.sentMessages[0].data, { type: 'session_opened', sessionId: 'ses-1' });
  assert.equal(mocks.sentMessages[0].android.notification.channelId, 'default');
});

test('sessionOpened tidak mengirim ke enrollment nonaktif', async () => {
  const mocks = createDepsMock({
    enrollments: {
      c1: [
        { classId: 'c1', praktikanId: 'u1', active: true },
        { classId: 'c1', praktikanId: 'u2' },
        { classId: 'c1', praktikanId: 'u3', active: false },
      ],
    },
  });

  await handleSessionOpened(
    { sessionId: 'ses-1', change: { before: { status: 'terjadwal' }, after: sessionAfter } },
    mocks.deps,
  );

  assert.deepEqual(mocks.queriedUids, ['u1', 'u2']);
  assert.equal(mocks.sentMessages.length, 2);
});

test('sessionOpened tetap selesai saat token invalid dihapus dan token valid terkirim', async () => {
  const mocks = createDepsMock({
    enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
    tokensByUid: {
      u1: [
        { id: 'invalid-doc', uid: 'u1', token: 'mock-invalid-u1' },
        { id: 'valid-doc', uid: 'u1', token: 'mock-token-u1' },
      ],
    },
    responder: (messages) => ({
      responses: messages.map((item) => (
        item.token.startsWith('mock-invalid-')
          ? { success: false, error: { code: 'messaging/registration-token-not-registered' } }
          : { success: true }
      )),
    }),
  });

  await assert.doesNotReject(
    handleSessionOpened(
      { sessionId: 'ses-1', change: { before: { status: 'terjadwal' }, after: sessionAfter } },
      mocks.deps,
    ),
  );

  assert.deepEqual(mocks.removedTokenIds, ['invalid-doc']);
  assert.deepEqual(mocks.sentMessages.map((item) => item.token), ['mock-invalid-u1', 'mock-token-u1']);
  assert.deepEqual(mocks.errorMessages, []);
  assert.equal(mocks.logMessages.some((entry) => entry.includes('invalid-doc')), true);
});

test('sessionOpened tidak mengirim untuk transisi lain', async () => {
  const mocks = createDepsMock({
    enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
  });

  await handleSessionOpened(
    { sessionId: 'ses-1', change: { before: { status: 'dibuka' }, after: sessionAfter } },
    mocks.deps,
  );

  assert.deepEqual(mocks.enrollmentCalls, []);
  assert.deepEqual(mocks.sentMessages, []);
});

test('sessionOpened mencatat error dan tidak melempar ulang', async () => {
  const mocks = createDepsMock({ failingListEnrollments: true });

  await assert.doesNotReject(
    handleSessionOpened(
      { sessionId: 'ses-1', change: { before: { status: 'terjadwal' }, after: sessionAfter } },
      mocks.deps,
    ),
  );

  assert.equal(mocks.errorMessages.length, 1);
  assert.equal(mocks.errorMessages[0].includes('enrollment boom'), true);
});
