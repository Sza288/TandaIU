import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { subscribeToAslabLaboratories } from '../services/laboratoryService';
import type { LaboratoryDoc } from '../types/praktikum';

type LaboratorySnapshot = {
  uid: string;
  data: LaboratoryDoc[];
  error: string | null;
};

export function useAslabLaboratories(uid: string | null | undefined) {
  const [snapshot, setSnapshot] = useState<LaboratorySnapshot | null>(null);

  useFocusEffect(useCallback(() => {
    if (!uid) return undefined;

    const unsubscribe = subscribeToAslabLaboratories(
      uid,
      (laboratories) => {
        setSnapshot({ uid, data: laboratories, error: null });
      },
      (message) => {
        setSnapshot({ uid, data: [], error: message });
      },
    );
    return unsubscribe;
  }, [uid]));

  const current = uid && snapshot?.uid === uid ? snapshot : null;
  return {
    data: current?.data ?? [],
    error: current?.error ?? null,
    loading: Boolean(uid) && !current,
  };
}
