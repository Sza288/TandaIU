import { useCallback, useEffect, useState } from 'react';

import {
  subscribeToMyStudentDirectory,
  type StudentDirectoryRecord,
} from '../services/enrollmentService';
import {
  subscribeToMyPraktikanEnrollment,
  subscribeToPraktikanEnrollments,
  type PraktikanEnrollmentFilter,
} from '../services/praktikanEnrollmentService';
import type { PraktikanEnrollmentDoc } from '../types/praktikum';

export type UsePraktikanEnrollmentsResult = {
  data: PraktikanEnrollmentDoc[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export function usePraktikanEnrollments(
  filter?: PraktikanEnrollmentFilter,
): UsePraktikanEnrollmentsResult {
  const uid = filter?.uid?.trim() ?? '';
  const status = filter?.status ?? '';
  const semesterParity = filter?.semesterParity ?? '';
  const filterKey = `${uid}::${status}::${semesterParity}`;
  const [dataState, setData] = useState<PraktikanEnrollmentDoc[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const data = resolvedKey === filterKey ? dataState : [];
  const loading = resolvedKey !== filterKey;
  const error = resolvedKey === filterKey ? errorState : null;

  useEffect(() => {
    const unsubscribe = subscribeToPraktikanEnrollments(
      {
        ...(uid ? { uid } : {}),
        ...(status ? { status } : {}),
        ...(semesterParity ? { semesterParity } : {}),
      },
      (records) => {
        setData(records);
        setErrorState(null);
        setResolvedKey(filterKey);
      },
      (message) => {
        setData([]);
        setErrorState(message);
        setResolvedKey(filterKey);
      },
    );

    return unsubscribe;
  }, [filterKey, reloadKey, semesterParity, status, uid]);

  const retry = useCallback(() => {
    setData([]);
    setErrorState(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

export type UseMyPraktikanEnrollmentResult = {
  data: PraktikanEnrollmentDoc | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export function useMyPraktikanEnrollment(
  uid: string | null | undefined,
): UseMyPraktikanEnrollmentResult {
  const trimmedUid = uid?.trim() ?? '';
  const [record, setRecord] = useState<PraktikanEnrollmentDoc | null>(null);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedUid, setResolvedUid] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const resolved = Boolean(trimmedUid) && resolvedUid === trimmedUid;
  const loading = Boolean(trimmedUid) && !resolved;
  const data = resolved ? record : null;
  const error = resolved ? errorState : null;

  useEffect(() => {
    if (!trimmedUid) {
      return undefined;
    }

    const unsubscribe = subscribeToMyPraktikanEnrollment(
      trimmedUid,
      (nextRecord) => {
        setRecord(nextRecord);
        setErrorState(null);
        setResolvedUid(trimmedUid);
      },
      (message) => {
        setRecord(null);
        setErrorState(message);
        setResolvedUid(trimmedUid);
      },
    );

    return unsubscribe;
  }, [reloadKey, trimmedUid]);

  const retry = useCallback(() => {
    setRecord(null);
    setErrorState(null);
    setResolvedUid(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

export type UseMyStudentDirectoryResult = {
  data: StudentDirectoryRecord | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export function useMyStudentDirectory(
  uid: string | null | undefined,
): UseMyStudentDirectoryResult {
  const trimmedUid = uid?.trim() ?? '';
  const [record, setRecord] = useState<StudentDirectoryRecord | null>(null);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedUid, setResolvedUid] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const resolved = Boolean(trimmedUid) && resolvedUid === trimmedUid;
  const loading = Boolean(trimmedUid) && !resolved;
  const data = resolved ? record : null;
  const error = resolved ? errorState : null;

  useEffect(() => {
    if (!trimmedUid) {
      return undefined;
    }

    const unsubscribe = subscribeToMyStudentDirectory(
      trimmedUid,
      (nextRecord) => {
        setRecord(nextRecord);
        setErrorState(null);
        setResolvedUid(trimmedUid);
      },
      (message) => {
        setRecord(null);
        setErrorState(message);
        setResolvedUid(trimmedUid);
      },
    );

    return unsubscribe;
  }, [reloadKey, trimmedUid]);

  const retry = useCallback(() => {
    setRecord(null);
    setErrorState(null);
    setResolvedUid(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}
