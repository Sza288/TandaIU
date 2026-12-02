import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import type { Payment, VerifyPaymentResponse } from '../features/payment/payment.types';
import { verifyPayment } from '../services/paymentService';

const DEFAULT_COOLDOWN_MS = 5_000;

export type SyncPendingPaymentsOptions = {
  payments: Pick<Payment, 'id' | 'status'>[];
  verify?: (paymentId: string) => Promise<VerifyPaymentResponse>;
  lastAttemptById: Map<string, number>;
  nowMs?: number;
  cooldownMs?: number;
  force?: boolean;
};

/**
 * Memverifikasi daftar transaksi berstatus `pending` ke backend `verifyPayment`
 * tanpa pernah mengubah status menjadi sukses di sisi client.
 */
export async function syncPendingPayments({
  payments,
  verify = verifyPayment,
  lastAttemptById,
  nowMs = Date.now(),
  cooldownMs = DEFAULT_COOLDOWN_MS,
  force = false,
}: SyncPendingPaymentsOptions): Promise<VerifyPaymentResponse[]> {
  const pendingIds = Array.from(
    new Set(
      payments
        .filter((item) => item.status === 'pending' && item.id.trim().length > 0)
        .map((item) => item.id),
    ),
  );
  if (pendingIds.length === 0) return [];

  const results: VerifyPaymentResponse[] = [];
  for (const paymentId of pendingIds) {
    const previous = lastAttemptById.get(paymentId) ?? 0;
    if (!force && nowMs - previous < cooldownMs) continue;
    lastAttemptById.set(paymentId, nowMs);
    try {
      const result = await verify(paymentId);
      results.push(result);
    } catch {
      // Abaikan kegagalan sementara pada auto-sync latar belakang; pengguna tetap
      // dapat menekan Periksa Status atau pull-to-refresh untuk melihat pesan error.
    }
  }
  return results;
}

/**
 * Menyinkronkan transaksi `pending` secara otomatis ke backend saat layar dibuka
 * dan saat pengguna kembali dari halaman/tab Midtrans (window focus / visibility
 * pada Web atau AppState active pada Android/iOS).
 */
export function usePendingPaymentSync(
  payments: Pick<Payment, 'id' | 'status'>[],
  onVerified?: (results: VerifyPaymentResponse[]) => void,
): { syncNow: () => Promise<VerifyPaymentResponse[]> } {
  const paymentsRef = useRef(payments);
  const onVerifiedRef = useRef(onVerified);
  const lastAttemptRef = useRef<Map<string, number>>(new Map());
  const inFlightRef = useRef(false);

  useEffect(() => {
    paymentsRef.current = payments;
    onVerifiedRef.current = onVerified;
  });

  const pendingKey = payments
    .filter((item) => item.status === 'pending')
    .map((item) => item.id)
    .sort()
    .join(',');

  const runSync = useCallback(async (force = false): Promise<VerifyPaymentResponse[]> => {
    if (inFlightRef.current) return [];
    const currentPending = paymentsRef.current.filter((item) => item.status === 'pending');
    if (currentPending.length === 0) return [];
    inFlightRef.current = true;
    try {
      const results = await syncPendingPayments({
        payments: currentPending,
        lastAttemptById: lastAttemptRef.current,
        force,
      });
      if (results.length > 0) {
        onVerifiedRef.current?.(results);
      }
      return results;
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!pendingKey) return undefined;
    void runSync(false);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handleFocus = () => {
        void runSync(false);
      };
      const handleVisibility = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          void runSync(false);
        }
      };
      window.addEventListener('focus', handleFocus);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibility);
      }
      return () => {
        window.removeEventListener('focus', handleFocus);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibility);
        }
      };
    }

    let previousState: AppStateStatus = (AppState.currentState as AppStateStatus | null | undefined) ?? 'active';
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (previousState !== 'active' && nextState === 'active') {
        void runSync(false);
      }
      previousState = nextState;
    });
    return () => subscription.remove();
  }, [pendingKey, runSync]);

  const syncNow = useCallback(() => runSync(true), [runSync]);
  return { syncNow };
}
