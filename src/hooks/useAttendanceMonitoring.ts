import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  calculateMonitoringStats,
  createMockScheduleRosterSubscription,
  getRosterUnavailableMessage,
  mergeSessionAttendanceMonitoring,
  type AttendanceMonitoringItem,
  type AttendanceMonitoringStats,
  type MonitoringPermitRecord,
  type ScheduleRosterSubscription,
  type SessionEnrollmentRoster,
} from '../features/assistant/attendanceMonitoring';
import { attendanceServiceMode } from '../services/attendanceService';
import { useSessionAttendance } from './useAttendanceRecords';

export type PermitSubscription = (
  sessionId: string,
  onData: (permits: MonitoringPermitRecord[]) => void,
  onError?: (message: string) => void,
) => () => void;

export type UseAttendanceMonitoringParams = {
  sessionId?: string | null;
  classId?: string | null;
  scheduleId?: string | null;
  subscribeToRoster?: ScheduleRosterSubscription;
  subscribeToPermits?: PermitSubscription;
};

export type AttendanceMonitoringState = {
  items: AttendanceMonitoringItem[];
  stats: AttendanceMonitoringStats;
  roster: SessionEnrollmentRoster | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

const defaultMockRosterSubscription = createMockScheduleRosterSubscription();

function defaultPermitSubscription(
  sessionId: string,
  onData: (permits: MonitoringPermitRecord[]) => void,
  onError?: (message: string) => void,
): () => void {
  if (attendanceServiceMode !== 'firestore') {
    onData([]);
    return () => undefined;
  }

  try {
    // Lazy-loaded so mock mode / unit tests never trigger Firebase initialization eagerly.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const permitService = require('../services/permitService') as typeof import('../services/permitService');
    return permitService.subscribePermits(
      { sessionIds: [sessionId] },
      (permits) => {
        onData(
          permits.map((permit) => ({
            id: permit.id,
            sessionId: permit.sessionId,
            studentId: permit.studentId,
            status: permit.status,
            reason: permit.reason,
          })),
        );
      },
      onError,
    );
  } catch (error) {
    onError?.(error instanceof Error ? error.message : 'Gagal memuat status izin sesi.');
    return () => undefined;
  }
}

export function useAttendanceMonitoring({
  sessionId,
  classId,
  scheduleId,
  subscribeToRoster = defaultMockRosterSubscription,
  subscribeToPermits = defaultPermitSubscription,
}: UseAttendanceMonitoringParams): AttendanceMonitoringState {
  const normalizedSessionId = sessionId?.trim() ?? '';
  const normalizedClassId = classId?.trim() ?? '';
  const normalizedScheduleId = scheduleId?.trim() || undefined;

  const attendanceResult = useSessionAttendance(normalizedSessionId || null);

  const [reloadKey, setReloadKey] = useState(0);
  const [rosterState, setRosterState] = useState<{
    key: string | null;
    data: SessionEnrollmentRoster | null;
    error: string | null;
  }>({ key: null, data: null, error: null });
  const [permitState, setPermitState] = useState<{
    key: string | null;
    data: MonitoringPermitRecord[];
    error: string | null;
  }>({ key: null, data: [], error: null });

  const rosterKey = normalizedSessionId
    ? `${normalizedSessionId}::${normalizedClassId}::${normalizedScheduleId ?? ''}::${reloadKey}`
    : null;
  const permitKey = normalizedSessionId ? `${normalizedSessionId}::${reloadKey}` : null;
  const rosterUnavailableMessage = getRosterUnavailableMessage(normalizedClassId);

  useEffect(() => {
    if (!rosterKey || !normalizedSessionId || rosterUnavailableMessage) {
      return undefined;
    }

    let active = true;
    const unsubscribe = subscribeToRoster(
      {
        sessionId: normalizedSessionId,
        classId: normalizedClassId,
        ...(normalizedScheduleId ? { scheduleId: normalizedScheduleId } : {}),
      },
      (roster) => {
        if (!active) return;
        setRosterState({ key: rosterKey, data: roster, error: null });
      },
      (message) => {
        if (!active) return;
        setRosterState({ key: rosterKey, data: null, error: message });
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [
    normalizedClassId,
    normalizedScheduleId,
    normalizedSessionId,
    rosterKey,
    rosterUnavailableMessage,
    subscribeToRoster,
  ]);

  useEffect(() => {
    if (!permitKey || !normalizedSessionId) {
      return undefined;
    }

    let active = true;
    const unsubscribe = subscribeToPermits(
      normalizedSessionId,
      (permits) => {
        if (!active) return;
        setPermitState({ key: permitKey, data: permits, error: null });
      },
      (message) => {
        if (!active) return;
        setPermitState({ key: permitKey, data: [], error: message });
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [normalizedSessionId, permitKey, subscribeToPermits]);

  const roster = rosterUnavailableMessage
    ? null
    : rosterKey && rosterState.key === rosterKey
      ? rosterState.data
      : null;
  const permits = useMemo(
    () => (permitKey && permitState.key === permitKey ? permitState.data : []),
    [permitKey, permitState.key, permitState.data],
  );

  const rosterLoading = !rosterUnavailableMessage
    && Boolean(rosterKey)
    && rosterState.key !== rosterKey;
  const permitLoading = Boolean(permitKey) && permitState.key !== permitKey;
  const loading = Boolean(normalizedSessionId)
    && (attendanceResult.loading || rosterLoading || permitLoading);

  const rosterError = rosterUnavailableMessage
    ?? (rosterKey && rosterState.key === rosterKey ? rosterState.error : null);
  const permitError = permitKey && permitState.key === permitKey ? permitState.error : null;
  const error = attendanceResult.error ?? rosterError ?? permitError;

  const items = useMemo(
    () =>
      mergeSessionAttendanceMonitoring({
        sessionId: normalizedSessionId,
        roster,
        attendances: attendanceResult.data,
        permits,
      }),
    [attendanceResult.data, normalizedSessionId, permits, roster],
  );

  const stats = useMemo(() => calculateMonitoringStats(items), [items]);

  const retry = useCallback(() => {
    attendanceResult.retry();
    setReloadKey((value) => value + 1);
  }, [attendanceResult, setReloadKey]);

  return {
    items,
    stats,
    roster,
    loading,
    error,
    retry,
  };
}
