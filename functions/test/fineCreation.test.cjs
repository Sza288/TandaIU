const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  DEFAULT_LATE_FINE_REASON,
  FINE_CURRENCY,
  INITIAL_FINE_STATUS,
  buildFineDocument,
  buildFineId,
  decideFineCreation,
  parseFineAmount,
} = require('../lib/src/fines/fineCreation.js');

test('S4-AT-20: buildFineId membentuk ID deterministik {sessionId}_{uid} dan menolak ID tidak valid', () => {
  assert.equal(buildFineId('ses-01', 'uid-123'), 'ses-01_uid-123');
  assert.equal(buildFineId(' ses-01 ', ' uid-123 '), 'ses-01_uid-123');

  assert.throws(() => buildFineId('', 'uid-123'), /Identitas sesi/);
  assert.throws(() => buildFineId('ses/01', 'uid-123'), /Identitas sesi/);
  assert.throws(() => buildFineId('ses-01', '   '), /Identitas pengguna/);
  assert.throws(() => buildFineId('ses-01', 'uid/123'), /Identitas pengguna/);
  assert.throws(() => buildFineId(null, 'uid-123'), /Identitas sesi/);
});

test('S4-SRS-19: decideFineCreation mengembalikan create hanya saat terlambat, hadir, tanpa izin approved, dan belum ada tagihan', () => {
  for (const permitStatus of [undefined, null, 'pending', 'rejected']) {
    const decision = decideFineCreation({
      lateStatus: 'terlambat',
      attendanceStatus: 'hadir',
      permitStatus,
      existingFine: false,
    });

    assert.equal(decision.action, 'create');
    assert.equal(decision.reasonCode, 'LATE_ATTENDANCE');
    assert.ok(decision.reason.length > 0);
  }
});

test('S4-SRS-19: decideFineCreation melakukan skip jika tepat_waktu atau status keterlambatan bukan terlambat', () => {
  const onTime = decideFineCreation({
    lateStatus: 'tepat_waktu',
    attendanceStatus: 'hadir',
    permitStatus: null,
    existingFine: false,
  });
  assert.equal(onTime.action, 'skip');
  assert.equal(onTime.reasonCode, 'ON_TIME');

  const unknownLate = decideFineCreation({
    lateStatus: undefined,
    attendanceStatus: 'hadir',
    permitStatus: null,
    existingFine: false,
  });
  assert.equal(unknownLate.action, 'skip');
  assert.equal(unknownLate.reasonCode, 'NOT_LATE');
});

test('S4-AT-21/21A: decideFineCreation melakukan skip jika permit approved atau attendance izin', () => {
  const approvedPermit = decideFineCreation({
    lateStatus: 'terlambat',
    attendanceStatus: 'hadir',
    permitStatus: 'approved',
    existingFine: false,
  });
  assert.equal(approvedPermit.action, 'skip');
  assert.equal(approvedPermit.reasonCode, 'PERMIT_APPROVED');

  const excusedAttendance = decideFineCreation({
    lateStatus: 'terlambat',
    attendanceStatus: 'izin',
    permitStatus: null,
    existingFine: false,
  });
  assert.equal(excusedAttendance.action, 'skip');
  assert.equal(excusedAttendance.reasonCode, 'ATTENDANCE_EXCUSED');

  const cancelledAttendance = decideFineCreation({
    lateStatus: 'terlambat',
    attendanceStatus: 'dibatalkan',
    permitStatus: null,
    existingFine: false,
  });
  assert.equal(cancelledAttendance.action, 'skip');
  assert.equal(cancelledAttendance.reasonCode, 'ATTENDANCE_CANCELLED');

  const missingAttendance = decideFineCreation({
    lateStatus: 'terlambat',
    attendanceStatus: null,
    permitStatus: null,
    existingFine: false,
  });
  assert.equal(missingAttendance.action, 'skip');
  assert.equal(missingAttendance.reasonCode, 'ATTENDANCE_NOT_PRESENT');
});

