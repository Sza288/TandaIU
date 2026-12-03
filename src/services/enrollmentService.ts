import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';

import { auth, db } from '../lib/firebase';
import type { Semester } from '../types';

export const ENROLLMENTS_COLLECTION = 'enrollments';
export const SCHEDULE_ENROLLMENTS_COLLECTION = 'scheduleEnrollments';

export type EnrollmentRecord = {
  id: string;
  praktikanId: string;
  praktikanName: string;
  studentCode: string;
  classId: string;
  courseId: string;
  semester: Semester;
  createdAt: string;
};

export type EnrollmentFilter = {
  praktikanId?: string;
  classId?: string;
};

export type EnrollmentListener = (records: EnrollmentRecord[]) => void;
export type EnrollmentErrorHandler = (message: string) => void;

export type StudentDirectoryRecord = {
  uid: string;
  name: string;
  studentCode: string;
  semester: Semester;
  semesterParity: 'ganjil' | 'genap';
};

export function subscribeToStudentDirectory(
  parity: 'ganjil' | 'genap',
  onData: (students: StudentDirectoryRecord[]) => void,
  onError?: EnrollmentErrorHandler,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'studentDirectory'), where('semesterParity', '==', parity)),
    (snapshot) => {
      const records = snapshot.docs.flatMap((item) => {
        const data = item.data();
        const semester = parseSemester(data.semester);
        const name = typeof data.name === 'string' ? data.name.trim() : '';
        const studentCode = typeof data.studentCode === 'string' ? data.studentCode.trim() : '';
        if (!semester || !name || !studentCode) return [];
        return [{ uid: item.id, name, studentCode, semester, semesterParity: parity }];
      });
      onData(records.sort((a, b) => a.name.localeCompare(b.name, 'id')));
    },
    (error) => onError?.(describeEnrollmentListenerError(error)),
  );
}

export function subscribeToMyStudentDirectory(
  uid: string,
  onData: (student: StudentDirectoryRecord | null) => void,
  onError?: EnrollmentErrorHandler,
): Unsubscribe {
  const trimmedUid = uid.trim();
  if (!trimmedUid) {
    onData(null);
    return () => undefined;
  }

  return onSnapshot(
    doc(db, 'studentDirectory', trimmedUid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const data = snapshot.data();
      const semester = parseSemester(data.semester);
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      const studentCode = typeof data.studentCode === 'string' ? data.studentCode.trim() : '';
      if (!semester || !name || !studentCode) {
        onData(null);
        return;
      }
      onData({
        uid: snapshot.id,
        name,
        studentCode,
        semester,
        semesterParity: data.semesterParity === 'ganjil' ? 'ganjil' : 'genap',
      });
    },
    (error) => onError?.(describeEnrollmentListenerError(error)),
  );
}

export async function createEnrollment(
  student: StudentDirectoryRecord,
  classId: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Asprak tidak tersedia.');
  const token = await user.getIdTokenResult();
  const parity = token.claims.assistantSemesterParity;
  if (parity !== 'ganjil' && parity !== 'genap') {
    throw new Error('Penugasan semester akun Asprak belum dikonfigurasi.');
  }

  const reference = doc(db, ENROLLMENTS_COLLECTION, `${classId}_${student.uid}`);
  await runTransaction(db, async (transaction) => {
    const classRef = doc(db, 'classes', classId);
    const directoryRef = doc(db, 'studentDirectory', student.uid);
    const [classSnapshot, directorySnapshot] = await Promise.all([
      transaction.get(classRef),
      transaction.get(directoryRef),
    ]);
    if (!classSnapshot.exists() || !directorySnapshot.exists()) {
      throw new Error('Data kelas atau identitas mahasiswa belum tersedia.');
    }
    const classData = classSnapshot.data();
    const directory = directorySnapshot.data();
    if (classData.assistantUid !== user.uid || classData.semesterParity !== parity) {
      throw new Error('Kelas berada di luar kewenangan semester akun ini.');
    }
    if (directory.semester !== classData.semester || directory.semesterParity !== parity
      || student.semester !== directory.semester || student.studentCode !== directory.studentCode) {
      throw new Error('Semester atau identitas mahasiswa tidak cocok dengan data resmi.');
    }
    transaction.set(reference, {
      praktikanId: student.uid,
      praktikanName: directory.name,
      studentCode: directory.studentCode,
      classId,
      courseId: classData.courseId,
      semester: directory.semester,
      createdAt: new Date().toISOString(),
    });
  });
}

