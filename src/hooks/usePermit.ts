import { useEffect, useMemo, useState } from 'react';
import { Permit } from '../features/permit/permit.types';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { subscribePermits } from '../services/permitService';
import { useSessions } from './useSessions';

type PermitSnapshot = {
  key: string | null;
  permits: Permit[];
  error: string | null;
};

export type UsePermitsResult = {
  data: Permit[];
  error: string | null;
};

export type UsePermitResult = {
  data: Permit | undefined;
  error: string | null;
};

/**
 * Berlangganan izin secara realtime. Asisten/Asprak menerima izin sesi dalam
 * cakupannya, praktikan hanya menerima izin miliknya sendiri (sesuai rules).
 */
export function usePermits(): UsePermitsResult {
  const session = useAuthSession();
  const profile = session?.status === 'authenticated' ? session.profile : null;
  const uid = profile?.uid ?? null;
  const role = profile?.role ?? null;
  const isReviewer = role === 'asisten' || role === 'asprak';
  const assistantSessions = useSessions();
  const sessionKey = isReviewer
    ? assistantSessions.data.map((item) => item.id).join('|')
    : '';
  const sessionIds = useMemo(
    () => (isReviewer ? (sessionKey ? sessionKey.split('|') : []) : undefined),
    [isReviewer, sessionKey],
  );
  const key = uid && role ? `${role}:${uid}` : null;
  const [snapshot, setSnapshot] = useState<PermitSnapshot>({
    key: null,
    permits: [],
    error: null,
  });

  useEffect(() => {
    if (!key || !uid || !role) return;

    const scope = isReviewer ? { sessionIds: sessionIds ?? [] } : { studentId: uid };
    return subscribePermits(
      scope,
      (next) => setSnapshot({ key, permits: next, error: null }),
      (message) => {
        console.warn('[permit] Gagal memuat izin:', message);
        setSnapshot({ key, permits: [], error: message });
      },
    );
  }, [isReviewer, key, role, uid, sessionIds]);

  return snapshot.key === key
    ? { data: snapshot.permits, error: snapshot.error }
    : { data: [], error: null };
}

/** Memantau satu pengajuan izin berdasarkan id. */
export function usePermit(permitId: string | null): UsePermitResult {
  const { data: permits, error } = usePermits();
  if (!permitId) return { data: undefined, error };
  return { data: permits.find((permit) => permit.id === permitId), error };
}
