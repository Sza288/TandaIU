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
import DashboardHeroCard from '../../components/DashboardHeroCard';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, spacing } from '../../theme';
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
type FineFilter = 'semua' | 'paid' | 'unpaid';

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
  const [fineFilter, setFineFilter] = useState<FineFilter>('semua');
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

  const paidCount = useMemo(
    () => financial.fines.filter((fine) => fine.status === 'paid').length,
    [financial.fines],
  );
  const unpaidCount = useMemo(
    () => financial.fines.filter((fine) => fine.status === 'unpaid' || fine.status === 'pending').length,
    [financial.fines],
  );
  const filteredFines = useMemo(() => {
    if (fineFilter === 'paid') {
      return financial.fines.filter((fine) => fine.status === 'paid');
    }
    if (fineFilter === 'unpaid') {
      return financial.fines.filter((fine) => fine.status === 'unpaid' || fine.status === 'pending');
    }
    return financial.fines;
  }, [financial.fines, fineFilter]);

  const totalDenda = useMemo(
    () => financial.fines.reduce((sum, fine) => sum + fine.amount, 0),
    [financial.fines],
  );
  const totalFilteredDenda = useMemo(
    () => filteredFines.reduce((sum, fine) => sum + fine.amount, 0),
    [filteredFines],
  );

  const fineFilters: { key: FineFilter; label: string }[] = [
    { key: 'semua', label: `Semua (${financial.fines.length})` },
    { key: 'paid', label: `Lunas (${paidCount})` },
    { key: 'unpaid', label: `Belum bayar (${unpaidCount})` },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Riwayat</Text>
          <View style={styles.periodPills}>
            {MODES.map((item) => {
              const active = item.key === mode;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setMode(item.key)}
                  style={({ pressed }) => [
                    styles.periodChip,
                    active && styles.periodChipActive,
                    pressed && !active && styles.periodChipPressed,
                  ]}
                >
                  <Text style={[styles.periodText, active && styles.periodTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <DashboardHeroCard
          eyebrow={`Total denda (${mode})`}
          primaryValue={formatRupiah(totalDenda)}
          icon="receipt-outline"
          stats={[
            { label: 'Lunas', value: String(paidCount), icon: 'checkmark-circle-outline' },
            { label: 'Belum bayar', value: String(unpaidCount), icon: 'time-outline' },
            { label: 'Sesi selesai', value: String(closedSessions.length), icon: 'book-outline' },
          ]}
        />

        <View style={styles.overviewSection}>
          <View style={styles.folderTabRow}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'denda' }}
              onPress={() => setActiveTab('denda')}
              style={({ pressed }) => [
                styles.folderTab,
                activeTab === 'denda' && styles.folderTabActive,
                pressed && activeTab !== 'denda' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text style={[styles.folderTabText, activeTab === 'denda' && styles.folderTabTextActive]}>
                  Keuangan Denda
                </Text>
                <View style={[styles.folderCountPill, activeTab === 'denda' && styles.folderCountPillActive]}>
                  <Text style={[styles.folderCountText, activeTab === 'denda' && styles.folderCountTextActive]}>
                    {financial.fines.length}
                  </Text>
                </View>
              </View>
              {activeTab === 'denda' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>

            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'sesi' }}
              onPress={() => setActiveTab('sesi')}
              style={({ pressed }) => [
                styles.folderTab,
                activeTab === 'sesi' && styles.folderTabActive,
                pressed && activeTab !== 'sesi' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text style={[styles.folderTabText, activeTab === 'sesi' && styles.folderTabTextActive]}>
                  Aktivitas Sesi
                </Text>
                <View style={[styles.folderCountPill, activeTab === 'sesi' && styles.folderCountPillActive]}>
                  <Text style={[styles.folderCountText, activeTab === 'sesi' && styles.folderCountTextActive]}>
                    {closedSessions.length}
                  </Text>
                </View>
              </View>
              {activeTab === 'sesi' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>
          </View>

          {activeTab === 'denda' ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.subFilterStrip}
            >
              {fineFilters.map((item) => {
                const selected = fineFilter === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setFineFilter(item.key)}
                    style={({ pressed }) => [
                      styles.subFilterPill,
                      selected && styles.subFilterPillSelected,
                      pressed && !selected && styles.subFilterPillPressed,
                    ]}
                  >
                    <Text style={[styles.subFilterText, selected && styles.subFilterTextSelected]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.groupedCard}>
            <View style={styles.groupedHeader}>
              <View style={styles.groupedHeaderLeft}>
                <Ionicons
                  name={activeTab === 'denda' ? 'receipt' : 'time'}
                  size={14}
                  color={colors.primary}
                />
                <Text style={styles.groupedHeaderTitle}>
                  {activeTab === 'denda'
                    ? `Total: ${formatRupiah(totalFilteredDenda)}`
                    : `Sesi ditutup (${mode})`}
                </Text>
              </View>
              <View style={styles.headerCountPill}>
                <Text style={styles.headerCountText}>
                  {activeTab === 'denda' ? filteredFines.length : closedSessions.length}
                </Text>
              </View>
            </View>

            {activeTab === 'denda' ? (
              filteredFines.length === 0 ? (
                <View style={styles.emptyCardBody}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="receipt-outline" size={22} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.emptyTitle}>Belum ada catatan denda</Text>
                  <Text style={styles.emptyBody}>
                    Tagihan denda keterlambatan pada rentang {mode} akan tampil di sini.
                  </Text>
                </View>
              ) : (
                filteredFines.map((fine, index) => {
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
                      <View style={styles.rowIcon}>
                        <Ionicons name="receipt-outline" size={18} color={colors.primary} />
                      </View>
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
                })
              )
            ) : closedSessions.length === 0 ? (
              <View style={styles.emptyCardBody}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="time-outline" size={22} color={colors.primaryDark} />
                </View>
                <Text style={styles.emptyTitle}>Belum ada sesi selesai</Text>
                <Text style={styles.emptyBody}>
                  Aktivitas sesi praktikum yang telah ditutup pada rentang {mode} akan muncul di sini.
                </Text>
              </View>
            ) : (
              closedSessions.map((session, index) => {
                const course = getCourseById(session.courseId);
                const labLabel = session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined;
                return (
                  <View key={session.id} style={[styles.sessionRow, index > 0 && styles.rowBorder]}>
                    <View style={styles.rowIcon}>
                      <Ionicons name="book-outline" size={18} color={colors.primary} />
                    </View>
                    <View style={styles.fineCopy}>
                      <Text style={styles.sessionMetaTop} numberOfLines={1}>
                        {course ? `Semester ${course.semester} · ` : ''}Pertemuan {getMeetingNumber(session, sessions)}
                        {labLabel ? ` · ${labLabel}` : ''}
                      </Text>
                      <Text style={styles.fineName} numberOfLines={1}>
                        {session.practicumName} · Kelas {session.className}
                      </Text>
                      <Text style={styles.fineLab} numberOfLines={1}>
                        {formatDateLong(session.startsAt)} · {formatTimeRange(session.startsAt, session.endsAt)}
                      </Text>
                    </View>
                    <View style={styles.closedBadge}>
                      <Text style={styles.closedBadgeText}>Selesai</Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>

      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  periodPills: {
    flexDirection: 'row',
    gap: 5,
  },
  periodChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
  },
  periodChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  periodChipPressed: { backgroundColor: colors.primarySofter },
  periodText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  periodTextActive: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
  },
  overviewSection: { gap: spacing.md },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 2,
  },
  folderTab: {
    flex: 1,
    paddingTop: 11,
    paddingBottom: 9,
    paddingHorizontal: spacing.sm,
    borderRadius: 16,
    backgroundColor: '#F8EFF3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  folderTabPressed: { backgroundColor: colors.primarySofter },
  folderTabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  folderTabText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 12.5 },
  folderTabTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  folderCountPill: {
    minWidth: 20,
    height: 19,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: { backgroundColor: colors.primarySofter },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: { color: colors.primaryDark },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  subFilterStrip: { gap: spacing.xs, paddingVertical: 2 },
  subFilterPill: {
    minHeight: 34,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subFilterPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  subFilterPillPressed: { backgroundColor: colors.primarySofter },
  subFilterText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12 },
  subFilterTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  groupedCard: {
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    overflow: 'hidden',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    backgroundColor: '#FDF0F5',
    borderBottomWidth: 1,
    borderBottomColor: '#F6DCE7',
  },
  groupedHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  groupedHeaderTitle: {
    color: colors.primaryDark,
    fontFamily: fonts.heading,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  headerCountPill: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCountText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  fineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: '#F7E6EE' },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fineCopy: { flex: 1, gap: 2 },
  sessionMetaTop: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  fineName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  fineMeta: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 12 },
  fineLab: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  fineRight: { alignItems: 'flex-end', gap: 5 },
  fineAmount: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 11 },
  closedBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: '#FAF2F6',
  },
  closedBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  emptyCardBody: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
  emptyBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
