const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createFineIfLate } = require('../lib/src/fines/createFineIfLate.js');
const {
  DEFAULT_LATE_FINE_REASON,
  FINE_CURRENCY,
  INITIAL_FINE_STATUS,
} = require('../lib/src/fines/fineCreation.js');

const ATTENDANCE_PATH = 'attendances/ses-01_uid-123';
const PERMIT_PATH = 'permits/ses-01_uid-123';
const FINE_PATH = 'fines/ses-01_uid-123';
const CREATED_AT = '2026-12-01T09:00:00.000Z';

function lateAttendance() {
  return {
    sessionId: 'ses-01',
    praktikanId: 'uid-123',
    status: 'hadir',
    lateStatus: 'terlambat',
  };
}

function createFakeFirestore(initialDocs = {}) {
  const stored = new Map(Object.entries(initialDocs));
  const reads = [];
  const writes = [];

  const db = {
    doc: (path) => ({ id: path.split('/').pop(), path }),
  };

  function makeTransaction() {
    return {
      get: async (ref) => {
        reads.push(ref.path);
        if (stored.has(ref.path)) {
          const data = stored.get(ref.path);
          return { exists: true, data: () => data };
        }
        return { exists: false, data: () => undefined };
      },
      create: (ref, data) => {
        if (stored.has(ref.path)) throw new Error('Document already exists');
        writes.push({ path: ref.path, data });
        stored.set(ref.path, data);
      },
    };
  }

  return { db, makeTransaction, reads, writes, stored };
}

function makeInput(store, overrides = {}) {
  const has = (key) => Object.prototype.hasOwnProperty.call(overrides, key);
  return {
    transaction: has('transaction') ? overrides.transaction : store.makeTransaction(),
    db: store.db,
    attendanceRef: store.db.doc(ATTENDANCE_PATH),
    amount: has('amount') ? overrides.amount : 25000,
    now: has('now') ? overrides.now : CREATED_AT,
  };
}

test('S4-SRS-19: presensi tepat waktu → skip tanpa menulis tagihan', async () => {
  const store = createFakeFirestore({
    [ATTENDANCE_PATH]: { ...lateAttendance(), lateStatus: 'tepat_waktu' },
  });

  const result = await createFineIfLate(makeInput(store));

  assert.equal(result.action, 'skip');
  assert.equal(result.reasonCode, 'ON_TIME');
  assert.match(result.reason, /tepat waktu/);
  assert.deepEqual(store.writes, []);
  assert.deepEqual(store.reads, [ATTENDANCE_PATH, PERMIT_PATH, FINE_PATH]);
});

test('S4-SRS-19: presensi terlambat → create dokumen unpaid dengan amount dari parameter', async () => {
  const store = createFakeFirestore({ [ATTENDANCE_PATH]: lateAttendance() });
  const amount = 27500;

  const result = await createFineIfLate(makeInput(store, { amount }));

  assert.equal(result.action, 'create');
  assert.equal(result.reasonCode, 'LATE_ATTENDANCE');
  assert.equal(result.fineId, 'ses-01_uid-123');
  assert.equal(result.fineRef.path, FINE_PATH);
  assert.equal(store.writes.length, 1);
  assert.equal(store.writes[0].path, FINE_PATH);
  assert.deepEqual(store.writes[0].data, {
    uid: 'uid-123',
    sessionId: 'ses-01',
    attendanceId: 'ses-01_uid-123',
    amount,
    currency: FINE_CURRENCY,
    status: INITIAL_FINE_STATUS,
    createdAt: CREATED_AT,
    reason: DEFAULT_LATE_FINE_REASON,
  });
  assert.equal(store.stored.get(FINE_PATH).status, INITIAL_FINE_STATUS);
});

test('S4-AT-21A: permit approved → skip tanpa menulis tagihan', async () => {
  const store = createFakeFirestore({
    [ATTENDANCE_PATH]: lateAttendance(),
    [PERMIT_PATH]: { status: 'approved' },
  });

  const result = await createFineIfLate(makeInput(store));

  assert.equal(result.action, 'skip');
  assert.equal(result.reasonCode, 'PERMIT_APPROVED');
  assert.deepEqual(store.writes, []);
});

test('S4-AT-21A: attendance status izin → skip tanpa menulis tagihan', async () => {
  const store = createFakeFirestore({
    [ATTENDANCE_PATH]: { ...lateAttendance(), status: 'izin' },
  });

  const result = await createFineIfLate(makeInput(store));

  assert.equal(result.action, 'skip');
  assert.equal(result.reasonCode, 'ATTENDANCE_EXCUSED');
  assert.deepEqual(store.writes, []);
});

test('S4-SRS-19: fine sudah ada → skip dan tidak mengubah statusnya', async () => {
  const store = createFakeFirestore({
    [ATTENDANCE_PATH]: lateAttendance(),
    [FINE_PATH]: { status: 'paid' },
  });

  const result = await createFineIfLate(makeInput(store));

  assert.equal(result.action, 'skip');
  assert.equal(result.reasonCode, 'FINE_ALREADY_EXISTS');
  assert.deepEqual(store.writes, []);
  assert.deepEqual(store.stored.get(FINE_PATH), { status: 'paid' });
});

test('S4-SRS-19: dipanggil dua kali menghasilkan tepat satu tagihan', async () => {
  const store = createFakeFirestore({ [ATTENDANCE_PATH]: lateAttendance() });

  const first = await createFineIfLate(makeInput(store));
  const second = await createFineIfLate(makeInput(store));

  assert.equal(first.action, 'create');
  assert.equal(second.action, 'skip');
  assert.equal(second.reasonCode, 'FINE_ALREADY_EXISTS');
  assert.equal(store.writes.length, 1);
  assert.equal(store.reads.filter((path) => path === FINE_PATH).length, 2);
});

test('K-02: amount invalid ditolak tanpa membaca atau menulis', async () => {
  for (const amount of [0, -1, 1000.5, '25000', null, undefined, Number.NaN]) {
    const store = createFakeFirestore({ [ATTENDANCE_PATH]: lateAttendance() });

    await assert.rejects(
      () => createFineIfLate(makeInput(store, { amount })),
      /Nominal denda harus berupa bilangan bulat positif/,
    );
    assert.deepEqual(store.reads, []);
    assert.deepEqual(store.writes, []);
  }
});
