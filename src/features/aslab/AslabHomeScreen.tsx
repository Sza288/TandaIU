import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import BottomNav from '../../components/BottomNav';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabDashboard } from '../../hooks/useAslabDashboard';
import { useAuthSession } from '../auth/AuthSessionContext';
import { getAslabDashboardStats, getCallableErrorMessage } from '../../services/aslabService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { LaboratoryDoc, SessionDoc } from '../../types/praktikum';

type Stats = { laboratoryCount: number; studentCount: number };
type OverviewTab = 'sessions' | 'labs';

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
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [overviewTab, setOverviewTab] = useState<OverviewTab>('sessions');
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
  const visibleSchedules = useMemo(
    () => dashboard.schedules.filter((schedule) =>
      visibleLabIds.has(schedule.laboratoryId ?? '')
      && (!selectedCourseId || schedule.courseId === selectedCourseId)),
    [dashboard.schedules, selectedCourseId, visibleLabIds],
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

  const openFilterSheet = () => {
    setFilterSheetOpen(true);
  };

  const selectCourseFilter = (courseId: string) => {
    setSelectedCourseId(courseId);
    setFilterSheetOpen(false);
  };

  const displayName = profile?.name?.trim() || 'Aslab';
  const activeCourseLabel = selectedCourseId
    ? courseCatalog.data.find((c) => c.id === selectedCourseId)?.name ?? 'Mata kuliah terpilih'
    : 'Semua mata kuliah';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka profil"
            onPress={() => router.replace('/profile' as Href)}
            style={({ pressed }) => [
              styles.avatarButton,
              pressed && styles.avatarButtonPressed,
            ]}
          >
            {({ pressed }) => (
              <Text style={[styles.avatarText, pressed && styles.avatarTextPressed]}>
                {getInitials(displayName)}
              </Text>
            )}
          </Pressable>
          <Text style={styles.greeting} numberOfLines={1}>Halo, {displayName}</Text>
        </View>

        <View style={styles.filterBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter mata kuliah"
            onPress={openFilterSheet}
            style={({ pressed }) => [
              styles.filterTrigger,
              selectedCourseId ? styles.filterTriggerActive : null,
              pressed && styles.filterTriggerPressed,
            ]}
          >
            {({ pressed }) => (
              <>
                <Ionicons
                  name="options-outline"
                  size={16}
                  color={pressed ? colors.textOnPrimary : selectedCourseId ? colors.primaryDark : colors.inkSoft}
                />
                <Text
                  style={[
                    styles.filterTriggerText,
                    selectedCourseId ? styles.filterTriggerTextActive : null,
                    pressed && styles.filterTriggerTextPressed,
                  ]}
                  numberOfLines={1}
                >
                  {activeCourseLabel}
                </Text>
                <Ionicons
                  name="chevron-down"
                  size={15}
                  color={pressed ? colors.textOnPrimary : selectedCourseId ? colors.primaryDark : colors.inkSoft}
                />
              </>
            )}
          </Pressable>

          {selectedCourseId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset filter mata kuliah"
              onPress={() => setSelectedCourseId('')}
              style={({ pressed }) => [
                styles.resetPill,
                pressed && styles.resetPillPressed,
              ]}
            >
              {({ pressed }) => (
                <Text style={[styles.resetPillText, pressed && styles.resetPillTextPressed]}>
                  Reset
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>

        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}

        <View style={styles.iconStripRow}>
          <QuickIconAction
            icon="settings-outline"
            label="Kelola"
            onPress={() => router.push('/assistant/manage' as Href)}
          />
          <QuickIconAction
            icon="people-outline"
            label="Distribusi"
            onPress={() => router.push('/aslab/manage/laboratory-members' as Href)}
          />
          <QuickIconAction
            icon="business-outline"
            label="Data Lab"
            onPress={() => router.push('/aslab/laboratories' as Href)}
          />
          <QuickIconAction
            icon="calendar-outline"
            label="Enrollment"
            onPress={() => router.push('/aslab/enrollments' as Href)}
          />
          <QuickIconAction
            icon="swap-horizontal-outline"
            label="Transfer"
            onPress={() => router.push('/aslab/manage/laboratory-member-transfer' as Href)}
          />
        </View>

        <DashboardHeroCard
          eyebrow="Praktikan aktif"
          primaryValue={!dashboard.error && stats ? String(stats.studentCount) : '—'}
          unit="mahasiswa"
          icon="school-outline"
          stats={[
            {
              label: 'Laboratorium',
              value: !dashboard.error && stats ? String(stats.laboratoryCount) : '—',
              icon: 'business-outline',
            },
            {
              label: 'Jadwal',
              value: String(visibleSchedules.length),
              icon: 'calendar-outline',
            },
            {
              label: 'Sesi dibuka',
              value: String(activeSessions.length),
              icon: 'time-outline',
            },
          ]}
        />

        {statsError ? <Text style={styles.error}>{statsError}</Text> : null}
        {dashboard.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {dashboard.error ? <Text style={styles.error}>{dashboard.error}</Text> : null}

        <View style={styles.overviewSection}>
          <View style={styles.folderTabRow}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: overviewTab === 'sessions' }}
              onPress={() => setOverviewTab('sessions')}
              style={({ pressed }) => [
                styles.folderTab,
                overviewTab === 'sessions' && styles.folderTabActive,
                pressed && overviewTab !== 'sessions' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text
                  style={[
                    styles.folderTabText,
                    overviewTab === 'sessions' && styles.folderTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  Sesi berlangsung
                </Text>
                <View style={[
                  styles.folderCountPill,
                  overviewTab === 'sessions' && styles.folderCountPillActive,
                ]}>
                  <Text style={[
                    styles.folderCountText,
                    overviewTab === 'sessions' && styles.folderCountTextActive,
                  ]}>
                    {activeSessions.length}
                  </Text>
                </View>
              </View>
              {overviewTab === 'sessions' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>

            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: overviewTab === 'labs' }}
              onPress={() => setOverviewTab('labs')}
              style={({ pressed }) => [
                styles.folderTab,
                overviewTab === 'labs' && styles.folderTabActive,
                pressed && overviewTab !== 'labs' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text
                  style={[
                    styles.folderTabText,
                    overviewTab === 'labs' && styles.folderTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  Lab tersedia
                </Text>
                <View style={[
                  styles.folderCountPill,
                  overviewTab === 'labs' && styles.folderCountPillActive,
                ]}>
                  <Text style={[
                    styles.folderCountText,
                    overviewTab === 'labs' && styles.folderCountTextActive,
                  ]}>
                    {visibleLabs.length}
                  </Text>
                </View>
              </View>
              {overviewTab === 'labs' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>
          </View>

          <View style={styles.groupedCard}>
            <View style={styles.groupedHeader}>
              <Text style={styles.groupedHeaderTitle}>
                {overviewTab === 'sessions'
                  ? 'Aktivitas presensi hari ini'
                  : 'Daftar ruangan laboratorium'}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace(
                  (overviewTab === 'sessions' ? '/aslab/schedules' : '/aslab/laboratories') as Href,
                )}
                style={({ pressed }) => [
                  styles.headerActionPill,
                  pressed && styles.headerActionPillPressed,
                ]}
              >
                {({ pressed }) => (
                  <>
                    <Text style={[
                      styles.headerActionText,
                      pressed && styles.headerActionTextPressed,
                    ]}>
                      {overviewTab === 'sessions' ? 'Lihat jadwal' : 'Kelola lab'}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={13}
                      color={pressed ? colors.textOnPrimary : colors.primaryDark}
                    />
                  </>
                )}
              </Pressable>
            </View>

            {overviewTab === 'sessions' ? (
              activeSessions.length === 0 ? (
                <View style={styles.emptyCardBody}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="calendar-outline" size={20} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.emptyTitle}>Belum ada sesi berlangsung</Text>
                  <Text style={styles.emptyInline}>
                    Sesi yang dibuka asisten akan otomatis tampil di sini.
                  </Text>
                </View>
              ) : (
                <View>
                  {activeSessions.map((session, index) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      bordered={index > 0}
                      onPress={() => router.replace('/aslab/schedules' as Href)}
                    />
                  ))}
                </View>
              )
            ) : !dashboard.loading && !dashboard.error && visibleLabs.length === 0 ? (
              <View style={styles.emptyCardBody}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="business-outline" size={20} color={colors.primaryDark} />
                </View>
                <Text style={styles.emptyTitle}>Belum ada laboratorium</Text>
                <Text style={styles.emptyInline}>
                  {dashboard.laboratories.length === 0
                    ? 'Tambahkan laboratorium melalui menu Data Lab.'
                    : 'Tidak ada laboratorium untuk mata kuliah yang dipilih.'}
                </Text>
              </View>
            ) : (
              <View>
                {visibleLabs.map((laboratory, index) => (
                  <LaboratoryRow
                    key={laboratory.id}
                    laboratory={laboratory}
                    bordered={index > 0}
                    onPress={() => router.push('/aslab/laboratories' as Href)}
                  />
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      <BottomNav />

      <Modal
        visible={filterSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterSheetOpen(false)}
      >
        <View style={styles.sheetRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup filter"
            onPress={() => setFilterSheetOpen(false)}
            style={styles.sheetBackdrop}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetGrabber} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter mata kuliah</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={() => setFilterSheetOpen(false)}
                style={({ pressed }) => [styles.sheetClose, pressed && styles.sheetClosePressed]}
              >
                {({ pressed }) => (
                  <Ionicons
                    name="close"
                    size={20}
                    color={pressed ? colors.textOnPrimary : colors.inkSoft}
                  />
                )}
              </Pressable>
            </View>

            <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
              <FilterOptionRow
                label="Semua mata kuliah"
                selected={selectedCourseId === ''}
                onPress={() => selectCourseFilter('')}
              />
              {courseCatalog.data.map((course) => (
                <FilterOptionRow
                  key={course.id}
                  label={course.name}
                  selected={selectedCourseId === course.id}
                  onPress={() => selectCourseFilter(course.id)}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function QuickIconAction({
  icon,
  label,
  accent,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  accent?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconAction, pressed && styles.pressedScale]}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.iconCircle,
              accent && styles.iconCircleAccent,
              pressed && (accent ? styles.iconCircleAccentPressed : styles.iconCirclePressed),
            ]}
          >
            <Ionicons
              name={icon}
              size={20}
              color={accent || pressed ? colors.textOnPrimary : colors.ink}
            />
          </View>
          <Text
            style={[styles.iconLabel, pressed && styles.iconLabelPressed]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function FilterOptionRow({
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
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.sheetOption,
        selected && styles.sheetOptionSelected,
        pressed && styles.rowPressed,
      ]}
    >
      <Text style={[styles.sheetOptionText, selected && styles.sheetOptionTextSelected]}>
        {label}
      </Text>
      <Ionicons
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={20}
        color={selected ? colors.primary : colors.inkMuted}
      />
    </Pressable>
  );
}

function LaboratoryRow({
  laboratory,
  bordered,
  onPress,
}: {
  laboratory: LaboratoryDoc;
  bordered: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.listRow,
        bordered && styles.listRowBorder,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={[styles.rowIconTile, laboratory.isActive ? styles.rowIconTileRose : styles.rowIconTileMuted]}>
        <Ionicons
          name="business-outline"
          size={18}
          color={laboratory.isActive ? colors.primaryDark : colors.inkSoft}
        />
      </View>
      <View style={styles.rowLeft}>
        <Text style={styles.rowTitle} numberOfLines={1}>{laboratory.name}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          Lt. {laboratory.lantai} · Radius {laboratory.radius} m · Toleransi {laboratory.gracePeriodMinutes} mnt
        </Text>
      </View>
      <View style={styles.rowRight}>
        <View style={[styles.badgePill, laboratory.isActive ? styles.badgeActive : styles.badgeInactive]}>
          <Text style={[styles.badgeText, laboratory.isActive ? styles.badgeTextActive : styles.badgeTextInactive]}>
            {laboratory.isActive ? 'Aktif' : 'Nonaktif'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
      </View>
    </Pressable>
  );
}

function SessionRow({
  session,
  bordered,
  onPress,
}: {
  session: SessionDoc;
  bordered: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.listRow,
        bordered && styles.listRowBorder,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={[styles.rowIconTile, styles.rowIconTileRose]}>
        <Ionicons name="book-outline" size={18} color={colors.primary} />
      </View>
      <View style={styles.rowLeft}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {session.practicumName} · Kelas {session.className}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>{sessionDate(session.startsAt)}</Text>
      </View>
      <View style={styles.rowRight}>
        <View style={styles.liveTag}>
          <Text style={styles.liveTagText}>Dibuka</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  content: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  topLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logo: { width: 32, height: 32, borderRadius: 8 },
  greeting: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  avatarButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarButtonPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.94 }],
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  avatarTextPressed: { color: colors.textOnPrimary },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: -spacing.sm,
  },
  filterTrigger: {
    flexShrink: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
  },
  filterTriggerActive: {
    backgroundColor: colors.primarySofter,
    borderColor: colors.borderStrong,
  },
  filterTriggerPressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    transform: [{ scale: 0.97 }],
  },
  filterTriggerText: {
    flexShrink: 1,
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  filterTriggerTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  filterTriggerTextPressed: {
    color: colors.textOnPrimary,
  },
  resetPill: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  resetPillText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  resetPillTextPressed: {
    color: colors.textOnPrimary,
  },
  iconStripRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  iconAction: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCirclePressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconCircleAccent: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconCircleAccentPressed: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  iconLabel: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  iconLabelPressed: {
    color: colors.primaryDark,
  },
  summaryCard: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: '#FAF2F6',
  },
  summaryPrimary: { gap: 2 },
  summaryLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  displayNumber: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  statusPillLive: { backgroundColor: colors.successBg },
  statusPillIdle: { backgroundColor: colors.surface },
  statusDot: { width: 7, height: 7, borderRadius: radius.pill },
  statusDotLive: { backgroundColor: colors.success },
  statusDotIdle: { backgroundColor: colors.inkMuted },
  statusPillText: { fontFamily: fonts.bold, fontSize: 12 },
  statusTextLive: { color: colors.success },
  statusTextIdle: { color: colors.inkSoft },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
  },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  statLabel: { color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 12 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(43, 18, 32, 0.08)' },
  overviewSection: { gap: 0 },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 4,
  },
  folderTab: {
    flex: 1,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: '#F6F0F3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(43, 18, 32, 0.08)',
  },
  folderTabPressed: {
    backgroundColor: colors.primarySofter,
  },
  folderTabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  folderTabText: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  folderTabTextActive: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
  folderCountPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: {
    backgroundColor: colors.primarySofter,
  },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: {
    color: colors.primaryDark,
  },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  groupedCard: {
    borderRadius: radius.xl,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: '#FAF6F8',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(43, 18, 32, 0.06)',
  },
  groupedHeaderTitle: {
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  headerActionPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  headerActionText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  headerActionTextPressed: {
    color: colors.textOnPrimary,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  listRowBorder: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(43, 18, 32, 0.06)',
  },
  rowPressed: {
    backgroundColor: colors.primarySofter,
  },
  rowIconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconTileRose: { backgroundColor: colors.primarySofter },
  rowIconTileMuted: { backgroundColor: '#F3EDF0' },
  rowIconTileSuccess: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLeft: { flex: 1, gap: 2 },
  rowTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  rowMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  badgeActive: { backgroundColor: colors.successBg },
  badgeInactive: { backgroundColor: '#F3EDF0' },
  badgeText: { fontFamily: fonts.bold, fontSize: 11 },
  badgeTextActive: { color: colors.success },
  badgeTextInactive: { color: colors.inkSoft },
  liveTag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  liveTagText: { color: colors.success, fontFamily: fonts.bold, fontSize: 11 },
  emptyCardBody: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: 6,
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
  emptyTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  emptyInline: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
  pressedScale: { transform: [{ scale: 0.95 }] },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(43, 18, 32, 0.24)',
  },
  sheet: {
    maxHeight: '72%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  sheetGrabber: {
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.16)',
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetClosePressed: {
    backgroundColor: colors.primary,
  },
  sheetList: { maxHeight: 320 },
  sheetListContent: { gap: 4, paddingVertical: 4 },
  sheetOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  sheetOptionSelected: { backgroundColor: colors.primarySofter },
  sheetOptionText: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  sheetOptionTextSelected: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  sheetResetBtn: {
    minHeight: 48,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetResetBtnPressed: {
    backgroundColor: colors.primarySofter,
    transform: [{ scale: 0.97 }],
  },
  sheetResetText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  sheetResetTextPressed: {
    color: colors.primaryDark,
  },
  sheetApplyBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.97 }],
  },
  sheetApplyText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
});
