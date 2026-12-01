import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import BottomNav from '../../components/BottomNav';
import RoleScreenHeader from '../../components/RoleScreenHeader';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabDashboard } from '../../hooks/useAslabDashboard';
import { getAslabClasses, type AslabClassLabel } from '../../services/aslabService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { SessionDoc } from '../../types/praktikum';
import { useAuthSession } from '../auth/AuthSessionContext';

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;

type ScheduleTab = 'mingguan' | 'sesi';

function sessionDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Waktu belum tersedia'
    : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function AslabSchedulesScreen() {
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const aslabUid = profile?.role === 'aslab' ? profile.uid : null;
  const dashboard = useAslabDashboard(aslabUid);
  const courseCatalog = useAslabCourseCatalog(aslabUid);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [activeTab, setActiveTab] = useState<ScheduleTab>('mingguan');
  const [classLabels, setClassLabels] = useState<AslabClassLabel[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    let active = true;
    if (aslabUid) {
      void getAslabClasses()
        .then((data) => {
          if (active) setClassLabels(data);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [aslabUid]));

  const courseNameById = useMemo(
    () => new Map(courseCatalog.data.map((course) => [course.id, course.name])),
    [courseCatalog.data],
  );
  const classNameById = useMemo(
    () => new Map(classLabels.map((item) => [item.id, item.className])),
    [classLabels],
  );
  const labNameById = useMemo(
    () => new Map(dashboard.laboratories.map((lab) => [lab.id, lab.name])),
    [dashboard.laboratories],
  );

  const visibleLabs = useMemo(
    () => dashboard.laboratories.filter((lab) =>
      !selectedCourseId || lab.courseIds.includes(selectedCourseId)),
    [dashboard.laboratories, selectedCourseId],
  );
  const visibleLabIds = useMemo(
    () => new Set(visibleLabs.map((lab) => lab.id)),
    [visibleLabs],
  );

  const visibleSchedules = useMemo(
    () => dashboard.schedules
      .filter((schedule) => visibleLabIds.has(schedule.laboratoryId ?? '')
        && (!selectedCourseId || schedule.courseId === selectedCourseId))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime)),
    [dashboard.schedules, selectedCourseId, visibleLabIds],
  );

  const visibleSessions = useMemo(
    () => dashboard.sessions.filter((session) => visibleLabIds.has(session.laboratoryId ?? '')
      && (!selectedCourseId || session.courseId === selectedCourseId)),
    [dashboard.sessions, selectedCourseId, visibleLabIds],
  );

  const activeSessions = useMemo(
    () => visibleSessions
      .filter((session) => session.status === 'dibuka')
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    [visibleSessions],
  );

  const upcomingSessions = useMemo(
    () => visibleSessions
      .filter((session) => session.status === 'terjadwal' && Date.parse(session.startsAt) >= now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    [now, visibleSessions],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <RoleScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Jadwal Laboratorium"
        subtitle="Pantau jadwal mingguan dan sesi praktikum aktif"
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.segmented}>
          {([
            { key: 'mingguan', label: `Jadwal Mingguan (${visibleSchedules.length})` },
            { key: 'sesi', label: `Sesi (${activeSessions.length + upcomingSessions.length})` },
          ] as const).map((item) => {
            const active = item.key === activeTab;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setActiveTab(item.key)}
                style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: !selectedCourseId }}
            onPress={() => setSelectedCourseId('')}
            style={[styles.filter, !selectedCourseId && styles.filterSelected]}
          >
            <Text style={[styles.filterText, !selectedCourseId && styles.filterTextSelected]}>
              Semua
            </Text>
          </Pressable>
          {courseCatalog.data.map((course) => {
            const selected = selectedCourseId === course.id;
            return (
              <Pressable
                key={course.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setSelectedCourseId(course.id)}
                style={[styles.filter, selected && styles.filterSelected]}
              >
                <Text style={[styles.filterText, selected && styles.filterTextSelected]}>
                  {course.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {dashboard.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {dashboard.error ? <Text style={styles.error}>{dashboard.error}</Text> : null}

        {activeTab === 'mingguan' ? (
          visibleSchedules.length === 0 && !dashboard.loading ? (
            <View style={styles.emptyCard}>
              <Ionicons name="calendar-outline" size={30} color={colors.primary} />
              <Text style={styles.emptyTitle}>Belum ada jadwal mingguan</Text>
              <Text style={styles.muted}>Jadwal praktikum pada laboratorium tersedia akan muncul di sini.</Text>
            </View>
          ) : (
            visibleSchedules.map((schedule) => {
              const courseLabel = courseNameById.get(schedule.courseId) ?? schedule.courseId;
              const classLabel = classNameById.get(schedule.classId);
              const labLabel = schedule.laboratoryId ? labNameById.get(schedule.laboratoryId) : undefined;
              return (
                <View key={schedule.id} style={styles.card}>
                  <View style={styles.dayBadge}>
                    <Text style={styles.dayBadgeText}>
                      {(DAY_NAMES[schedule.dayOfWeek] ?? '—').slice(0, 3).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.cardCopy}>
                    <Text style={styles.cardTitle}>
                      {courseLabel}{classLabel ? ` · Kelas ${classLabel}` : ''}
                    </Text>
                    <Text style={styles.muted}>
                      {DAY_NAMES[schedule.dayOfWeek] ?? 'Hari belum tersedia'} · {schedule.startTime}–{schedule.endTime}
                    </Text>
                    {labLabel ? <Text style={styles.labTag}>{labLabel}</Text> : null}
                  </View>
                </View>
              );
            })
          )
        ) : (
          <>
            <Text style={styles.sectionTitle}>Sesi Berlangsung ({activeSessions.length})</Text>
            {activeSessions.length === 0 ? (
              <Text style={styles.muted}>Tidak ada sesi yang sedang berlangsung.</Text>
            ) : activeSessions.map((session) => (
              <SessionRow key={session.id} session={session} live labName={session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined} />
            ))}

            <Text style={styles.sectionTitle}>Sesi Mendatang ({upcomingSessions.length})</Text>
            {upcomingSessions.length === 0 ? (
              <Text style={styles.muted}>Belum ada sesi mendatang yang terjadwal.</Text>
            ) : upcomingSessions.map((session) => (
              <SessionRow key={session.id} session={session} labName={session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined} />
            ))}
          </>
        )}
      </ScrollView>
      <BottomNav />
    </SafeAreaView>
  );
}

function SessionRow({
  session,
  live,
  labName,
}: {
  session: SessionDoc;
  live?: boolean;
  labName?: string;
}) {
  return (
    <View style={[styles.card, live && styles.liveCard]}>
      <View style={[styles.iconWrap, live && styles.liveIconWrap]}>
        <Ionicons
          name={live ? 'radio-outline' : 'calendar-outline'}
          size={18}
          color={live ? colors.textOnPrimary : colors.primaryDark}
        />
      </View>
      <View style={styles.cardCopy}>
        <Text style={styles.cardTitle}>{session.practicumName} · Kelas {session.className}</Text>
        <Text style={styles.muted}>{sessionDate(session.startsAt)}</Text>
        {labName ? <Text style={styles.labTag}>{labName}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  filters: { gap: spacing.sm, paddingVertical: 2 },
  filter: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  filterSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 13 },
  filterTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  sectionTitle: { marginTop: spacing.xs, color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  liveCard: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  dayBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBadgeText: { color: colors.primaryDark, fontFamily: fonts.heading, fontSize: 12 },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveIconWrap: { backgroundColor: colors.primary },
  cardCopy: { flex: 1, gap: 2 },
  cardTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  labTag: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
});
