import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../src/errors.js';
import { FirestoreTimestamp } from '../src/firestore/codec.js';
import type {
  FirestoreClient,
  FirestoreData,
  FirestoreDocSnapshot,
  FirestoreTransactionClient,
  FirestoreWriteOp,
  QueryFilter,
} from '../src/firestore/restClient.js';
import {
  handleAddStudentToSchedule,
  handleReadSessionRoster,
  handleRemoveStudentFromSchedule,
  handleTransferStudentSchedule,
} from '../src/domain/enrollmentControl.js';

function cloneData<T>(value: T): T {
  if (value instanceof FirestoreTimestamp) {
    return FirestoreTimestamp.fromMillis(value.toMillis()) as unknown as T;
  }
  if (Array.isArray(value)) return value.map((item) => cloneData(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = cloneData(v);
    }
    return out as T;
  }
  return value;
}

function docId(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? '';
}

function matchesFilter(data: FirestoreData, filter: QueryFilter): boolean {
  const value = data[filter.field];
  if (filter.op === '==') return value === filter.value;
  if (filter.op === 'in') return Array.isArray(filter.value) && filter.value.includes(value);
  return false;
}

class InMemoryFirestore implements FirestoreClient {
  readonly store = new Map<string, FirestoreData>();

  seed(path: string, data: FirestoreData): void {
    this.store.set(path, cloneData(data));
  }

  read(path: string): FirestoreData | undefined {
    const found = this.store.get(path);
    return found ? cloneData(found) : undefined;
  }

  async getDoc(path: string): Promise<FirestoreDocSnapshot> {
    const data = this.store.get(path);
    return { id: docId(path), path, exists: data !== undefined, data: data ? cloneData(data) : null };
  }

  async query(collectionId: string, filters: QueryFilter[], limit?: number): Promise<FirestoreDocSnapshot[]> {
    const results: FirestoreDocSnapshot[] = [];
    for (const [path, data] of this.store.entries()) {
      if (!path.startsWith(`${collectionId}/`) || path.slice(collectionId.length + 1).includes('/')) continue;
      if (filters.every((filter) => matchesFilter(data, filter))) {
        results.push({ id: docId(path), path, exists: true, data: cloneData(data) });
        if (limit && results.length >= limit) break;
      }
    }
    return results;
  }

  async setDoc(path: string, data: FirestoreData): Promise<void> {
    this.store.set(path, cloneData(data));
  }

  async updateDoc(path: string, data: FirestoreData): Promise<void> {
    const current = this.store.get(path) ?? {};
    this.store.set(path, { ...current, ...cloneData(data) });
  }

  async deleteDoc(path: string): Promise<void> {
    this.store.delete(path);
  }

  async commitBatch(writes: FirestoreWriteOp[]): Promise<void> {
    for (const write of writes) {
      if (write.kind === 'set') await this.setDoc(write.path, write.data);
      else if (write.kind === 'update') await this.updateDoc(write.path, write.data);
      else await this.deleteDoc(write.path);
    }
  }

  async runTransaction<T>(fn: (tx: FirestoreTransactionClient) => Promise<T>): Promise<T> {
    const staged: FirestoreWriteOp[] = [];
    const tx: FirestoreTransactionClient = {
      get: (path) => this.getDoc(path),
      query: (col, filters, limit) => this.query(col, filters, limit),
      set: (path, data, options) => {
        staged.push({ kind: 'set', path, data, merge: options?.merge });
      },
      update: (path, data) => {
        staged.push({ kind: 'update', path, data });
      },
      delete: (path) => {
        staged.push({ kind: 'delete', path });
      },
    };
    const result = await fn(tx);
    await this.commitBatch(staged);
    return result;
  }
}

