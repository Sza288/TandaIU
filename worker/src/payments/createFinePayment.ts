import type { WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { FirestoreTimestamp } from '../firestore/codec.js';
import type { FirestoreClient } from '../firestore/restClient.js';
import { randomFirestoreId, randomHex } from '../utils/base64.js';
import { applyFineTransition } from './fineTransitions.js';
import {
  createSnapTransaction,
  getMidtransConfig,
  MidtransRequestError,
  type MidtransConfig,
  type SnapTransactionInput,
  type SnapTransactionResult,
} from './midtrans.js';
import {
  isFineStatus,
  parsePositiveInteger,
  type CreateFinePaymentResponse,
  type FineStatus,
} from './types.js';

const FINE_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

type PaymentAttempt = {
  paymentId: string;
  gatewayOrderId: string;
  amount: number;
  customerName: string;
  customerEmail: string;
  reused: boolean;
  transactionToken?: string;
  redirectUrl?: string;
  paymentStatus: 'pending';
};

export type CreateFinePaymentDeps = {
  db: FirestoreClient;
  env: WorkerEnv;
  createSnap?: (input: SnapTransactionInput, config: MidtransConfig) => Promise<SnapTransactionResult>;
  fetchImpl?: typeof fetch;
};

function buildOrderId(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = randomHex(6).toUpperCase();
  return `TND-${timestamp}-${random}`;
}

function readToken(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function handleCreateFinePayment(
  auth: { uid: string } | undefined,
  rawData: unknown,
  deps: CreateFinePaymentDeps,
): Promise<CreateFinePaymentResponse> {
  if (!auth) throw new ApiError('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  if (typeof rawData !== 'object' || rawData === null || Array.isArray(rawData)) {
    throw new ApiError('invalid-argument', 'Data permintaan tidak valid.');
  }
  const fineId = typeof (rawData as Record<string, unknown>).fineId === 'string'
    ? String((rawData as Record<string, unknown>).fineId).trim()
    : '';
  if (!FINE_ID_PATTERN.test(fineId)) {
    throw new ApiError('invalid-argument', 'Identitas tagihan tidak valid.');
  }

  const { db, env } = deps;
  const profileSnapshot = await db.getDoc(`users/${uid}`);
  const profile = profileSnapshot.data;
  if (!profileSnapshot.exists || profile?.role !== 'praktikan') {
    throw new ApiError('permission-denied', 'Hanya praktikan pemilik tagihan yang dapat membayar.');
  }

  const finePath = `fines/${fineId}`;
  const lockPath = `paymentLocks/${fineId}`;

  const attempt = await db.runTransaction(async (tx): Promise<PaymentAttempt> => {
    const fineSnapshot = await tx.get(finePath);
    if (!fineSnapshot.exists || !fineSnapshot.data) {
      throw new ApiError('not-found', 'Tagihan tidak ditemukan.');
    }
    const fine = fineSnapshot.data;
    if (fine.uid !== uid) {
      throw new ApiError('permission-denied', 'Tagihan ini bukan milik akun yang sedang masuk.');
    }
    if (!isFineStatus(fine.status)) {
      throw new ApiError('failed-precondition', 'Status tagihan tidak valid.');
    }
    const fineStatus = fine.status as FineStatus;
    if (fineStatus === 'cancelled') {
      throw new ApiError('failed-precondition', 'Tagihan sudah dibatalkan dan tidak dapat dibayar.');
    }
    if (fineStatus === 'paid') {
      throw new ApiError('failed-precondition', 'Tagihan sudah lunas.');
    }
    // Nominal selalu diambil dari Firestore, tidak pernah dari payload frontend.
    const amount = parsePositiveInteger(fine.amount);
    if (!amount || fine.currency !== 'IDR') {
      throw new ApiError('failed-precondition', 'Nominal atau mata uang tagihan tidak valid.');
    }
    const sessionId = typeof fine.sessionId === 'string' ? fine.sessionId : '';
    if (!sessionId) {
      throw new ApiError('failed-precondition', 'Tagihan tidak terhubung dengan sesi.');
    }

    const lockSnapshot = await tx.get(lockPath);
    const lock = lockSnapshot.data;
    const activePaymentId = typeof lock?.activePaymentId === 'string' ? lock.activePaymentId : '';
    if (activePaymentId) {
      const activePath = `payments/${activePaymentId}`;
      const activeSnapshot = await tx.get(activePath);
      const active = activeSnapshot.data;
      if (activeSnapshot.exists && active?.status === 'pending') {
        const token = readToken(active.transactionToken);
        const redirectUrl = readToken(active.redirectUrl);
        if (token && redirectUrl) {
          return {
            paymentId: activePaymentId,
            gatewayOrderId: readToken(active.gatewayOrderId),
            amount,
            customerName: typeof profile.name === 'string' ? profile.name : '',
            customerEmail: typeof profile.email === 'string' ? profile.email : '',
            reused: true,
            transactionToken: token,
            redirectUrl,
            paymentStatus: 'pending',
          };
        }
        tx.update(activePath, {
          status: 'failed',
          actionRequired: false,
          failureReason: 'STALE_PENDING_PAYMENT',
          updatedAt: FirestoreTimestamp.now(),
        });
      }
    }

    const paymentId = randomFirestoreId();
    const paymentPath = `payments/${paymentId}`;
    const gatewayOrderId = buildOrderId();
    const now = FirestoreTimestamp.now();

    tx.set(
      paymentPath,
      {
        fineId,
        uid,
        sessionId,
        gateway: 'midtrans',
        gatewayOrderId,
        status: 'pending',
        amount,
        currency: 'IDR',
        createdAt: now,
        updatedAt: now,
        actionRequired: true,
        transactionToken: null,
        redirectUrl: null,
      },
      { createOnly: true },
    );
    tx.set(
      lockPath,
      {
        fineId,
        uid,
        activePaymentId: paymentId,
        updatedAt: now,
      },
      { createOnly: !lockSnapshot.exists },
    );
    const transition = applyFineTransition(tx, finePath, fineStatus, 'payment_pending', {
      actorUid: 'system',
      paymentId,
      now,
    });
    if (!transition.changed && fineStatus === 'pending') {
      tx.update(finePath, {
        pendingPaymentId: paymentId,
        updatedAt: now,
      });
    }

    tx.set(`paymentAuditLogs/${randomFirestoreId()}`, {
      action: 'payment_created',
      actorUid: uid,
      actorRole: 'praktikan',
      targetType: 'payment',
      targetId: paymentId,
      paymentId,
      fineId,
      uid,
      sessionId,
      source: 'create',
      gatewayOrderId,
      gatewayStatus: 'pending',
      paymentStatusBefore: null,
      paymentStatusAfter: 'pending',
      fineStatusBefore: fineStatus,
      fineStatusAfter: transition.nextStatus,
      duplicate: false,
      reconciliationRequired: false,
      reasonCode: null,
      createdAt: now,
    });

    return {
      paymentId,
      gatewayOrderId,
      amount,
      customerName: typeof profile.name === 'string' ? profile.name : '',
      customerEmail: typeof profile.email === 'string' ? profile.email : '',
      reused: false,
      paymentStatus: 'pending',
    };
  });

  if (attempt.reused && attempt.transactionToken && attempt.redirectUrl) {
    return {
      paymentId: attempt.paymentId,
      gatewayOrderId: attempt.gatewayOrderId,
      transactionToken: attempt.transactionToken,
      redirectUrl: attempt.redirectUrl,
      paymentStatus: 'pending',
    };
  }

  const config = getMidtransConfig(env);
  const createSnap = deps.createSnap
    ?? ((input: SnapTransactionInput, cfg: MidtransConfig) =>
      createSnapTransaction(input, cfg, deps.fetchImpl));

  try {
    const snap = await createSnap(
      {
        orderId: attempt.gatewayOrderId,
        amount: attempt.amount,
        fineId,
        customerName: attempt.customerName,
        customerEmail: attempt.customerEmail,
      },
      config,
    );

    const now = FirestoreTimestamp.now();
    await db.updateDoc(`payments/${attempt.paymentId}`, {
      transactionToken: snap.token,
      redirectUrl: snap.redirectUrl,
      snapCreatedAt: now,
      updatedAt: now,
    });

    return {
      paymentId: attempt.paymentId,
      gatewayOrderId: attempt.gatewayOrderId,
      transactionToken: snap.token,
      redirectUrl: snap.redirectUrl,
      paymentStatus: 'pending',
    };
  } catch (error) {
    const safeCode = error instanceof MidtransRequestError
      ? error.safeCode
      : 'SNAP_UNAVAILABLE';
    await db.runTransaction(async (tx) => {
      const paymentPath = `payments/${attempt.paymentId}`;
      const paymentSnapshot = await tx.get(paymentPath);
      const payment = paymentSnapshot.data;
      if (!paymentSnapshot.exists || payment?.status !== 'pending') return;

      const fineSnapshot = await tx.get(finePath);
      const fine = fineSnapshot.data;
      const now = FirestoreTimestamp.now();
      tx.update(paymentPath, {
        status: 'failed',
        actionRequired: false,
        failureReason: safeCode,
        updatedAt: now,
      });
      tx.delete(lockPath);
      if (fineSnapshot.exists && isFineStatus(fine?.status)) {
        applyFineTransition(tx, finePath, fine.status, 'payment_failed', {
          actorUid: 'system',
          paymentId: attempt.paymentId,
          now,
        });
      }
    });

    throw new ApiError(
      'unavailable',
      'Transaksi pembayaran belum dapat dibuat. Silakan coba lagi beberapa saat lagi.',
    );
  }
}
