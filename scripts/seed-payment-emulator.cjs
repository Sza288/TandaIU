/**
 * Seed data uji denda (collection `fines`) KHUSUS untuk Firebase Emulator lokal.
 *
 * - Diblokir total jika tidak menunjuk ke Firestore Emulator loopback
 *   (`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`) dan project demo
 *   (`demo-tandaiu-rules`), sehingga tidak mungkin menyentuh Firestore produksi.
 * - Hanya menanam dokumen `fines/{sessionId}_{uid}` yang valid sesuai kontrak
 *   Bagian 8 SRS (`unpaid`, `failed`, `cancelled`).
 * - TIDAK membuat dokumen `payments` palsu berstatus `success` maupun `fines`
 *   berstatus `paid`; collection `payments` harus terbentuk melalui backend
 *   `createFinePayment`.
 */
const { join } = require('node:path');
const { createRequire } = require('node:module');
const functionsRequire = createRequire(join(__dirname, '..', 'functions', 'package.json'));
const { initializeApp, getApps } = functionsRequire('firebase-admin/app');
const { getAuth } = functionsRequire('firebase-admin/auth');
const { getFirestore, Timestamp } = functionsRequire('firebase-admin/firestore');

const EXPECTED_PROJECT_ID = 'demo-tandaiu-rules';
const EXPECTED_FIRESTORE_HOST = '127.0.0.1:8080';
const EXPECTED_AUTH_HOST = '127.0.0.1:9099';

