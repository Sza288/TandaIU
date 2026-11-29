import type { AsprakImportRow, PraktikanImportRow } from '../../types/praktikum';

export const PRAKTIKAN_HEADERS = ['studentCode', 'name', 'email', 'semester', 'laboratoryId'] as const;
export const ASPRAK_HEADERS = ['email', 'name', 'semesterParity', 'laboratoryId', 'classId'] as const;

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

function validatePraktikan(data: PraktikanImportRow): string | undefined {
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

function validateAsprak(data: AsprakImportRow): string | undefined {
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

export function parsePraktikanCsv(text: string): ImportedPraktikanRow[] {
  const rows = parseCsv(text);
  const start = rows.length > 0 && rows[0][0]?.toLowerCase() === 'studentcode' ? 1 : 0;

  return rows.slice(start).map((cells, index) => {
    const [studentCode = '', name = '', email = '', semesterRaw = '', laboratoryId = ''] = cells;
    const data: PraktikanImportRow = {
      studentCode,
      name,
      email,
      semester: Number(semesterRaw),
      laboratoryId,
    };
    return { line: start + index + 1, data, error: validatePraktikan(data) };
  });
}

export function parseAsprakCsv(text: string): ImportedAsprakRow[] {
  const rows = parseCsv(text);
  const start = rows.length > 0 && rows[0][0]?.toLowerCase() === 'email' ? 1 : 0;

  return rows.slice(start).map((cells, index) => {
    const [email = '', name = '', semesterParityRaw = '', laboratoryId = '', classId = ''] = cells;
    const data: AsprakImportRow = {
      email,
      name,
      semesterParity: semesterParityRaw === 'genap' ? 'genap' : 'ganjil',
      laboratoryId,
      classId,
    };
    const parityError = semesterParityRaw === 'ganjil' || semesterParityRaw === 'genap'
      ? undefined
      : 'semesterParity harus ganjil atau genap.';
    return { line: start + index + 1, data, error: parityError ?? validateAsprak(data) };
  });
}

export function findDuplicateKeys(keys: string[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    else seen.add(key);
  }
  return duplicates;
}
