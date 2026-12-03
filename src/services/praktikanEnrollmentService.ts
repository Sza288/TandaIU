import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';

import { auth, db } from '../lib/firebase';
import {
  COLLECTIONS,
  type PraktikanEnrollmentDoc,
  type PraktikanEnrollmentStatus,
} from '../types/praktikum';

export type SemesterParity = 'ganjil' | 'genap';

export type PraktikanEnrollmentInput = {
  uid: string;
  name: string;
  email: string;
  studentCode: string;
  semester: number;
};

export type PraktikanEnrollmentFilter = {
  uid?: string;
  status?: PraktikanEnrollmentStatus;
  semesterParity?: SemesterParity;
};

export type PraktikanEnrollmentListener = (records: PraktikanEnrollmentDoc[]) => void;
export type PraktikanEnrollmentErrorHandler = (message: string) => void;

export function getSemesterParity(semester: number): SemesterParity {
  return semester % 2 === 1 ? 'ganjil' : 'genap';
}

export function isValidSemester(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function mapPraktikanEnrollment(
  id: string,
  data: DocumentData,
): PraktikanEnrollmentDoc {
  return {
    id,
    uid: String(data.uid ?? id).trim(),
    name: String(data.name ?? '').trim(),
    email: String(data.email ?? '').trim(),
    studentCode: String(data.studentCode ?? '').trim(),
    semester: isValidSemester(data.semester) ? data.semester : 1,
    semesterParity: data.semesterParity === 'genap' ? 'genap' : 'ganjil',
    status:
      data.status === 'accepted' || data.status === 'rejected'
        ? data.status
        : 'pending',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    decidedAt: typeof data.decidedAt === 'string' ? data.decidedAt : null,
    decidedBy: typeof data.decidedBy === 'string' ? data.decidedBy : null,
    rejectionReason:
      typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
  };
}

export function describePraktikanEnrollmentError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code.includes('permission-denied')) {
    return 'Akses data pendaftaran praktikan ditolak. Firestore Rules belum mengizinkan aksi ini untuk akunmu.';
  }
  if (code.includes('unavailable') || code.includes('network-request-failed')) {
    return 'Data pendaftaran praktikan tidak dapat dimuat karena koneksi bermasalah.';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return 'Data pendaftaran praktikan tidak dapat dimuat. Coba lagi.';
}

export function subscribeToPraktikanEnrollments(
  filter: PraktikanEnrollmentFilter,
  onData: PraktikanEnrollmentListener,
  onError?: PraktikanEnrollmentErrorHandler,
): Unsubscribe {
  const uid = filter.uid?.trim() ?? '';
  const constraints: QueryConstraint[] = [];

  if (uid) constraints.push(where('uid', '==', uid));
  if (filter.status) constraints.push(where('status', '==', filter.status));
  if (filter.semesterParity) {
    constraints.push(where('semesterParity', '==', filter.semesterParity));
  }

  return onSnapshot(
    query(collection(db, COLLECTIONS.praktikanEnrollments), ...constraints),
    (snapshot) => {
      const records = snapshot.docs
        .map((item) => mapPraktikanEnrollment(item.id, item.data()))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      onData(records);
    },
    (error) => onError?.(describePraktikanEnrollmentError(error)),
  );
}

export function subscribeToMyPraktikanEnrollment(
  uid: string,
  onData: (record: PraktikanEnrollmentDoc | null) => void,
  onError?: PraktikanEnrollmentErrorHandler,
): Unsubscribe {
  const trimmedUid = uid.trim();
  if (!trimmedUid) {
    onData(null);
    return () => undefined;
  }

  return onSnapshot(
    doc(db, COLLECTIONS.praktikanEnrollments, trimmedUid),
    (snapshot) => {
      onData(
        snapshot.exists()
          ? mapPraktikanEnrollment(snapshot.id, snapshot.data())
          : null,
      );
    },
    (error) => onError?.(describePraktikanEnrollmentError(error)),
  );
}

export async function submitPraktikanEnrollment(
  input: PraktikanEnrollmentInput,
): Promise<PraktikanEnrollmentDoc> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sesi pengguna tidak tersedia. Silakan masuk kembali.');
  }
  if (user.uid !== input.uid) {
    throw new Error('Data pendaftaran tidak cocok dengan sesi akun ini.');
  }

  const name = input.name.trim();
  const email = input.email.trim();
  const studentCode = input.studentCode.trim();
  if (!name || !email || !studentCode) {
    throw new Error('Nama, email, dan kode mahasiswa wajib diisi.');
  }
  if (!isValidSemester(input.semester)) {
    throw new Error('Semester praktikan belum dipilih dengan benar.');
  }

  const reference = doc(db, COLLECTIONS.praktikanEnrollments, user.uid);
  const directoryReference = doc(db, COLLECTIONS.studentDirectory, user.uid);
  const [existingSnapshot, directorySnapshot] = await Promise.all([
    getDoc(reference),
    getDoc(directoryReference),
  ]);
  const now = new Date().toISOString();

  if (existingSnapshot.exists()) {
    const existing = mapPraktikanEnrollment(existingSnapshot.id, existingSnapshot.data());
    if (existing.status !== 'rejected') {
      return existing;
    }
    if (directorySnapshot.exists()) {
      throw new Error('Data praktikan sudah terdaftar di direktori. Tidak perlu mendaftar ulang.');
    }

    await updateDoc(reference, {
      status: 'pending',
      updatedAt: now,
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
    });
    return {
      ...existing,
      status: 'pending',
      updatedAt: now,
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
    };
  }

  if (directorySnapshot.exists()) {
    throw new Error('Data praktikan sudah terdaftar di direktori. Tidak perlu mendaftar ulang.');
  }

  const record: Omit<PraktikanEnrollmentDoc, 'id'> = {
    uid: user.uid,
    name,
    email,
    studentCode,
    semester: input.semester,
    semesterParity: getSemesterParity(input.semester),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    decidedAt: null,
    decidedBy: null,
    rejectionReason: null,
  };
  await setDoc(reference, record);
  return { id: user.uid, ...record };
}

export type DecidePraktikanEnrollmentArgs = {
  enrollment: PraktikanEnrollmentDoc;
  decision: 'accepted' | 'rejected';
  rejectionReason?: string | null;
};

export async function decidePraktikanEnrollment({
  enrollment,
  decision,
  rejectionReason,
}: DecidePraktikanEnrollmentArgs): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sesi pengguna tidak tersedia. Silakan masuk kembali.');
  }

  const now = new Date().toISOString();
  await updateDoc(doc(db, COLLECTIONS.praktikanEnrollments, enrollment.id), {
    status: decision,
    updatedAt: now,
    decidedAt: now,
    decidedBy: user.uid,
    rejectionReason:
      decision === 'rejected' ? rejectionReason?.trim() || null : null,
  });

  if (decision !== 'accepted') {
    return;
  }

  const directoryReference = doc(db, COLLECTIONS.studentDirectory, enrollment.uid);
  const directorySnapshot = await getDoc(directoryReference);
  if (directorySnapshot.exists()) {
    return;
  }

  await setDoc(directoryReference, {
    name: enrollment.name,
    studentCode: enrollment.studentCode,
    semester: enrollment.semester,
    semesterParity: enrollment.semesterParity,
  });
}
