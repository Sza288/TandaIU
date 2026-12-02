import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { FineSummary, LateStatus } from '../../types';
import {
  FINE_STATUS_TONES,
  formatFineAmount,
  getFineStatusPresentation,
} from './fineDetail';
import LateStatusBadge from './LateStatusBadge';
import { getLateStatusPresentation } from './latenessStatus';

type Props = {
  sessionId: string;
  sessionLabel?: string;
  participantName?: string;
  fine?: FineSummary | null;
  lateStatus?: LateStatus | string | null;
  graceDeadlineAt?: string | null;
  loading?: boolean;
  error?: string | null;
};

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValue}>{children}</View>
    </View>
  );
}

export default function FineDetailPanel({
  sessionId,
  sessionLabel,
  participantName,
  fine,
  lateStatus,
  graceDeadlineAt,
  loading = false,
  error = null,
}: Props) {
  if (loading) {
    return (
      <View style={[styles.card, styles.stateContent]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.stateText}>Memuat detail tagihan...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.card, styles.stateContent]}>
        <Ionicons name="alert-circle-outline" size={24} color={colors.danger} />
        <Text style={styles.stateTitle}>Detail tagihan tidak dapat dimuat</Text>
        <Text style={styles.stateText}>{error}</Text>
      </View>
    );
  }

  if (!fine) {
    return (
      <View style={[styles.card, styles.stateContent]}>
        <Ionicons name="document-text-outline" size={24} color={colors.textSecondary} />
        <Text style={styles.stateTitle}>Belum ada tagihan denda</Text>
        <Text style={styles.stateText}>
          Detail tagihan akan muncul bila presensi terlambat menghasilkan denda.
        </Text>
      </View>
    );
  }

  const status = getFineStatusPresentation(fine.status);
  const tone = status ? FINE_STATUS_TONES[status.tone] : null;
  const amount = formatFineAmount(fine.amount);
  const sessionText = sessionLabel?.trim() || sessionId.trim() || fine.sessionId;
  const hasLateStatus = Boolean(getLateStatusPresentation(lateStatus));

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>DETAIL TAGIHAN</Text>
      <Text style={styles.title}>Tagihan Denda</Text>
      <View style={styles.divider} />

      <DetailRow label="Peserta">
        <Text style={styles.value}>{participantName?.trim() || fine.uid}</Text>
      </DetailRow>
      <DetailRow label="Sesi">
        <Text style={styles.value}>{sessionText}</Text>
      </DetailRow>
      <DetailRow label="Nominal">
        <Text style={[styles.value, styles.amount]}>
          {amount ?? '-'}{amount ? ` (${fine.currency})` : ''}
        </Text>
      </DetailRow>
      <DetailRow label="Status tagihan">
        {status && tone ? (
          <View style={[styles.statusBadge, { backgroundColor: tone.background }]}>
            <Text style={[styles.statusText, { color: tone.text }]}>{status.label}</Text>
          </View>
        ) : (
          <Text style={styles.value}>{fine.status}</Text>
        )}
      </DetailRow>
      <DetailRow label="Status keterlambatan">
        {hasLateStatus ? (
          <LateStatusBadge lateStatus={lateStatus} graceDeadlineAt={graceDeadlineAt} />
        ) : (
          <Text style={styles.value}>-</Text>
        )}
      </DetailRow>
      <DetailRow label="Alasan">
        <Text style={styles.value}>{fine.reason.trim() || '-'}</Text>
      </DetailRow>

      <Text style={styles.footer}>
        Data baca saja. Status tagihan diubah oleh backend pembayaran.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  stateContent: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
    gap: spacing.sm,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    minWidth: 96,
  },
  rowValue: {
    flex: 1,
    alignItems: 'flex-end',
  },
  value: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'right',
  },
  amount: {
    color: colors.primaryDeep,
    fontFamily: fonts.bold,
  },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  statusText: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  footer: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  stateText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});
