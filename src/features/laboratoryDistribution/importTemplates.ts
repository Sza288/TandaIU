import * as XLSX from 'xlsx';

import type { AsprakImportRow, PraktikanImportRow } from '../../types/praktikum';

export const PRAKTIKAN_HEADERS = ['studentCode', 'name', 'email', 'semester', 'laboratoryId'] as const;
export const ASPRAK_HEADERS = ['email', 'name', 'semesterParity', 'laboratoryId', 'classId'] as const;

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
    PRAKTIKAN_HEADERS.join(','),
    '24060124120001,Nama Praktikan,praktikan@example.com,3,lab-b',
  ].join('\n');
}

export function buildAsprakTemplateCsv(): string {
  return [
    ASPRAK_HEADERS.join(','),
    'asprak@example.com,Nama Asprak,ganjil,lab-b,class-id',
  ].join('\n');
}

export function createPraktikanXlsxTemplate(): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([
    [...PRAKTIKAN_HEADERS],
    ['24060124120001', 'Nama Praktikan', 'praktikan@example.com', 3, 'lab-b'],
  ]);
  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['Kolom', 'Keterangan'],
    ['studentCode', 'NIM praktikan yang terdaftar di direktori mahasiswa'],
    ['name', 'Nama lengkap praktikan'],
    ['email', 'Email valid praktikan'],
    ['semester', 'Bilangan bulat positif (mis. 1, 2, 3, dst.)'],
    ['laboratoryId', 'ID laboratorium aktif tujuan'],
  ]);
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Data Praktikan');
  XLSX.utils.book_append_sheet(workbook, guideSheet, 'Petunjuk');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as Uint8Array;
}

export function createAsprakXlsxTemplate(): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([
    [...ASPRAK_HEADERS],
    ['asprak1@tandaiu.com', 'Asprak 1', 'ganjil', 'lab-b', 'class-id'],
  ]);
  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['Kolom', 'Keterangan'],
    ['email', 'Email akun Asprak yang terdaftar di direktori Asprak'],
    ['name', 'Nama lengkap Asprak'],
    ['semesterParity', 'Paritas semester: ganjil atau genap'],
    ['laboratoryId', 'ID atau nama laboratorium aktif tujuan'],
    ['classId', 'ID kelas yang dikelola Asprak'],
  ]);
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Data Asprak');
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

function requireText(value: string, label: string): string | undefined {
  return value.trim() ? undefined : `${label} wajib diisi.`;
}

function requireEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return 'Email wajib diisi.';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : 'Format email tidak valid.';
}

export function validatePraktikanImportData(data: PraktikanImportRow): string | undefined {
  return (
    requireText(data.studentCode, 'studentCode')
    ?? requireText(data.name, 'name')
    ?? requireEmail(data.email)
    ?? (!Number.isSafeInteger(data.semester) || data.semester < 1
      ? 'semester harus bilangan bulat positif.'
      : undefined)
    ?? requireText(data.laboratoryId, 'laboratoryId')
  );
}

export function validateAsprakImportData(data: AsprakImportRow): string | undefined {
  return (
    requireEmail(data.email)
    ?? requireText(data.name, 'name')
    ?? (data.semesterParity === 'ganjil' || data.semesterParity === 'genap'
      ? undefined
      : 'semesterParity harus ganjil atau genap.')
    ?? requireText(data.laboratoryId, 'laboratoryId')
    ?? requireText(data.classId, 'classId')
  );
}

function parsePraktikanRecords(records: unknown[][]): ImportedPraktikanRow[] {
  const nonEmpty = records
    .map((cells) => cells.map((cell) => String(cell ?? '').trim()))
    .filter((cells) => cells.some((cell) => cell.length > 0));

  const start = nonEmpty.length > 0 && nonEmpty[0][0]?.toLowerCase() === 'studentcode' ? 1 : 0;
  const dataRows = nonEmpty.slice(start);

  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris praktikan per file.`);
  }

  return dataRows.map((cells, index) => {
    const [studentCode = '', name = '', email = '', semesterRaw = '', laboratoryId = ''] = cells;
    const data: PraktikanImportRow = {
      studentCode,
      name,
      email,
      semester: Number(semesterRaw),
      laboratoryId,
    };
    return { line: start + index + 1, data, error: validatePraktikanImportData(data) };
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

  const start = nonEmpty.length > 0 && nonEmpty[0][0]?.toLowerCase() === 'email' ? 1 : 0;
  const dataRows = nonEmpty.slice(start);

  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris Asprak per file.`);
  }

  return dataRows.map((cells, index) => {
    const [email = '', name = '', semesterParityRaw = '', laboratoryId = '', classId = ''] = cells;
    const normalizedParity = semesterParityRaw.toLowerCase();
    const data: AsprakImportRow = {
      email,
      name,
      semesterParity: normalizedParity === 'genap' ? 'genap' : 'ganjil',
      laboratoryId,
      classId,
    };
    const parityError = normalizedParity === 'ganjil' || normalizedParity === 'genap'
      ? undefined
      : 'semesterParity harus ganjil atau genap.';
    return {
      line: start + index + 1,
      data,
      error: parityError ?? validateAsprakImportData(data),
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
