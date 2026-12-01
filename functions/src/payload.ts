export const NOTIFICATION_TYPES = [
  'session_opened',
  'schedule_changed',
  'permit_result',
  'fine_created',
  'payment_success',
  'payment_failed',
  'payment_action_required',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type NotificationData = Record<string, string>;

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_REASON_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

export function isSafeNotificationId(value: unknown): boolean {
  return typeof value === 'string' && SAFE_ID_PATTERN.test(value.trim());
}

function readSafeId(value: unknown): string | null {
  if (!isSafeNotificationId(value)) return null;
  return (value as string).trim();
}

export function isSafeReasonCode(value: unknown): boolean {
  return typeof value === 'string' && SAFE_REASON_CODE_PATTERN.test(value.trim());
}

function readSafeReasonCode(value: unknown): string | null {
  if (!isSafeReasonCode(value)) return null;
  return (value as string).trim();
}

export type BuildNotificationDataInput = {
  type: NotificationType;
  sessionId?: unknown;
  scheduleId?: unknown;
  permitId?: unknown;
  fineId?: unknown;
  paymentId?: unknown;
  reasonCode?: unknown;
};

export function buildNotificationData(input: BuildNotificationDataInput): NotificationData {
  const data: NotificationData = { type: input.type };

  if (input.type === 'session_opened') {
    const sessionId = readSafeId(input.sessionId);
    if (sessionId) data.sessionId = sessionId;
    return data;
  }

  if (input.type === 'schedule_changed') {
    const scheduleId = readSafeId(input.scheduleId);
    if (scheduleId) data.scheduleId = scheduleId;
    return data;
  }

  if (input.type === 'permit_result') {
    const permitId = readSafeId(input.permitId);
    if (permitId) data.permitId = permitId;
    return data;
  }

  if (input.type === 'fine_created') {
    const fineId = readSafeId(input.fineId);
    const sessionId = readSafeId(input.sessionId);
    if (fineId) data.fineId = fineId;
    if (sessionId) data.sessionId = sessionId;
    return data;
  }

  const paymentId = readSafeId(input.paymentId);
  const fineId = readSafeId(input.fineId);
  const sessionId = readSafeId(input.sessionId);
  if (paymentId) data.paymentId = paymentId;
  if (fineId) data.fineId = fineId;
  if (sessionId) data.sessionId = sessionId;

  if (input.type === 'payment_failed' || input.type === 'payment_action_required') {
    const reasonCode = readSafeReasonCode(input.reasonCode);
    if (reasonCode) data.reasonCode = reasonCode;
  }

  return data;
}
