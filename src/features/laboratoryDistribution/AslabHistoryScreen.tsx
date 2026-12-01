import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import StatusBadge from '../../components/StatusBadge';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateLong, formatTimeRange } from '../../utils/format';
import { getCourseById } from '../../utils/academic';
import { getMeetingNumber } from '../../utils/session';
import type { FineSummary } from '../../types';
import {
  resolveMockSessionMeta,
  resolveMockStudentName,
  subscribeToFinancialHistory,
  type FinancialHistoryData,
  type FinancialHistoryMode,
} from './financialHistory';

type HistoryTab = 'denda' | 'sesi';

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
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export default function AslabHistoryScreen() {
  const { data: sessions } = useSessions();
  const laboratories = useLaboratories();
  const [mode, setMode] = useState<FinancialHistoryMode>('minggu');
  const [activeTab, setActiveTab] = useState<HistoryTab>('denda');
  const [financial, setFinancial] = useState<FinancialHistoryData>({
    fines: [],
    payments: [],
  });

  const rangeDays = mode === 'hari' ? 1 : mode === 'minggu' ? 7 : 30;

  const labNameById = useMemo(
    () => new Map(laboratories.data.map((lab) => [lab.id, lab.name])),
    [laboratories.data],
  );
  const sessionById = useMemo(
    () => new Map(sessions.map((session) => [session.id, session])),
    [sessions],
  );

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
  const paidCount = financial.fines.filter((fine) => fine.status === 'paid').length;
  const unpaidCount = financial.fines.filter(
    (fine) => fine.status === 'unpaid' || fine.status === 'pending',
  ).length;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <Text style={styles.headerTitle}>Riwayat &amp; Denda</Text>
        <View style={styles.periodPills}>
          {MODES.map((item) => {
            const active = item.key === mode;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setMode(item.key)}
                style={[styles.periodChip, active && styles.periodChipActive]}
              >
                <Text style={[styles.periodText, active && styles.periodTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.tabStrip}>
        {([
          { key: 'denda', label: `Keuangan Denda (${financial.fines.length})` },
          { key: 'sesi', label: `Aktivitas Sesi (${closedSessions.length})` },
        ] as const).map((item) => {
          const active = item.key === activeTab;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveTab(item.key)}
              style={[styles.tabItem, active && styles.tabItemActive]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.summaryPanel}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Total denda ({mode})</Text>
            <Text style={styles.summaryValue}>{formatRupiah(totalDenda)}</Text>
            <Text style={styles.summarySub}>
              {paidCount} lunas · {unpaidCount} belum lunas
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryRightCell}>
            <Text style={styles.summaryLabel}>Sesi selesai</Text>
            <Text style={styles.summaryCount}>{closedSessions.length}</Text>
            <Text style={styles.summarySub}>rentang {mode}</Text>
          </View>
        </View>

        {activeTab === 'denda' ? (
          financial.fines.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="receipt-outline" size={32} color={colors.primary} />
              <Text style={styles.emptyTitle}>Belum ada catatan denda</Text>
              <Text style={styles.emptyBody}>
                Tagihan denda keterlambatan pada rentang {mode} akan tampil di sini.
              </Text>
            </View>
          ) : (
            <View style={styles.flatList}>
              {financial.fines.map((fine, index) => {
                const badge = FINE_STATUS[fine.status];
                const matchedSession = sessionById.get(fine.sessionId);
                const fallbackMeta = resolveMockSessionMeta(fine.sessionId);
                const sessionLabel = matchedSession
                  ? `${matchedSession.practicumName} · Kelas ${matchedSession.className}`
                  : fallbackMeta.sessionLabel;
                const labLabel = (matchedSession?.laboratoryId
                  ? labNameById.get(matchedSession.laboratoryId)
                  : undefined) ?? fallbackMeta.laboratoryName;

                return (
                  <View
                    key={fine.fineId}
                    style={[styles.fineRow, index > 0 && styles.rowBorder]}
                  >
                    <View style={styles.fineCopy}>
                      <Text style={styles.fineName} numberOfLines={1}>
                        {resolveMockStudentName(fine.uid)}
                      </Text>
                      <Text style={styles.fineMeta} numberOfLines={1}>
                        {sessionLabel}
                      </Text>
                      <Text style={styles.fineLab} numberOfLines={1}>
                        {labLabel} · {formatDateLong(fine.createdAt)}
                      </Text>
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
            </View>
          )
        ) : closedSessions.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="time-outline" size={32} color={colors.primary} />
            <Text style={styles.emptyTitle}>Belum ada sesi selesai</Text>
            <Text style={styles.emptyBody}>
              Aktivitas sesi praktikum yang telah ditutup pada rentang {mode} akan muncul di sini.
            </Text>
          </View>
        ) : (
          <View style={styles.sessionList}>
            {closedSessions.map((session) => {
              const course = getCourseById(session.courseId);
              const labLabel = session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined;
              return (
                <View key={session.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardCopy}>
                      <Text style={styles.cardEyebrow}>
                        {course ? `Semester ${course.semester} · ` : ''}Pertemuan {getMeetingNumber(session, sessions)}
                        {labLabel ? ` · ${labLabel}` : ''}
                      </Text>
                      <Text style={styles.cardTitle}>{session.practicumName}</Text>
                      <Text style={styles.cardMeta}>Kelas {session.className}</Text>
                    </View>
                    <StatusBadge status={session.status} />
                  </View>
                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Ionicons name="calendar-outline" size={14} color={colors.primary} />
                      <Text style={styles.metaText}>{formatDateLong(session.startsAt)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Ionicons name="time-outline" size={14} color={colors.primary} />
                      <Text style={styles.metaText}>
                        {formatTimeRange(session.startsAt, session.endsAt)}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.surface,
  },
  headerTitle: { color: colors.text, fontFamily: fonts.heading, fontSize: 22 },
  periodPills: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    gap: 2,
  },
  periodChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  periodChipActive: { backgroundColor: colors.primary },
  periodText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 11 },
  periodTextActive: { color: colors.textOnPrimary },
  tabStrip: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },
  tabItemActive: { borderBottomColor: colors.primary },
  tabText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 13 },
  tabTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  summaryPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.card,
  },
  summaryCell: { flex: 1.5, gap: 2 },
  summaryRightCell: { flex: 0.9, alignItems: 'flex-end', gap: 2 },
  summaryDivider: {
    width: 1,
    height: 46,
    backgroundColor: colors.border,
    marginHorizontal: spacing.md,
  },
  summaryLabel: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  summaryValue: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 22,
    fontVariant: ['tabular-nums'],
  },
  summaryCount: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 22,
    fontVariant: ['tabular-nums'],
  },
  summarySub: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 11 },
  flatList: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  fineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  fineCopy: { flex: 1, gap: 2 },
  fineName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  fineMeta: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  fineLab: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 11 },
  fineRight: { alignItems: 'flex-end', gap: 5 },
  fineAmount: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.sm },
  badgeText: { fontFamily: fonts.bold, fontSize: 11 },
  sessionList: { gap: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
    ...shadows.card,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  cardCopy: { flex: 1, gap: 2 },
  cardEyebrow: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12 },
  cardTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  cardMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  metaText: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  emptyCard: {
    padding: spacing.xl,
    gap: spacing.xs,
    alignItems: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
  },
});
