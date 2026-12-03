import type { WorkerEnv } from '../env.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient } from '../firestore/restClient.js';
import { getGoogleAccessToken } from '../google/oauth.js';

export const DEFAULT_ANDROID_CHANNEL_ID = 'default';
export const OUTBOX_COLLECTION = 'paymentNotificationOutbox';
export const MOCK_INVALID_TOKEN_PREFIX = 'mock-invalid-';

// Batas aman agar tidak melampaui limit 50 subrequest/request Cloudflare Workers Free.
export const MAX_FCM_TOKENS_PER_REQUEST = 30;
const MAX_RETRY_ATTEMPTS = 5;
const UID_QUERY_CHUNK_SIZE = 30;

export type PaymentNotificationType =
  | 'payment_success'
  | 'payment_failed'
  | 'payment_action_required';

export type WorkerNotificationType =
  | PaymentNotificationType
  | 'fine_created'
  | 'session_opened'
  | 'schedule_changed'
  | 'permit_result';

export type NotificationOutboxEntry = {
  id: string;
  type: WorkerNotificationType;
  uids: string[];
  title: string;
  body: string;
  data: Record<string, string>;
  status: 'pending' | 'sent' | 'no_tokens' | 'failed';
  attempts: number;
  sentCount: number;
  failureCount: number;
  removedTokenDocIds: string[];
  truncatedTokenCount?: number;
  lastErrorCode: string | null;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
  sentAt: FirestoreTimestamp | null;
  nextRetryAt: FirestoreTimestamp | null;
};

export type DeliveryResult = {
  outboxId: string;
  status: 'sent' | 'no_tokens' | 'failed' | 'already_sent' | 'not_found';
  sentCount: number;
  failureCount: number;
  removedTokenDocIds: string[];
  truncatedTokenCount: number;
};

export type FcmSingleSendResult =
  | { ok: true }
  | { ok: false; errorCode: string; invalidToken: boolean };

