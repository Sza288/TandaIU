import { addDoc, getDoc, getDocs, onSnapshot, updateDoc } from 'firebase/firestore';

import {
  createLaboratory,
  normalizeLaboratoryName,
  setLaboratoryActive,
  subscribeToAslabLaboratories,
  updateLaboratory,
  validateLaboratoryInput,
} from '../services/laboratoryService';
import type { LaboratoryDoc, LaboratoryInput } from '../types/praktikum';

jest.mock('firebase/firestore', () => ({
  addDoc: jest.fn(),
  collection: jest.fn((_database: unknown, name: string) => ({ path: name })),
  doc: jest.fn((_database: unknown, ...segments: string[]) => ({ path: segments.join('/') })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn(),
  runTransaction: jest.fn(),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));

jest.mock('../lib/firebase', () => ({
  db: {},
}));

const validLaboratory: LaboratoryInput = {
  name: 'Laboratorium B',
  latitude: -7.0482469,
  longitude: 110.4407531,
  radius: 500,
  lantai: 2,
  courseIds: ['dasar-pemrograman'],
  gracePeriodMinutes: 0,
  createdAt: '2026-11-23T08:00:00.000Z',
  updatedAt: '2026-11-23T08:00:00.000Z',
};

function laboratoryDocument(
  overrides: Partial<LaboratoryDoc> = {},
  id = 'lab-b',
) {
  return {
    id,
    data: () => ({ ...validLaboratory, isActive: true, ...overrides }),
    exists: () => true,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('validateLaboratoryInput', () => {
  it('accepts a valid laboratory', () => {
    expect(() => validateLaboratoryInput(validLaboratory)).not.toThrow();
  });

  it('rejects an empty name', () => {
    expect(() => validateLaboratoryInput({ ...validLaboratory, name: '' })).toThrow(
      /Nama laboratorium/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, name: '   ' })).toThrow(
      /Nama laboratorium/i,
    );
  });

  it('rejects latitude outside -90..90', () => {
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, latitude: -90.0001 }),
    ).toThrow(/Latitude/i);
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, latitude: 90.0001 }),
    ).toThrow(/Latitude/i);
  });

  it('rejects longitude outside -180..180', () => {
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, longitude: -180.5 }),
    ).toThrow(/Longitude/i);
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, longitude: 180.5 }),
    ).toThrow(/Longitude/i);
  });

  it('rejects non numeric coordinates', () => {
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, latitude: Number.NaN }),
    ).toThrow(/Latitude/i);
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, longitude: Number.POSITIVE_INFINITY }),
    ).toThrow(/Longitude/i);
  });

  it('rejects radius outside 1..500', () => {
    expect(() => validateLaboratoryInput({ ...validLaboratory, radius: 0 })).toThrow(
      /Radius/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, radius: -10 })).toThrow(
      /Radius/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, radius: 501 })).toThrow(
      /Radius/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, radius: 700 })).toThrow(
      /Radius/i,
    );
  });

  it('rejects a fractional radius', () => {
    expect(() => validateLaboratoryInput({ ...validLaboratory, radius: 12.5 })).toThrow(
      /bulat/i,
    );
  });

  it('rejects lantai outside 1..6 or not an integer', () => {
    expect(() => validateLaboratoryInput({ ...validLaboratory, lantai: 0 })).toThrow(
      /Lantai/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, lantai: -1 })).toThrow(
      /Lantai/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, lantai: 7 })).toThrow(
      /Lantai/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, lantai: 9999 })).toThrow(
      /Lantai/i,
    );
    expect(() => validateLaboratoryInput({ ...validLaboratory, lantai: 2.5 })).toThrow(
      /bulat/i,
    );
  });

  it('rejects invalid timestamps', () => {
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, createdAt: 'bukan-tanggal' }),
    ).toThrow(/tanggal/i);
    expect(() =>
      validateLaboratoryInput({ ...validLaboratory, updatedAt: '' }),
    ).toThrow(/tanggal/i);
  });

  it('validates course ID shape locally and leaves catalog existence to the backend', () => {
    expect(() => validateLaboratoryInput({
      ...validLaboratory,
      courseIds: ['official-catalog-course-id'],
    })).not.toThrow();
    expect(() => validateLaboratoryInput({ ...validLaboratory, courseIds: [''] })).toThrow(/mata kuliah/i);
    expect(() => validateLaboratoryInput({
      ...validLaboratory,
      courseIds: ['official-catalog-course-id', 'official-catalog-course-id'],
    })).toThrow(/duplikasi/i);
  });
});

describe('normalizeLaboratoryName', () => {
  it('ignores case and surrounding whitespace', () => {
    expect(normalizeLaboratoryName('  Laboratorium B ')).toBe('laboratorium b');
    expect(normalizeLaboratoryName('LABORATORIUM  B')).toBe('laboratorium b');
  });
});

