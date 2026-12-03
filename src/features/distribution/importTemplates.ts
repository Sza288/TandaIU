import * as XLSX from 'xlsx';

import {
  MAX_ASPRAK_PER_CLASS,
  type AsprakImportRow,
  type PraktikanImportRow,
} from '../../types/praktikum';

/**
 * Header CSV/Excel Praktikan (per kelas terpilih, selaras dokumen Firestore `enrollments`):
 * - Format ringkas (default template): `studentCode,praktikanName` (plus opsional `praktikanId`)
 * - Format dokumen Firestore penuh juga didukung otomatis:
 *   `praktikanId,praktikanName,studentCode,classId,courseId,semester`
 */
export const PRAKTIKAN_HEADERS = ['studentCode', 'praktikanName', 'praktikanId'] as const;

/**
 * Header CSV/Excel Asprak (global lintas seluruh kelas, maks. 2 Asprak aktif per kelas):
 * - Format default: `email,name,classId` (kolom ke-4 `uid` opsional juga didukung)
 */
export const ASPRAK_HEADERS = ['email', 'name', 'classId'] as const;

export const MAX_IMPORT_ROWS = 200;
export const MAX_IMPORT_BYTES = 1_000_000;

export type ImportedPraktikanRow = {
  line: number;
  data: PraktikanImportRow;
  error?: string;
};

export type ImportedAsprakRow = {
  line: number;
  data: AsprakImportRow;
  error?: string;
};

export function buildPraktikanTemplateCsv(): string {
  return [
    'studentCode,praktikanName',
    '24060124120001,Nama Praktikan',
  ].join('\n');
}

export function buildAsprakTemplateCsv(sampleClassId = 'class-id'): string {
  return [
    ASPRAK_HEADERS.join(','),
    `asprak1@tandaiu.com,Nama Asprak 1,${sampleClassId}`,
    `asprak2@tandaiu.com,Nama Asprak 2,${sampleClassId}`,
  ].join('\n');
}

export function createPraktikanXlsxTemplate(): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([
    ['studentCode', 'praktikanName', 'praktikanId'],
    ['24060124120001', 'Nama Praktikan', ''],
  ]);
  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['Kolom', 'Keterangan (Dokumen Firestore enrollments/{classId}_{praktikanId})'],
    ['studentCode', 'Wajib. NIM praktikan sesuai studentDirectory'],
    ['praktikanName', 'Wajib. Nama lengkap praktikan sesuai studentDirectory'],
    ['praktikanId', 'Opsional. UID praktikan (otomatis dicari dari studentCode bila dikosongkan)'],
    ['Catatan', 'classId, courseId, dan semester otomatis mengikuti kelas yang dipilih'],
  ]);
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Distribusi Praktikan');
  XLSX.utils.book_append_sheet(workbook, guideSheet, 'Petunjuk');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as Uint8Array;
}

export function createAsprakXlsxTemplate(sampleClassId = 'class-id'): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([
    ['email', 'name', 'classId', 'uid'],
    ['asprak1@tandaiu.com', 'Nama Asprak 1', sampleClassId, ''],
    ['asprak2@tandaiu.com', 'Nama Asprak 2', sampleClassId, ''],
  ]);
  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['Kolom', 'Keterangan (Global lintas kelas -> asprakAssignments/{classId}_{uid})'],
    ['email', 'Wajib (jika uid kosong). Email akun Asprak terdaftar di asprakDirectory'],
    ['name', 'Wajib. Nama lengkap Asprak'],
    ['classId', 'Wajib. ID kelas tujuan (maksimal 2 Asprak aktif per kelas)'],
    ['uid', 'Opsional. UID Firebase Asprak (otomatis dipetakan dari email bila kosong)'],
  ]);
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Penugasan Asprak');
  XLSX.utils.book_append_sheet(workbook, guideSheet, 'Petunjuk');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as Uint8Array;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (inQuotes) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }

  cells.push(cell);
  return cells.map((value) => value.trim());
}

export function parseCsv(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map(parseCsvLine);
}

