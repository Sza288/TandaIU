import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import BottomNav from '../../components/BottomNav';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabDashboard } from '../../hooks/useAslabDashboard';
import { useAuthSession } from '../auth/AuthSessionContext';
import { getAslabDashboardStats, getCallableErrorMessage } from '../../services/aslabService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { LaboratoryDoc, SessionDoc } from '../../types/praktikum';

type Stats = { laboratoryCount: number; studentCount: number };

function sessionDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Waktu belum tersedia'
    : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AslabHomeScreen() {
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const dashboard = useAslabDashboard(profile?.role === 'aslab' ? profile.uid : null);
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const statsRequestId = useRef(0);

  const visibleLabs = useMemo(
    () => dashboard.laboratories.filter((laboratory) =>
      !selectedCourseId || laboratory.courseIds.includes(selectedCourseId)),
    [dashboard.laboratories, selectedCourseId],
  );
  const visibleLabIds = useMemo(
    () => new Set(visibleLabs.map((laboratory) => laboratory.id)),
    [visibleLabs],
  );
  const activeSessions = useMemo(
    () => dashboard.sessions
      .filter((session) => visibleLabIds.has(session.laboratoryId ?? '')
        && (!selectedCourseId || session.courseId === selectedCourseId)
        && session.status === 'dibuka')
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    [dashboard.sessions, selectedCourseId, visibleLabIds],
  );
  const statsScopeKey = JSON.stringify({
    laboratories: dashboard.laboratories
      .map((laboratory) => [laboratory.id, laboratory.courseIds]),
    schedules: dashboard.schedules
      .map((schedule) => [schedule.id, schedule.classId, schedule.courseId, schedule.laboratoryId]),
  });

  const refreshStats = useCallback(async () => {
    const requestId = statsRequestId.current + 1;
    statsRequestId.current = requestId;
    setStats(null);
    setStatsError(null);
    if (auth?.status !== 'authenticated' || profile?.role !== 'aslab') return;

    try {
      const nextStats = await getAslabDashboardStats(selectedCourseId || undefined);
      if (requestId !== statsRequestId.current) return;
      setStats(nextStats);
      setStatsError(null);
    } catch (error) {
      if (requestId !== statsRequestId.current) return;
      setStatsError(getCallableErrorMessage(error, 'Statistik Dashboard Aslab'));
    }
  }, [auth?.status, profile?.role, selectedCourseId]);

  useFocusEffect(useCallback(() => {
    void refreshStats();
  }, [refreshStats]));

  useEffect(() => {
    void Promise.resolve().then(refreshStats);
  }, [
    refreshStats,
    statsScopeKey,
    dashboard.rosterRevision,
  ]);

  const refresh = async () => {
    setRefreshing(true);
    await refreshStats();
    setRefreshing(false);
  };

  const displayName = profile?.name?.trim() || 'Aslab';
  const activeCourseLabel = selectedCourseId
    ? courseCatalog.data.find((c) => c.id === selectedCourseId)?.name ?? 'Mata kuliah terpilih'
    : 'Semua mata kuliah';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <Image
            source={require('../../../assets/images/icon.png')}
            style={styles.logo}
            contentFit="contain"
          />
          <Text style={styles.greeting} numberOfLines={1}>Halo, {displayName}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka profil"
          onPress={() => router.replace('/profile' as Href)}
          style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}
        >
          <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
        </Pressable>
      </View>

      <View style={styles.tabBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarContent}
        >
          <CourseTab
            label="Semua"
            selected={!selectedCourseId}
            onPress={() => setSelectedCourseId('')}
          />
          {courseCatalog.data.map((course) => (
            <CourseTab
              key={course.id}
              label={course.name}
              selected={selectedCourseId === course.id}
              onPress={() => setSelectedCourseId(course.id)}
            />
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}

        <View style={styles.summaryPanel}>
          <View style={styles.summaryTop}>
            <View style={styles.summaryPrimary}>
              <Text style={styles.summaryEyebrow}>{activeCourseLabel}</Text>
              <View style={styles.displayRow}>
                <Text style={styles.displayNumber}>
                  {!dashboard.error && stats ? String(stats.studentCount) : '—'}
                </Text>
                <Text style={styles.displayUnit}>praktikan aktif</Text>
              </View>
            </View>
            <View style={[
              styles.liveIndicator,
              activeSessions.length > 0 ? styles.liveIndicatorOn : styles.liveIndicatorOff,
            ]}>
              <Text style={[
                styles.liveIndicatorText,
                activeSessions.length > 0 ? styles.liveTextOn : styles.liveTextOff,
              ]}>
                {activeSessions.length} dibuka
              </Text>
            </View>
          </View>

          <View style={styles.panelDivider} />

          <View style={styles.statRow}>
            <View style={styles.statCell}>
              <Text style={styles.statCellValue}>
                {!dashboard.error && stats ? String(stats.laboratoryCount) : '—'}
              </Text>
              <Text style={styles.statCellLabel}>Laboratorium</Text>
            </View>
            <View style={styles.statVerticalDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statCellValue}>{String(courseCatalog.data.length)}</Text>
              <Text style={styles.statCellLabel}>Mata Kuliah</Text>
            </View>
            <View style={styles.statVerticalDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statCellValue}>{String(visibleLabs.filter((l) => l.isActive).length)}</Text>
              <Text style={styles.statCellLabel}>Lab Aktif</Text>
            </View>
          </View>
        </View>

        {statsError ? <Text style={styles.error}>{statsError}</Text> : null}
        {dashboard.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {dashboard.error ? <Text style={styles.error}>{dashboard.error}</Text> : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Kelola</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/aslab/manage/laboratory-members' as Href)}
            style={({ pressed }) => [styles.primaryActionBar, pressed && styles.pressed]}
          >
            <View style={styles.primaryActionIcon}>
              <Ionicons name="people-outline" size={20} color={colors.textOnPrimary} />
            </View>
            <View style={styles.actionCopy}>
              <Text style={styles.primaryActionTitle}>Distribusi Anggota</Text>
              <Text style={styles.primaryActionSub}>Tambah, impor Excel/CSV, & transfer lab</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textOnPrimary} />
          </Pressable>

          <View style={styles.secondaryActionRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/aslab/laboratories' as Href)}
              style={({ pressed }) => [styles.secondaryActionBox, pressed && styles.pressed]}
            >
              <View style={styles.secondaryActionIcon}>
                <Ionicons name="business-outline" size={19} color={colors.primaryDark} />
              </View>
              <Text style={styles.secondaryActionTitle}>Data Lab</Text>
              <Text style={styles.secondaryActionSub}>Ruang & toleransi</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/aslab/enrollments' as Href)}
              style={({ pressed }) => [styles.secondaryActionBox, pressed && styles.pressed]}
            >
              <View style={styles.secondaryActionIcon}>
                <Ionicons name="calendar-outline" size={19} color={colors.primaryDark} />
              </View>
              <Text style={styles.secondaryActionTitle}>Enrollment</Text>
              <Text style={styles.secondaryActionSub}>Peserta jadwal</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Laboratorium Tersedia</Text>
            <Text style={styles.sectionCount}>{visibleLabs.length} ruang</Text>
          </View>

          {!dashboard.loading && !dashboard.error && visibleLabs.length === 0 ? (
            <View style={styles.emptyFlat}>
              <Text style={styles.emptyTitle}>
                {dashboard.laboratories.length === 0
                  ? 'Belum ada laboratorium tersedia'
                  : 'Tidak ada laboratorium untuk mata kuliah ini'}
              </Text>
              <Text style={styles.muted}>
                {dashboard.laboratories.length === 0
                  ? 'Tambahkan laboratorium melalui menu Data Lab.'
                  : 'Pilih tab mata kuliah lain di bagian atas.'}
              </Text>
            </View>
          ) : (
            <View style={styles.flatList}>
              {visibleLabs.map((laboratory, index) => (
                <LaboratoryRow
                  key={laboratory.id}
                  laboratory={laboratory}
                  bordered={index > 0}
                />
              ))}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Sesi Berlangsung</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/aslab/schedules' as Href)}
              style={styles.sectionLink}
            >
              <Text style={styles.sectionLinkText}>Lihat jadwal</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.primaryDark} />
            </Pressable>
          </View>

          {activeSessions.length === 0 ? (
            <View style={styles.emptyFlat}>
              <Text style={styles.muted}>Tidak ada sesi yang sedang berlangsung saat ini.</Text>
            </View>
          ) : (
            <View style={styles.flatList}>
              {activeSessions.map((session, index) => (
                <SessionRow key={session.id} session={session} bordered={index > 0} />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      <BottomNav />
    </SafeAreaView>
  );
}

function CourseTab({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.tabItem, selected && styles.tabItemSelected]}
    >
      <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function LaboratoryRow({
  laboratory,
  bordered,
}: {
  laboratory: LaboratoryDoc;
  bordered: boolean;
}) {
  return (
    <View style={[styles.listRow, bordered && styles.listRowBorder]}>
      <View style={styles.rowLeft}>
        <Text style={styles.rowTitle} numberOfLines={1}>{laboratory.name}</Text>
        <Text style={styles.rowMeta}>
          Lt. {laboratory.lantai} · Radius {laboratory.radius} m · Toleransi {laboratory.gracePeriodMinutes} mnt
        </Text>
      </View>
      <View style={styles.rowRight}>
        <View style={[styles.statusDot, laboratory.isActive ? styles.dotActive : styles.dotInactive]} />
        <Text style={[styles.statusLabel, laboratory.isActive ? styles.statusActiveText : styles.statusInactiveText]}>
          {laboratory.isActive ? 'Aktif' : 'Nonaktif'}
        </Text>
      </View>
    </View>
  );
}

function SessionRow({
  session,
  bordered,
}: {
  session: SessionDoc;
  bordered: boolean;
}) {
  return (
    <View style={[styles.listRow, bordered && styles.listRowBorder]}>
      <View style={styles.rowLeft}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {session.practicumName} · Kelas {session.className}
        </Text>
        <Text style={styles.rowMeta}>{sessionDate(session.startsAt)}</Text>
      </View>
      <View style={styles.liveTag}>
        <Text style={styles.liveTagText}>Dibuka</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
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
  topBarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  greeting: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 21,
    lineHeight: 28,
  },
  avatarButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 14 },
  tabBarWrap: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabBarContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  tabItem: {
    paddingVertical: 11,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },
  tabItemSelected: {
    borderBottomColor: colors.primary,
  },
  tabText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  tabTextSelected: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  summaryPanel: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    gap: spacing.md,
    ...shadows.card,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  summaryPrimary: { flex: 1, gap: 2 },
  summaryEyebrow: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  displayRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  displayNumber: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 34,
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
  },
  displayUnit: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  liveIndicator: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  liveIndicatorOn: { backgroundColor: colors.successBg },
  liveIndicatorOff: { backgroundColor: colors.neutralBg },
  liveIndicatorText: { fontFamily: fonts.bold, fontSize: 12, fontVariant: ['tabular-nums'] },
  liveTextOn: { color: colors.success },
  liveTextOff: { color: colors.textSecondary },
  panelDivider: { height: 1, backgroundColor: colors.border },
  statRow: { flexDirection: 'row', alignItems: 'center' },
  statCell: { flex: 1, gap: 2 },
  statCellValue: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  statCellLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  statVerticalDivider: {
    width: 1,
    height: 30,
    backgroundColor: colors.border,
    marginHorizontal: spacing.sm,
  },
  section: { gap: spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  sectionCount: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  sectionLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sectionLinkText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  primaryActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  primaryActionIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCopy: { flex: 1, gap: 1 },
  primaryActionTitle: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 15 },
  primaryActionSub: { color: colors.primarySoft, fontFamily: fonts.regular, fontSize: 12 },
  secondaryActionRow: { flexDirection: 'row', gap: spacing.sm },
  secondaryActionBox: {
    flex: 1,
    gap: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  secondaryActionIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  secondaryActionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  secondaryActionSub: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  flatList: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  listRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  listRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowLeft: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  rowMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  dotActive: { backgroundColor: colors.success },
  dotInactive: { backgroundColor: colors.textMuted },
  statusLabel: { fontFamily: fonts.bold, fontSize: 12 },
  statusActiveText: { color: colors.success },
  statusInactiveText: { color: colors.neutral },
  liveTag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.successBg,
  },
  liveTagText: { color: colors.success, fontFamily: fonts.bold, fontSize: 12 },
  emptyFlat: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
  pressed: { opacity: 0.85 },
});
