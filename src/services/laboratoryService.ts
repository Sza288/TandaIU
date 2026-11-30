import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';

import {
  COLLECTIONS,
  LABORATORY_LIMITS,
  type LaboratoryDoc,
  type LaboratoryInput,
} from '../types/praktikum';

import { normalizeLaboratoryName } from '../utils/laboratory';

export { normalizeLaboratoryName } from '../utils/laboratory';

function requireNonEmpty(value: string, label: string): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} wajib diisi.`);
  }
}

function requireLatitude(value: number): void {
  if (!Number.isFinite(value)) {
    throw new Error('Latitude harus berupa angka.');
  }
  if (value < LABORATORY_LIMITS.minLatitude || value > LABORATORY_LIMITS.maxLatitude) {
    throw new Error(
      `Latitude harus berada antara ${LABORATORY_LIMITS.minLatitude} sampai ${LABORATORY_LIMITS.maxLatitude}.`,
    );
  }
}

function requireLongitude(value: number): void {
  if (!Number.isFinite(value)) {
    throw new Error('Longitude harus berupa angka.');
  }
  if (value < LABORATORY_LIMITS.minLongitude || value > LABORATORY_LIMITS.maxLongitude) {
    throw new Error(
      `Longitude harus berada antara ${LABORATORY_LIMITS.minLongitude} sampai ${LABORATORY_LIMITS.maxLongitude}.`,
    );
  }
}

function requireRadius(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Radius harus berupa angka bulat dalam satuan meter.');
  }
  if (value < LABORATORY_LIMITS.minRadius || value > LABORATORY_LIMITS.maxRadius) {
    throw new Error(
      `Radius harus berada antara ${LABORATORY_LIMITS.minRadius} sampai ${LABORATORY_LIMITS.maxRadius} meter.`,
    );
  }
}

function requireLantai(value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error('Lantai harus berupa angka bulat.');
  }
  if (value < LABORATORY_LIMITS.minLantai || value > LABORATORY_LIMITS.maxLantai) {
    throw new Error(
      `Lantai harus berada antara ${LABORATORY_LIMITS.minLantai} sampai ${LABORATORY_LIMITS.maxLantai}.`,
    );
  }
}

function requireIsoDate(value: string, label: string): void {
  requireNonEmpty(value, label);
  if (Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} harus berupa tanggal yang valid.`);
  }
}

export function validateLaboratoryInput(input: LaboratoryInput): void {
  requireNonEmpty(input.name, 'Nama laboratorium');
  requireLatitude(input.latitude);
  requireLongitude(input.longitude);
  requireRadius(input.radius);
  requireLantai(input.lantai);
  requireIsoDate(input.createdAt, 'Tanggal dibuat');
  requireIsoDate(input.updatedAt, 'Tanggal diperbarui');
  if (!Array.isArray(input.courseIds)
    || input.courseIds.length === 0
    || input.courseIds.some((courseId) => typeof courseId !== 'string' || !courseId.trim())
    || new Set(input.courseIds).size !== input.courseIds.length) {
    throw new Error('Pilih setidaknya satu mata kuliah tanpa duplikasi.');
  }
  if (!Number.isSafeInteger(input.gracePeriodMinutes) || input.gracePeriodMinutes < 0) {
    throw new Error('Grace period harus berupa bilangan bulat nol atau lebih.');
  }
}

type FirestoreErrorLike = {
  code?: unknown;
  message?: unknown;
};

function mapFirestoreError(error: unknown): Error {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as FirestoreErrorLike).code)
      : '';

  if (code.includes('permission-denied')) {
    return Object.assign(new Error('Anda tidak memiliki izin untuk melakukan aksi ini'), { code });
  }
  if (code.includes('unavailable')) {
    return Object.assign(new Error('Koneksi bermasalah, coba lagi'), { code });
  }
  if (code.includes('already-exists')) {
    return Object.assign(new Error('Nama laboratorium sudah dipakai.'), { code });
  }
  if (error instanceof Error && error.message) {
    return new Error(error.message);
  }
  return new Error('Terjadi kesalahan saat menghubungi server. Silakan coba lagi.');
}

async function runFirestore<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw mapFirestoreError(error);
  }
}

export async function createLaboratory(
  input: LaboratoryInput,
): Promise<LaboratoryDoc> {
  validateLaboratoryInput(input);
  const payload: Omit<LaboratoryDoc, 'id'> = {
    ...input,
    name: input.name.trim(),
    isActive: true,
  };
  return runFirestore(async () => {
    const existing = await getDocs(collection(db, COLLECTIONS.laboratories));
    const normalizedName = normalizeLaboratoryName(payload.name);
    if (existing.docs.some((item) =>
      typeof item.data().name === 'string'
      && normalizeLaboratoryName(item.data().name) === normalizedName)) {
      throw Object.assign(new Error('Nama laboratorium sudah dipakai.'), { code: 'already-exists' });
    }
    const reference = await addDoc(collection(db, COLLECTIONS.laboratories), payload);
    return { id: reference.id, ...payload };
  });
}

