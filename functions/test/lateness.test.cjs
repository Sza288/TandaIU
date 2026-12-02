const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  MS_PER_MINUTE,
  parseGracePeriodMinutes,
  calculateAttendanceLateness,
} = require('../lib/src/fines/lateness.js');

const STARTS_AT_MS = Date.parse('2026-12-01T08:00:00.000+07:00');
const ONE_SECOND_MS = 1_000;

test('S4-AT-07/19: presensi tepat pada batas grace (startsAt + gracePeriodMinutes) berstatus tepat_waktu', () => {
  const gracePeriodMinutes = 15;
  const expectedDeadlineMs = STARTS_AT_MS + gracePeriodMinutes * MS_PER_MINUTE;

  const result = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes,
    attendedAtMs: expectedDeadlineMs,
  });

  assert.deepEqual(result, {
    lateStatus: 'tepat_waktu',
    graceDeadlineMs: expectedDeadlineMs,
  });
});

test('S4-AT-07/19: presensi 1 detik sebelum batas grace berstatus tepat_waktu', () => {
  const gracePeriodMinutes = 15;
  const expectedDeadlineMs = STARTS_AT_MS + gracePeriodMinutes * MS_PER_MINUTE;

  const result = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes,
    attendedAtMs: expectedDeadlineMs - ONE_SECOND_MS,
  });

  assert.deepEqual(result, {
    lateStatus: 'tepat_waktu',
    graceDeadlineMs: expectedDeadlineMs,
  });
});

test('S4-AT-07/19: presensi 1 detik sesudah batas grace berstatus terlambat', () => {
  const gracePeriodMinutes = 15;
  const expectedDeadlineMs = STARTS_AT_MS + gracePeriodMinutes * MS_PER_MINUTE;

  const result = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes,
    attendedAtMs: expectedDeadlineMs + ONE_SECOND_MS,
  });

  assert.deepEqual(result, {
    lateStatus: 'terlambat',
    graceDeadlineMs: expectedDeadlineMs,
  });
});

test('S4-AT-19: gracePeriodMinutes 0 menjadikan startsAt sebagai batas tepat_waktu dan 1 detik sesudahnya terlambat', () => {
  assert.equal(parseGracePeriodMinutes(0), 0);
  assert.equal(parseGracePeriodMinutes(-0), 0);

  const onTime = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes: 0,
    attendedAtMs: STARTS_AT_MS,
  });
  assert.deepEqual(onTime, {
    lateStatus: 'tepat_waktu',
    graceDeadlineMs: STARTS_AT_MS,
  });

  const late = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes: 0,
    attendedAtMs: STARTS_AT_MS + ONE_SECOND_MS,
  });
  assert.deepEqual(late, {
    lateStatus: 'terlambat',
    graceDeadlineMs: STARTS_AT_MS,
  });
});

test('S4-AT-19: gracePeriodMinutes undefined pada data lab lama diperlakukan sebagai 0 menit', () => {
  assert.equal(parseGracePeriodMinutes(undefined), 0);

  const onTime = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    gracePeriodMinutes: undefined,
    attendedAtMs: STARTS_AT_MS,
  });
  assert.deepEqual(onTime, {
    lateStatus: 'tepat_waktu',
    graceDeadlineMs: STARTS_AT_MS,
  });

  const late = calculateAttendanceLateness({
    startsAtMs: STARTS_AT_MS,
    attendedAtMs: STARTS_AT_MS + ONE_SECOND_MS,
  });
  assert.deepEqual(late, {
    lateStatus: 'terlambat',
    graceDeadlineMs: STARTS_AT_MS,
  });
});

test('parseGracePeriodMinutes menolak input invalid (negatif, desimal, null, non-angka, non-safe-integer)', () => {
  const invalidValues = [
    -1,
    -15,
    1.5,
    0.1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    null,
    '10',
    '',
    true,
    false,
    {},
    [],
  ];

  for (const invalidValue of invalidValues) {
    assert.throws(
      () => parseGracePeriodMinutes(invalidValue),
      /Grace period laboratorium/,
      `Seharusnya menolak nilai: ${String(invalidValue)}`,
    );
  }
});

test('calculateAttendanceLateness menolak startsAtMs, attendedAtMs, atau gracePeriodMinutes yang invalid', () => {
  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: Number.NaN,
      gracePeriodMinutes: 10,
      attendedAtMs: STARTS_AT_MS,
    }),
    /Waktu mulai sesi tidak valid/,
  );

  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: '2026-12-01T08:00:00.000Z',
      gracePeriodMinutes: 10,
      attendedAtMs: STARTS_AT_MS,
    }),
    /Waktu mulai sesi tidak valid/,
  );

  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: STARTS_AT_MS,
      gracePeriodMinutes: 10,
      attendedAtMs: Number.POSITIVE_INFINITY,
    }),
    /Waktu presensi tidak valid/,
  );

  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: STARTS_AT_MS,
      gracePeriodMinutes: 10,
      attendedAtMs: null,
    }),
    /Waktu presensi tidak valid/,
  );

  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: STARTS_AT_MS,
      gracePeriodMinutes: -5,
      attendedAtMs: STARTS_AT_MS,
    }),
    /Grace period laboratorium/,
  );

  assert.throws(
    () => calculateAttendanceLateness({
      startsAtMs: STARTS_AT_MS,
      gracePeriodMinutes: Number.MAX_SAFE_INTEGER,
      attendedAtMs: STARTS_AT_MS,
    }),
  );
});
