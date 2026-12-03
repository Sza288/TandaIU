import { collection, documentId, onSnapshot, query, where } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import { useAuthSession } from "../features/auth/AuthSessionContext";
import { db } from "../lib/firebase";
import { useAsprakAccess } from "./useAsprakAccess";
import { COLLECTIONS, type ScheduleDoc } from "../types/praktikum";
import { compareByRecentFirst, markRecentlyCreated } from "../utils/recentOrder";

export type SchedulesFilter = {
  classId?: string;
  /**
   * Kelas yang boleh dibaca praktikan. Rules menolak list `schedules` tanpa
   * batasan kelas, jadi filter ini wajib untuk peran praktikan.
   */
  classIds?: string[];
};

/** Batas maksimum operator `in` pada Firestore. */
const IN_QUERY_LIMIT = 30;

export type UseSchedulesResult = {
  data: ScheduleDoc[];
  loading: boolean;
  error: string | null;
};

function mapLoadError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";

  if (code.includes("permission-denied")) {
    return "Anda tidak memiliki izin melihat data ini";
  }
  if (code.includes("unavailable")) {
    return "Koneksi bermasalah";
  }
  return "Terjadi kesalahan saat memuat data.";
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

export function useSchedules(filter?: SchedulesFilter): UseSchedulesResult {
  const classId = filter?.classId;
  const classIdsKey = (filter?.classIds ?? []).join("|");
  const classIds = useMemo(
    () => (classIdsKey ? classIdsKey.split("|") : []),
    [classIdsKey],
  );
  const authSession = useAuthSession();
  const profile = authSession?.status === "authenticated" ? authSession.profile : null;
  const assistant = profile?.role === "asisten" ? profile : null;
  const asprak = profile?.role === "asprak" ? profile : null;
  const aslab = profile?.role === "aslab" ? profile : null;
  const praktikan = profile?.role === "praktikan" ? profile : null;
  const asprakScope = useAsprakAccess();
  const assistantUid = assistant?.uid ?? "";
  const praktikanUid = praktikan?.uid ?? "";
  const asprakUid = asprak?.uid ?? "";
  const aslabUid = aslab?.uid ?? "";
  const asprakClassIds = useMemo(
    () => (asprakUid ? asprakScope.classIds : []),
    [asprakScope.classIds, asprakUid],
  );
  const asprakScheduleIds = useMemo(
    () => (asprakUid ? asprakScope.scheduleIds : []),
    [asprakScope.scheduleIds, asprakUid],
  );
  const assistantSemesterParity = assistant?.assistantSemesterParity;
  const assignmentMissing = Boolean(assistant && !assistantSemesterParity);
  const filterKey = `${classId ?? ""}::${assistantUid}::${assistantSemesterParity ?? ""}::${aslabUid}::${praktikanUid}::${asprakUid}::${classIdsKey}::${asprakClassIds.join("|")}::${asprakScheduleIds.join("|")}`;

  const [data, setData] = useState<ScheduleDoc[]>([]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);

  const allowedClassIds = useMemo(
    () => classIds.filter(Boolean).slice(0, IN_QUERY_LIMIT),
    [classIds],
  );

  /** Praktikan tanpa kelas terdaftar tidak punya query yang sah menurut Rules. */
  const noQueryPossible = Boolean(
    (praktikanUid && !assistantUid && allowedClassIds.length === 0)
    || (asprakUid && !classId && asprakClassIds.length === 0 && asprakScheduleIds.length === 0),
  );
  const canQuery = Boolean(
    !assignmentMissing
    && !noQueryPossible
    && (aslabUid || assistantUid || asprakUid || praktikanUid || classId),
  );
  const loading = canQuery && resolvedKey !== filterKey;
  const error = assignmentMissing
    ? "Penugasan semester akun Asprak belum dikonfigurasi."
    : asprakScope.error
      ? asprakScope.error
      : resolvedKey === filterKey
        ? errorState
        : null;

  useEffect(() => {
    if (!canQuery) return undefined;

    const queries = [];
    if (aslabUid) {
      queries.push(
        classId
          ? query(collection(db, COLLECTIONS.schedules), where("classId", "==", classId))
          : query(collection(db, COLLECTIONS.schedules)),
      );
    } else if (assistantUid) {
      const constraints = [
        where("assistantUid", "==", assistantUid),
        where("semesterParity", "==", assistantSemesterParity),
      ];
      if (classId) constraints.push(where("classId", "==", classId));
      queries.push(query(collection(db, COLLECTIONS.schedules), ...constraints));
    } else if (asprakUid) {
      if (classId) {
        queries.push(query(
          collection(db, COLLECTIONS.schedules),
          where("classId", "==", classId),
        ));
      } else {
        chunks(asprakClassIds, IN_QUERY_LIMIT).forEach((ids) => {
          queries.push(query(
            collection(db, COLLECTIONS.schedules),
            where("classId", "in", ids),
          ));
        });
        chunks(asprakScheduleIds, IN_QUERY_LIMIT).forEach((ids) => {
          queries.push(query(
            collection(db, COLLECTIONS.schedules),
            where(documentId(), "in", ids),
          ));
        });
      }
    } else if (praktikanUid) {
      queries.push(query(
        collection(db, COLLECTIONS.schedules),
        where("classId", "in", allowedClassIds),
      ));
    } else if (classId) {
      queries.push(query(
        collection(db, COLLECTIONS.schedules),
        where("classId", "==", classId),
      ));
    }

    if (queries.length === 0) {
      return undefined;
    }

    const current = new Map<string, ScheduleDoc>();
    const initialized = new WeakSet<object>();
    const unsubscribers = queries.map((scheduleQuery) => onSnapshot(
      scheduleQuery,
      (snapshot) => {
        const isInitial = !initialized.has(scheduleQuery);
        initialized.add(scheduleQuery);
        if (typeof snapshot.docChanges === 'function') {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              current.delete(change.doc.id);
            } else if (!isInitial && change.type === 'added') {
              markRecentlyCreated('schedules', change.doc.id);
            }
          });
        }
        snapshot.docs.forEach((document) => {
          current.set(document.id, {
            id: document.id,
            ...(document.data() as Omit<ScheduleDoc, "id">),
          });
        });
        const nextData = [...current.values()]
          .filter((item) => !classId || item.classId === classId)
          .filter((item) => !asprakUid || !asprakScheduleIds.length
            || asprakScheduleIds.includes(item.id))
          .sort((a, b) => compareByRecentFirst(
            'schedules',
            a,
            b,
            (left, right) => left.dayOfWeek - right.dayOfWeek || left.startTime.localeCompare(right.startTime),
          ));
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
    asprakScheduleIds,
    asprakUid,
    assistantUid,
    assistantSemesterParity,
    canQuery,
    classId,
    filterKey,
    praktikanUid,
  ]);

  return {
    data: canQuery && resolvedKey === filterKey ? data : [],
    loading,
    error,
  };
}
