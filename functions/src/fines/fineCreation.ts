import type { LateStatus } from './lateness.js';

export const FINE_CURRENCY = 'IDR' as const;
export const INITIAL_FINE_STATUS = 'unpaid' as const;
export const DEFAULT_LATE_FINE_REASON = 'Keterlambatan presensi praktikum';

export type AttendanceStatusForFine = 'hadir' | 'izin' | 'dibatalkan';
export type PermitStatusForFine = 'pending' | 'approved' | 'rejected';

export type ExistingFineSnapshot = boolean | { status?: unknown } | null | undefined;

export type FineCreationDecisionInput = {
  lateStatus?: LateStatus | string | null;
  attendanceStatus?: AttendanceStatusForFine | string | null;
  permitStatus?: PermitStatusForFine | string | null;
  existingFine?: ExistingFineSnapshot;
  isDuplicateAttendance?: boolean;
};

export type FineCreationSkipReasonCode =
  | 'FINE_ALREADY_EXISTS'
  | 'DUPLICATE_ATTENDANCE'
  | 'PERMIT_APPROVED'
  | 'ATTENDANCE_EXCUSED'
  | 'ATTENDANCE_CANCELLED'
  | 'ATTENDANCE_NOT_PRESENT'
  | 'ON_TIME'
  | 'NOT_LATE';

export type FineCreationDecision =
  | {
      action: 'create';
      reasonCode: 'LATE_ATTENDANCE';
      reason: string;
    }
  | {
      action: 'skip';
      reasonCode: FineCreationSkipReasonCode;
      reason: string;
    };

export type BuildFineDocumentInput<TCreatedAt = unknown> = {
  uid: string;
  sessionId: string;
  attendanceId?: string;
  amount: unknown;
  createdAt: TCreatedAt;
  reason?: string;
};

export type FineDocument<TCreatedAt = unknown> = {
  uid: string;
  sessionId: string;
  attendanceId: string;
  amount: number;
  currency: typeof FINE_CURRENCY;
  status: typeof INITIAL_FINE_STATUS;
  createdAt: TCreatedAt;
  reason: string;
};

