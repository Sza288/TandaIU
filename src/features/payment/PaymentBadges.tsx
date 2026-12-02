import { StyleSheet, Text, View } from 'react-native';
import { fonts, radius } from '../../theme';
import {
  FINE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type FineStatus,
  type PaymentStatus,
} from './payment.types';
import { FINE_STATUS_TONES, PAYMENT_STATUS_TONES } from './payment.utils';

export function FineStatusBadge({ status }: { status: FineStatus }) {
  const tone = FINE_STATUS_TONES[status];
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: tone.backgroundColor, borderColor: tone.borderColor },
      ]}
    >
      <Text style={[styles.label, { color: tone.textColor }]}>
        {FINE_STATUS_LABELS[status]}
      </Text>
    </View>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const tone = PAYMENT_STATUS_TONES[status];
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: tone.backgroundColor, borderColor: tone.borderColor },
      ]}
    >
      <Text style={[styles.label, { color: tone.textColor }]}>
        {PAYMENT_STATUS_LABELS[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
});
