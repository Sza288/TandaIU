/**
 * Seed script IDEMPOTEN khusus Firebase Emulator lokal (`demo-tandaiu-rules`)
 * untuk membuat 5 kondisi dummy denda + 4 dokumen pembayaran + 4 audit log
 * pada akun Praktikan yang sudah ada di Firebase Auth Emulator.
 *
 * ATURAN KEAMANAN:
 * - Diblokir total bila tidak menunjuk ke Emulator lokal (`127.0.0.1:8080`,
 *   `127.0.0.1:9099`, project `demo-tandaiu-rules`).
 * - Tidak pernah menyentuh Firebase Production maupun Midtrans Production.
 * - Tidak menimpa data akun pengguna (`users/*`) maupun dokumen non-dummy.
 * - Hanya mengelola dokumen berawalan `emu-dummy-*` dengan penanda
 *   `isTestData: true` dan `testSeedTag: 'tandaiu-dummy-fines-v1'`.
 * - Aman dijalankan berkali-kali (idempoten, tanpa duplikasi).
 */
const { join } = require('node:path');
const { createRequire } = require('node:module');

const EXPECTED_PROJECT_ID = 'demo-tandaiu-rules';
const EXPECTED_FIRESTORE_HOST = '127.0.0.1:8080';
const EXPECTED_AUTH_HOST = '127.0.0.1:9099';
const TEST_SEED_TAG = 'tandaiu-dummy-fines-v1';

const TARGET_PRAKTIKAN_EMAIL = process.env.SEED_PRAKTIKAN_EMAIL || 'fajar.nugroho@tandaiu.com';
const FALLBACK_CLASS_ID = '3BBLSpSLRygU5QT0pJFI';
const FALLBACK_COURSE_ID = 'pemrograman-berorientasi-objek';
const FALLBACK_ASISTEN_UID = 'cMLGs9oTIqfscanTdxFkns4qZrI3';
const FALLBACK_LAB_ID = 'lab-pbo-1';

