import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAslabLaboratories } from './useAslabLaboratories';
import { getCallableErrorMessage } from '../services/aslabService';
import { logFirestoreReadFailure } from '../utils/firestoreDiagnostics';
import { db } from '../lib/firebase';
import type { ScheduleDoc } from '../types/praktikum';

type ScheduleSnapshot = {
  labKey: string;
  schedulesByLab: Record<string, ScheduleDoc[]>;
  error: string | null;
  ready: boolean;
};

export function useAslabSchedules(uid: string | null | undefined) {
  const laboratories = useAslabLaboratories(uid);
  const [snapshot, setSnapshot] = useState<ScheduleSnapshot | null>(null);
  const labIds = useMemo(
    () => laboratories.data.map((laboratory) => laboratory.id),
    [laboratories.data],
  );
  const labKey = labIds.join('|');

  useFocusEffect(useCallback(() => {
    if (laboratories.loading || !labIds.length) return undefined;

    const resolvedLabs = new Set<string>();
    const subscriptions = labIds.map((laboratoryId) => onSnapshot(
      query(
        collection(db, 'schedules'),
        where('laboratoryId', '==', laboratoryId),
      ),
      (result) => {
        resolvedLabs.add(laboratoryId);
        const schedules = result.docs.map((item) => ({
          id: item.id,
          ...(item.data() as Omit<ScheduleDoc, 'id'>),
        }));
        setSnapshot((current) => {
          const currentForScope = current?.labKey === labKey ? current : {
            labKey,
            schedulesByLab: {},
            error: null,
            ready: false,
          };
          return {
            ...currentForScope,
            schedulesByLab: {
              ...currentForScope.schedulesByLab,
              [laboratoryId]: schedules,
            },
            ready: resolvedLabs.size === labIds.length,
          };
        });
      },
      (error) => {
        logFirestoreReadFailure('aslab-enrollment-schedule-picker', 'schedules', 'onSnapshot where laboratoryId', error);
        resolvedLabs.add(laboratoryId);
        setSnapshot((current) => {
          const currentForScope = current?.labKey === labKey ? current : {
            labKey,
            schedulesByLab: {},
            error: null,
            ready: false,
          };
          return {
            ...currentForScope,
            schedulesByLab: {
              ...currentForScope.schedulesByLab,
              [laboratoryId]: [],
            },
            error: getCallableErrorMessage(error, 'Jadwal dalam scope Aslab'),
            ready: resolvedLabs.size === labIds.length,
          };
        });
      },
    ));
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [laboratories.loading, labKey, labIds]));

  const current = snapshot?.labKey === labKey ? snapshot : null;
  return {
    laboratories: laboratories.data,
    schedules: labIds.flatMap((id) => current?.schedulesByLab[id] ?? []),
    loading: laboratories.loading || (labIds.length > 0 && !current?.ready),
    error: laboratories.error ?? current?.error ?? null,
  };
}
