import type { AuthProfile } from '../auth/authTypes';
import type { AttendanceRecord } from '../../services/attendanceService';
import type { PracticumSession } from '../../types';

export type MonitoringParticipantStatus =
  | 'hadir'
  | 'izin'
  | 'dibatalkan'
  | 'tidak_hadir';

export type MonitoringPermitStatus = 'pending' | 'approved' | 'rejected';

export type MonitoringPermitRecord = {
  id?: string;
  sessionId: string;
  uid?: string;
  studentId?: string;
  praktikanId?: string;
  status: MonitoringPermitStatus;
  reason?: string;
};

/**
 * Kontrak baca roster sesi sesuai SRS §8 (tanpa mengedit enrollmentService.ts milik Nabila).
 */
export type SessionRosterEntry = {
  enrollmentId: string;
  praktikanId: string;
  praktikanName: string;
  name: string;
  studentCode: string;
  classId: string;
  scheduleId?: string;
};

export type SessionEnrollmentRoster = {
  sessionId: string;
  classId: string;
  scheduleId: string | null;
  roster: SessionRosterEntry[];
  requiresManualReview: boolean;
  reason?: string;
};

export interface EnrollmentReader {
  readSessionRoster(sessionId: string): Promise<SessionEnrollmentRoster>;
}

export type SubscribeToScheduleRosterParams = {
  sessionId: string;
  scheduleId?: string;
  classId: string;
};

export type ScheduleRosterUnsubscribe = () => void;

export type ScheduleRosterSubscription = (
  params: SubscribeToScheduleRosterParams,
  onData: (roster: SessionEnrollmentRoster) => void,
  onError?: (message: string) => void,
) => ScheduleRosterUnsubscribe;

export type AttendanceMonitoringItem = {
  praktikanId: string;
  praktikanName: string;
  studentCode: string;
  status: MonitoringParticipantStatus;
  attendance?: AttendanceRecord;
  permitStatus?: MonitoringPermitStatus;
  permitReason?: string;
  inRoster: boolean;
  canCancel: boolean;
};

export type AttendanceMonitoringStats = {
  total: number;
  hadir: number;
  izin: number;
  dibatalkan: number;
  tidakHadir: number;
};

export type MergeAttendanceMonitoringInput = {
  sessionId: string;
  roster: SessionEnrollmentRoster | null;
  attendances: readonly AttendanceRecord[];
  permits: readonly MonitoringPermitRecord[];
};

export function getPermitDocId(sessionId: string, uid: string): string {
  return `${sessionId}_${uid}`;
}

export function isAsprakAuthorizedForSession(
  profile: Pick<AuthProfile, 'uid' | 'role'> | null | undefined,
  session: Pick<PracticumSession, 'assistantUid'> | null | undefined,
): boolean {
  if (!profile || !session) return false;
  if (profile.role !== 'asprak' && profile.role !== 'asisten') return false;
  const uid = profile.uid.trim();
  const ownerUid = session.assistantUid?.trim() ?? '';
  return Boolean(uid && ownerUid && uid === ownerUid);
}

function readPermitUid(permit: MonitoringPermitRecord, sessionId: string): string | null {
  const explicitUid =
    permit.praktikanId?.trim() ||
    permit.studentId?.trim() ||
    permit.uid?.trim() ||
    '';
  if (explicitUid) return explicitUid;

  const prefix = `${sessionId}_`;
  if (permit.id && permit.id.startsWith(prefix)) {
    const derivedUid = permit.id.slice(prefix.length).trim();
    return derivedUid || null;
  }
  return null;
}

export function buildPermitLookup(
  sessionId: string,
  permits: readonly MonitoringPermitRecord[],
): Map<string, MonitoringPermitRecord> {
  const normalizedSessionId = sessionId.trim();
  const byDocId = new Map<string, MonitoringPermitRecord>();
  if (!normalizedSessionId) return byDocId;

  for (const permit of permits) {
    if (permit.sessionId !== normalizedSessionId) continue;
    const uid = readPermitUid(permit, normalizedSessionId);
    if (!uid) continue;
    const docId = getPermitDocId(normalizedSessionId, uid);
    if (!byDocId.has(docId)) {
      byDocId.set(docId, permit);
    }
  }
  return byDocId;
}

function resolveParticipantStatus(
  attendance: AttendanceRecord | undefined,
  permit: MonitoringPermitRecord | undefined,
): MonitoringParticipantStatus {
  if (attendance?.status === 'izin' || permit?.status === 'approved') {
    return 'izin';
  }
  if (attendance?.status === 'hadir') {
    return 'hadir';
  }
  if (attendance?.status === 'dibatalkan') {
    return 'dibatalkan';
  }
  return 'tidak_hadir';
}

/**
 * Menggabungkan roster sesi (`EnrollmentReader`), catatan `attendances`, dan status `permits` (read-only).
 * Peserta tanpa catatan presensi dan tanpa izin disetujui tampil sebagai `tidak_hadir`.
 */
