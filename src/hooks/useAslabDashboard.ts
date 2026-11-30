import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAslabLaboratories } from './useAslabLaboratories';
import { getCallableErrorMessage } from '../services/aslabService';
import { logFirestoreReadFailure } from '../utils/firestoreDiagnostics';
import { db } from '../lib/firebase';
import type { ScheduleDoc, SessionDoc } from '../types/praktikum';

type DashboardSnapshot = {
  labKey: string;
  schedulesByLab: Record<string, ScheduleDoc[]>;
  sessionsByLab: Record<string, SessionDoc[]>;
  error: string | null;
  ready: boolean;
};

function toIsoDate(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value
    && typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  return '';
}

export function useAslabDashboard(uid: string | null | undefined) {
  const laboratories = useAslabLaboratories(uid);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [rosterRevision, setRosterRevision] = useState(0);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const labIds = useMemo(
    () => laboratories.data.map((laboratory) => laboratory.id),
    [laboratories.data],
  );
  const labKey = labIds.join('|');

  useFocusEffect(useCallback(() => {
    if (laboratories.loading || !labIds.length) return undefined;

    const expectedSubscriptions = labIds.length * 2;
    const resolvedSubscriptions = new Set<string>();
    const markResolved = (subscriptionKey: string) => {
      resolvedSubscriptions.add(subscriptionKey);
    };
    const subscriptions = labIds.flatMap((laboratoryId) => [
      onSnapshot(
        query(
          collection(db, 'schedules'),
          where('laboratoryId', '==', laboratoryId),
        ),
        (result) => {
          markResolved(`${laboratoryId}:schedules`);
          const schedules = result.docs.map((item) => ({
            id: item.id,
            ...(item.data() as Omit<ScheduleDoc, 'id'>),
          }));
          setSnapshot((current) => {
            const currentForScope = current?.labKey === labKey ? current : {
              labKey,
              schedulesByLab: {},
              sessionsByLab: {},
              error: null,
              ready: false,
            };
            return {
              ...currentForScope,
              schedulesByLab: {
                ...currentForScope.schedulesByLab,
                [laboratoryId]: schedules,
              },
              ready: resolvedSubscriptions.size === expectedSubscriptions,
            };
          });
        },
        (error) => {
          logFirestoreReadFailure('aslab-dashboard-schedule-feed', 'schedules', 'onSnapshot where laboratoryId', error);
          markResolved(`${laboratoryId}:schedules`);
          setSnapshot((current) => {
            const currentForScope = current?.labKey === labKey ? current : {
              labKey,
              schedulesByLab: {},
              sessionsByLab: {},
              error: null,
              ready: false,
            };
            return {
              ...currentForScope,
              schedulesByLab: {
                ...currentForScope.schedulesByLab,
                [laboratoryId]: [],
              },
              error: getCallableErrorMessage(error, 'Jadwal laboratorium'),
              ready: resolvedSubscriptions.size === expectedSubscriptions,
            };
          });
        },
      ),
      onSnapshot(
        query(
          collection(db, 'sessions'),
          where('laboratoryId', '==', laboratoryId),
        ),
        (result) => {
          markResolved(`${laboratoryId}:sessions`);
          const sessions = result.docs.map((item) => ({
            id: item.id,
            ...(item.data() as Omit<SessionDoc, 'id'>),
            startsAt: toIsoDate(item.data().startsAt),
            endsAt: toIsoDate(item.data().endsAt),
          }));
          setSnapshot((current) => {
            const currentForScope = current?.labKey === labKey ? current : {
              labKey,
              schedulesByLab: {},
              sessionsByLab: {},
              error: null,
              ready: false,
            };
            return {
              ...currentForScope,
              sessionsByLab: {
                ...currentForScope.sessionsByLab,
                [laboratoryId]: sessions,
              },
              ready: resolvedSubscriptions.size === expectedSubscriptions,
            };
          });
        },
        (error) => {
          logFirestoreReadFailure('aslab-dashboard-session-feed', 'sessions', 'onSnapshot where laboratoryId', error);
          markResolved(`${laboratoryId}:sessions`);
          setSnapshot((current) => {
            const currentForScope = current?.labKey === labKey ? current : {
              labKey,
              schedulesByLab: {},
              sessionsByLab: {},
              error: null,
              ready: false,
            };
            return {
              ...currentForScope,
              sessionsByLab: {
                ...currentForScope.sessionsByLab,
                [laboratoryId]: [],
              },
              error: getCallableErrorMessage(error, 'Sesi laboratorium'),
              ready: resolvedSubscriptions.size === expectedSubscriptions,
            };
          });
        },
      ),
    ]);

    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [laboratories.loading, labKey, labIds]));

  const current = snapshot?.labKey === labKey ? snapshot : null;
  const scheduleIds = useMemo(
    () => [...new Set(labIds.flatMap((id) => current?.schedulesByLab[id] ?? [])
      .map((schedule) => schedule.id))].sort(),
    [current?.schedulesByLab, labIds],
  );
  useFocusEffect(useCallback(() => {
    if (laboratories.loading || scheduleIds.length === 0) return undefined;
    const subscriptions = scheduleIds.map((scheduleId) => onSnapshot(
      doc(db, 'rosterSignals', scheduleId),
      () => {
        setRosterError(null);
        setRosterRevision((revision) => revision + 1);
      },
      (error) => {
        logFirestoreReadFailure('aslab-dashboard-roster-refresh', 'rosterSignals', 'onSnapshot get document', error);
        setRosterError(getCallableErrorMessage(error, 'Pembaruan roster praktikan'));
      },
    ));
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [laboratories.loading, scheduleIds]));

  return {
    laboratories: laboratories.data,
    schedules: labIds.flatMap((id) => current?.schedulesByLab[id] ?? []),
    sessions: labIds.flatMap((id) => current?.sessionsByLab[id] ?? []),
    error: laboratories.error ?? current?.error ?? rosterError,
    loading: laboratories.loading || (labIds.length > 0 && !current?.ready),
    rosterRevision,
  };
}