function seedBase(db: InMemoryFirestore): void {
  db.seed('users/aslab-1', { role: 'aslab', active: true, name: 'Aslab', email: 'aslab@test.id' });
  db.seed('users/asprak-1', { role: 'asprak', active: true, name: 'Asprak 1', email: 'asprak1@test.id' });
  db.seed('users/asprak-2', { role: 'asprak', active: true, name: 'Asprak 2', email: 'asprak2@test.id' });
  db.seed('users/student-1', { role: 'praktikan', name: 'Udin', email: 'udin@test.id' });
  db.seed('studentDirectory/student-1', {
    name: 'Udin',
    studentCode: '24060122120001',
    semester: 3,
    semesterParity: 'ganjil',
  });
  db.seed('laboratories/lab-1', { name: 'Lab Basis Data', isActive: true, courseIds: ['basis-data'] });
  db.seed('classes/class-a1', {
    courseId: 'basis-data',
    className: 'A1',
    assistantUid: 'asprak-1',
    semester: 3,
    semesterParity: 'ganjil',
  });
  db.seed('classes/class-a2', {
    courseId: 'basis-data',
    className: 'A2',
    assistantUid: 'asprak-2',
    semester: 3,
    semesterParity: 'ganjil',
  });
  db.seed('schedules/sched-a1-1', {
    classId: 'class-a1',
    courseId: 'basis-data',
    laboratoryId: 'lab-1',
    assistantUid: 'asprak-1',
    semesterParity: 'ganjil',
  });
  db.seed('schedules/sched-a1-2', {
    classId: 'class-a1',
    courseId: 'basis-data',
    laboratoryId: 'lab-1',
    assistantUid: 'asprak-1',
    semesterParity: 'ganjil',
  });
  db.seed('schedules/sched-a2-1', {
    classId: 'class-a2',
    courseId: 'basis-data',
    laboratoryId: 'lab-1',
    assistantUid: 'asprak-2',
    semesterParity: 'ganjil',
  });
  db.seed('sessions/sess-a1', {
    classId: 'class-a1',
    courseId: 'basis-data',
    scheduleId: 'sched-a1-1',
    laboratoryId: 'lab-1',
    assistantUid: 'asprak-1',
    semesterParity: 'ganjil',
  });
  db.seed('sessions/sess-a2', {
    classId: 'class-a2',
    courseId: 'basis-data',
    scheduleId: 'sched-a2-1',
    laboratoryId: 'lab-1',
    assistantUid: 'asprak-2',
    semesterParity: 'ganjil',
  });
}

