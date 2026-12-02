export const MS_PER_MINUTE = 60_000;

export type LateStatus = 'tepat_waktu' | 'terlambat';

export type AttendanceLatenessInput = {
  startsAtMs: number;
  attendedAtMs: number;
  gracePeriodMinutes?: unknown;
};

export type AttendanceLatenessResult = {
  lateStatus: LateStatus;
  graceDeadlineMs: number;
};

/**
 * Parses and validates `laboratories/{id}.gracePeriodMinutes`.
 * Legacy laboratory documents without this field default to `0`.
 */
export function parseGracePeriodMinutes(rawValue: unknown): number {
  if (rawValue === undefined) {
    return 0;
  }
  if (typeof rawValue !== 'number' || !Number.isSafeInteger(rawValue) || rawValue < 0) {
    throw new Error('Grace period laboratorium harus berupa bilangan bulat 0 menit atau lebih.');
  }
  return rawValue === 0 ? 0 : rawValue;
}

/**
 * Evaluates attendance lateness against `startsAt + gracePeriodMinutes` (inclusive).
 * Session open/closed status and `endsAt` bounds are enforced separately before recording.
 */
export function calculateAttendanceLateness(
  input: AttendanceLatenessInput,
): AttendanceLatenessResult {
  if (typeof input.startsAtMs !== 'number' || !Number.isFinite(input.startsAtMs)) {
    throw new Error('Waktu mulai sesi tidak valid.');
  }
  if (typeof input.attendedAtMs !== 'number' || !Number.isFinite(input.attendedAtMs)) {
    throw new Error('Waktu presensi tidak valid.');
  }

  const graceMinutes = parseGracePeriodMinutes(input.gracePeriodMinutes);
  const graceDurationMs = graceMinutes * MS_PER_MINUTE;
  const graceDeadlineMs = input.startsAtMs + graceDurationMs;
  if (!Number.isSafeInteger(graceDurationMs) || !Number.isFinite(graceDeadlineMs)) {
    throw new Error('Batas akhir grace period tidak valid.');
  }

  const lateStatus: LateStatus =
    input.attendedAtMs <= graceDeadlineMs ? 'tepat_waktu' : 'terlambat';

  return {
    lateStatus,
    graceDeadlineMs,
  };
}