export function mergeSessionAttendanceMonitoring({
  sessionId,
  roster,
  attendances,
  permits,
}: MergeAttendanceMonitoringInput): AttendanceMonitoringItem[] {
  const normalizedSessionId = sessionId.trim();
  if (!normalizedSessionId) return [];

  const sessionAttendances = attendances.filter(
    (record) => record.sessionId === normalizedSessionId,
  );
  const attendanceByUid = new Map<string, AttendanceRecord>();
  for (const record of sessionAttendances) {
    if (!attendanceByUid.has(record.praktikanId)) {
      attendanceByUid.set(record.praktikanId, record);
    }
  }

  const permitLookup = buildPermitLookup(normalizedSessionId, permits);
  const items: AttendanceMonitoringItem[] = [];
  const seenUids = new Set<string>();

  for (const entry of roster?.roster ?? []) {
    if (!entry.praktikanId || seenUids.has(entry.praktikanId)) continue;
    seenUids.add(entry.praktikanId);

    const attendance = attendanceByUid.get(entry.praktikanId);
    const permit = permitLookup.get(getPermitDocId(normalizedSessionId, entry.praktikanId));
    const status = resolveParticipantStatus(attendance, permit);
    const displayName =
      entry.praktikanName?.trim() ||
      entry.name?.trim() ||
      attendance?.praktikanName?.trim() ||
      'Praktikan';

    items.push({
      praktikanId: entry.praktikanId,
      praktikanName: displayName,
      studentCode: entry.studentCode?.trim() ?? '',
      status,
      attendance,
      permitStatus: permit?.status,
      permitReason: permit?.reason,
      inRoster: true,
      canCancel: attendance?.status === 'hadir',
    });
  }

  for (const [praktikanId, attendance] of attendanceByUid.entries()) {
    if (seenUids.has(praktikanId)) continue;
    seenUids.add(praktikanId);

    const permit = permitLookup.get(getPermitDocId(normalizedSessionId, praktikanId));
    const status = resolveParticipantStatus(attendance, permit);
    items.push({
      praktikanId,
      praktikanName: attendance.praktikanName?.trim() || 'Praktikan',
      studentCode: '',
      status,
      attendance,
      permitStatus: permit?.status,
      permitReason: permit?.reason,
      inRoster: false,
      canCancel: attendance.status === 'hadir',
    });
  }

  return items.sort((a, b) => a.praktikanName.localeCompare(b.praktikanName, 'id'));
}

export function calculateMonitoringStats(
  items: readonly AttendanceMonitoringItem[],
): AttendanceMonitoringStats {
  const stats: AttendanceMonitoringStats = {
    total: items.length,
    hadir: 0,
    izin: 0,
    dibatalkan: 0,
    tidakHadir: 0,
  };

  for (const item of items) {
    if (item.status === 'hadir') stats.hadir += 1;
    else if (item.status === 'izin') stats.izin += 1;
    else if (item.status === 'dibatalkan') stats.dibatalkan += 1;
    else stats.tidakHadir += 1;
  }

  return stats;
}

export type MockEnrollmentRosterMap = Record<string, SessionEnrollmentRoster>;

/**
 * Implementasi mock `EnrollmentReader` & subscription adapter untuk Fase 1
 * sebelum integrasi langsung ke `subscribeToScheduleRoster` milik Nabila.
 */
export function createMockEnrollmentReader(
  rostersBySession: MockEnrollmentRosterMap = {},
): EnrollmentReader {
  return {
    async readSessionRoster(sessionId) {
      const normalizedId = sessionId.trim();
      const found = rostersBySession[normalizedId];
      if (found) {
        return {
          ...found,
          roster: [...found.roster],
        };
      }
      return {
        sessionId: normalizedId,
        classId: '',
        scheduleId: null,
        roster: [],
        requiresManualReview: false,
      };
    },
  };
}

export function createMockScheduleRosterSubscription(
  rostersBySession: MockEnrollmentRosterMap = {},
  options?: { errorMessage?: string },
): ScheduleRosterSubscription {
  const reader = createMockEnrollmentReader(rostersBySession);
  return ({ sessionId }, onData, onError) => {
    let active = true;
    if (options?.errorMessage) {
      onError?.(options.errorMessage);
      return () => {
        active = false;
      };
    }

    void reader.readSessionRoster(sessionId).then(
      (roster) => {
        if (active) onData(roster);
      },
      (error: unknown) => {
        if (active) {
          onError?.(error instanceof Error ? error.message : 'Gagal memuat roster sesi.');
        }
      },
    );

    return () => {
      active = false;
    };
  };
}

/**
 * Titik injeksi adapter tipis menuju `subscribeToScheduleRoster` Nabila di Fase 2.
 */
export function createEnrollmentRosterAdapter(
  subscribeFn: ScheduleRosterSubscription,
): ScheduleRosterSubscription {
  return (params, onData, onError) => subscribeFn(params, onData, onError);
}

export const ROSTER_MANUAL_REVIEW_MESSAGE =
  'ClassId sesi tidak tersedia. Roster perlu diperiksa manual.';

export type RosterSubscriptionMode = 'mock' | 'firestore';

export function getRosterUnavailableMessage(classId: string | null | undefined): string | null {
  if (typeof classId !== 'string' || !classId.trim()) return ROSTER_MANUAL_REVIEW_MESSAGE;
  return null;
}

export function resolveAttendanceRosterSubscription(
  mode: RosterSubscriptionMode,
  subscriptions: {
    firestoreSubscription: ScheduleRosterSubscription;
    mockSubscription: ScheduleRosterSubscription;
  },
): ScheduleRosterSubscription {
  if (mode === 'firestore') {
    return createEnrollmentRosterAdapter(subscriptions.firestoreSubscription);
  }
  return subscriptions.mockSubscription;
}
