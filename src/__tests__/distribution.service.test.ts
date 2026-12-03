import { getDocs, runTransaction } from 'firebase/firestore';

import {
  assignAsprakToClass,
  enrollMultiplePraktikansToClass,
  enrollPraktikanToClass,
  transferAsprakBetweenClasses,
  transferPraktikanBetweenClasses,
} from '../services/distributionService';

const mockAuthState: { currentUser: { uid: string } | null } = {
  currentUser: { uid: 'aslab-uid' },
};

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((_db: unknown, path: string) => ({ path })),
  doc: jest.fn((_db: unknown, collectionPath: string, id: string) => ({
    id,
    path: `${collectionPath}/${id}`,
  })),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn((target: unknown) => target),
  runTransaction: jest.fn(),
  where: jest.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
}));

jest.mock('../lib/firebase', () => ({
  db: {},
  get auth() {
    return mockAuthState;
  },
}));

type DocStore = Record<string, Record<string, unknown> | undefined>;

function setupMockFirestore(initialDocs: DocStore) {
  const store: DocStore = { ...initialDocs };
  const setCalls: { path: string; data: Record<string, unknown> }[] = [];
  const deleteCalls: string[] = [];

  (getDocs as jest.Mock).mockImplementation(async (q: { path?: string }) => {
    const prefix = `${q?.path ?? ''}/`;
    const docs = Object.entries(store)
      .filter(([key, val]) => key.startsWith(prefix) && val !== undefined)
      .map(([key, val]) => ({
        id: key.slice(prefix.length),
        data: () => val as Record<string, unknown>,
      }));
    return { docs };
  });

  (runTransaction as jest.Mock).mockImplementation(
    async (_db: unknown, callback: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        get: jest.fn(async (ref: { path: string }) => ({
          exists: () => store[ref.path] !== undefined,
          data: () => store[ref.path] ?? {},
        })),
        set: jest.fn((ref: { path: string }, data: Record<string, unknown>) => {
          store[ref.path] = data;
          setCalls.push({ path: ref.path, data });
        }),
        delete: jest.fn((ref: { path: string }) => {
          delete store[ref.path];
          deleteCalls.push(ref.path);
        }),
      };
      return callback(tx);
    },
  );

  return { store, setCalls, deleteCalls };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthState.currentUser = { uid: 'aslab-uid' };
});

describe('distributionService — Praktikan per kelas', () => {
  it('mendaftarkan single & multiple praktikan ke enrollments/{classId}_{uid}', async () => {
    const { store } = setupMockFirestore({
      'users/aslab-uid': { role: 'aslab', active: true },
      'classes/class-a': {
        courseId: 'IF301',
        className: 'A',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'studentDirectory/mhs-1': {
        name: 'Andi Pratama',
        studentCode: '24060124120001',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'studentDirectory/mhs-2': {
        name: 'Siti Rahma',
        studentCode: '24060124120002',
        semester: 3,
        semesterParity: 'ganjil',
      },
    });

    await enrollPraktikanToClass({ classId: 'class-a', praktikanUid: 'mhs-1' });
    expect(store['enrollments/class-a_mhs-1']).toMatchObject({
      praktikanId: 'mhs-1',
      praktikanName: 'Andi Pratama',
      studentCode: '24060124120001',
      classId: 'class-a',
      courseId: 'IF301',
      semester: 3,
    });

    const batch = await enrollMultiplePraktikansToClass({
      classId: 'class-a',
      praktikanUids: ['mhs-1', 'mhs-2'],
    });
    expect(batch.succeeded).toBe(1);
    expect(batch.failed).toHaveLength(1);
    expect(store['enrollments/class-a_mhs-2']).toBeDefined();
  });

  it('memindahkan praktikan antar-kelas pada mata kuliah yang sama secara atomik', async () => {
    const { store, deleteCalls } = setupMockFirestore({
      'users/aslab-uid': { role: 'aslab', active: true },
      'classes/class-a': {
        courseId: 'IF301',
        className: 'A',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'classes/class-b': {
        courseId: 'IF301',
        className: 'B',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'studentDirectory/mhs-1': {
        name: 'Andi Pratama',
        studentCode: '24060124120001',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'enrollments/class-a_mhs-1': {
        praktikanId: 'mhs-1',
        praktikanName: 'Andi Pratama',
        studentCode: '24060124120001',
        classId: 'class-a',
        courseId: 'IF301',
        semester: 3,
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    });

    await transferPraktikanBetweenClasses({
      praktikanUid: 'mhs-1',
      fromClassId: 'class-a',
      toClassId: 'class-b',
    });

    expect(deleteCalls).toContain('enrollments/class-a_mhs-1');
    expect(store['enrollments/class-a_mhs-1']).toBeUndefined();
    expect(store['enrollments/class-b_mhs-1']).toMatchObject({
      praktikanId: 'mhs-1',
      classId: 'class-b',
      courseId: 'IF301',
    });
  });
});

describe('distributionService — Asprak per kelas (maks. 2 per kelas)', () => {
  it('mengizinkan hingga 2 Asprak aktif per kelas dan menolak Asprak ke-3', async () => {
    const { store } = setupMockFirestore({
      'users/aslab-uid': { role: 'aslab', active: true },
      'classes/class-a': {
        courseId: 'IF301',
        className: 'A',
        semester: 3,
        semesterParity: 'ganjil',
      },
    });

    await assignAsprakToClass({ classId: 'class-a', uid: 'asprak-1' });
    await assignAsprakToClass({ classId: 'class-a', uid: 'asprak-2' });

    expect(store['asprakAssignments/class-a_asprak-1']).toMatchObject({
      uid: 'asprak-1',
      classId: 'class-a',
      classIds: ['class-a'],
      active: true,
    });
    expect(store['asprakAssignments/class-a_asprak-2']).toMatchObject({
      uid: 'asprak-2',
      classId: 'class-a',
      classIds: ['class-a'],
      active: true,
    });

    await expect(
      assignAsprakToClass({ classId: 'class-a', uid: 'asprak-3' }),
    ).rejects.toThrow(/maksimal 2 Asprak/i);
  });

  it('menolak transfer Asprak ke kelas tujuan yang sudah berisi 2 Asprak aktif', async () => {
    setupMockFirestore({
      'users/aslab-uid': { role: 'aslab', active: true },
      'classes/class-a': {
        courseId: 'IF301',
        className: 'A',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'classes/class-b': {
        courseId: 'IF301',
        className: 'B',
        semester: 3,
        semesterParity: 'ganjil',
      },
      'asprakAssignments/class-a_asprak-1': {
        uid: 'asprak-1',
        classId: 'class-a',
        classIds: ['class-a'],
        scheduleIds: [],
        active: true,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
      'asprakAssignments/class-b_asprak-2': {
        uid: 'asprak-2',
        classId: 'class-b',
        classIds: ['class-b'],
        scheduleIds: [],
        active: true,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
      'asprakAssignments/class-b_asprak-3': {
        uid: 'asprak-3',
        classId: 'class-b',
        classIds: ['class-b'],
        scheduleIds: [],
        active: true,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
    });

    await expect(
      transferAsprakBetweenClasses({
        uid: 'asprak-1',
        fromClassId: 'class-a',
        toClassId: 'class-b',
      }),
    ).rejects.toThrow(/maksimal 2 Asprak/i);
  });
});
