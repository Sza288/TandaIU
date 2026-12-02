import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FINE_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '../payment/payment.types';
import type {
  AttendanceRecapRow,
  EnrichedFineRecord,
  FinancialStatistics,
  PaymentReceiptInput,
} from './reporting.types';

const MAGENTA_PRIMARY: [number, number, number] = [232, 64, 122]; // #E8407A
const MAGENTA_DARK: [number, number, number] = [158, 31, 79];    // #9E1F4F
const MAGENTA_SOFT: [number, number, number] = [255, 240, 246];  // #FFF0F6
const TEXT_DARK: [number, number, number] = [34, 24, 30];
const TEXT_MUTED: [number, number, number] = [110, 96, 104];
const BORDER_LIGHT: [number, number, number] = [236, 222, 229];
const SUCCESS_BG: [number, number, number] = [232, 247, 238];
const SUCCESS_FG: [number, number, number] = [22, 121, 74];

export function pdfSafeText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  return String(value)
    .replace(/\u2022|\u00B7/g, '|')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF\n]/g, ' ')
    .trim() || '-';
}

function formatRupiahPdf(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const formatted = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp ${formatted}`;
}

function formatDateLongPdf(iso: string | Date | null | undefined): string {
  if (!iso) return '-';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return pdfSafeText(
    date.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }),
  );
}

function formatDateTimePdf(iso: string | Date | null | undefined): string {
  if (!iso) return '-';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return pdfSafeText(
    date.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
}

function drawTandaIuHeader(doc: jsPDF, title: string, subtitle: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(...MAGENTA_PRIMARY);
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setFillColor(...MAGENTA_DARK);
  doc.rect(0, 22, pageWidth, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TandaIU', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Sistem Presensi & Administrasi Praktikum', 14, 17);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(pdfSafeText(title), pageWidth - 14, 11, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(pdfSafeText(subtitle), pageWidth - 14, 17, { align: 'right' });

  doc.setTextColor(...TEXT_DARK);
  return 32;
}

function drawFootersOnAllPages(doc: jsPDF, footerLeft: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 14, pageWidth - 14, pageHeight - 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(pdfSafeText(footerLeft), 14, pageHeight - 9);
    doc.text(`Halaman ${page} dari ${pageCount}`, pageWidth - 14, pageHeight - 9, {
      align: 'right',
    });
  }
}

function toPdfBytes(doc: jsPDF): Uint8Array {
  return new Uint8Array(doc.output('arraybuffer'));
}

export type FinesReportPdfMeta = {
  courseLabel: string;
  classLabel: string;
  periodLabel: string;
  scopeDescription: string;
  generatedByName?: string;
  generatedByRole?: string;
  generatedAt?: Date;
};

export function buildFinesReportPdf(
  records: readonly EnrichedFineRecord[],
  stats: FinancialStatistics,
  meta: FinesReportPdfMeta,
): Uint8Array {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const generatedAt = meta.generatedAt ?? new Date();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  let y = drawTandaIuHeader(
    doc,
    'LAPORAN REKAPITULASI DENDA',
    'Dokumen Administrasi Praktikum',
  );

  // Metadata Box
  doc.setFillColor(...MAGENTA_SOFT);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.roundedRect(14, y, pageWidth - 28, 24, 2, 2, 'FD');

  doc.setFontSize(8.5);
  const leftLabelX = 18;
  const leftValX = 50;
  const rightLabelX = 112;
  const rightValX = 148;

  const drawMetaPair = (lx: number, vx: number, rowY: number, label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...TEXT_MUTED);
    doc.text(label, lx, rowY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT_DARK);
    doc.text(pdfSafeText(value), vx, rowY, { maxWidth: 56 });
  };

  drawMetaPair(leftLabelX, leftValX, y + 7, 'Mata Praktikum:', meta.courseLabel);
  drawMetaPair(leftLabelX, leftValX, y + 13, 'Kelas:', meta.classLabel);
  drawMetaPair(leftLabelX, leftValX, y + 19, 'Cakupan:', meta.scopeDescription);

  drawMetaPair(rightLabelX, rightValX, y + 7, 'Periode:', meta.periodLabel);
  drawMetaPair(rightLabelX, rightValX, y + 13, 'Tanggal Cetak:', formatDateLongPdf(generatedAt));
  drawMetaPair(
    rightLabelX,
    rightValX,
    y + 19,
    'Pembuat:',
    meta.generatedByName
      ? `${meta.generatedByName}${meta.generatedByRole ? ` (${meta.generatedByRole})` : ''}`
      : 'Asisten Laboratorium',
  );

  y += 30;

  // Ringkasan Statistik Keuangan
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...MAGENTA_DARK);
  doc.text('Ringkasan Rekapitulasi Denda', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    headStyles: {
      fillColor: MAGENTA_DARK,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: TEXT_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: 68 },
      1: { halign: 'right', cellWidth: 38 },
      2: { halign: 'right', cellWidth: 76 },
    },
    head: [['Kategori Status', 'Jumlah Denda', 'Total Nominal']],
    body: [
      ['Total Denda Aktif', String(stats.totalFineCount), formatRupiahPdf(stats.totalFineAmount)],
      ['Denda Lunas (Terverifikasi)', String(stats.paidCount), formatRupiahPdf(stats.paidAmount)],
      ['Belum Dibayar', String(stats.unpaidCount), formatRupiahPdf(stats.unpaidAmount)],
      ['Pembayaran Pending', String(stats.pendingCount), formatRupiahPdf(stats.pendingAmount)],
      ['Transaksi Gagal / Kedaluwarsa', String(stats.failedCount), formatRupiahPdf(stats.failedAmount)],
      ...(stats.cancelledCount > 0
        ? [['Dibatalkan (Izin Disetujui)', String(stats.cancelledCount), formatRupiahPdf(stats.cancelledAmount)]]
        : []),
    ],
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 40;
  y = afterSummaryY + 8;

  // Tabel Rincian Denda
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...MAGENTA_DARK);
  doc.text(`Rincian Data Denda (${records.length} data)`, 14, y);
  y += 3;

  if (records.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Tidak terdapat data denda pada periode/filter yang dipilih.', 14, y + 6);
    y += 14;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { top: 18, right: 14, bottom: 20, left: 14 },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      theme: 'striped',
      headStyles: {
        fillColor: MAGENTA_PRIMARY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
        halign: 'left',
      },
      alternateRowStyles: {
        fillColor: [253, 248, 250],
      },
      styles: {
        fontSize: 7.8,
        cellPadding: 2.2,
        overflow: 'linebreak',
        textColor: TEXT_DARK,
        lineColor: BORDER_LIGHT,
        lineWidth: 0.15,
        valign: 'top',
      },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center' },
        1: { cellWidth: 28 },
        2: { cellWidth: 27 },
        3: { cellWidth: 13 },
        4: { cellWidth: 26 },
        5: { cellWidth: 35 },
        6: { cellWidth: 22, halign: 'right' },
        7: { cellWidth: 22 },
      },
      head: [[
        'No',
        'Nama Praktikan',
        'NIM',
        'Kelas',
        'Sesi',
        'Alasan Denda',
        'Nominal',
        'Status',
      ]],
      body: records.map((item, idx) => [
        String(idx + 1),
        pdfSafeText(item.studentName),
        pdfSafeText(item.studentCode),
        pdfSafeText(item.className),
        pdfSafeText(`${item.courseName} - ${item.sessionLabel}`),
        pdfSafeText(item.reason),
        formatRupiahPdf(item.amount),
        pdfSafeText(FINE_STATUS_LABELS[item.fineStatus]),
      ]),
    });

    const tableEndY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 20;
    y = tableEndY + 8;
  }

  // Bagian Akhir (pastikan tidak terpotong & tidak membuat halaman kosong)
  if (y + 34 > pageHeight - 18) {
    doc.addPage();
    y = 20;
  }

  doc.setFillColor(...MAGENTA_SOFT);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.roundedRect(14, y, pageWidth - 28, 28, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...MAGENTA_DARK);
  doc.text('Total Keseluruhan & Keterangan Laporan', 18, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_DARK);
  doc.text(
    `Total Denda Aktif: ${formatRupiahPdf(stats.totalFineAmount)}  |  Terbayar Lunas: ${formatRupiahPdf(stats.paidAmount)}`,
    18,
    y + 13,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    'Keterangan: Seluruh status lunas pada laporan ini bersumber dari verifikasi backend TandaIU & Midtrans.',
    18,
    y + 19,
  );
  doc.text(
    `Dibuat pada ${formatDateTimePdf(generatedAt)} WIB${meta.generatedByName ? ` oleh ${pdfSafeText(meta.generatedByName)}` : ''}.`,
    18,
    y + 24,
  );

  drawFootersOnAllPages(doc, 'TandaIU - Laporan Rekapitulasi Denda Praktikum');
  return toPdfBytes(doc);
}

/**
 * Menghasilkan Bukti Pembayaran PDF resmi untuk praktikan.
 * Menegakkan aturan keamanan ketat:
 * - Hanya dapat dibuat oleh pemilik transaksi (`payment.uid === requesterUid`).
 * - Hanya dapat dibuat untuk transaksi yang status backend-nya `'success'`.
 */
export function buildPaymentReceiptPdf(input: PaymentReceiptInput): Uint8Array {
  if (!input.requesterUid || input.payment.uid !== input.requesterUid) {
    throw new Error('Anda hanya dapat mengunduh bukti pembayaran milik sendiri.');
  }
  if (input.payment.status !== 'success') {
    throw new Error(
      'Bukti pembayaran hanya tersedia untuk transaksi yang telah berhasil diverifikasi backend.',
    );
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const generatedAt = new Date();

  let y = drawTandaIuHeader(
    doc,
    'BUKTI PEMBAYARAN',
    'Resi Transaksi Terverifikasi',
  );

  // Banner Status Verified
  doc.setFillColor(...SUCCESS_BG);
  doc.setDrawColor(...SUCCESS_FG);
  doc.roundedRect(14, y, pageWidth - 28, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SUCCESS_FG);
  doc.text('PEMBAYARAN BERHASIL & TERVERIFIKASI BACKEND', 18, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...TEXT_DARK);
  doc.text(formatRupiahPdf(input.payment.amount), 18, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    `Order ID: ${pdfSafeText(input.payment.gatewayOrderId || input.payment.id)}`,
    pageWidth - 18,
    y + 15,
    { align: 'right' },
  );

  y += 30;

  // Detail Bukti Pembayaran
  const rows: [string, string][] = [
    ['Nama Praktikan', pdfSafeText(input.studentName)],
    ['NIM', pdfSafeText(input.studentCode || '-')],
    ['Order ID', pdfSafeText(input.payment.gatewayOrderId || input.payment.id)],
    ...(input.payment.gatewayTransactionId
      ? [['Transaction ID Midtrans', pdfSafeText(input.payment.gatewayTransactionId)] as [string, string]]
      : []),
    ['Tanggal Transaksi', formatDateTimePdf(input.payment.createdAt)],
    ['Tanggal Pembayaran', formatDateTimePdf(input.payment.paidAt ?? input.payment.updatedAt)],
    ['Mata Praktikum', pdfSafeText(input.practicumName)],
    [
      'Kelas & Sesi/Pertemuan',
      pdfSafeText(input.className ? `Kelas ${input.className} - ${input.sessionLabel}` : input.sessionLabel),
    ],
    ['Alasan Denda', pdfSafeText(input.fineReason)],
    ['Nominal Pembayaran', formatRupiahPdf(input.payment.amount)],
    ...(input.payment.paymentType
      ? [['Metode Pembayaran', pdfSafeText(input.payment.paymentType.toUpperCase())] as [string, string]]
      : []),
    ['Status Transaksi', `${PAYMENT_STATUS_LABELS[input.payment.status]} (Lunas)`],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    styles: {
      fontSize: 9.2,
      cellPadding: 3.5,
      overflow: 'linebreak',
      textColor: TEXT_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: 58, fontStyle: 'bold', fillColor: MAGENTA_SOFT, textColor: MAGENTA_DARK },
      1: { cellWidth: 124 },
    },
    body: rows,
  });

  const endY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 110;
  let noteY = endY + 10;

  doc.setFillColor(250, 248, 249);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.roundedRect(14, noteY, pageWidth - 28, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...MAGENTA_DARK);
  doc.text('Catatan Verifikasi Resmi', 18, noteY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    'Bukti pembayaran ini diterbitkan secara otomatis berdasarkan data transaksi terverifikasi pada backend TandaIU.',
    18,
    noteY + 12,
    { maxWidth: pageWidth - 36 },
  );
  doc.text(
    `Dicetak pada ${formatDateTimePdf(generatedAt)} WIB · ID Transaksi Lokal: ${pdfSafeText(input.payment.id)}`,
    18,
    noteY + 18,
  );

  drawFootersOnAllPages(doc, 'TandaIU - Bukti Pembayaran Denda Praktikum Resmi');
  return toPdfBytes(doc);
}

export type AttendanceRecapPdfMeta = {
  courseLabel: string;
  classLabel: string;
  periodLabel: string;
  generatedByName?: string;
  generatedByRole?: string;
  generatedAt?: Date;
};

export function buildAttendanceRecapPdf(
  rows: readonly AttendanceRecapRow[],
  meta: AttendanceRecapPdfMeta,
): Uint8Array {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedAt = meta.generatedAt ?? new Date();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  let y = drawTandaIuHeader(
    doc,
    'LAPORAN REKAPITULASI KEHADIRAN PRAKTIKUM',
    'Rekap Presensi Berbasis Data Firestore',
  );

  doc.setFillColor(...MAGENTA_SOFT);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.roundedRect(14, y, pageWidth - 28, 18, 2, 2, 'FD');

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...TEXT_MUTED);
  doc.text('Mata Praktikum:', 18, y + 7);
  doc.text('Kelas:', 18, y + 13);
  doc.text('Periode:', 150, y + 7);
  doc.text('Tanggal Cetak:', 150, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...TEXT_DARK);
  doc.text(pdfSafeText(meta.courseLabel), 48, y + 7);
  doc.text(pdfSafeText(meta.classLabel), 48, y + 13);
  doc.text(pdfSafeText(meta.periodLabel), 182, y + 7);
  doc.text(formatDateLongPdf(generatedAt), 182, y + 13);

  y += 24;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Tidak terdapat data kehadiran pada filter yang dipilih.', 14, y + 6);
    y += 14;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { top: 18, right: 14, bottom: 20, left: 14 },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      theme: 'striped',
      headStyles: {
        fillColor: MAGENTA_PRIMARY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.2,
      },
      alternateRowStyles: {
        fillColor: [253, 248, 250],
      },
      styles: {
        fontSize: 8,
        cellPadding: 2.3,
        overflow: 'linebreak',
        textColor: TEXT_DARK,
        lineColor: BORDER_LIGHT,
        lineWidth: 0.15,
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 48 },
        2: { cellWidth: 32 },
        3: { cellWidth: 22 },
        4: { cellWidth: 55 },
        5: { cellWidth: 20, halign: 'right' },
        6: { cellWidth: 19, halign: 'right' },
        7: { cellWidth: 19, halign: 'right' },
        8: { cellWidth: 22, halign: 'right' },
        9: { cellWidth: 22, halign: 'right' },
      },
      head: [[
        'No',
        'Nama Praktikan',
        'NIM',
        'Kelas',
        'Mata Praktikum',
        'Total Sesi',
        'Hadir',
        'Izin',
        'Tidak Hadir',
        'Kehadiran',
      ]],
      body: rows.map((row, index) => [
        String(index + 1),
        pdfSafeText(row.studentName),
        pdfSafeText(row.studentCode),
        pdfSafeText(row.className),
        pdfSafeText(row.courseName),
        String(row.totalSessions),
        String(row.hadirCount),
        String(row.izinCount),
        String(row.tidakHadirCount),
        `${row.attendancePercent}%`,
      ]),
    });

    const endY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 20;
    y = endY + 7;
  }

  if (y + 18 > pageHeight - 16) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    'Catatan SRS: Izin (excused absence) dicatat terpisah dan tidak dihitung sebagai Hadir. Tidak Hadir (Alpha) hanya dihitung pada sesi berstatus ditutup.',
    14,
    y,
  );
  doc.text(
    `Total peserta dalam rekap: ${rows.length} · Dicetak pada ${formatDateTimePdf(generatedAt)} WIB${meta.generatedByName ? ` oleh ${pdfSafeText(meta.generatedByName)}` : ''}.`,
    14,
    y + 5,
  );

  drawFootersOnAllPages(doc, 'TandaIU - Laporan Rekapitulasi Kehadiran Praktikum');
  return toPdfBytes(doc);
}