export async function deleteEnrollment(
  praktikanId: string,
  classId: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Asprak tidak tersedia.');
  const token = await user.getIdTokenResult();
  const parity = token.claims.assistantSemesterParity;
  if (parity !== 'ganjil' && parity !== 'genap') {
    throw new Error('Penugasan semester akun Asprak belum dikonfigurasi.');
  }

  const reference = doc(db, ENROLLMENTS_COLLECTION, `${classId}_${praktikanId}`);
  await runTransaction(db, async (transaction) => {
    const [classSnapshot, enrollmentSnapshot] = await Promise.all([
      transaction.get(doc(db, 'classes', classId)),
      transaction.get(reference),
    ]);
    if (!classSnapshot.exists()) {
      throw new Error('Data kelas belum tersedia.');
    }
    const classData = classSnapshot.data();
    if (classData.assistantUid !== user.uid || classData.semesterParity !== parity) {
      throw new Error('Kelas berada di luar kewenangan semester akun ini.');
    }
    if (!enrollmentSnapshot.exists()) {
      throw new Error('Pendaftaran mahasiswa ini sudah tidak ada.');
    }
    transaction.delete(reference);
  });
}

function toSemester(value: unknown): Semester {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 1;
}

function parseSemester(value: unknown): Semester | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

export function mapEnrollment(id: string, data: DocumentData): EnrollmentRecord {
  return {
    id,
    praktikanId: String(data.praktikanId ?? '').trim(),
    praktikanName: String(data.praktikanName ?? 'Praktikan').trim() || 'Praktikan',
    studentCode: String(data.studentCode ?? '').trim(),
    classId: String(data.classId ?? '').trim(),
    courseId: String(data.courseId ?? '').trim(),
    semester: toSemester(data.semester),
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
  };
}

export function describeEnrollmentListenerError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code.includes('permission-denied')) {
    return 'Akses data pendaftaran praktikum ditolak. Firestore Rules belum mengizinkan pembacaan enrollment untuk akun ini.';
  }
  if (code.includes('unavailable') || code.includes('network-request-failed')) {
    return 'Data pendaftaran praktikum tidak dapat dimuat karena koneksi bermasalah.';
  }
  return 'Data pendaftaran praktikum tidak dapat dimuat. Coba lagi.';
}

export function subscribeToEnrollments(
  filter: EnrollmentFilter,
  onData: EnrollmentListener,
  onError?: EnrollmentErrorHandler,
  database: Firestore = db,
): Unsubscribe {
  const praktikanId = filter.praktikanId?.trim() ?? '';
  const classId = filter.classId?.trim() ?? '';
  const constraints: QueryConstraint[] = [];

  if (praktikanId) {
    constraints.push(where('praktikanId', '==', praktikanId));
  }
  if (classId) {
    constraints.push(where('classId', '==', classId));
  }

  if (constraints.length === 0) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    query(collection(database, ENROLLMENTS_COLLECTION), ...constraints),
    (snapshot) => {
      const records = snapshot.docs
        .map((document) => mapEnrollment(document.id, document.data()))
        .sort((a, b) => {
          const byClass = a.classId.localeCompare(b.classId);
          return byClass !== 0 ? byClass : a.praktikanName.localeCompare(b.praktikanName);
        });
      onData(records);
    },
    (error) => onError?.(describeEnrollmentListenerError(error)),
  );
}

export function getEnrolledClassIds(records: readonly EnrollmentRecord[]): Set<string> {
  return new Set(records.map((record) => record.classId).filter(Boolean));
}

export type RosterSignal = {
  scheduleId: string;
  classId: string;
  laboratoryId: string;
  updatedAt?: unknown;
  revision: number;
};