test('S4-AT-20: decideFineCreation idempotent jika fine sudah ada atau presensi ganda', () => {
  for (const existingFine of [
    true,
    { status: 'unpaid' },
    { status: 'paid' },
    { status: 'cancelled' },
  ]) {
    const decision = decideFineCreation({
      lateStatus: 'terlambat',
      attendanceStatus: 'hadir',
      permitStatus: 'rejected',
      existingFine,
    });
    assert.equal(decision.action, 'skip');
    assert.equal(decision.reasonCode, 'FINE_ALREADY_EXISTS');
  }

  const duplicateCheckIn = decideFineCreation({
    lateStatus: 'terlambat',
    attendanceStatus: 'hadir',
    permitStatus: null,
    existingFine: false,
    isDuplicateAttendance: true,
  });
  assert.equal(duplicateCheckIn.action, 'skip');
  assert.equal(duplicateCheckIn.reasonCode, 'DUPLICATE_ATTENDANCE');
});

test('parseFineAmount memvalidasi integer positif Rupiah tanpa menebak nominal K-02', () => {
  assert.equal(parseFineAmount(1), 1);
  assert.equal(parseFineAmount(15000), 15000);

  for (const invalidAmount of [
    undefined,
    null,
    0,
    -1,
    -15000,
    1000.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    '15000',
    '',
    true,
    {},
  ]) {
    assert.throws(
      () => parseFineAmount(invalidAmount),
      /Nominal denda harus berupa bilangan bulat positif/,
      `Seharusnya menolak amount: ${String(invalidAmount)}`,
    );
  }
});

test('S4-SRS-19: buildFineDocument membentuk dokumen sesuai SRS §8 dengan status awal unpaid dan currency IDR', () => {
  const createdAt = '2026-12-01T08:20:00.000+07:00';
  const doc = buildFineDocument({
    uid: 'uid-123',
    sessionId: 'ses-01',
    attendanceId: 'ses-01_uid-123',
    amount: 25000,
    createdAt,
    reason: 'Terlambat 5 menit melewati batas grace',
  });

  assert.deepEqual(doc, {
    uid: 'uid-123',
    sessionId: 'ses-01',
    attendanceId: 'ses-01_uid-123',
    amount: 25000,
    currency: FINE_CURRENCY,
    status: INITIAL_FINE_STATUS,
    createdAt,
    reason: 'Terlambat 5 menit melewati batas grace',
  });
  assert.equal(doc.currency, 'IDR');
  assert.equal(doc.status, 'unpaid');

  const sentinel = { _methodName: 'serverTimestamp' };
  const docWithDefaults = buildFineDocument({
    uid: 'uid-456',
    sessionId: 'ses-02',
    amount: 10000,
    createdAt: sentinel,
    status: 'paid',
    currency: 'USD',
  });

  assert.deepEqual(docWithDefaults, {
    uid: 'uid-456',
    sessionId: 'ses-02',
    attendanceId: 'ses-02_uid-456',
    amount: 10000,
    currency: 'IDR',
    status: 'unpaid',
    createdAt: sentinel,
    reason: DEFAULT_LATE_FINE_REASON,
  });
});

test('buildFineDocument menolak attendanceId tidak cocok, createdAt invalid, atau reason kosong', () => {
  assert.throws(
    () => buildFineDocument({
      uid: 'uid-123',
      sessionId: 'ses-01',
      attendanceId: 'ses-99_uid-123',
      amount: 10000,
      createdAt: '2026-12-01T08:20:00.000+07:00',
    }),
    /Identitas presensi tidak cocok/,
  );

  assert.throws(
    () => buildFineDocument({
      uid: 'uid-123',
      sessionId: 'ses-01',
      amount: 10000,
      createdAt: null,
    }),
    /Waktu pembuatan tagihan wajib diisi/,
  );

  assert.throws(
    () => buildFineDocument({
      uid: 'uid-123',
      sessionId: 'ses-01',
      amount: 10000,
      createdAt: 'bukan-tanggal',
    }),
    /Format waktu pembuatan tagihan tidak valid/,
  );

  assert.throws(
    () => buildFineDocument({
      uid: 'uid-123',
      sessionId: 'ses-01',
      amount: 10000,
      createdAt: '2026-12-01T08:20:00.000+07:00',
      reason: '   ',
    }),
    /Alasan tagihan denda tidak valid/,
  );
});
