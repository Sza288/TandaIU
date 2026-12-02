import {
  buildPraktikanTemplateCsv,
  createAsprakXlsxTemplate,
  createPraktikanXlsxTemplate,
  findDuplicateKeys,
  parseAsprakXlsx,
  parsePraktikanCsv,
  parsePraktikanXlsx,
} from './importTemplates';
import {
  buildMockFinancialHistory,
  filterFinancialHistory,
} from './financialHistory';

describe('importTemplates', () => {
  it('skips header and parses a valid praktikan row', () => {
    const csv = [
      'studentCode,name,email,semester,laboratoryId',
      '24060124120001,Nama Praktikan,praktikan@example.com,3,lab-b',
    ].join('\n');

    const rows = parsePraktikanCsv(csv);

    expect(rows).toHaveLength(1);
    expect(rows[0].line).toBe(2);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data.studentCode).toBe('24060124120001');
    expect(rows[0].data.semester).toBe(3);
    expect(rows[0].data.laboratoryId).toBe('lab-b');
  });

  it('reports invalid email and missing laboratoryId', () => {
    const rows = parsePraktikanCsv('24060124120001,Nama,email-salah,3,');
    expect(rows).toHaveLength(1);
    expect(rows[0].error).toContain('email');
  });

  it('builds a copyable template', () => {
    expect(buildPraktikanTemplateCsv()).toContain('studentCode,name,email,semester,laboratoryId');
  });

  it('creates and parses an Excel (.xlsx) praktikan template', () => {
    const buffer = createPraktikanXlsxTemplate();
    const rows = parsePraktikanXlsx(buffer);
    expect(rows).toHaveLength(1);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data.studentCode).toBe('24060124120001');
    expect(rows[0].data.laboratoryId).toBe('lab-b');
  });

  it('creates and parses an Excel (.xlsx) asprak template', () => {
    const buffer = createAsprakXlsxTemplate();
    const rows = parseAsprakXlsx(buffer);
    expect(rows).toHaveLength(1);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data.email).toBe('asprak1@tandaiu.com');
    expect(rows[0].data.semesterParity).toBe('ganjil');
  });

  it('finds duplicated keys', () => {
    expect(findDuplicateKeys(['a', 'b', 'a'])).toEqual(new Set(['a']));
    expect(findDuplicateKeys(['a', 'b'])).toEqual(new Set());
  });
});

describe('financialHistory', () => {
  it('filters fines and payments by date range', () => {
    const now = new Date('2026-11-01T00:00:00.000Z');
    const data = buildMockFinancialHistory(now);
    const filtered = filterFinancialHistory(data, {
      from: '2026-10-30T00:00:00.000Z',
      to: '2026-11-02T00:00:00.000Z',
      mode: 'hari',
    });

    expect(filtered.fines.length).toBeGreaterThan(0);
    expect(filtered.fines.every((fine) => Date.parse(fine.createdAt) >= Date.parse('2026-10-30T00:00:00.000Z')))
      .toBe(true);
  });
});
