
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { diagnoseFirestoreRead } from '../utils/firestoreDiagnostics';
import { getAllLaboratories } from './laboratoryService';
import {
  addStudentToSchedule as addStudentToScheduleEnrollment,
  removeStudentFromSchedule,
  firestoreEnrollmentReader,
  SCHEDULE_ENROLLMENTS_COLLECTION,
  subscribeToScheduleRoster,
  type EnrollmentReader,
  type RosterSignal,
  type ScheduleEnrollmentMutationInput,
  type SessionEnrollmentRoster,
  type SessionRosterEntry,
  type SubscribeScheduleRosterParams,
} from './enrollmentService';

type AslabLaboratory = Awaited<ReturnType<typeof getAllLaboratories>>[number];

export {
  firestoreEnrollmentReader,
  subscribeToScheduleRoster,
  type EnrollmentReader,
  type RosterSignal,
  type ScheduleEnrollmentMutationInput,
  type SessionEnrollmentRoster,
  type SessionRosterEntry,
  type SubscribeScheduleRosterParams,
};

export type AslabScheduleSummary = {
  id: string;
  classId: string;
  courseId: string;
  className: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
  laboratoryId: string;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  laboratoryName?: string;
};

export type AslabClassLabel = {
  id: string;
  className: string;
};

export type AslabCourse = {
  id: string;
  name: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
};

export type AslabStudent = {
  uid: string;
  name: string;
  studentCode: string;
};

export type AslabEnrollment = {
  id: string;
  praktikanId: string;
  name: string;
  studentCode: string;
  active: boolean;
  enrolled: boolean;
};

export type EnrollmentSetup = {
  schedule: AslabScheduleSummary;
  students: AslabStudent[];
  enrollments: AslabEnrollment[];
};

export async function addStudentToSchedule(
  scheduleId: string,
  praktikanId: string,
): Promise<void> {
  await addStudentToScheduleEnrollment({ praktikanUid: praktikanId, scheduleId });
}

export async function withdrawStudentFromSchedule(
  scheduleId: string,
  praktikanId: string,
): Promise<void> {
  await removeStudentFromSchedule({ praktikanUid: praktikanId, scheduleId });
}

export interface PraktikanDirectoryReader {
  readForSchedule(scheduleId: string): Promise<EnrollmentSetup>;
}