export type FcmSender = (message: {
  token: string;
  title: string;
  body: string;
  data: Record<string, string>;
}) => Promise<FcmSingleSendResult>;

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function safeId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SAFE_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function formatRupiahSimple(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp${formatted}`;
}

export function buildPaymentNotificationSpec(input: {
  type: PaymentNotificationType;
  paymentId: string;
  fineId: string;
  sessionId: string;
  amount: number;
  paymentStatus?: string;
}): {
  outboxId: string;
  title: string;
  body: string;
  data: Record<string, string>;
} {
  const rupiah = formatRupiahSimple(input.amount);
  const data: Record<string, string> = { type: input.type };
  const pId = safeId(input.paymentId);
  const fId = safeId(input.fineId);
  const sId = safeId(input.sessionId);
  if (pId) data.paymentId = pId;
  if (fId) data.fineId = fId;
  if (sId) data.sessionId = sId;

  if (input.type === 'payment_success') {
    return {
      outboxId: `payment_${input.paymentId}_payment_success`,
      title: 'Pembayaran denda berhasil',
      body: `Pembayaran sebesar ${rupiah} sudah diverifikasi. Tagihan denda kamu lunas.`,
      data,
    };
  }
  if (input.type === 'payment_action_required') {
    return {
      outboxId: `payment_${input.paymentId}_payment_action_required`,
      title: 'Pembayaran membutuhkan tindakan',
      body: `Transaksi sebesar ${rupiah} masih menunggu penyelesaian. Selesaikan pembayaran sebelum kedaluwarsa.`,
      data,
    };
  }
  const detail = input.paymentStatus === 'expired'
    ? 'kedaluwarsa'
    : input.paymentStatus === 'cancelled'
      ? 'dibatalkan'
      : 'gagal';
  return {
    outboxId: `payment_${input.paymentId}_payment_failed`,
    title: 'Pembayaran denda belum berhasil',
    body: `Transaksi sebesar ${rupiah} ${detail}. Kamu dapat mencoba membayar ulang dari halaman tagihan.`,
    data,
  };
}

export function buildFineCreatedNotificationSpec(input: {
  fineId: string;
  sessionId: string;
  amount: number;
  practicumName?: string;
}): {
  outboxId: string;
  title: string;
  body: string;
  data: Record<string, string>;
} {
  const rupiah = formatRupiahSimple(input.amount);
  const data: Record<string, string> = { type: 'fine_created' };
  const fId = safeId(input.fineId);
  const sId = safeId(input.sessionId);
  if (fId) data.fineId = fId;
  if (sId) data.sessionId = sId;
  const courseSuffix = input.practicumName?.trim() ? ` (${input.practicumName.trim()})` : '';
  return {
    outboxId: `fine_${input.fineId}_fine_created`,
    title: 'Tagihan denda keterlambatan',
    body: `Presensi terlambat tercatat${courseSuffix}. Tagihan sebesar ${rupiah} telah diterbitkan.`,
    data,
  };
}

export function buildSessionRescheduledNotificationSpec(input: {
  sessionId: string;
  scheduleId?: unknown;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
  changedFields?: readonly string[];
  revisionKey: string;
}): {
  outboxId: string;
  title: string;
  body: string;
  data: Record<string, string>;
} {
  const name = typeof input.practicumName === 'string' && input.practicumName.trim()
    ? input.practicumName.trim()
    : typeof input.courseId === 'string' && input.courseId.trim()
      ? input.courseId.trim()
      : 'Praktikum';
  const classSuffix = typeof input.className === 'string' && input.className.trim()
    ? ` Kelas ${input.className.trim()}`
    : '';
  const labels: Record<string, string> = {
    startsAt: 'Waktu mulai berubah',
    endsAt: 'Waktu selesai berubah',
    laboratoryId: 'Laboratorium berubah',
  };
  const changeList = (input.changedFields ?? [])
    .map((field) => labels[field])
    .filter((label): label is string => Boolean(label));
  const changeSummary = changeList.length > 0
    ? changeList.join(', ')
    : 'Waktu atau laboratorium berubah';
  const data: Record<string, string> = { type: 'schedule_changed' };
  const schId = safeId(input.scheduleId);
  const sId = safeId(input.sessionId);
  if (schId) data.scheduleId = schId;
  if (sId) data.sessionId = sId;
  const safeRevision = input.revisionKey.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'update';
  return {
    outboxId: `session_${input.sessionId}_rescheduled_${safeRevision}`,
    title: 'Jadwal praktikum berubah',
    body: `${name}${classSuffix}: ${changeSummary}.`,
    data,
  };
}

export function buildSessionOpenedNotificationSpec(input: {
  sessionId: string;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): {
  outboxId: string;
  title: string;
  body: string;
  data: Record<string, string>;
} {
  const name = typeof input.practicumName === 'string' && input.practicumName.trim()
    ? input.practicumName.trim()
    : typeof input.courseId === 'string' && input.courseId.trim()
      ? input.courseId.trim()
      : 'Praktikum';
  const cls = typeof input.className === 'string' && input.className.trim()
    ? ` (${input.className.trim()})`
    : '';
  const data: Record<string, string> = { type: 'session_opened' };
  const sId = safeId(input.sessionId);
  if (sId) data.sessionId = sId;
  return {
    outboxId: `session_opened_${input.sessionId}`,
    title: 'Sesi dibuka',
    body: `${name}${cls} sudah dibuka.`,
    data,
  };
}

export function buildPermitResultNotificationSpec(input: {
  permitId: string;
  decision: 'approved' | 'rejected';
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): {
  outboxId: string;
  title: string;
  body: string;
  data: Record<string, string>;
} {
  const name = typeof input.practicumName === 'string' && input.practicumName.trim()
    ? input.practicumName.trim()
    : typeof input.courseId === 'string' && input.courseId.trim()
      ? input.courseId.trim()
      : 'Praktikum';
  const cls = typeof input.className === 'string' && input.className.trim()
    ? ` (${input.className.trim()})`
    : '';
  const statusLabel = input.decision === 'approved' ? 'Disetujui' : 'Ditolak';
  const data: Record<string, string> = { type: 'permit_result' };
  const pId = safeId(input.permitId);
  if (pId) data.permitId = pId;
  return {
    outboxId: `permit_result_${input.permitId}_${input.decision}`,
    title: 'Hasil pengajuan izin',
    body: `Pengajuan izinmu ${statusLabel} untuk ${name}${cls}.`,
    data,
  };
}

export function buildOutboxDocument(input: {
  type: WorkerNotificationType;
  uids: string[];
  title: string;
  body: string;
  data: Record<string, string>;
  now: FirestoreTimestamp;
}): Record<string, unknown> {
  return {
    type: input.type,
    uids: [...new Set(input.uids.map((u) => u.trim()).filter(Boolean))],
    title: input.title,
    body: input.body,
    data: input.data,
    status: 'pending',
    attempts: 0,
    sentCount: 0,
    failureCount: 0,
    removedTokenDocIds: [],
    truncatedTokenCount: 0,
    lastErrorCode: null,
    createdAt: input.now,
    updatedAt: input.now,
    sentAt: null,
    nextRetryAt: input.now,
  };
}

export function createMockFcmSender(): FcmSender {
  return async (message) => {
    if (message.token.startsWith(MOCK_INVALID_TOKEN_PREFIX)) {
      return { ok: false, errorCode: 'UNREGISTERED', invalidToken: true };
    }
    return { ok: true };
  };
}

function parseFcmV1Error(payload: unknown, httpStatus: number): { errorCode: string; invalidToken: boolean } {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const err = (payload as { error?: { status?: string; details?: { errorCode?: string }[] } }).error;
    const fcmCode = err?.details?.find((d) => typeof d.errorCode === 'string')?.errorCode;
    const code = fcmCode || err?.status || `HTTP_${httpStatus}`;
    const invalidToken = code === 'UNREGISTERED'
      || code === 'INVALID_ARGUMENT'
      || code === 'SENDER_ID_MISMATCH';
    return { errorCode: code, invalidToken };
  }
  return { errorCode: `HTTP_${httpStatus}`, invalidToken: httpStatus === 404 };
}

export function createFcmHttpV1Sender(
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch } = {},
): FcmSender {
  const fetchImpl = options.fetchImpl ?? fetch;
  const projectId = env.FIREBASE_PROJECT_ID.trim();
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

  return async (message) => {
    let accessToken: string;
    try {
      accessToken = await getGoogleAccessToken(
        {
          clientEmail: env.FIREBASE_CLIENT_EMAIL,
          privateKey: env.FIREBASE_PRIVATE_KEY,
        },
        { fetchImpl },
      );
    } catch {
      return { ok: false, errorCode: 'OAUTH_TOKEN_UNAVAILABLE', invalidToken: false };
    }

    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: message.token,
            notification: {
              title: message.title,
              body: message.body,
            },
            android: {
              notification: {
                channel_id: DEFAULT_ANDROID_CHANNEL_ID,
                title: message.title,
                body: message.body,
              },
            },
            data: message.data,
          },
        }),
      });
    } catch {
      return { ok: false, errorCode: 'FCM_NETWORK_ERROR', invalidToken: false };
    }

    if (response.ok) return { ok: true };
    let body: unknown = {};
    try {
      body = await response.json();
    } catch {
      body = {};
    }
    const parsed = parseFcmV1Error(body, response.status);
    return { ok: false, errorCode: parsed.errorCode, invalidToken: parsed.invalidToken };
  };
}

export function resolveFcmSender(
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch; senderOverride?: FcmSender } = {},
): FcmSender {
  if (options.senderOverride) return options.senderOverride;
  if (env.FCM_MODE === 'mock') {
    return createMockFcmSender();
  }
  return createFcmHttpV1Sender(env, options);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof val === 'string') out[key] = val;
  }
  return out;
}

export async function deliverNotificationOutboxEntry(
  db: FirestoreClient,
  outboxId: string,
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch; senderOverride?: FcmSender; maxTokens?: number } = {},
): Promise<DeliveryResult> {
  const path = `${OUTBOX_COLLECTION}/${outboxId}`;
  const snapshot = await db.getDoc(path);
  if (!snapshot.exists || !snapshot.data) {
    return {
      outboxId,
      status: 'not_found',
      sentCount: 0,
      failureCount: 0,
      removedTokenDocIds: [],
      truncatedTokenCount: 0,
    };
  }

  const entry = snapshot.data;
  if (entry.status === 'sent') {
    return {
      outboxId,
      status: 'already_sent',
      sentCount: Number(entry.sentCount ?? 0),
      failureCount: Number(entry.failureCount ?? 0),
      removedTokenDocIds: [],
      truncatedTokenCount: Number(entry.truncatedTokenCount ?? 0),
    };
  }

  const uids = Array.isArray(entry.uids)
    ? [...new Set(entry.uids.filter((u): u is string => typeof u === 'string' && u.trim().length > 0))]
    : [];
  const title = typeof entry.title === 'string' ? entry.title : '';
  const body = typeof entry.body === 'string' ? entry.body : '';
  const data = readStringRecord(entry.data);
  const attempts = Number(entry.attempts ?? 0) + 1;
  const now = FirestoreTimestamp.now();

  if (uids.length === 0) {
    await db.updateDoc(path, {
      status: 'no_tokens',
      attempts,
      updatedAt: now,
      nextRetryAt: null,
    });
    return {
      outboxId,
      status: 'no_tokens',
      sentCount: 0,
      failureCount: 0,
      removedTokenDocIds: [],
      truncatedTokenCount: 0,
    };
  }

  const tokenRecords: { id: string; token: string }[] = [];
  const seenTokens = new Set<string>();
  for (const uidChunk of chunk(uids, UID_QUERY_CHUNK_SIZE)) {
    const docs = await db.query('deviceTokens', [
      { field: 'uid', op: 'in', value: uidChunk },
    ]);
    for (const doc of docs) {
      const token = typeof doc.data?.token === 'string' ? doc.data.token.trim() : '';
      if (!token || seenTokens.has(token)) continue;
      seenTokens.add(token);
      tokenRecords.push({ id: doc.id, token });
    }
  }

  if (tokenRecords.length === 0) {
    await db.updateDoc(path, {
      status: 'no_tokens',
      attempts,
      updatedAt: now,
      nextRetryAt: null,
    });
    return {
      outboxId,
      status: 'no_tokens',
      sentCount: 0,
      failureCount: 0,
      removedTokenDocIds: [],
      truncatedTokenCount: 0,
    };
  }

  const maxTokens = options.maxTokens ?? MAX_FCM_TOKENS_PER_REQUEST;
  const targets = tokenRecords.slice(0, maxTokens);
  const truncatedTokenCount = Math.max(0, tokenRecords.length - targets.length);
  const sender = resolveFcmSender(env, options);

  let sentCount = 0;
  let failureCount = 0;
  const removedTokenDocIds: string[] = [];
  let lastErrorCode: string | null = null;
  let retryableFailures = 0;

  for (const target of targets) {
    const res = await sender({ token: target.token, title, body, data });
    if (res.ok) {
      sentCount += 1;
      continue;
    }
    failureCount += 1;
    lastErrorCode = res.errorCode;
    if (res.invalidToken) {
      try {
        await db.deleteDoc(`deviceTokens/${target.id}`);
        removedTokenDocIds.push(target.id);
      } catch {
        // Best-effort cleanup
      }
    } else {
      retryableFailures += 1;
    }
  }

  const backoffMinutes = Math.min(60, Math.pow(2, attempts));
  const shouldRetry = sentCount === 0 && retryableFailures > 0 && attempts < MAX_RETRY_ATTEMPTS;
  const nextStatus: 'sent' | 'no_tokens' | 'failed' = sentCount > 0
    ? 'sent'
    : retryableFailures === 0
      ? 'no_tokens'
      : 'failed';

  await db.updateDoc(path, {
    status: nextStatus,
    attempts,
    sentCount,
    failureCount,
    removedTokenDocIds,
    truncatedTokenCount,
    lastErrorCode,
    updatedAt: now,
    sentAt: nextStatus === 'sent' ? now : null,
    nextRetryAt: shouldRetry
      ? FirestoreTimestamp.fromMillis(now.toMillis() + backoffMinutes * 60_000)
      : null,
  });

  return {
    outboxId,
    status: nextStatus,
    sentCount,
    failureCount,
    removedTokenDocIds,
    truncatedTokenCount,
  };
}

export async function processPendingNotificationOutbox(
  db: FirestoreClient,
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch; senderOverride?: FcmSender; limit?: number } = {},
): Promise<{ processed: number; results: DeliveryResult[] }> {
  const limit = Math.min(options.limit ?? 5, 10);
  const candidates = await db.query(
    OUTBOX_COLLECTION,
    [{ field: 'status', op: 'in', value: ['pending', 'failed'] }],
    limit,
  );
  const nowMs = Date.now();
  const results: DeliveryResult[] = [];
  for (const doc of candidates) {
    const attempts = Number(doc.data?.attempts ?? 0);
    if (attempts >= MAX_RETRY_ATTEMPTS) continue;
    const nextRetry = doc.data?.nextRetryAt;
    const nextRetryMs = nextRetry instanceof FirestoreTimestamp
      ? nextRetry.toMillis()
      : typeof nextRetry === 'string'
        ? Date.parse(nextRetry)
        : 0;
    if (nextRetryMs > nowMs) continue;
    const res = await deliverNotificationOutboxEntry(db, doc.id, env, options);
    results.push(res);
  }
  return { processed: results.length, results };
}
