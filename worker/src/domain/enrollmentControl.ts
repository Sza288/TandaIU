import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type {
  FirestoreClient,
  FirestoreData,
  FirestoreDocSnapshot,
  FirestoreTransactionClient,
} from '../firestore/restClient.js';
import { canManageSessionInTransaction, createActor } from './access.js';
import type { SessionControlAuth } from './sessionControl.js';

const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRequiredId(body: unknown, key: string, label: string): string {
  if (!isRecord(body)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const value = typeof body[key] === 'string' ? String(body[key]).trim() : '';
  if (!DOC_ID_PATTERN.test(value)) {
    throw new ApiError('invalid-argument', `${label} tidak valid.`);
  }
  return value;
}

function readOptionalId(body: unknown, key: string, label: string): string | null {
  if (!isRecord(body) || body[key] === undefined || body[key] === null) {
    return null;
  }
  const value = typeof body[key] === 'string' ? String(body[key]).trim() : '';
  if (!value) return null;
  if (!DOC_ID_PATTERN.test(value)) {
    throw new ApiError('invalid-argument', `${label} tidak valid.`);
  }
  return value;
}

async function requireActiveAslab(
  tx: FirestoreTransactionClient,
  auth: SessionControlAuth | undefined,
): Promise<string> {
  if (!auth?.uid) {
    throw new ApiError('unauthenticated', 'Autentikasi pengguna diperlukan.');
  }
  const actorSnap = await tx.get(`users/${auth.uid}`);
  if (!actorSnap.exists || !actorSnap.data) {
    throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
  }
  if (actorSnap.data.role !== 'aslab' || actorSnap.data.active === false) {
    throw new ApiError('permission-denied', 'Fitur ini hanya tersedia untuk Aslab aktif.');
  }
  return auth.uid;
}

function validateScheduleClassLabStudent(params: {
  scheduleDoc: FirestoreDocSnapshot;
  classDoc: FirestoreDocSnapshot;
  labDoc: FirestoreDocSnapshot;
  directoryDoc: FirestoreDocSnapshot;
  praktikanUserDoc: FirestoreDocSnapshot;
}): {
  scheduleData: FirestoreData;
  classData: FirestoreData;
  studentData: FirestoreData;
  classId: string;
  courseId: string;
  laboratoryId: string;
  assistantUid: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
  studentName: string;
  studentCode: string;
} {
  const { scheduleDoc, classDoc, labDoc, directoryDoc, praktikanUserDoc } = params;
  if (!scheduleDoc.exists || !scheduleDoc.data
    || !classDoc.exists || !classDoc.data
    || !labDoc.exists || !labDoc.data
    || !directoryDoc.exists || !directoryDoc.data
    || !praktikanUserDoc.exists || !praktikanUserDoc.data) {
    throw new ApiError(
      'failed-precondition',
      'Jadwal, kelas, laboratorium, atau identitas praktikan tidak tersedia.',
    );
  }
  const scheduleData = scheduleDoc.data;
  const classData = classDoc.data;
  const labData = labDoc.data;
  const studentData = directoryDoc.data;
  const praktikanUser = praktikanUserDoc.data;

  const classId = typeof scheduleData.classId === 'string' ? scheduleData.classId : '';
  const courseId = typeof scheduleData.courseId === 'string' ? scheduleData.courseId : '';
  const laboratoryId = typeof scheduleData.laboratoryId === 'string' ? scheduleData.laboratoryId : '';
  const assistantUid = typeof classData.assistantUid === 'string' ? classData.assistantUid : '';
  const semester = typeof classData.semester === 'number' && Number.isInteger(classData.semester)
    ? classData.semester
    : NaN;
  const semesterParity = classData.semesterParity;
  const studentName = typeof studentData.name === 'string' ? studentData.name : '';
  const studentCode = typeof studentData.studentCode === 'string' ? studentData.studentCode : '';

  if (!classId || !courseId || !laboratoryId
    || classData.courseId !== courseId
    || !assistantUid
    || scheduleData.assistantUid !== assistantUid
    || Number.isNaN(semester) || semester <= 0
    || (semesterParity !== 'ganjil' && semesterParity !== 'genap')
    || studentData.semester !== semester
    || studentData.semesterParity !== semesterParity
    || !studentName.trim()
    || !studentCode.trim()
    || praktikanUser.role !== 'praktikan'
    || labData.isActive === false
    || !Array.isArray(labData.courseIds)
    || !labData.courseIds.includes(courseId)) {
    throw new ApiError(
      'failed-precondition',
      'Praktikan atau jadwal tidak sesuai dengan kelas, mata kuliah, dan laboratorium.',
    );
  }

  return {
    scheduleData,
    classData,
    studentData,
    classId,
    courseId,
    laboratoryId,
    assistantUid,
    semester,
    semesterParity,
    studentName,
    studentCode,
  };
}

function findActiveOtherClassIds(params: {
  targetClassId: string;
  enrollments: FirestoreDocSnapshot[];
  scheduleEnrollments: FirestoreDocSnapshot[];
}): string[] {
  const { targetClassId, enrollments, scheduleEnrollments } = params;
  const activeScheduleClasses = new Set<string>();
  const classesWithAnyScheduleRecord = new Set<string>();

  for (const snap of scheduleEnrollments) {
    const data = snap.data;
    if (!data || typeof data.classId !== 'string') continue;
    classesWithAnyScheduleRecord.add(data.classId);
    if (data.active === true) {
      activeScheduleClasses.add(data.classId);
    }
  }

  const conflicting = new Set<string>();
  for (const classId of activeScheduleClasses) {
    if (classId !== targetClassId) conflicting.add(classId);
  }
  for (const snap of enrollments) {
    const data = snap.data;
    if (!data || typeof data.classId !== 'string') continue;
    if (data.classId === targetClassId) continue;
    if (data.active === false) continue;
    if (!classesWithAnyScheduleRecord.has(data.classId)) {
      conflicting.add(data.classId);
    }
  }

  return [...conflicting];
}

export async function handleAddStudentToSchedule(
  auth: SessionControlAuth | undefined,
  body: unknown,
  db: FirestoreClient,
): Promise<{
  ok: true;
  scheduleId: string;
  classId: string;
  praktikanUid: string;
  revision: number;
}> {
  const scheduleId = readRequiredId(body, 'scheduleId', 'Identitas jadwal');
  const praktikanUid = readRequiredId(body, 'praktikanUid', 'Identitas praktikan');

  return db.runTransaction(async (tx) => {
    await requireActiveAslab(tx, auth);

    const scheduleSnap = await tx.get(`schedules/${scheduleId}`);
    if (!scheduleSnap.exists || !scheduleSnap.data
      || typeof scheduleSnap.data.classId !== 'string'
      || typeof scheduleSnap.data.laboratoryId !== 'string') {
      throw new ApiError('not-found', 'Jadwal praktikum tidak ditemukan.');
    }

    const scheduleClassId = scheduleSnap.data.classId;
    const scheduleLabId = scheduleSnap.data.laboratoryId;

    const [
      classSnap,
      labSnap,
      directorySnap,
      praktikanUserSnap,
      enrollmentSnap,
      scheduleEnrollmentSnap,
      signalSnap,
      classSchedules,
      studentCourseEnrollments,
      studentCourseScheduleEnrollments,
    ] = await Promise.all([
      tx.get(`classes/${scheduleClassId}`),
      tx.get(`laboratories/${scheduleLabId}`),
      tx.get(`studentDirectory/${praktikanUid}`),
      tx.get(`users/${praktikanUid}`),
      tx.get(`enrollments/${scheduleClassId}_${praktikanUid}`),
      tx.get(`scheduleEnrollments/${scheduleId}_${praktikanUid}`),
      tx.get(`rosterSignals/${scheduleId}`),
      tx.query('schedules', [{ field: 'classId', op: '==', value: scheduleClassId }]),
      tx.query('enrollments', [{ field: 'praktikanId', op: '==', value: praktikanUid }]),
      tx.query('scheduleEnrollments', [{ field: 'praktikanId', op: '==', value: praktikanUid }]),
    ]);

    const validated = validateScheduleClassLabStudent({
      scheduleDoc: scheduleSnap,
      classDoc: classSnap,
      labDoc: labSnap,
      directoryDoc: directorySnap,
      praktikanUserDoc: praktikanUserSnap,
    });

    const sameCourseEnrollments = studentCourseEnrollments.filter((snap) => (
      snap.data?.courseId === validated.courseId && snap.data?.semester === validated.semester
    ));
    const sameCourseScheduleEnrollments = studentCourseScheduleEnrollments.filter((snap) => (
      snap.data?.courseId === validated.courseId && snap.data?.semester === validated.semester
    ));
    const conflictingClassIds = findActiveOtherClassIds({
      targetClassId: validated.classId,
      enrollments: sameCourseEnrollments,
      scheduleEnrollments: sameCourseScheduleEnrollments,
    });
    if (conflictingClassIds.length > 0) {
      throw new ApiError(
        'already-exists',
        'Praktikan sudah terdaftar pada kelas lain untuk mata kuliah dan semester yang sama.',
      );
    }

    const existingEnrollment = enrollmentSnap.exists ? enrollmentSnap.data : null;
    if (existingEnrollment && (
      existingEnrollment.classId !== validated.classId
      || existingEnrollment.praktikanId !== praktikanUid
      || existingEnrollment.courseId !== validated.courseId
    )) {
      throw new ApiError('failed-precondition', 'Data enrollment yang sudah ada tidak konsisten.');
    }

    if (scheduleEnrollmentSnap.exists && scheduleEnrollmentSnap.data?.active === true) {
      throw new ApiError('already-exists', 'Mahasiswa sudah terdaftar pada jadwal ini.');
    }

    const legacyScheduleIds = Array.isArray(existingEnrollment?.scheduleIds)
      ? existingEnrollment.scheduleIds.filter((item): item is string => typeof item === 'string')
      : [];
    const legacyEnrolled = Boolean(existingEnrollment)
      && existingEnrollment?.active !== false
      && (
        legacyScheduleIds.includes(scheduleId)
        || (
          existingEnrollment?.scheduleIds === undefined
          && classSchedules.length === 1
          && classSchedules[0]?.id === scheduleId
        )
      );
    if (!scheduleEnrollmentSnap.exists && legacyEnrolled) {
      throw new ApiError('already-exists', 'Mahasiswa sudah terdaftar pada jadwal ini.');
    }

    const now = FirestoreTimestamp.now();
    const nowIso = now.toIsoString();

    if (!enrollmentSnap.exists) {
      tx.set(`enrollments/${validated.classId}_${praktikanUid}`, {
        praktikanId: praktikanUid,
        praktikanName: validated.studentName,
        studentCode: validated.studentCode,
        classId: validated.classId,
        courseId: validated.courseId,
        semester: validated.semester,
        createdAt: nowIso,
      }, { createOnly: true });
    }

    tx.set(`scheduleEnrollments/${scheduleId}_${praktikanUid}`, {
      scheduleId,
      praktikanId: praktikanUid,
      classId: validated.classId,
      courseId: validated.courseId,
      laboratoryId: validated.laboratoryId,
      assistantUid: validated.assistantUid,
      semester: validated.semester,
      semesterParity: validated.semesterParity,
      active: true,
      createdAt: scheduleEnrollmentSnap.data?.createdAt ?? now,
      updatedAt: now,
    });

    const nextRevision = (typeof signalSnap.data?.revision === 'number' ? signalSnap.data.revision : 0) + 1;
    tx.set(`rosterSignals/${scheduleId}`, {
      scheduleId,
      classId: validated.classId,
      laboratoryId: validated.laboratoryId,
      updatedAt: now,
      revision: nextRevision,
    });

    return {
      ok: true,
      scheduleId,
      classId: validated.classId,
      praktikanUid,
      revision: nextRevision,
    };
  });
}

export async function handleRemoveStudentFromSchedule(
  auth: SessionControlAuth | undefined,
  body: unknown,
  db: FirestoreClient,
): Promise<{
  ok: true;
  scheduleId: string;
  classId: string;
  praktikanUid: string;
  revision: number;
}> {
  const scheduleId = readRequiredId(body, 'scheduleId', 'Identitas jadwal');
  const praktikanUid = readRequiredId(body, 'praktikanUid', 'Identitas praktikan');

  return db.runTransaction(async (tx) => {
    await requireActiveAslab(tx, auth);

    const scheduleSnap = await tx.get(`schedules/${scheduleId}`);
    if (!scheduleSnap.exists || !scheduleSnap.data
      || typeof scheduleSnap.data.classId !== 'string'
      || typeof scheduleSnap.data.courseId !== 'string'
      || typeof scheduleSnap.data.laboratoryId !== 'string') {
      throw new ApiError('not-found', 'Jadwal praktikum tidak ditemukan.');
    }

    const classId = scheduleSnap.data.classId;
    const courseId = scheduleSnap.data.courseId;
    const laboratoryId = scheduleSnap.data.laboratoryId;

    const [classSnap, enrollmentSnap, scheduleEnrollmentSnap, signalSnap, classSchedules] = await Promise.all([
      tx.get(`classes/${classId}`),
      tx.get(`enrollments/${classId}_${praktikanUid}`),
      tx.get(`scheduleEnrollments/${scheduleId}_${praktikanUid}`),
      tx.get(`rosterSignals/${scheduleId}`),
      tx.query('schedules', [{ field: 'classId', op: '==', value: classId }]),
    ]);

    if (!classSnap.exists || !classSnap.data || !enrollmentSnap.exists || !enrollmentSnap.data) {
      throw new ApiError('not-found', 'Jadwal atau enrollment tidak ditemukan.');
    }
    const classData = classSnap.data;
    if (classData.courseId !== courseId) {
      throw new ApiError('failed-precondition', 'Jadwal tidak lagi cocok dengan mata kuliah kelas.');
    }
    const assistantUid = typeof classData.assistantUid === 'string' ? classData.assistantUid : '';
    if (!assistantUid || scheduleSnap.data.assistantUid !== assistantUid) {
      throw new ApiError('failed-precondition', 'Kelas atau jadwal belum memiliki Asprak penanggung jawab yang valid.');
    }

    const record = enrollmentSnap.data;
    if (record.classId !== classId || record.praktikanId !== praktikanUid || record.courseId !== courseId) {
      throw new ApiError('failed-precondition', 'Data enrollment yang sudah ada tidak konsisten.');
    }

    const legacyScheduleIds = Array.isArray(record.scheduleIds)
      ? record.scheduleIds.filter((item): item is string => typeof item === 'string')
      : [];
    const legacyEnrolled = record.active !== false && (
      legacyScheduleIds.includes(scheduleId)
      || (record.scheduleIds === undefined && classSchedules.length === 1 && classSchedules[0]?.id === scheduleId)
    );
    if ((scheduleEnrollmentSnap.exists && scheduleEnrollmentSnap.data?.active !== true)
      || (!scheduleEnrollmentSnap.exists && !legacyEnrolled)) {
      throw new ApiError('failed-precondition', 'Mahasiswa tidak terdaftar pada jadwal ini.');
    }

    const now = FirestoreTimestamp.now();
    tx.set(`scheduleEnrollments/${scheduleId}_${praktikanUid}`, {
      scheduleId,
      praktikanId: praktikanUid,
      classId,
      courseId,
      laboratoryId,
      assistantUid,
      semester: classData.semester,
      semesterParity: classData.semesterParity,
      active: false,
      createdAt: scheduleEnrollmentSnap.data?.createdAt ?? record.createdAt ?? now,
      updatedAt: now,
    });

    const nextRevision = (typeof signalSnap.data?.revision === 'number' ? signalSnap.data.revision : 0) + 1;
    tx.set(`rosterSignals/${scheduleId}`, {
      scheduleId,
      classId,
      laboratoryId,
      updatedAt: now,
      revision: nextRevision,
    });

    return {
      ok: true,
      scheduleId,
      classId,
      praktikanUid,
      revision: nextRevision,
    };
  });
}

export async function handleTransferStudentSchedule(
  auth: SessionControlAuth | undefined,
  body: unknown,
  db: FirestoreClient,
): Promise<{
  ok: true;
  praktikanUid: string;
  fromClassId: string;
  toClassId: string;
  toScheduleId: string;
  deactivatedScheduleIds: string[];
  revision: number;
}> {
  const praktikanUid = readRequiredId(body, 'praktikanUid', 'Identitas praktikan');
  const toScheduleId = readRequiredId(body, 'toScheduleId', 'Identitas jadwal tujuan');
  const requestedFromClassId = readOptionalId(body, 'fromClassId', 'Identitas kelas asal');

  return db.runTransaction(async (tx) => {
    await requireActiveAslab(tx, auth);

    const toScheduleSnap = await tx.get(`schedules/${toScheduleId}`);
    if (!toScheduleSnap.exists || !toScheduleSnap.data
      || typeof toScheduleSnap.data.classId !== 'string'
      || typeof toScheduleSnap.data.laboratoryId !== 'string') {
      throw new ApiError('not-found', 'Jadwal tujuan tidak ditemukan.');
    }

    const toClassId = toScheduleSnap.data.classId;
    const toLabId = toScheduleSnap.data.laboratoryId;

    const [
      toClassSnap,
      toLabSnap,
      directorySnap,
      praktikanUserSnap,
      toEnrollmentSnap,
      toScheduleEnrollmentSnap,
      toSignalSnap,
      studentEnrollments,
      studentScheduleEnrollments,
    ] = await Promise.all([
      tx.get(`classes/${toClassId}`),
      tx.get(`laboratories/${toLabId}`),
      tx.get(`studentDirectory/${praktikanUid}`),
      tx.get(`users/${praktikanUid}`),
      tx.get(`enrollments/${toClassId}_${praktikanUid}`),
      tx.get(`scheduleEnrollments/${toScheduleId}_${praktikanUid}`),
      tx.get(`rosterSignals/${toScheduleId}`),
      tx.query('enrollments', [{ field: 'praktikanId', op: '==', value: praktikanUid }]),
      tx.query('scheduleEnrollments', [{ field: 'praktikanId', op: '==', value: praktikanUid }]),
    ]);

    const validated = validateScheduleClassLabStudent({
      scheduleDoc: toScheduleSnap,
      classDoc: toClassSnap,
      labDoc: toLabSnap,
      directoryDoc: directorySnap,
      praktikanUserDoc: praktikanUserSnap,
    });

    const sameCourseEnrollments = studentEnrollments.filter((snap) => (
      snap.data?.courseId === validated.courseId && snap.data?.semester === validated.semester
    ));
    const sameCourseScheduleEnrollments = studentScheduleEnrollments.filter((snap) => (
      snap.data?.courseId === validated.courseId && snap.data?.semester === validated.semester
    ));

    const activeOldClasses = findActiveOtherClassIds({
      targetClassId: toClassId,
      enrollments: sameCourseEnrollments,
      scheduleEnrollments: sameCourseScheduleEnrollments,
    });

    const fromClassId = requestedFromClassId ?? (activeOldClasses.length === 1 ? activeOldClasses[0] : '');
    if (!fromClassId || !activeOldClasses.includes(fromClassId)) {
      throw new ApiError('not-found', 'Enrollment kelas asal yang aktif tidak ditemukan.');
    }
    if (fromClassId === toClassId) {
      throw new ApiError('invalid-argument', 'Kelas asal dan kelas tujuan harus berbeda.');
    }

    const [fromClassSnap, fromSchedules] = await Promise.all([
      tx.get(`classes/${fromClassId}`),
      tx.query('schedules', [{ field: 'classId', op: '==', value: fromClassId }]),
    ]);
    if (!fromClassSnap.exists || !fromClassSnap.data
      || fromClassSnap.data.courseId !== validated.courseId
      || fromClassSnap.data.semester !== validated.semester) {
      throw new ApiError('failed-precondition', 'Kelas asal dan kelas tujuan harus memiliki mata kuliah dan semester yang sama.');
    }

    const oldScheduleSnapsToDeactivate = new Map<string, FirestoreData>();
    for (const schedSnap of sameCourseScheduleEnrollments) {
      if (schedSnap.data?.classId === fromClassId && schedSnap.data?.active === true
        && typeof schedSnap.data.scheduleId === 'string') {
        oldScheduleSnapsToDeactivate.set(schedSnap.data.scheduleId, schedSnap.data);
      }
    }
    // Jika kelas asal hanya punya enrollment legacy tanpa scheduleEnrollments, nonaktifkan jadwal kelas asal agar kelas lama tidak terdeteksi aktif.
    if (oldScheduleSnapsToDeactivate.size === 0) {
      for (const sched of fromSchedules) {
        if (sched.data) {
          oldScheduleSnapsToDeactivate.set(sched.id, {
            scheduleId: sched.id,
            classId: fromClassId,
            courseId: validated.courseId,
            laboratoryId: sched.data.laboratoryId,
            assistantUid: fromClassSnap.data.assistantUid,
            semester: validated.semester,
            semesterParity: fromClassSnap.data.semesterParity ?? validated.semesterParity,
          });
        }
      }
    }

    const oldSignalSnapshots = await Promise.all(
      [...oldScheduleSnapsToDeactivate.keys()].map((oldSchedId) => tx.get(`rosterSignals/${oldSchedId}`)),
    );
    const oldSignalByScheduleId = new Map<string, FirestoreDocSnapshot>();
    oldSignalSnapshots.forEach((snap, idx) => {
      const oldSchedId = [...oldScheduleSnapsToDeactivate.keys()][idx];
      if (oldSchedId) oldSignalByScheduleId.set(oldSchedId, snap);
    });

    const now = FirestoreTimestamp.now();
    const nowIso = now.toIsoString();

    for (const [oldSchedId, oldData] of oldScheduleSnapsToDeactivate.entries()) {
      tx.set(`scheduleEnrollments/${oldSchedId}_${praktikanUid}`, {
        scheduleId: oldSchedId,
        praktikanId: praktikanUid,
        classId: fromClassId,
        courseId: validated.courseId,
        laboratoryId: oldData.laboratoryId,
        assistantUid: oldData.assistantUid,
        semester: validated.semester,
        semesterParity: oldData.semesterParity ?? validated.semesterParity,
        active: false,
        createdAt: oldData.createdAt ?? now,
        updatedAt: now,
      });

      const oldSignal = oldSignalByScheduleId.get(oldSchedId);
      const oldRev = (typeof oldSignal?.data?.revision === 'number' ? oldSignal.data.revision : 0) + 1;
      if (typeof oldData.laboratoryId === 'string' && oldData.laboratoryId) {
        tx.set(`rosterSignals/${oldSchedId}`, {
          scheduleId: oldSchedId,
          classId: fromClassId,
          laboratoryId: oldData.laboratoryId,
          updatedAt: now,
          revision: oldRev,
        });
      }
    }

    if (!toEnrollmentSnap.exists) {
      tx.set(`enrollments/${toClassId}_${praktikanUid}`, {
        praktikanId: praktikanUid,
        praktikanName: validated.studentName,
        studentCode: validated.studentCode,
        classId: toClassId,
        courseId: validated.courseId,
        semester: validated.semester,
        createdAt: nowIso,
      }, { createOnly: true });
    }

    tx.set(`scheduleEnrollments/${toScheduleId}_${praktikanUid}`, {
      scheduleId: toScheduleId,
      praktikanId: praktikanUid,
      classId: toClassId,
      courseId: validated.courseId,
      laboratoryId: validated.laboratoryId,
      assistantUid: validated.assistantUid,
      semester: validated.semester,
      semesterParity: validated.semesterParity,
      active: true,
      createdAt: toScheduleEnrollmentSnap.data?.createdAt ?? now,
      updatedAt: now,
    });

    const nextRevision = (typeof toSignalSnap.data?.revision === 'number' ? toSignalSnap.data.revision : 0) + 1;
    tx.set(`rosterSignals/${toScheduleId}`, {
      scheduleId: toScheduleId,
      classId: toClassId,
      laboratoryId: validated.laboratoryId,
      updatedAt: now,
      revision: nextRevision,
    });

    return {
      ok: true,
      praktikanUid,
      fromClassId,
      toClassId,
      toScheduleId,
      deactivatedScheduleIds: [...oldScheduleSnapsToDeactivate.keys()],
      revision: nextRevision,
    };
  });
}

function timestampMillis(value: unknown): number | null {
  if (value instanceof FirestoreTimestamp) return value.toMillis();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function findLegacyScheduleId(
  session: FirestoreData,
  schedules: FirestoreDocSnapshot[],
): string | null {
  const startsAt = timestampMillis(session.startsAt);
  if (startsAt === null) return null;
  const local = new Date(startsAt + 7 * 60 * 60 * 1000);
  const dayOfWeek = local.getUTCDay();
  const startTime = `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
  const matches = schedules.filter(({ data }) => (
    data
    && data.dayOfWeek === dayOfWeek
    && data.startTime === startTime
    && data.courseId === session.courseId
    && (typeof session.laboratoryId !== 'string' || data.laboratoryId === session.laboratoryId)
  ));
  return matches.length === 1 ? matches[0].id : null;
}

export async function handleReadSessionRoster(
  auth: SessionControlAuth | undefined,
  body: unknown,
  db: FirestoreClient,
): Promise<{
  sessionId: string;
  classId: string;
  scheduleId: string | null;
  roster: {
    enrollmentId: string;
    praktikanId: string;
    praktikanName: string;
    name: string;
    studentCode: string;
    classId: string;
    scheduleId: string;
  }[];
  requiresManualReview: boolean;
  reason?: string;
}> {
  if (!auth?.uid) {
    throw new ApiError('unauthenticated', 'Autentikasi pengguna diperlukan.');
  }
  const sessionId = readRequiredId(body, 'sessionId', 'Identitas sesi');
  const requestedClassId = readOptionalId(body, 'classId', 'Identitas kelas');
  const requestedScheduleId = readOptionalId(body, 'scheduleId', 'Identitas jadwal');

  return db.runTransaction(async (tx) => {
    const [profileSnap, sessionSnap] = await Promise.all([
      tx.get(`users/${auth.uid}`),
      tx.get(`sessions/${sessionId}`),
    ]);
    if (!profileSnap.exists || !profileSnap.data || profileSnap.data.active === false) {
      throw new ApiError('permission-denied', 'Profil pengguna tidak aktif atau tidak tersedia.');
    }
    if (!sessionSnap.exists || !sessionSnap.data) {
      throw new ApiError('not-found', 'Sesi praktikum tidak ditemukan.');
    }

    const actor = createActor(auth.uid, profileSnap.data, auth.claims);
    if (!actor || actor.role === 'praktikan') {
      throw new ApiError('permission-denied', 'Role ini tidak berwenang membaca roster sesi.');
    }
    const session = sessionSnap.data;
    if (actor.role !== 'aslab' && !(await canManageSessionInTransaction(tx, actor, session))) {
      throw new ApiError('permission-denied', 'Anda tidak berwenang membaca roster sesi ini.');
    }

    if (typeof session.classId !== 'string' || typeof session.courseId !== 'string') {
      throw new ApiError('failed-precondition', 'Sesi tidak memiliki relasi kelas dan mata kuliah yang valid.');
    }
    if (requestedClassId && requestedClassId !== session.classId) {
      throw new ApiError('invalid-argument', 'Kelas sesi tidak cocok dengan parameter permintaan.');
    }

    const schedules = await tx.query('schedules', [{ field: 'classId', op: '==', value: session.classId }]);
    const targetScheduleId = typeof session.scheduleId === 'string' && session.scheduleId
      ? session.scheduleId
      : findLegacyScheduleId(session, schedules);

    if (!targetScheduleId) {
      return {
        sessionId,
        classId: session.classId,
        scheduleId: null,
        roster: [],
        requiresManualReview: true,
        reason: 'Jadwal sesi legacy tidak dapat ditentukan secara unik.',
      };
    }
    if (requestedScheduleId && requestedScheduleId !== targetScheduleId) {
      throw new ApiError('invalid-argument', 'Jadwal sesi tidak cocok dengan parameter permintaan.');
    }

    const targetSchedule = schedules.find((item) => item.id === targetScheduleId);
    if (!targetSchedule?.data
      || targetSchedule.data.courseId !== session.courseId
      || targetSchedule.data.classId !== session.classId) {
      throw new ApiError('failed-precondition', 'Jadwal sesi tidak cocok dengan kelas dan mata kuliah.');
    }

    const [classSnap, scheduleEnrollmentSnaps, enrollmentSnaps] = await Promise.all([
      tx.get(`classes/${session.classId}`),
      tx.query('scheduleEnrollments', [
        { field: 'scheduleId', op: '==', value: targetScheduleId },
        { field: 'classId', op: '==', value: session.classId },
      ]),
      tx.query('enrollments', [{ field: 'classId', op: '==', value: session.classId }]),
    ]);

    if (!classSnap.exists || !classSnap.data || classSnap.data.courseId !== session.courseId) {
      throw new ApiError('failed-precondition', 'Kelas sesi tidak cocok dengan mata kuliah.');
    }

    const scheduleEnrollmentByUid = new Map<string, FirestoreData>();
    for (const item of scheduleEnrollmentSnaps) {
      const data = item.data;
      if (data
        && data.scheduleId === targetScheduleId
        && data.classId === session.classId
        && data.courseId === session.courseId
        && data.laboratoryId === targetSchedule.data.laboratoryId
        && typeof data.praktikanId === 'string') {
        scheduleEnrollmentByUid.set(data.praktikanId, data);
      }
    }

    let requiresManualReview = false;
    const legacyRows: { id: string; data: FirestoreData }[] = [];
    for (const item of enrollmentSnaps) {
      const data = item.data;
      if (!data || data.active === false || typeof data.praktikanId !== 'string') continue;
      if (scheduleEnrollmentByUid.has(data.praktikanId)) continue;
      if (Array.isArray(data.scheduleIds)) {
        if (data.scheduleIds.includes(targetScheduleId)) {
          legacyRows.push({ id: item.id, data });
        }
        continue;
      }
      if (schedules.length === 1 && schedules[0].id === targetScheduleId) {
        legacyRows.push({ id: item.id, data });
        continue;
      }
      requiresManualReview = true;
    }

    const scheduleRows: { id: string; data: FirestoreData }[] = [...scheduleEnrollmentByUid.entries()]
      .filter(([, data]) => data.active === true)
      .map(([praktikanId, data]) => ({
        id: `${session.classId}_${praktikanId}`,
        data: { ...data, praktikanId } as FirestoreData,
      }));

    const roster = await Promise.all([...scheduleRows, ...legacyRows].map(async ({ id, data }) => {
      const praktikanId = String(data.praktikanId);
      let directory: FirestoreData | null = null;
      if (typeof data.praktikanName !== 'string' || typeof data.studentCode !== 'string') {
        const dirSnap = await tx.get(`studentDirectory/${praktikanId}`);
        if (dirSnap.exists) directory = dirSnap.data;
      }
      const name = typeof data.praktikanName === 'string' && data.praktikanName.trim()
        ? data.praktikanName.trim()
        : typeof directory?.name === 'string' ? directory.name : 'Praktikan';
      const studentCode = typeof data.studentCode === 'string' && data.studentCode.trim()
        ? data.studentCode.trim()
        : typeof directory?.studentCode === 'string' ? directory.studentCode : '';
      return {
        enrollmentId: id,
        praktikanId,
        praktikanName: name,
        name,
        studentCode,
        classId: session.classId as string,
        scheduleId: targetScheduleId,
      };
    }));

    return {
      sessionId,
      classId: session.classId,
      scheduleId: targetScheduleId,
      roster: roster.sort((a, b) => a.praktikanName.localeCompare(b.praktikanName, 'id')),
      requiresManualReview,
      ...(requiresManualReview ? { reason: 'Enrollment legacy tanpa relasi jadwal perlu dipetakan manual.' } : {}),
    };
  });
}
