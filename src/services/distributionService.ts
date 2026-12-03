import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  where,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore';

import { auth, db } from '../lib/firebase';
import {
  COLLECTIONS,
  MAX_ASPRAK_PER_CLASS,
  type AsprakAssignment,
} from '../types/praktikum';
import {
  ENROLLMENTS_COLLECTION,
  mapEnrollment,
  type EnrollmentRecord,
} from './enrollmentService';

export type AsprakAssignmentFilter = {
  classId?: string;
  uid?: string;
};

export type AsprakAssignmentListener = (records: AsprakAssignment[]) => void;
export type ClassMembershipErrorHandler = (message: string) => void;

export type BatchMutationSummary = {
  succeeded: number;
  failed: { key: string; reason: string }[];
};

function trim(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
    : [];
}

function toIso(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function resolveAssignmentClassId(id: string, data: DocumentData): string {
  const direct = trim(data.classId);
  if (direct) return direct;
  const fromList = isStringArray(data.classIds);
  if (fromList.length > 0) return fromList[0];
  const splitIndex = id.indexOf('_');
  return splitIndex > 0 ? id.slice(0, splitIndex) : '';
}

export function mapAsprakAssignment(id: string, data: DocumentData): AsprakAssignment {
  const classId = resolveAssignmentClassId(id, data);
  const classIds = isStringArray(data.classIds);
  return {
    id,
    uid: trim(data.uid),
    classId,
    classIds: classIds.length > 0 ? classIds : (classId ? [classId] : []),
    scheduleIds: isStringArray(data.scheduleIds),
    active: data.active !== false,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function describeClassMembershipError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code.includes('permission-denied')) {
    return 'Akses pengelolaan anggota kelas ditolak. Periksa hak akses akun Aslab dan Firestore Rules.';
  }
  if (code.includes('unavailable') || code.includes('network-request-failed')) {
    return 'Data anggota kelas tidak dapat dimuat karena koneksi bermasalah.';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return 'Operasi anggota kelas gagal diproses. Coba lagi.';
}

function requireAuthenticatedAslab(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Aslab tidak tersedia. Masuk kembali terlebih dahulu.');
  return user.uid;
}

async function assertActorIsActiveAslab(
  transaction: Transaction,
  uid: string,
  database: Firestore = db,
): Promise<void> {
  const actorSnapshot = await transaction.get(doc(database, 'users', uid));
  if (actorSnapshot.data()?.role !== 'aslab' || actorSnapshot.data()?.active === false) {
    throw new Error('Fitur ini hanya tersedia untuk Aslab aktif.');
  }
}

export function subscribeToAllClassEnrollments(
  onData: (records: EnrollmentRecord[]) => void,
  onError?: ClassMembershipErrorHandler,
  database: Firestore = db,
): Unsubscribe {
  return onSnapshot(
    collection(database, ENROLLMENTS_COLLECTION),
    (snapshot) => {
      const records = snapshot.docs
        .filter((document) => document.data().active !== false)
        .map((document) => mapEnrollment(document.id, document.data()))
        .sort((a, b) => {
          const byClass = a.classId.localeCompare(b.classId);
          return byClass !== 0 ? byClass : a.praktikanName.localeCompare(b.praktikanName, 'id');
        });
      onData(records);
    },
    (error) => onError?.(describeClassMembershipError(error)),
  );
}

export function subscribeToAsprakAssignments(
  filter: AsprakAssignmentFilter,
  onData: AsprakAssignmentListener,
  onError?: ClassMembershipErrorHandler,
  database: Firestore = db,
): Unsubscribe {
  const classId = filter.classId?.trim() ?? '';
  const uid = filter.uid?.trim() ?? '';
  const constraints: QueryConstraint[] = [];

  if (classId) constraints.push(where('classId', '==', classId));
  if (uid) constraints.push(where('uid', '==', uid));

  const targetQuery = constraints.length > 0
    ? query(collection(database, COLLECTIONS.asprakAssignments), ...constraints)
    : collection(database, COLLECTIONS.asprakAssignments);

  return onSnapshot(
    targetQuery,
    (snapshot) => {
      const records = snapshot.docs
        .map((document) => mapAsprakAssignment(document.id, document.data()))
        .sort((a, b) => a.classId.localeCompare(b.classId) || a.uid.localeCompare(b.uid));
      onData(records);
    },
    (error) => onError?.(describeClassMembershipError(error)),
  );
}

export async function enrollPraktikanToClass(args: {
  classId: string;
  praktikanUid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const classId = args.classId.trim();
  const praktikanUid = args.praktikanUid.trim();
  if (!classId || !praktikanUid) {
    throw new Error('Kelas dan identitas praktikan wajib dipilih.');
  }

  const enrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${classId}_${praktikanUid}`);
  const classRef = doc(db, COLLECTIONS.classes, classId);
  const directoryRef = doc(db, COLLECTIONS.studentDirectory, praktikanUid);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const [classSnapshot, directorySnapshot, existingSnapshot] = await Promise.all([
      transaction.get(classRef),
      transaction.get(directoryRef),
      transaction.get(enrollmentRef),
    ]);

    if (!classSnapshot.exists()) {
      throw new Error('Data kelas tidak ditemukan.');
    }
    if (!directorySnapshot.exists()) {
      throw new Error('Identitas praktikan belum tersedia di direktori mahasiswa.');
    }
    if (existingSnapshot.exists() && existingSnapshot.data().active !== false) {
      throw new Error('Praktikan sudah terdaftar di kelas ini.');
    }

    const classData = classSnapshot.data();
    const studentData = directorySnapshot.data();
    const name = trim(studentData.name);
    const studentCode = trim(studentData.studentCode);
    const courseId = trim(classData.courseId);
    const classSemester = classData.semester;
    const studentSemester = studentData.semester;

    if (!courseId || typeof classSemester !== 'number' || classSemester < 1) {
      throw new Error('Data mata kuliah atau semester kelas belum valid.');
    }
    if (!name || !studentCode || typeof studentSemester !== 'number') {
      throw new Error('Data direktori mahasiswa tidak lengkap.');
    }
    if (studentSemester !== classSemester || studentData.semesterParity !== classData.semesterParity) {
      throw new Error(
        `Semester praktikan (${studentSemester}) tidak sesuai dengan semester kelas (${classSemester}).`,
      );
    }

    transaction.set(enrollmentRef, {
      praktikanId: praktikanUid,
      praktikanName: name,
      studentCode,
      classId,
      courseId,
      semester: studentSemester,
      createdAt: new Date().toISOString(),
    });
  });
}

export async function enrollMultiplePraktikansToClass(args: {
  classId: string;
  praktikanUids: string[];
}): Promise<BatchMutationSummary> {
  const uniqueUids = [...new Set(args.praktikanUids.map((uid) => uid.trim()).filter(Boolean))];
  const failed: BatchMutationSummary['failed'] = [];
  let succeeded = 0;

  for (const uid of uniqueUids) {
    try {
      await enrollPraktikanToClass({ classId: args.classId, praktikanUid: uid });
      succeeded += 1;
    } catch (error) {
      failed.push({ key: uid, reason: describeClassMembershipError(error) });
    }
  }

  return { succeeded, failed };
}

export async function removePraktikanFromClass(args: {
  classId: string;
  praktikanUid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const classId = args.classId.trim();
  const praktikanUid = args.praktikanUid.trim();
  const enrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${classId}_${praktikanUid}`);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const existing = await transaction.get(enrollmentRef);
    if (!existing.exists()) {
      throw new Error('Enrollment praktikan ini sudah tidak ditemukan di kelas tersebut.');
    }
    transaction.delete(enrollmentRef);
  });
}

