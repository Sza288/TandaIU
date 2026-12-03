import { useEffect, useMemo, useState } from 'react';
import { Review } from '../features/review/review.types';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { subscribeReviews } from '../services/reviewService';
import { useSessions } from './useSessions';

type ReviewSnapshot = {
  key: string | null;
  reviews: Review[];
  error: string | null;
};

export type UseReviewsResult = {
  data: Review[];
  error: string | null;
};

/**
 * Berlangganan ulasan secara realtime. Asisten/Asprak menerima ulasan sesi
 * dalam cakupannya, praktikan hanya menerima ulasan miliknya sendiri.
 */
export function useReviews(): UseReviewsResult {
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
  const [snapshot, setSnapshot] = useState<ReviewSnapshot>({
    key: null,
    reviews: [],
    error: null,
  });

  useEffect(() => {
    if (!key || !uid || !role) return;

    const scope = isReviewer ? { sessionIds: sessionIds ?? [] } : { studentId: uid };
    return subscribeReviews(
      scope,
      (next) => setSnapshot({ key, reviews: next, error: null }),
      (message) => {
        console.warn('[review] Gagal memuat ulasan:', message);
        setSnapshot({ key, reviews: [], error: message });
      },
    );
  }, [isReviewer, key, role, uid, sessionIds]);

  return snapshot.key === key
    ? { data: snapshot.reviews, error: snapshot.error }
    : { data: [], error: null };
}

/** Memantau ulasan milik praktikan aktif untuk satu sesi. */
export function useReview(sessionId: string | null): Review | undefined {
  const { data: reviews } = useReviews();
  if (!sessionId) return undefined;
  return reviews.find((review) => review.sessionId === sessionId);
}
