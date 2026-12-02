import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Fine, Payment } from '../features/payment/payment.types';
import {
  buildAttendanceRecapCsv,
  buildFinesCsv,
  buildReportFilename,
  sanitizeCsvText,
  UTF8_BOM,
} from '../features/reporting/csvExporter';
import {
  buildAttendanceRecapPdf,
  buildFinesReportPdf,
  buildPaymentReceiptPdf,
} from '../features/reporting/pdfExporter';
import {
  DEFAULT_FINE_FILTER,
  type ReportEnrollmentDoc,
  type ReportSessionDoc,
} from '../features/reporting/reporting.types';
import {
  buildMultiClassAttendanceRecap,
  computeFinancialStatistics,
  enrichFineRecords,
  filterAndSortFines,
} from '../features/reporting/reporting.utils';
import type { Attendance } from '../types';
import type { ClassDoc, LaboratoryDoc } from '../types/praktikum';

const sampleSessions: ReportSessionDoc[] = [
  {
    id: 's1',
    classId: 'c1',
    courseId: 'bd',
    practicumName: 'Basis Data',
    className: 'A1',
    startsAt: '2026-11-10T08:00:00.000Z',
    endsAt: '2026-11-10T10:00:00.000Z',
    status: 'ditutup',
    laboratoryId: 'lab-1',
  },
  {
    id: 's2',
    classId: 'c1',
    courseId: 'bd',
    practicumName: 'Basis Data',
    className: 'A1',
    startsAt: '2026-11-17T08:00:00.000Z',
    endsAt: '2026-11-17T10:00:00.000Z',
    status: 'ditutup',
    laboratoryId: 'lab-1',
  },
  {
    id: 's3',
    classId: 'c2',
    courseId: 'sd',
    practicumName: 'Struktur Data',
    className: 'B2',
    startsAt: '2026-11-24T08:00:00.000Z',
    endsAt: '2026-11-24T10:00:00.000Z',
    status: 'dibuka',
    laboratoryId: 'lab-2',
  },
];

const sampleClasses: ClassDoc[] = [
  {
    id: 'c1',
    courseId: 'bd',
    className: 'A1',
    createdAt: '2026-01-01T00:00:00.000Z',
    semester: 3,
    semesterParity: 'ganjil',
    assistantUid: 'a1',
  },
  {
    id: 'c2',
    courseId: 'sd',
    className: 'B2',
    createdAt: '2026-01-01T00:00:00.000Z',
    semester: 3,
    semesterParity: 'ganjil',
    assistantUid: 'a2',
  },
];