function assertEmulatorOnly() {
  const projectId = process.env.GCLOUD_PROJECT || process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '';
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || '';
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';

  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Seed ditolak: GCLOUD_PROJECT wajib ${EXPECTED_PROJECT_ID} (saat ini: "${projectId || 'kosong'}").`,
    );
  }
  if (firestoreHost !== EXPECTED_FIRESTORE_HOST) {
    throw new Error(
      `Seed ditolak: FIRESTORE_EMULATOR_HOST wajib ${EXPECTED_FIRESTORE_HOST} (saat ini: "${firestoreHost || 'kosong'}").`,
    );
  }
  if (authHost !== EXPECTED_AUTH_HOST) {
    throw new Error(
      `Seed ditolak: FIREBASE_AUTH_EMULATOR_HOST wajib ${EXPECTED_AUTH_HOST} (saat ini: "${authHost || 'kosong'}").`,
    );
  }
}

function buildDummyBundle({ uid, classId, courseId, className, practicumName, assistantUid, laboratoryId, Timestamp }) {
  const mkTs = (iso) => Timestamp.fromDate(new Date(iso));

  const sessions = [
    {
      id: 'emu-dummy-s1',
      startsAt: '2026-11-03T03:10:00.000Z',
      endsAt: '2026-11-03T05:10:00.000Z',
    },
    {
      id: 'emu-dummy-s2',
      startsAt: '2026-11-10T03:10:00.000Z',
      endsAt: '2026-11-10T05:10:00.000Z',
    },
    {
      id: 'emu-dummy-s3',
      startsAt: '2026-11-17T03:10:00.000Z',
      endsAt: '2026-11-17T05:10:00.000Z',
    },
    {
      id: 'emu-dummy-s4',
      startsAt: '2026-11-24T03:10:00.000Z',
      endsAt: '2026-11-24T05:10:00.000Z',
    },
    {
      id: 'emu-dummy-s5',
      startsAt: '2026-12-01T03:10:00.000Z',
      endsAt: '2026-12-01T05:10:00.000Z',
    },
  ].map((s) => ({
    path: `sessions/${s.id}`,
    data: {
      assistantUid,
      classId,
      className,
      courseId,
      laboratoryId,
      practicumName,
      lecturer: 'Beta Noranita, S.Si., M.Kom.',
      lecturerId: 'dosen-beta-noranita',
      semester: 4,
      semesterParity: 'genap',
      status: 'ditutup',
      startsAt: mkTs(s.startsAt),
      endsAt: mkTs(s.endsAt),
      isTestData: true,
      testSeedTag: TEST_SEED_TAG,
    },
  }));

  const fine1Id = `emu-dummy-s1_${uid}`;
  const fine2Id = `emu-dummy-s2_${uid}`;
  const fine3Id = `emu-dummy-s3_${uid}`;
  const fine4Id = `emu-dummy-s4_${uid}`;
  const fine5Id = `emu-dummy-s5_${uid}`;

  const payPendingId = 'emu-dummy-pay-pending';
  const paySettlementId = 'emu-dummy-pay-settlement';
  const payFailedId = 'emu-dummy-pay-failed';
  const payExpiredId = 'emu-dummy-pay-expired';

  const fines = [
    // 1. Denda belum dibayar dan belum memiliki transaksi
    {
      path: `fines/${fine1Id}`,
      data: {
        uid,
        sessionId: 'emu-dummy-s1',
        attendanceId: fine1Id,
        amount: 5000,
        currency: 'IDR',
        status: 'unpaid',
        reason: '[Dummy Emulator] Keterlambatan presensi 10 menit (belum ada transaksi)',
        createdAt: mkTs('2026-11-03T03:25:00.000Z'),
        updatedAt: mkTs('2026-11-03T03:25:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    // 2. Denda dengan pembayaran pending
    {
      path: `fines/${fine2Id}`,
      data: {
        uid,
        sessionId: 'emu-dummy-s2',
        attendanceId: fine2Id,
        amount: 10000,
        currency: 'IDR',
        status: 'pending',
        pendingPaymentId: payPendingId,
        reason: '[Dummy Emulator] Keterlambatan presensi 15 menit (menunggu pembayaran)',
        createdAt: mkTs('2026-11-10T03:30:00.000Z'),
        updatedAt: mkTs('2026-11-10T04:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    // 3. Denda sudah lunas dengan pembayaran settlement
    {
      path: `fines/${fine3Id}`,
      data: {
        uid,
        sessionId: 'emu-dummy-s3',
        attendanceId: fine3Id,
        amount: 15000,
        currency: 'IDR',
        status: 'paid',
        paidPaymentId: paySettlementId,
        paidAt: mkTs('2026-11-17T04:15:00.000Z'),
        reason: '[Dummy Emulator] Keterlambatan presensi 20 menit (simulasi lunas settlement)',
        createdAt: mkTs('2026-11-17T03:35:00.000Z'),
        updatedAt: mkTs('2026-11-17T04:15:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    // 4. Denda masih aktif dengan pembayaran failed (tidak boleh menjadi paid)
    {
      path: `fines/${fine4Id}`,
      data: {
        uid,
        sessionId: 'emu-dummy-s4',
        attendanceId: fine4Id,
        amount: 20000,
        currency: 'IDR',
        status: 'failed',
        lastFailedPaymentId: payFailedId,
        failedAt: mkTs('2026-11-24T04:10:00.000Z'),
        reason: '[Dummy Emulator] Keterlambatan presensi 25 menit (simulasi transaksi gagal)',
        createdAt: mkTs('2026-11-24T03:40:00.000Z'),
        updatedAt: mkTs('2026-11-24T04:10:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    // 5. Denda masih aktif dengan pembayaran expired (tidak boleh menjadi paid)
    {
      path: `fines/${fine5Id}`,
      data: {
        uid,
        sessionId: 'emu-dummy-s5',
        attendanceId: fine5Id,
        amount: 25000,
        currency: 'IDR',
        status: 'failed',
        lastFailedPaymentId: payExpiredId,
        failedAt: mkTs('2026-12-01T05:00:00.000Z'),
        reason: '[Dummy Emulator] Keterlambatan presensi 30 menit (simulasi transaksi kedaluwarsa)',
        createdAt: mkTs('2026-12-01T03:45:00.000Z'),
        updatedAt: mkTs('2026-12-01T05:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
  ];

  const payments = [
    {
      path: `payments/${payPendingId}`,
      data: {
        fineId: fine2Id,
        uid,
        sessionId: 'emu-dummy-s2',
        gateway: 'midtrans',
        gatewayOrderId: 'TND-DUMMY-PENDING-002',
        gatewayStatus: 'pending',
        paymentType: 'qris',
        status: 'pending',
        amount: 10000,
        currency: 'IDR',
        createdAt: mkTs('2026-11-10T04:00:00.000Z'),
        updatedAt: mkTs('2026-11-10T04:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: `payments/${paySettlementId}`,
      data: {
        fineId: fine3Id,
        uid,
        sessionId: 'emu-dummy-s3',
        gateway: 'midtrans',
        gatewayOrderId: 'TND-DUMMY-SETTLE-003',
        gatewayTransactionId: 'emu-dummy-tx-settle-003',
        gatewayStatus: 'settlement',
        fraudStatus: 'accept',
        paymentType: 'qris',
        status: 'success',
        amount: 15000,
        currency: 'IDR',
        createdAt: mkTs('2026-11-17T04:10:00.000Z'),
        updatedAt: mkTs('2026-11-17T04:15:00.000Z'),
        paidAt: mkTs('2026-11-17T04:15:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: `payments/${payFailedId}`,
      data: {
        fineId: fine4Id,
        uid,
        sessionId: 'emu-dummy-s4',
        gateway: 'midtrans',
        gatewayOrderId: 'TND-DUMMY-FAILED-004',
        gatewayTransactionId: 'emu-dummy-tx-failed-004',
        gatewayStatus: 'deny',
        paymentType: 'bank_transfer',
        status: 'failed',
        amount: 20000,
        currency: 'IDR',
        createdAt: mkTs('2026-11-24T04:05:00.000Z'),
        updatedAt: mkTs('2026-11-24T04:10:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: `payments/${payExpiredId}`,
      data: {
        fineId: fine5Id,
        uid,
        sessionId: 'emu-dummy-s5',
        gateway: 'midtrans',
        gatewayOrderId: 'TND-DUMMY-EXPIRED-005',
        gatewayTransactionId: 'emu-dummy-tx-expired-005',
        gatewayStatus: 'expire',
        paymentType: 'echannel',
        status: 'expired',
        amount: 25000,
        currency: 'IDR',
        createdAt: mkTs('2026-12-01T04:00:00.000Z'),
        updatedAt: mkTs('2026-12-01T05:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
  ];

  const paymentLocks = [
    {
      path: `paymentLocks/${fine2Id}`,
      data: {
        fineId: fine2Id,
        uid,
        activePaymentId: payPendingId,
        createdAt: mkTs('2026-11-10T04:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
  ];

  const auditLogs = [
    {
      path: 'paymentAuditLogs/emu-dummy-audit-pending',
      data: {
        action: 'payment_created',
        actorUid: uid,
        actorRole: 'praktikan',
        targetType: 'payment',
        targetId: payPendingId,
        paymentId: payPendingId,
        fineId: fine2Id,
        uid,
        sessionId: 'emu-dummy-s2',
        source: 'create',
        gatewayOrderId: 'TND-DUMMY-PENDING-002',
        gatewayStatus: 'pending',
        paymentStatusBefore: null,
        paymentStatusAfter: 'pending',
        fineStatusBefore: 'unpaid',
        fineStatusAfter: 'pending',
        duplicate: false,
        reconciliationRequired: false,
        createdAt: mkTs('2026-11-10T04:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: 'paymentAuditLogs/emu-dummy-audit-settlement',
      data: {
        action: 'webhook_status_update',
        actorUid: 'midtrans',
        actorRole: 'gateway',
        targetType: 'payment',
        targetId: paySettlementId,
        paymentId: paySettlementId,
        fineId: fine3Id,
        uid,
        sessionId: 'emu-dummy-s3',
        source: 'webhook',
        gatewayOrderId: 'TND-DUMMY-SETTLE-003',
        gatewayStatus: 'settlement',
        paymentStatusBefore: 'pending',
        paymentStatusAfter: 'success',
        fineStatusBefore: 'pending',
        fineStatusAfter: 'paid',
        duplicate: false,
        reconciliationRequired: false,
        createdAt: mkTs('2026-11-17T04:15:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: 'paymentAuditLogs/emu-dummy-audit-failed',
      data: {
        action: 'webhook_status_update',
        actorUid: 'midtrans',
        actorRole: 'gateway',
        targetType: 'payment',
        targetId: payFailedId,
        paymentId: payFailedId,
        fineId: fine4Id,
        uid,
        sessionId: 'emu-dummy-s4',
        source: 'webhook',
        gatewayOrderId: 'TND-DUMMY-FAILED-004',
        gatewayStatus: 'deny',
        paymentStatusBefore: 'pending',
        paymentStatusAfter: 'failed',
        fineStatusBefore: 'pending',
        fineStatusAfter: 'failed',
        duplicate: false,
        reconciliationRequired: false,
        reasonCode: 'GATEWAY_DENIED',
        createdAt: mkTs('2026-11-24T04:10:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
    {
      path: 'paymentAuditLogs/emu-dummy-audit-expired',
      data: {
        action: 'verify_payment_status',
        actorUid: uid,
        actorRole: 'praktikan',
        targetType: 'payment',
        targetId: payExpiredId,
        paymentId: payExpiredId,
        fineId: fine5Id,
        uid,
        sessionId: 'emu-dummy-s5',
        source: 'verify',
        gatewayOrderId: 'TND-DUMMY-EXPIRED-005',
        gatewayStatus: 'expire',
        paymentStatusBefore: 'pending',
        paymentStatusAfter: 'expired',
        fineStatusBefore: 'pending',
        fineStatusAfter: 'failed',
        duplicate: false,
        reconciliationRequired: false,
        reasonCode: 'GATEWAY_EXPIRED',
        createdAt: mkTs('2026-12-01T05:00:00.000Z'),
        isTestData: true,
        testSeedTag: TEST_SEED_TAG,
      },
    },
  ];

  return { sessions, fines, payments, paymentLocks, auditLogs };
}

async function main() {
  assertEmulatorOnly();

  const functionsRequire = createRequire(join(__dirname, '..', 'functions', 'package.json'));
  const { initializeApp, getApps } = functionsRequire('firebase-admin/app');
  const { getAuth } = functionsRequire('firebase-admin/auth');
  const { getFirestore, Timestamp } = functionsRequire('firebase-admin/firestore');

  const app = getApps().find((item) => item.name === 'dummy-fines-seeder')
    ?? initializeApp({ projectId: EXPECTED_PROJECT_ID }, 'dummy-fines-seeder');
  const auth = getAuth(app);
  const db = getFirestore(app);

  // Gunakan akun Praktikan yang SUDAH ADA di Firebase Auth Emulator (tidak menimpa akun)
  const praktikanAuth = await auth.getUserByEmail(TARGET_PRAKTIKAN_EMAIL);
  const uid = praktikanAuth.uid;
  const userDoc = await db.doc(`users/${uid}`).get();
  if (!userDoc.exists || userDoc.data()?.role !== 'praktikan') {
    throw new Error(`Dokumen users/${uid} tidak ditemukan atau bukan role praktikan.`);
  }

  // Ambil metadata kelas/matkul dari enrollment existing jika tersedia
  const enrollSnap = await db.collection('enrollments').where('praktikanId', '==', uid).limit(1).get();
  const enrollData = enrollSnap.empty ? null : enrollSnap.docs[0].data();
  const classId = enrollData?.classId || FALLBACK_CLASS_ID;
  const courseId = enrollData?.courseId || FALLBACK_COURSE_ID;
  const classSnap = await db.doc(`classes/${classId}`).get();
  const classData = classSnap.exists ? classSnap.data() : null;
  const className = classData?.className || 'A1';
  const assistantUid = classData?.assistantUid || FALLBACK_ASISTEN_UID;
  const courseSnap = await db.doc(`courseCatalog/${courseId}`).get();
  const practicumName = courseSnap.exists ? (courseSnap.data()?.name || 'Pemrograman Berorientasi Objek') : 'Pemrograman Berorientasi Objek';

  const bundle = buildDummyBundle({
    uid,
    classId,
    courseId,
    className,
    practicumName,
    assistantUid,
    laboratoryId: FALLBACK_LAB_ID,
    Timestamp,
  });

  const allItems = [
    ...bundle.sessions,
    ...bundle.fines,
    ...bundle.payments,
    ...bundle.paymentLocks,
    ...bundle.auditLogs,
  ];

  let created = 0;
  let updated = 0;
  for (const item of allItems) {
    const ref = db.doc(item.path);
    const snap = await ref.get();
    if (snap.exists && snap.data()?.testSeedTag !== TEST_SEED_TAG) {
      throw new Error(`Refusing to overwrite non-dummy document: ${item.path}`);
    }
    await ref.set(item.data);
    if (snap.exists) updated += 1;
    else created += 1;
  }

  console.log(JSON.stringify({
    ok: true,
    projectId: EXPECTED_PROJECT_ID,
    praktikanUid: uid,
    praktikanEmail: TARGET_PRAKTIKAN_EMAIL,
    classId,
    className,
    practicumName,
    dummyCounts: {
      sessions: bundle.sessions.length,
      fines: bundle.fines.length,
      payments: bundle.payments.length,
      paymentLocks: bundle.paymentLocks.length,
      auditLogs: bundle.auditLogs.length,
    },
    writeSummary: { created, updated },
    idempotentTag: TEST_SEED_TAG,
  }, null, 2));
}

main().catch((error) => {
  console.error('[SEED DUMMY FINES ERROR]', error);
  process.exit(1);
});
