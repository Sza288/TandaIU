import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  where,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore';

import { auth, db } from '../lib/firebase';
import {
  COLLECTIONS,
  type AsprakAssignment,
  type LaboratoryMember,
  type LaboratoryMemberRole,
} from '../types/praktikum';

export type LaboratoryMemberFilter = {
  laboratoryId?: string;
  uid?: string;
  role?: LaboratoryMemberRole;
};

export type AsprakAssignmentFilter = {
  laboratoryId?: string;
  uid?: string;
};

export type LaboratoryMemberListener = (records: LaboratoryMember[]) => void;
export type AsprakAssignmentListener = (records: AsprakAssignment[]) => void;
export type MembershipErrorHandler = (message: string) => void;

function trim(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : [];
}

function toIso(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function mapLaboratoryMember(id: string, data: DocumentData): LaboratoryMember {
  return {
    id,
    uid: trim(data.uid),
    role: data.role === 'asprak' ? 'asprak' : 'praktikan',
    laboratoryId: trim(data.laboratoryId),
    active: data.active !== false,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapAsprakAssignment(id: string, data: DocumentData): AsprakAssignment {
  return {
    id,
    uid: trim(data.uid),
    laboratoryId: trim(data.laboratoryId),
    classIds: isStringArray(data.classIds),
    scheduleIds: isStringArray(data.scheduleIds),
    active: data.active !== false,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function describeMembershipListenerError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code.includes('permission-denied')) {
    return 'Akses data keanggotaan laboratorium ditolak. Firestore Rules belum mengizinkan pembacaan untuk akun ini.';
  }
  if (code.includes('unavailable') || code.includes('network-request-failed')) {
    return 'Data keanggotaan laboratorium tidak dapat dimuat karena koneksi bermasalah.';
  }
  return 'Data keanggotaan laboratorium tidak dapat dimuat. Coba lagi.';
}

function requireAuthenticatedAslab(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi Aslab tidak tersedia.');
  return user.uid;
}

async function assertActorIsActiveAslab(
  transaction: Transaction,
  uid: string,
): Promise<void> {
  const actorSnapshot = await transaction.get(doc(db, 'users', uid));
  if (actorSnapshot.data()?.role !== 'aslab' || actorSnapshot.data()?.active === false) {
    throw new Error('Fitur ini hanya tersedia untuk Aslab aktif.');
  }
}

async function assertActiveLaboratory(
  transaction: Transaction,
  laboratoryId: string,
): Promise<void> {
  const labSnapshot = await transaction.get(
    doc(db, COLLECTIONS.laboratories, laboratoryId),
  );
  if (!labSnapshot.exists()) {
    throw new Error('Laboratorium belum tersedia.');
  }
  if (labSnapshot.data().isActive === false) {
    throw new Error('Laboratorium nonaktif tidak dapat dipilih.');
  }
}

export function subscribeToLaboratoryMembers(
  filter: LaboratoryMemberFilter,
  onData: LaboratoryMemberListener,
  onError?: MembershipErrorHandler,
  database: Firestore = db,
): Unsubscribe {
  const laboratoryId = filter.laboratoryId?.trim() ?? '';
  const uid = filter.uid?.trim() ?? '';
  const constraints: QueryConstraint[] = [];

  if (laboratoryId) constraints.push(where('laboratoryId', '==', laboratoryId));
  if (uid) constraints.push(where('uid', '==', uid));
  if (filter.role) constraints.push(where('role', '==', filter.role));

  if (constraints.length === 0) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    query(collection(database, COLLECTIONS.laboratoryMembers), ...constraints),
    (snapshot) => {
      const records = snapshot.docs
        .map((document) => mapLaboratoryMember(document.id, document.data()))
        .sort((a, b) => a.laboratoryId.localeCompare(b.laboratoryId));
      onData(records);
    },
    (error) => onError?.(describeMembershipListenerError(error)),
  );
}

export function subscribeToAsprakAssignments(
  filter: AsprakAssignmentFilter,
  onData: AsprakAssignmentListener,
  onError?: MembershipErrorHandler,
  database: Firestore = db,
): Unsubscribe {
  const laboratoryId = filter.laboratoryId?.trim() ?? '';
  const uid = filter.uid?.trim() ?? '';
  const constraints: QueryConstraint[] = [];

  if (laboratoryId) constraints.push(where('laboratoryId', '==', laboratoryId));
  if (uid) constraints.push(where('uid', '==', uid));

  if (constraints.length === 0) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    query(collection(database, COLLECTIONS.asprakAssignments), ...constraints),
    (snapshot) => {
      const records = snapshot.docs
        .map((document) => mapAsprakAssignment(document.id, document.data()))
        .sort((a, b) => a.laboratoryId.localeCompare(b.laboratoryId));
      onData(records);
    },
    (error) => onError?.(describeMembershipListenerError(error)),
  );
}

export async function createLaboratoryMember(args: {
  laboratoryId: string;
  uid: string;
  role: LaboratoryMemberRole;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const { laboratoryId, uid, role } = args;
  const reference = doc(db, COLLECTIONS.laboratoryMembers, `${laboratoryId}_${uid}`);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    await assertActiveLaboratory(transaction, laboratoryId);

    if (role === 'praktikan') {
      const directorySnapshot = await transaction.get(
        doc(db, COLLECTIONS.studentDirectory, uid),
      );
      if (!directorySnapshot.exists()) {
        throw new Error('Identitas praktikan belum tersedia di direktori mahasiswa.');
      }
    }

    const memberSnapshot = await transaction.get(reference);
    if (memberSnapshot.exists() && memberSnapshot.data().active !== false) {
      throw new Error('Anggota sudah terdaftar di laboratorium ini.');
    }

    const now = new Date().toISOString();
    transaction.set(reference, {
      uid,
      role,
      laboratoryId,
      active: true,
      createdAt: memberSnapshot.exists() ? toIso(memberSnapshot.data().createdAt) || now : now,
      updatedAt: now,
    });
  });
}

