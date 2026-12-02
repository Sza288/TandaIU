import * as XLSX from 'xlsx';

import { LABORATORY_LIMITS, type LaboratoryDoc } from '../../types/praktikum';
import { normalizeLaboratoryName } from '../../utils/laboratory';

export type LaboratoryImportStatus = 'pending' | 'valid' | 'invalid' | 'accepted' | 'rejected';

export type LaboratoryImportRow = {
  id: string;
  rowNumber: number;
  name: string;
  floor: string;
  latitude: string;
  longitude: string;
  radius: string;
  gracePeriodMinutes: string;
  status: LaboratoryImportStatus;
  operation: 'create' | 'link' | null;
  existingLaboratoryId?: string;
  error?: string;
  saved?: boolean;
};

const REQUIRED_HEADERS = [
  'name',
  'floor',
  'latitude',
  'longitude',
  'radius',
  'gracePeriodMinutes',
] as const;

export const MAX_LABORATORY_IMPORT_ROWS = 200;
export const MAX_LABORATORY_IMPORT_BYTES = 1_000_000;

function readCsvRecords(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = '';
      if (character === '\r' && source[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('CSV memiliki tanda kutip yang tidak berpasangan.');
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

function getLabConflict(
  row: LaboratoryImportRow,
  existing: LaboratoryDoc,
  courseId: string,
): string | null {
  if (existing.courseIds.includes(courseId)) {
    return 'Laboratorium ini sudah terhubung ke mata kuliah yang dipilih.';
  }
  const matches = existing.lantai === Number(row.floor)
    && existing.latitude === Number(row.latitude)
    && existing.longitude === Number(row.longitude)
    && existing.radius === Number(row.radius)
    && existing.gracePeriodMinutes === Number(row.gracePeriodMinutes);
  return matches
    ? null
    : 'Nama laboratorium sudah ada dengan konfigurasi berbeda; sesuaikan data sebelum menghubungkan mata kuliah.';
}

export function validateLaboratoryImportRow(
  row: LaboratoryImportRow,
  existingLaboratories: readonly LaboratoryDoc[],
  courseId: string,
  otherRows: readonly LaboratoryImportRow[] = [],
): LaboratoryImportRow {
  const name = row.name.trim().replace(/\s+/g, ' ');
  if (!name) return { ...row, name, status: 'invalid', operation: null, error: 'Nama laboratorium wajib diisi.' };
  const floor = Number(row.floor);
  if (!Number.isInteger(floor) || floor < LABORATORY_LIMITS.minLantai || floor > LABORATORY_LIMITS.maxLantai) {
    return { ...row, name, status: 'invalid', operation: null, error: 'Lantai harus bilangan bulat antara 1 dan 6.' };
  }
  const latitude = Number(row.latitude);
  if (!row.latitude.trim() || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return { ...row, name, status: 'invalid', operation: null, error: 'Latitude harus berada antara -90 dan 90.' };
  }
  const longitude = Number(row.longitude);
  if (!row.longitude.trim() || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { ...row, name, status: 'invalid', operation: null, error: 'Longitude harus berada antara -180 dan 180.' };
  }
  const radius = Number(row.radius);
  if (!Number.isInteger(radius)
    || radius < LABORATORY_LIMITS.minRadius
    || radius > LABORATORY_LIMITS.maxRadius) {
    return { ...row, name, status: 'invalid', operation: null, error: 'Radius harus bilangan bulat antara 1 dan 500 meter.' };
  }
  const gracePeriodMinutes = Number(row.gracePeriodMinutes);
  if (!row.gracePeriodMinutes.trim()
    || !Number.isSafeInteger(gracePeriodMinutes)
    || gracePeriodMinutes < 0) {
    return { ...row, name, status: 'invalid', operation: null, error: 'Grace period harus bilangan bulat nol atau lebih.' };
  }

  const duplicateRow = otherRows.find((other) =>
    other.id !== row.id
    && normalizeLaboratoryName(other.name) === normalizeLaboratoryName(name)
    && other.status !== 'rejected');
  if (duplicateRow) {
    return { ...row, name, status: 'invalid', operation: null, error: `Nama duplikat pada baris ${duplicateRow.rowNumber}.` };
  }

  const existing = existingLaboratories.find((laboratory) =>
    normalizeLaboratoryName(laboratory.name) === normalizeLaboratoryName(name));
  if (existing) {
    const conflict = getLabConflict(row, existing, courseId);
    if (conflict) {
      return {
        ...row,
        name,
        status: 'invalid',
        operation: null,
        existingLaboratoryId: existing.id,
        error: conflict,
      };
    }
    return {
      ...row,
      name,
      status: 'valid',
      operation: 'link',
      existingLaboratoryId: existing.id,
      error: undefined,
    };
  }
  return { ...row, name, status: 'valid', operation: 'create', error: undefined };
}

function parseLaboratoryRecords(
  records: readonly (readonly unknown[])[],
  existingLaboratories: readonly LaboratoryDoc[],
  courseId: string,
): LaboratoryImportRow[] {
  if (records.length < 2) throw new Error('File tidak memiliki baris laboratorium.');
  const headers = records[0].map((header) => String(header ?? '').trim());
  if (new Set(headers).size !== headers.length
    || REQUIRED_HEADERS.some((header) => !headers.includes(header))) {
    throw new Error(`Header file wajib memuat: ${REQUIRED_HEADERS.join(', ')}.`);
  }
  const positions = REQUIRED_HEADERS.map((header) => headers.indexOf(header));
  const dataRows = records.slice(1);
  if (dataRows.length > MAX_LABORATORY_IMPORT_ROWS) {
    throw new Error(`Maksimal ${MAX_LABORATORY_IMPORT_ROWS} baris laboratorium per file.`);
  }

  const parsed = dataRows.map((values, index): LaboratoryImportRow => {
    const cell = (position: number) => String(values[position] ?? '').trim();
    return {
      id: `row-${index + 2}`,
      rowNumber: index + 2,
      name: cell(positions[0]),
      floor: cell(positions[1]),
      latitude: cell(positions[2]),
      longitude: cell(positions[3]),
      radius: cell(positions[4]),
      gracePeriodMinutes: cell(positions[5]),
      status: 'pending',
      operation: null,
    };
  });
  return parsed.map((row) => validateLaboratoryImportRow(
    row,
    existingLaboratories,
    courseId,
    parsed,
  ));
}

export function parseLaboratoryCsv(
  source: string,
  existingLaboratories: readonly LaboratoryDoc[],
  courseId: string,
): LaboratoryImportRow[] {
  return parseLaboratoryRecords(
    readCsvRecords(source.replace(/^\uFEFF/, '')),
    existingLaboratories,
    courseId,
  );
}

export function parseLaboratoryXlsx(
  content: ArrayBuffer | Uint8Array,
  existingLaboratories: readonly LaboratoryDoc[],
  courseId: string,
): LaboratoryImportRow[] {
  const workbook = XLSX.read(content, {
    type: 'array',
    sheetRows: MAX_LABORATORY_IMPORT_ROWS + 2,
  });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) throw new Error('Workbook Excel tidak memiliki sheet.');
  const records = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheetName], {
    header: 1,
    raw: false,
    defval: '',
  });
  return parseLaboratoryRecords(records, existingLaboratories, courseId);
}

export function createLaboratoryXlsxTemplate(courseId: string): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([[...REQUIRED_HEADERS]]);
  const instructionsSheet = XLSX.utils.aoa_to_sheet([
    ['courseId', courseId],
    ['Petunjuk', 'Isi sheet Data laboratorium, lalu unggah dengan mata kuliah konteks yang sama.'],
  ]);
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Data laboratorium');
  XLSX.utils.book_append_sheet(workbook, instructionsSheet, 'Petunjuk');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as Uint8Array;
}

export const LABORATORY_CSV_TEMPLATE =
  'name,floor,latitude,longitude,radius,gracePeriodMinutes\r\n';