describe('createLaboratory', () => {
  it('rejects a duplicate normalized name before writing', async () => {
    (getDocs as jest.Mock).mockResolvedValue({ docs: [{ data: () => ({ name: 'LAB-B' }) }] });

    await expect(
      createLaboratory({ ...validLaboratory, name: '  Lab-B ' }),
    ).rejects.toThrow(/sudah dipakai/i);
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('writes a new Firestore document with normalized fields', async () => {
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    (addDoc as jest.Mock).mockResolvedValue({ id: 'lab-new' });

    await expect(
      createLaboratory({ ...validLaboratory, name: '  Laboratorium E  ' }),
    ).resolves.toMatchObject({ id: 'lab-new', name: 'Laboratorium E' });
    expect(addDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: 'Laboratorium E', isActive: true, courseIds: validLaboratory.courseIds,
    }));
  });
});

describe('updateLaboratory', () => {
  it('does not flag the laboratory being edited as a duplicate', async () => {
    (getDoc as jest.Mock).mockResolvedValue(laboratoryDocument());
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    (updateDoc as jest.Mock).mockResolvedValue(undefined);

    await expect(updateLaboratory('lab-b', validLaboratory)).resolves.toMatchObject({
      id: 'lab-b',
    });

    expect(updateDoc).toHaveBeenCalledWith(expect.objectContaining({ path: 'laboratories/lab-b' }), expect.objectContaining({ name: validLaboratory.name }));
  });

  it('reports a duplicate name rejected by the backend', async () => {
    (getDoc as jest.Mock).mockResolvedValue(laboratoryDocument());
    (getDocs as jest.Mock).mockResolvedValue({ docs: [{ id: 'lab-c', data: () => ({ name: 'LABORATORIUM C' }) }] });

    await expect(
      updateLaboratory('lab-b', { ...validLaboratory, name: 'laboratorium c' }),
    ).rejects.toThrow(/sudah dipakai/i);

    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('keeps the activation status when other fields are edited', async () => {
    (getDoc as jest.Mock).mockResolvedValue(
      laboratoryDocument({ isActive: false }),
    );
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    (updateDoc as jest.Mock).mockResolvedValue(undefined);

    await expect(updateLaboratory('lab-b', validLaboratory)).resolves.toMatchObject({
      id: 'lab-b',
      isActive: false,
    });
  });
});

describe('laboratory activation', () => {
  it('deactivates a laboratory without deleting it', async () => {
    (updateDoc as jest.Mock).mockResolvedValue(undefined);
    (getDoc as jest.Mock).mockResolvedValue(laboratoryDocument({ isActive: false }));

    await expect(setLaboratoryActive('lab-b', false)).resolves.toMatchObject({
      id: 'lab-b',
      isActive: false,
    });

    expect(updateDoc).toHaveBeenCalledWith(expect.objectContaining({ path: 'laboratories/lab-b' }), expect.objectContaining({ isActive: false }));
  });

  it('reactivates a previously deactivated laboratory', async () => {
    (updateDoc as jest.Mock).mockResolvedValue(undefined);
    (getDoc as jest.Mock).mockResolvedValue(laboratoryDocument({ isActive: true }));

    await expect(setLaboratoryActive('lab-b', true)).resolves.toMatchObject({
      id: 'lab-b',
      isActive: true,
    });
  });

  it('rejects toggling a laboratory that no longer exists', async () => {
    (updateDoc as jest.Mock).mockResolvedValue(undefined);
    (getDoc as jest.Mock).mockResolvedValue({ exists: () => false });
    await expect(setLaboratoryActive('lab-hilang', false)).rejects.toThrow(/tidak ditemukan/i);
  });

  it('treats a legacy document without isActive as active', async () => {
    (getDoc as jest.Mock).mockResolvedValue({
      id: 'lab-lama',
      data: () => ({ ...validLaboratory, isActive: false }),
      exists: () => true,
    });
    (updateDoc as jest.Mock).mockResolvedValue(undefined);

    await expect(setLaboratoryActive('lab-lama', false)).resolves.toMatchObject({
      id: 'lab-lama',
      isActive: false,
    });
  });
});

describe('Aslab laboratory scope subscription', () => {
  it('streams all Aslab-visible laboratories from Firestore and cleans up', () => {
    const unsubscribeListener = jest.fn();
    (onSnapshot as jest.Mock).mockImplementation((_reference: unknown, next: jest.Mock) => {
      next({ docs: [{
        id: 'lab-b',
        data: () => ({ ...validLaboratory, isActive: true }),
      }] });
      return unsubscribeListener;
    });

    const onData = jest.fn();
    const onError = jest.fn();
    const unsubscribe = subscribeToAslabLaboratories('aslab-1', onData, onError);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(onData).toHaveBeenCalledWith([expect.objectContaining({ id: 'lab-b' })]);
    expect(onError).not.toHaveBeenCalled();

    unsubscribe();
    expect(unsubscribeListener).toHaveBeenCalledTimes(1);
  });

  it('reports Firestore permission errors instead of emitting an empty scope', () => {
    const onData = jest.fn();
    const onError = jest.fn();
    (onSnapshot as jest.Mock).mockImplementation((_reference: unknown, _next: unknown, error: (cause: unknown) => void) => {
      error({ code: 'permission-denied' });
      return jest.fn();
    });
    subscribeToAslabLaboratories('aslab-1', onData, onError);
    expect(onData).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/izin/i));
  });
});