const sampleLabs: LaboratoryDoc[] = [
  {
    id: 'lab-1',
    name: 'Lab Basis Data',
    lantai: 2,
    latitude: -7.05,
    longitude: 110.44,
    radius: 50,
    gracePeriodMinutes: 15,
    courseIds: ['bd'],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const sampleStudents = [
  { uid: 'u1', name: 'Fajar Nugroho', studentCode: '24060124120001' },
  { uid: 'u2', name: '=CMD|" /C calc"!A0, Budi "Santoso"', studentCode: '24060124120002' },
  { uid: 'u3', name: 'Citra Lestari', studentCode: '24060124120003' },
];

const sampleFines: Fine[] = [
  {
    id: 's1_u1',
    uid: 'u1',
    sessionId: 's1',
    attendanceId: 's1_u1',
    amount: 5000,
    currency: 'IDR',
    status: 'paid',
    createdAt: '2026-11-10T08:25:00.000Z',
    paidAt: '2026-11-10T09:00:00.000Z',
    paidPaymentId: 'pay-1',
    reason: 'Terlambat 10 menit',
  },
  {
    id: 's2_u2',
    uid: 'u2',
    sessionId: 's2',
    attendanceId: 's2_u2',
    amount: 15000,
    currency: 'IDR',
    status: 'pending',
    createdAt: '2026-11-17T08:30:00.000Z',
    pendingPaymentId: 'pay-2',
    reason: '+Terlambat, catatan khusus: "lupa scan QR" & kendala perangkat',
  },
  {
    id: 's3_u3',
    uid: 'u3',
    sessionId: 's3',
    attendanceId: 's3_u3',
    amount: 10000,
    currency: 'IDR',
    status: 'failed',
    createdAt: '2026-11-24T08:40:00.000Z',
    reason: 'Terlambat presensi',
  },
  {
    id: 's2_u1',
    uid: 'u1',
    sessionId: 's2',
    attendanceId: 's2_u1',
    amount: 5000,
    currency: 'IDR',
    status: 'unpaid',
    createdAt: '2026-11-17T08:20:00.000Z',
    reason: 'Terlambat pertemuan 2',
  },
];

const samplePayments: Payment[] = [
  // Dua transaksi untuk fine s1_u1 (1 failed lama + 1 success baru) -> tidak boleh double count!
  {
    id: 'pay-1-old',
    fineId: 's1_u1',
    uid: 'u1',
    sessionId: 's1',
    gateway: 'midtrans',
    gatewayOrderId: 'TND-OLD-1',
    status: 'failed',
    amount: 5000,
    currency: 'IDR',
    createdAt: '2026-11-10T08:40:00.000Z',
    updatedAt: '2026-11-10T08:45:00.000Z',
  },
  {
    id: 'pay-1',
    fineId: 's1_u1',
    uid: 'u1',
    sessionId: 's1',
    gateway: 'midtrans',
    gatewayOrderId: 'TND-PAID-1',
    gatewayTransactionId: 'mtx-998877',
    paymentType: 'qris',
    status: 'success',
    amount: 5000,
    currency: 'IDR',
    createdAt: '2026-11-10T08:50:00.000Z',
    updatedAt: '2026-11-10T09:00:00.000Z',
    paidAt: '2026-11-10T09:00:00.000Z',
  },
  {
    id: 'pay-2',
    fineId: 's2_u2',
    uid: 'u2',
    sessionId: 's2',
    gateway: 'midtrans',
    gatewayOrderId: 'TND-PEND-2',
    status: 'pending',
    amount: 15000,
    currency: 'IDR',
    createdAt: '2026-11-17T08:35:00.000Z',
    updatedAt: '2026-11-17T08:35:00.000Z',
  },
  {
    id: 'pay-3',
    fineId: 's3_u3',
    uid: 'u3',
    sessionId: 's3',
    gateway: 'midtrans',
    gatewayOrderId: 'TND-FAIL-3',
    status: 'failed',
    amount: 10000,
    currency: 'IDR',
    createdAt: '2026-11-24T08:45:00.000Z',
    updatedAt: '2026-11-24T08:50:00.000Z',
  },
];

function countPdfPages(pdfBytes: Uint8Array): number {
  const latin1 = Buffer.from(pdfBytes).toString('latin1');
  const matches = latin1.match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : 0;
}

describe('Reporting: CSV export, formula injection defense, and filename generation', () => {
  const enriched = enrichFineRecords({
    fines: sampleFines,
    payments: samplePayments,
    sessions: sampleSessions,
    classes: sampleClasses,
    students: sampleStudents,
    laboratories: sampleLabs,
  });

  it('exports full fines CSV with UTF-8 BOM, RFC 4180 escaping, and formula injection prevention', () => {
    const csv = buildFinesCsv(enriched);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain('Nomor,Nama Praktikan,NIM,Kelas,Mata Praktikum');
    expect(csv).toContain('Fajar Nugroho,24060124120001,A1,Basis Data,Pertemuan 1');
    expect(csv).toContain('TND-PAID-1');
    // Formula injection neutralized with leading apostrophe & properly quoted
    expect(sanitizeCsvText('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(sanitizeCsvText('  +1+1')).toBe("'  +1+1");
    expect(sanitizeCsvText('@evil')).toBe("'@evil");
    expect(csv).toContain(`"'=CMD|"" /C calc""!A0, Budi ""Santoso"""`);
    expect(csv).toContain(`"'+Terlambat, catatan khusus: ""lupa scan QR"" & kendala perangkat"`);

    // Verify file can be written and read back cleanly
    const outPath = join(tmpdir(), 'tandaiu-test-fines.csv');
    writeFileSync(outPath, csv, 'utf8');
    const diskContent = readFileSync(outPath, 'utf8');
    expect(diskContent).toBe(csv);
    unlinkSync(outPath);
  });

  it('generates standardized filenames and exports filtered & class-scoped CSV', () => {
    const filename = buildReportFilename({
      prefix: 'Laporan_Denda',
      contextLabel: 'Basis Data',
      date: new Date('2026-11-15T00:00:00.000Z'),
      extension: 'csv',
    });
    expect(filename).toBe('Laporan_Denda_Basis_Data_November_2026.csv');

    const onlyClassA1 = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, classId: 'c1' });
    const csvA1 = buildFinesCsv(onlyClassA1);
    expect(onlyClassA1).toHaveLength(3);
    expect(csvA1).toContain('Basis Data');
    expect(csvA1).not.toContain('Struktur Data');
  });
});

describe('Reporting: Filter, search, sort, reset, and financial statistics', () => {
  const enriched = enrichFineRecords({
    fines: sampleFines,
    payments: samplePayments,
    sessions: sampleSessions,
    classes: sampleClasses,
    students: sampleStudents,
    laboratories: sampleLabs,
  });

  it('filters by name, NIM, status, combined criteria, sorting, and resets cleanly', () => {
    const byName = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, searchQuery: 'fajar' });
    expect(byName).toHaveLength(2);

    const byNim = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, searchQuery: '24060124120003' });
    expect(byNim).toHaveLength(1);
    expect(byNim[0].studentName).toBe('Citra Lestari');

    const byStatus = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, status: 'paid' });
    expect(byStatus).toHaveLength(1);
    expect(byStatus[0].orderId).toBe('TND-PAID-1');

    const combined = filterAndSortFines(enriched, {
      ...DEFAULT_FINE_FILTER,
      classId: 'c1',
      courseId: 'bd',
      status: 'unpaid',
      period: 'custom',
      dateFrom: '2026-11-15',
      dateTo: '2026-11-20',
    });
    expect(combined).toHaveLength(1);
    expect(combined[0].fineId).toBe('s2_u1');

    const sortedDesc = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, sortBy: 'amount_desc' });
    expect(sortedDesc.map((r) => r.amount)).toEqual([15000, 10000, 5000, 5000]);

    const sortedAsc = filterAndSortFines(enriched, { ...DEFAULT_FINE_FILTER, sortBy: 'amount_asc' });
    expect(sortedAsc[0].amount).toBe(5000);
    expect(sortedAsc[sortedAsc.length - 1].amount).toBe(15000);

    const reset = filterAndSortFines(enriched, DEFAULT_FINE_FILTER);
    expect(reset).toHaveLength(4);
  });

  it('computes accurate financial statistics without double counting or misclassifying pending/failed as paid', () => {
    const stats = computeFinancialStatistics(enriched, samplePayments);
    expect(stats.totalFineCount).toBe(4);
    expect(stats.totalFineAmount).toBe(35000);
    expect(stats.paidCount).toBe(1);
    expect(stats.paidAmount).toBe(5000);
    expect(stats.unpaidCount).toBe(1);
    expect(stats.unpaidAmount).toBe(5000);
    expect(stats.pendingCount).toBe(1);
    expect(stats.pendingAmount).toBe(15000);
    expect(stats.failedCount).toBe(1);
    expect(stats.failedAmount).toBe(10000);
    expect(stats.uniqueFinedStudentsCount).toBe(3);
    expect(stats.successfulTransactionsCount).toBe(1);
    expect(stats.byClass.length).toBe(2);
    expect(stats.byCourse.length).toBe(2);

    // Reflects status change immediately when payment transitions from pending -> paid
    const updatedFines: Fine[] = sampleFines.map((f) =>
      f.id === 's2_u2' ? { ...f, status: 'paid', paidAt: '2026-11-18T10:00:00.000Z' } : f,
    );
    const updatedPayments: Payment[] = samplePayments.map((p) =>
      p.id === 'pay-2' ? { ...p, status: 'success', paidAt: '2026-11-18T10:00:00.000Z' } : p,
    );
    const updatedEnriched = enrichFineRecords({
      fines: updatedFines,
      payments: updatedPayments,
      sessions: sampleSessions,
      classes: sampleClasses,
      students: sampleStudents,
    });
    const updatedStats = computeFinancialStatistics(updatedEnriched, updatedPayments);
    expect(updatedStats.paidCount).toBe(2);
    expect(updatedStats.paidAmount).toBe(20000);
    expect(updatedStats.pendingCount).toBe(0);
    expect(updatedStats.successfulTransactionsCount).toBe(2);

    // Empty data produces clean zeroed stats
    const emptyStats = computeFinancialStatistics([], []);
    expect(emptyStats.totalFineCount).toBe(0);
    expect(emptyStats.totalFineAmount).toBe(0);
    expect(emptyStats.uniqueFinedStudentsCount).toBe(0);
  });
});