function assertEmulatorOnly() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const projectId = process.env.GCLOUD_PROJECT || process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  if (host !== EXPECTED_FIRESTORE_HOST) {
    throw new Error(
      `Seed denda ditolak: FIRESTORE_EMULATOR_HOST wajib ${EXPECTED_FIRESTORE_HOST} (saat ini: ${host || 'kosong'}).`,
    );
  }
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Seed denda ditolak: project wajib ${EXPECTED_PROJECT_ID} (saat ini: ${projectId || 'kosong'}).`,
    );
  }
}

/**
 * Membangun fixture denda uji sesuai skema SRS Bagian 8 tanpa pembayaran palsu.
 * Nominal integer IDR di sini khusus untuk fixture uji emulator (bukan
 * penetapan kebijakan nominal produksi K-02).
 */
function buildPaymentTestFixtures(now = Timestamp.now()) {
  const uid = 'emu-praktikan-odd-1';
  const otherUid = 'emu-praktikan-even-1';
  const baseMs = now.toMillis();

  return {
    courseCatalog: [
      {
        id: 'struktur-data',
        data: {
          courseId: 'struktur-data',
          name: 'Struktur Data',
          semester: 3,
          semesterParity: 'ganjil',
        },
      },
    ],
    classes: [
      {
        id: 'emu-class-odd-3',
        data: {
          courseId: 'struktur-data',
          className: 'A3',
          createdAt: '2026-01-01T00:00:00.000Z',
          semester: 3,
          semesterParity: 'ganjil',
          assistantUid: 'emu-asprak-ganjil',
        },
      },
    ],
    enrollments: [
      {
        id: `emu-class-odd-3_${uid}`,
        data: {
          praktikanId: uid,
          praktikanName: 'Praktikan Uji Payment',
          studentCode: '99990000000001',
          classId: 'emu-class-odd-3',
          courseId: 'struktur-data',
          semester: 3,
          semesterParity: 'ganjil',
          active: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ],
    users: [
      {
        id: uid,
        data: {
          uid,
          name: 'Praktikan Uji Payment',
          email: `${uid}@example.com`,
          role: 'praktikan',
          studentCode: '99990000000001',
          authProvider: 'password',
        },
      },
      {
        id: otherUid,
        data: {
          uid: otherUid,
          name: 'Praktikan Lain',
          email: `${otherUid}@example.com`,
          role: 'praktikan',
          studentCode: '99990000000004',
          authProvider: 'password',
        },
      },
    ],
    sessions: [
      {
        id: 'emu-session-fine-unpaid',
        data: {
          classId: 'emu-class-odd-3',
          courseId: 'struktur-data',
          practicumName: 'Struktur Data',
          className: 'A3',
          startsAt: Timestamp.fromMillis(baseMs - 2 * 3_600_000),
          endsAt: Timestamp.fromMillis(baseMs - 3_600_000),
          status: 'ditutup',
          lecturerId: 'dosen-emu',
          lecturer: 'Dosen Uji Emulator',
          semester: 3,
          semesterParity: 'ganjil',
          assistantUid: 'emu-asprak-ganjil',
        },
      },
      {
        id: 'emu-session-fine-failed',
        data: {
          classId: 'emu-class-odd-3',
          courseId: 'struktur-data',
          practicumName: 'Struktur Data',
          className: 'A3',
          startsAt: Timestamp.fromMillis(baseMs - 26 * 3_600_000),
          endsAt: Timestamp.fromMillis(baseMs - 25 * 3_600_000),
          status: 'ditutup',
          lecturerId: 'dosen-emu',
          lecturer: 'Dosen Uji Emulator',
          semester: 3,
          semesterParity: 'ganjil',
          assistantUid: 'emu-asprak-ganjil',
        },
      },
      {
        id: 'emu-session-fine-cancelled',
        data: {
          classId: 'emu-class-odd-3',
          courseId: 'struktur-data',
          practicumName: 'Struktur Data',
          className: 'A3',
          startsAt: Timestamp.fromMillis(baseMs - 50 * 3_600_000),
          endsAt: Timestamp.fromMillis(baseMs - 49 * 3_600_000),
          status: 'ditutup',
          lecturerId: 'dosen-emu',
          lecturer: 'Dosen Uji Emulator',
          semester: 3,
          semesterParity: 'ganjil',
          assistantUid: 'emu-asprak-ganjil',
        },
      },
    ],
    fines: [
      {
        id: `emu-session-fine-unpaid_${uid}`,
        data: {
          uid,
          sessionId: 'emu-session-fine-unpaid',
          attendanceId: `emu-session-fine-unpaid_${uid}`,
          amount: 15000,
          currency: 'IDR',
          status: 'unpaid',
          createdAt: now,
          reason: 'Keterlambatan presensi praktikum (data uji emulator)',
        },
      },
      {
        id: `emu-session-fine-failed_${uid}`,
        data: {
          uid,
          sessionId: 'emu-session-fine-failed',
          attendanceId: `emu-session-fine-failed_${uid}`,
          amount: 10000,
          currency: 'IDR',
          status: 'failed',
          createdAt: Timestamp.fromMillis(baseMs - 86_400_000),
          reason: 'Tagihan siap bayar ulang setelah percobaan gagal (data uji emulator)',
        },
      },
      {
        id: `emu-session-fine-cancelled_${uid}`,
        data: {
          uid,
          sessionId: 'emu-session-fine-cancelled',
          attendanceId: `emu-session-fine-cancelled_${uid}`,
          amount: 15000,
          currency: 'IDR',
          status: 'cancelled',
          createdAt: Timestamp.fromMillis(baseMs - 172_800_000),
          cancelledAt: now,
          cancelReason: 'Tagihan dibatalkan karena izin disetujui (data uji emulator)',
          reason: 'Keterlambatan presensi praktikum (data uji emulator)',
        },
      },
    ],
  };
}

async function seedPaymentEmulator(db) {
  const fixtures = buildPaymentTestFixtures();
  const batch = db.batch();
  fixtures.courseCatalog.forEach((item) => batch.set(db.doc(`courseCatalog/${item.id}`), item.data, { merge: true }));
  fixtures.classes.forEach((item) => batch.set(db.doc(`classes/${item.id}`), item.data, { merge: true }));
  fixtures.enrollments.forEach((item) => batch.set(db.doc(`enrollments/${item.id}`), item.data, { merge: true }));
  fixtures.users.forEach((item) => batch.set(db.doc(`users/${item.id}`), item.data, { merge: true }));
  fixtures.sessions.forEach((item) => batch.set(db.doc(`sessions/${item.id}`), item.data, { merge: true }));
  fixtures.fines.forEach((item) => batch.set(db.doc(`fines/${item.id}`), item.data));
  await batch.commit();
  return fixtures;
}

async function seedPaymentAuthEmulator(auth, fixtures, password) {
  for (const user of fixtures.users) {
    const email = user.data.email;
    try {
      await auth.updateUser(user.id, {
        email,
        password,
        displayName: user.data.name,
        emailVerified: true,
        disabled: false,
      });
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
      await auth.createUser({
        uid: user.id,
        email,
        password,
        displayName: user.data.name,
        emailVerified: true,
        disabled: false,
      });
    }
  }
}

if (require.main === module) {
  assertEmulatorOnly();
  const app = getApps().length
    ? getApps()[0]
    : initializeApp({ projectId: EXPECTED_PROJECT_ID });
  const db = getFirestore(app);
  seedPaymentEmulator(db)
    .then(async (fixtures) => {
      if (process.env.FIREBASE_AUTH_EMULATOR_HOST === EXPECTED_AUTH_HOST) {
        const password = process.env.TANDAIU_EMULATOR_DUMMY_PASSWORD || 'EmulatorTest123!';
        await seedPaymentAuthEmulator(getAuth(app), fixtures, password);
        console.log(`Akun Auth Emulator siap pada ${EXPECTED_AUTH_HOST} (${fixtures.users.length} praktikan).`);
      }
      console.log(
        `Seed emulator payment selesai: ${fixtures.fines.length} dokumen fines ditanam pada ${EXPECTED_PROJECT_ID} (${EXPECTED_FIRESTORE_HOST}). Tidak ada dokumen payments palsu yang dibuat.`,
      );
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

module.exports = {
  EXPECTED_PROJECT_ID,
  EXPECTED_FIRESTORE_HOST,
  assertEmulatorOnly,
  buildPaymentTestFixtures,
  seedPaymentEmulator,
};
