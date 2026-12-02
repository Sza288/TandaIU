import type { Fine, FineStatus } from '../payment/payment.types';
import type { AttendanceRecord } from '../../services/attendanceService';

export type AttendanceMonitorFilter =
  | 'all'
  | 'terlambat'
  | 'tepat_waktu'
  | 'izin'
  | 'dibatalkan';

export type AttendanceLatenessSummary = {
  total: number;
  hadir: number;
  tepatWaktu: number;
  terlambat: number;
  belumDievaluasi: number;
  izin: number;
  dibatalkan: number;
};

export type AttendanceBadgeMeta = {
  key: 'terlambat' | 'tepat_waktu' | 'hadir' | 'izin' | 'sakit' | 'dibatalkan';
  label: string;
  tone: 'danger' | 'success' | 'info' | 'neutral';
};

const FINE_PRIORITY: Record<FineStatus, number> = {
  unpaid: 0,
  pending: 1,
  failed: 2,
  paid: 3,
  cancelled: 4,
};

/**
 * Menghitung ringkasan status kehadiran & keterlambatan HANYA berdasarkan
 * hasil evaluasi backend yang tersimpan pada dokumen `attendances` di Firestore.
 * Tidak pernah menebak status terlambat di frontend.
 */
export function summarizeAttendanceLateness(
  records: readonly AttendanceRecord[],
): AttendanceLatenessSummary {
  let hadir = 0;
  let tepatWaktu = 0;
  let terlambat = 0;
  let belumDievaluasi = 0;
  let izin = 0;
  let dibatalkan = 0;

  for (const record of records) {
    if (record.status === 'izin') {
      izin += 1;
      continue;
    }
    if (record.status === 'dibatalkan') {
      dibatalkan += 1;
      continue;
    }
    hadir += 1;
    if (record.lateStatus === 'terlambat') {
      terlambat += 1;
    } else if (record.lateStatus === 'tepat_waktu') {
      tepatWaktu += 1;
    } else {
      belumDievaluasi += 1;
    }
  }

  return {
    total: records.length,
    hadir,
    tepatWaktu,
    terlambat,
    belumDievaluasi,
    izin,
    dibatalkan,
  };
}

export function filterAttendanceRecords(
  records: readonly AttendanceRecord[],
  filter: AttendanceMonitorFilter,
): AttendanceRecord[] {
  switch (filter) {
    case 'terlambat':
      return records.filter(
        (record) => record.status === 'hadir' && record.lateStatus === 'terlambat',
      );
    case 'tepat_waktu':
      return records.filter(
        (record) => record.status === 'hadir' && record.lateStatus === 'tepat_waktu',
      );
    case 'izin':
      return records.filter((record) => record.status === 'izin');
    case 'dibatalkan':
      return records.filter((record) => record.status === 'dibatalkan');
    case 'all':
    default:
      return [...records];
  }
}

export function getAttendanceBadgeMeta(record: AttendanceRecord): AttendanceBadgeMeta {
  if (record.status === 'dibatalkan') {
    return { key: 'dibatalkan', label: 'Dibatalkan', tone: 'neutral' };
  }
  if (record.status === 'izin') {
    return record.excuseReason === 'sakit'
      ? { key: 'sakit', label: 'Sakit', tone: 'info' }
      : { key: 'izin', label: 'Izin', tone: 'info' };
  }
  if (record.lateStatus === 'terlambat') {
    return { key: 'terlambat', label: 'Terlambat', tone: 'danger' };
  }
  if (record.lateStatus === 'tepat_waktu') {
    return { key: 'tepat_waktu', label: 'Tepat Waktu', tone: 'success' };
  }
  return { key: 'hadir', label: 'Hadir', tone: 'success' };
}

/**
 * Mengambil menit keterlambatan yang tersimpan oleh backend (dari `attendances.lateMinutes`
 * atau fallback ke `fines.lateMinutes`). Tidak menghitung ulang di frontend.
 */
export function resolveStoredLateMinutes(
  record: AttendanceRecord,
  fine?: Fine | null,
): number | null {
  if (record.status !== 'hadir') return null;
  if (typeof record.lateMinutes === 'number' && Number.isFinite(record.lateMinutes) && record.lateMinutes >= 0) {
    return Math.floor(record.lateMinutes);
  }
  if (fine && typeof fine.lateMinutes === 'number' && Number.isFinite(fine.lateMinutes) && fine.lateMinutes >= 0) {
    return Math.floor(fine.lateMinutes);
  }
  return null;
}

/**
 * Menghubungkan daftar dokumen `fines` sesi ke masing-masing `AttendanceRecord`
 * menggunakan `attendanceId` sebagai kunci utama dan `uid` sebagai fallback aman.
 */
export function getLinkedFinesForRecord(
  record: AttendanceRecord,
  sessionFines: readonly Fine[],
): Fine[] {
  const matched = sessionFines.filter(
    (fine) =>
      fine.attendanceId === record.id
      || (fine.sessionId === record.sessionId && fine.uid === record.praktikanId),
  );
  return matched.sort((a, b) => {
    const priorityDiff = FINE_PRIORITY[a.status] - FINE_PRIORITY[b.status];
    if (priorityDiff !== 0) return priorityDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}