export const aslabPraktikanDirectoryReader: PraktikanDirectoryReader = {
  async readForSchedule(scheduleId) {
    const scheduleSnapshot = await getDoc(doc(db, 'schedules', scheduleId));
    if (!scheduleSnapshot.exists()) throw new Error('Jadwal praktikum tidak ditemukan.');

    const scheduleData = scheduleSnapshot.data();

    if (
      typeof scheduleData.classId !== 'string'
      || typeof scheduleData.courseId !== 'string'
      || typeof scheduleData.laboratoryId !== 'string'
    ) {
      throw new Error('Jadwal belum memiliki relasi kelas, mata kuliah, atau laboratorium.');
    }

    const laboratorySnapshot = await getDoc(doc(db, 'laboratories', scheduleData.laboratoryId));
    if (!laboratorySnapshot.exists()) throw new Error('Laboratorium jadwal tidak ditemukan.');

    const laboratory = laboratorySnapshot.data();

    if (
      laboratory.isActive === false
      || !Array.isArray(laboratory.courseIds)
      || !laboratory.courseIds.includes(scheduleData.courseId)
    ) {
      throw new Error('Laboratorium jadwal tidak aktif atau tidak terkait dengan mata kuliah.');
    }

    const classSnapshot = await getDoc(doc(db, 'classes', scheduleData.classId));

    if (!classSnapshot.exists() || classSnapshot.data().courseId !== scheduleData.courseId) {
      throw new Error('Jadwal tidak terhubung ke kelas dan mata kuliah yang sama.');
    }

    const classData = classSnapshot.data();
    const parity = classData.semesterParity;

    if (parity !== 'ganjil' && parity !== 'genap') {
      throw new Error('Semester kelas tidak valid untuk enrollment.');
    }

    const [
      directorySnapshot,
      enrollmentSnapshot,
      scheduleEnrollmentSnapshot,
      schedulesSnapshot,
    ] = await Promise.all([
      getDocs(query(collection(db, 'studentDirectory'), where('semesterParity', '==', parity))),
      getDocs(query(collection(db, 'enrollments'), where('classId', '==', scheduleData.classId))),
      getDocs(query(
        collection(db, SCHEDULE_ENROLLMENTS_COLLECTION),
        where('scheduleId', '==', scheduleId),
      )),
      getDocs(query(collection(db, 'schedules'), where('classId', '==', scheduleData.classId))),
    ]);

    const students = directorySnapshot.docs.flatMap((student) => {
      const value = student.data();

      if (
        value.semester !== classData.semester
        || typeof value.name !== 'string'
        || !value.name.trim()
        || typeof value.studentCode !== 'string'
        || !value.studentCode.trim()
      ) {
        return [];
      }

      return [{
        uid: student.id,
        name: value.name.trim(),
        studentCode: value.studentCode.trim(),
      }];
    });

    const directoryByUid = new Map(
      directorySnapshot.docs.map((student) => [student.id, student.data()]),
    );

    const scheduleEnrollmentByUid = new Map(
      scheduleEnrollmentSnapshot.docs
        .filter((enrollment) => (
          enrollment.data().classId === scheduleData.classId
          && enrollment.data().courseId === scheduleData.courseId
          && enrollment.data().laboratoryId === scheduleData.laboratoryId
        ))
        .map((enrollment) => [
          String(enrollment.data().praktikanId),
          enrollment.data(),
        ]),
    );

    const enrollments = enrollmentSnapshot.docs.map((enrollment) => {
      const value = enrollment.data();

      const scheduleIds = Array.isArray(value.scheduleIds)
        ? value.scheduleIds.filter((item): item is string => typeof item === 'string')
        : [];

      const praktikanId = String(value.praktikanId ?? '');
      const scheduleEnrollment = scheduleEnrollmentByUid.get(praktikanId);

      const legacyEnrolled = value.active !== false
        && (
          scheduleIds.includes(scheduleId)
          || (
            value.scheduleIds === undefined
            && schedulesSnapshot.docs.length === 1
            && schedulesSnapshot.docs[0].id === scheduleId
          )
        );

      const directory = directoryByUid.get(praktikanId);

      return {
        id: enrollment.id,
        praktikanId,
        name: directory?.name ?? value.praktikanName ?? 'Praktikan',
        studentCode: directory?.studentCode ?? value.studentCode ?? '',
        active: scheduleEnrollment
          ? scheduleEnrollment.active === true
          : value.active !== false,
        enrolled: scheduleEnrollment
          ? scheduleEnrollment.active === true
          : legacyEnrolled,
      };
    });

    const knownEnrollmentUids = new Set(
      enrollments.map((enrollment) => enrollment.praktikanId),
    );

    scheduleEnrollmentSnapshot.docs.forEach((scheduleEnrollment) => {
      const value = scheduleEnrollment.data();
      const praktikanId = String(value.praktikanId ?? '');

      if (
        !praktikanId
        || knownEnrollmentUids.has(praktikanId)
        || value.classId !== scheduleData.classId
        || value.courseId !== scheduleData.courseId
        || value.laboratoryId !== scheduleData.laboratoryId
      ) {
        return;
      }

      const directory = directoryByUid.get(praktikanId);

      enrollments.push({
        id: `${scheduleData.classId}_${praktikanId}`,
        praktikanId,
        name: directory?.name ?? 'Praktikan',
        studentCode: directory?.studentCode ?? '',
        active: value.active === true,
        enrolled: value.active === true,
      });
    });

    return {
      schedule: {
        id: scheduleId,
        classId: scheduleData.classId,
        courseId: scheduleData.courseId,
        className: String(classData.className ?? ''),
        semester: Number(classData.semester),
        semesterParity: parity,
        laboratoryId: scheduleData.laboratoryId,
        dayOfWeek: typeof scheduleData.dayOfWeek === 'number'
          ? scheduleData.dayOfWeek
          : undefined,
        startTime: typeof scheduleData.startTime === 'string'
          ? scheduleData.startTime
          : undefined,
        endTime: typeof scheduleData.endTime === 'string'
          ? scheduleData.endTime
          : undefined,
        laboratoryName: typeof laboratory.name === 'string'
          ? laboratory.name.trim()
          : undefined,
      },
      students,
      enrollments,
    };
  },
};