export type SessionRosterEntry = {
  enrollmentId: string;
  praktikanId: string;
  praktikanName: string;
  name: string;
  studentCode: string;
  classId: string;
  scheduleId?: string;
};

export type SessionEnrollmentRoster = {
  sessionId: string;
  classId: string;
  scheduleId: string | null;
  roster: SessionRosterEntry[];
  requiresManualReview: boolean;
  reason?: string;
};

export interface EnrollmentReader {
  readSessionRoster(sessionId: string): Promise<SessionEnrollmentRoster>;
}

export type ScheduleEnrollmentMutationInput = {
  praktikanUid: string;
  scheduleId: string;
};

export type ScheduleEnrollmentRecord = {
  id: string;
  scheduleId: string;
  praktikanId: string;
  classId: string;
  courseId: string;
  laboratoryId: string;
  assistantUid: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
  active: boolean;
};

export type SubscribeScheduleRosterParams = {
  sessionId: string;
  scheduleId?: string;
  classId: string;
};

export type SubscribeScheduleRosterDeps = {
  database?: Firestore;
  readRoster?: (payload: {
    sessionId: string;
    classId?: string;
    scheduleId?: string;
  }) => Promise<SessionEnrollmentRoster>;
};

function timestampMillis(value: unknown): number | null {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value
    && typeof value.toDate === 'function') {
    const parsed = value.toDate().getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function findLegacyScheduleId(
  session: DocumentData,
  schedules: { id: string; data: DocumentData }[],
): string | null {
  const startsAt = timestampMillis(session.startsAt);
  if (startsAt === null) return null;
  const local = new Date(startsAt + 7 * 60 * 60 * 1000);
  const dayOfWeek = local.getUTCDay();
  const startTime = `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
  const matches = schedules.filter(({ data }) => data.dayOfWeek === dayOfWeek
    && data.startTime === startTime
    && data.courseId === session.courseId
    && (typeof session.laboratoryId !== 'string'
      || data.laboratoryId === session.laboratoryId));
  return matches.length === 1 ? matches[0].id : null;
}

async function readSessionRosterFromFirestore(
  { sessionId, classId: requestedClassId, scheduleId: requestedScheduleId }: {
    sessionId: string;
    classId?: string;
    scheduleId?: string;
  },
  database = db,
): Promise<SessionEnrollmentRoster> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi pengguna tidak tersedia.');
  const [profile, sessionSnapshot] = await Promise.all([
    getDoc(doc(database, 'users', user.uid)),
    getDoc(doc(database, 'sessions', sessionId)),
  ]);
  if (!profile.exists() || profile.data().active === false) {
    throw new Error('Profil pengguna tidak aktif atau tidak tersedia.');
  }
  if (!sessionSnapshot.exists()) throw new Error('Sesi praktikum tidak ditemukan.');
  const role = profile.data().role;
  const session = sessionSnapshot.data();
  if (role === 'asprak' || role === 'asisten' || role === 'assistant') {
    if (session.assistantUid !== user.uid) throw new Error('Anda tidak berwenang membaca roster sesi ini.');
  } else if (role !== 'aslab') {
    throw new Error('Role ini tidak berwenang membaca roster sesi.');
  }
  if (typeof session.classId !== 'string' || typeof session.courseId !== 'string') {
    throw new Error('Sesi tidak memiliki relasi kelas dan mata kuliah yang valid.');
  }
  if (requestedClassId && requestedClassId !== session.classId) {
    throw new Error('Kelas sesi tidak cocok dengan parameter permintaan.');
  }

  const assistantRole = role === 'asprak' || role === 'asisten' || role === 'assistant';
  const scheduleConstraints = [where('classId', '==', session.classId)];
  if (assistantRole) {
    if (typeof session.semesterParity !== 'string') {
      throw new Error('Sesi Asprak tidak memiliki semesterParity untuk memvalidasi scope.');
    }
    scheduleConstraints.push(
      where('assistantUid', '==', user.uid),
      where('semesterParity', '==', session.semesterParity),
    );
  }
  const scheduleSnapshot = await getDocs(query(
    collection(database, 'schedules'),
    ...scheduleConstraints,
  ));
  const schedules = scheduleSnapshot.docs.map((item) => ({ id: item.id, data: item.data() }));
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
    throw new Error('Jadwal sesi tidak cocok dengan parameter permintaan.');
  }
  const targetSchedule = schedules.find((item) => item.id === targetScheduleId);
  if (!targetSchedule || targetSchedule.data.courseId !== session.courseId
    || targetSchedule.data.classId !== session.classId) {
    throw new Error('Jadwal sesi tidak cocok dengan kelas dan mata kuliah.');
  }

  const classSnapshot = await getDoc(doc(database, 'classes', session.classId));
  if (!classSnapshot.exists() || classSnapshot.data().courseId !== session.courseId) {
    throw new Error('Kelas sesi tidak cocok dengan mata kuliah.');
  }
  const scheduleEnrollmentConstraints = [
    where('scheduleId', '==', targetScheduleId),
    where('classId', '==', session.classId),
  ];
  if (assistantRole) scheduleEnrollmentConstraints.push(where('assistantUid', '==', user.uid));
  const [scheduleEnrollmentSnapshot, enrollmentSnapshot] = await Promise.all([
    getDocs(query(
      collection(database, SCHEDULE_ENROLLMENTS_COLLECTION),
      ...scheduleEnrollmentConstraints,
    )),
    assistantRole ? Promise.resolve(null) : getDocs(query(
      collection(database, ENROLLMENTS_COLLECTION),
      where('classId', '==', session.classId),
    )),
  ]);
  const scheduleEnrollmentByUid = new Map<string, DocumentData>();
  scheduleEnrollmentSnapshot.docs.forEach((item) => {
    const data = item.data();
    if (data.scheduleId === targetScheduleId
      && data.classId === session.classId
      && data.courseId === session.courseId
      && data.laboratoryId === targetSchedule.data.laboratoryId
      && typeof data.praktikanId === 'string') {
      scheduleEnrollmentByUid.set(data.praktikanId, data);
    }
  });
  const requiresManualReview = false;
  const legacyRows = enrollmentSnapshot?.docs.flatMap((item) => {
    const data = item.data();
    if (data.active === false || typeof data.praktikanId !== 'string') return [];
    if (scheduleEnrollmentByUid.has(data.praktikanId)) return [];
    if (Array.isArray(data.scheduleIds)) {
      return data.scheduleIds.includes(targetScheduleId) ? [{ item, data, legacy: true }] : [];
    }
    return [{ item, data, legacy: true }];
  }) ?? [];
  const scheduleRows: { item: { id: string }; data: DocumentData; legacy: boolean }[] = [...scheduleEnrollmentByUid.entries()]
    .filter(([, data]) => data.active === true)
    .map(([praktikanId, data]) => ({
      item: { id: `${session.classId}_${praktikanId}` },
      data: { ...data, praktikanId } as DocumentData,
      legacy: false,
    }));
  const roster = await Promise.all([...scheduleRows, ...legacyRows].map(async ({ item, data }) => {
    let directory: DocumentData | undefined;
    if (typeof data.praktikanName !== 'string' || typeof data.studentCode !== 'string') {
      const directorySnapshot = await getDoc(doc(database, 'studentDirectory', data.praktikanId));
      if (directorySnapshot.exists()) directory = directorySnapshot.data();
    }
    const name = typeof data.praktikanName === 'string' && data.praktikanName.trim()
      ? data.praktikanName.trim()
      : typeof directory?.name === 'string' ? directory.name : 'Praktikan';
    const studentCode = typeof data.studentCode === 'string' && data.studentCode.trim()
      ? data.studentCode.trim()
      : typeof directory?.studentCode === 'string' ? directory.studentCode : '';
    return {
      enrollmentId: item.id,
      praktikanId: data.praktikanId as string,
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
}

function requireAuthenticatedAslab(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Aslab tidak tersedia.');
  return user.uid;
}

async function resolveAslabSchedule(scheduleId: string) {
  const scheduleSnapshot = await getDoc(doc(db, 'schedules', scheduleId));
  if (!scheduleSnapshot.exists()) throw new Error('Jadwal praktikum tidak ditemukan.');
  const schedule = scheduleSnapshot.data();
  if (typeof schedule.classId !== 'string' || typeof schedule.courseId !== 'string'
    || typeof schedule.laboratoryId !== 'string') {
    throw new Error('Jadwal belum memiliki kelas, mata kuliah, atau laboratorium yang valid.');
  }
  const classSchedules = await getDocs(query(
    collection(db, 'schedules'),
    where('classId', '==', schedule.classId),
  ));
  return { scheduleSnapshot, schedule, classSchedules };
}

export async function addStudentToSchedule({
  praktikanUid,
  scheduleId,
}: ScheduleEnrollmentMutationInput): Promise<void> {
  const uid = requireAuthenticatedAslab();
  const { schedule } = await resolveAslabSchedule(scheduleId);
  const enrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${schedule.classId}_${praktikanUid}`);
  const scheduleEnrollmentRef = doc(
    db,
    SCHEDULE_ENROLLMENTS_COLLECTION,
    `${scheduleId}_${praktikanUid}`,
  );
  await runTransaction(db, async (transaction) => {
    const scheduleRef = doc(db, 'schedules', scheduleId);
    const classRef = doc(db, 'classes', schedule.classId);
    const laboratoryRef = doc(db, 'laboratories', schedule.laboratoryId);
    const directoryRef = doc(db, 'studentDirectory', praktikanUid);
    const signalRef = doc(db, 'rosterSignals', scheduleId);
    const [actor, scheduleDoc, classDoc, laboratory, directory, enrollment, scheduleEnrollment, signal] = await Promise.all([
      transaction.get(doc(db, 'users', uid)),
      transaction.get(scheduleRef),
      transaction.get(classRef),
      transaction.get(laboratoryRef),
      transaction.get(directoryRef),
      transaction.get(enrollmentRef),
      transaction.get(scheduleEnrollmentRef),
      transaction.get(signalRef),
    ]);
    if (actor.data()?.role !== 'aslab' || actor.data()?.active === false) {
      throw new Error('Fitur ini hanya tersedia untuk Aslab aktif.');
    }
    if (!scheduleDoc.exists() || !classDoc.exists() || !laboratory.exists() || !directory.exists()) {
      throw new Error('Jadwal, kelas, laboratorium, atau identitas praktikan tidak tersedia.');
    }
    const currentSchedule = scheduleDoc.data();
    const classData = classDoc.data();
    const labData = laboratory.data();
    const student = directory.data();
    if (currentSchedule.classId !== schedule.classId
      || currentSchedule.courseId !== schedule.courseId
      || currentSchedule.laboratoryId !== schedule.laboratoryId
      || classData.courseId !== schedule.courseId
      || typeof classData.assistantUid !== 'string' || !classData.assistantUid
      || classData.semester !== student.semester
      || classData.semesterParity !== student.semesterParity
      || typeof student.name !== 'string' || !student.name.trim()
      || typeof student.studentCode !== 'string' || !student.studentCode.trim()
      || labData.isActive === false
      || !Array.isArray(labData.courseIds)
      || !labData.courseIds.includes(schedule.courseId)) {
      throw new Error('Praktikan atau jadwal tidak sesuai dengan kelas, mata kuliah, dan laboratorium.');
    }

    const existing = enrollment.data();
    if (existing && (existing.classId !== schedule.classId
      || existing.praktikanId !== praktikanUid
      || existing.courseId !== schedule.courseId)) {
      throw new Error('Data enrollment yang sudah ada tidak konsisten.');
    }
    if (scheduleEnrollment.exists() && scheduleEnrollment.data().active === true) {
      throw new Error('Mahasiswa sudah terdaftar pada jadwal ini.');
    }
    if (existing?.active !== false
      && Array.isArray(existing?.scheduleIds)
      && existing.scheduleIds.includes(scheduleId)) {
      throw new Error('Mahasiswa sudah terdaftar pada jadwal ini.');
    }
    transaction.set(enrollmentRef, {
      praktikanId: praktikanUid,
      praktikanName: student.name.trim(),
      studentCode: student.studentCode.trim(),
      classId: schedule.classId,
      courseId: schedule.courseId,
      semester: student.semester,
      semesterParity: student.semesterParity,
      active: true,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.set(scheduleEnrollmentRef, {
      scheduleId,
      praktikanId: praktikanUid,
      classId: schedule.classId,
      courseId: schedule.courseId,
      laboratoryId: schedule.laboratoryId,
      assistantUid: classData.assistantUid,
      semester: student.semester,
      semesterParity: student.semesterParity,
      active: true,
      createdAt: scheduleEnrollment.data()?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.set(signalRef, {
      scheduleId,
      classId: schedule.classId,
      laboratoryId: schedule.laboratoryId,
      updatedAt: serverTimestamp(),
      revision: (typeof signal.data()?.revision === 'number' ? signal.data()?.revision : 0) + 1,
    });
  });
}

export async function removeStudentFromSchedule({
  praktikanUid,
  scheduleId,
}: ScheduleEnrollmentMutationInput): Promise<void> {
  const uid = requireAuthenticatedAslab();
  const { schedule, classSchedules } = await resolveAslabSchedule(scheduleId);
  const enrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${schedule.classId}_${praktikanUid}`);
  const scheduleEnrollmentRef = doc(
    db,
    SCHEDULE_ENROLLMENTS_COLLECTION,
    `${scheduleId}_${praktikanUid}`,
  );
  await runTransaction(db, async (transaction) => {
    const [actor, currentSchedule, classSnapshot, enrollment, scheduleEnrollment, signal] = await Promise.all([
      transaction.get(doc(db, 'users', uid)),
      transaction.get(doc(db, 'schedules', scheduleId)),
      transaction.get(doc(db, 'classes', schedule.classId)),
      transaction.get(enrollmentRef),
      transaction.get(scheduleEnrollmentRef),
      transaction.get(doc(db, 'rosterSignals', scheduleId)),
    ]);
    if (actor.data()?.role !== 'aslab' || actor.data()?.active === false) {
      throw new Error('Fitur ini hanya tersedia untuk Aslab aktif.');
    }
    if (!currentSchedule.exists() || !classSnapshot.exists() || !enrollment.exists()) {
      throw new Error('Jadwal atau enrollment tidak ditemukan.');
    }
    if (classSnapshot.data().courseId !== schedule.courseId) {
      throw new Error('Jadwal tidak lagi cocok dengan mata kuliah kelas.');
    }
    if (typeof classSnapshot.data().assistantUid !== 'string' || !classSnapshot.data().assistantUid) {
      throw new Error('Kelas belum memiliki Asprak penanggung jawab yang valid.');
    }
    const record = enrollment.data();
    if (record.classId !== schedule.classId || record.praktikanId !== praktikanUid
      || record.courseId !== schedule.courseId) {
      throw new Error('Data enrollment yang sudah ada tidak konsisten.');
    }
    const legacyScheduleIds = Array.isArray(record.scheduleIds)
      ? record.scheduleIds.filter((item): item is string => typeof item === 'string')
      : [];
    const legacyEnrolled = record.active !== false
      && (legacyScheduleIds.includes(scheduleId)
        || (record.scheduleIds === undefined
          && classSchedules.size === 1
          && classSchedules.docs[0]?.id === scheduleId));
    if ((scheduleEnrollment.exists() && scheduleEnrollment.data().active !== true)
      || (!scheduleEnrollment.exists() && !legacyEnrolled)) {
      throw new Error('Mahasiswa tidak terdaftar pada jadwal ini.');
    }
    transaction.set(scheduleEnrollmentRef, {
      scheduleId,
      praktikanId: praktikanUid,
      classId: schedule.classId,
      courseId: schedule.courseId,
      laboratoryId: schedule.laboratoryId,
      assistantUid: classSnapshot.data().assistantUid,
      semester: classSnapshot.data().semester,
      semesterParity: classSnapshot.data().semesterParity,
      active: false,
      createdAt: scheduleEnrollment.data()?.createdAt ?? record.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.set(doc(db, 'rosterSignals', scheduleId), {
      scheduleId,
      classId: schedule.classId,
      laboratoryId: schedule.laboratoryId,
      updatedAt: serverTimestamp(),
      revision: (typeof signal.data()?.revision === 'number' ? signal.data()?.revision : 0) + 1,
    });
  });
}

export const firestoreEnrollmentReader: EnrollmentReader = {
  async readSessionRoster(sessionId) {
    return readSessionRosterFromFirestore({ sessionId });
  },
};

/**
 * Subscribe to the authorized roster for a practicum session using a signal-first workflow.
 * Attaches a scoped listener to `rosterSignals/{scheduleId}` before fetching via
 * `readSessionEnrollmentRoster` so enrollment additions/withdrawals are never missed.
 */
export function subscribeToScheduleRoster(
  { sessionId, scheduleId: explicitScheduleId, classId }: SubscribeScheduleRosterParams,
  onData: (roster: SessionEnrollmentRoster) => void,
  onError?: EnrollmentErrorHandler,
  deps?: SubscribeScheduleRosterDeps,
): Unsubscribe {
  const trimmedSessionId = sessionId.trim();
  const trimmedClassId = classId.trim();
  const initialScheduleId = explicitScheduleId?.trim() || null;
  if (!trimmedSessionId || !trimmedClassId) {
    onError?.('Parameter sesi dan kelas wajib diisi untuk membaca roster.');
    return () => undefined;
  }

  const database = deps?.database ?? db;
  const readRoster = deps?.readRoster
    ?? (async (payload: { sessionId: string; classId?: string; scheduleId?: string }) => {
      return readSessionRosterFromFirestore(payload, database);
    });

  let disposed = false;
  let fetchCounter = 0;
  let unsubscribeSignal: Unsubscribe = () => undefined;

  const executeFetch = async (targetScheduleId: string | null): Promise<SessionEnrollmentRoster | null> => {
    const requestId = ++fetchCounter;
    try {
      const payload = targetScheduleId
        ? { sessionId: trimmedSessionId, classId: trimmedClassId, scheduleId: targetScheduleId }
        : { sessionId: trimmedSessionId, classId: trimmedClassId };
      const data = await readRoster(payload);
      if (disposed || requestId !== fetchCounter) return null;
      return data;
    } catch (error) {
      if (!disposed && requestId === fetchCounter) {
        onError?.(describeEnrollmentListenerError(error));
      }
      return null;
    }
  };

  const attachSignalListener = (
    targetScheduleId: string,
    options: { fetchOnFirstSnapshot: boolean; initialRevision?: number | null },
  ) => {
    if (disposed) return;
    let firstSnapshot = true;
    let lastRevision: number | null = options.initialRevision ?? null;

    unsubscribeSignal = onSnapshot(
      doc(database, 'rosterSignals', targetScheduleId),
      (snapshot) => {
        if (disposed) return;
        const rawRevision = snapshot.exists() ? snapshot.data()?.revision : null;
        const revision = typeof rawRevision === 'number' ? rawRevision : null;

        if (firstSnapshot) {
          firstSnapshot = false;
          lastRevision = revision;
          if (options.fetchOnFirstSnapshot || snapshot.exists()) {
            void executeFetch(targetScheduleId).then((roster) => {
              if (roster && !disposed) onData(roster);
            });
          }
          return;
        }

        if (revision !== null && revision !== lastRevision) {
          lastRevision = revision;
          void executeFetch(targetScheduleId).then((roster) => {
            if (roster && !disposed) onData(roster);
          });
        }
      },
      (error) => {
        if (!disposed) {
          onError?.(describeEnrollmentListenerError(error));
        }
      },
    );
  };

  if (initialScheduleId) {
    attachSignalListener(initialScheduleId, { fetchOnFirstSnapshot: true });
  } else {
    void executeFetch(null).then((initialRoster) => {
      if (!initialRoster || disposed) return;
      if (initialRoster.scheduleId) {
        attachSignalListener(initialRoster.scheduleId, { fetchOnFirstSnapshot: false });
      }
      if (!disposed) {
        onData(initialRoster);
      }
    });
  }

  return () => {
    disposed = true;
    unsubscribeSignal();
  };
}
