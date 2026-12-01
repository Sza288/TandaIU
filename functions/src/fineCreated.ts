import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { createAdminDeps, createAdminLogger, describeError, type NotificationDeps } from './admin';
import { FUNCTIONS_REGION } from './config';
import { buildFineCreatedMessage } from './messages';
import { buildNotificationData } from './payload';
import {
  collectFineRecipientUid,
  isFineCreatedChange,
  type FirestoreChange,
  type FirestoreData,
} from './recipients';
import { sendNotificationToUids } from './sendTokens';

export type FineCreatedInput = {
  fineId: string;
  change: FirestoreChange;
};

export async function handleFineCreated(
  input: FineCreatedInput,
  deps: NotificationDeps,
): Promise<void> {
  try {
    if (!isFineCreatedChange(input.change)) return;

    const after = input.change.after;
    if (!after) return;

    const uid = collectFineRecipientUid(after);
    if (!uid) return;

    const sessionId = typeof after.sessionId === 'string' ? after.sessionId.trim() : '';
    const session = sessionId ? await deps.getSession(sessionId) : null;
    const message = buildFineCreatedMessage({
      amount: after.amount,
      practicumName: session?.practicumName,
      courseId: session?.courseId ?? after.courseId,
      className: session?.className,
    });

    await sendNotificationToUids({
      uids: [uid],
      title: message.title,
      body: message.body,
      data: buildNotificationData({
        type: 'fine_created',
        fineId: input.fineId,
        sessionId,
      }),
      sender: deps.sender,
      tokenStore: deps.tokenStore,
      logger: deps.logger,
    });
  } catch (error) {
    deps.logger.error(`fineCreated gagal: ${describeError(error)}`);
  }
}

export const fineCreated = onDocumentCreated(
  { document: 'fines/{fineId}', region: FUNCTIONS_REGION },
  async (event) => {
    const logger = createAdminLogger();
    try {
      const after = (event.data?.data() ?? null) as FirestoreData | null;
      await handleFineCreated(
        { fineId: event.params.fineId, change: { before: null, after } },
        createAdminDeps(logger),
      );
    } catch (error) {
      logger.error(`fineCreated gagal: ${describeError(error)}`);
    }
  },
);
