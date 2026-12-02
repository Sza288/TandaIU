import { collection, documentId, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';

import { db } from '../lib/firebase';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { useAsprakAccess } from './useAsprakAccess';
import { COLLECTIONS, type ClassDoc } from '../types/praktikum';

export type ClassesFilter = {
  courseId?: string;
  classId?: string;
  classIds?: string[];
};

const IN_QUERY_LIMIT = 30;
const EMPTY_CLASSES: ClassDoc[] = [];

export type UseClassesResult = {
  data: ClassDoc[];
  loading: boolean;
  error: string | null;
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

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

export function useClasses(filter?: ClassesFilter): UseClassesResult {
  const courseId = filter?.courseId;
  const classId = filter?.classId;
  const classIdsKey = (filter?.classIds ?? []).join('|');
  const classIds = useMemo(
    () => (classIdsKey ? classIdsKey.split('|') : []),
    [classIdsKey],
  );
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
    () => (asprakUid ? asprakScope.classIds : []),
    [asprakScope.classIds, asprakUid],
  );
  const assignmentMissing = Boolean(assistant && !assistantSemesterParity);
  const allowedClassIds = useMemo(
    () => classIds.filter(Boolean).slice(0, IN_QUERY_LIMIT),
    [classIds],
  );
  const noQueryPossible = Boolean(
    (praktikanUid && !assistantUid && !classId && allowedClassIds.length === 0)
    || (asprakUid && !classId && asprakClassIds.length === 0),
  );
  const canQuery = Boolean(
    !assignmentMissing
    && !noQueryPossible
    && (assistantUid || asprakUid || aslabUid || praktikanUid || classId || allowedClassIds.length > 0),
  );
  const filterKey = `${courseId ?? ''}::${classId ?? ''}::${assistantUid}::${assistantSemesterParity ?? ''}::${praktikanUid}::${asprakUid}::${aslabUid}::${classIdsKey}::${asprakClassIds.join('|')}`;
  const [dataState, setData] = useState<ClassDoc[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);

  const data = canQuery && resolvedKey === filterKey ? dataState : EMPTY_CLASSES;
  const loading = canQuery && resolvedKey !== filterKey;
  const error = assignmentMissing
    ? 'Penugasan semester akun Asprak belum dikonfigurasi.'
    : asprakScope.error
      ? asprakScope.error
      : noQueryPossible
        ? null
        : resolvedKey === filterKey ? errorState : null;

  useEffect(() => {
    if (!canQuery) return undefined;

    const queries = [];
    if (assistantUid) {
      const constraints = [
        where('assistantUid', '==', assistantUid),
        where('semesterParity', '==', assistantSemesterParity),
      ];
      if (classId) constraints.push(where(documentId(), '==', classId));
      else if (allowedClassIds.length > 0) {
        constraints.push(where(documentId(), 'in', allowedClassIds));
      }
      queries.push(query(collection(db, COLLECTIONS.classes), ...constraints));
    } else if (asprakUid) {
      if (classId) {
        queries.push(query(
          collection(db, COLLECTIONS.classes),
          where(documentId(), '==', classId),
        ));
      } else {
        chunks(asprakClassIds, IN_QUERY_LIMIT).forEach((ids) => {
          queries.push(query(
            collection(db, COLLECTIONS.classes),
            where(documentId(), 'in', ids),
          ));
        });
      }
    } else if (praktikanUid) {
      if (classId) {
        queries.push(query(
          collection(db, COLLECTIONS.classes),
          where(documentId(), '==', classId),
        ));
      } else {
        queries.push(query(
          collection(db, COLLECTIONS.classes),
          where(documentId(), 'in', allowedClassIds),
        ));
      }
    } else if (classId) {
      queries.push(query(
        collection(db, COLLECTIONS.classes),
        where(documentId(), '==', classId),
      ));
    } else if (allowedClassIds.length > 0) {
      queries.push(query(
        collection(db, COLLECTIONS.classes),
        where(documentId(), 'in', allowedClassIds),
      ));
    } else if (aslabUid) {
      queries.push(query(collection(db, COLLECTIONS.classes)));
    }

    if (queries.length === 0) {
      return undefined;
    }

    const current = new Map<string, ClassDoc>();
    const unsubscribers = queries.map((classQuery) => onSnapshot(
      classQuery,
      (snapshot) => {
        snapshot.docs.forEach((document) => {
          current.set(document.id, {
            id: document.id,
            ...(document.data() as Omit<ClassDoc, 'id'>),
          });
        });
        const nextData = [...current.values()]
          .filter((item) =>
            (!classId || item.id === classId)
            && (allowedClassIds.length === 0 || allowedClassIds.includes(item.id))
            && (!asprakClassIds.length || asprakClassIds.includes(item.id))
            && (!courseId || item.courseId === courseId));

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
  }, [
    allowedClassIds,
    aslabUid,
    asprakClassIds,
    asprakUid,
    assistantUid,
    assistantSemesterParity,
    canQuery,
    classId,
    courseId,
    filterKey,
    praktikanUid,
  ]);

  return { data: assignmentMissing ? EMPTY_CLASSES : data, loading, error };
}