function requireSafeSegment(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} tidak valid.`);
  }
  const normalized = value.trim();
  if (!normalized || normalized.includes('/')) {
    throw new Error(`${label} tidak valid.`);
  }
  return normalized;
}

/**
 * Builds the deterministic fine document ID `fines/{sessionId}_{uid}`, matching `attendances/{sessionId}_{uid}`.
 */
export function buildFineId(sessionId: string, uid: string): string {
  const normalizedSessionId = requireSafeSegment(sessionId, 'Identitas sesi');
  const normalizedUid = requireSafeSegment(uid, 'Identitas pengguna');
  return `${normalizedSessionId}_${normalizedUid}`;
}

/**
 * Validates fine amount as a positive safe integer in IDR.
 * Does not supply any fallback amount because fine nominal is blocked on K-02.
 */
export function parseFineAmount(rawAmount: unknown): number {
  if (typeof rawAmount !== 'number' || !Number.isSafeInteger(rawAmount) || rawAmount <= 0) {
    throw new Error('Nominal denda harus berupa bilangan bulat positif dalam Rupiah (IDR).');
  }
  return rawAmount;
}

function hasExistingFine(existingFine: ExistingFineSnapshot): boolean {
  if (existingFine === true) return true;
  return typeof existingFine === 'object' && existingFine !== null;
}

/**
 * Pure decision function for idempotent fine creation (S4-SRS-19).
 * Only creates when attendance is `hadir`, `lateStatus === 'terlambat'`, permit is not `approved`,
 * not a duplicate attendance, and no fine document exists yet.
 */
export function decideFineCreation(input: FineCreationDecisionInput): FineCreationDecision {
  if (hasExistingFine(input.existingFine)) {
    return {
      action: 'skip',
      reasonCode: 'FINE_ALREADY_EXISTS',
      reason: 'Tagihan denda untuk sesi dan praktikan ini sudah ada.',
    };
  }

  if (input.isDuplicateAttendance === true) {
    return {
      action: 'skip',
      reasonCode: 'DUPLICATE_ATTENDANCE',
      reason: 'Presensi ganda tidak dapat membuat tagihan denda kedua.',
    };
  }

  if (input.permitStatus === 'approved') {
    return {
      action: 'skip',
      reasonCode: 'PERMIT_APPROVED',
      reason: 'Izin telah disetujui sehingga tagihan denda tidak dibuat.',
    };
  }

  if (input.attendanceStatus === 'izin') {
    return {
      action: 'skip',
      reasonCode: 'ATTENDANCE_EXCUSED',
      reason: 'Status presensi adalah izin sehingga tagihan denda tidak dibuat.',
    };
  }

  if (input.attendanceStatus === 'dibatalkan') {
    return {
      action: 'skip',
      reasonCode: 'ATTENDANCE_CANCELLED',
      reason: 'Presensi dibatalkan sehingga tagihan denda tidak dibuat.',
    };
  }

  if (input.attendanceStatus !== 'hadir') {
    return {
      action: 'skip',
      reasonCode: 'ATTENDANCE_NOT_PRESENT',
      reason: 'Tagihan denda hanya dibuat untuk presensi berstatus hadir.',
    };
  }

  if (input.lateStatus === 'tepat_waktu') {
    return {
      action: 'skip',
      reasonCode: 'ON_TIME',
      reason: 'Presensi tepat waktu sehingga tidak dikenakan tagihan denda.',
    };
  }

  if (input.lateStatus !== 'terlambat') {
    return {
      action: 'skip',
      reasonCode: 'NOT_LATE',
      reason: 'Tagihan denda hanya dibuat ketika status keterlambatan adalah terlambat.',
    };
  }

  return {
    action: 'create',
    reasonCode: 'LATE_ATTENDANCE',
    reason: 'Presensi terlambat dan memenuhi syarat pembuatan tagihan denda.',
  };
}

/**
 * Builds the initial `fines/{sessionId}_{uid}` document payload (SRS §8).
 * Always initializes `currency: 'IDR'` and `status: 'unpaid'`.
 */
export function buildFineDocument<TCreatedAt = unknown>(
  input: BuildFineDocumentInput<TCreatedAt>,
): FineDocument<TCreatedAt> {
  const uid = requireSafeSegment(input.uid, 'Identitas pengguna');
  const sessionId = requireSafeSegment(input.sessionId, 'Identitas sesi');
  const expectedAttendanceId = buildFineId(sessionId, uid);
  const attendanceId =
    input.attendanceId === undefined
      ? expectedAttendanceId
      : requireSafeSegment(input.attendanceId, 'Identitas presensi');

  if (attendanceId !== expectedAttendanceId) {
    throw new Error('Identitas presensi tidak cocok dengan pasangan sesi dan pengguna.');
  }

  const amount = parseFineAmount(input.amount);

  if (input.createdAt === undefined || input.createdAt === null) {
    throw new Error('Waktu pembuatan tagihan wajib diisi.');
  }
  if (
    typeof input.createdAt === 'string' &&
    (!input.createdAt.trim() || Number.isNaN(Date.parse(input.createdAt)))
  ) {
    throw new Error('Format waktu pembuatan tagihan tidak valid.');
  }

  let reason = DEFAULT_LATE_FINE_REASON;
  if (input.reason !== undefined) {
    if (typeof input.reason !== 'string' || !input.reason.trim()) {
      throw new Error('Alasan tagihan denda tidak valid.');
    }
    reason = input.reason.trim();
  }

  return {
    uid,
    sessionId,
    attendanceId,
    amount,
    currency: FINE_CURRENCY,
    status: INITIAL_FINE_STATUS,
    createdAt: input.createdAt,
    reason,
  };
}
