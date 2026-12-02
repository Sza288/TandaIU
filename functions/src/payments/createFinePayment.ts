import { randomBytes } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getAdminFirestore } from '../admin.js';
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

const midtransServerKey = defineSecret('MIDTRANS_SERVER_KEY');

const REGION = 'us-central1';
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
  db: Firestore;
  getServerKey: () => string;
  createSnap: (input: SnapTransactionInput, config: MidtransConfig) => Promise<SnapTransactionResult>;
  env?: NodeJS.ProcessEnv;
};

function fail(
  code:
    | 'unauthenticated'
    | 'invalid-argument'
    | 'permission-denied'
    | 'not-found'
    | 'failed-precondition'
    | 'unavailable'
    | 'internal',
  message: string,
): never {
  throw new HttpsError(code, message);
}

function buildOrderId(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = randomBytes(6).toString('hex').toUpperCase();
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
  if (!auth) fail('unauthenticated', 'Autentikasi diperlukan.');
  const uid = auth.uid;
  const data = rawData;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    fail('invalid-argument', 'Data permintaan tidak valid.');
  }
  const fineId = typeof (data as Record<string, unknown>).fineId === 'string'
    ? String((data as Record<string, unknown>).fineId).trim()
    : '';
  if (!FINE_ID_PATTERN.test(fineId)) {
    fail('invalid-argument', 'Identitas tagihan tidak valid.');
  }

  const { db } = deps;
  const profileSnapshot = await db.doc(`users/${uid}`).get();
  const profile = profileSnapshot.data();
  if (!profileSnapshot.exists || profile?.role !== 'praktikan') {
    fail('permission-denied', 'Hanya praktikan pemilik tagihan yang dapat membayar.');
  }

  const fineRef = db.doc(`fines/${fineId}`);
  const lockRef = db.doc(`paymentLocks/${fineId}`);

  const attempt = await db.runTransaction(async (transaction): Promise<PaymentAttempt> => {
    const fineSnapshot = await transaction.get(fineRef);
    if (!fineSnapshot.exists) fail('not-found', 'Tagihan tidak ditemukan.');
    const fine = fineSnapshot.data() ?? {};
    if (fine.uid !== uid) {
      fail('permission-denied', 'Tagihan ini bukan milik akun yang sedang masuk.');
    }
    if (!isFineStatus(fine.status)) {
      fail('failed-precondition', 'Status tagihan tidak valid.');
    }
    const fineStatus = fine.status as FineStatus;
    if (fineStatus === 'cancelled') {
      fail('failed-precondition', 'Tagihan sudah dibatalkan dan tidak dapat dibayar.');
    }
    if (fineStatus === 'paid') {
      fail('failed-precondition', 'Tagihan sudah lunas.');
    }
    const amount = parsePositiveInteger(fine.amount);
    if (!amount || fine.currency !== 'IDR') {
      fail('failed-precondition', 'Nominal atau mata uang tagihan tidak valid.');
    }
    const sessionId = typeof fine.sessionId === 'string' ? fine.sessionId : '';
    if (!sessionId) fail('failed-precondition', 'Tagihan tidak terhubung dengan sesi.');

    const lockSnapshot = await transaction.get(lockRef);
    const lock = lockSnapshot.data();
    const activePaymentId = typeof lock?.activePaymentId === 'string'
      ? lock.activePaymentId
      : '';
    if (activePaymentId) {
      const activeRef = db.doc(`payments/${activePaymentId}`);
      const activeSnapshot = await transaction.get(activeRef);
      const active = activeSnapshot.data();
      if (activeSnapshot.exists && active?.status === 'pending') {
        const token = readToken(active.transactionToken);
        const redirectUrl = readToken(active.redirectUrl);
        if (token && redirectUrl) {
          return {
            paymentId: activeRef.id,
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
        // Transaksi setengah jadi (mis. Functions berhenti setelah menulis
        // payment sebelum Snap). Tandai gagal agar percobaan baru aman.
        transaction.update(activeRef, {
          status: 'failed',
          actionRequired: false,
          failureReason: 'STALE_PENDING_PAYMENT',
          updatedAt: Timestamp.now(),
        });
      }
    }

    const paymentRef = db.collection('payments').doc();
    const gatewayOrderId = buildOrderId();
    const now = Timestamp.now();
    transaction.set(paymentRef, {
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
    });
    transaction.set(lockRef, {
      fineId,
      uid,
      activePaymentId: paymentRef.id,
      updatedAt: now,
    });
    const transition = applyFineTransition(transaction, fineRef, fineStatus, 'payment_pending', {
      actorUid: 'system',
      paymentId: paymentRef.id,
      now,
    });
    if (!transition.changed && fineStatus === 'pending') {
      transaction.update(fineRef, {
        pendingPaymentId: paymentRef.id,
        updatedAt: now,
      });
    }

    return {
      paymentId: paymentRef.id,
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

  const config = getMidtransConfig(deps.getServerKey(), deps.env);
  try {
    const snap = await deps.createSnap({
      orderId: attempt.gatewayOrderId,
      amount: attempt.amount,
      fineId,
      customerName: attempt.customerName,
      customerEmail: attempt.customerEmail,
    }, config);

    await db.doc(`payments/${attempt.paymentId}`).update({
      transactionToken: snap.token,
      redirectUrl: snap.redirectUrl,
      snapCreatedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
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
    await db.runTransaction(async (transaction) => {
      const paymentRef = db.doc(`payments/${attempt.paymentId}`);
      const paymentSnapshot = await transaction.get(paymentRef);
      const payment = paymentSnapshot.data();
      if (!paymentSnapshot.exists || payment?.status !== 'pending') return;

      const fineSnapshot = await transaction.get(fineRef);
      const fine = fineSnapshot.data();
      const now = Timestamp.now();
      transaction.update(paymentRef, {
        status: 'failed',
        actionRequired: false,
        failureReason: safeCode,
        updatedAt: now,
      });
      transaction.delete(lockRef);
      if (fineSnapshot.exists && isFineStatus(fine?.status)) {
        applyFineTransition(transaction, fineRef, fine.status, 'payment_failed', {
          actorUid: 'system',
          paymentId: attempt.paymentId,
          now,
        });
      }
    });

    fail(
      'unavailable',
      'Transaksi pembayaran belum dapat dibuat. Silakan coba lagi beberapa saat lagi.',
    );
  }
}

export const createFinePayment = onCall(
  { region: REGION, secrets: [midtransServerKey] },
  async (request): Promise<CreateFinePaymentResponse> => handleCreateFinePayment(
    request.auth ? { uid: request.auth.uid } : undefined,
    request.data,
    {
      db: getAdminFirestore(),
      getServerKey: () => midtransServerKey.value(),
      createSnap: createSnapTransaction,
    },
  ),
);
