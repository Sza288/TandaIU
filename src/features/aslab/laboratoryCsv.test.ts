import * as XLSX from 'xlsx';

import type { LaboratoryDoc } from '../../types/praktikum';
import {
  createLaboratoryXlsxTemplate,
  LABORATORY_CSV_TEMPLATE,
  parseLaboratoryCsv,
  parseLaboratoryXlsx,
  validateLaboratoryImportRow,
} from './laboratoryCsv';

const existingLaboratory: LaboratoryDoc = {
  id: 'lab-b',
  name: 'Laboratorium B',
  latitude: -7.0482469,
  longitude: 110.4407531,
  radius: 500,
  lantai: 2,
  courseIds: ['dasar-pemrograman'],
  gracePeriodMinutes: 0,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('laboratory CSV import', () => {
  it('parses valid rows and normalizes whitespace in quoted values', () => {
    const rows = parseLaboratoryCsv(
      `${LABORATORY_CSV_TEMPLATE}"Laboratorium,\r\nB",2,-7.04,110.44,250,5`,
      [],
      'struktur-data',
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Laboratorium, B',
      status: 'valid',
      operation: 'create',
    });
  });

  it('marks duplicate names and invalid numeric ranges for review', () => {
    const rows = parseLaboratoryCsv(
      `${LABORATORY_CSV_TEMPLATE}Laboratorium B,2,-7.04,110.44,501,5\r\nLaboratorium B,2,-7.04,110.44,250,5`,
      [],
      'struktur-data',
    );

    expect(rows.map((row) => row.status)).toEqual(['invalid', 'invalid']);
    expect(rows[0].error).toMatch(/Radius/i);
    expect(rows[1].error).toMatch(/duplikat/i);
  });

  it('links a matching existing laboratory without replacing its course relations', () => {
    const [row] = parseLaboratoryCsv(
      `${LABORATORY_CSV_TEMPLATE}Laboratorium B,2,-7.0482469,110.4407531,500,0`,
      [existingLaboratory],
      'struktur-data',
    );

    expect(row).toMatchObject({
      status: 'valid',
      operation: 'link',
      existingLaboratoryId: 'lab-b',
    });
    expect(existingLaboratory.courseIds).toEqual(['dasar-pemrograman']);
  });

  it('does not allow accepting an already-linked course as a new import', () => {
    const row = validateLaboratoryImportRow({
      id: 'row-2',
      rowNumber: 2,
      name: 'Laboratorium B',
      floor: '2',
      latitude: '-7.0482469',
      longitude: '110.4407531',
      radius: '500',
      gracePeriodMinutes: '0',
      status: 'pending',
      operation: null,
    }, [existingLaboratory], 'dasar-pemrograman');

    expect(row.status).toBe('invalid');
    expect(row.error).toMatch(/sudah terhubung/i);
  });

  it('parses Excel rows through the same validation and duplicate review rules', () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['name', 'floor', 'latitude', 'longitude', 'radius', 'gracePeriodMinutes'],
      ['Lab Excel', 2, -7.04, 110.44, 100, 5],
      ['Lab Excel', 2, -7.04, 110.44, 100, 5],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, 'Data laboratorium');
    const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as Uint8Array;

    const rows = parseLaboratoryXlsx(bytes, [], 'course-excel');

    expect(rows.map((row) => row.status)).toEqual(['invalid', 'invalid']);
    expect(rows[0].error).toMatch(/duplikat/i);
  });

  it('creates a downloadable Excel template with selected course context and data headers', () => {
    const template = createLaboratoryXlsxTemplate('course-excel');
    const workbook = XLSX.read(template, { type: 'array' });
    const data = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['Data laboratorium'], {
      header: 1,
      defval: '',
    });
    const instructions = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets.Petunjuk, {
      header: 1,
      defval: '',
    });

    expect(data[0]).toEqual(['name', 'floor', 'latitude', 'longitude', 'radius', 'gracePeriodMinutes']);
    expect(instructions[0]).toEqual(['courseId', 'course-excel']);
  });
});
