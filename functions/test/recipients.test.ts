import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SCHEDULE_TRIGGER_FIELDS,
  changedScheduleFields,
  changedSessionRescheduleFields,
  collectEnrollmentUids,
  collectFineRecipientUid,
  collectPaymentRecipientUid,
  collectPermitRecipientUid,
  collectScheduleRecipientUids,
  describeScheduleChanges,
  describeSessionRescheduleChanges,
  getPaymentNotificationEvent,
  getPermitResultStatus,
  isFineCreatedChange,
  isPermitResultChange,
  isScheduleChangedTrigger,
  isSessionOpenedChange,
  isSessionRescheduled,
  type FirestoreData,
} from '../src/recipients';

test('predikat sesi hanya terjadwal ke dibuka', () => {
  assert.equal(isSessionOpenedChange({ before: { status: 'terjadwal' }, after: { status: 'dibuka' } }), true);
  assert.equal(isSessionOpenedChange({ before: { status: 'dibuka' }, after: { status: 'dibuka' } }), false);
  assert.equal(isSessionOpenedChange({ before: { status: 'terjadwal' }, after: { status: 'ditutup' } }), false);
  assert.equal(isSessionOpenedChange({ before: null, after: { status: 'dibuka' } }), false);
});

test('predikat izin hanya pending ke approved atau rejected', () => {
  assert.equal(getPermitResultStatus({ before: { status: 'pending' }, after: { status: 'approved' } }), 'approved');
  assert.equal(getPermitResultStatus({ before: { status: 'pending' }, after: { status: 'rejected' } }), 'rejected');
  assert.equal(getPermitResultStatus({ before: { status: 'approved' }, after: { status: 'rejected' } }), null);
  assert.equal(isPermitResultChange({ before: { status: 'pending' }, after: { status: 'approved' } }), true);
  assert.equal(isPermitResultChange({ before: { status: 'pending' }, after: { status: 'pending' } }), false);
});

test('predikat jadwal hanya memeriksa field yang ditentukan', () => {
  const before: FirestoreData = {
    classId: 'c1',
    courseId: 'k1',
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '10:00',
    room: 'Lab A',
    laboratoryId: 'lab-a',
  };

  assert.deepEqual(changedScheduleFields({ before, after: { ...before } }), []);
  assert.equal(isScheduleChangedTrigger({ before, after: { ...before } }), false);
  assert.equal(isScheduleChangedTrigger({ before, after: { ...before, assistantUid: 'asisten-1' } }), false);

  for (const field of SCHEDULE_TRIGGER_FIELDS) {
    const after = { ...before, [field]: field === 'dayOfWeek' ? 2 : 'berubah' };
    assert.deepEqual(changedScheduleFields({ before, after }), [field]);
    assert.equal(isScheduleChangedTrigger({ before, after }), true);
  }

  assert.deepEqual(
    describeScheduleChanges(['classId', 'room', 'laboratoryId']),
    ['Kelas berubah', 'Ruangan berubah', 'Laboratorium berubah'],
  );
});

test('predikat pindah sesi memeriksa status terjadwal, normalisasi timestamp, dan mengabaikan scheduleId', () => {
  const before: FirestoreData = {
    status: 'terjadwal',
    startsAt: '2026-12-10T01:00:00.000Z',
    endsAt: '2026-12-10T03:00:00.000Z',
    laboratoryId: 'lab-1',
    scheduleId: 'sch-1',
  };

  assert.equal(
    isSessionRescheduled({
      before,
      after: {
        ...before,
        startsAt: { toMillis: () => Date.parse('2026-12-10T01:00:00.000Z') },
        endsAt: new Date('2026-12-10T03:00:00.000Z'),
        scheduleId: 'sch-2',
      },
    }),
    false,
  );
  assert.equal(
    isSessionRescheduled({
      before,
      after: { ...before, status: 'dibuka', startsAt: '2026-12-11T01:00:00.000Z' },
    }),
    false,
  );
  assert.deepEqual(
    changedSessionRescheduleFields({
      before,
      after: {
        ...before,
        startsAt: '2026-12-11T01:00:00.000Z',
        laboratoryId: 'lab-2',
      },
    }),
    ['startsAt', 'laboratoryId'],
  );
  assert.deepEqual(
    describeSessionRescheduleChanges(['startsAt', 'endsAt', 'laboratoryId']),
    ['Waktu mulai berubah', 'Waktu selesai berubah', 'Laboratorium berubah'],
  );
});