function requireText(value: string | undefined, label: string): string | undefined {
  return value && value.trim() ? undefined : `${label} wajib diisi.`;
}

function validateOptionalOrRequiredEmail(email: string, uid?: string): string | undefined {
  const trimmedEmail = email.trim();
  const trimmedUid = uid?.trim() ?? '';
  if (!trimmedEmail && trimmedUid) return undefined;
  if (!trimmedEmail) return 'email wajib diisi.';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) ? undefined : 'Format email tidak valid.';
}

export function validatePraktikanImportData(data: PraktikanImportRow): string | undefined {
  const baseError =
    requireText(data.studentCode, 'studentCode')
    ?? requireText(data.praktikanName, 'praktikanName');
  if (baseError) return baseError;

  if (data.semester !== undefined && (!Number.isSafeInteger(data.semester) || data.semester < 1)) {
    return 'semester harus bilangan bulat positif.';
  }
  return undefined;
}

export function validateAsprakImportData(data: AsprakImportRow): string | undefined {
  return (
    validateOptionalOrRequiredEmail(data.email, data.uid)
    ?? requireText(data.name, 'name')
    ?? requireText(data.classId, 'classId')
  );
}

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

const KNOWN_PRAKTIKAN_HEADERS = new Set([
  'studentcode',
  'nim',
  'praktikanname',
  'name',
  'nama',
  'praktikanid',
  'uid',
  'classid',
  'courseid',
  'semester',
]);

const KNOWN_ASPRAK_HEADERS = new Set([
  'email',
  'name',
  'nama',
  'classid',
  'kelas',
  'uid',
  'asprakid',
]);

function parsePraktikanRecords(records: unknown[][]): ImportedPraktikanRow[] {
  const nonEmpty = records
    .map((cells) => cells.map((cell) => String(cell ?? '').trim()))
    .filter((cells) => cells.some((cell) => cell.length > 0));

  if (nonEmpty.length === 0) return [];

  const firstRowNormalized = nonEmpty[0].map(normalizeHeader);
  const hasHeader = firstRowNormalized.some((h) => KNOWN_PRAKTIKAN_HEADERS.has(h));
  const start = hasHeader ? 1 : 0;
  const dataRows = nonEmpty.slice(start);

  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris praktikan per file.`);
  }

  return dataRows.map((cells, index) => {
    let data: PraktikanImportRow;

    if (hasHeader) {
      const byHeader = new Map<string, string>();
      firstRowNormalized.forEach((header, colIdx) => {
        if (header) byHeader.set(header, cells[colIdx] ?? '');
      });
      const semesterRaw = byHeader.get('semester') ?? '';
      const praktikanId = (byHeader.get('praktikanid') ?? byHeader.get('uid') ?? '').trim();
      const classId = (byHeader.get('classid') ?? '').trim();
      const courseId = (byHeader.get('courseid') ?? '').trim();

      data = {
        studentCode: byHeader.get('studentcode') ?? byHeader.get('nim') ?? '',
        praktikanName:
          byHeader.get('praktikanname') ?? byHeader.get('name') ?? byHeader.get('nama') ?? '',
        ...(praktikanId ? { praktikanId } : {}),
        ...(classId ? { classId } : {}),
        ...(courseId ? { courseId } : {}),
        ...(semesterRaw ? { semester: Number(semesterRaw) } : {}),
      };
    } else {
      const [studentCode = '', praktikanName = '', praktikanId = ''] = cells;
      data = {
        studentCode,
        praktikanName,
        ...(praktikanId ? { praktikanId } : {}),
      };
    }

    return {
      line: start + index + 1,
      data,
      error: validatePraktikanImportData(data),
    };
  });
}

export function parsePraktikanCsv(text: string): ImportedPraktikanRow[] {
  return parsePraktikanRecords(parseCsv(text));
}

export function parsePraktikanXlsx(content: ArrayBuffer | Uint8Array): ImportedPraktikanRow[] {
  const workbook = XLSX.read(content, {
    type: 'array',
    sheetRows: MAX_IMPORT_ROWS + 2,
  });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook Excel tidak memiliki sheet.');
  }
  const records = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheetName], {
    header: 1,
    raw: false,
    defval: '',
  });
  return parsePraktikanRecords(records);
}

function parseAsprakRecords(records: unknown[][]): ImportedAsprakRow[] {
  const nonEmpty = records
    .map((cells) => cells.map((cell) => String(cell ?? '').trim()))
    .filter((cells) => cells.some((cell) => cell.length > 0));

  if (nonEmpty.length === 0) return [];

  const firstRowNormalized = nonEmpty[0].map(normalizeHeader);
  const hasHeader = firstRowNormalized.some((h) => KNOWN_ASPRAK_HEADERS.has(h));
  const start = hasHeader ? 1 : 0;
  const dataRows = nonEmpty.slice(start);

  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris Asprak per file.`);
  }

  return dataRows.map((cells, index) => {
    let data: AsprakImportRow;

    if (hasHeader) {
      const byHeader = new Map<string, string>();
      firstRowNormalized.forEach((header, colIdx) => {
        if (header) byHeader.set(header, cells[colIdx] ?? '');
      });
      const uid = (byHeader.get('uid') ?? byHeader.get('asprakid') ?? '').trim();
      data = {
        email: byHeader.get('email') ?? '',
        name: byHeader.get('name') ?? byHeader.get('nama') ?? '',
        classId: byHeader.get('classid') ?? byHeader.get('kelas') ?? '',
        ...(uid ? { uid } : {}),
      };
    } else {
      const [email = '', name = '', classId = '', uid = ''] = cells;
      data = {
        email,
        name,
        classId,
        ...(uid ? { uid } : {}),
      };
    }

    return {
      line: start + index + 1,
      data,
      error: validateAsprakImportData(data),
    };
  });
}

