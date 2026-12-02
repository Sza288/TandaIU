import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const describeWithEmulator = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

let environment: RulesTestEnvironment;

async function seedPaymentRulesFixture(): Promise<void> {
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    const now = Timestamp.now();
    const startsAt = Timestamp.fromMillis(Date.now() - 5 * 60_000);
    const endsAt = Timestamp.fromMillis(Date.now() + 55 * 60_000);

    await setDoc(doc(adminDb, 'courseCatalog/course-1'), {
      courseId: 'course-1',
      name: 'Struktur Data',
      semester: 1,
      semesterParity: 'ganjil',
    });
    await setDoc(doc(adminDb, 'courseCatalog/course-2'), {
      courseId: 'course-2',
      name: 'Basis Data',
      semester: 2,
      semesterParity: 'genap',
    });

    await setDoc(doc(adminDb, 'users/praktikan-1'), {
      role: 'praktikan',
      name: 'Praktikan Satu',
      email: 'p1@example.test',
      studentCode: '24060124120001',
      authProvider: 'password',
    });
    await setDoc(doc(adminDb, 'users/praktikan-2'), {
      role: 'praktikan',
      name: 'Praktikan Dua',
      email: 'p2@example.test',
      studentCode: '24060124120002',
      authProvider: 'password',
    });
    await setDoc(doc(adminDb, 'users/asprak-1'), {
      role: 'asprak',
      name: 'Asprak Satu',
      email: 'asprak1@example.test',
      authProvider: 'password',
    });
    await setDoc(doc(adminDb, 'users/asprak-2'), {
      role: 'asprak',
      name: 'Asprak Dua',
      email: 'asprak2@example.test',
      authProvider: 'password',
    });
    await setDoc(doc(adminDb, 'users/aslab-1'), {
      role: 'aslab',
      name: 'Aslab Satu',
      email: 'aslab1@example.test',
      authProvider: 'password',
    });
    await setDoc(doc(adminDb, 'attendances/session-1_praktikan-1'), {
      sessionId: 'session-1',
      praktikanId: 'praktikan-1',
      praktikanName: 'Praktikan Satu',
      attendedAt: now,
      status: 'hadir',
    });

    await setDoc(doc(adminDb, 'classes/class-1'), {
      courseId: 'course-1',
      className: 'A1',
      createdAt: '2026-01-01T00:00:00.000Z',
      semester: 1,
      semesterParity: 'ganjil',
      assistantUid: 'asprak-1',
    });
    await setDoc(doc(adminDb, 'classes/class-2'), {
      courseId: 'course-2',
      className: 'B2',
      createdAt: '2026-01-01T00:00:00.000Z',
      semester: 2,
      semesterParity: 'genap',
      assistantUid: 'asprak-2',
    });

    await setDoc(doc(adminDb, 'schedules/schedule-1'), {
      classId: 'class-1',
      courseId: 'course-1',
      dayOfWeek: 2,
      startTime: '08:00',
      endTime: '10:00',
      room: 'Lab A',
      semesterParity: 'ganjil',
      assistantUid: 'asprak-1',
    });
    await setDoc(doc(adminDb, 'schedules/schedule-2'), {
      classId: 'class-2',
      courseId: 'course-2',
      dayOfWeek: 3,
      startTime: '10:00',
      endTime: '12:00',
      room: 'Lab B',
      semesterParity: 'genap',
      assistantUid: 'asprak-2',
    });

    await setDoc(doc(adminDb, 'sessions/session-1'), {
      classId: 'class-1',
      scheduleId: 'schedule-1',
      courseId: 'course-1',
      practicumName: 'Struktur Data',
      className: 'A1',
      startsAt,
      endsAt,
      status: 'dibuka',
      lecturerId: 'dosen-1',
      lecturer: 'Dosen Satu',
      semester: 1,
      semesterParity: 'ganjil',
      assistantUid: 'asprak-1',
    });
    await setDoc(doc(adminDb, 'sessions/session-2'), {
      classId: 'class-2',
      scheduleId: 'schedule-2',
      courseId: 'course-2',
      practicumName: 'Basis Data',
      className: 'B2',
      startsAt,
      endsAt,
      status: 'dibuka',
      lecturerId: 'dosen-2',
      lecturer: 'Dosen Dua',
      semester: 2,
      semesterParity: 'genap',
      assistantUid: 'asprak-2',
    });

    await setDoc(doc(adminDb, 'permits/session-1_praktikan-1'), {
      sessionId: 'session-1',
      studentId: 'praktikan-1',
      studentName: 'Praktikan Satu',
      reason: 'Sakit demam sejak pagi',
      sentiment: 'netral',
      sentimentSource: 'fallback',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await setDoc(doc(adminDb, 'permits/session-2_praktikan-2'), {
      sessionId: 'session-2',
      studentId: 'praktikan-2',
      studentName: 'Praktikan Dua',
      reason: 'Acara keluarga mendadak',
      sentiment: 'netral',
      sentimentSource: 'fallback',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    await setDoc(doc(adminDb, 'asprakAssignments/lab-a_asprak-1'), {
      uid: 'asprak-1',
      laboratoryId: 'lab-a',
      classIds: ['class-1'],
      scheduleIds: ['schedule-1'],
      active: true,
    });
    await setDoc(doc(adminDb, 'asprakClassAccess/class-1_asprak-1'), {
      uid: 'asprak-1',
      classId: 'class-1',
      active: true,
    });
    await setDoc(doc(adminDb, 'asprakScheduleAccess/schedule-1_asprak-1'), {
      uid: 'asprak-1',
      scheduleId: 'schedule-1',
      active: true,
    });

    await setDoc(doc(adminDb, 'fines/session-1_praktikan-1'), {
      uid: 'praktikan-1',
      sessionId: 'session-1',
      attendanceId: 'session-1_praktikan-1',
      amount: 15000,
      currency: 'IDR',
      status: 'unpaid',
      createdAt: now,
    });
    await setDoc(doc(adminDb, 'payments/pay-1'), {
      fineId: 'session-1_praktikan-1',
      uid: 'praktikan-1',
      sessionId: 'session-1',
      gateway: 'midtrans',
      gatewayOrderId: 'TND-RULES-1',
      status: 'pending',
      amount: 15000,
      currency: 'IDR',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(adminDb, 'paymentLocks/session-1_praktikan-1'), {
      fineId: 'session-1_praktikan-1',
      uid: 'praktikan-1',
      activePaymentId: 'pay-1',
    });
    await setDoc(doc(adminDb, 'paymentAuditLogs/audit-1'), {
      paymentId: 'pay-1',
      fineId: 'session-1_praktikan-1',
      uid: 'praktikan-1',
      createdAt: now,
    });
  });
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  environment = await initializeTestEnvironment({
    projectId: 'demo-tandaiu-payment-rules',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

beforeEach(async () => {
  if (!environment) return;
  await environment.clearFirestore();
  await seedPaymentRulesFixture();
});

afterAll(async () => {
  await environment?.cleanup();
});

describeWithEmulator('Firestore Rules Sprint 4 PIC Olivia (fines, payments, asprak*)', () => {
  it('mengembalikan list kosong tanpa permission-denied saat collection fines dan payments belum memiliki dokumen', async () => {
    await environment.clearFirestore();
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/praktikan-empty'), {
        role: 'praktikan',
        name: 'Praktikan Baru',
        email: 'baru@example.test',
        authProvider: 'password',
      });
    });

    const praktikan = environment.authenticatedContext('praktikan-empty').firestore();
    const finesSnap = await getDocs(
      query(collection(praktikan, 'fines'), where('uid', '==', 'praktikan-empty')),
    );
    const paymentsSnap = await getDocs(
      query(collection(praktikan, 'payments'), where('uid', '==', 'praktikan-empty')),
    );
    expect(finesSnap.size).toBe(0);
    expect(paymentsSnap.size).toBe(0);
  });

  it('mengizinkan praktikan membaca fines dan payments miliknya saja serta menolak seluruh write client', async () => {
    const owner = environment.authenticatedContext('praktikan-1').firestore();
    const other = environment.authenticatedContext('praktikan-2').firestore();
    const asprakInScope = environment.authenticatedContext('asprak-1').firestore();
    const asprakOutOfScope = environment.authenticatedContext('asprak-2').firestore();
    const unauth = environment.unauthenticatedContext().firestore();

    // Pemilik boleh get dan list milik sendiri
    expect((await getDoc(doc(owner, 'fines/session-1_praktikan-1'))).exists()).toBe(true);
    expect((await getDoc(doc(owner, 'payments/pay-1'))).exists()).toBe(true);
    const fineList = await getDocs(
      query(collection(owner, 'fines'), where('uid', '==', 'praktikan-1')),
    );
    expect(fineList.size).toBe(1);
    const paymentList = await getDocs(
      query(collection(owner, 'payments'), where('uid', '==', 'praktikan-1')),
    );
    expect(paymentList.size).toBe(1);

    // Pengguna lain, asprak luar scope (untuk fines), asprak dalam scope (untuk payments), dan unauthenticated ditolak
    await expect(getDoc(doc(other, 'fines/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(other, 'payments/pay-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprakOutOfScope, 'fines/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprakInScope, 'payments/pay-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(unauth, 'payments/pay-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    // Client tidak bisa create, update, maupun delete fines dan payments
    await expect(updateDoc(doc(owner, 'fines/session-1_praktikan-1'), { status: 'paid' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(updateDoc(doc(owner, 'fines/session-1_praktikan-1'), { amount: 1 })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(deleteDoc(doc(owner, 'fines/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(updateDoc(doc(owner, 'payments/pay-1'), { status: 'success' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(setDoc(doc(owner, 'payments/pay-forged'), {
      uid: 'praktikan-1',
      status: 'success',
      amount: 15000,
      currency: 'IDR',
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(doc(owner, 'payments/pay-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('menolak seluruh akses client pada koleksi internal paymentLocks dan paymentAuditLogs', async () => {
    const owner = environment.authenticatedContext('praktikan-1').firestore();
    const asprak = environment.authenticatedContext('asprak-1').firestore();

    await expect(getDoc(doc(owner, 'paymentLocks/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(deleteDoc(doc(owner, 'paymentLocks/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak, 'paymentAuditLogs/audit-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(setDoc(doc(owner, 'paymentAuditLogs/audit-forged'), {
      paymentId: 'pay-1',
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('membatasi akses Asprak pada assignment, kelas, jadwal, sesi, dan izin sesuai scope serta menolak write access index', async () => {
    const asprak1 = environment.authenticatedContext('asprak-1').firestore();
    const asprak2 = environment.authenticatedContext('asprak-2').firestore();

    // Asprak-1 boleh membaca assignment & index miliknya
    expect((await getDoc(doc(asprak1, 'asprakAssignments/lab-a_asprak-1'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak1, 'asprakClassAccess/class-1_asprak-1'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak1, 'asprakScheduleAccess/schedule-1_asprak-1'))).exists()).toBe(true);

    // Asprak-1 boleh membaca class-1, schedule-1, session-1, dan permit session-1
    expect((await getDoc(doc(asprak1, 'classes/class-1'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak1, 'schedules/schedule-1'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak1, 'sessions/session-1'))).exists()).toBe(true);
    expect((await getDoc(doc(asprak1, 'permits/session-1_praktikan-1'))).exists()).toBe(true);

    // Asprak-1 ditolak membaca scope di luar assignment
    await expect(getDoc(doc(asprak1, 'classes/class-2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak1, 'schedules/schedule-2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak1, 'sessions/session-2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak1, 'permits/session-2_praktikan-2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    // Asprak-2 ditolak membaca assignment Asprak-1
    await expect(getDoc(doc(asprak2, 'asprakAssignments/lab-a_asprak-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    // Client tidak boleh menulis ke koleksi assignment/access
    await expect(setDoc(doc(asprak1, 'asprakClassAccess/class-2_asprak-1'), {
      uid: 'asprak-1',
      classId: 'class-2',
      active: true,
    })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(asprak1, 'asprakScheduleAccess/schedule-2_asprak-1'), {
      uid: 'asprak-1',
      scheduleId: 'schedule-2',
      active: true,
    })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('mengizinkan Aslab membaca fines, payments, paymentAuditLogs, dan attendances secara read-only serta menolak semua write', async () => {
    const aslab = environment.authenticatedContext('aslab-1').firestore();

    // Aslab boleh membaca untuk laporan, statistik, rekap kehadiran, dan audit log
    expect((await getDoc(doc(aslab, 'fines/session-1_praktikan-1'))).exists()).toBe(true);
    expect((await getDocs(collection(aslab, 'fines'))).size).toBe(1);
    expect((await getDoc(doc(aslab, 'payments/pay-1'))).exists()).toBe(true);
    expect((await getDocs(collection(aslab, 'payments'))).size).toBe(1);
    expect((await getDoc(doc(aslab, 'paymentAuditLogs/audit-1'))).exists()).toBe(true);
    expect((await getDocs(collection(aslab, 'paymentAuditLogs'))).size).toBe(1);
    expect((await getDocs(collection(aslab, 'attendances'))).size).toBe(1);

    // Aslab dilarang membaca paymentLocks maupun mengubah status denda/payment/audit
    await expect(getDoc(doc(aslab, 'paymentLocks/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(updateDoc(doc(aslab, 'fines/session-1_praktikan-1'), { status: 'paid' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(updateDoc(doc(aslab, 'payments/pay-1'), { status: 'success' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(setDoc(doc(aslab, 'paymentAuditLogs/audit-forged'), { action: 'forged' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(deleteDoc(doc(aslab, 'paymentAuditLogs/audit-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('S4-UI-18 & S4-SRS-27: mengizinkan Asprak membaca fines sesi dalam scope (read-only), menolak fines luar scope, semua write, payments, paymentAuditLogs, dan paymentLocks', async () => {
    await environment.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'fines/session-2_praktikan-2'), {
        uid: 'praktikan-2',
        sessionId: 'session-2',
        attendanceId: 'session-2_praktikan-2',
        amount: 20000,
        currency: 'IDR',
        status: 'unpaid',
        createdAt: Timestamp.now(),
      });
    });

    const asprak1 = environment.authenticatedContext('asprak-1').firestore();

    // Asprak-1 boleh membaca denda sesi dalam kewenangannya (session-1) secara read-only
    expect((await getDoc(doc(asprak1, 'fines/session-1_praktikan-1'))).exists()).toBe(true);
    const scopedFines = await getDocs(
      query(collection(asprak1, 'fines'), where('sessionId', '==', 'session-1')),
    );
    expect(scopedFines.size).toBe(1);

    // Asprak-1 DITOLAK membaca denda sesi di luar kewenangannya (session-2) dan list global
    await expect(getDoc(doc(asprak1, 'fines/session-2_praktikan-2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDocs(collection(asprak1, 'fines'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    // Asprak-1 DITOLAK membuat/mengubah/menghapus fines
    await expect(updateDoc(doc(asprak1, 'fines/session-1_praktikan-1'), { status: 'paid' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(deleteDoc(doc(asprak1, 'fines/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });

    // Asprak-1 DITOLAK membaca/menulis payments, paymentAuditLogs, dan paymentLocks
    await expect(getDoc(doc(asprak1, 'payments/pay-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      getDocs(query(collection(asprak1, 'payments'), where('sessionId', '==', 'session-1'))),
    ).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak1, 'paymentAuditLogs/audit-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDoc(doc(asprak1, 'paymentLocks/session-1_praktikan-1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
