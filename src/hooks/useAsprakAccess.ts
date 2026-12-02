import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { db } from '../lib/firebase';
import { createBackendCallable } from '../services/backendClient';

type SyncResponse = {
  ok: true;
  classIds: string[];
  scheduleIds: string[];
};

export type AsprakAccessScope = {
  classIds: string[];
  scheduleIds: string[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
};

const syncAsprakAccessBackend = createBackendCallable<Record<string, never>, SyncResponse>(
  'syncAsprakAccess',
);

const inFlightSync = new Map<string, Promise<SyncResponse | null>>();

export function syncAsprakAccess(uid: string): Promise<SyncResponse | null> {
  const existing = inFlightSync.get(uid);
  if (existing) return existing;
  const promise = syncAsprakAccessBackend({})
    .catch(() => null)
    .finally(() => {
      inFlightSync.delete(uid);
    });
  inFlightSync.set(uid, promise);
  return promise;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))];
}

const EMPTY_IDS: string[] = [];

type ScopeState = {
  uid: string;
  classIds: string[];
  scheduleIds: string[];
  loading: boolean;
  error: string | null;
};

const INITIAL_SCOPE: ScopeState = {
  uid: '',
  classIds: EMPTY_IDS,
  scheduleIds: EMPTY_IDS,
  loading: false,
  error: null,
};

/**
 * Scope kelas/jadwal Asprak.
 *
 * Sumber utama: `asprakAssignments` milik UID aktif. Setelah scope diketahui,
 * backend `syncAsprakAccess` menurunkan index baca untuk Firestore Rules.
 * Jika assignment belum dapat dibaca, index turunan tetap dipakai sebagai
 * fallback baca-saja.
 */
export function useAsprakAccess(): AsprakAccessScope {
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const isAsprak = profile?.role === 'asprak';
  const uid = isAsprak ? profile?.uid ?? '' : '';
  const [scope, setScope] = useState<ScopeState>(INITIAL_SCOPE);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!uid) return undefined;

    let active = true;
    let fallbackUnsubscribers: (() => void)[] = [];

    const updateScope = (patch: Partial<Omit<ScopeState, 'uid'>>) => {
      setScope((previous) => {
        const base: ScopeState = previous.uid === uid
          ? previous
          : { uid, classIds: EMPTY_IDS, scheduleIds: EMPTY_IDS, loading: true, error: null };
        return { ...base, ...patch };
      });
    };

    void syncAsprakAccess(uid).then((response) => {
      if (!active || !response) return;
      updateScope({
        classIds: stringArray(response.classIds),
        scheduleIds: stringArray(response.scheduleIds),
        loading: false,
        error: null,
      });
    });

    const unsubscribeAssignments = onSnapshot(
      query(collection(db, 'asprakAssignments'), where('uid', '==', uid)),
      (snapshot) => {
        if (!active) return;
        const classIds = new Set<string>();
        const scheduleIds = new Set<string>();
        snapshot.docs.forEach((document) => {
          const assignment = document.data();
          if (assignment.active === false) return;
          stringArray(assignment.classIds).forEach((classId) => classIds.add(classId));
          stringArray(assignment.scheduleIds).forEach((scheduleId) => scheduleIds.add(scheduleId));
        });
        updateScope({
          classIds: [...classIds].sort(),
          scheduleIds: [...scheduleIds].sort(),
          loading: false,
          error: null,
        });
      },
      () => {
        if (!active) return;
        // Assignment tidak dapat dibaca: gunakan index turunan yang sudah
        // ditulis backend.
        fallbackUnsubscribers = [
          onSnapshot(
            query(collection(db, 'asprakClassAccess'), where('uid', '==', uid)),
            (snapshot) => {
              if (!active) return;
              const classIds = snapshot.docs
                .map((document) => document.data().classId)
                .filter((classId): classId is string => typeof classId === 'string');
              updateScope({ classIds: [...new Set(classIds)].sort(), loading: false, error: null });
            },
            () => {
              updateScope({ error: 'Scope Asprak tidak dapat dimuat.', loading: false });
            },
          ),
          onSnapshot(
            query(collection(db, 'asprakScheduleAccess'), where('uid', '==', uid)),
            (snapshot) => {
              if (!active) return;
              const scheduleIds = snapshot.docs
                .map((document) => document.data().scheduleId)
                .filter((scheduleId): scheduleId is string => typeof scheduleId === 'string');
              updateScope({
                scheduleIds: [...new Set(scheduleIds)].sort(),
                loading: false,
                error: null,
              });
            },
            () => {
              updateScope({ error: 'Scope Asprak tidak dapat dimuat.', loading: false });
            },
          ),
        ];
      },
    );

    return () => {
      active = false;
      unsubscribeAssignments();
      fallbackUnsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [uid, reloadKey]);

  const refresh = useCallback(() => {
    setScope((previous) => (
      previous.uid === uid
        ? { ...previous, loading: previous.classIds.length === 0 && previous.scheduleIds.length === 0, error: null }
        : { uid, classIds: EMPTY_IDS, scheduleIds: EMPTY_IDS, loading: Boolean(uid), error: null }
    ));
    setReloadKey((value) => value + 1);
  }, [uid]);

  return useMemo(() => {
    if (!isAsprak || !uid) {
      return { classIds: EMPTY_IDS, scheduleIds: EMPTY_IDS, loading: false, error: null, refresh };
    }
    if (scope.uid !== uid) {
      return { classIds: EMPTY_IDS, scheduleIds: EMPTY_IDS, loading: true, error: null, refresh };
    }
    return {
      classIds: scope.classIds,
      scheduleIds: scope.scheduleIds,
      loading: scope.loading,
      error: scope.error,
      refresh,
    };
  }, [isAsprak, refresh, scope, uid]);
}