export function parseAsprakCsv(text: string): ImportedAsprakRow[] {
  return parseAsprakRecords(parseCsv(text));
}

export function parseAsprakXlsx(content: ArrayBuffer | Uint8Array): ImportedAsprakRow[] {
  const workbook = XLSX.read(content, {
    type: 'array',
    sheetRows: MAX_IMPORT_ROWS + 2,
  });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook Excel tidak memiliki sheet.');
  }
  const records = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheetName], {
    header: 1,
    raw: false,
    defval: '',
  });
  return parseAsprakRecords(records);
}

export function findDuplicateKeys(keys: string[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (!key) continue;
    if (seen.has(key)) duplicates.add(key);
    else seen.add(key);
  }
  return duplicates;
}

/**
 * Memvalidasi batas maksimal `MAX_ASPRAK_PER_CLASS` (2 Asprak aktif per kelas)
 * secara kumulatif antara data aktif di Firestore dan baris impor CSV global.
 */
export function computeAsprakQuotaErrorsByLine(args: {
  rows: { line: number; resolvedClassId: string | null; resolvedUid: string | null; skip: boolean }[];
  existingActiveUidsByClassId: ReadonlyMap<string, ReadonlySet<string>>;
  maxPerClass?: number;
}): Map<number, string> {
  const maxPerClass = args.maxPerClass ?? MAX_ASPRAK_PER_CLASS;
  const errors = new Map<number, string>();
  const projectedByClass = new Map<string, Set<string>>();

  for (const [classId, uids] of args.existingActiveUidsByClassId.entries()) {
    projectedByClass.set(classId, new Set(uids));
  }

  for (const row of args.rows) {
    if (row.skip || !row.resolvedClassId || !row.resolvedUid) continue;
    const assigned = projectedByClass.get(row.resolvedClassId) ?? new Set<string>();
    projectedByClass.set(row.resolvedClassId, assigned);

    if (assigned.has(row.resolvedUid)) {
      errors.set(row.line, 'Asprak sudah ditugaskan aktif pada kelas ini.');
      continue;
    }

    if (assigned.size >= maxPerClass) {
      errors.set(
        row.line,
        `Melebihi batas maksimal ${maxPerClass} Asprak pada kelas ini.`,
      );
      continue;
    }

    assigned.add(row.resolvedUid);
  }

  return errors;
}
