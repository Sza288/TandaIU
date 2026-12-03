import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { db } from '../lib/firebase';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { subscribeToEnrollments } from '../services/enrollmentService';
import type { SessionStatus } from '../types';
import { COLLECTIONS, type SessionDoc } from '../types/praktikum';
import { firestoreDateToIso } from '../utils/firestoreDate';
import { compareByRecentFirst, markRecentlyCreated } from '../utils/recentOrder';
import { useAsprakAccess } from './useAsprakAccess';

export type SessionsFilter = {
  courseId?: string;
  status?: SessionStatus;
};

/** Batas maksimum operator `in` pada Firestore. */
const IN_QUERY_LIMIT = 30;

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

export type UseSessionsResult = {
  data: SessionDoc[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

function mapLoadError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code.includes('permission-denied')) {
    return 'Anda tidak memiliki izin melihat data ini';
  }
  if (code.includes('unavailable')) {
    return 'Koneksi bermasalah';
  }
  return 'Terjadi kesalahan saat memuat data.';
}

export function useSessions(filter?: SessionsFilter): UseSessionsResult {
  const courseId = filter?.courseId;
  const status = filter?.status;
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const assistant = profile?.role === 'asisten' ? profile : null;
  const asprak = profile?.role === 'asprak' ? profile : null;
  const aslab = profile?.role === 'aslab' ? profile : null;
  const praktikan = profile?.role === 'praktikan' ? profile : null;
  const asprakScope = useAsprakAccess();
  const assistantUid = assistant?.uid ?? '';
  const assistantSemesterParity = assistant?.assistantSemesterParity;
  const praktikanUid = praktikan?.uid ?? '';
  const asprakUid = asprak?.uid ?? '';
  const aslabUid = aslab?.uid ?? '';
  const asprakClassIds = useMemo(
    () => (asprak ? asprakScope.classIds : []),
    [asprak, asprakScope.classIds],
  );
  const asprakScheduleIds = useMemo(
    () => (asprak ? asprakScope.scheduleIds : []),
    [asprak, asprakScope.scheduleIds],
  );
  const assignmentMissing = Boolean(assistant && !assistantSemesterParity);
  const noQueryPossible = Boolean(
    asprakUid && asprakClassIds.length === 0 && asprakScheduleIds.length === 0,
  );
  const canQuery = Boolean(
    !assignmentMissing
    && !noQueryPossible
    && (asprakUid || aslabUid || praktikanUid || assistantUid),
  );
  const filterKey = `${courseId ?? ''}::${status ?? ''}::${assistantUid}::${assistantSemesterParity ?? ''}::${praktikanUid}::${asprakUid}::${aslabUid}::${asprakClassIds.join('|')}::${asprakScheduleIds.join('|')}`;
  const [data, setData] = useState<SessionDoc[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loading = (Boolean(asprakUid) && asprakScope.loading) || (canQuery && resolvedKey !== filterKey);
  const error = assignmentMissing
    ? 'Penugasan semester akun Asprak belum dikonfigurasi.'
    : asprakScope.error
      ? asprakScope.error
      : noQueryPossible && !asprakScope.loading
        ? 'Akun Asprak belum memiliki penugasan kelas atau jadwal aktif. Hubungi Aslab untuk penugasan.'
        : resolvedKey === filterKey ? errorState : null;

  useEffect(() => {
    if (!canQuery) return undefined;
    if (asprakUid) {
      const queries = [
        ...chunks(asprakClassIds, IN_QUERY_LIMIT).map((ids) => query(
          collection(db, COLLECTIONS.sessions),
          where('classId', 'in', ids),
        )),
        ...chunks(asprakScheduleIds, IN_QUERY_LIMIT).map((ids) => query(
          collection(db, COLLECTIONS.sessions),
          where('scheduleId', 'in', ids),
        )),
      ];

      const current = new Map<string, SessionDoc>();
      const unsubscribers = queries.map((sessionQuery) => onSnapshot(
        sessionQuery,
        (snapshot) => {
          snapshot.docs.forEach((document) => {
            const session = document.data() as Omit<SessionDoc, 'id'>;
            current.set(document.id, {
              ...session,
              id: document.id,
              startsAt: firestoreDateToIso(session.startsAt),
              endsAt: firestoreDateToIso(session.endsAt),
            });
          });
          const nextData = [...current.values()]
            .filter((item) => (!courseId || item.courseId === courseId)
              && (!status || item.status === status))
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
          setData(nextData);
          setErrorState(null);
          setResolvedKey(filterKey);
        },
        (snapshotError) => {
          setErrorState(mapLoadError(snapshotError));
          setResolvedKey(filterKey);
        },
      ));

      return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
    }
    if (praktikanUid) {
      let sessionUnsubscribers: (() => void)[] = [];
      const unsubscribeEnrollments = subscribeToEnrollments(
        { praktikanId: praktikanUid },
        (enrollments) => {
          sessionUnsubscribers.forEach((unsubscribe) => unsubscribe());
          sessionUnsubscribers = enrollments.map((enrollment) => onSnapshot(
            query(collection(db, COLLECTIONS.sessions), where('classId', '==', enrollment.classId)),
            (snapshot) => {
              const current = new Map<string, SessionDoc>();
              snapshot.docs.forEach((document) => {
                const session = document.data() as Omit<SessionDoc, 'id'>;
                current.set(document.id, {
                  ...session,
                  id: document.id,
                  startsAt: firestoreDateToIso(session.startsAt),
                  endsAt: firestoreDateToIso(session.endsAt),
                });
              });
              setData((previous) => {
                const next = new Map(previous.map((item) => [item.id, item]));
                snapshot.docs.forEach((document) => next.set(document.id, current.get(document.id)!));
                const enrolledIds = new Set(enrollments.map((item) => item.classId));
                return [...next.values()]
                  .filter((item) => enrolledIds.has(item.classId))
                  .filter((item) => (!courseId || item.courseId === courseId)
                    && (!status || item.status === status))
                  .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
              });
              setErrorState(null);
              setResolvedKey(filterKey);
            },
            (snapshotError) => {
              setErrorState(mapLoadError(snapshotError));
              setResolvedKey(filterKey);
            },
          ));
          if (enrollments.length === 0) {
            setData([]);
            setErrorState(null);
            setResolvedKey(filterKey);
          }
        },
        (message) => {
          setData([]);
          setErrorState(message);
          setResolvedKey(filterKey);
        },
      );
      return () => {
        unsubscribeEnrollments();
        sessionUnsubscribers.forEach((unsubscribe) => unsubscribe());
      };
    }
    if (aslabUid) {
      let initialized = false;
      const unsubscribe = onSnapshot(
        collection(db, COLLECTIONS.sessions),
        (snapshot) => {
          if (initialized && typeof snapshot.docChanges === 'function') {
            snapshot.docChanges().forEach((change) => {
              if (change.type === 'added') {
                markRecentlyCreated('sessions', change.doc.id);
              }
            });
          }
          initialized = true;
          const nextData = snapshot.docs
            .map((document) => {
              const session = document.data() as Omit<SessionDoc, 'id'>;
              return {
                ...session,
                id: document.id,
                startsAt: firestoreDateToIso(session.startsAt),
                endsAt: firestoreDateToIso(session.endsAt),
              };
            })
            .filter(
              (item) =>
                (!courseId || item.courseId === courseId)
                && (!status || item.status === status),
            )
            .sort((a, b) => compareByRecentFirst(
              'sessions',
              a,
              b,
              (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
            ));

          setData(nextData);
          setErrorState(null);
          setResolvedKey(filterKey);
        },
        (snapshotError) => {
          setErrorState(mapLoadError(snapshotError));
          setResolvedKey(filterKey);
        },
      );
      return unsubscribe;
    }
    if (!assistantUid) return undefined;
    const constraints = [];
    if (assistantUid) {
      constraints.push(where('assistantUid', '==', assistantUid));
      constraints.push(where('semesterParity', '==', assistantSemesterParity));
    }
    let initialized = false;
    const unsubscribe = onSnapshot(
      query(collection(db, COLLECTIONS.sessions), ...constraints),
      (snapshot) => {
        if (initialized && typeof snapshot.docChanges === 'function') {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              markRecentlyCreated('sessions', change.doc.id);
            }
          });
        }
        initialized = true;
        const nextData = snapshot.docs
          .map((document) => {
            const session = document.data() as Omit<SessionDoc, 'id'>;
            return {
              ...session,
              id: document.id,
              startsAt: firestoreDateToIso(session.startsAt),
              endsAt: firestoreDateToIso(session.endsAt),
            };
          })
          .filter(
            (item) =>
              (!courseId || item.courseId === courseId) &&
              (!status || item.status === status),
          )
          .sort((a, b) => compareByRecentFirst(
            'sessions',
            a,
            b,
            (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
          ));

        setData(nextData);
        setErrorState(null);
        setResolvedKey(filterKey);
      },
      (snapshotError) => {
        setErrorState(mapLoadError(snapshotError));
        setResolvedKey(filterKey);
      },
    );

    return unsubscribe;
  }, [
    aslabUid,
    assistantUid,
    assistantSemesterParity,
    asprakClassIds,
    asprakScheduleIds,
    asprakUid,
    canQuery,
    courseId,
    filterKey,
    praktikanUid,
    reloadKey,
    status,
  ]);

  const retry = useCallback(() => {
    setData([]);
    setErrorState(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return {
    data: canQuery && resolvedKey === filterKey ? data : [],
    loading,
    error,
    retry,
  };
}
