import type { Attendance } from '../../types';
import type { ClassDoc, LaboratoryDoc } from '../../types/praktikum';
import { getCourseById } from '../../utils/academic';
import { getMeetingNumber } from '../../utils/session';
import {
  FINE_STATUS_LABELS,
  type Fine,
  type Payment,
} from '../payment/payment.types';
import type {
  AttendanceRecapFilterState,
  AttendanceRecapRow,
  EnrichedFineRecord,
  FinancialStatistics,
  FineFilterState,
  GroupStatRow,
  PeriodStatPoint,
  ReportEnrollmentDoc,
  ReportSessionDoc,
  StatusStatBucket,
  StudentDirectoryEntry,
} from './reporting.types';

function toMillis(iso: string | undefined | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function parseDateBoundary(dateStr: string, endOfDay: boolean): number | null {
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const suffix = endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
  const ms = Date.parse(`${trimmed}${suffix}`);
  return Number.isFinite(ms) ? ms : null;
}

export function resolvePeriodRange(
  filter: Pick<FineFilterState, 'period' | 'dateFrom' | 'dateTo'>,
  now = new Date(),
): { fromMs: number | null; toMs: number | null; label: string } {
  if (filter.period === 'semua') {
    return { fromMs: null, toMs: null, label: 'Semua Periode' };
  }
  if (filter.period === 'custom') {
    const fromMs = parseDateBoundary(filter.dateFrom, false);
    const toMs = parseDateBoundary(filter.dateTo, true);
    const label = filter.dateFrom && filter.dateTo
      ? `${filter.dateFrom} s.d. ${filter.dateTo}`
      : filter.dateFrom
        ? `Mulai ${filter.dateFrom}`
        : filter.dateTo
          ? `Sampai ${filter.dateTo}`
          : 'Rentang Kustom';
    return { fromMs, toMs, label };
  }

  const days = filter.period === 'hari' ? 1 : filter.period === 'minggu' ? 7 : 30;
  const toMs = now.getTime();
  const from = new Date(toMs);
  from.setDate(from.getDate() - days);
  const label = filter.period === 'hari'
    ? '24 Jam Terakhir'
    : filter.period === 'minggu'
      ? '7 Hari Terakhir'
      : '30 Hari Terakhir';
  return { fromMs: from.getTime(), toMs, label };
}

export function enrichFineRecords(input: {
  fines: readonly Fine[];
  payments: readonly Payment[];
  sessions: readonly ReportSessionDoc[];
  classes?: readonly ClassDoc[];
  enrollments?: readonly ReportEnrollmentDoc[];
  students?: readonly StudentDirectoryEntry[];
  laboratories?: readonly LaboratoryDoc[];
  courseNameById?: ReadonlyMap<string, string>;
}): EnrichedFineRecord[] {
  const sessionById = new Map(input.sessions.map((s) => [s.id, s]));
  const classById = new Map((input.classes ?? []).map((c) => [c.id, c]));
  const labById = new Map((input.laboratories ?? []).map((l) => [l.id, l]));
  const studentByUid = new Map<string, { name: string; studentCode: string }>();

  for (const enrollment of input.enrollments ?? []) {
    if (!enrollment.praktikanId) continue;
    if (!studentByUid.has(enrollment.praktikanId)) {
      studentByUid.set(enrollment.praktikanId, {
        name: enrollment.praktikanName || '',
        studentCode: enrollment.studentCode || '',
      });
    }
  }
  for (const student of input.students ?? []) {
    if (!student.uid) continue;
    studentByUid.set(student.uid, {
      name: student.name || studentByUid.get(student.uid)?.name || '',
      studentCode: student.studentCode || studentByUid.get(student.uid)?.studentCode || '',
    });
  }

  // Kelompokkan transaksi per fineId dan pilih transaksi paling representatif
  // (prioritaskan transaksi success, lalu pending, lalu terbaru) tanpa duplikasi.
  const paymentsByFineId = new Map<string, Payment[]>();
  for (const payment of input.payments) {
    const list = paymentsByFineId.get(payment.fineId) ?? [];
    list.push(payment);
    paymentsByFineId.set(payment.fineId, list);
  }

  const seenFineIds = new Set<string>();
  const enriched: EnrichedFineRecord[] = [];

  for (const fine of input.fines) {
    if (!fine.id || seenFineIds.has(fine.id)) continue;
    seenFineIds.add(fine.id);

    const finePayments = (paymentsByFineId.get(fine.id) ?? [])
      .slice()
      .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));

    const matchedPayment =
      (fine.paidPaymentId
        ? finePayments.find((p) => p.id === fine.paidPaymentId)
        : undefined)
      ?? finePayments.find((p) => p.status === 'success')
      ?? (fine.pendingPaymentId
        ? finePayments.find((p) => p.id === fine.pendingPaymentId)
        : undefined)
      ?? finePayments[0]
      ?? null;

    const session = sessionById.get(fine.sessionId);
    const classId = session?.classId ?? '';
    const classDoc = classId ? classById.get(classId) : undefined;
    const courseId = session?.courseId ?? classDoc?.courseId ?? '';
    const courseName =
      (courseId ? input.courseNameById?.get(courseId) : undefined)
      ?? session?.practicumName
      ?? (courseId ? getCourseById(courseId)?.name : undefined)
      ?? 'Praktikum';
    const className = session?.className ?? classDoc?.className ?? '-';
    const meetingNumber = session ? getMeetingNumber(session, [...input.sessions]) : null;
    const sessionLabel = meetingNumber
      ? `Pertemuan ${meetingNumber}`
      : session?.practicumName || fine.sessionId;
    const laboratoryId = session?.laboratoryId ?? '';
    const laboratoryName = (laboratoryId ? labById.get(laboratoryId)?.name : undefined) ?? '-';
    const student = studentByUid.get(fine.uid);

    enriched.push({
      fineId: fine.id,
      uid: fine.uid,
      studentName: student?.name?.trim() || fine.uid,
      studentCode: student?.studentCode?.trim() || '-',
      classId,
      className,
      courseId,
      courseName,
      sessionId: fine.sessionId,
      sessionLabel,
      meetingNumber,
      laboratoryId,
      laboratoryName,
      createdAt: fine.createdAt,
      reason: fine.reason?.trim() || 'Denda keterlambatan praktikum',
      amount: fine.amount,
      currency: fine.currency,
      fineStatus: fine.status,
      paymentStatus: matchedPayment?.status ?? null,
      paymentId: matchedPayment?.id ?? null,
      orderId: matchedPayment?.gatewayOrderId ?? null,
      gatewayTransactionId: matchedPayment?.gatewayTransactionId ?? null,
      paymentType: matchedPayment?.paymentType ?? null,
      paidAt: fine.paidAt ?? (matchedPayment?.status === 'success' ? matchedPayment.paidAt ?? null : null),
      reconciliationRequired: Boolean(
        fine.reconciliationRequired || matchedPayment?.reconciliationRequired,
      ),
    });
  }

  return enriched;
}

