import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient, FirestoreWriteOp } from '../firestore/restClient.js';
import { normalizeActorRole } from './access.js';

const BATCH_LIMIT = 450;

function safeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(safeId).filter(Boolean))];
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function handleSyncAsprakAccess(
  auth: { uid: string } | undefined,
  db: FirestoreClient,
): Promise<{ ok: true; classIds: string[]; scheduleIds: string[] }> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;

  const profileSnapshot = await db.getDoc(`users/${uid}`);
  if (!profileSnapshot.exists || !profileSnapshot.data) {
    throw new ApiError('permission-denied', 'Profil pengguna tidak ditemukan.');
  }
  const role = normalizeActorRole(profileSnapshot.data.role);
  if (role !== 'asprak') {
    return { ok: true, classIds: [], scheduleIds: [] };
  }

  const assignments = await db.query('asprakAssignments', [
    { field: 'uid', op: '==', value: uid },
  ]);

  const classIdsSet = new Set<string>();
  const scheduleIdsSet = new Set<string>();
  const assignmentIds: string[] = [];

  for (const doc of assignments) {
    const assignment = doc.data ?? {};
    if (assignment.active === false) continue;
    assignmentIds.push(doc.id);
    stringArray(assignment.classIds).forEach((classId) => classIdsSet.add(classId));
    stringArray(assignment.scheduleIds).forEach((scheduleId) => scheduleIdsSet.add(scheduleId));
  }

  const classIds = [...classIdsSet].sort();
  const scheduleIds = [...scheduleIdsSet].sort();
  assignmentIds.sort();

  const now = FirestoreTimestamp.now();
  const writes: FirestoreWriteOp[] = [];

  for (const classId of classIds) {
    writes.push({
      kind: 'set',
      path: `asprakClassAccess/${classId}_${uid}`,
      merge: true,
      data: {
        uid,
        classId,
        assignmentIds,
        active: true,
        updatedAt: now,
      },
    });
  }
  for (const scheduleId of scheduleIds) {
    writes.push({
      kind: 'set',
      path: `asprakScheduleAccess/${scheduleId}_${uid}`,
      merge: true,
      data: {
        uid,
        scheduleId,
        assignmentIds,
        active: true,
        updatedAt: now,
      },
    });
  }

  const [existingClasses, existingSchedules] = await Promise.all([
    db.query('asprakClassAccess', [{ field: 'uid', op: '==', value: uid }]),
    db.query('asprakScheduleAccess', [{ field: 'uid', op: '==', value: uid }]),
  ]);

  const currentClassSet = new Set(classIds);
  const currentScheduleSet = new Set(scheduleIds);

  for (const doc of existingClasses) {
    if (!currentClassSet.has(safeId(doc.data?.classId))) {
      writes.push({ kind: 'delete', path: doc.path });
    }
  }
  for (const doc of existingSchedules) {
    if (!currentScheduleSet.has(safeId(doc.data?.scheduleId))) {
      writes.push({ kind: 'delete', path: doc.path });
    }
  }

  for (const batch of chunk(writes, BATCH_LIMIT)) {
    await db.commitBatch(batch);
  }

  return { ok: true, classIds, scheduleIds };
}
