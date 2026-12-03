import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSessionChanged } from '../src/sessionChanged';
import { handleSessionOpened } from '../src/sessionOpened';
import { createDepsMock } from './depsMock';

const baseSession = {
  status: 'terjadwal',
  classId: 'c1',
  courseId: 'dasar-pemrograman',
  practicumName: 'Dasar Pemrograman',
  className: 'A',
  scheduleId: 'sch-1',
  laboratoryId: 'lab-1',
  startsAt: '2026-12-10T01:00:00.000Z',
  endsAt: '2026-12-10T03:00:00.000Z',
};

test('sessionChanged mengirim notifikasi saat startsAt, endsAt, dan laboratoryId berubah', async () => {
  const mocks = createDepsMock({
    enrollments: {
      c1: [
        { classId: 'c1', praktikanId: 'u1', active: true },
        { classId: 'c1', praktikanId: 'u2' },
      ],
    },
  });
  const after = {
    ...baseSession,
    scheduleId: 'sch-2',
    laboratoryId: 'lab-2',
    startsAt: '2026-12-11T02:00:00.000Z',
    endsAt: '2026-12-11T04:00:00.000Z',
  };

  await handleSessionChanged(
    { sessionId: 'ses-1', change: { before: baseSession, after } },
    mocks.deps,
  );

  assert.deepEqual(mocks.enrollmentCalls, ['c1']);
  assert.deepEqual(mocks.queriedUids, ['u1', 'u2']);
  assert.equal(mocks.sentMessages.length, 2);
  assert.equal(mocks.sentMessages[0].notification.title, 'Jadwal berubah');
  assert.equal(
    mocks.sentMessages[0].notification.body,
    'Dasar Pemrograman (A): Waktu mulai berubah, Waktu selesai berubah, Laboratorium berubah.',
  );
  assert.deepEqual(mocks.sentMessages[0].data, {
    type: 'schedule_changed',
    scheduleId: 'sch-2',
  });
});

test('sessionChanged memicu untuk masing-masing startsAt, endsAt, dan laboratoryId secara terpisah', async () => {
  for (const patch of [
    { startsAt: '2026-12-10T01:30:00.000Z' },
    { endsAt: '2026-12-10T03:30:00.000Z' },
    { laboratoryId: 'lab-3' },
  ]) {
    const mocks = createDepsMock({
      enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
    });

    await handleSessionChanged(
      { sessionId: 'ses-1', change: { before: baseSession, after: { ...baseSession, ...patch } } },
      mocks.deps,
    );

    assert.equal(mocks.sentMessages.length, 1);
    assert.deepEqual(mocks.sentMessages[0].data, {
      type: 'schedule_changed',
      scheduleId: 'sch-1',
    });
  }
});

test('sessionChanged tidak memicu saat buka sesi, tutup sesi, perubahan status, atau field lain', async () => {
  const cases = [
    { ...baseSession, status: 'dibuka' },
    { ...baseSession, status: 'ditutup' },
    { ...baseSession, scheduleId: 'sch-99' },
    { ...baseSession, practicumName: 'Nama Baru' },
    {
      ...baseSession,
      startsAt: { toMillis: () => Date.parse(baseSession.startsAt) },
      endsAt: new Date(baseSession.endsAt),
    },
  ];

  for (const after of cases) {
    const mocks = createDepsMock({
      enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
    });
    await handleSessionChanged(
      { sessionId: 'ses-1', change: { before: baseSession, after } },
      mocks.deps,
    );
    assert.deepEqual(mocks.enrollmentCalls, []);
    assert.deepEqual(mocks.sentMessages, []);
  }

  const closedMocks = createDepsMock({
    enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
  });
  await handleSessionChanged(
    {
      sessionId: 'ses-1',
      change: {
        before: { ...baseSession, status: 'dibuka' },
        after: { ...baseSession, status: 'ditutup', laboratoryId: 'lab-2' },
      },
    },
    closedMocks.deps,
  );
  assert.deepEqual(closedMocks.sentMessages, []);
});

test('sessionOpened tidak ikut terpicu saat pindah jadwal', async () => {
  const mocks = createDepsMock({
    enrollments: { c1: [{ classId: 'c1', praktikanId: 'u1' }] },
  });
  const after = {
    ...baseSession,
    startsAt: '2026-12-12T01:00:00.000Z',
    laboratoryId: 'lab-2',
  };

  await handleSessionOpened(
    { sessionId: 'ses-1', change: { before: baseSession, after } },
    mocks.deps,
  );

  assert.deepEqual(mocks.enrollmentCalls, []);
  assert.deepEqual(mocks.sentMessages, []);
});

test('sessionChanged tidak mengirim bila penerima kosong atau enrollment nonaktif', async () => {
  const inactiveMocks = createDepsMock({
    enrollments: {
      c1: [
        { classId: 'c1', praktikanId: 'u1', active: false },
        { classId: 'c2', praktikanId: 'u2', active: true },
      ],
    },
  });
  const emptyMocks = createDepsMock({ enrollments: { c1: [] } });
  const after = { ...baseSession, laboratoryId: 'lab-2' };

  await handleSessionChanged(
    { sessionId: 'ses-1', change: { before: baseSession, after } },
    inactiveMocks.deps,
  );
  await handleSessionChanged(
    { sessionId: 'ses-1', change: { before: baseSession, after } },
    emptyMocks.deps,
  );

  assert.deepEqual(inactiveMocks.queriedUids, []);
  assert.deepEqual(inactiveMocks.sentMessages, []);
  assert.deepEqual(emptyMocks.queriedUids, []);
  assert.deepEqual(emptyMocks.sentMessages, []);
});

test('sessionChanged mencatat error dan tidak melempar saat pengiriman gagal', async () => {
  const mocks = createDepsMock({ failingListEnrollments: true });
  const after = { ...baseSession, laboratoryId: 'lab-2' };

  await assert.doesNotReject(
    handleSessionChanged({ sessionId: 'ses-1', change: { before: baseSession, after } }, mocks.deps),
  );

  assert.equal(mocks.errorMessages.length, 1);
  assert.equal(mocks.errorMessages[0].includes('enrollment boom'), true);
});
