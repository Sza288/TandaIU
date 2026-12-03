import { useCallback, useEffect, useState } from 'react';

import {
  asprakDirectoryReader,
  praktikanDirectoryReader,
  type EligibleAsprak,
  type EligiblePraktikan,
  type ListEligibleAspraksArgs,
  type ListEligiblePraktikansArgs,
} from '../features/distribution/directoryReader';
import {
  subscribeToAllClassEnrollments,
  subscribeToAsprakAssignments,
  type AsprakAssignmentFilter,
} from '../services/distributionService';
import type { EnrollmentRecord } from '../services/enrollmentService';
import type { AsprakAssignment } from '../types/praktikum';

export type UseAsprakAssignmentsResult = {
  data: AsprakAssignment[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export type UseAllClassEnrollmentsResult = {
  data: EnrollmentRecord[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export type UseEligiblePraktikansResult = {
  data: EligiblePraktikan[];
  loading: boolean;
  error: string | null;
  reload: () => void;
};

export type UseEligibleAspraksResult = {
  data: EligibleAsprak[];
  loading: boolean;
  error: string | null;
  reload: () => void;
};

const EMPTY_ASSIGNMENTS: AsprakAssignment[] = [];

export function useAsprakAssignments(
  filter?: AsprakAssignmentFilter,
  options?: { allowAll?: boolean },
): UseAsprakAssignmentsResult {
  const classId = filter?.classId?.trim() ?? '';
  const uid = filter?.uid?.trim() ?? '';
  const allowAll = options?.allowAll === true;
  const hasScope = Boolean(classId || uid || allowAll);
  const filterKey = `${classId}::${uid}::${allowAll ? 'all' : 'scoped'}::`;
  const [dataState, setData] = useState<AsprakAssignment[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const effectiveKey = `${filterKey}${reloadKey}`;
  const data = hasScope ? dataState : EMPTY_ASSIGNMENTS;
  const loading = hasScope && resolvedKey !== effectiveKey;
  const error = hasScope && resolvedKey === effectiveKey ? errorState : null;

  useEffect(() => {
    if (!hasScope) return undefined;

    const unsubscribe = subscribeToAsprakAssignments(
      { classId: classId || undefined, uid: uid || undefined },
      (records) => {
        setData(records);
        setErrorState(null);
        setResolvedKey(effectiveKey);
      },
      (message) => {
        setData([]);
        setErrorState(message);
        setResolvedKey(effectiveKey);
      },
    );

    return unsubscribe;
  }, [classId, effectiveKey, hasScope, uid]);

  const retry = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

export function useAllClassEnrollments(enabled = true): UseAllClassEnrollmentsResult {
  const [data, setData] = useState<EnrollmentRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;

    const unsubscribe = subscribeToAllClassEnrollments(
      (records) => {
        setData(records);
        setError(null);
        setResolvedKey(reloadKey);
      },
      (message) => {
        setData([]);
        setError(message);
        setResolvedKey(reloadKey);
      },
    );

    return unsubscribe;
  }, [enabled, reloadKey]);

  const retry = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  return {
    data: enabled ? data : [],
    loading: enabled && resolvedKey !== reloadKey,
    error: enabled && resolvedKey === reloadKey ? error : null,
    retry,
  };
}

export function useEligiblePraktikans(
  args?: ListEligiblePraktikansArgs,
): UseEligiblePraktikansResult {
  const classId = args?.classId?.trim() ?? '';
  const courseId = args?.courseId?.trim() ?? '';
  const semester = args?.semester;
  const semesterParity = args?.semesterParity;
  const argsKey = `${classId}::${courseId}::${semester ?? ''}::${semesterParity ?? ''}`;
  const [data, setData] = useState<EligiblePraktikan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const effectiveKey = `${argsKey}::${reloadKey}`;

  useEffect(() => {
    let cancelled = false;

    praktikanDirectoryReader
      .listEligiblePraktikans({
        classId: classId || undefined,
        courseId: courseId || undefined,
        semester,
        semesterParity,
      })
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setError(null);
        setResolvedKey(effectiveKey);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setData([]);
        setError(reason instanceof Error ? reason.message : 'Gagal memuat direktori praktikan.');
        setResolvedKey(effectiveKey);
      });

    return () => {
      cancelled = true;
    };
  }, [classId, courseId, effectiveKey, semester, semesterParity]);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading: resolvedKey !== effectiveKey, error, reload };
}

export function useEligibleAspraks(
  args?: ListEligibleAspraksArgs,
): UseEligibleAspraksResult {
  const classId = args?.classId?.trim() ?? '';
  const [data, setData] = useState<EligibleAsprak[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const effectiveKey = `${classId}::${reloadKey}`;

  useEffect(() => {
    let cancelled = false;

    asprakDirectoryReader
      .listEligibleAspraks(classId ? { classId } : undefined)
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setError(null);
        setResolvedKey(effectiveKey);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setData([]);
        setError(reason instanceof Error ? reason.message : 'Gagal memuat direktori Asprak.');
        setResolvedKey(effectiveKey);
      });

    return () => {
      cancelled = true;
    };
  }, [classId, effectiveKey]);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading: resolvedKey !== effectiveKey, error, reload };
}
