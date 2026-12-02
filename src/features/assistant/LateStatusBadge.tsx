import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, spacing } from '../../theme';
import type { LateStatus } from '../../types';
import {
  formatGraceDeadlineLabel,
  getLateStatusPresentation,
  LATE_STATUS_TONES,
} from './latenessStatus';

type Props = {
  lateStatus?: LateStatus | string | null;
  graceDeadlineAt?: string | null;
};

export default function LateStatusBadge({ lateStatus, graceDeadlineAt }: Props) {
  const presentation = getLateStatusPresentation(lateStatus);
  if (!presentation) return null;

  const tone = LATE_STATUS_TONES[presentation.tone];
  const deadline = formatGraceDeadlineLabel(graceDeadlineAt);

  return (
    <View style={styles.wrapper}>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`Status keterlambatan: ${presentation.label}`}
        style={[styles.badge, { backgroundColor: tone.background }]}
      >
        <Ionicons
          name={presentation.tone === 'success' ? 'checkmark-circle' : 'time-outline'}
          size={12}
          color={tone.text}
        />
        <Text style={[styles.badgeText, { color: tone.text }]}>{presentation.label}</Text>
      </View>
      {deadline ? (
        <Text style={styles.deadlineText} accessibilityLabel={deadline}>
          {deadline}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'flex-end',
    gap: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  deadlineText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
});
