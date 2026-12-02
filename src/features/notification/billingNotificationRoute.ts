import type { UserRole } from '../auth/authTypes';
import type {
  NotificationNavigationInput,
  NotificationNavigationTarget,
} from './notificationRoute';

export const BILLING_NOTIFICATION_TYPES = [
  'fine_created',
  'payment_success',
  'payment_failed',
  'payment_action_required',
] as const;

export type BillingNotificationType = (typeof BILLING_NOTIFICATION_TYPES)[number];

export type ParsedBillingNotificationPayload =
  | { type: 'fine_created'; fineId: string | null; sessionId: string | null }
  | {
      type: 'payment_success';
      paymentId: string | null;
      fineId: string | null;
      sessionId: string | null;
    }
  | {
      type: 'payment_failed' | 'payment_action_required';
      paymentId: string | null;
      fineId: string | null;
      sessionId: string | null;
      reasonCode: string | null;
    }
  | { type: 'unknown' };

/**
 * Titik injeksi konstanta rute dari modul Olivia (SRS §10).
 * Nilai rute aktual masih blocker sampai berkas konstanta rute Olivia tersedia.
 */
export type BillingNotificationRoutes = {
  fineDetailHref: (fineId: string) => string;
  finesListHref?: () => string;
  paymentHistoryHref: (paymentId?: string | null) => string;
};

export type BillingNotificationNavigationInput = NotificationNavigationInput & {
  routes?: BillingNotificationRoutes | null;
};

function readSafeId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(trimmed) ? trimmed : null;
}

function readSafeReasonCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_.-]{1,64}$/.test(trimmed) ? trimmed : null;
}

function readSafeAppHref(href: unknown): string | null {
  if (typeof href !== 'string') return null;
  const trimmed = href.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('..')) {
    return null;
  }
  return trimmed;
}

export function parseBillingNotificationPayload(
  data?: Record<string, unknown> | null,
): ParsedBillingNotificationPayload {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { type: 'unknown' };

  const type = typeof data.type === 'string' ? data.type.trim() : '';
  if (type === 'fine_created') {
    return {
      type,
      fineId: readSafeId(data.fineId),
      sessionId: readSafeId(data.sessionId),
    };
  }
  if (type === 'payment_success') {
    return {
      type,
      paymentId: readSafeId(data.paymentId),
      fineId: readSafeId(data.fineId),
      sessionId: readSafeId(data.sessionId),
    };
  }
  if (type === 'payment_failed' || type === 'payment_action_required') {
    return {
      type,
      paymentId: readSafeId(data.paymentId),
      fineId: readSafeId(data.fineId),
      sessionId: readSafeId(data.sessionId),
      reasonCode: readSafeReasonCode(data.reasonCode),
    };
  }
  return { type: 'unknown' };
}

function canReceiveBillingRoute(role: UserRole | null): boolean {
  return role === 'praktikan';
}

export function resolveBillingNotificationNavigation(
  input: BillingNotificationNavigationInput,
): NotificationNavigationTarget {
  const payload = parseBillingNotificationPayload(input.data);
  if (payload.type === 'unknown') return { kind: 'ignore' };
  if (!input.isAuthenticated || !input.role) return { kind: 'defer' };
  if (!canReceiveBillingRoute(input.role)) return { kind: 'ignore' };
  if (!input.routes) return { kind: 'ignore' };

  if (payload.type === 'fine_created') {
    const rawHref = payload.fineId
      ? input.routes.fineDetailHref(payload.fineId)
      : input.routes.finesListHref?.();
    const safeHref = readSafeAppHref(rawHref);
    return safeHref ? { kind: 'navigate', href: safeHref } : { kind: 'ignore' };
  }

  const safeHref = readSafeAppHref(input.routes.paymentHistoryHref(payload.paymentId));
  return safeHref ? { kind: 'navigate', href: safeHref } : { kind: 'ignore' };
}
