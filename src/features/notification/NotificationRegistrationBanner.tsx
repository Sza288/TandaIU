import { Linking, StyleSheet, View } from 'react-native';
import ErrorRetryState from '../../components/ErrorRetryState';
import { spacing } from '../../theme';
import { getNotificationRegistrationBannerContent } from './notification.status';
import type { NotificationRegistrationStatus } from './notification.types';

type Props = {
  status: NotificationRegistrationStatus;
  reason: string | null;
  onRetry: () => void;
};

export default function NotificationRegistrationBanner({ status, reason, onRetry }: Props) {
  const content = getNotificationRegistrationBannerContent({ status, reason });
  if (!content) return null;

  if (content.action === 'settings') {
    return (
      <View style={styles.container} pointerEvents="box-none">
        <ErrorRetryState
          message={content.message}
          retryLabel="Buka Pengaturan"
          onRetry={() => {
            void Linking.openSettings().catch(() => undefined);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container} pointerEvents="box-none">
      <ErrorRetryState
        message={content.message}
        onRetry={content.action === 'retry' ? onRetry : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.lg,
    zIndex: 10,
  },
});
