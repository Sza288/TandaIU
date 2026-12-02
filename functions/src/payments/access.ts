import type {
  DocumentData,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';

export type ActorRole = 'aslab' | 'asprak' | 'asisten' | 'assistant' | 'praktikan';

export type Actor = {
  uid: string;
  role: ActorRole;
  name: string;
  assistantSemesterParity?: 'ganjil' | 'genap';
};

export type SessionLike = {
  assistantUid?: unknown;
  classId?: unknown;
  scheduleId?: unknown;
  semesterParity?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeActorRole(value: unknown): ActorRole | null {
  if (value === 'aslab' || value === 'asprak' || value === 'praktikan') return value;
  if (value === 'asisten' || value === 'assistant') return value;
  return null;
}

export function isLegacyAssistantRole(role: ActorRole): boolean {
  return role === 'asisten' || role === 'assistant';
}

export function createActor(
  uid: string,
  profile: DocumentData | undefined,
  token: Record<string, unknown> | undefined,
): Actor | null {
  if (!profile) return null;
  const role = normalizeActorRole(profile.role);
  if (!role) return null;
  const parity = token?.assistantSemesterParity;
  return {
    uid,
    role,
    name: typeof profile.name === 'string' ? profile.name : '',
    ...(parity === 'ganjil' || parity === 'genap'
      ? { assistantSemesterParity: parity }
      : {}),
  };
}

function hasString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function includesString(value: unknown, expected: string): boolean {
  return Array.isArray(value) && value.some((item) => item === expected);
}

function assignmentAllowsSession(assignment: DocumentData, session: SessionLike): boolean {
  if (assignment.active === false) return false;
  const classId = hasString(session.classId) ? session.classId : '';
  if (!classId || !includesString(assignment.classIds, classId)) return false;

  const scheduleId = hasString(session.scheduleId) ? session.scheduleId : '';
  const assignedSchedules = assignment.scheduleIds;
  if (scheduleId && Array.isArray(assignedSchedules) && assignedSchedules.length > 0) {
    return includesString(assignedSchedules, scheduleId);
  }
  return true;
}

function legacyAssistantAllowsSession(actor: Actor, session: SessionLike): boolean {
  if (!isLegacyAssistantRole(actor.role)) return false;
  if (!hasString(session.assistantUid) || session.assistantUid !== actor.uid) return false;
  if (!actor.assistantSemesterParity) return false;
  return session.semesterParity === actor.assistantSemesterParity;
}

export async function canManageSession(
  db: Firestore,
  actor: Actor,
  session: SessionLike,
): Promise<boolean> {
  if (legacyAssistantAllowsSession(actor, session)) return true;
  if (actor.role !== 'asprak') return false;
  if (hasString(session.assistantUid) && session.assistantUid === actor.uid) return true;

  const snapshot = await db
    .collection('asprakAssignments')
    .where('uid', '==', actor.uid)
    .where('active', '==', true)
    .get();
  return snapshot.docs.some((document) => assignmentAllowsSession(document.data(), session));
}

/**
 * Versi transaksi dipakai untuk keputusan izin agar assignment dibaca pada
 * snapshot yang sama dengan permit/session/fine.
 */
export async function canManageSessionInTransaction(
  transaction: Transaction,
  db: Firestore,
  actor: Actor,
  session: SessionLike,
): Promise<boolean> {
  if (legacyAssistantAllowsSession(actor, session)) return true;
  if (actor.role !== 'asprak') return false;
  if (hasString(session.assistantUid) && session.assistantUid === actor.uid) return true;

  const snapshot = await transaction.get(
    db.collection('asprakAssignments')
      .where('uid', '==', actor.uid)
      .where('active', '==', true),
  );
  return snapshot.docs.some((document) => assignmentAllowsSession(document.data(), session));
}

export function readSessionClassId(session: SessionLike): string {
  return hasString(session.classId) ? session.classId : '';
}

export function readSessionIdFromPermit(permit: DocumentData | undefined): string {
  return isRecord(permit) && typeof permit.sessionId === 'string' ? permit.sessionId : '';
}