test('enrollment per classId menghasilkan uid unik dan melewati yang nonaktif', () => {
  const enrollments: FirestoreData[] = [
    { classId: 'c1', praktikanId: 'u1', active: true },
    { classId: 'c1', praktikanId: 'u1', active: true },
    { classId: 'c1', praktikanId: 'u2' },
    { classId: 'c1', praktikanId: 'u3', active: false },
    { classId: 'c2', praktikanId: 'u4' },
    { classId: 'c1', praktikanId: '  ' },
  ];

  assert.deepEqual(collectEnrollmentUids(enrollments, 'c1'), ['u1', 'u2']);
  assert.deepEqual(collectEnrollmentUids(enrollments, '  '), []);
});

test('perubahan classId jadwal menggabungkan kelas lama dan baru', () => {
  const enrollments: FirestoreData[] = [
    { classId: 'c1', praktikanId: 'u1' },
    { classId: 'c1', praktikanId: 'u2' },
    { classId: 'c2', praktikanId: 'u3' },
  ];

  assert.deepEqual(
    collectScheduleRecipientUids(enrollments, { classId: 'c2' }, { classId: 'c1' }),
    ['u3', 'u1', 'u2'],
  );
  assert.deepEqual(
    collectScheduleRecipientUids(enrollments, { classId: 'c1' }, { classId: 'c1' }),
    ['u1', 'u2'],
  );
});

test('penerima izin hanya studentId', () => {
  assert.equal(collectPermitRecipientUid({ studentId: 'u9', praktikanId: 'u1' }), 'u9');
  assert.equal(collectPermitRecipientUid({ studentId: '  ' }), null);
  assert.equal(collectPermitRecipientUid({ studentId: 123 }), null);
});

test('predikat dan penerima fine_created hanya saat dokumen dibuat dan dari fines.uid', () => {
  assert.equal(isFineCreatedChange({ before: null, after: { uid: 'u1', status: 'unpaid' } }), true);
  assert.equal(
    isFineCreatedChange({ before: { status: 'unpaid' }, after: { uid: 'u1', status: 'paid' } }),
    false,
  );
  assert.equal(collectFineRecipientUid({ uid: 'u1', praktikanId: 'u2' }), 'u1');
  assert.equal(collectFineRecipientUid({ uid: '  ' }), null);
});

test('predikat dan penerima perubahan payments.status mencegah duplikat dan status terminal mundur', () => {
  assert.equal(
    getPaymentNotificationEvent({ before: null, after: { status: 'pending' } }),
    'payment_action_required',
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'pending' }, after: { status: 'pending' } }),
    null,
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'pending' }, after: { status: 'success' } }),
    'payment_success',
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'success' }, after: { status: 'success' } }),
    null,
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'pending' }, after: { status: 'failed' } }),
    'payment_failed',
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'pending' }, after: { status: 'expired' } }),
    'payment_failed',
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'failed' }, after: { status: 'failed' } }),
    null,
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'failed' }, after: { status: 'expired' } }),
    null,
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'success' }, after: { status: 'failed' } }),
    null,
  );
  assert.equal(
    getPaymentNotificationEvent({ before: { status: 'pending' }, after: { status: 'cancelled' } }),
    null,
  );
  assert.equal(collectPaymentRecipientUid({ uid: 'u5', clientUid: 'u9' }), 'u5');
  assert.equal(collectPaymentRecipientUid({ uid: '' }), null);
});
