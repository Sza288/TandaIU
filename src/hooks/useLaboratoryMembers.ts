import { useCallback, useEffect, useState } from 'react';

import {
  asprakDirectoryReader,
  praktikanDirectoryReader,
  type EligibleAsprak,
  type EligiblePraktikan,
  type ListEligibleAspraksArgs,
  type ListEligiblePraktikansArgs,
} from '../features/laboratoryDistribution/directoryReader';
import {
  subscribeToAsprakAssignments,
  subscribeToLaboratoryMembers,
  type AsprakAssignmentFilter,
  type LaboratoryMemberFilter,
} from '../services/laboratoryMembershipService';
import type { AsprakAssignment, LaboratoryMember } from '../types/praktikum';

export type UseLaboratoryMembersResult = {
  data: LaboratoryMember[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export type UseAsprakAssignmentsResult = {
  data: AsprakAssignment[];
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

const EMPTY_MEMBERS: LaboratoryMember[] = [];
const EMPTY_ASSIGNMENTS: AsprakAssignment[] = [];

export function useLaboratoryMembers(
  filter?: LaboratoryMemberFilter,
): UseLaboratoryMembersResult {
  const laboratoryId = filter?.laboratoryId?.trim() ?? '';
  const uid = filter?.uid?.trim() ?? '';
  const role = filter?.role;
  const filterKey = `${laboratoryId}::${uid}::${role ?? ''}`;
  const hasFilter = Boolean(laboratoryId || uid || role);
  const [dataState, setData] = useState<LaboratoryMember[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const data = hasFilter ? dataState : EMPTY_MEMBERS;
  const loading = hasFilter && resolvedKey !== filterKey;
  const error = hasFilter && resolvedKey === filterKey ? errorState : null;

  useEffect(() => {
    if (!hasFilter) return undefined;

    const unsubscribe = subscribeToLaboratoryMembers(
      { laboratoryId, uid, role },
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
  }, [filterKey, hasFilter, laboratoryId, reloadKey, role, uid]);

  const retry = useCallback(() => {
    setData([]);
    setErrorState(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

export function useAsprakAssignments(
  filter?: AsprakAssignmentFilter,
): UseAsprakAssignmentsResult {
  const laboratoryId = filter?.laboratoryId?.trim() ?? '';
  const uid = filter?.uid?.trim() ?? '';
  const filterKey = `${laboratoryId}::${uid}`;
  const hasFilter = Boolean(laboratoryId || uid);
  const [dataState, setData] = useState<AsprakAssignment[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const data = hasFilter ? dataState : EMPTY_ASSIGNMENTS;
  const loading = hasFilter && resolvedKey !== filterKey;
  const error = hasFilter && resolvedKey === filterKey ? errorState : null;

  useEffect(() => {
    if (!hasFilter) return undefined;

    const unsubscribe = subscribeToAsprakAssignments(
      { laboratoryId, uid },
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
  }, [filterKey, hasFilter, laboratoryId, reloadKey, uid]);

  const retry = useCallback(() => {
    setData([]);
    setErrorState(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

export function useEligiblePraktikans(
  args?: ListEligiblePraktikansArgs,
): UseEligiblePraktikansResult {
  const laboratoryId = args?.laboratoryId?.trim() ?? '';
  const courseId = args?.courseId?.trim() ?? '';
  const semesterParity = args?.semesterParity;
  const argsKey = `${laboratoryId}::${courseId}::${semesterParity ?? ''}`;
  const [data, setData] = useState<EligiblePraktikan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    praktikanDirectoryReader
      .listEligiblePraktikans({ laboratoryId, courseId, semesterParity })
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setError(null);
        setResolvedKey(argsKey);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setData([]);
        setError(reason instanceof Error ? reason.message : 'Gagal memuat direktori praktikan.');
        setResolvedKey(argsKey);
      });

    return () => {
      cancelled = true;
    };
  }, [argsKey, courseId, laboratoryId, reloadKey, semesterParity]);

  const reload = useCallback(() => {
    setData([]);
    setError(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading: resolvedKey !== argsKey, error, reload };
}

export type UseEligibleAspraksResult = {
  data: EligibleAsprak[];
  loading: boolean;
  error: string | null;
  reload: () => void;
};

export function useEligibleAspraks(
  args?: ListEligibleAspraksArgs,
): UseEligibleAspraksResult {
  const laboratoryId = args?.laboratoryId?.trim() ?? '';
  const argsKey = laboratoryId;
  const [data, setData] = useState<EligibleAsprak[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    asprakDirectoryReader
      .listEligibleAspraks(laboratoryId ? { laboratoryId } : undefined)
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setError(null);
        setResolvedKey(argsKey);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setData([]);
        setError(reason instanceof Error ? reason.message : 'Gagal memuat direktori Asprak.');
        setResolvedKey(argsKey);
      });

    return () => {
      cancelled = true;
    };
  }, [argsKey, laboratoryId, reloadKey]);

  const reload = useCallback(() => {
    setData([]);
    setError(null);
    setResolvedKey(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { data, loading: resolvedKey !== argsKey, error, reload };
}
