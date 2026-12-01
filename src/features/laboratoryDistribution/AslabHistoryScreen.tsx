import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ScreenHeader from '../../components/ScreenHeader';
import StatusBadge from '../../components/StatusBadge';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateLong, formatTimeRange } from '../../utils/format';
import { getCourseById } from '../../utils/academic';
import { getMeetingNumber } from '../../utils/session';
import { goBackOr } from '../crud/crud.utils';
import type { FineSummary } from '../../types';
import {
  resolveMockStudentName,
  subscribeToFinancialHistory,
  type FinancialHistoryData,
  type FinancialHistoryMode,
} from './financialHistory';

const MODES: { key: FinancialHistoryMode; label: string }[] = [
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
];

const FINE_STATUS: Record<FineSummary['status'], { label: string; bg: string; fg: string }> = {
  unpaid: { label: 'Belum Bayar', bg: colors.warningBg, fg: colors.warning },
  pending: { label: 'Menunggu', bg: colors.warningBg, fg: colors.warning },
  paid: { label: 'Lunas', bg: colors.successBg, fg: colors.success },
  failed: { label: 'Gagal', bg: colors.dangerBg, fg: colors.danger },
  cancelled: { label: 'Dibatalkan', bg: colors.neutralBg, fg: colors.neutral },
};

function formatRupiah(amount: number): string {
  return `Rp ${amount}`;
}

export default function AslabHistoryScreen() {
  const router = useRouter();
  const { data: sessions } = useSessions();
  const [mode, setMode] = useState<FinancialHistoryMode>('minggu');
  const [financial, setFinancial] = useState<FinancialHistoryData>({
    fines: [],
    payments: [],
  });

  const rangeDays = mode === 'hari' ? 1 : mode === 'minggu' ? 7 : 30;

  const closedSessions = useMemo(() => {
    const from = new Date();
    from.setDate(from.getDate() - rangeDays);
    const fromTime = from.getTime();
    return sessions
      .filter((session) => session.status === 'ditutup' && Date.parse(session.startsAt) >= fromTime)
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }, [rangeDays, sessions]);

  useEffect(() => {
    const from = new Date();
    from.setDate(from.getDate() - rangeDays);
    const unsubscribe = subscribeToFinancialHistory(
      { from: from.toISOString(), to: new Date().toISOString(), mode },
      setFinancial,
    );
    return unsubscribe;
  }, [mode, rangeDays]);

  const totalDenda = financial.fines.reduce((sum, fine) => sum + fine.amount, 0);
  const isEmpty = closedSessions.length === 0 && financial.fines.length === 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Riwayat Laboratorium"
        onBack={() => goBackOr(router, '/aslab' as Href)}
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.modeRow}>
          {MODES.map((item) => {
            const active = item.key === mode;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setMode(item.key)}
                style={[styles.modeChip, active && styles.modeChipActive]}
              >
                <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.summaryPanel}>
          <Text style={styles.summaryLabel}>Total denda</Text>
          <Text style={styles.summaryValue}>{formatRupiah(totalDenda)}</Text>
          <Text style={styles.summaryCaption}>
            {financial.fines.length} tagihan pada rentang {mode}.
          </Text>
        </View>

        {isEmpty ? (
          <View style={styles.emptyCard}>
            <Ionicons name="time-outline" size={36} color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>Belum ada riwayat</Text>
            <Text style={styles.emptyBody}>
              Sesi yang ditutup dan tagihan denda pada rentang ini akan muncul di sini.
            </Text>
          </View>
        ) : null}

        {closedSessions.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Aktivitas sesi</Text>
            {closedSessions.map((session) => {
              const course = getCourseById(session.courseId);
              return (
                <View key={session.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardIconWrap}>
                      <Ionicons name="document-text-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={styles.cardCopy}>
                      <Text style={styles.cardEyebrow}>
                        {course ? `Semester ${course.semester} · ` : ''}Pertemuan {getMeetingNumber(session, sessions)}
                      </Text>
                      <Text style={styles.cardTitle}>{session.practicumName}</Text>
                      <Text style={styles.cardMeta}>Kelas {session.className}</Text>
                    </View>
                    <StatusBadge status={session.status} />
                  </View>

                  <View style={styles.divider} />

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Ionicons name="calendar-outline" size={13} color={colors.primary} />
                      <Text style={styles.metaText}>{formatDateLong(session.startsAt)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Ionicons name="time-outline" size={13} color={colors.primary} />
                      <Text style={styles.metaText}>
                        {formatTimeRange(session.startsAt, session.endsAt)}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </>
        ) : null}

        {financial.fines.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Riwayat keuangan</Text>
            {financial.fines.map((fine) => {
              const badge = FINE_STATUS[fine.status];
              return (
                <View key={fine.fineId} style={styles.fineRow}>
                  <View style={styles.fineCopy}>
                    <Text style={styles.fineName}>{resolveMockStudentName(fine.uid)}</Text>
                    <Text style={styles.metaText}>Denda keterlambatan</Text>
                  </View>
                  <View style={styles.fineRight}>
                    <Text style={styles.fineAmount}>{formatRupiah(fine.amount)}</Text>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modeChip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  modeChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  modeChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  modeChipTextActive: {
    color: colors.primaryDark,
  },
  summaryPanel: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 4,
    ...shadows.card,
  },
  summaryLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  summaryValue: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 28,
  },
  summaryCaption: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  sectionTitle: {
    marginTop: spacing.sm,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
    ...shadows.card,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cardIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  cardCopy: {
    flex: 1,
    gap: 3,
  },
  cardEyebrow: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  cardMeta: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  fineRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  fineCopy: {
    flex: 1,
    gap: 3,
  },
  fineName: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  fineRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  fineAmount: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  emptyCard: {
    padding: spacing.xl,
    gap: spacing.sm,
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
  },
});
