export type RecentCollection = 'schedules' | 'sessions';

const recentTimestamps: Record<RecentCollection, Map<string, number>> = {
  schedules: new Map(),
  sessions: new Map(),
};

let monotonicClock = 0;

function nextTimestamp(): number {
  const now = Date.now();
  monotonicClock = now > monotonicClock ? now : monotonicClock + 1;
  return monotonicClock;
}

export function markRecentlyCreated(collection: RecentCollection, id: string): void {
  const normalized = id.trim();
  if (!normalized) return;
  recentTimestamps[collection].set(normalized, nextTimestamp());
}

export function getRecentCreatedTimestamp(
  collection: RecentCollection,
  id: string,
  createdAt?: string,
): number {
  const recorded = recentTimestamps[collection].get(id);
  if (typeof recorded === 'number') return recorded;
  if (createdAt) {
    const parsed = Date.parse(createdAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function compareByRecentFirst<T extends { id: string; createdAt?: string }>(
  collection: RecentCollection,
  a: T,
  b: T,
  fallback: (left: T, right: T) => number,
): number {
  const aRecent = getRecentCreatedTimestamp(collection, a.id, a.createdAt);
  const bRecent = getRecentCreatedTimestamp(collection, b.id, b.createdAt);
  if (aRecent !== bRecent) {
    return bRecent - aRecent;
  }
  return fallback(a, b);
}

export function clearRecentOrderForTests(): void {
  recentTimestamps.schedules.clear();
  recentTimestamps.sessions.clear();
  monotonicClock = 0;
}