export function filterAndSortFines(
  records: readonly EnrichedFineRecord[],
  filter: FineFilterState,
  now = new Date(),
): EnrichedFineRecord[] {
  const query = filter.searchQuery.trim().toLowerCase();
  const { fromMs, toMs } = resolvePeriodRange(filter, now);

  const filtered = records.filter((item) => {
    if (filter.classId && item.classId !== filter.classId) return false;
    if (filter.courseId && item.courseId !== filter.courseId) return false;
    if (filter.sessionId && item.sessionId !== filter.sessionId) return false;
    if (filter.status !== 'all' && item.fineStatus !== filter.status) return false;

    const itemMs = toMillis(item.createdAt);
    if (fromMs !== null && itemMs > 0 && itemMs < fromMs) return false;
    if (toMs !== null && itemMs > 0 && itemMs > toMs) return false;

    if (query) {
      const haystacks = [
        item.studentName,
        item.studentCode,
        item.orderId ?? '',
        item.courseName,
        item.className,
        item.reason,
      ];
      if (!haystacks.some((text) => text.toLowerCase().includes(query))) {
        return false;
      }
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (filter.sortBy === 'amount_desc') {
      return b.amount - a.amount || toMillis(b.createdAt) - toMillis(a.createdAt);
    }
    if (filter.sortBy === 'amount_asc') {
      return a.amount - b.amount || toMillis(b.createdAt) - toMillis(a.createdAt);
    }
    if (filter.sortBy === 'date_asc') {
      return toMillis(a.createdAt) - toMillis(b.createdAt);
    }
    return toMillis(b.createdAt) - toMillis(a.createdAt);
  });
}

function monthKeyFromIso(iso: string): { key: string; label: string } {
  const ms = toMillis(iso);
  if (!ms) return { key: 'unknown', label: 'Lainnya' };
  const date = new Date(ms);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const label = date.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
  return { key: `${year}-${month}`, label };
}

/**
 * Menghitung statistik keuangan aktual secara konsisten dengan status backend:
 * - Denda dihitung unik per `fineId` (tidak pernah terhitung ganda walau ada
 *   beberapa percobaan transaksi untuk denda yang sama).
 * - Hanya `fineStatus === 'paid'` yang dihitung sebagai lunas.
 * - Transaksi gagal/pending tidak pernah masuk total pembayaran berhasil.
 */
export function computeFinancialStatistics(
  records: readonly EnrichedFineRecord[],
  payments: readonly Payment[] = [],
): FinancialStatistics {
  const seenFineIds = new Set<string>();
  const uniqueStudents = new Set<string>();
  const activeFineIds = new Set<string>();

  let totalFineCount = 0;
  let totalFineAmount = 0;
  let paidCount = 0;
  let paidAmount = 0;
  let unpaidCount = 0;
  let unpaidAmount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let failedCount = 0;
  let failedAmount = 0;
  let cancelledCount = 0;
  let cancelledAmount = 0;

  const periodMap = new Map<string, PeriodStatPoint>();
  const classMap = new Map<string, GroupStatRow>();
  const courseMap = new Map<string, GroupStatRow>();

  for (const item of records) {
    if (seenFineIds.has(item.fineId)) continue;
    seenFineIds.add(item.fineId);
    activeFineIds.add(item.fineId);

    if (item.fineStatus !== 'cancelled') {
      totalFineCount += 1;
      totalFineAmount += item.amount;
      uniqueStudents.add(item.uid);
    }

    if (item.fineStatus === 'paid') {
      paidCount += 1;
      paidAmount += item.amount;
    } else if (item.fineStatus === 'unpaid') {
      unpaidCount += 1;
      unpaidAmount += item.amount;
    } else if (item.fineStatus === 'pending') {
      pendingCount += 1;
      pendingAmount += item.amount;
    } else if (item.fineStatus === 'failed') {
      failedCount += 1;
      failedAmount += item.amount;
    } else if (item.fineStatus === 'cancelled') {
      cancelledCount += 1;
      cancelledAmount += item.amount;
    }

    if (item.fineStatus !== 'cancelled') {
      const period = monthKeyFromIso(item.createdAt);
      const pEntry = periodMap.get(period.key) ?? {
        key: period.key,
        label: period.label,
        totalFineAmount: 0,
        paidAmount: 0,
        fineCount: 0,
        paidCount: 0,
      };
      pEntry.totalFineAmount += item.amount;
      pEntry.fineCount += 1;
      if (item.fineStatus === 'paid') {
        pEntry.paidAmount += item.amount;
        pEntry.paidCount += 1;
      }
      periodMap.set(period.key, pEntry);

      const coursePart = item.courseId || item.courseName || 'tanpa-matkul';
      const hasCourseName = Boolean(item.courseName && item.courseName !== '-');
      const hasClassName = Boolean(item.className && item.className !== '-');
      const classNamePart = hasClassName ? item.className : 'tanpa-kelas';
      const classKey = item.classId
        ? item.classId
        : `${coursePart}::${classNamePart}`;
      const classLabel = hasCourseName && hasClassName
        ? `${item.courseName} · Kelas ${item.className}`
        : hasClassName
          ? `Kelas ${item.className}`
          : hasCourseName
            ? `${item.courseName} · Tanpa Kelas`
            : 'Tanpa Kelas';
      const cEntry = classMap.get(classKey) ?? {
        id: classKey,
        label: classLabel,
        subLabel: hasCourseName ? item.courseName : undefined,
        fineCount: 0,
        paidCount: 0,
        unpaidCount: 0,
        totalAmount: 0,
        paidAmount: 0,
        outstandingAmount: 0,
      };
      cEntry.fineCount += 1;
      cEntry.totalAmount += item.amount;
      if (item.fineStatus === 'paid') {
        cEntry.paidCount += 1;
        cEntry.paidAmount += item.amount;
      } else {
        cEntry.unpaidCount += 1;
        cEntry.outstandingAmount += item.amount;
      }
      classMap.set(classKey, cEntry);

      const courseKey = item.courseId || item.courseName || 'tanpa-matkul';
      const mEntry = courseMap.get(courseKey) ?? {
        id: courseKey,
        label: hasCourseName ? item.courseName : 'Tanpa Mata Praktikum',
        fineCount: 0,
        paidCount: 0,
        unpaidCount: 0,
        totalAmount: 0,
        paidAmount: 0,
        outstandingAmount: 0,
      };
      mEntry.fineCount += 1;
      mEntry.totalAmount += item.amount;
      if (item.fineStatus === 'paid') {
        mEntry.paidCount += 1;
        mEntry.paidAmount += item.amount;
      } else {
        mEntry.unpaidCount += 1;
        mEntry.outstandingAmount += item.amount;
      }
      courseMap.set(courseKey, mEntry);
    }
  }

  // Hitung jumlah transaksi berhasil aktual dari koleksi payments yang terkait denda dalam cakupan.
  const seenSuccessPaymentIds = new Set<string>();
  for (const payment of payments) {
    if (payment.status !== 'success') continue;
    if (activeFineIds.size > 0 && !activeFineIds.has(payment.fineId)) continue;
    seenSuccessPaymentIds.add(payment.id);
  }
  // Fallback bila daftar payments belum memuat dokumen namun fine sudah paid terverifikasi.
  const successfulTransactionsCount =
    seenSuccessPaymentIds.size > 0 ? seenSuccessPaymentIds.size : paidCount;

  const byStatus: StatusStatBucket[] = [
    { status: 'paid', label: FINE_STATUS_LABELS.paid, count: paidCount, amount: paidAmount },
    { status: 'unpaid', label: FINE_STATUS_LABELS.unpaid, count: unpaidCount, amount: unpaidAmount },
    { status: 'pending', label: FINE_STATUS_LABELS.pending, count: pendingCount, amount: pendingAmount },
    { status: 'failed', label: FINE_STATUS_LABELS.failed, count: failedCount, amount: failedAmount },
    { status: 'cancelled', label: FINE_STATUS_LABELS.cancelled, count: cancelledCount, amount: cancelledAmount },
  ];

  const byPeriod = [...periodMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const byClass = [...classMap.values()].sort((a, b) => {
    if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
    const courseCmp = (a.subLabel ?? '').localeCompare(b.subLabel ?? '', 'id');
    if (courseCmp !== 0) return courseCmp;
    return a.label.localeCompare(b.label, 'id');
  });
  const byCourse = [...courseMap.values()].sort((a, b) => {
    if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
    return a.label.localeCompare(b.label, 'id');
  });

  return {
    totalFineCount,
    totalFineAmount,
    paidCount,
    paidAmount,
    unpaidCount,
    unpaidAmount,
    pendingCount,
    pendingAmount,
    failedCount,
    failedAmount,
    cancelledCount,
    cancelledAmount,
    uniqueFinedStudentsCount: uniqueStudents.size,
    successfulTransactionsCount,
    byStatus,
    byPeriod,
    byClass,
    byCourse,
  };
}

/**
 * Rekap kehadiran praktikum lintas kelas/sesi sesuai aturan SRS:
 * - Setiap sesi hanya dihitung sekali (dedup berdasarkan sessionId).
 * - Status `hadir`: hanya attendance dengan status `'hadir'` (bukan `izin`, bukan `dibatalkan`).
 * - Status `izin`: attendance berstatus `'izin'` (excused absence, TIDAK dianggap hadir).
 * - Status `tidak hadir` (alpha): hanya pada sesi berstatus `'ditutup'` bila peserta enrolled
 *   tidak memiliki catatan `hadir` maupun `izin` (termasuk bila presensi `dibatalkan`).
 */
export function buildMultiClassAttendanceRecap(input: {
  sessions: readonly ReportSessionDoc[];
  attendances: readonly Attendance[];
  enrollments: readonly ReportEnrollmentDoc[];
  classes?: readonly ClassDoc[];
  students?: readonly StudentDirectoryEntry[];
  courseNameById?: ReadonlyMap<string, string>;
  filter?: AttendanceRecapFilterState;
}): AttendanceRecapRow[] {
  const filter = input.filter;
  const fromMs = filter?.dateFrom ? parseDateBoundary(filter.dateFrom, false) : null;
  const toMs = filter?.dateTo ? parseDateBoundary(filter.dateTo, true) : null;
  const query = filter?.searchQuery?.trim().toLowerCase() ?? '';

  const classById = new Map((input.classes ?? []).map((c) => [c.id, c]));
  const studentByUid = new Map((input.students ?? []).map((s) => [s.uid, s]));

  // Deduplikasi sesi unik berdasarkan session.id & filter periode/kelas/matkul
  const uniqueSessionsById = new Map<string, ReportSessionDoc>();
  for (const session of input.sessions) {
    if (!session.id || uniqueSessionsById.has(session.id)) continue;
    if (filter?.classId && session.classId !== filter.classId) continue;
    if (filter?.courseId && session.courseId !== filter.courseId) continue;
    const startsMs = toMillis(session.startsAt);
    if (fromMs !== null && startsMs > 0 && startsMs < fromMs) continue;
    if (toMs !== null && startsMs > 0 && startsMs > toMs) continue;
    uniqueSessionsById.set(session.id, session);
  }

  const sessionsByClassId = new Map<string, ReportSessionDoc[]>();
  for (const session of uniqueSessionsById.values()) {
    const classId = session.classId ?? '';
    if (!classId) continue;
    const list = sessionsByClassId.get(classId) ?? [];
    list.push(session);
    sessionsByClassId.set(classId, list);
  }

  // Deduplikasi catatan kehadiran berdasarkan sessionId::praktikanId
  const attendanceByKey = new Map<string, Attendance>();
  for (const attendance of input.attendances) {
    if (!attendance.sessionId || !attendance.praktikanId) continue;
    if (!uniqueSessionsById.has(attendance.sessionId)) continue;
    const key = `${attendance.sessionId}::${attendance.praktikanId}`;
    if (!attendanceByKey.has(key)) {
      attendanceByKey.set(key, attendance);
    }
  }

  const seenEnrollmentKeys = new Set<string>();
  const rows: AttendanceRecapRow[] = [];

  for (const enrollment of input.enrollments) {
    if (enrollment.active === false) continue;
    if (!enrollment.classId || !enrollment.praktikanId) continue;
    if (filter?.classId && enrollment.classId !== filter.classId) continue;
    if (filter?.courseId && enrollment.courseId !== filter.courseId) continue;

    const key = `${enrollment.classId}::${enrollment.praktikanId}`;
    if (seenEnrollmentKeys.has(key)) continue;
    seenEnrollmentKeys.add(key);

    const classSessions = sessionsByClassId.get(enrollment.classId) ?? [];
    const classDoc = classById.get(enrollment.classId);
    const courseId = enrollment.courseId || classDoc?.courseId || classSessions[0]?.courseId || '';
    const courseName =
      (courseId ? input.courseNameById?.get(courseId) : undefined)
      ?? classSessions[0]?.practicumName
      ?? (courseId ? getCourseById(courseId)?.name : undefined)
      ?? 'Praktikum';
    const className = classDoc?.className ?? classSessions[0]?.className ?? enrollment.classId;
    const student = studentByUid.get(enrollment.praktikanId);
    const studentName = student?.name?.trim() || enrollment.praktikanName?.trim() || enrollment.praktikanId;
    const studentCode = student?.studentCode?.trim() || enrollment.studentCode?.trim() || '-';

    if (query) {
      const matches =
        studentName.toLowerCase().includes(query)
        || studentCode.toLowerCase().includes(query)
        || className.toLowerCase().includes(query)
        || courseName.toLowerCase().includes(query);
      if (!matches) continue;
    }

    let hadirCount = 0;
    let izinCount = 0;
    let tidakHadirCount = 0;
    let belumPresensiCount = 0;
    let closedSessions = 0;

    for (const session of classSessions) {
      const isClosed = session.status === 'ditutup';
      if (isClosed) closedSessions += 1;

      const record = attendanceByKey.get(`${session.id}::${enrollment.praktikanId}`);
      if (record?.status === 'izin') {
        izinCount += 1;
      } else if (record && record.status !== 'dibatalkan') {
        hadirCount += 1;
      } else if (isClosed) {
        tidakHadirCount += 1;
      } else {
        belumPresensiCount += 1;
      }
    }

    const totalSessions = classSessions.length;
    const attendancePercent = totalSessions === 0
      ? 0
      : Math.round((hadirCount / totalSessions) * 1000) / 10;

    rows.push({
      key,
      praktikanId: enrollment.praktikanId,
      studentName,
      studentCode,
      classId: enrollment.classId,
      className,
      courseId,
      courseName,
      totalSessions,
      closedSessions,
      hadirCount,
      izinCount,
      tidakHadirCount,
      belumPresensiCount,
      attendancePercent,
    });
  }

  return rows.sort(
    (a, b) =>
      a.courseName.localeCompare(b.courseName, 'id')
      || a.className.localeCompare(b.className, 'id')
      || a.studentName.localeCompare(b.studentName, 'id'),
  );
}
