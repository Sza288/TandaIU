import {
  doc,
  getDoc,
  onSnapshot,
} from 'firebase/firestore';

import {
  addStudentToSchedule,
  firestoreEnrollmentReader,
  removeStudentFromSchedule,
  subscribeToScheduleRoster,
  transferStudentSchedule,
} from '../services/enrollmentService';

const mockCurrentUser: { uid: string; getIdToken: jest.Mock } = {
  uid: 'aslab-1',
  getIdToken: jest.fn().mockResolvedValue('mock-id-token'),
};
let mockHasAuthenticatedUser = true;
const mockInvokeBackend = jest.fn();
let mockTransportMode: 'worker' | 'functions' = 'worker';

jest.mock('../lib/firebase', () => ({
  auth: {
    get currentUser() {
      return mockHasAuthenticatedUser ? mockCurrentUser : null;
    },
  },
  db: { name: 'mock-firestore' },
  functions: {},
}));

jest.mock('../services/backendClient', () => ({
  createBackendCallable: jest.fn((name: string) => (payload: unknown) => mockInvokeBackend(name, payload)),
  getBackendTransportMode: jest.fn(() => mockTransportMode),
}));

jest.mock('firebase/firestore', () => ({
  ...jest.requireActual('firebase/firestore'),
  collection: jest.fn(),
  doc: jest.fn((_db: unknown, collectionName: string, id: string) => ({
    path: `${collectionName}/${id}`,
    collectionName,
    id,
  })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockHasAuthenticatedUser = true;
  mockCurrentUser.uid = 'aslab-1';
  mockTransportMode = 'worker';
  mockInvokeBackend.mockResolvedValue({ ok: true });
});

describe('enrollmentService Worker integration', () => {
  it('routes addStudentToSchedule to Worker endpoint without direct Firestore writes', async () => {
    await addStudentToSchedule({ praktikanUid: 'student-1', scheduleId: 'schedule-1' });

    expect(mockInvokeBackend).toHaveBeenCalledWith('addStudentToSchedule', {
      praktikanUid: 'student-1',
      scheduleId: 'schedule-1',
    });
  });

  it('routes removeStudentFromSchedule and transferStudentSchedule to Worker endpoints', async () => {
    await removeStudentFromSchedule({ praktikanUid: 'student-1', scheduleId: 'schedule-1' });
    expect(mockInvokeBackend).toHaveBeenCalledWith('removeStudentFromSchedule', {
      praktikanUid: 'student-1',
      scheduleId: 'schedule-1',
    });

    await transferStudentSchedule({
      praktikanUid: 'student-1',
      toScheduleId: 'schedule-2',
      fromClassId: 'class-1',
    });
    expect(mockInvokeBackend).toHaveBeenCalledWith('transferStudentSchedule', {
      praktikanUid: 'student-1',
      toScheduleId: 'schedule-2',
      fromClassId: 'class-1',
    });
  });

  it('rejects unauthenticated callers before invoking backend', async () => {
    mockHasAuthenticatedUser = false;

    await expect(
      addStudentToSchedule({ praktikanUid: 'student-1', scheduleId: 'schedule-1' }),
    ).rejects.toThrow(/Sesi Aslab/i);
    await expect(
      removeStudentFromSchedule({ praktikanUid: 'student-1', scheduleId: 'schedule-1' }),
    ).rejects.toThrow(/Sesi Aslab/i);
    await expect(
      transferStudentSchedule({ praktikanUid: 'student-1', toScheduleId: 'schedule-2' }),
    ).rejects.toThrow(/Sesi Aslab/i);
    expect(mockInvokeBackend).not.toHaveBeenCalled();
  });

  it('routes Asisten/Asprak session roster read to Worker and handles rosterSignals permission-denied', async () => {
    mockCurrentUser.uid = 'asprak-1';
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'asprak', active: true }),
    });
    const expectedRoster = {
      sessionId: 'session-1',
      classId: 'class-1',
      scheduleId: 'schedule-1',
      roster: [{
        enrollmentId: 'class-1_student-1',
        praktikanId: 'student-1',
        praktikanName: 'Budi',
        name: 'Budi',
        studentCode: '12345',
        classId: 'class-1',
        scheduleId: 'schedule-1',
      }],
      requiresManualReview: false,
    };
    mockInvokeBackend.mockResolvedValue(expectedRoster);

    const roster = await firestoreEnrollmentReader.readSessionRoster('session-1');
    expect(mockInvokeBackend).toHaveBeenCalledWith('readSessionRoster', { sessionId: 'session-1' });
    expect(roster).toEqual(expectedRoster);

    (onSnapshot as jest.Mock).mockImplementation((_ref, _onNext, onError) => {
      onError({ code: 'permission-denied' });
      return () => undefined;
    });

    const received: unknown[] = [];
    const errors: string[] = [];
    const unsubscribe = subscribeToScheduleRoster(
      { sessionId: 'session-1', scheduleId: 'schedule-1', classId: 'class-1' },
      (data) => received.push(data),
      (msg) => errors.push(msg),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    unsubscribe();

    expect(doc).toHaveBeenCalledWith(expect.anything(), 'rosterSignals', 'schedule-1');
    expect(received).toEqual([expectedRoster]);
    expect(errors).toEqual([]);
  });
});
