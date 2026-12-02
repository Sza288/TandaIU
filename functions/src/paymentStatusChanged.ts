import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { createAdminDeps, createAdminLogger, describeError, type NotificationDeps } from './admin';
import { FUNCTIONS_REGION } from './config';
import {
  buildPaymentActionRequiredMessage,
  buildPaymentFailedMessage,
  buildPaymentSuccessMessage,
} from './messages';
import { buildNotificationData } from './payload';
import {
  collectPaymentRecipientUid,
  getPaymentNotificationEvent,
  type FirestoreChange,
  type FirestoreData,
} from './recipients';
import { sendNotificationToUids } from './sendTokens';

export type PaymentStatusChangedInput = {
  paymentId: string;
  change: FirestoreChange;
  reasonCode?: unknown;
};

export async function handlePaymentStatusChanged(
  input: PaymentStatusChangedInput,
  deps: NotificationDeps,
): Promise<void> {
  try {
    const eventType = getPaymentNotificationEvent(input.change);
    if (!eventType) return;

    const after = input.change.after;
    if (!after) return;

    const uid = collectPaymentRecipientUid(after);
    if (!uid) return;

    const fineId = typeof after.fineId === 'string' ? after.fineId.trim() : '';
    const sessionId = typeof after.sessionId === 'string' ? after.sessionId.trim() : '';
    const reasonCode = input.reasonCode ?? after.reasonCode;
    const session = sessionId ? await deps.getSession(sessionId) : null;

    const messageContext = {
      amount: after.amount,
      practicumName: session?.practicumName,
      courseId: session?.courseId ?? after.courseId,
      className: session?.className,
    };

    const message =
      eventType === 'payment_success'
        ? buildPaymentSuccessMessage(messageContext)
        : eventType === 'payment_failed'
          ? buildPaymentFailedMessage({ ...messageContext, status: after.status })
          : buildPaymentActionRequiredMessage(messageContext);

    const data =
      eventType === 'payment_success'
        ? buildNotificationData({
            type: 'payment_success',
            paymentId: input.paymentId,
            fineId,
            sessionId,
          })
        : buildNotificationData({
            type: eventType,
            paymentId: input.paymentId,
            fineId,
            sessionId,
            reasonCode,
          });

    await sendNotificationToUids({
      uids: [uid],
      title: message.title,
      body: message.body,
      data,
      sender: deps.sender,
      tokenStore: deps.tokenStore,
      logger: deps.logger,
    });
  } catch (error) {
    deps.logger.error(`paymentStatusChanged gagal: ${describeError(error)}`);
  }
}

export const paymentStatusChanged = onDocumentWritten(
  { document: 'payments/{paymentId}', region: FUNCTIONS_REGION },
  async (event) => {
    const logger = createAdminLogger();
    try {
      const before = (event.data?.before.data() ?? null) as FirestoreData | null;
      const after = (event.data?.after.data() ?? null) as FirestoreData | null;
      await handlePaymentStatusChanged(
        { paymentId: event.params.paymentId, change: { before, after } },
        createAdminDeps(logger),
      );
    } catch (error) {
      logger.error(`paymentStatusChanged gagal: ${describeError(error)}`);
    }
  },
);
