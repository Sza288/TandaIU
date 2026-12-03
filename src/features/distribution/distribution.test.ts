import {
  buildAsprakTemplateCsv,
  buildPraktikanTemplateCsv,
  computeAsprakQuotaErrorsByLine,
  createAsprakXlsxTemplate,
  createPraktikanXlsxTemplate,
  findDuplicateKeys,
  parseAsprakCsv,
  parseAsprakXlsx,
  parsePraktikanCsv,
  parsePraktikanXlsx,
} from './importTemplates';
import {
  buildMockFinancialHistory,
  filterFinancialHistory,
} from './financialHistory';

describe('importTemplates (per-class praktikan & global asprak)', () => {
  it('skips header and parses a valid per-class praktikan row matching enrollments fields', () => {
    const csv = [
      'studentCode,praktikanName',
      '24060124120001,Nama Praktikan',
    ].join('\n');

    const rows = parsePraktikanCsv(csv);

    expect(rows).toHaveLength(1);
    expect(rows[0].line).toBe(2);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data.studentCode).toBe('24060124120001');
    expect(rows[0].data.praktikanName).toBe('Nama Praktikan');
  });

  it('also parses full Firestore enrollments document columns when provided in CSV', () => {
    const csv = [
      'praktikanId,praktikanName,studentCode,classId,courseId,semester',
      'uid-mhs-1,Budi Santoso,24060124120099,class-a,IF201,3',
    ].join('\n');

    const rows = parsePraktikanCsv(csv);

    expect(rows).toHaveLength(1);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data).toEqual({
      praktikanId: 'uid-mhs-1',
      praktikanName: 'Budi Santoso',
      studentCode: '24060124120099',
      classId: 'class-a',
      courseId: 'IF201',
      semester: 3,
    });
  });

  it('reports missing praktikanName on invalid praktikan row', () => {
    const rows = parsePraktikanCsv('24060124120001,');
    expect(rows).toHaveLength(1);
    expect(rows[0].error).toContain('praktikanName');
  });

  it('builds copyable CSV templates for praktikan and global asprak', () => {
    expect(buildPraktikanTemplateCsv()).toContain('studentCode,praktikanName');
    expect(buildAsprakTemplateCsv('kelas-a')).toContain('email,name,classId');
    expect(buildAsprakTemplateCsv('kelas-a')).toContain('kelas-a');
  });

  it('creates and parses an Excel (.xlsx) praktikan template', () => {
    const buffer = createPraktikanXlsxTemplate();
    const rows = parsePraktikanXlsx(buffer);
    expect(rows).toHaveLength(1);
    expect(rows[0].error).toBeUndefined();
    expect(rows[0].data.studentCode).toBe('24060124120001');
    expect(rows[0].data.praktikanName).toBe('Nama Praktikan');
  });

  it('creates and parses a global Excel (.xlsx) and CSV asprak template across classes', () => {
    const buffer = createAsprakXlsxTemplate('class-1');
    const xlsxRows = parseAsprakXlsx(buffer);
    expect(xlsxRows).toHaveLength(2);
    expect(xlsxRows[0].error).toBeUndefined();
    expect(xlsxRows[0].data.email).toBe('asprak1@tandaiu.com');
    expect(xlsxRows[0].data.classId).toBe('class-1');

    const csvRows = parseAsprakCsv(
      ['email,name,classId', 'a@tandaiu.com,Asprak A,class-1', 'b@tandaiu.com,Asprak B,class-2'].join(
        '\n',
      ),
    );
    expect(csvRows).toHaveLength(2);
    expect(csvRows[1].data.classId).toBe('class-2');
  });

  it('enforces max 2 active Asprak per class cumulatively across global CSV rows', () => {
    const existing = new Map<string, Set<string>>([
      ['class-1', new Set(['uid-existing-1'])],
      ['class-2', new Set()],
    ]);

    const errors = computeAsprakQuotaErrorsByLine({
      existingActiveUidsByClassId: existing,
      rows: [
        { line: 2, resolvedClassId: 'class-1', resolvedUid: 'uid-existing-1', skip: false },
        { line: 3, resolvedClassId: 'class-1', resolvedUid: 'uid-new-2', skip: false },
        { line: 4, resolvedClassId: 'class-1', resolvedUid: 'uid-new-3', skip: false },
        { line: 5, resolvedClassId: 'class-2', resolvedUid: 'uid-new-4', skip: false },
        { line: 6, resolvedClassId: 'class-2', resolvedUid: 'uid-new-5', skip: false },
        { line: 7, resolvedClassId: 'class-2', resolvedUid: 'uid-new-6', skip: false },
      ],
    });

    expect(errors.get(2)).toContain('sudah ditugaskan');
    expect(errors.get(3)).toBeUndefined();
    expect(errors.get(4)).toContain('maksimal 2 Asprak');
    expect(errors.get(5)).toBeUndefined();
    expect(errors.get(6)).toBeUndefined();
    expect(errors.get(7)).toContain('maksimal 2 Asprak');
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
