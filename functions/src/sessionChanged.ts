import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { createAdminDeps, createAdminLogger, describeError, type NotificationDeps } from './admin';
import { FUNCTIONS_REGION } from './config';
import { buildScheduleChangedMessage } from './messages';
import { buildNotificationData } from './payload';
import {
  changedSessionRescheduleFields,
  collectEnrollmentUids,
  describeSessionRescheduleChanges,
  isSessionRescheduled,
  type FirestoreChange,
  type FirestoreData,
} from './recipients';
import { sendNotificationToUids } from './sendTokens';

export type SessionChangedInput = {
  sessionId: string;
  change: FirestoreChange;
};

export async function handleSessionChanged(
  input: SessionChangedInput,
  deps: NotificationDeps,
): Promise<void> {
  try {
    if (!isSessionRescheduled(input.change)) return;

    const after = input.change.after;
    if (!after) return;

    const classId = typeof after.classId === 'string' ? after.classId : '';
    const uids = collectEnrollmentUids(await deps.listEnrollments(classId), classId);
    if (uids.length === 0) return;

    const changedFields = changedSessionRescheduleFields(input.change);
    const message = buildScheduleChangedMessage({
      courseId: after.courseId,
      practicumName: after.practicumName,
      className: after.className,
      changes: describeSessionRescheduleChanges(changedFields),
    });

    await sendNotificationToUids({
      uids,
      title: message.title,
      body: message.body,
      data: buildNotificationData({ type: 'schedule_changed', scheduleId: after.scheduleId }),
      sender: deps.sender,
      tokenStore: deps.tokenStore,
      logger: deps.logger,
    });
  } catch (error) {
    deps.logger.error(`sessionChanged gagal: ${describeError(error)}`);
  }
}

export const sessionChanged = onDocumentUpdated(
  { document: 'sessions/{sessionId}', region: FUNCTIONS_REGION },
  async (event) => {
    const logger = createAdminLogger();
    try {
      const before = (event.data?.before.data() ?? null) as FirestoreData | null;
      const after = (event.data?.after.data() ?? null) as FirestoreData | null;
      await handleSessionChanged(
        { sessionId: event.params.sessionId, change: { before, after } },
        createAdminDeps(logger),
      );
    } catch (error) {
      logger.error(`sessionChanged gagal: ${describeError(error)}`);
    }
  },
);
