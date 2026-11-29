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

export type ListEligiblePraktikansArgs = {
  laboratoryId?: string;
  courseId?: string;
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
      return [{ uid: item.id, name, studentCode, semester, semesterParity }];
    });

    if (args.laboratoryId) {
      const membersSnapshot = await getDocs(
        query(
          collection(db, COLLECTIONS.laboratoryMembers),
          where('laboratoryId', '==', args.laboratoryId),
        ),
      );
      const memberUids = new Set(
        membersSnapshot.docs
          .filter((item) => item.data().active !== false)
          .map((item) => String(item.data().uid ?? '').trim())
          .filter(Boolean),
      );
      records = records.filter((record) => !memberUids.has(record.uid));
    }

    return records.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
};