export async function transferPraktikanBetweenClasses(args: {
  praktikanUid: string;
  fromClassId: string;
  toClassId: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const praktikanUid = args.praktikanUid.trim();
  const fromClassId = args.fromClassId.trim();
  const toClassId = args.toClassId.trim();

  if (!fromClassId || !toClassId || !praktikanUid) {
    throw new Error('Kelas asal, kelas tujuan, dan praktikan wajib dipilih.');
  }
  if (fromClassId === toClassId) {
    throw new Error('Kelas asal dan kelas tujuan tidak boleh sama.');
  }

  const fromEnrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${fromClassId}_${praktikanUid}`);
  const toEnrollmentRef = doc(db, ENROLLMENTS_COLLECTION, `${toClassId}_${praktikanUid}`);
  const fromClassRef = doc(db, COLLECTIONS.classes, fromClassId);
  const toClassRef = doc(db, COLLECTIONS.classes, toClassId);
  const directoryRef = doc(db, COLLECTIONS.studentDirectory, praktikanUid);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const [fromClassSnap, toClassSnap, directorySnap, fromEnrollSnap, toEnrollSnap] =
      await Promise.all([
        transaction.get(fromClassRef),
        transaction.get(toClassRef),
        transaction.get(directoryRef),
        transaction.get(fromEnrollmentRef),
        transaction.get(toEnrollmentRef),
      ]);

    if (!fromClassSnap.exists() || !toClassSnap.exists()) {
      throw new Error('Kelas asal atau kelas tujuan tidak ditemukan.');
    }
    if (!directorySnap.exists()) {
      throw new Error('Identitas praktikan tidak ditemukan di direktori mahasiswa.');
    }
    if (!fromEnrollSnap.exists() || fromEnrollSnap.data().active === false) {
      throw new Error('Praktikan tidak terdaftar aktif di kelas asal.');
    }
    if (toEnrollSnap.exists() && toEnrollSnap.data().active !== false) {
      throw new Error('Praktikan sudah terdaftar di kelas tujuan.');
    }

    const fromClass = fromClassSnap.data();
    const toClass = toClassSnap.data();
    const student = directorySnap.data();

    if (fromClass.courseId !== toClass.courseId) {
      throw new Error('Transfer praktikan hanya dapat dilakukan antar-kelas pada mata kuliah yang sama.');
    }
    if (student.semester !== toClass.semester || student.semesterParity !== toClass.semesterParity) {
      throw new Error('Semester praktikan tidak sesuai dengan kelas tujuan.');
    }

    transaction.delete(fromEnrollmentRef);
    transaction.set(toEnrollmentRef, {
      praktikanId: praktikanUid,
      praktikanName: trim(student.name),
      studentCode: trim(student.studentCode),
      classId: toClassId,
      courseId: trim(toClass.courseId),
      semester: student.semester,
      createdAt: new Date().toISOString(),
    });
  });
}

export async function transferMultiplePraktikansBetweenClasses(args: {
  praktikanUids: string[];
  fromClassId: string;
  toClassId: string;
}): Promise<BatchMutationSummary> {
  const uniqueUids = [...new Set(args.praktikanUids.map((uid) => uid.trim()).filter(Boolean))];
  const failed: BatchMutationSummary['failed'] = [];
  let succeeded = 0;

  for (const uid of uniqueUids) {
    try {
      await transferPraktikanBetweenClasses({
        praktikanUid: uid,
        fromClassId: args.fromClassId,
        toClassId: args.toClassId,
      });
      succeeded += 1;
    } catch (error) {
      failed.push({ key: uid, reason: describeClassMembershipError(error) });
    }
  }

  return { succeeded, failed };
}

type ScheduleTimeSlot = {
  dayOfWeek?: unknown;
  startTime?: unknown;
  endTime?: unknown;
};

function clockToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function schedulesOverlap(a: ScheduleTimeSlot, b: ScheduleTimeSlot): boolean {
  if (typeof a.dayOfWeek !== 'number' || typeof b.dayOfWeek !== 'number') return false;
  if (a.dayOfWeek !== b.dayOfWeek) return false;
  const startA = clockToMinutes(a.startTime);
  const endA = clockToMinutes(a.endTime);
  const startB = clockToMinutes(b.startTime);
  const endB = clockToMinutes(b.endTime);
  if (startA === null || endA === null || startB === null || endB === null) return false;
  return startA < endB && startB < endA;
}

async function assertNoAsprakScheduleConflict(args: {
  uid: string;
  targetClassId: string;
  excludeClassId?: string;
}): Promise<void> {
  const { uid, targetClassId, excludeClassId } = args;
  const [asprakAssignmentsSnap, targetSchedulesSnap] = await Promise.all([
    getDocs(query(collection(db, COLLECTIONS.asprakAssignments), where('uid', '==', uid))),
    getDocs(query(collection(db, COLLECTIONS.schedules), where('classId', '==', targetClassId))),
  ]);

  const targetSchedules = targetSchedulesSnap.docs.map((item) => item.data());
  if (targetSchedules.length === 0) return;

  const otherClassIds = new Set<string>();
  asprakAssignmentsSnap.docs.forEach((item) => {
    const mapped = mapAsprakAssignment(item.id, item.data());
    if (!mapped.active) return;
    for (const assignedClassId of mapped.classIds) {
      if (assignedClassId && assignedClassId !== targetClassId && assignedClassId !== excludeClassId) {
        otherClassIds.add(assignedClassId);
      }
    }
  });
  if (otherClassIds.size === 0) return;

  const otherScheduleSnaps = await Promise.all(
    [...otherClassIds].map((otherClassId) =>
      getDocs(query(collection(db, COLLECTIONS.schedules), where('classId', '==', otherClassId))),
    ),
  );

  for (const snap of otherScheduleSnaps) {
    for (const docSnap of snap.docs) {
      const otherSchedule = docSnap.data();
      if (targetSchedules.some((targetSchedule) => schedulesOverlap(targetSchedule, otherSchedule))) {
        throw new Error(
          'Asprak sudah mengampu kelas lain pada hari dan jam yang sama.',
        );
      }
    }
  }
}

async function fetchExistingAssignmentIdsForClass(classId: string): Promise<string[]> {
  const assignmentsSnapshot = await getDocs(
    query(collection(db, COLLECTIONS.asprakAssignments), where('classId', '==', classId)),
  );
  return assignmentsSnapshot.docs.map((item) => item.id);
}

export async function assignAsprakToClass(args: {
  classId: string;
  uid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const classId = args.classId.trim();
  const uid = args.uid.trim();
  if (!classId || !uid) {
    throw new Error('Kelas dan akun Asprak wajib dipilih.');
  }

  await assertNoAsprakScheduleConflict({ uid, targetClassId: classId });

  const existingDocIds = await fetchExistingAssignmentIdsForClass(classId);
  const targetId = `${classId}_${uid}`;
  const targetRef = doc(db, COLLECTIONS.asprakAssignments, targetId);
  const siblingIds = existingDocIds.filter((docId) => docId !== targetId);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const classRef = doc(db, COLLECTIONS.classes, classId);
    const [classSnap, targetSnap, ...siblingSnaps] = await Promise.all([
      transaction.get(classRef),
      transaction.get(targetRef),
      ...siblingIds.map((docId) => transaction.get(doc(db, COLLECTIONS.asprakAssignments, docId))),
    ]);

    if (!classSnap.exists()) {
      throw new Error('Data kelas tidak ditemukan.');
    }
    if (targetSnap.exists() && targetSnap.data().active !== false) {
      throw new Error('Asprak sudah ditugaskan pada kelas ini.');
    }

    const activeSiblingCount = siblingSnaps.filter(
      (snap) => snap.exists() && snap.data().active !== false,
    ).length;
    if (activeSiblingCount >= MAX_ASPRAK_PER_CLASS) {
      throw new Error(
        `Kelas ini sudah penuh (maksimal ${MAX_ASPRAK_PER_CLASS} Asprak aktif per kelas).`,
      );
    }

    const now = new Date().toISOString();
    transaction.set(targetRef, {
      uid,
      classId,
      classIds: [classId],
      scheduleIds: [],
      active: true,
      createdAt: targetSnap.exists() ? toIso(targetSnap.data().createdAt) || now : now,
      updatedAt: now,
    });
  });
}

export async function assignMultipleAspraksToClass(args: {
  classId: string;
  uids: string[];
}): Promise<BatchMutationSummary> {
  const uniqueUids = [...new Set(args.uids.map((uid) => uid.trim()).filter(Boolean))];
  if (uniqueUids.length > MAX_ASPRAK_PER_CLASS) {
    throw new Error(`Maksimal ${MAX_ASPRAK_PER_CLASS} Asprak dapat ditugaskan dalam satu kelas.`);
  }

  const failed: BatchMutationSummary['failed'] = [];
  let succeeded = 0;

  for (const uid of uniqueUids) {
    try {
      await assignAsprakToClass({ classId: args.classId, uid });
      succeeded += 1;
    } catch (error) {
      failed.push({ key: uid, reason: describeClassMembershipError(error) });
    }
  }

  return { succeeded, failed };
}

export async function removeAsprakFromClass(args: {
  classId: string;
  uid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const classId = args.classId.trim();
  const uid = args.uid.trim();
  const reference = doc(db, COLLECTIONS.asprakAssignments, `${classId}_${uid}`);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists() || snapshot.data().active === false) {
      throw new Error('Penugasan Asprak pada kelas ini sudah tidak aktif.');
    }

    const current = snapshot.data();
    const now = new Date().toISOString();
    transaction.set(reference, {
      uid: trim(current.uid) || uid,
      classId,
      classIds: [classId],
      scheduleIds: isStringArray(current.scheduleIds),
      active: false,
      createdAt: toIso(current.createdAt) || now,
      updatedAt: now,
    });
  });
}

export async function transferAsprakBetweenClasses(args: {
  uid: string;
  fromClassId: string;
  toClassId: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();
  const uid = args.uid.trim();
  const fromClassId = args.fromClassId.trim();
  const toClassId = args.toClassId.trim();

  if (!uid || !fromClassId || !toClassId) {
    throw new Error('Asprak, kelas asal, dan kelas tujuan wajib dipilih.');
  }
  if (fromClassId === toClassId) {
    throw new Error('Kelas asal dan kelas tujuan tidak boleh sama.');
  }

  await assertNoAsprakScheduleConflict({
    uid,
    targetClassId: toClassId,
    excludeClassId: fromClassId,
  });

  const existingDocIds = await fetchExistingAssignmentIdsForClass(toClassId);
  const fromRef = doc(db, COLLECTIONS.asprakAssignments, `${fromClassId}_${uid}`);
  const toId = `${toClassId}_${uid}`;
  const toRef = doc(db, COLLECTIONS.asprakAssignments, toId);
  const siblingIds = existingDocIds.filter((docId) => docId !== toId);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const [fromClassSnap, toClassSnap, fromSnap, toSnap, ...siblingSnaps] = await Promise.all([
      transaction.get(doc(db, COLLECTIONS.classes, fromClassId)),
      transaction.get(doc(db, COLLECTIONS.classes, toClassId)),
      transaction.get(fromRef),
      transaction.get(toRef),
      ...siblingIds.map((docId) => transaction.get(doc(db, COLLECTIONS.asprakAssignments, docId))),
    ]);

    if (!fromClassSnap.exists() || !toClassSnap.exists()) {
      throw new Error('Kelas asal atau kelas tujuan tidak ditemukan.');
    }
    if (fromClassSnap.data().courseId !== toClassSnap.data().courseId) {
      throw new Error('Transfer Asprak hanya dapat dilakukan antar-kelas pada mata kuliah yang sama.');
    }
    if (!fromSnap.exists() || fromSnap.data().active === false) {
      throw new Error('Asprak tidak aktif pada kelas asal.');
    }
    if (toSnap.exists() && toSnap.data().active !== false) {
      throw new Error('Asprak sudah ditugaskan pada kelas tujuan.');
    }

    const activeSiblingCount = siblingSnaps.filter(
      (snap) => snap.exists() && snap.data().active !== false,
    ).length;
    if (activeSiblingCount >= MAX_ASPRAK_PER_CLASS) {
      throw new Error(
        `Kelas tujuan sudah penuh (maksimal ${MAX_ASPRAK_PER_CLASS} Asprak aktif per kelas).`,
      );
    }

    const fromData = fromSnap.data();
    const now = new Date().toISOString();
    transaction.set(fromRef, {
      uid,
      classId: fromClassId,
      classIds: [fromClassId],
      scheduleIds: [],
      active: false,
      createdAt: toIso(fromData.createdAt) || now,
      updatedAt: now,
    });
    transaction.set(toRef, {
      uid,
      classId: toClassId,
      classIds: [toClassId],
      scheduleIds: [],
      active: true,
      createdAt: toSnap.exists() ? toIso(toSnap.data().createdAt) || now : now,
      updatedAt: now,
    });
  });
}

export async function transferMultipleAspraksBetweenClasses(args: {
  uids: string[];
  fromClassId: string;
  toClassId: string;
}): Promise<BatchMutationSummary> {
  const uniqueUids = [...new Set(args.uids.map((uid) => uid.trim()).filter(Boolean))];
  if (uniqueUids.length > MAX_ASPRAK_PER_CLASS) {
    throw new Error(`Maksimal ${MAX_ASPRAK_PER_CLASS} Asprak dapat dipindahkan ke satu kelas.`);
  }

  const failed: BatchMutationSummary['failed'] = [];
  let succeeded = 0;

  for (const uid of uniqueUids) {
    try {
      await transferAsprakBetweenClasses({
        uid,
        fromClassId: args.fromClassId,
        toClassId: args.toClassId,
      });
      succeeded += 1;
    } catch (error) {
      failed.push({ key: uid, reason: describeClassMembershipError(error) });
    }
  }

  return { succeeded, failed };
}
