import {
  buildFineDocument,
  buildFineId,
  decideFineCreation,
  parseFineAmount,
  type FineCreationDecision,
} from './fineCreation.js';

export type FineDocumentReferenceLike = {
  id?: string;
  path?: string;
};

export type FineDocumentSnapshotLike = {
  exists?: boolean | (() => boolean);
  data?: (() => Record<string, unknown> | undefined) | Record<string, unknown>;
};

export type FineFirestoreLike = {
  doc: (path: string) => any;
};

export type FineTransactionLike = {
  get: (ref: any) => Promise<FineDocumentSnapshotLike> | FineDocumentSnapshotLike;
  create: (ref: any, data: any) => void;
};

export type CreateFineIfLateInput = {
  transaction: FineTransactionLike;
  db: FineFirestoreLike;
  attendanceRef: FineDocumentReferenceLike;
  amount: unknown;
  now: unknown;
};

export type CreateFineIfLateResult = FineCreationDecision & {
  fineId: string;
  fineRef: any;
};

function readStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

function readSnapshotData(
  snapshot: FineDocumentSnapshotLike | undefined | null,
): Record<string, unknown> | undefined {
  if (!snapshot) return undefined;
  const rawData = snapshot.data;
  if (typeof rawData === 'function') return rawData();
  if (rawData && typeof rawData === 'object') return rawData;
  return undefined;
}

function snapshotExists(snapshot: FineDocumentSnapshotLike | undefined | null): boolean {
  if (!snapshot) return false;
  const exists = snapshot.exists;
  if (typeof exists === 'function') return exists();
  return exists === true;
}

function readRefId(ref: FineDocumentReferenceLike): string {
  if (typeof ref.id === 'string' && ref.id.trim()) return ref.id.trim();
  if (typeof ref.path === 'string') {
    const pathId = ref.path.split('/').pop()?.trim();
    if (pathId) return pathId;
  }
  throw new Error('Identitas presensi tidak valid.');
}

function readIdentity(
  attendanceData: Record<string, unknown> | undefined,
  attendanceId: string,
): { sessionId: string; uid: string } {
  const sessionId = readStatus(attendanceData?.sessionId);
  const uid = readStatus(attendanceData?.praktikanId ?? attendanceData?.uid);

  if (sessionId && uid) {
    if (buildFineId(sessionId, uid) !== attendanceId) {
      throw new Error('Identitas presensi tidak cocok dengan pasangan sesi dan pengguna.');
    }
    return { sessionId, uid };
  }

  const separator = attendanceId.indexOf('_');
  if (separator < 1 || separator === attendanceId.length - 1) {
    throw new Error('Identitas presensi tidak valid.');
  }
  const fallbackSessionId = attendanceId.slice(0, separator);
  const fallbackUid = attendanceId.slice(separator + 1);
  if (buildFineId(fallbackSessionId, fallbackUid) !== attendanceId) {
    throw new Error('Identitas presensi tidak valid.');
  }
  return { sessionId: fallbackSessionId, uid: fallbackUid };
}

export async function createFineIfLate({
  transaction,
  db,
  attendanceRef,
  amount,
  now,
}: CreateFineIfLateInput): Promise<CreateFineIfLateResult> {
  const validAmount = parseFineAmount(amount);
  const attendanceSnapshot = await transaction.get(attendanceRef);
  const attendanceData = readSnapshotData(attendanceSnapshot);
  const attendanceId = readRefId(attendanceRef);
  const { sessionId, uid } = readIdentity(attendanceData, attendanceId);

  const permitRef = db.doc(`permits/${buildFineId(sessionId, uid)}`);
  const fineRef = db.doc(`fines/${attendanceId}`);
  const [permitSnapshot, fineSnapshot] = await Promise.all([
    transaction.get(permitRef),
    transaction.get(fineRef),
  ]);
  const permitData = readSnapshotData(permitSnapshot);
  const fineData = readSnapshotData(fineSnapshot);

  const decision = decideFineCreation({
    lateStatus: readStatus(attendanceData?.lateStatus),
    attendanceStatus: readStatus(attendanceData?.status),
    permitStatus: readStatus(permitData?.status),
    existingFine: snapshotExists(fineSnapshot) ? { status: readStatus(fineData?.status) } : false,
  });

  if (decision.action === 'create') {
    const fine = buildFineDocument({
      uid,
      sessionId,
      attendanceId,
      amount: validAmount,
      createdAt: now,
    });
    transaction.create(fineRef, fine);
  }

  return { ...decision, fineId: attendanceId, fineRef };
}
