import {
  buildPermitLookup,
  calculateMonitoringStats,
  createEnrollmentRosterAdapter,
  createMockEnrollmentReader,
  createMockScheduleRosterSubscription,
  getPermitDocId,
  getRosterUnavailableMessage,
  isAsprakAuthorizedForSession,
  mergeSessionAttendanceMonitoring,
  resolveAttendanceRosterSubscription,
  ROSTER_MANUAL_REVIEW_MESSAGE,
  type MonitoringPermitRecord,
  type ScheduleRosterSubscription,
  type SessionEnrollmentRoster,
} from './attendanceMonitoring';
import type { AttendanceRecord } from '../../services/attendanceService';

const SESSION_ID = 'ses-01';

const sampleRoster: SessionEnrollmentRoster = {
  sessionId: SESSION_ID,
  classId: 'cls-1',
  scheduleId: 'sch-1',
  requiresManualReview: false,
  roster: [
    {
      enrollmentId: 'cls-1_u1',
      praktikanId: 'u1',
      praktikanName: 'Andi Pratama',
      name: 'Andi Pratama',
      studentCode: '24060124120001',
      classId: 'cls-1',
      scheduleId: 'sch-1',
    },
    {
      enrollmentId: 'cls-1_u2',
      praktikanId: 'u2',
      praktikanName: 'Budi Santoso',
      name: 'Budi Santoso',
      studentCode: '24060124120002',
      classId: 'cls-1',
      scheduleId: 'sch-1',
    },
    {
      enrollmentId: 'cls-1_u3',
      praktikanId: 'u3',
      praktikanName: 'Citra Lestari',
      name: 'Citra Lestari',
      studentCode: '24060124120003',
      classId: 'cls-1',
      scheduleId: 'sch-1',
    },
    {
      enrollmentId: 'cls-1_u4',
      praktikanId: 'u4',
      praktikanName: 'Dewi Anggraini',
      name: 'Dewi Anggraini',
      studentCode: '24060124120004',
      classId: 'cls-1',
      scheduleId: 'sch-1',
    },
    {
      enrollmentId: 'cls-1_u5',
      praktikanId: 'u5',
      praktikanName: 'Eko Wijaya',
      name: 'Eko Wijaya',
      studentCode: '24060124120005',
      classId: 'cls-1',
      scheduleId: 'sch-1',
    },
  ],
};

