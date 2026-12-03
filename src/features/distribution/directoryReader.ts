import { collection, getDocs, query, where } from 'firebase/firestore';

import { db } from '../../lib/firebase';
import { COLLECTIONS } from '../../types/praktikum';
import { getCourseById, getSemesterTerm } from '../../utils/academic';

export type EligiblePraktikan = {
  uid: string;
  name: string;
  studentCode: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
};

export type EligibleAsprak = {
  uid: string;
  name: string;
  email: string;
  semesterParity?: 'ganjil' | 'genap';
};

export type ListEligibleAspraksArgs = {
  classId?: string;
};

export interface AsprakDirectoryReader {
  listEligibleAspraks(args?: ListEligibleAspraksArgs): Promise<EligibleAsprak[]>;
}

export type ListEligiblePraktikansArgs = {
  classId?: string;
  courseId?: string;
  semester?: number;
  semesterParity?: 'ganjil' | 'genap';
};

export interface PraktikanDirectoryReader {
  listEligiblePraktikans(
    args: ListEligiblePraktikansArgs,
  ): Promise<EligiblePraktikan[]>;
}

function parseSemester(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function parseSemesterParity(value: unknown): 'ganjil' | 'genap' | null {
  return value === 'ganjil' || value === 'genap' ? value : null;
}

function resolveTargetParity(args: ListEligiblePraktikansArgs): 'ganjil' | 'genap' | null {
  if (args.semesterParity) return args.semesterParity;
  if (typeof args.semester === 'number' && args.semester > 0) {
    return getSemesterTerm(args.semester);
  }
  if (args.courseId) {
    const course = getCourseById(args.courseId);
    return course ? getSemesterTerm(course.semester) : null;
  }
  return null;
}

export const praktikanDirectoryReader: PraktikanDirectoryReader = {
  async listEligiblePraktikans(args) {
    const targetParity = resolveTargetParity(args);

    // Firestore Rules for studentDirectory require a parity-scoped list query.
    if (!targetParity) {
      return [];
    }

    const directorySnapshot = await getDocs(
      query(
        collection(db, COLLECTIONS.studentDirectory),
        where('semesterParity', '==', targetParity),
      ),
    );

    let records = directorySnapshot.docs.flatMap((item) => {
      const data = item.data();
      const semester = parseSemester(data.semester);
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      const studentCode = typeof data.studentCode === 'string' ? data.studentCode.trim() : '';
      const semesterParity = parseSemesterParity(data.semesterParity) ?? targetParity;
      if (!semester || !name || !studentCode) return [];
      if (typeof args.semester === 'number' && semester !== args.semester) return [];
      return [{ uid: item.id, name, studentCode, semester, semesterParity }];
    });

    if (args.classId) {
      const enrolledSnapshot = await getDocs(
        query(
          collection(db, COLLECTIONS.enrollments),
          where('classId', '==', args.classId),
        ),
      );
      const enrolledUids = new Set(
        enrolledSnapshot.docs
          .filter((item) => item.data().active !== false)
          .map((item) => String(item.data().praktikanId ?? '').trim())
          .filter(Boolean),
      );
      records = records.filter((record) => !enrolledUids.has(record.uid));
    }

    return records.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
};

export const asprakDirectoryReader: AsprakDirectoryReader = {
  async listEligibleAspraks(args) {
    const directorySnapshot = await getDocs(collection(db, COLLECTIONS.asprakDirectory));

    let records: EligibleAsprak[] = directorySnapshot.docs.flatMap((item) => {
      const data = item.data();
      if (data.active === false) return [];
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      const email = typeof data.email === 'string' ? data.email.trim() : '';
      const semesterParity = parseSemesterParity(data.semesterParity) ?? undefined;
      if (!name || !email) return [];
      return [{ uid: item.id, name, email, semesterParity }];
    });

    if (args?.classId) {
      const assignmentsSnapshot = await getDocs(
        query(
          collection(db, COLLECTIONS.asprakAssignments),
          where('classId', '==', args.classId),
        ),
      );
      const assignedUids = new Set(
        assignmentsSnapshot.docs
          .filter((item) => item.data().active !== false)
          .map((item) => String(item.data().uid ?? '').trim())
          .filter(Boolean),
      );
      records = records.filter((record) => !assignedUids.has(record.uid));
    }

    return records.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
};