export async function getAslabClasses(): Promise<AslabClassLabel[]> {
  const snapshot = await diagnoseFirestoreRead(
    'aslab-enrollment-class-labels',
    'classes',
    'getDocs',
    () => getDocs(collection(db, 'classes')),
  );

  return snapshot.docs.map((classDocument: QueryDocumentSnapshot<DocumentData>) => {
    const data = classDocument.data();

    return {
      id: classDocument.id,
      className: typeof data.className === 'string' ? data.className.trim() : '',
    };
  });
}

export async function getAslabCourseCatalog(): Promise<AslabCourse[]> {
  const snapshot = await diagnoseFirestoreRead(
    'aslab-course-catalog',
    'courseCatalog',
    'getDocs',
    () => getDocs(collection(db, 'courseCatalog')),
  );

  return snapshot.docs.flatMap((course: QueryDocumentSnapshot<DocumentData>) => {
    const data = course.data();
    const semesterParity = data.semesterParity;

    if (
      typeof data.name !== 'string'
      || !data.name.trim()
      || !Number.isSafeInteger(data.semester)
      || data.semester < 1
      || (semesterParity !== 'ganjil' && semesterParity !== 'genap')
    ) {
      return [];
    }

    return [{
      id: course.id,
      name: data.name.trim(),
      semester: data.semester as number,
      semesterParity,
    }];
  }).sort(
    (a: AslabCourse, b: AslabCourse) => (
      a.semester - b.semester || a.name.localeCompare(b.name, 'id')
    ),
  );
}