describe('attendanceMonitoring (S4-SRS-17)', () => {
  it('menggabungkan roster, attendance, dan permit menjadi hadir, izin, dibatalkan, dan tidak hadir', () => {
    const attendances: AttendanceRecord[] = [
      {
        id: 'ses-01_u1',
        sessionId: SESSION_ID,
        praktikanId: 'u1',
        praktikanName: 'Andi Pratama',
        attendedAt: '2026-12-01T08:02:00.000Z',
        status: 'hadir',
      },
      {
        id: 'ses-01_u2',
        sessionId: SESSION_ID,
        praktikanId: 'u2',
        praktikanName: 'Budi Santoso',
        attendedAt: '2026-12-01T08:05:00.000Z',
        status: 'izin',
      },
      {
        id: 'ses-01_u3',
        sessionId: SESSION_ID,
        praktikanId: 'u3',
        praktikanName: 'Citra Lestari',
        attendedAt: '2026-12-01T08:01:00.000Z',
        status: 'dibatalkan',
        cancelReason: 'Lokasi tidak valid',
      },
      {
        id: 'ses-lain_u4',
        sessionId: 'ses-lain',
        praktikanId: 'u4',
        praktikanName: 'Dewi Anggraini',
        attendedAt: '2026-12-01T08:00:00.000Z',
        status: 'hadir',
      },
    ];

    const permits: MonitoringPermitRecord[] = [
      {
        id: getPermitDocId(SESSION_ID, 'u2'),
        sessionId: SESSION_ID,
        studentId: 'u2',
        status: 'approved',
      },
      {
        id: getPermitDocId(SESSION_ID, 'u4'),
        sessionId: SESSION_ID,
        studentId: 'u4',
        status: 'approved',
      },
      {
        id: getPermitDocId(SESSION_ID, 'u5'),
        sessionId: SESSION_ID,
        studentId: 'u5',
        status: 'pending',
      },
    ];

    const items = mergeSessionAttendanceMonitoring({
      sessionId: SESSION_ID,
      roster: sampleRoster,
      attendances,
      permits,
    });

    expect(items.map((item) => [item.praktikanId, item.status, item.canCancel])).toEqual([
      ['u1', 'hadir', true],
      ['u2', 'izin', false],
      ['u3', 'dibatalkan', false],
      ['u4', 'izin', false],
      ['u5', 'tidak_hadir', false],
    ]);

    expect(items[3].attendance).toBeUndefined();
    expect(items[3].permitStatus).toBe('approved');
    expect(items[4].attendance).toBeUndefined();
    expect(items[4].permitStatus).toBe('pending');

    expect(calculateMonitoringStats(items)).toEqual({
      total: 5,
      hadir: 1,
      izin: 2,
      dibatalkan: 1,
      tidakHadir: 1,
    });
  });

  it('tetap menampilkan presensi tersimpan jika berada di luar roster jadwal', () => {
    const attendances: AttendanceRecord[] = [
      {
        id: 'ses-01_u99',
        sessionId: SESSION_ID,
        praktikanId: 'u99',
        praktikanName: 'Zaki Legacy',
        attendedAt: '2026-12-01T08:03:00.000Z',
        status: 'hadir',
      },
    ];

    const items = mergeSessionAttendanceMonitoring({
      sessionId: SESSION_ID,
      roster: { ...sampleRoster, roster: [] },
      attendances,
      permits: [],
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      praktikanId: 'u99',
      praktikanName: 'Zaki Legacy',
      status: 'hadir',
      inRoster: false,
      canCancel: true,
    });
  });

  it('membaca permit lookup secara read-only lewat sessionId dan uid/studentId/id', () => {
    const lookup = buildPermitLookup(SESSION_ID, [
      { id: 'ses-01_u1', sessionId: SESSION_ID, status: 'rejected' },
      { sessionId: SESSION_ID, praktikanId: 'u2', status: 'approved' },
      { sessionId: 'ses-other', studentId: 'u3', status: 'approved' },
    ]);

    expect(lookup.get('ses-01_u1')?.status).toBe('rejected');
    expect(lookup.get('ses-01_u2')?.status).toBe('approved');
    expect(lookup.get('ses-01_u3')).toBeUndefined();
  });

  it('membatasi otorisasi kelola presensi hanya untuk Asprak/Asisten pemilik sesi', () => {
    expect(
      isAsprakAuthorizedForSession(
        { uid: 'asprak-1', role: 'asprak' },
        { assistantUid: 'asprak-1' },
      ),
    ).toBe(true);
    expect(
      isAsprakAuthorizedForSession(
        { uid: 'asisten-1', role: 'asisten' },
        { assistantUid: 'asisten-1' },
      ),
    ).toBe(true);
    expect(
      isAsprakAuthorizedForSession(
        { uid: 'asprak-2', role: 'asprak' },
        { assistantUid: 'asprak-1' },
      ),
    ).toBe(false);
    expect(
      isAsprakAuthorizedForSession(
        { uid: 'asprak-1', role: 'aslab' },
        { assistantUid: 'asprak-1' },
      ),
    ).toBe(false);
    expect(
      isAsprakAuthorizedForSession(
        { uid: 'asprak-1', role: 'praktikan' },
        { assistantUid: 'asprak-1' },
      ),
    ).toBe(false);
  });

  it('menyediakan mock EnrollmentReader dan titik injeksi adapter subscribeToScheduleRoster', async () => {
    const reader = createMockEnrollmentReader({ [SESSION_ID]: sampleRoster });
    const loaded = await reader.readSessionRoster(SESSION_ID);
    expect(loaded.roster).toHaveLength(5);

    const empty = await reader.readSessionRoster('tidak-ada');
    expect(empty.roster).toEqual([]);

    const mockSubscribe = createMockScheduleRosterSubscription({ [SESSION_ID]: sampleRoster });
    const adapter = createEnrollmentRosterAdapter(mockSubscribe);

    await new Promise<void>((resolve, reject) => {
      const unsubscribe = adapter(
        { sessionId: SESSION_ID, classId: 'cls-1', scheduleId: 'sch-1' },
        (roster) => {
          expect(roster.scheduleId).toBe('sch-1');
          expect(roster.roster).toHaveLength(5);
          unsubscribe();
          resolve();
        },
        (message) => reject(new Error(message)),
      );
    });
  });
});

describe('attendance roster subscription selection', () => {
  const mockSubscription: ScheduleRosterSubscription = (_params, onData) => {
    onData(sampleRoster);
    return () => undefined;
  };

  it('mode mock memakai subscription mock apa adanya', () => {
    const firestoreSubscription: ScheduleRosterSubscription = () => () => undefined;
    expect(
      resolveAttendanceRosterSubscription('mock', { firestoreSubscription, mockSubscription }),
    ).toBe(mockSubscription);
  });

  it('mode firestore memakai adapter dan meneruskan classId serta scheduleId', async () => {
    const received: unknown[] = [];
    const firestoreSubscription: ScheduleRosterSubscription = (params, onData) => {
      received.push(params);
      onData(sampleRoster);
      return () => undefined;
    };
    const resolved = resolveAttendanceRosterSubscription('firestore', {
      firestoreSubscription,
      mockSubscription,
    });
    const params = { sessionId: SESSION_ID, classId: 'cls-1', scheduleId: 'sch-1' };

    expect(resolved).not.toBe(firestoreSubscription);
    await new Promise<void>((resolve, reject) => {
      resolved(
        params,
        (roster) => {
          expect(roster).toBe(sampleRoster);
          resolve();
        },
        (message) => reject(new Error(message)),
      );
    });
    expect(received).toEqual([params]);
  });

  it('classId kosong menghasilkan pesan pemeriksaan manual', () => {
    expect(getRosterUnavailableMessage('')).toBe(ROSTER_MANUAL_REVIEW_MESSAGE);
    expect(getRosterUnavailableMessage('   ')).toBe(ROSTER_MANUAL_REVIEW_MESSAGE);
    expect(getRosterUnavailableMessage(null)).toBe(ROSTER_MANUAL_REVIEW_MESSAGE);
    expect(ROSTER_MANUAL_REVIEW_MESSAGE).toMatch(/manual/i);
    expect(getRosterUnavailableMessage('cls-1')).toBeNull();
  });
});