describe('Reporting: Multi-page PDF reports and verified-only Payment Receipt PDF', () => {
  it('generates valid multi-page fines PDF with long text & special characters and no blank pages', () => {
    const manyFines: Fine[] = Array.from({ length: 42 }, (_, idx) => ({
      id: `s1_u${idx + 1}`,
      uid: `u${idx + 1}`,
      sessionId: 's1',
      attendanceId: `s1_u${idx + 1}`,
      amount: (idx + 1) * 5000,
      currency: 'IDR',
      status: idx % 3 === 0 ? 'paid' : idx % 3 === 1 ? 'unpaid' : 'pending',
      createdAt: '2026-11-10T08:25:00.000Z',
      reason: `Keterlambatan praktikum panjang #${idx + 1} — catatan "khusus" & karakter áéíóú dengan penjelasan detail agar membungkus rapi ke baris berikutnya.`,
    }));
    const manyStudents = manyFines.map((f, idx) => ({
      uid: f.uid,
      name: `Praktikan Mahasiswa Sangat Panjang Nama Lengkap Ke-${idx + 1}`,
      studentCode: `2406012412${String(idx + 1).padStart(4, '0')}`,
    }));
    const enriched = enrichFineRecords({
      fines: manyFines,
      payments: [],
      sessions: sampleSessions,
      classes: sampleClasses,
      students: manyStudents,
    });
    const stats = computeFinancialStatistics(enriched, []);
    const pdfBytes = buildFinesReportPdf(enriched, stats, {
      courseLabel: 'Basis Data',
      classLabel: 'Kelas A1',
      periodLabel: 'November 2026',
      scopeDescription: 'Seluruh data',
      generatedByName: 'Aslab TandaIU',
      generatedByRole: 'Asisten Laboratorium',
    });

    const header = Buffer.from(pdfBytes.slice(0, 5)).toString('ascii');
    expect(header).toBe('%PDF-');
    expect(pdfBytes.byteLength).toBeGreaterThan(2000);
    expect(countPdfPages(pdfBytes)).toBeGreaterThan(1);

    // Verify PDF can be persisted and read cleanly
    const pdfPath = join(tmpdir(), 'tandaiu-test-multipage.pdf');
    writeFileSync(pdfPath, pdfBytes);
    const readBack = readFileSync(pdfPath);
    expect(readBack.slice(0, 5).toString('ascii')).toBe('%PDF-');
    unlinkSync(pdfPath);
  });

  it('generates Payment Receipt PDF ONLY for verified success payment owned by requester', () => {
    const validPayment = samplePayments.find((p) => p.id === 'pay-1')!;
    const receiptBytes = buildPaymentReceiptPdf({
      requesterUid: 'u1',
      payment: validPayment,
      studentName: 'Fajar Nugroho',
      studentCode: '24060124120001',
      practicumName: 'Basis Data',
      className: 'A1',
      sessionLabel: 'Pertemuan 1',
      fineReason: 'Terlambat 10 menit',
    });
    expect(Buffer.from(receiptBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(countPdfPages(receiptBytes)).toBe(1);

    // Pending payment blocked
    const pendingPayment = samplePayments.find((p) => p.id === 'pay-2')!;
    expect(() =>
      buildPaymentReceiptPdf({
        requesterUid: 'u2',
        payment: pendingPayment,
        studentName: 'Budi',
        practicumName: 'Basis Data',
        sessionLabel: 'Pertemuan 2',
        fineReason: 'Terlambat',
      }),
    ).toThrow(/berhasil diverifikasi/i);

    // Failed payment blocked
    const failedPayment = samplePayments.find((p) => p.id === 'pay-3')!;
    expect(() =>
      buildPaymentReceiptPdf({
        requesterUid: 'u3',
        payment: failedPayment,
        studentName: 'Citra',
        practicumName: 'Struktur Data',
        sessionLabel: 'Pertemuan 1',
        fineReason: 'Terlambat',
      }),
    ).toThrow(/berhasil diverifikasi/i);

    // Another user cannot download u1's receipt
    expect(() =>
      buildPaymentReceiptPdf({
        requesterUid: 'u2',
        payment: validPayment,
        studentName: 'Fajar Nugroho',
        practicumName: 'Basis Data',
        sessionLabel: 'Pertemuan 1',
        fineReason: 'Terlambat',
      }),
    ).toThrow(/milik sendiri/i);
  });
});

describe('Reporting: Attendance recap per SRS rules + CSV/PDF export', () => {
  it('separates hadir vs izin, excludes dibatalkan from hadir, deduplicates sessions, and exports CSV/PDF', () => {
    const enrollments: ReportEnrollmentDoc[] = [
      {
        id: 'c1_u1',
        classId: 'c1',
        courseId: 'bd',
        praktikanId: 'u1',
        praktikanName: 'Fajar Nugroho',
        studentCode: '24060124120001',
        semester: 3,
        semesterParity: 'ganjil',
        active: true,
      },
      {
        id: 'c1_u2',
        classId: 'c1',
        courseId: 'bd',
        praktikanId: 'u2',
        praktikanName: 'Budi Santoso',
        studentCode: '24060124120002',
        semester: 3,
        semesterParity: 'ganjil',
        active: true,
      },
    ];
    const attendances: Attendance[] = [
      // Duplicate record for same session s1 + u1 should only count once
      { sessionId: 's1', praktikanId: 'u1', attendedAt: '2026-11-10T08:05:00.000Z', status: 'hadir' },
      { sessionId: 's1', praktikanId: 'u1', attendedAt: '2026-11-10T08:05:00.000Z', status: 'hadir' },
      // u1 has izin on s2 -> MUST NOT count as hadir!
      { sessionId: 's2', praktikanId: 'u1', attendedAt: '2026-11-17T08:00:00.000Z', status: 'izin', excuseReason: 'izin-lainnya' },
      // u2 has dibatalkan on s1 (closed) -> counts as tidak hadir, NOT hadir!
      { sessionId: 's1', praktikanId: 'u2', attendedAt: '2026-11-10T08:10:00.000Z', status: 'dibatalkan' },
    ];

    const rows = buildMultiClassAttendanceRecap({
      sessions: [...sampleSessions, sampleSessions[0]], // duplicate session passed intentionally
      attendances,
      enrollments,
      classes: sampleClasses,
      students: [
        { uid: 'u1', name: 'Fajar Nugroho', studentCode: '24060124120001' },
        { uid: 'u2', name: 'Budi Santoso', studentCode: '24060124120002' },
      ],
    });

    expect(rows).toHaveLength(2);
    const fajar = rows.find((r) => r.praktikanId === 'u1')!;
    expect(fajar.totalSessions).toBe(2);
    expect(fajar.hadirCount).toBe(1);
    expect(fajar.izinCount).toBe(1);
    expect(fajar.tidakHadirCount).toBe(0);
    expect(fajar.attendancePercent).toBe(50);

    const budi = rows.find((r) => r.praktikanId === 'u2')!;
    expect(budi.totalSessions).toBe(2);
    expect(budi.hadirCount).toBe(0);
    expect(budi.izinCount).toBe(0);
    expect(budi.tidakHadirCount).toBe(2);
    expect(budi.attendancePercent).toBe(0);

    const csv = buildAttendanceRecapCsv(rows);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain('Fajar Nugroho,24060124120001,A1,Basis Data,2,1,1,0,50');

    const pdf = buildAttendanceRecapPdf(rows, {
      courseLabel: 'Basis Data',
      classLabel: 'Kelas A1',
      periodLabel: 'November 2026',
    });
    expect(Buffer.from(pdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');
  });

  it('handles empty attendance recap and empty fines export gracefully without throwing or blank crash', () => {
    const emptyCsv = buildAttendanceRecapCsv([]);
    expect(emptyCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(emptyCsv).toContain('Nama Praktikan');

    const emptyPdf = buildAttendanceRecapPdf([], {
      courseLabel: 'Semua Mata Kuliah',
      classLabel: 'Semua Kelas',
      periodLabel: 'Semua Periode',
    });
    expect(Buffer.from(emptyPdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(emptyPdf.length).toBeGreaterThan(500);

    const emptyFinesPdf = buildFinesReportPdf([], computeFinancialStatistics([]), {
      courseLabel: 'Semua Mata Kuliah',
      classLabel: 'Semua Kelas',
      periodLabel: 'Semua Periode',
      scopeDescription: 'Filter Aktif · Status: Semua',
    });
    expect(Buffer.from(emptyFinesPdf.slice(0, 5)).toString('ascii')).toBe('%PDF-');
  });

  it('separates same className ("A1") across different courses even without classId and preserves total sums', () => {
    const mlAndPboSessions: ReportSessionDoc[] = [
      {
        id: 's-ml-a1',
        courseId: 'ml',
        practicumName: 'Machine Learning',
        className: 'A1',
        startsAt: '2026-11-10T08:00:00.000Z',
        endsAt: '2026-11-10T10:00:00.000Z',
        status: 'ditutup',
      },
      {
        id: 's-pbo-a1',
        courseId: 'pbo',
        practicumName: 'Pemrograman Berorientasi Objek',
        className: 'A1',
        startsAt: '2026-11-12T08:00:00.000Z',
        endsAt: '2026-11-12T10:00:00.000Z',
        status: 'ditutup',
      },
      {
        id: 's-ml-b1',
        classId: 'cls-ml-b1',
        courseId: 'ml',
        practicumName: 'Machine Learning',
        className: 'B1',
        startsAt: '2026-11-14T08:00:00.000Z',
        endsAt: '2026-11-14T10:00:00.000Z',
        status: 'ditutup',
      },
    ];

    const multiCourseFines: Fine[] = [
      {
        id: 'f-ml-1',
        uid: 'u1',
        sessionId: 's-ml-a1',
        attendanceId: 's-ml-a1_u1',
        amount: 5000,
        currency: 'IDR',
        status: 'paid',
        createdAt: '2026-11-10T08:20:00.000Z',
      },
      {
        id: 'f-ml-2',
        uid: 'u2',
        sessionId: 's-ml-a1',
        attendanceId: 's-ml-a1_u2',
        amount: 5000,
        currency: 'IDR',
        status: 'unpaid',
        createdAt: '2026-11-10T08:25:00.000Z',
      },
      {
        id: 'f-pbo-1',
        uid: 'u3',
        sessionId: 's-pbo-a1',
        attendanceId: 's-pbo-a1_u3',
        amount: 10000,
        currency: 'IDR',
        status: 'unpaid',
        createdAt: '2026-11-12T08:20:00.000Z',
      },
      {
        id: 'f-ml-b1-1',
        uid: 'u1',
        sessionId: 's-ml-b1',
        attendanceId: 's-ml-b1_u1',
        amount: 5000,
        currency: 'IDR',
        status: 'paid',
        createdAt: '2026-11-14T08:20:00.000Z',
      },
    ];

    const enriched = enrichFineRecords({
      fines: multiCourseFines,
      payments: [],
      sessions: mlAndPboSessions,
      classes: [],
      students: sampleStudents,
      laboratories: sampleLabs,
    });

    const stats = computeFinancialStatistics(enriched, []);

    // Two "A1" classes from different courses stay separate (plus B1 -> 3 total class groups)
    expect(stats.byClass).toHaveLength(3);
    // Stable sort on equal nominal (10.000): Machine Learning before Pemrograman Berorientasi Objek
    expect(stats.byClass[0].label).toBe('Machine Learning · Kelas A1');
    expect(stats.byClass[0].fineCount).toBe(2);
    expect(stats.byClass[0].totalAmount).toBe(10000);
    expect(stats.byClass[1].label).toBe('Pemrograman Berorientasi Objek · Kelas A1');
    expect(stats.byClass[1].fineCount).toBe(1);
    expect(stats.byClass[1].totalAmount).toBe(10000);
    expect(stats.byClass[2].label).toBe('Machine Learning · Kelas B1');
    expect(stats.byClass[2].fineCount).toBe(1);
    expect(stats.byClass[2].totalAmount).toBe(5000);

    // Course dimension groups strictly by courseId regardless of className
    expect(stats.byCourse).toHaveLength(2);
    expect(stats.byCourse[0].label).toBe('Machine Learning');
    expect(stats.byCourse[0].fineCount).toBe(3);
    expect(stats.byCourse[0].totalAmount).toBe(15000);
    expect(stats.byCourse[1].label).toBe('Pemrograman Berorientasi Objek');
    expect(stats.byCourse[1].fineCount).toBe(1);
    expect(stats.byCourse[1].totalAmount).toBe(10000);

    // Sum of all groups must equal overall totals (no missing or double-counted fines)
    const classSumCount = stats.byClass.reduce((sum, row) => sum + row.fineCount, 0);
    const classSumAmount = stats.byClass.reduce((sum, row) => sum + row.totalAmount, 0);
    const courseSumCount = stats.byCourse.reduce((sum, row) => sum + row.fineCount, 0);
    const courseSumAmount = stats.byCourse.reduce((sum, row) => sum + row.totalAmount, 0);

    expect(classSumCount).toBe(stats.totalFineCount);
    expect(classSumAmount).toBe(stats.totalFineAmount);
    expect(courseSumCount).toBe(stats.totalFineCount);
    expect(courseSumAmount).toBe(stats.totalFineAmount);
  });
});