export async function removeLaboratoryMember(args: {
  laboratoryId: string;
  uid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const reference = doc(
    db,
    COLLECTIONS.laboratoryMembers,
    `${args.laboratoryId}_${args.uid}`,
  );

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const memberSnapshot = await transaction.get(reference);
    if (!memberSnapshot.exists()) {
      throw new Error('Keanggotaan sudah tidak ada.');
    }
    transaction.update(reference, {
      active: false,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function transferLaboratoryMember(args: {
  uid: string;
  fromLaboratoryId: string;
  toLaboratoryId: string;
  role: LaboratoryMemberRole;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const { uid, fromLaboratoryId, toLaboratoryId, role } = args;
  if (fromLaboratoryId === toLaboratoryId) {
    throw new Error('Laboratorium asal dan tujuan tidak boleh sama.');
  }

  const fromReference = doc(
    db,
    COLLECTIONS.laboratoryMembers,
    `${fromLaboratoryId}_${uid}`,
  );
  const toReference = doc(
    db,
    COLLECTIONS.laboratoryMembers,
    `${toLaboratoryId}_${uid}`,
  );

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const [fromSnapshot, toSnapshot] = await Promise.all([
      transaction.get(fromReference),
      transaction.get(toReference),
    ]);

    if (!fromSnapshot.exists() || fromSnapshot.data().active === false) {
      throw new Error('Anggota tidak aktif di laboratorium asal.');
    }
    if (fromSnapshot.data().role !== role) {
      throw new Error('Peran anggota tidak sesuai dengan transfer yang dipilih.');
    }
    await assertActiveLaboratory(transaction, toLaboratoryId);
    if (toSnapshot.exists() && toSnapshot.data().active !== false) {
      throw new Error('Anggota sudah terdaftar di laboratorium tujuan.');
    }

    const now = new Date().toISOString();
    transaction.update(fromReference, { active: false, updatedAt: now });
    transaction.set(toReference, {
      uid,
      role,
      laboratoryId: toLaboratoryId,
      active: true,
      createdAt: toSnapshot.exists() ? toIso(toSnapshot.data().createdAt) || now : now,
      updatedAt: now,
    });
  });
}

export async function createAsprakAssignment(args: {
  laboratoryId: string;
  uid: string;
  classIds: string[];
  scheduleIds: string[];
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const { laboratoryId, uid, classIds, scheduleIds } = args;
  const reference = doc(db, COLLECTIONS.asprakAssignments, `${laboratoryId}_${uid}`);

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    await assertActiveLaboratory(transaction, laboratoryId);

    const assignmentSnapshot = await transaction.get(reference);
    if (assignmentSnapshot.exists() && assignmentSnapshot.data().active !== false) {
      throw new Error('Asprak sudah ditugaskan di laboratorium ini.');
    }

    const now = new Date().toISOString();
    transaction.set(reference, {
      uid,
      laboratoryId,
      classIds: isStringArray(classIds),
      scheduleIds: isStringArray(scheduleIds),
      active: true,
      createdAt: assignmentSnapshot.exists()
        ? toIso(assignmentSnapshot.data().createdAt) || now
        : now,
      updatedAt: now,
    });
  });
}

export async function removeAsprakAssignment(args: {
  laboratoryId: string;
  uid: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const reference = doc(
    db,
    COLLECTIONS.asprakAssignments,
    `${args.laboratoryId}_${args.uid}`,
  );

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const assignmentSnapshot = await transaction.get(reference);
    if (!assignmentSnapshot.exists()) {
      throw new Error('Penugasan Asprak sudah tidak ada.');
    }
    transaction.update(reference, {
      active: false,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function transferAsprakAssignment(args: {
  uid: string;
  fromLaboratoryId: string;
  toLaboratoryId: string;
}): Promise<void> {
  const actorUid = requireAuthenticatedAslab();

  const { uid, fromLaboratoryId, toLaboratoryId } = args;
  if (fromLaboratoryId === toLaboratoryId) {
    throw new Error('Laboratorium asal dan tujuan tidak boleh sama.');
  }

  const fromReference = doc(
    db,
    COLLECTIONS.asprakAssignments,
    `${fromLaboratoryId}_${uid}`,
  );
  const toReference = doc(
    db,
    COLLECTIONS.asprakAssignments,
    `${toLaboratoryId}_${uid}`,
  );

  await runTransaction(db, async (transaction) => {
    await assertActorIsActiveAslab(transaction, actorUid);
    const [fromSnapshot, toSnapshot] = await Promise.all([
      transaction.get(fromReference),
      transaction.get(toReference),
    ]);

    if (!fromSnapshot.exists() || fromSnapshot.data().active === false) {
      throw new Error('Asprak tidak aktif di laboratorium asal.');
    }
    await assertActiveLaboratory(transaction, toLaboratoryId);
    if (toSnapshot.exists() && toSnapshot.data().active !== false) {
      throw new Error('Asprak sudah ditugaskan di laboratorium tujuan.');
    }

    const fromData = fromSnapshot.data();
    const now = new Date().toISOString();
    transaction.update(fromReference, { active: false, updatedAt: now });
    transaction.set(toReference, {
      uid,
      laboratoryId: toLaboratoryId,
      classIds: isStringArray(fromData.classIds),
      scheduleIds: isStringArray(fromData.scheduleIds),
      active: true,
      createdAt: toSnapshot.exists() ? toIso(toSnapshot.data().createdAt) || now : now,
      updatedAt: now,
    });
  });
}
