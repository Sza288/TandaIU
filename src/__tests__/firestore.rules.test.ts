import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

let environment: RulesTestEnvironment;

const userRecord = (role: 'praktikan' | 'asisten' | 'asprak' | 'aslab', name: string, studentCode?: string) => ({
  role,
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@example.test`,
  authProvider: 'password',
  ...(studentCode ? { studentCode } : {}),
});

const parityFor = (semester: number) => semester % 2 === 1 ? 'ganjil' : 'genap';

const courseRecord = (semester: number) => ({
  courseId: `course-${semester}`,
  name: `Mata Kuliah ${semester}`,
  semester,
  semesterParity: parityFor(semester),
});

const classRecord = (assistantUid: string, semester: number, className = `A${semester}`) => ({
  courseId: `course-${semester}`,
  className,
  createdAt: '2026-01-01T00:00:00.000Z',
  semester,
  semesterParity: parityFor(semester),
  assistantUid,
});

const sessionRecord = (
  classId: string,
  assistantUid: string,
  semester: number,
  status: 'terjadwal' | 'dibuka' | 'ditutup' = 'dibuka',
  startsAt = Timestamp.fromMillis(Date.now() - 5 * 60_000),
  endsAt = Timestamp.fromMillis(Date.now() + 5 * 60_000),
) => ({
  classId,
  courseId: `course-${semester}`,
  practicumName: 'Praktikum uji',
  className: `A${semester}`,
  startsAt,
  endsAt,
  status,
  lecturerId: 'dosen-uji',
  lecturer: 'Dosen Uji',
  semester,
  semesterParity: parityFor(semester),
  assistantUid,
});

const scheduleRecord = (classId: string, assistantUid: string, semester: number) => ({
  classId,
  courseId: `course-${semester}`,
  dayOfWeek: 2,
  startTime: '08:00',
  endTime: '10:00',
  room: 'Lab Uji',
  semesterParity: parityFor(semester),
  assistantUid,
});

const enrollmentRecord = (praktikanId: string, name: string, studentCode: string, semester: number) => ({
  praktikanId,
  praktikanName: name,
  studentCode,
  classId: `class-${parityFor(semester)}`,
  courseId: `course-${semester}`,
  semester,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const directoryRecord = (name: string, studentCode: string, semester: number) => ({
  name,
  studentCode,
  semester,
  semesterParity: parityFor(semester),
});

const permitRecord = (sessionId: string, studentId: string, studentName: string) => ({
  sessionId,
  studentId,
  studentName,
  reason: 'Alasan uji yang cukup panjang',
  sentiment: 'netral',
  sentimentSource: 'fallback',
  status: 'pending',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const reviewRecord = (sessionId: string, studentId: string, studentName: string) => ({
  sessionId,
  studentId,
  studentName,
  comment: 'Komentar uji yang cukup panjang',
  sentiment: 'positif',
  sentimentSource: 'fallback',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const attendanceRecord = (
  sessionId: string,
  praktikanId: string,
  praktikanName: string,
  attendanceMethod: 'location' | 'qr' = 'location',
  qrToken?: string,
) => ({
  sessionId,
  praktikanId,
  praktikanName,
  attendedAt: serverTimestamp(),
  status: 'hadir',
  attendanceMethod,
  latitude: -7.0482469,
  longitude: 110.4407531,
  accuracyMeters: 10,
  distanceMeters: 0,
  laboratoryId: 'lab-b',
  laboratoryName: 'Laboratorium B',
  radiusMeters: 500,
  ...(qrToken ? { qrToken } : {}),
});

const laboratoryRecord = (name = 'Laboratorium B', overrides: Record<string, unknown> = {}) => ({
  name,
  latitude: -7.0482469,
  longitude: 110.4407531,
  radius: 500,
  lantai: 2,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

async function seed(): Promise<void> {
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    const documents: [string, string, Record<string, unknown>][] = [
      ['users', 'asprak-odd', userRecord('asisten', 'Asprak Ganjil')],
      ['users', 'asprak-even', userRecord('asisten', 'Asprak Genap')],
      ['users', 'asprak-role', userRecord('asprak', 'Asprak Role')],
      ['users', 'aslab-admin', userRecord('aslab', 'Aslab Admin')],
      ['users', 'student-enrolled', userRecord('praktikan', 'Mahasiswa Terdaftar', '123')],
      ['users', 'student-new', userRecord('praktikan', 'Mahasiswa Baru', '124')],
      ['users', 'student-even', userRecord('praktikan', 'Mahasiswa Genap', '456')],
      ['users', 'student-even-new', userRecord('praktikan', 'Mahasiswa Genap Baru', '457')],
      ['users', 'student-outside', userRecord('praktikan', 'Mahasiswa Luar', '789')],
      ['courseCatalog', 'course-1', courseRecord(1)],
      ['courseCatalog', 'course-2', courseRecord(2)],
      ['classes', 'class-ganjil', classRecord('asprak-odd', 1)],
      ['classes', 'class-genap', classRecord('asprak-even', 2)],
      ['classes', 'class-kosong', classRecord('asprak-odd', 1, 'B1')],
      ['sessions', 'session-ganjil', sessionRecord('class-ganjil', 'asprak-odd', 1)],
      ['laboratories', 'lab-b', laboratoryRecord('Laboratorium B', { courseIds: ['course-1'] })],
      ['laboratories', 'lab-c', laboratoryRecord('Laboratorium C')],
      ['sessions', 'session-with-lab', {
        ...sessionRecord('class-ganjil', 'asprak-odd', 1),
        laboratoryId: 'lab-b',
      }],
      ['sessions', 'session-edit-inactive-lab', {
        ...sessionRecord('class-ganjil', 'asprak-odd', 1, 'terjadwal'),
        laboratoryId: 'lab-b',
      }],
      ['sessions', 'session-genap', sessionRecord('class-genap', 'asprak-even', 2)],
      ['sessions', 'session-legacy-iso', {
        ...sessionRecord('class-ganjil', 'asprak-odd', 1),
        startsAt: '2026-01-01T09:00:00+07:00',
        endsAt: '2026-01-01T11:00:00+07:00',
      }],
      ['sessions', 'session-ditutup', sessionRecord('class-ganjil', 'asprak-odd', 1, 'ditutup')],
      ['sessions', 'session-ditutup-2', sessionRecord('class-ganjil', 'asprak-odd', 1, 'ditutup')],
      ['sessions', 'session-terjadwal', sessionRecord('class-ganjil', 'asprak-odd', 1, 'terjadwal')],
      ['sessions', 'session-terjadwal-legacy', {
        classId: 'class-ganjil',
        courseId: 'course-1',
        practicumName: 'Praktikum uji',
        className: 'A1',
        startsAt: '2026-01-01T09:00:00+07:00',
        endsAt: '2026-01-01T11:00:00+07:00',
        status: 'terjadwal',
        semester: 1,
        semesterParity: 'ganjil',
        assistantUid: 'asprak-odd',
      }],
      ['schedules', 'schedule-ganjil', scheduleRecord('class-ganjil', 'asprak-odd', 1)],
      ['schedules', 'schedule-enrollment-test', {
        ...scheduleRecord('class-ganjil', 'asprak-odd', 1),
        laboratoryId: 'lab-b',
      }],
      ['schedules', 'schedule-assistant-mismatch', {
        ...scheduleRecord('class-ganjil', 'asprak-role', 1),
        laboratoryId: 'lab-b',
      }],
      ['schedules', 'schedule-atomic-test', {
        ...scheduleRecord('class-ganjil', 'asprak-odd', 1),
        laboratoryId: 'lab-b',
      }],
      ['schedules', 'schedule-genap', scheduleRecord('class-genap', 'asprak-even', 2)],
      ['enrollments', 'class-ganjil_student-enrolled', enrollmentRecord('student-enrolled', 'Mahasiswa Terdaftar', '123', 1)],
      ['enrollments', 'class-ganjil_student-new', enrollmentRecord('student-new', 'Mahasiswa Baru', '124', 1)],
      ['enrollments', 'class-genap_student-even', enrollmentRecord('student-even', 'Mahasiswa Genap', '456', 2)],
      ['studentDirectory', 'student-enrolled', directoryRecord('Mahasiswa Terdaftar', '123', 1)],
      ['studentDirectory', 'student-new', directoryRecord('Mahasiswa Baru', '124', 1)],
      ['studentDirectory', 'student-even', directoryRecord('Mahasiswa Genap', '456', 2)],
      ['studentDirectory', 'student-even-new', directoryRecord('Mahasiswa Genap Baru', '457', 2)],
      ['studentDirectory', 'student-outside', directoryRecord('Mahasiswa Luar', '789', 1)],
      ['attendances', 'session-ganjil_student-enrolled', {
        sessionId: 'session-ganjil', praktikanId: 'student-enrolled',
        praktikanName: 'Mahasiswa Terdaftar', attendedAt: '2026-01-01T09:00:00.000Z', status: 'hadir',
      }],
      ['attendances', 'session-genap_student-even', {
        sessionId: 'session-genap', praktikanId: 'student-even',
        praktikanName: 'Mahasiswa Genap', attendedAt: '2026-01-01T10:00:00.000Z', status: 'hadir',
      }],
      ['permits', 'session-ganjil_student-enrolled', permitRecord('session-ganjil', 'student-enrolled', 'Mahasiswa Terdaftar')],
      ['permits', 'session-genap_student-even', permitRecord('session-genap', 'student-even', 'Mahasiswa Genap')],
      ['reviews', 'session-ditutup_student-enrolled', reviewRecord('session-ditutup', 'student-enrolled', 'Mahasiswa Terdaftar')],
      ['attendanceArchieve', 'archive-student-enrolled', {
        praktikanId: 'student-enrolled', sessionId: 'session-lama', status: 'hadir',
      }],
    ];
    await Promise.all(documents.map(([collectionName, id, data]) =>
      setDoc(doc(database, collectionName, id), data)));
  });
}

const describeWithEmulator = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

if (process.env.FIRESTORE_EMULATOR_HOST) {
  jest.setTimeout(30000);
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  environment = await initializeTestEnvironment({
    projectId: 'demo-tandaiu-rules',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

beforeEach(async () => {
  if (!environment) return;
  await environment.clearFirestore();
  await seed();
});

afterAll(async () => {
  await environment?.cleanup();
});

describeWithEmulator('Firestore Revisi 3 dan 4 access rules', () => {
  it('requires a valid profile and prevents self-promotion or profile mutation', async () => {
    const unauthenticated = environment.unauthenticatedContext().firestore();
    const noProfile = environment.authenticatedContext('no-profile', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();
    const newStudent = environment.authenticatedContext('student-created').firestore();

    await expect(getDoc(doc(unauthenticated, 'classes/class-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDoc(doc(noProfile, 'classes/class-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'users/student-promoted'), userRecord('asisten', 'Promosi')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    const newStudentProfile = doc(newStudent, 'users/student-created');
    await expect(setDoc(newStudentProfile, userRecord('praktikan', 'Praktikan Baru', '900')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(newStudentProfile, {
      ...userRecord('praktikan', 'Praktikan Baru', '900'),
      uid: 'another-user',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(newStudentProfile, {
      ...userRecord('praktikan', 'Praktikan Baru', '900'),
      uid: 'student-created',
    }))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(student, 'users/student-enrolled'), { role: 'asisten' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(student, 'users/student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(collection(student, 'users')))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('keeps the course catalog server-managed and scopes student directory by identity and parity', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();

    await expect(getDoc(doc(odd, 'courseCatalog/course-1')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'courseCatalog/course-3'), courseRecord(3)))
      .rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(doc(student, 'studentDirectory/student-enrolled'))).exists()).toBe(true);
    await expect(getDoc(doc(student, 'studentDirectory/student-even')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDocs(query(
      collection(odd, 'studentDirectory'), where('semesterParity', '==', 'ganjil'),
    ))).size).toBe(3);
    await expect(getDocs(query(
      collection(odd, 'studentDirectory'), where('semesterParity', '==', 'genap'),
    ))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'studentDirectory/student-enrolled'), { semester: 2 }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(odd, 'studentDirectory/student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('isolates class reads and CRUD by owner, claim parity, and catalog semester', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();

    expect((await getDoc(doc(odd, 'classes/class-ganjil'))).exists()).toBe(true);
    expect((await getDoc(doc(even, 'classes/class-genap'))).exists()).toBe(true);
    await expect(getDoc(doc(odd, 'classes/class-genap')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(doc(student, 'classes/class-ganjil'))).exists()).toBe(true);
    await expect(getDoc(doc(student, 'classes/class-genap')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'classes/forged-owner'), classRecord('asprak-even', 1)))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'classes/wrong-course'), {
      ...classRecord('asprak-odd', 1), courseId: 'course-2',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'classes/extra-field'), {
      ...classRecord('asprak-odd', 1), isAdmin: true,
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'classes/class-ganjil'), { semester: 3 }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'classes/class-ganjil'), { assistantUid: 'asprak-even' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'classes/class-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(doc(student, 'enrollments/class-ganjil_student-enrolled'))).exists()).toBe(true);
    await expect(deleteDoc(doc(odd, 'classes/class-ganjil')))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(odd, 'classes/class-kosong')))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(student, 'classes/class-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows schedules only within the assistant class scope', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();

    expect((await getDoc(doc(student, 'schedules/schedule-ganjil'))).exists()).toBe(true);
    expect((await getDoc(doc(even, 'schedules/schedule-genap'))).exists()).toBe(true);
    await expect(setDoc(doc(odd, 'schedules/schedule-new'), scheduleRecord('class-ganjil', 'asprak-odd', 1)))
      .resolves.toBeUndefined();
    await expect(setDoc(doc(odd, 'schedules/schedule-forged'), scheduleRecord('class-genap', 'asprak-odd', 2)))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(even, 'schedules/schedule-ganjil'), { room: 'Lain' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'schedules/schedule-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'schedules/schedule-ganjil'), { room: 'Lab Baru' }))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(odd, 'schedules/schedule-ganjil')))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(even, 'schedules/schedule-genap'), { room: 'Lab Genap Baru' }))
      .resolves.toBeUndefined();
  });

  it('validates session ownership, class relation, and supported status on every write', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();

    expect((await getDoc(doc(student, 'sessions/session-ganjil'))).exists()).toBe(true);
    expect((await getDoc(doc(student, 'sessions/session-legacy-iso'))).exists()).toBe(true);
    expect((await getDoc(doc(odd, 'sessions/session-legacy-iso'))).exists()).toBe(true);
    expect((await getDoc(doc(even, 'sessions/session-genap'))).exists()).toBe(true);
    await expect(getDoc(doc(student, 'sessions/session-genap')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(query(
      collection(student, 'sessions'), where('classId', '==', 'class-ganjil'),
    ))).resolves.toMatchObject({ size: 8 });
    await expect(getDocs(query(
      collection(odd, 'sessions'),
      where('assistantUid', '==', 'asprak-odd'),
      where('semesterParity', '==', 'ganjil'),
    ))).resolves.toMatchObject({ size: 8 });
    await expect(setDoc(doc(odd, 'sessions/session-new'), sessionRecord('class-ganjil', 'asprak-odd', 1, 'terjadwal')))
      .resolves.toBeUndefined();
    await expect(setDoc(doc(odd, 'sessions/session-new-open'), sessionRecord('class-ganjil', 'asprak-odd', 1, 'dibuka')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-new-closed'), sessionRecord('class-ganjil', 'asprak-odd', 1, 'ditutup')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-forged-owner'), sessionRecord('class-ganjil', 'asprak-even', 1)))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-wrong-class'), sessionRecord('class-genap', 'asprak-odd', 1)))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-invalid-status'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1), status: 'cancelled',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-legacy-string-create'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1),
      startsAt: '2026-01-01T10:00:00+07:00',
      endsAt: '2026-01-01T11:00:00+07:00',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-legacy-iso'), {
      startsAt: Timestamp.fromDate(new Date('2026-01-01T02:00:00.000Z')),
      endsAt: Timestamp.fromDate(new Date('2026-01-01T04:00:00.000Z')),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal-legacy'), {
      startsAt: Timestamp.fromDate(new Date('2026-01-01T02:00:00.000Z')),
      endsAt: Timestamp.fromDate(new Date('2026-01-01T04:00:00.000Z')),
      lecturerId: 'dosen-uji',
      lecturer: 'Dosen Uji',
      laboratoryId: 'lab-b',
      scheduleId: 'schedule-ganjil',
    })).resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), {
      ...sessionRecord(
        'class-ganjil',
        'asprak-odd',
        1,
        'terjadwal',
        Timestamp.fromMillis(Date.now() - 5 * 60_000),
        Timestamp.fromMillis(Date.now() + 5 * 60_000),
      ),
      laboratoryId: 'lab-b',
    })).resolves.toBeUndefined();
    await expect(setDoc(doc(odd, 'sessions/session-invalid-interval'), {
      ...sessionRecord(
        'class-ganjil',
        'asprak-odd',
        1,
        'dibuka',
        Timestamp.fromMillis(Date.now()),
        Timestamp.fromMillis(Date.now() - 1),
      ),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(even, 'sessions/session-ganjil'), { status: 'ditutup' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), { status: 'dibuka' }))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'sessions/session-genap'), { status: 'ditutup' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-ganjil'), { status: 'ditutup' }))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'sessions/session-ditutup'), {
      startsAt: Timestamp.fromDate(new Date('2026-01-03T02:00:00.000Z')),
      endsAt: Timestamp.fromDate(new Date('2026-01-03T04:00:00.000Z')),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), { practicumName: 'Diubah Klien' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), { assistantUid: 'asprak-even' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), { lecturerId: 'dosen-lain', lecturer: 'Dosen Lain' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal-legacy'), { scheduleId: 'schedule-genap' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'sessions/session-terjadwal'), { extraField: true }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'sessions/session-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(doc(odd, 'attendances/session-ganjil_student-enrolled'))).exists()).toBe(true);
    expect((await getDoc(doc(odd, 'permits/session-ganjil_student-enrolled'))).exists()).toBe(true);
    expect((await getDoc(doc(odd, 'reviews/session-ditutup_student-enrolled'))).exists()).toBe(true);
    await expect(deleteDoc(doc(odd, 'sessions/session-ganjil')))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(odd, 'sessions/session-ditutup')))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(student, 'sessions/session-ganjil')))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows Aslab enrollment writes while rejecting Asprak and praktikan enrollment writes', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const student = environment.authenticatedContext('student-enrolled').firestore();
    const aslab = environment.authenticatedContext('aslab-admin').firestore();
    const asprak = environment.authenticatedContext('asprak-role').firestore();

    expect((await getDoc(doc(student, 'enrollments/class-ganjil_student-enrolled'))).exists()).toBe(true);
    expect((await getDoc(doc(student, 'enrollments/class-missing_student-enrolled'))).exists()).toBe(false);
    await expect(getDoc(doc(student, 'enrollments/class-genap_student-even')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(even, 'enrollments/class-genap_student-even-new'), {
      ...enrollmentRecord('student-even-new', 'Mahasiswa Genap Baru', '457', 2),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(query(
      collection(student, 'enrollments'), where('praktikanId', '==', 'student-enrolled'),
    ))).resolves.toMatchObject({ size: 1 });
    await expect(getDocs(query(
      collection(aslab, 'enrollments'), where('classId', '==', 'class-ganjil'),
    ))).resolves.toMatchObject({ size: 2 });
    await expect(getDocs(query(
      collection(odd, 'enrollments'), where('classId', '==', 'class-genap'),
    ))).rejects.toMatchObject({ code: 'permission-denied' });

    await expect(setDoc(doc(odd, 'enrollments/class-ganjil_student-outside'), {
      ...enrollmentRecord('student-outside', 'Mahasiswa Luar', '789', 1),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'enrollments/class-ganjil_student-outside'), {
      ...enrollmentRecord('student-outside', 'Mahasiswa Luar', '789', 1),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(asprak, 'enrollments/class-ganjil_student-outside'), {
      ...enrollmentRecord('student-outside', 'Mahasiswa Luar', '789', 1),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(even, 'enrollments/class-ganjil_student-even'), {
      praktikanId: 'student-even', praktikanName: 'Mahasiswa Genap', studentCode: '456',
      classId: 'class-ganjil', courseId: 'course-1', semester: 1, createdAt: '2026-01-02',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'enrollments/class-ganjil_student-enrolled'), {
      ...enrollmentRecord('student-enrolled', 'Mahasiswa Terdaftar', '123', 1),
      createdAt: '2026-01-02',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(aslab, 'enrollments/class-ganjil_student-enrolled'), { semester: 3 }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(aslab, 'enrollments/class-ganjil_student-enrolled'), {
      semesterParity: 'genap',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(aslab, 'enrollments/class-ganjil_student-enrolled'), {
      updatedAt: serverTimestamp(),
    })).resolves.toBeUndefined();
    await expect(updateDoc(doc(student, 'enrollments/class-ganjil_student-enrolled'), {
      active: false,
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(student, 'enrollments/class-ganjil_student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'enrollments/class-ganjil_student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(aslab, 'enrollments/class-ganjil_student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });

    const scheduleId = 'schedule-enrollment-test';
    const schedulePayload = {
      scheduleId,
      praktikanId: 'student-outside',
      classId: 'class-ganjil',
      courseId: 'course-1',
      laboratoryId: 'lab-b',
      assistantUid: 'asprak-odd',
      semester: 1,
      semesterParity: 'ganjil',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const batchWrites = async (database: typeof aslab, rosterSignalClassId = 'class-ganjil') =>
      runTransaction(database, async (transaction) => {
        transaction.set(doc(database, 'enrollments/class-ganjil_student-outside'), {
          praktikanId: 'student-outside', praktikanName: 'Mahasiswa Luar', studentCode: '789',
          classId: 'class-ganjil', courseId: 'course-1', semester: 1,
          semesterParity: 'ganjil', active: true,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        transaction.set(doc(database, `scheduleEnrollments/${scheduleId}_student-outside`), schedulePayload);
        transaction.set(doc(database, `rosterSignals/${scheduleId}`), {
          scheduleId, classId: rosterSignalClassId, laboratoryId: 'lab-b',
          updatedAt: serverTimestamp(), revision: 1,
        });
      });

    await expect(batchWrites(aslab)).resolves.toBeUndefined();
    await expect(batchWrites(odd)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(batchWrites(asprak)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(batchWrites(student)).rejects.toMatchObject({ code: 'permission-denied' });

    const enrolledScheduleRef = doc(aslab, `scheduleEnrollments/${scheduleId}_student-outside`);
    const rosterSignalRef = doc(aslab, `rosterSignals/${scheduleId}`);
    await expect(runTransaction(aslab, async (transaction) => {
      const [scheduleEnrollment, signal] = await Promise.all([
        transaction.get(enrolledScheduleRef), transaction.get(rosterSignalRef),
      ]);
      transaction.update(enrolledScheduleRef, { active: false, updatedAt: serverTimestamp() });
      transaction.update(rosterSignalRef, {
        updatedAt: serverTimestamp(), revision: signal.data()!.revision + 1,
      });
      expect(scheduleEnrollment.data()!.active).toBe(true);
    })).resolves.toBeUndefined();
    expect((await getDoc(enrolledScheduleRef)).data()?.active).toBe(false);
    expect((await getDoc(rosterSignalRef)).data()?.revision).toBe(2);
    expect((await getDoc(doc(aslab, 'enrollments/class-ganjil_student-outside'))).exists()).toBe(true);
    await expect(deleteDoc(enrolledScheduleRef)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(rosterSignalRef)).rejects.toMatchObject({ code: 'permission-denied' });

    const atomicScheduleId = 'schedule-atomic-test';
    const atomicParentRef = doc(aslab, 'enrollments/class-ganjil_student-outside');
    const atomicScheduleRef = doc(aslab, `scheduleEnrollments/${atomicScheduleId}_student-outside`);
    const atomicSignalRef = doc(aslab, `rosterSignals/${atomicScheduleId}`);
    const atomicParentBefore = (await getDoc(atomicParentRef)).data();
    await expect(runTransaction(aslab, async (transaction) => {
      const currentParent = await transaction.get(atomicParentRef);
      transaction.set(atomicParentRef, {
        praktikanId: 'student-outside', praktikanName: 'Mahasiswa Luar', studentCode: '789',
        classId: 'class-ganjil', courseId: 'course-1', semester: 1,
        semesterParity: 'ganjil', active: true,
        createdAt: currentParent.data()!.createdAt, updatedAt: serverTimestamp(),
      });
      transaction.set(atomicScheduleRef, {
        ...schedulePayload, scheduleId: atomicScheduleId,
        praktikanId: 'student-outside',
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      transaction.set(atomicSignalRef, {
        scheduleId: atomicScheduleId, classId: 'class-genap', laboratoryId: 'lab-b',
        updatedAt: serverTimestamp(), revision: 1,
      });
    })).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(atomicParentRef)).data()?.createdAt).toEqual(atomicParentBefore?.createdAt);
    expect((await getDoc(atomicParentRef)).data()?.updatedAt).toEqual(atomicParentBefore?.updatedAt);
    expect((await getDoc(atomicScheduleRef)).exists()).toBe(false);
    expect((await getDoc(atomicSignalRef)).exists()).toBe(false);

    await expect(setDoc(doc(aslab, `scheduleEnrollments/${atomicScheduleId}_student-outside`), {
      ...schedulePayload, scheduleId: atomicScheduleId,
      praktikanId: 'student-outside',
      assistantUid: 'asprak-role',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'scheduleEnrollments/schedule-assistant-mismatch_student-outside'), {
      ...schedulePayload,
      scheduleId: 'schedule-assistant-mismatch',
      praktikanId: 'student-outside',
      assistantUid: 'asprak-odd',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'scheduleEnrollments/schedule-assistant-mismatch_student-outside'), {
      ...schedulePayload,
      scheduleId: 'schedule-assistant-mismatch',
      praktikanId: 'student-outside',
      assistantUid: 'asprak-role',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, `scheduleEnrollments/${atomicScheduleId}_student-outside`), {
      ...schedulePayload, scheduleId: atomicScheduleId,
      praktikanId: 'student-outside',
      semester: 2,
      semesterParity: 'genap',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(atomicParentRef, {
      praktikanId: 'student-outside', praktikanName: 'Mahasiswa Luar', studentCode: '789',
      classId: 'class-ganjil', courseId: 'course-1', semester: 1,
      semesterParity: 'genap',
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows only canonical attendance creates for enrolled students in active lab sessions', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const outside = environment.authenticatedContext('student-outside').firestore();
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const attendance = attendanceRecord(
      'session-with-lab',
      'student-new',
      'Mahasiswa Baru',
    );

    await expect(getDoc(doc(outside, 'attendances/session-ganjil_student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'attendances/session-with-lab_student-new'), attendance))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(student, 'attendances/session-with-lab_student-new'), {
      attendedAt: serverTimestamp(),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'attendances/session-ditutup_student-new'), {
      ...attendanceRecord('session-ditutup', 'student-new', 'Mahasiswa Baru'),
      laboratoryId: 'lab-b',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'attendances/session-legacy-iso_student-new'), {
      ...attendanceRecord('session-legacy-iso', 'student-new', 'Mahasiswa Baru'),
      laboratoryId: 'lab-b',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(outside, 'attendances/session-with-lab_student-outside'), {
      ...attendance, praktikanId: 'student-outside', praktikanName: 'Mahasiswa Luar',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'attendances/session-with-lab_student-new-tamper'), {
      ...attendance, praktikanName: 'Nama Palsu',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(student, 'attendances/session-with-lab_student-new'), { status: 'izin' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(odd, 'attendances/session-ganjil_student-enrolled')))
      .resolves.toBeUndefined();
  });

  it('allows laboratory reads for app roles and denies client laboratory writes', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const assistant = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const outside = environment.authenticatedContext('student-outside').firestore();

    const laboratory = await getDoc(doc(student, 'laboratories/lab-b'));
    expect(laboratory.exists()).toBe(true);
    const assistantLaboratories = await getDocs(collection(assistant, 'laboratories'));
    expect(assistantLaboratories.size).toBe(2);
    await expect(getDoc(doc(environment.unauthenticatedContext().firestore(), 'laboratories/lab-b')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(outside, 'laboratories/lab-forged'), {
      name: 'Lab Palsu', latitude: 0, longitude: 0, radius: 500, lantai: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('scopes assistant attendance and permit queries to sessions owned by that assistant', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const enrolledStudent = environment.authenticatedContext('student-enrolled').firestore();
    const attendanceCollection = collection(odd, 'attendances');
    const permitsCollection = collection(odd, 'permits');

    await expect(getDocs(query(
      collection(enrolledStudent, 'attendances'),
      where('sessionId', '==', 'session-ganjil'),
      where('praktikanId', '==', 'student-enrolled'),
    ))).resolves.toMatchObject({ size: 1 });
    await expect(getDocs(query(
      collection(enrolledStudent, 'attendances'),
      where('sessionId', '==', 'session-ganjil'),
    ))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(query(attendanceCollection, where('sessionId', '==', 'session-ganjil'))))
      .resolves.toMatchObject({ size: 1 });
    await expect(getDocs(query(attendanceCollection, where('sessionId', '==', 'session-genap'))))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(query(permitsCollection, where('sessionId', '==', 'session-ganjil'))))
      .resolves.toMatchObject({ size: 1 });
    await expect(getDocs(query(permitsCollection, where('sessionId', '==', 'session-genap'))))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('requires a server timestamp on attendance creation', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const attendanceRef = doc(student, 'attendances/session-with-lab_student-new');
    const now = Date.now();
    const attendance = attendanceRecord('session-with-lab', 'student-new', 'Mahasiswa Baru');

    await expect(setDoc(attendanceRef, {
      ...attendance, attendedAt: Timestamp.fromMillis(now - 1_000),
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(attendanceRef, attendance)).resolves.toBeUndefined();
  });

  it('denies attendance writes before the session starts and after it ends', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const setSessionWindow = async (startsAt: Timestamp, endsAt: Timestamp) => {
      await environment.withSecurityRulesDisabled(async (context) => {
        await setDoc(
          doc(context.firestore(), 'sessions/session-with-lab'),
          {
            ...sessionRecord('class-ganjil', 'asprak-odd', 1, 'dibuka', startsAt, endsAt),
            laboratoryId: 'lab-b',
          },
        );
      });
    };
    const attendanceRef = doc(student, 'attendances/session-with-lab_student-new');
    const attendance = attendanceRecord('session-with-lab', 'student-new', 'Mahasiswa Baru');
    const now = Date.now();

    await setSessionWindow(
      Timestamp.fromMillis(now + 60_000),
      Timestamp.fromMillis(now + 5 * 60_000),
    );
    await expect(setDoc(attendanceRef, attendance))
      .rejects.toMatchObject({ code: 'permission-denied' });

    await setSessionWindow(
      Timestamp.fromMillis(now - 5 * 60_000),
      Timestamp.fromMillis(now - 60_000),
    );
    await expect(setDoc(attendanceRef, attendance))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('scopes Spark QR issuance, reads, and attendance to the owning assistant and enrolled user', async () => {
    const assistant = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const student = environment.authenticatedContext('student-new').firestore();
    const outside = environment.authenticatedContext('student-outside').firestore();
    const token = 'Q'.repeat(43);
    const qrRef = doc(assistant, 'attendanceQrTokens/session-with-lab');
    const qr = {
      sessionId: 'session-with-lab',
      token,
      issuedBy: 'asprak-odd',
      issuedAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
      revokedAt: null,
      revokedBy: null,
    };

    await expect(setDoc(qrRef, qr)).resolves.toBeUndefined();
    const qrSnapshot = await getDoc(doc(student, 'attendanceQrTokens/session-with-lab'));
    expect(qrSnapshot.exists()).toBe(true);
    await expect(setDoc(doc(student, 'attendances/session-with-lab_student-new'),
      attendanceRecord('session-with-lab', 'student-new', 'Mahasiswa Baru', 'qr', token)))
      .resolves.toBeUndefined();
    await expect(getDoc(doc(outside, 'attendanceQrTokens/session-with-lab')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(qrRef, {
      revokedAt: serverTimestamp(),
      revokedBy: 'asprak-odd',
    })).resolves.toBeUndefined();
    await expect(setDoc(doc(student, 'attendances/session-with-lab_student-outside'),
      attendanceRecord('session-with-lab', 'student-outside', 'Mahasiswa Luar', 'qr', token)))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('preserves permit workflow while binding review identity to the authenticated assistant', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const permitRef = doc(student, 'permits/session-ganjil_student-new');

    await runTransaction(student, async (transaction) => {
      const missing = await transaction.get(permitRef);
      expect(missing.exists()).toBe(false);
      transaction.set(permitRef, permitRecord('session-ganjil', 'student-new', 'Mahasiswa Baru'));
    });
    expect((await getDoc(doc(student, 'permits/session-ganjil_student-new'))).exists()).toBe(true);
    await expect(updateDoc(doc(even, 'permits/session-ganjil_student-enrolled'), {
      status: 'approved', reviewedAt: '2026-01-02', reviewedBy: 'Asprak Genap',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(environment.authenticatedContext('student-outside').firestore(),
      'permits/session-ganjil_student-outside'),
    permitRecord('session-ganjil', 'student-outside', 'Mahasiswa Luar')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'permits/session-ganjil_student-enrolled'), {
      status: 'approved', reviewedAt: '2026-01-02', reviewedBy: 'Asprak Palsu',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(odd, 'permits/session-ganjil_student-enrolled'), {
      status: 'approved', reviewedAt: '2026-01-02', reviewedBy: 'Asprak Ganjil',
    })).resolves.toBeUndefined();
    await expect(setDoc(doc(environment.authenticatedContext('student-enrolled').firestore(),
      'permits/session-with-lab_student-enrolled'),
    permitRecord('session-with-lab', 'student-enrolled', 'Mahasiswa Terdaftar')))
      .resolves.toBeUndefined();
    await expect(deleteDoc(doc(odd, 'permits/session-ganjil_student-enrolled')))
      .resolves.toBeUndefined();
  });

  it('limits reviews and attendance archives to their owner or session owner', async () => {
    const student = environment.authenticatedContext('student-new').firestore();
    const enrolledStudent = environment.authenticatedContext('student-enrolled').firestore();
    const outside = environment.authenticatedContext('student-outside').firestore();
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();

    expect((await getDoc(doc(enrolledStudent, 'reviews/session-ditutup_student-enrolled'))).exists()).toBe(true);
    await expect(getDoc(doc(outside, 'reviews/session-ditutup_student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'reviews/session-ganjil_student-new'),
      reviewRecord('session-ganjil', 'student-new', 'Mahasiswa Baru')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'reviews/session-ditutup-2_student-new'),
      reviewRecord('session-ditutup-2', 'student-new', 'Nama Palsu')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(outside, 'reviews/session-ditutup_student-outside'),
      reviewRecord('session-ditutup', 'student-outside', 'Mahasiswa Luar')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(student, 'reviews/session-ditutup_student-enrolled'), { comment: 'ubah' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(query(
      collection(odd, 'reviews'), where('sessionId', '==', 'session-ditutup'),
    ))).resolves.toMatchObject({ size: 1 });
    await expect(getDocs(query(
      collection(even, 'reviews'), where('sessionId', '==', 'session-ditutup'),
    ))).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await getDoc(doc(enrolledStudent, 'attendanceArchieve/archive-student-enrolled'))).exists()).toBe(true);
    await expect(getDoc(doc(odd, 'attendanceArchieve/archive-student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(student, 'attendanceArchieve/archive-student-enrolled')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(student, 'reviews/session-ditutup_student-new'),
      reviewRecord('session-ditutup', 'student-new', 'Mahasiswa Baru')))
      .resolves.toBeUndefined();
  });

  it('allows every signed-in user to read laboratories but only assistants to write', async () => {
    const student = environment.authenticatedContext('student-enrolled').firestore();
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const unauthenticated = environment.unauthenticatedContext().firestore();

    expect((await getDoc(doc(student, 'laboratories/lab-b'))).exists()).toBe(true);
    expect((await getDocs(collection(student, 'laboratories'))).size).toBe(2);
    expect((await getDoc(doc(odd, 'laboratories/lab-c'))).exists()).toBe(true);
    // Collection reads are allowed for any signed-in user because a list query
    // cannot apply per-document field validation without denying the whole query.
    expect((await getDocs(collection(odd, 'laboratories'))).size).toBe(2);
    await expect(getDoc(doc(unauthenticated, 'laboratories/lab-b')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(collection(unauthenticated, 'laboratories')))
      .rejects.toMatchObject({ code: 'permission-denied' });

    await expect(setDoc(doc(student, 'laboratories/lab-student'), laboratoryRecord('Laboratorium Siswa')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(student, 'laboratories/lab-b'), { radius: 100 }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-odd'), laboratoryRecord('Laboratorium Ganjil')))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'laboratories/lab-b'), { radius: 150 }))
      .resolves.toBeUndefined();
  });

  it('rejects laboratory writes that break the attribute contract', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    await expect(setDoc(doc(odd, 'laboratories/lab-radius-0'),
      laboratoryRecord('Lab Radius Nol', { radius: 0 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-radius-700'),
      laboratoryRecord('Lab Radius Besar', { radius: 700 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-radius-fraction'),
      laboratoryRecord('Lab Radius Pecahan', { radius: 12.5 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-lat'),
      laboratoryRecord('Lab Latitude', { latitude: 90.5 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-lng'),
      laboratoryRecord('Lab Longitude', { longitude: -180.5 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-lantai'),
      laboratoryRecord('Lab Lantai', { lantai: 0 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-extra'),
      laboratoryRecord('Lab Ekstra', { kapasitas: 30 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-lantai-tinggi'),
      laboratoryRecord('Lab Lantai Tinggi', { lantai: 7 })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'laboratories/lab-status-invalid'),
      laboratoryRecord('Lab Status Salah', { isActive: 'ya' })))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(odd, 'laboratories/lab-b')))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('lets assistants deactivate and reactivate a laboratory', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    await expect(setDoc(doc(odd, 'laboratories/lab-toggle'),
      laboratoryRecord('Lab Toggle', { isActive: false })))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'laboratories/lab-toggle'), { isActive: true }))
      .resolves.toBeUndefined();

    // Documents written before the activation feature keep working without the
    // field, because a missing isActive is treated as active.
    const legacy = laboratoryRecord('Lab Lama');
    delete (legacy as Record<string, unknown>).isActive;
    await expect(setDoc(doc(odd, 'laboratories/lab-legacy'), legacy))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'laboratories/lab-legacy'), { radius: 200 }))
      .resolves.toBeUndefined();
  });

  it('accepts laboratoryId on sessions only when the laboratory exists', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    expect((await getDoc(doc(odd, 'sessions/session-with-lab'))).exists()).toBe(true);
    await expect(setDoc(doc(odd, 'sessions/session-lab-missing'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1),
      laboratoryId: 'lab-tidak-ada',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-lab-valid'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1, 'terjadwal'),
      startsAt: Timestamp.fromMillis(Date.now()),
      endsAt: Timestamp.fromMillis(Date.now() + 3_600_000),
      laboratoryId: 'lab-b',
    })).resolves.toBeUndefined();
  });

  it('allows editing sessions that still reference an inactive laboratory', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    await environment.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), 'laboratories/lab-b'), { isActive: false });
    });

    const changes = {
      startsAt: Timestamp.fromMillis(Date.now() + 60_000),
      endsAt: Timestamp.fromMillis(Date.now() + 3_660_000),
    };

    await expect(updateDoc(doc(odd, 'sessions/session-edit-inactive-lab'), {
      ...changes,
      laboratoryId: 'lab-b',
    })).resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'sessions/session-edit-inactive-lab'), {
      ...changes,
      laboratoryId: 'lab-c',
    })).resolves.toBeUndefined();
  });

  it('accepts scheduleId on sessions only when the schedule exists', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    await expect(setDoc(doc(odd, 'sessions/session-schedule-missing'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1),
      scheduleId: 'schedule-tidak-ada',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(odd, 'sessions/session-schedule-valid'), {
      ...sessionRecord('class-ganjil', 'asprak-odd', 1, 'terjadwal'),
      startsAt: Timestamp.fromMillis(Date.now()),
      endsAt: Timestamp.fromMillis(Date.now() + 3_600_000),
      scheduleId: 'schedule-ganjil',
    })).resolves.toBeUndefined();
  });

  it('allows editing sessions that still reference an inactive laboratory', async () => {
    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();

    await environment.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), 'laboratories/lab-b'), { isActive: false });
    });

    const changes = {
      startsAt: Timestamp.fromMillis(Date.now() + 60_000),
      endsAt: Timestamp.fromMillis(Date.now() + 3_660_000),
    };

    await expect(updateDoc(doc(odd, 'sessions/session-edit-inactive-lab'), {
      ...changes,
      laboratoryId: 'lab-b',
    })).resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'sessions/session-edit-inactive-lab'), {
      ...changes,
      laboratoryId: 'lab-c',
    })).resolves.toBeUndefined();
  });

  it('isolates fines and payments to their owner and denies all client writes', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, 'fines/session-ganjil_praktikan-odd'), {
        uid: 'praktikan-odd',
        sessionId: 'session-ganjil',
        attendanceId: 'session-ganjil_praktikan-odd',
        amount: 15000,
        currency: 'IDR',
        status: 'unpaid',
        createdAt: Timestamp.now(),
      });
      await setDoc(doc(adminDb, 'payments/pay-odd-1'), {
        fineId: 'session-ganjil_praktikan-odd',
        uid: 'praktikan-odd',
        sessionId: 'session-ganjil',
        gateway: 'midtrans',
        gatewayOrderId: 'TND-TEST-1',
        status: 'pending',
        amount: 15000,
        currency: 'IDR',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });

    const owner = environment.authenticatedContext('praktikan-odd').firestore();
    const other = environment.authenticatedContext('praktikan-even').firestore();

    expect((await getDoc(doc(owner, 'fines/session-ganjil_praktikan-odd'))).exists()).toBe(true);
    expect((await getDoc(doc(owner, 'payments/pay-odd-1'))).exists()).toBe(true);

    await expect(getDoc(doc(other, 'fines/session-ganjil_praktikan-odd'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(other, 'payments/pay-odd-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    await expect(updateDoc(doc(owner, 'fines/session-ganjil_praktikan-odd'), {
      status: 'paid',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(owner, 'payments/pay-odd-1'), {
      status: 'success',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(owner, 'payments/fake-payment'), {
      uid: 'praktikan-odd',
      status: 'success',
      amount: 15000,
      currency: 'IDR',
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('restricts asprak reads to assigned classes/schedules and blocks client writes to access collections', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, 'users/asprak-assigned'), {
        role: 'asprak',
        name: 'Asprak Assigned',
        email: 'asprak.assigned@example.test',
        authProvider: 'password',
      });
      await setDoc(doc(adminDb, 'asprakAssignments/lab-b_asprak-assigned'), {
        uid: 'asprak-assigned',
        laboratoryId: 'lab-b',
        classIds: ['class-ganjil'],
        scheduleIds: ['schedule-ganjil'],
        active: true,
      });
      await setDoc(doc(adminDb, 'asprakClassAccess/class-ganjil_asprak-assigned'), {
        uid: 'asprak-assigned',
        classId: 'class-ganjil',
        active: true,
      });
      await setDoc(doc(adminDb, 'asprakScheduleAccess/schedule-ganjil_asprak-assigned'), {
        uid: 'asprak-assigned',
        scheduleId: 'schedule-ganjil',
        active: true,
      });
    });

    const asprak = environment.authenticatedContext('asprak-assigned').firestore();

    expect((await getDoc(doc(asprak, 'classes/class-ganjil'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak, 'schedules/schedule-ganjil'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak, 'sessions/session-ganjil'))).exists()).toBe(true);

    await expect(getDoc(doc(asprak, 'classes/class-genap'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(setDoc(doc(asprak, 'asprakClassAccess/class-genap_asprak-assigned'), {
      uid: 'asprak-assigned',
      classId: 'class-genap',
      active: true,
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows enrolled praktikan to create permits and reviews on sessions with lab+schedule+catalog within 10 get/exists budget and enforces negative checks', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, 'sessions/session-ganjil-full-open'), {
        ...sessionRecord(
          'class-ganjil',
          'asprak-odd',
          1,
          'dibuka',
          Timestamp.fromMillis(Date.now() + 10 * 60_000),
          Timestamp.fromMillis(Date.now() + 70 * 60_000),
        ),
        laboratoryId: 'lab-b',
        scheduleId: 'schedule-ganjil',
      });
      await setDoc(doc(adminDb, 'sessions/session-ganjil-full-closed'), {
        ...sessionRecord(
          'class-ganjil',
          'asprak-odd',
          1,
          'ditutup',
          Timestamp.fromMillis(Date.now() - 70 * 60_000),
          Timestamp.fromMillis(Date.now() - 10 * 60_000),
        ),
        laboratoryId: 'lab-b',
        scheduleId: 'schedule-ganjil',
      });
    });

    const enrolled = environment.authenticatedContext('student-enrolled').firestore();
    const unregistered = environment.authenticatedContext('student-outside').firestore();

    const validPermit = permitRecord(
      'session-ganjil-full-open',
      'student-enrolled',
      'Mahasiswa Terdaftar',
    );
    const validReview = reviewRecord(
      'session-ganjil-full-closed',
      'student-enrolled',
      'Mahasiswa Terdaftar',
    );

    // Positif: lulus tanpa melampaui batas 10 get()/exists()
    await expect(
      setDoc(doc(enrolled, 'permits/session-ganjil-full-open_student-enrolled'), validPermit),
    ).resolves.toBeUndefined();
    await expect(
      setDoc(doc(enrolled, 'reviews/session-ganjil-full-closed_student-enrolled'), validReview),
    ).resolves.toBeUndefined();

    // Negatif 1: praktikan tanpa enrollment ditolak
    await expect(
      setDoc(doc(unregistered, 'permits/session-ganjil-full-open_student-outside'), {
        ...validPermit,
        studentId: 'student-outside',
        studentName: 'Mahasiswa Luar',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(doc(unregistered, 'reviews/session-ganjil-full-closed_student-outside'), {
        ...validReview,
        studentId: 'student-outside',
        studentName: 'Mahasiswa Luar',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Negatif 2: membuat atas nama praktikan lain ditolak
    await expect(
      setDoc(doc(enrolled, 'permits/session-ganjil-full-open_student-outside'), {
        ...validPermit,
        studentId: 'student-outside',
        studentName: 'Mahasiswa Luar',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(doc(enrolled, 'reviews/session-ganjil-full-closed_student-outside'), {
        ...validReview,
        studentId: 'student-outside',
        studentName: 'Mahasiswa Luar',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Negatif 3: status sesi tidak sesuai ditolak (permit pada sesi ditutup; review pada sesi dibuka)
    await expect(
      setDoc(doc(enrolled, 'permits/session-ganjil-full-closed_student-enrolled'), {
        ...validPermit,
        sessionId: 'session-ganjil-full-closed',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(doc(enrolled, 'reviews/session-ganjil-full-open_student-enrolled'), {
        ...validReview,
        sessionId: 'session-ganjil-full-open',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Negatif 4: field tambahan di luar hasOnly ditolak
    await expect(
      setDoc(doc(enrolled, 'permits/session-ganjil-full-open_student-enrolled-extra'), {
        ...validPermit,
        extraField: true,
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(doc(enrolled, 'reviews/session-ganjil-full-closed_student-enrolled-extra'), {
        ...validReview,
        extraField: true,
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows QR attendance before startsAt on opened session while keeping location attendance restricted to startsAt <= now', async () => {
    const token = 'B'.repeat(43);
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, 'sessions/session-early-qr'), {
        ...sessionRecord(
          'class-ganjil',
          'asprak-odd',
          1,
          'dibuka',
          Timestamp.fromMillis(Date.now() + 15 * 60_000),
          Timestamp.fromMillis(Date.now() + 75 * 60_000),
        ),
        laboratoryId: 'lab-b',
        scheduleId: 'schedule-ganjil',
      });
      await setDoc(doc(adminDb, 'attendanceQrTokens/session-early-qr'), {
        sessionId: 'session-early-qr',
        token,
        issuedBy: 'asprak-odd',
        issuedAt: Timestamp.fromMillis(Date.now() - 5_000),
        expiresAt: Timestamp.fromMillis(Date.now() + 120_000),
        revokedAt: null,
        revokedBy: null,
      });
      await setDoc(doc(adminDb, 'sessions/session-started-loc'), {
        ...sessionRecord(
          'class-ganjil',
          'asprak-odd',
          1,
          'dibuka',
          Timestamp.fromMillis(Date.now() - 5 * 60_000),
          Timestamp.fromMillis(Date.now() + 55 * 60_000),
        ),
        laboratoryId: 'lab-b',
        scheduleId: 'schedule-ganjil',
      });
    });

    const enrolled = environment.authenticatedContext('student-enrolled').firestore();

    // Sebelum startsAt: location ditolak, QR diterima
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-early-qr_student-enrolled'),
        attendanceRecord('session-early-qr', 'student-enrolled', 'Mahasiswa Terdaftar', 'location'),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-early-qr_student-enrolled'),
        attendanceRecord('session-early-qr', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).resolves.toBeUndefined();

    // Setelah startsAt: location diterima (memastikan tidak terkena batas 1000 ekspresi)
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-started-loc_student-enrolled'),
        attendanceRecord('session-started-loc', 'student-enrolled', 'Mahasiswa Terdaftar', 'location'),
      ),
    ).resolves.toBeUndefined();
  });

  it('allows enrolled praktikan to read attendanceQrTokens on full session (lab+schedule+catalog) within 10 get/exists budget and enforces QR negative cases', async () => {
    const token = 'C'.repeat(43);
    const now = Date.now();
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      const seedQrSession = async (
        id: string,
        status: 'dibuka' | 'ditutup',
        startsAtMs: number,
        endsAtMs: number,
        qrPatch: Record<string, unknown> = {},
      ) => {
        await setDoc(doc(adminDb, 'sessions', id), {
          ...sessionRecord(
            'class-ganjil',
            'asprak-odd',
            1,
            status,
            Timestamp.fromMillis(startsAtMs),
            Timestamp.fromMillis(endsAtMs),
          ),
          laboratoryId: 'lab-b',
          scheduleId: 'schedule-ganjil',
        });
        await setDoc(doc(adminDb, 'attendanceQrTokens', id), {
          sessionId: id,
          token,
          issuedBy: 'asprak-odd',
          issuedAt: Timestamp.fromMillis(now - 5_000),
          expiresAt: Timestamp.fromMillis(now + 120_000),
          revokedAt: null,
          revokedBy: null,
          ...qrPatch,
        });
      };

      await seedQrSession('session-qr-active', 'dibuka', now - 5 * 60_000, now + 55 * 60_000);
      await seedQrSession('session-qr-revoked', 'dibuka', now - 5 * 60_000, now + 55 * 60_000, {
        revokedAt: Timestamp.fromMillis(now - 1_000),
        revokedBy: 'asprak-odd',
      });
      await seedQrSession('session-qr-expired', 'dibuka', now - 5 * 60_000, now + 55 * 60_000, {
        expiresAt: Timestamp.fromMillis(now - 1_000),
      });
      await seedQrSession('session-qr-closed', 'ditutup', now - 60 * 60_000, now - 5 * 60_000);
    });

    const enrolled = environment.authenticatedContext('student-enrolled').firestore();
    const unenrolled = environment.authenticatedContext('student-outside').firestore();

    // Positif: praktikan terdaftar dapat membaca attendanceQrTokens pada sesi lengkap (lab+schedule+catalog)
    const tokenSnap = await getDoc(doc(enrolled, 'attendanceQrTokens/session-qr-active'));
    expect(tokenSnap.exists()).toBe(true);

    // Negatif read token: tanpa enrollment & sesi ditutup ditolak
    await expect(
      getDoc(doc(unenrolled, 'attendanceQrTokens/session-qr-active')),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      getDoc(doc(enrolled, 'attendanceQrTokens/session-qr-closed')),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Positif create attendance QR (sesudah startsAt) -> lulus
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-qr-active_student-enrolled'),
        attendanceRecord('session-qr-active', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).resolves.toBeUndefined();

    // Negatif: duplikat presensi -> ditolak
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-qr-active_student-enrolled'),
        attendanceRecord('session-qr-active', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Negatif: QR dicabut, QR kedaluwarsa, tanpa enrollment, sesi ditutup -> ditolak
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-qr-revoked_student-enrolled'),
        attendanceRecord('session-qr-revoked', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-qr-expired_student-enrolled'),
        attendanceRecord('session-qr-expired', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(
        doc(unenrolled, 'attendances/session-qr-active_student-outside'),
        attendanceRecord('session-qr-active', 'student-outside', 'Mahasiswa Luar', 'qr', token),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      setDoc(
        doc(enrolled, 'attendances/session-qr-closed_student-enrolled'),
        attendanceRecord('session-qr-closed', 'student-enrolled', 'Mahasiswa Terdaftar', 'qr', token),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows owning assistant and aslab to manage schedules and sessions while rejecting non-owners and invalid transitions', async () => {
    const now = Date.now();
    await environment.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, 'users', 'aslab-admin'), {
        role: 'aslab',
        name: 'Aslab Admin',
        email: 'aslab.admin@example.test',
        authProvider: 'password',
        active: true,
      });
      await setDoc(doc(adminDb, 'sessions', 'session-expired-terjadwal'), sessionRecord(
        'class-ganjil',
        'asprak-odd',
        1,
        'terjadwal',
        Timestamp.fromMillis(now - 120 * 60_000),
        Timestamp.fromMillis(now - 60 * 60_000),
      ));
    });

    const odd = environment.authenticatedContext('asprak-odd', {
      assistantSemesterParity: 'ganjil',
    }).firestore();
    const even = environment.authenticatedContext('asprak-even', {
      assistantSemesterParity: 'genap',
    }).firestore();
    const aslab = environment.authenticatedContext('aslab-admin').firestore();

    const validLabSchedule = {
      classId: 'class-ganjil',
      courseId: 'course-1',
      dayOfWeek: 3,
      startTime: '09:00',
      endTime: '11:00',
      laboratoryId: 'lab-b',
      jumlahPertemuan: 14,
      semesterParity: 'ganjil',
      assistantUid: 'asprak-odd',
    };

    // --- Schedules: Asisten pemilik ---
    await expect(setDoc(doc(odd, 'schedules/sched-odd-new'), validLabSchedule))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(odd, 'schedules/sched-odd-new'), {
      startTime: '10:00',
      endTime: '12:00',
      jumlahPertemuan: 12,
    })).resolves.toBeUndefined();

    // --- Schedules: Asisten bukan pemilik ditolak ---
    await expect(setDoc(doc(even, 'schedules/sched-even-forged'), validLabSchedule))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(even, 'schedules/sched-odd-new'), {
      startTime: '13:00',
      endTime: '15:00',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'schedules/sched-odd-new')))
      .rejects.toMatchObject({ code: 'permission-denied' });

    await expect(deleteDoc(doc(odd, 'schedules/sched-odd-new')))
      .resolves.toBeUndefined();

    // --- Schedules: Aslab (validSchedule) ---
    await expect(setDoc(doc(aslab, 'schedules/sched-aslab-new'), validLabSchedule))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(aslab, 'schedules/sched-aslab-new'), {
      laboratoryId: 'lab-c',
      dayOfWeek: 4,
    })).resolves.toBeUndefined();
    // Negatif validSchedule: lab tidak ada, course tidak cocok, field ilegal, jumlahPertemuan diluar batas
    await expect(setDoc(doc(aslab, 'schedules/sched-aslab-bad-lab'), {
      ...validLabSchedule,
      laboratoryId: 'lab-missing',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'schedules/sched-aslab-bad-course'), {
      ...validLabSchedule,
      courseId: 'course-2',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'schedules/sched-aslab-extra'), {
      ...validLabSchedule,
      extraField: true,
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(aslab, 'schedules/sched-aslab-bad-count'), {
      ...validLabSchedule,
      jumlahPertemuan: 25,
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(aslab, 'schedules/sched-aslab-new')))
      .resolves.toBeUndefined();

    // --- Sessions: Asisten pemilik (buat, ganti sesi, buka, tutup, hapus) ---
    const newSessionPayload = {
      ...sessionRecord(
        'class-ganjil',
        'asprak-odd',
        1,
        'terjadwal',
        Timestamp.fromMillis(now + 30 * 60_000),
        Timestamp.fromMillis(now + 150 * 60_000),
      ),
      laboratoryId: 'lab-b',
      scheduleId: 'schedule-ganjil',
    };
    await expect(setDoc(doc(odd, 'sessions/session-odd-flow'), newSessionPayload))
      .resolves.toBeUndefined();
    // Ganti sesi (waktu & lab)
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), {
      startsAt: Timestamp.fromMillis(now + 60 * 60_000),
      endsAt: Timestamp.fromMillis(now + 180 * 60_000),
      laboratoryId: 'lab-c',
    })).resolves.toBeUndefined();
    // Transisi tidak valid: terjadwal -> ditutup ditolak
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), { status: 'ditutup' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    // Asisten bukan pemilik ditolak membuka/mengubah/menghapus
    await expect(updateDoc(doc(even, 'sessions/session-odd-flow'), { status: 'dibuka' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(even, 'sessions/session-odd-flow')))
      .rejects.toMatchObject({ code: 'permission-denied' });
    // Buka sesi: terjadwal -> dibuka
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), { status: 'dibuka' }))
      .resolves.toBeUndefined();
    // Transisi tidak valid: dibuka -> terjadwal ditolak
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), { status: 'terjadwal' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    // Tutup sesi: dibuka -> ditutup
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), { status: 'ditutup' }))
      .resolves.toBeUndefined();
    // Transisi tidak valid: ditutup -> dibuka ditolak
    await expect(updateDoc(doc(odd, 'sessions/session-odd-flow'), { status: 'dibuka' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    // Membuka sesi terjadwal yang sudah melewati endsAt ditolak
    await expect(updateDoc(doc(odd, 'sessions/session-expired-terjadwal'), { status: 'dibuka' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(odd, 'sessions/session-odd-flow')))
      .resolves.toBeUndefined();

    // --- Sessions: Aslab (buat, ganti sesi, buka, tutup, hapus, dan transisi tidak valid ditolak) ---
    await expect(setDoc(doc(aslab, 'sessions/session-aslab-flow'), newSessionPayload))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(aslab, 'sessions/session-aslab-flow'), {
      startsAt: Timestamp.fromMillis(now + 45 * 60_000),
      endsAt: Timestamp.fromMillis(now + 165 * 60_000),
      laboratoryId: 'lab-c',
    })).resolves.toBeUndefined();
    await expect(updateDoc(doc(aslab, 'sessions/session-aslab-flow'), { status: 'ditutup' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(aslab, 'sessions/session-aslab-flow'), { status: 'dibuka' }))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(aslab, 'sessions/session-aslab-flow'), { status: 'ditutup' }))
      .resolves.toBeUndefined();
    await expect(updateDoc(doc(aslab, 'sessions/session-aslab-flow'), { status: 'dibuka' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(aslab, 'sessions/session-aslab-flow')))
      .resolves.toBeUndefined();
  });
});
