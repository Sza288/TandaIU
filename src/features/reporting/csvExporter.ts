import { FINE_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '../payment/payment.types';
import type { AttendanceRecapRow, EnrichedFineRecord } from './reporting.types';

export const UTF8_BOM = '\uFEFF';

const FORMULA_INJECTION_PATTERN = /^[\s]*[=+\-@\t\r]/;

/**
 * Mencegah CSV Formula Injection (Excel/Google Sheets) pada teks dari input pengguna.
 * Nilai teks yang diawali `=`, `+`, `-`, `@`, tab, atau CR diberi awalan `'`.
 */
export function sanitizeCsvText(value: string): string {
  const normalized = value.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (normalized.trim() === '-') {
    return '-';
  }
  if (FORMULA_INJECTION_PATTERN.test(normalized)) {
    return `'${normalized}`;
  }
  return normalized;
}

export function escapeCsvCell(value: string | number | null | undefined, options: { isNumeric?: boolean } = {}): string {
  if (value === null || value === undefined) return '';
  if (options.isNumeric && typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  const safe = sanitizeCsvText(String(value));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatDateIsoId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDateTimeId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function slugPart(value: string): string {
  return value
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function buildReportFilename(input: {
  prefix: 'Laporan_Denda' | 'Rekap_Kehadiran' | 'Bukti_Pembayaran';
  contextLabel?: string;
  date?: Date;
  extension: 'csv' | 'pdf';
}): string {
  const date = input.date ?? new Date();
  const monthYear = `${MONTHS_ID[date.getMonth()]}_${date.getFullYear()}`;
  const context = input.contextLabel ? slugPart(input.contextLabel) : '';
  const parts = context
    ? [input.prefix, context, monthYear]
    : [input.prefix, monthYear];
  return `${parts.join('_')}.${input.extension}`;
}

export const FINES_CSV_HEADERS = [
  'Nomor',
  'Nama Praktikan',
  'NIM',
  'Kelas',
  'Mata Praktikum',
  'Pertemuan/Sesi',
  'Tanggal',
  'Alasan Denda',
  'Nominal Denda (IDR)',
  'Status Pembayaran',
  'Tanggal Pembayaran',
  'Order ID',
] as const;

export function buildFinesCsv(records: readonly EnrichedFineRecord[]): string {
  const headerLine = FINES_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const lines = records.map((item, index) => {
    const statusLabel = item.fineStatus === 'paid'
      ? 'Lunas'
      : item.paymentStatus
        ? `${FINE_STATUS_LABELS[item.fineStatus]} (${PAYMENT_STATUS_LABELS[item.paymentStatus]})`
        : FINE_STATUS_LABELS[item.fineStatus];

    return [
      escapeCsvCell(index + 1, { isNumeric: true }),
      escapeCsvCell(item.studentName),
      escapeCsvCell(item.studentCode),
      escapeCsvCell(item.className),
      escapeCsvCell(item.courseName),
      escapeCsvCell(item.sessionLabel),
      escapeCsvCell(formatDateIsoId(item.createdAt)),
      escapeCsvCell(item.reason),
      escapeCsvCell(item.amount, { isNumeric: true }),
      escapeCsvCell(statusLabel),
      escapeCsvCell(item.paidAt ? formatDateTimeId(item.paidAt) : '-'),
      escapeCsvCell(item.orderId ?? '-'),
    ].join(',');
  });

  return `${UTF8_BOM}${[headerLine, ...lines].join('\r\n')}\r\n`;
}

export const ATTENDANCE_CSV_HEADERS = [
  'Nomor',
  'Nama Praktikan',
  'NIM',
  'Kelas',
  'Mata Praktikum',
  'Total Sesi',
  'Jumlah Hadir',
  'Jumlah Izin',
  'Jumlah Tidak Hadir',
  'Persentase Kehadiran (%)',
] as const;

export function buildAttendanceRecapCsv(rows: readonly AttendanceRecapRow[]): string {
  const headerLine = ATTENDANCE_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const lines = rows.map((row, index) =>
    [
      escapeCsvCell(index + 1, { isNumeric: true }),
      escapeCsvCell(row.studentName),
      escapeCsvCell(row.studentCode),
      escapeCsvCell(row.className),
      escapeCsvCell(row.courseName),
      escapeCsvCell(row.totalSessions, { isNumeric: true }),
      escapeCsvCell(row.hadirCount, { isNumeric: true }),
      escapeCsvCell(row.izinCount, { isNumeric: true }),
      escapeCsvCell(row.tidakHadirCount, { isNumeric: true }),
      escapeCsvCell(row.attendancePercent, { isNumeric: true }),
    ].join(','),
  );

  return `${UTF8_BOM}${[headerLine, ...lines].join('\r\n')}\r\n`;
}