export async function updateLaboratory(
  id: string,
  input: LaboratoryInput,
): Promise<LaboratoryDoc> {
  validateLaboratoryInput(input);
  const payload: LaboratoryInput = {
    ...input,
    name: input.name.trim(),
  };
  return runFirestore(async () => {
    const current = await getLaboratoryByIdUnsafe(id);
    if (!current) throw new Error('Laboratorium tidak ditemukan.');
    if (current.createdAt !== payload.createdAt) {
      throw new Error('Data laboratorium berubah. Muat ulang sebelum menyimpan.');
    }
    const existing = await getDocs(collection(db, COLLECTIONS.laboratories));
    const normalizedName = normalizeLaboratoryName(payload.name);
    if (existing.docs.some((item) => item.id !== id
      && typeof item.data().name === 'string'
      && normalizeLaboratoryName(item.data().name) === normalizedName)) {
      throw Object.assign(new Error('Nama laboratorium sudah dipakai.'), { code: 'already-exists' });
    }
    await updateDoc(doc(db, COLLECTIONS.laboratories, id), {
      ...payload,
      isActive: current.isActive,
    });
    return { ...current, ...payload };
  });
}

/**
 * Dokumen laboratorium yang dibuat sebelum ada konsep status tidak memiliki
 * `isActive`. Dokumen seperti itu diperlakukan sebagai aktif agar tidak hilang
 * dari daftar dan tetap dapat dipilih untuk sesi.
 */
function toLaboratoryDoc(
  id: string,
  data: Omit<LaboratoryDoc, 'id'>,
): LaboratoryDoc {
  const rawCourseIds: unknown = data.courseIds;
  const rawGracePeriodMinutes: unknown = data.gracePeriodMinutes;
  if (rawCourseIds !== undefined
    && (!Array.isArray(rawCourseIds)
      || rawCourseIds.some((courseId) => typeof courseId !== 'string'))) {
    throw new Error('Relasi mata kuliah laboratorium perlu diperiksa.');
  }
  if (rawGracePeriodMinutes !== undefined
    && (typeof rawGracePeriodMinutes !== 'number'
      || !Number.isSafeInteger(rawGracePeriodMinutes)
      || rawGracePeriodMinutes < 0)) {
    throw new Error('Grace period laboratorium tidak valid.');
  }
  return {
    ...data,
    id,
    isActive: data.isActive !== false,
    courseIds: rawCourseIds ?? [],
    gracePeriodMinutes: rawGracePeriodMinutes ?? 0,
  };
}

async function getLaboratoryByIdUnsafe(id: string): Promise<LaboratoryDoc | null> {
  const snapshot = await getDoc(doc(db, COLLECTIONS.laboratories, id));
  if (!snapshot.exists()) {
    return null;
  }
  return toLaboratoryDoc(snapshot.id, snapshot.data() as Omit<LaboratoryDoc, 'id'>);
}

async function getAllLaboratoriesUnsafe(): Promise<LaboratoryDoc[]> {
  const snapshot = await getDocs(collection(db, COLLECTIONS.laboratories));
  return snapshot.docs
    .map((document) => toLaboratoryDoc(
      document.id,
      document.data() as Omit<LaboratoryDoc, 'id'>,
    ))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getLaboratoryById(id: string): Promise<LaboratoryDoc | null> {
  return runFirestore(async () => getLaboratoryByIdUnsafe(id));
}

export async function getAllLaboratories(): Promise<LaboratoryDoc[]> {
  return runFirestore(async () => getAllLaboratoriesUnsafe());
}

export async function setLaboratoryActive(
  id: string,
  isActive: boolean,
): Promise<LaboratoryDoc> {
  return runFirestore(async () => {
    await updateDoc(doc(db, COLLECTIONS.laboratories, id), {
      isActive,
      updatedAt: new Date().toISOString(),
    });
    const current = await getLaboratoryByIdUnsafe(id);
    if (!current) throw new Error('Laboratorium tidak ditemukan setelah status diperbarui.');
    return current;
  });
}

export async function deleteLaboratory(id: string): Promise<void> {
  await setLaboratoryActive(id, false);
}

export async function addLaboratoryCourse(
  laboratoryId: string,
  courseId: string,
): Promise<void> {
  const trimmedCourseId = courseId.trim();
  if (!trimmedCourseId) throw new Error('Pilih mata kuliah yang valid.');
  await runFirestore(async () => runTransaction(db, async (transaction) => {
    const laboratoryRef = doc(db, COLLECTIONS.laboratories, laboratoryId);
    const courseRef = doc(db, 'courseCatalog', trimmedCourseId);
    const [laboratory, course] = await Promise.all([
      transaction.get(laboratoryRef),
      transaction.get(courseRef),
    ]);
    if (!laboratory.exists()) throw new Error('Laboratorium tidak ditemukan.');
    if (!course.exists()) throw new Error('Mata kuliah tidak ditemukan di katalog.');
    const courseIds = laboratory.data().courseIds;
    if (courseIds !== undefined && (!Array.isArray(courseIds)
      || courseIds.some((item) => typeof item !== 'string'))) {
      throw new Error('Relasi mata kuliah laboratorium perlu diperiksa.');
    }
    transaction.update(laboratoryRef, {
      courseIds: [...new Set([...(courseIds ?? []), trimmedCourseId])],
      updatedAt: new Date().toISOString(),
    });
  }));
}

export function subscribeToAslabLaboratories(
  _uid: string,
  onData: (laboratories: LaboratoryDoc[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, COLLECTIONS.laboratories),
    (snapshot) => {
      try {
        onData(snapshot.docs
          .map((item) => toLaboratoryDoc(
            item.id,
            item.data() as Omit<LaboratoryDoc, 'id'>,
          ))
          .sort((a, b) => a.name.localeCompare(b.name)));
      } catch (error) {
        onError(mapFirestoreError(error).message);
      }
    },
    (error) => onError(mapFirestoreError(error).message),
  );
}