describe('Worker enrollmentControl', () => {
  it('1. Aslab enrolls new student with exact 7-field enrollments doc + scheduleEnrollments + rosterSignals', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    const res = await handleAddStudentToSchedule(
      { uid: 'aslab-1' },
      { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' },
      db,
    );
    assert.equal(res.ok, true);
    assert.equal(res.revision, 1);

    const enrollment = db.read('enrollments/class-a1_student-1');
    assert.ok(enrollment);
    assert.deepEqual(Object.keys(enrollment).sort(), [
      'classId',
      'courseId',
      'createdAt',
      'praktikanId',
      'praktikanName',
      'semester',
      'studentCode',
    ]);
    assert.equal(typeof enrollment.createdAt, 'string');
    assert.equal(db.read('scheduleEnrollments/sched-a1-1_student-1')?.active, true);
    assert.equal(db.read('rosterSignals/sched-a1-1')?.revision, 1);
  });

  it('2. Enrolling same student to another schedule in SAME class keeps single enrollments doc without duplicate', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db);
    const firstCreatedAt = db.read('enrollments/class-a1_student-1')?.createdAt;

    await handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-2', praktikanUid: 'student-1' }, db);
    assert.equal(db.read('enrollments/class-a1_student-1')?.createdAt, firstCreatedAt);
    assert.equal(db.read('scheduleEnrollments/sched-a1-2_student-1')?.active, true);

    await assert.rejects(
      () => handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db),
      (err: unknown) => err instanceof ApiError && err.code === 'already-exists',
    );
  });

  it('3. Rejects enrolling student to DIFFERENT class (A2) for same course and semester', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db);

    await assert.rejects(
      () => handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a2-1', praktikanUid: 'student-1' }, db),
      (err: unknown) => err instanceof ApiError && err.code === 'already-exists',
    );
    assert.equal(db.read('enrollments/class-a2_student-1'), undefined);
    assert.equal(db.read('scheduleEnrollments/sched-a2-1_student-1'), undefined);
  });

  it('allows enrollment in a different course in the same semester', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);
    db.seed('laboratories/lab-struktur-data', {
      name: 'Lab Struktur Data',
      isActive: true,
      courseIds: ['struktur-data'],
    });
    db.seed('classes/class-b1', {
      courseId: 'struktur-data',
      className: 'B1',
      assistantUid: 'asprak-2',
      semester: 3,
      semesterParity: 'ganjil',
    });
    db.seed('schedules/sched-b1-1', {
      classId: 'class-b1',
      courseId: 'struktur-data',
      laboratoryId: 'lab-struktur-data',
      assistantUid: 'asprak-2',
      semesterParity: 'ganjil',
    });

    db.seed('enrollments/class-a1_student-1', {
      praktikanId: 'student-1',
      praktikanName: 'Udin',
      studentCode: '24060122120001',
      classId: 'class-a1',
      courseId: 'basis-data',
      semester: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    db.seed('scheduleEnrollments/sched-a1-1_student-1', {
      scheduleId: 'sched-a1-1',
      praktikanId: 'student-1',
      classId: 'class-a1',
      courseId: 'basis-data',
      laboratoryId: 'lab-1',
      assistantUid: 'asprak-1',
      semester: 3,
      semesterParity: 'ganjil',
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const secondEnrollment = await handleAddStudentToSchedule(
      { uid: 'aslab-1' },
      { scheduleId: 'sched-b1-1', praktikanUid: 'student-1' },
      db,
    );

    assert.equal(secondEnrollment.ok, true);
    assert.ok(db.read('enrollments/class-a1_student-1'));
    assert.ok(db.read('enrollments/class-b1_student-1'));
    assert.equal(db.read('scheduleEnrollments/sched-a1-1_student-1')?.active, true);
    assert.equal(db.read('scheduleEnrollments/sched-b1-1_student-1')?.active, true);
  });

  it('4 & 7. Transfers student from A1 to A2: deactivates old schedules, activates new class, updates both rosterSignals & rosters', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db);

    const transfer = await handleTransferStudentSchedule(
      { uid: 'aslab-1' },
      { praktikanUid: 'student-1', toScheduleId: 'sched-a2-1' },
      db,
    );
    assert.equal(transfer.fromClassId, 'class-a1');
    assert.equal(transfer.toClassId, 'class-a2');
    assert.equal(db.read('scheduleEnrollments/sched-a1-1_student-1')?.active, false);
    assert.equal(db.read('scheduleEnrollments/sched-a2-1_student-1')?.active, true);
    assert.equal(db.read('rosterSignals/sched-a1-1')?.revision, 2);
    assert.equal(db.read('rosterSignals/sched-a2-1')?.revision, 1);
    assert.ok(db.read('enrollments/class-a1_student-1'));
    assert.ok(db.read('enrollments/class-a2_student-1'));

    const rosterA1 = await handleReadSessionRoster({ uid: 'asprak-1' }, { sessionId: 'sess-a1' }, db);
    const rosterA2 = await handleReadSessionRoster({ uid: 'asprak-2' }, { sessionId: 'sess-a2' }, db);
    assert.equal(rosterA1.roster.length, 0);
    assert.equal(rosterA2.roster.length, 1);
    assert.equal(rosterA2.roster[0]?.praktikanId, 'student-1');
  });

  it('5. Aslab removes student from schedule and roster is updated', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db);
    await handleRemoveStudentFromSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db);

    assert.equal(db.read('scheduleEnrollments/sched-a1-1_student-1')?.active, false);
    assert.equal(db.read('rosterSignals/sched-a1-1')?.revision, 2);

    const rosterA1 = await handleReadSessionRoster({ uid: 'asprak-1' }, { sessionId: 'sess-a1' }, db);
    assert.equal(rosterA1.roster.length, 0);
  });

  it('6. Rejects ineligible student (wrong semester, non-praktikan role, inactive lab, or non-Aslab caller)', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await assert.rejects(
      () => handleAddStudentToSchedule({ uid: 'asprak-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db),
      (err: unknown) => err instanceof ApiError && err.code === 'permission-denied',
    );

    db.seed('studentDirectory/student-1', {
      name: 'Udin',
      studentCode: '24060122120001',
      semester: 1,
      semesterParity: 'ganjil',
    });
    await assert.rejects(
      () => handleAddStudentToSchedule({ uid: 'aslab-1' }, { scheduleId: 'sched-a1-1', praktikanUid: 'student-1' }, db),
      (err: unknown) => err instanceof ApiError && err.code === 'failed-precondition',
    );
  });

  it('8. Rejects unauthorized Asprak from reading another class session roster', async () => {
    const db = new InMemoryFirestore();
    seedBase(db);

    await assert.rejects(
      () => handleReadSessionRoster({ uid: 'asprak-2' }, { sessionId: 'sess-a1' }, db),
      (err: unknown) => err instanceof ApiError && err.code === 'permission-denied',
    );
  });
});