export async function getAslabDashboardStats(courseId?: string) {
  const laboratories = (await diagnoseFirestoreRead(
    'aslab-dashboard-stats',
    'laboratories',
    'getDocs',
    () => getAllLaboratories(),
  )).filter(
    (laboratory: AslabLaboratory) => (
      !courseId || laboratory.courseIds.includes(courseId)
    ),
  );

  if (laboratories.length === 0) {
    return { laboratoryCount: 0, studentCount: 0 };
  }

  const scheduleSnapshots: QuerySnapshot<DocumentData>[] = await Promise.all(
    laboratories.map((laboratory: AslabLaboratory) => (
      diagnoseFirestoreRead(
        'aslab-dashboard-stats',
        'schedules',
        'getDocs where laboratoryId',
        () => getDocs(query(
          collection(db, 'schedules'),
          where('laboratoryId', '==', laboratory.id),
        )),
      )
    )),
  );

  const schedulesByClass = new Map<string, {
    id: string;
    classId: string;
    courseId: string;
    laboratoryId: string;
  }[]>();

  scheduleSnapshots.forEach((snapshot: QuerySnapshot<DocumentData>) => {
    snapshot.docs.forEach((schedule) => {
      const data = schedule.data();

      if (
        typeof data.classId !== 'string'
        || typeof data.courseId !== 'string'
        || typeof data.laboratoryId !== 'string'
        || (courseId && data.courseId !== courseId)
      ) {
        return;
      }

      const records = schedulesByClass.get(data.classId) ?? [];

      records.push({
        id: schedule.id,
        classId: data.classId,
        courseId: data.courseId,
        laboratoryId: data.laboratoryId,
      });

      schedulesByClass.set(data.classId, records);
    });
  });

  const schedules = [...schedulesByClass.values()].flat();

  const [enrollmentSnapshots, scheduleEnrollmentSnapshots] = await Promise.all([
    Promise.all([...schedulesByClass.keys()].map((classId) => (
      diagnoseFirestoreRead(
        'aslab-dashboard-stats',
        'enrollments',
        'getDocs where classId',
        () => getDocs(query(
          collection(db, 'enrollments'),
          where('classId', '==', classId),
        )),
      )
    ))),

    Promise.all(schedules.map((schedule) => (
      diagnoseFirestoreRead(
        'aslab-dashboard-stats',
        SCHEDULE_ENROLLMENTS_COLLECTION,
        'getDocs where scheduleId',
        () => getDocs(query(
          collection(db, SCHEDULE_ENROLLMENTS_COLLECTION),
          where('scheduleId', '==', schedule.id),
        )),
      )
    ))),
  ]);

  const studentIds = new Set<string>();
  const membershipState = new Map<string, Map<string, boolean>>();

  scheduleEnrollmentSnapshots.forEach((
    snapshot: QuerySnapshot<DocumentData>,
    index: number,
  ) => {
    const schedule = schedules[index];

    snapshot.docs.forEach((enrollment) => {
      const data = enrollment.data();

      if (
        data.scheduleId !== schedule.id
        || data.classId !== schedule.classId
        || data.courseId !== schedule.courseId
        || data.laboratoryId !== schedule.laboratoryId
        || typeof data.praktikanId !== 'string'
      ) {
        return;
      }

      const states = membershipState.get(data.praktikanId)
        ?? new Map<string, boolean>();

      states.set(schedule.id, data.active === true);
      membershipState.set(data.praktikanId, states);

      if (data.active === true) {
        studentIds.add(data.praktikanId);
      }
    });
  });

  const classIds = [...schedulesByClass.keys()];

  enrollmentSnapshots.forEach((snapshots, index) => {
    const classId = classIds[index];
    const classSchedules = schedulesByClass.get(classId) ?? [];

    snapshots.docs.forEach((enrollment) => {
      const data = enrollment.data();

      if (data.active === false || typeof data.praktikanId !== 'string') {
        return;
      }

      const states = membershipState.get(data.praktikanId);
      const legacyScheduleIds = Array.isArray(data.scheduleIds)
        ? data.scheduleIds
        : null;

      const hasActiveMembership = classSchedules.some((schedule) => {
        const membershipStatus = states?.get(schedule.id);

        if (membershipStatus !== undefined) {
          return membershipStatus;
        }

        return legacyScheduleIds
          ? legacyScheduleIds.includes(schedule.id)
          : classSchedules.length === 1;
      });

      if (hasActiveMembership) {
        studentIds.add(data.praktikanId);
      }
    });
  });

  return {
    laboratoryCount: laboratories.length,
    studentCount: studentIds.size,
  };
}

export function getCallableErrorMessage(error: unknown, context?: string): string {
  const prefix = context ? `${context}: ` : '';

  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String(error.code);

    const message = 'message' in error && typeof error.message === 'string'
      ? error.message
      : '';

    if (code.startsWith('functions/') && code.includes('permission-denied')) {
      return `${prefix}Backend menolak izin untuk operasi ini (${code}). ${message}`.trim();
    }

    if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
      return `${prefix}Firestore menolak permintaan (${code}). ${message || 'Periksa Firestore Rules untuk koleksi dan query ini.'}`;
    }

    if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
      return `${prefix}Layanan tidak tersedia (${code}). ${message || 'Periksa koneksi lalu coba lagi.'}`;
    }

    if (message) {
      return `${prefix}${message} (${code})`;
    }
  }

  return `${prefix}${error instanceof Error && error.message
    ? error.message
    : 'Permintaan gagal. Coba lagi.'}`;
}
