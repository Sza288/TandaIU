'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function stop(message) {
  console.error(`[local-listener] ${message}`);
  process.exit(1);
}

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertEnvironment() {
  if (hasValue(process.env.FIRESTORE_EMULATOR_HOST)) {
    stop('FIRESTORE_EMULATOR_HOST terisi; hanya Firestore sungguhan yang diizinkan.');
  }
  if (hasValue(process.env.TANDAIU_EMULATOR_MOCK_FCM)) {
    stop('TANDAIU_EMULATOR_MOCK_FCM terisi; mock FCM harus mati.');
  }
}

function assertCredentialPath() {
  const raw = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!hasValue(raw)) {
    stop('GOOGLE_APPLICATION_CREDENTIALS wajib diisi dengan path key di luar repo.');
  }

  const keyPath = path.resolve(raw.trim());
  let stats;
  try {
    stats = fs.statSync(keyPath);
  } catch {
    stop('GOOGLE_APPLICATION_CREDENTIALS tidak menunjuk ke file yang ada.');
  }
  if (!stats || !stats.isFile()) {
    stop('GOOGLE_APPLICATION_CREDENTIALS bukan file.');
  }

  const relative = path.relative(REPO_ROOT, keyPath);
  const insideRepo = relative === ''
    || relative === '..'
    || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  if (insideRepo) {
    stop('File kredensial harus berada di luar repo.');
  }

  return keyPath;
}

async function readCredentialProjectId(credential) {
  if (typeof credential.getProjectId !== 'function') {
    stop('Kredensial ADC tidak menyediakan projectId.');
  }

  const names = ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'gcloud_project', 'google_cloud_project'];
  const previous = names.map((name) => [name, process.env[name]]);
  try {
    for (const name of names) delete process.env[name];
    const projectId = await credential.getProjectId();
    return typeof projectId === 'string' ? projectId.trim() : '';
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function loadLogic() {
  try {
    return {
      admin: require('../lib/src/admin.js'),
      session: require('../lib/src/sessionOpened.js'),
      sessionChanged: require('../lib/src/sessionChanged.js'),
      schedule: require('../lib/src/scheduleChanged.js'),
      permit: require('../lib/src/permitResult.js'),
    };
  } catch (error) {
    stop(`Gagal memuat functions/lib; jalankan npm --prefix functions run build dulu (${error?.code ?? 'require-error'}).`);
  }
}

function makeMetrics() {
  return { uids: 0, tokens: 0, messages: 0, sent: 0, failed: 0, removed: 0 };
}

function createDeps(baseDeps, sender, metrics) {
  return {
    ...baseDeps,
    sender: {
      async sendEach(messages, dryRun) {
        const result = await sender.sendEach(messages, dryRun);
        metrics.messages += messages.length;
        for (const response of result.responses) {
          if (response && response.success) metrics.sent += 1;
          else metrics.failed += 1;
        }
        return result;
      },
    },
    tokenStore: {
      async listByUids(uids) {
        const records = await baseDeps.tokenStore.listByUids(uids);
        metrics.uids += uids.length;
        metrics.tokens += records.length;
        return records;
      },
      async remove(docId) {
        await baseDeps.tokenStore.remove(docId);
        metrics.removed += 1;
      },
    },
  };
}

function logSummary(label, metrics) {
  if (metrics.uids === 0 && metrics.tokens === 0 && metrics.messages === 0) return;
  const parts = [
    `penerima=${metrics.uids}`,
    `token=${metrics.tokens}`,
    `berhasil=${metrics.sent}`,
  ];
  if (metrics.failed > 0) parts.push(`gagal=${metrics.failed}`);
  if (metrics.removed > 0) parts.push(`dihapus=${metrics.removed}`);
  console.log(`[local-listener] ${label} ${parts.join(' ')}`);
}

async function main() {
  assertEnvironment();
  assertCredentialPath();

  const allowedProjectId = (process.env.TANDAIU_ALLOWED_PROJECT_ID || '').trim();
  if (!allowedProjectId) {
    stop('TANDAIU_ALLOWED_PROJECT_ID wajib diisi.');
  }

  const logic = loadLogic();
  const { applicationDefault, initializeApp } = require('firebase-admin/app');
  const credential = applicationDefault();
  const actualProjectId = await readCredentialProjectId(credential);
  if (actualProjectId !== allowedProjectId) {
    stop('projectId kredensial tidak sama dengan TANDAIU_ALLOWED_PROJECT_ID.');
  }

  initializeApp({ credential, projectId: allowedProjectId });

  const db = logic.admin.getAdminFirestore();
  const realSender = logic.admin.createAdminMessagingSender(logic.admin.getAdminMessaging());
  const logger = {
    log: () => {},
    error: (message) => console.error(`[local-listener] ${message}`),
  };
  const baseDeps = logic.admin.createAdminDeps(logger, {
    firestore: db,
    env: { TANDAIU_EMULATOR_MOCK_FCM: '' },
  });

  const specs = [
    {
      collection: 'sessions',
      label: 'sessionOpened',
      metrics: makeMetrics(),
      run: (id, change, deps) => logic.session.handleSessionOpened(
        { sessionId: id, change },
        deps,
      ),
    },
    {
      collection: 'sessions',
      label: 'sessionChanged',
      metrics: makeMetrics(),
      run: (id, change, deps) => logic.sessionChanged.handleSessionChanged(
        { sessionId: id, change },
        deps,
      ),
    },
    {
      collection: 'schedules',
      label: 'scheduleChanged',
      metrics: makeMetrics(),
      run: (id, change, deps) => logic.schedule.handleScheduleChanged(
        { scheduleId: id, change },
        deps,
      ),
    },
    {
      collection: 'permits',
      label: 'permitResult',
      metrics: makeMetrics(),
      run: (id, change, deps) => logic.permit.handlePermitResult(
        { permitId: id, change },
        deps,
      ),
    },
  ];
  for (const spec of specs) {
    spec.deps = createDeps(baseDeps, realSender, spec.metrics);
  }

  const unsubscribers = [];
  let queue = Promise.resolve();
  let stopping = false;

  function shutdown(code) {
    if (stopping) return;
    stopping = true;
    for (const unsubscribe of unsubscribers) {
      try {
        unsubscribe();
      } catch {
        console.error('[local-listener] gagal menghentikan listener.');
      }
    }
    process.exit(code);
  }

  for (const spec of specs) {
    let initial = true;
    const unsubscribe = db.collection(spec.collection).onSnapshot((snapshot) => {
      if (initial) {
        initial = false;
        return;
      }

      for (const docChange of snapshot.docChanges()) {
        if (docChange.type !== 'modified') continue;
        const docId = docChange.doc.id;
        const before = docChange.before?.data() ?? null;
        const after = docChange.after?.data() ?? null;

        queue = queue.then(async () => {
          for (const key of Object.keys(spec.metrics)) spec.metrics[key] = 0;
          await spec.run(docId, { before, after }, spec.deps);
          logSummary(spec.label, spec.metrics);
        }).catch((error) => {
          console.error(`[local-listener] ${spec.label} gagal: ${error?.code ?? 'unknown'}`);
        });
      }
    }, (error) => {
      console.error(`[local-listener] gagal mendengarkan ${spec.collection}: ${error?.code ?? 'unknown'}`);
      shutdown(1);
    });
    unsubscribers.push(unsubscribe);
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  console.log('[local-listener] aktif mode=FCM-asli koleksi=sessions,schedules,permits');
}

main().catch((error) => {
  console.error(`[local-listener] gagal memulai: ${error?.code ?? 'unknown'}`);
  process.exitCode = 1;
});
