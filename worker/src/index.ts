import { verifyFirebaseIdToken } from './auth/firebaseJwt.js';
import { handleSyncAsprakAccess } from './domain/asprakAccess.js';
import {
  handleAddStudentToSchedule,
  handleReadSessionRoster,
  handleRemoveStudentFromSchedule,
  handleTransferStudentSchedule,
} from './domain/enrollmentControl.js';
import { handleReviewPermitDecision } from './domain/reviewPermitDecision.js';
import {
  handleCancelAttendance,
  handleCloseSession,
  handleIssueAttendanceQr,
  handleOpenSession,
  handleRevokeAttendanceQr,
} from './domain/sessionControl.js';
import {
  assertSafeEnvironment,
  isEmulatorMode,
  isMidtransProduction,
  resolveAllowedOrigins,
  type WorkerEnv,
} from './env.js';
import { ApiError, httpStatusForApiError, toErrorBody } from './errors.js';
import {
  createFirestoreRestClient,
  type FirestoreClient,
} from './firestore/restClient.js';
import {
  processPendingNotificationOutbox,
  type FcmSender,
} from './notifications/fcm.js';
import { handleCreateFineIfLate } from './payments/createFineIfLate.js';
import { handleCreateFinePayment } from './payments/createFinePayment.js';
import { handleMidtransWebhook } from './payments/midtransWebhook.js';
import { handleVerifyPayment } from './payments/verifyPayment.js';
import { constantTimeEqualStrings } from './utils/base64.js';

export type WorkerRuntimeDeps = {
  db?: FirestoreClient;
  fetchImpl?: typeof fetch;
  fcmSender?: FcmSender;
};

function buildCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin');
  if (!origin) return {};
  const allowed = resolveAllowedOrigins(env);
  const isAllowed = allowed.includes('*')
    || allowed.includes(origin)
    || (isEmulatorMode(env) && /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/.test(origin));
  if (!isAllowed) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Internal-Secret',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > 256 * 1024) {
    throw new ApiError('invalid-argument', 'Ukuran payload melebihi batas yang diizinkan.');
  }
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('invalid-argument', 'Body permintaan harus berupa JSON valid.');
  }
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  deps: WorkerRuntimeDeps = {},
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    assertSafeEnvironment(env);
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/health' && request.method === 'GET') {
      return jsonResponse(
        200,
        {
          ok: true,
          service: 'tandaiu-payment-worker',
          firebaseProjectId: env.FIREBASE_PROJECT_ID,
          emulatorMode: isEmulatorMode(env),
          midtransEnvironment: isMidtransProduction(env) ? 'production' : 'sandbox',
          fcmMode: env.FCM_MODE === 'mock' ? 'mock' : 'fcm_v1',
        },
        corsHeaders,
      );
    }

    const db = deps.db ?? createFirestoreRestClient(env, { fetchImpl: deps.fetchImpl });

    // 1. Midtrans Webhook (autentikasi via SHA-512 signature + Core API cross-verify)
    if (pathname === '/api/webhooks/midtrans') {
      const body = request.method === 'POST' ? await readJsonBody(request) : null;
      const result = await handleMidtransWebhook(request.method, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
        fcmSender: deps.fcmSender,
      });
      return jsonResponse(result.status, result.body, corsHeaders);
    }

    // 2. Endpoint Internal Retry Outbox Notifikasi (diproteksi INTERNAL_CRON_SECRET)
    if (pathname === '/api/internal/notifications/retry') {
      if (request.method !== 'POST') {
        throw new ApiError('invalid-argument', 'Gunakan metode POST.');
      }
      const expected = (env.INTERNAL_CRON_SECRET ?? '').trim();
      const provided = (request.headers.get('X-Internal-Secret') ?? '').trim();
      if (!expected || !provided || !constantTimeEqualStrings(expected, provided)) {
        throw new ApiError('permission-denied', 'Akses internal tidak diizinkan.');
      }
      const result = await processPendingNotificationOutbox(db, env, {
        fetchImpl: deps.fetchImpl,
        senderOverride: deps.fcmSender,
      });
      return jsonResponse(200, { ok: true, ...result }, corsHeaders);
    }

    // Semua endpoint API aplikasi di bawah ini wajib POST + Firebase ID Token valid.
    if (request.method !== 'POST') {
      return jsonResponse(405, { ok: false, error: { code: 'invalid-argument', message: 'Metode tidak diizinkan.' } }, corsHeaders);
    }

    const auth = await verifyFirebaseIdToken(request.headers.get('Authorization'), env, {
      fetchImpl: deps.fetchImpl,
    });
    const body = await readJsonBody(request);

    if (pathname === '/api/fines/evaluate-late') {
      const data = await handleCreateFineIfLate(auth, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
        fcmSender: deps.fcmSender,
      });
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/payments/create') {
      const data = await handleCreateFinePayment(auth, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
      });
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/payments/verify') {
      const data = await handleVerifyPayment(auth, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
        fcmSender: deps.fcmSender,
      });
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/asprak/sync-access') {
      const data = await handleSyncAsprakAccess(auth, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/sessions/open') {
      const data = await handleOpenSession(auth, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
        fcmSender: deps.fcmSender,
      });
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/sessions/close') {
      const data = await handleCloseSession(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/sessions/qr/issue') {
      const data = await handleIssueAttendanceQr(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/sessions/qr/revoke') {
      const data = await handleRevokeAttendanceQr(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/attendances/cancel') {
      const data = await handleCancelAttendance(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/permits/decision') {
      const data = await handleReviewPermitDecision(auth, body, {
        db,
        env,
        fetchImpl: deps.fetchImpl,
        fcmSender: deps.fcmSender,
      });
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/enrollments/add') {
      const data = await handleAddStudentToSchedule(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/enrollments/remove') {
      const data = await handleRemoveStudentFromSchedule(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/enrollments/transfer') {
      const data = await handleTransferStudentSchedule(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    if (pathname === '/api/enrollments/roster') {
      const data = await handleReadSessionRoster(auth, body, db);
      return jsonResponse(200, data, corsHeaders);
    }

    throw new ApiError('not-found', 'Endpoint tidak ditemukan.');
  } catch (error) {
    if (error instanceof ApiError) {
      return jsonResponse(httpStatusForApiError(error.code), toErrorBody(error), corsHeaders);
    }
    console.error('Unhandled worker error:', error instanceof Error ? error.message : String(error));
    return jsonResponse(
      500,
      toErrorBody(new ApiError('internal', 'Terjadi kesalahan internal pada server.')),
      corsHeaders,
    );
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },

  async scheduled(
    _controller: ScheduledController,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        assertSafeEnvironment(env);
        const db = createFirestoreRestClient(env);
        await processPendingNotificationOutbox(db, env);
      })(),
    );
  },
};
