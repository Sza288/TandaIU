import { Ionicons } from '@expo/vector-icons';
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

import RoleScreenHeader from '../../components/RoleScreenHeader';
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

export default function AslabHomeScreen() {
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const dashboard = useAslabDashboard(profile?.role === 'aslab' ? profile.uid : null);
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const statsRequestId = useRef(0);

  const visibleLabs = useMemo(
    () => dashboard.laboratories.filter((laboratory) =>
      !selectedCourseId || laboratory.courseIds.includes(selectedCourseId)),
    [dashboard.laboratories, selectedCourseId],
  );
  const visibleLabIds = new Set(visibleLabs.map((laboratory) => laboratory.id));
  const visibleSessions = dashboard.sessions
    .filter((session) => visibleLabIds.has(session.laboratoryId ?? '')
      && (!selectedCourseId || session.courseId === selectedCourseId));
  const activeSessions = visibleSessions
    .filter((session) => session.status === 'dibuka')
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const upcomingSessions = visibleSessions
    .filter((session) => session.status === 'terjadwal'
      && Date.parse(session.startsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, 5);
  const visibleSchedules = dashboard.schedules
    .filter((schedule) => visibleLabIds.has(schedule.laboratoryId ?? '')
      && (!selectedCourseId || schedule.courseId === selectedCourseId));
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
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []));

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

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <RoleScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Dashboard Aslab"
        subtitle={`Halo, ${profile?.name ?? 'Aslab'}`}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <Text style={styles.sectionTitle}>Filter mata kuliah</Text>
        {courseCatalog.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <CourseFilter
            label="Semua"
            selected={!selectedCourseId}
            onPress={() => setSelectedCourseId('')}
          />
          {courseCatalog.data.map((course) => (
            <CourseFilter
              key={course.id}
              label={course.name}
              selected={selectedCourseId === course.id}
              onPress={() => setSelectedCourseId(course.id)}
            />
          ))}
        </ScrollView>

        <View style={styles.statsRow}>
          <StatCard
            icon="business-outline"
            label="Laboratorium"
            value={!dashboard.error && stats ? String(stats.laboratoryCount) : '—'}
          />
          <StatCard
            icon="people-outline"
            label="Praktikan aktif"
            value={!dashboard.error && stats ? String(stats.studentCount) : '—'}
          />
        </View>
        {statsError ? <Text style={styles.error}>{statsError}</Text> : null}
        {dashboard.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {dashboard.error ? <Text style={styles.error}>{dashboard.error}</Text> : null}

        <View style={styles.actions}>
          <ActionButton
            icon="business-outline"
            label="Kelola laboratorium"
            onPress={() => router.push('/aslab/laboratories' as Href)}
          />
          <ActionButton
            icon="people-outline"
            label="Kelola enrollment"
            onPress={() => router.push('/aslab/enrollments' as Href)}
          />
          <ActionButton
            icon="people-circle-outline"
            label="Distribusi anggota"
            onPress={() => router.push('/aslab/manage/laboratory-members' as Href)}
          />
          <ActionButton
            icon="time-outline"
            label="Riwayat laboratorium"
            onPress={() => router.push('/aslab/history' as Href)}
          />
        </View>

        {!dashboard.loading && !dashboard.error && visibleLabs.length === 0 ? (
          <EmptyState
            title={dashboard.laboratories.length === 0 ? 'Belum ada scope laboratorium' : 'Tidak ada laboratorium untuk filter ini'}
            body={dashboard.laboratories.length === 0
              ? 'Belum ada laboratorium yang terdaftar. Tambahkan melalui Kelola laboratorium.'
              : 'Pilih mata kuliah lain atau semua mata kuliah.'}
          />
        ) : null}

        <Text style={styles.sectionTitle}>Laboratorium dalam scope ({visibleLabs.length})</Text>
        {visibleLabs.map((laboratory) => (
          <LaboratorySummary key={laboratory.id} laboratory={laboratory} />
        ))}

        <Text style={styles.sectionTitle}>Sesi berlangsung</Text>
        {activeSessions.length === 0 ? (
          <Text style={styles.muted}>Tidak ada sesi yang sedang berlangsung.</Text>
        ) : activeSessions.map((session) => <SessionCard key={session.id} session={session} />)}

        <Text style={styles.sectionTitle}>Sesi mendatang</Text>
        {upcomingSessions.length === 0 ? (
          <Text style={styles.muted}>Belum ada sesi mendatang yang terjadwal.</Text>
        ) : upcomingSessions.map((session) => <SessionCard key={session.id} session={session} />)}

        <Text style={styles.sectionTitle}>Jadwal mingguan</Text>
        {visibleSchedules.length === 0 ? (
          <Text style={styles.muted}>Belum ada jadwal pada scope ini.</Text>
        ) : visibleSchedules.map((schedule) => (
          <View key={schedule.id} style={styles.scheduleCard}>
            <Text style={styles.cardTitle}>{schedule.courseId} · Kelas {schedule.classId}</Text>
            <Text style={styles.muted}>
              {['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][schedule.dayOfWeek]}
              {' · '}{schedule.startTime}–{schedule.endTime}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function CourseFilter({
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
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.filter, selected && styles.filterSelected]}
    >
      <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.statCard}>
      <Ionicons name={icon} size={20} color={colors.primary} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.actionButton}>
      <Ionicons name={icon} size={18} color={colors.primaryDark} />
      <Text style={styles.actionText}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.primaryDark} />
    </Pressable>
  );
}

function LaboratorySummary({ laboratory }: { laboratory: LaboratoryDoc }) {
  return (
    <View style={styles.laboratoryCard}>
      <View style={styles.cardHeading}>
        <Text style={styles.cardTitle}>{laboratory.name}</Text>
        <Text style={[
          styles.status,
          laboratory.isActive ? styles.statusActive : styles.statusInactive,
        ]}>
          {laboratory.isActive ? 'Aktif' : 'Nonaktif'}
        </Text>
      </View>
      <Text style={styles.muted}>
        Lantai {laboratory.lantai} · Radius {laboratory.radius} m · Grace {laboratory.gracePeriodMinutes} menit
      </Text>
      <Text style={styles.muted}>
        {laboratory.latitude.toFixed(5)}, {laboratory.longitude.toFixed(5)}
      </Text>
    </View>
  );
}

function SessionCard({ session }: { session: SessionDoc }) {
  return (
    <View style={styles.scheduleCard}>
      <Text style={styles.cardTitle}>{session.practicumName} · Kelas {session.className}</Text>
      <Text style={styles.muted}>{sessionDate(session.startsAt)}</Text>
    </View>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.muted}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  filters: { gap: spacing.sm, paddingVertical: spacing.xs },
  filter: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  filterSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  filterTextSelected: { color: colors.textOnPrimary },
  statsRow: { flexDirection: 'row', gap: spacing.md },
  statCard: { flex: 1, minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, ...shadows.card },
  statValue: { color: colors.primaryDeep, fontFamily: fonts.heading, fontSize: 22 },
  actions: { gap: spacing.sm },
  actionButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  actionText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  laboratoryCard: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  cardTitle: { flex: 1, color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  status: { overflow: 'hidden', borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 3, fontFamily: fonts.bold, fontSize: 12 },
  statusActive: { color: colors.success, backgroundColor: colors.successBg },
  statusInactive: { color: colors.neutral, backgroundColor: colors.neutralBg },
  scheduleCard: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface },
});
