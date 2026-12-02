import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore } from './admin.js';
import { normalizeActorRole } from './payments/access.js';

const REGION = 'us-central1';
const BATCH_LIMIT = 450;

type AccessScope = {
  classIds: string[];
  scheduleIds: string[];
  assignmentIds: string[];
};

function safeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(safeId).filter(Boolean))];
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export async function handleSyncAsprakAccess(
  auth: { uid: string } | undefined,
  db: Firestore,
): Promise<{ ok: true; classIds: string[]; scheduleIds: string[] }> {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Autentikasi diperlukan.');
  }
  const uid = auth.uid;

  const profileSnapshot = await db.doc(`users/${uid}`).get();
  if (!profileSnapshot.exists) {
    throw new HttpsError('permission-denied', 'Profil pengguna tidak ditemukan.');
  }
  const role = normalizeActorRole(profileSnapshot.data()?.role);
  if (role !== 'asprak') {
    return { ok: true, classIds: [], scheduleIds: [] };
  }

  const assignmentsSnapshot = await db
    .collection('asprakAssignments')
    .where('uid', '==', uid)
    .get();

  const scope: AccessScope = { classIds: [], scheduleIds: [], assignmentIds: [] };
  const classIds = new Set<string>();
  const scheduleIds = new Set<string>();
  const assignmentIds: string[] = [];

  assignmentsSnapshot.docs.forEach((document) => {
    const assignment = document.data();
    if (assignment.active === false) return;
    assignmentIds.push(document.id);
    stringArray(assignment.classIds).forEach((classId) => classIds.add(classId));
    stringArray(assignment.scheduleIds).forEach((scheduleId) => scheduleIds.add(scheduleId));
  });

  scope.classIds = [...classIds].sort();
  scope.scheduleIds = [...scheduleIds].sort();
  scope.assignmentIds = assignmentIds.sort();

  const now = Timestamp.now();
  const writes: {
    ref: ReturnType<typeof db.doc>;
    data: Record<string, unknown>;
  }[] = [];

  for (const classId of scope.classIds) {
    writes.push({
      ref: db.doc(`asprakClassAccess/${classId}_${uid}`),
      data: {
        uid,
        classId,
        assignmentIds: scope.assignmentIds,
        active: true,
        updatedAt: now,
      },
    });
  }
  for (const scheduleId of scope.scheduleIds) {
    writes.push({
      ref: db.doc(`asprakScheduleAccess/${scheduleId}_${uid}`),
      data: {
        uid,
        scheduleId,
        assignmentIds: scope.assignmentIds,
        active: true,
        updatedAt: now,
      },
    });
  }

  const [classAccessSnapshot, scheduleAccessSnapshot] = await Promise.all([
    db.collection('asprakClassAccess').where('uid', '==', uid).get(),
    db.collection('asprakScheduleAccess').where('uid', '==', uid).get(),
  ]);

  const currentClassIds = new Set(scope.classIds);
  const currentScheduleIds = new Set(scope.scheduleIds);
  const deletes = [
    ...classAccessSnapshot.docs
      .filter((document) => !currentClassIds.has(safeId(document.data().classId)))
      .map((document) => document.ref),
    ...scheduleAccessSnapshot.docs
      .filter((document) => !currentScheduleIds.has(safeId(document.data().scheduleId)))
      .map((document) => document.ref),
  ];

  for (const batchItems of chunk([...writes.map((write) => ({ type: 'set' as const, ...write })), ...deletes.map((ref) => ({ type: 'delete' as const, ref }))], BATCH_LIMIT)) {
    const batch = db.batch();
    batchItems.forEach((item) => {
      if (item.type === 'set') batch.set(item.ref, item.data, { merge: true });
      else batch.delete(item.ref);
    });
    await batch.commit();
  }

  return { ok: true, classIds: scope.classIds, scheduleIds: scope.scheduleIds };
}

/**
 * Menurunkan index baca Asprak dari `asprakAssignments`.
 *
 * Firestore Rules tidak dapat menjalankan query ke `asprakAssignments`,
 * sehingga scope kelas/jadwal harus tersedia sebagai dokumen deterministic:
 * `asprakClassAccess/{classId}_{uid}` dan `asprakScheduleAccess/{scheduleId}_{uid}`.
 * Hanya backend (Admin SDK) yang menulis kedua koleksi ini.
 */
export const syncAsprakAccess = onCall({ region: REGION }, async (request) => handleSyncAsprakAccess(
  request.auth ? { uid: request.auth.uid } : undefined,
  getAdminFirestore(),
));
