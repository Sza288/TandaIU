import {
  describePraktikanEnrollmentError,
  getSemesterParity,
  isValidSemester,
  mapPraktikanEnrollment,
} from '../services/praktikanEnrollmentService';

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));

jest.mock('../lib/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

describe('getSemesterParity', () => {
  it('maps odd semesters to ganjil and even semesters to genap', () => {
    expect(getSemesterParity(1)).toBe('ganjil');
    expect(getSemesterParity(2)).toBe('genap');
    expect(getSemesterParity(7)).toBe('ganjil');
    expect(getSemesterParity(8)).toBe('genap');
  });
});

describe('isValidSemester', () => {
  it('accepts positive safe integers only', () => {
    expect(isValidSemester(1)).toBe(true);
    expect(isValidSemester(8)).toBe(true);
    expect(isValidSemester(0)).toBe(false);
    expect(isValidSemester(-2)).toBe(false);
    expect(isValidSemester(1.5)).toBe(false);
    expect(isValidSemester('3')).toBe(false);
    expect(isValidSemester(Number.NaN)).toBe(false);
    expect(isValidSemester(undefined)).toBe(false);
  });
});

describe('mapPraktikanEnrollment', () => {
  it('maps a complete Firestore document', () => {
    const record = mapPraktikanEnrollment('uid-1', {
      uid: 'uid-1',
      name: '  Nabila Putri ',
      email: ' nabila@example.com ',
      studentCode: ' 211201 ',
      semester: 3,
      semesterParity: 'ganjil',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
    });

    expect(record).toEqual({
      id: 'uid-1',
      uid: 'uid-1',
      name: 'Nabila Putri',
      email: 'nabila@example.com',
      studentCode: '211201',
      semester: 3,
      semesterParity: 'ganjil',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
    });
  });

  it('falls back to safe defaults for incomplete data', () => {
    const record = mapPraktikanEnrollment('uid-2', {
      status: 'unknown',
      semester: 'not-a-number',
      semesterParity: 'unknown',
    });

    expect(record.uid).toBe('uid-2');
    expect(record.semester).toBe(1);
    expect(record.semesterParity).toBe('ganjil');
    expect(record.status).toBe('pending');
    expect(record.decidedAt).toBeNull();
    expect(record.decidedBy).toBeNull();
    expect(record.rejectionReason).toBeNull();
  });

  it('keeps accepted and rejected decisions with their reason', () => {
    const rejected = mapPraktikanEnrollment('uid-3', {
      uid: 'uid-3',
      name: 'Budi',
      email: 'budi@example.com',
      studentCode: '211202',
      semester: 2,
      semesterParity: 'genap',
      status: 'rejected',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      decidedAt: '2026-01-02T00:00:00.000Z',
      decidedBy: 'aslab-1',
      rejectionReason: 'NIM tidak sesuai',
    });

    expect(rejected.status).toBe('rejected');
    expect(rejected.semesterParity).toBe('genap');
    expect(rejected.decidedBy).toBe('aslab-1');
    expect(rejected.rejectionReason).toBe('NIM tidak sesuai');
  });
});

describe('describePraktikanEnrollmentError', () => {
  it('explains permission-denied errors', () => {
    expect(describePraktikanEnrollmentError({ code: 'permission-denied' })).toContain(
      'Firestore Rules',
    );
  });

  it('explains connectivity errors', () => {
    expect(describePraktikanEnrollmentError({ code: 'unavailable' })).toContain('koneksi');
  });

  it('surfaces a plain error message when available', () => {
    expect(describePraktikanEnrollmentError(new Error('Gagal khusus'))).toBe('Gagal khusus');
  });

  it('uses a generic fallback for unknown errors', () => {
    expect(describePraktikanEnrollmentError(null)).toContain('Coba lagi');
  });
});
