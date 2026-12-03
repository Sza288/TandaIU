import { useEffect, useMemo, useState } from 'react';
import { Permit } from '../features/permit/permit.types';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { subscribePermits } from '../services/permitService';
import { useSessions } from './useSessions';

type PermitSnapshot = {
  key: string | null;
  permits: Permit[];
};

/**
 * Berlangganan izin secara realtime. Asisten menerima seluruh izin,
 * praktikan hanya menerima izin miliknya sendiri (sesuai security rules).
 */
export function usePermits(): Permit[] {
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
  const [snapshot, setSnapshot] = useState<PermitSnapshot>({ key: null, permits: [] });

  useEffect(() => {
    if (!key || !uid || !role) return;

    const scope = isReviewer ? { sessionIds: sessionIds ?? [] } : { studentId: uid };
    return subscribePermits(
      scope,
      (next) => setSnapshot({ key, permits: next }),
      (message) => {
        console.warn('[permit] Gagal memuat izin:', message);
        setSnapshot({ key, permits: [] });
      },
    );
  }, [isReviewer, key, role, uid, sessionIds]);

  return snapshot.key === key ? snapshot.permits : [];
}

/** Memantau satu pengajuan izin berdasarkan id. */
export function usePermit(permitId: string | null): Permit | undefined {
  const permits = usePermits();
  if (!permitId) return undefined;
  return permits.find((permit) => permit.id === permitId);
}
