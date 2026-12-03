import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import BottomNav from '../../components/BottomNav';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabDashboard } from '../../hooks/useAslabDashboard';
import { useClasses } from '../../hooks/useClasses';
import { colors, fonts, radius, spacing } from '../../theme';
import type { ScheduleDoc, SessionDoc } from '../../types/praktikum';
import { compareByRecentFirst } from '../../utils/recentOrder';
import { getEffectiveSessionStatus } from '../../utils/session';
import { useAuthSession } from '../auth/AuthSessionContext';
import { manageHref } from '../crud/crud.utils';

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const DAY_FILTERS: { day: number | null; label: string }[] = [
  { day: null, label: 'Semua' },
  { day: 1, label: 'Sen' },
  { day: 2, label: 'Sel' },
  { day: 3, label: 'Rab' },
  { day: 4, label: 'Kam' },
  { day: 5, label: 'Jum' },
];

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
  const classesResult = useClasses();
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ScheduleTab>('mingguan');
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearInterval(timer);
    };
  }, []));

  const courseNameById = useMemo(
    () => new Map(courseCatalog.data.map((course) => [course.id, course.name])),
    [courseCatalog.data],
  );
  const classNameById = useMemo(
    () => new Map(classesResult.data.map((item) => [item.id, item.className])),
    [classesResult.data],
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
        && (!selectedCourseId || schedule.courseId === selectedCourseId)
        && (selectedDay === null || schedule.dayOfWeek === selectedDay))
      .sort((a, b) => compareByRecentFirst(
        'schedules',
        a,
        b,
        (left, right) => left.dayOfWeek - right.dayOfWeek || left.startTime.localeCompare(right.startTime),
      )),
    [dashboard.schedules, selectedCourseId, selectedDay, visibleLabIds],
  );

  const groupedSchedules = useMemo(() => {
    const byDay = new Map<number, ScheduleDoc[]>();
    for (const schedule of visibleSchedules) {
      const list = byDay.get(schedule.dayOfWeek) ?? [];
      list.push(schedule);
      byDay.set(schedule.dayOfWeek, list);
    }
    return [...byDay.entries()]
      .sort(([, aSchedules], [, bSchedules]) => compareByRecentFirst(
        'schedules',
        aSchedules[0],
        bSchedules[0],
        (left, right) => left.dayOfWeek - right.dayOfWeek,
      ))
      .map(([day, schedules]) => ({ day, schedules }));
  }, [visibleSchedules]);

  const visibleSessions = useMemo(
    () => dashboard.sessions.filter((session) => visibleLabIds.has(session.laboratoryId ?? '')
      && (!selectedCourseId || session.courseId === selectedCourseId)),
    [dashboard.sessions, selectedCourseId, visibleLabIds],
  );

  const activeSessions = useMemo(
    () => visibleSessions
      .filter((session) => session.status === 'dibuka')
      .sort((a, b) => compareByRecentFirst(
        'sessions',
        a,
        b,
        (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
      )),
    [visibleSessions],
  );

  const upcomingSessions = useMemo(
    () => visibleSessions
      .filter((session) => session.status === 'terjadwal' && Date.parse(session.startsAt) >= now)
      .sort((a, b) => compareByRecentFirst(
        'sessions',
        a,
        b,
        (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
      )),
    [now, visibleSessions],
  );

  const activeCourseLabel = selectedCourseId
    ? courseNameById.get(selectedCourseId) ?? 'Mata kuliah terpilih'
    : 'Semua mata kuliah';

  const selectCourseFilter = (courseId: string) => {
    setSelectedCourseId(courseId);
    setFilterSheetOpen(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Jadwal</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>
              {activeTab === 'mingguan'
                ? `${visibleSchedules.length} jadwal`
                : `${activeSessions.length + upcomingSessions.length} sesi`}
            </Text>
          </View>
        </View>

        <View style={styles.filterBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter mata kuliah"
            onPress={() => setFilterSheetOpen(true)}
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
                  size={15}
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
                  size={14}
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
              style={({ pressed }) => [styles.resetPill, pressed && styles.resetPillPressed]}
            >
              {({ pressed }) => (
                <Text style={[styles.resetPillText, pressed && styles.resetPillTextPressed]}>
                  Reset
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>

        <View style={styles.folderTabRow}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'mingguan' }}
            onPress={() => setActiveTab('mingguan')}
            style={({ pressed }) => [
              styles.folderTab,
              activeTab === 'mingguan' && styles.folderTabActive,
              pressed && activeTab !== 'mingguan' && styles.folderTabPressed,
            ]}
          >
            <View style={styles.folderTabLabelRow}>
              <Text style={[styles.folderTabText, activeTab === 'mingguan' && styles.folderTabTextActive]}>
                Mingguan
              </Text>
              <View style={[styles.folderCountPill, activeTab === 'mingguan' && styles.folderCountPillActive]}>
                <Text style={[styles.folderCountText, activeTab === 'mingguan' && styles.folderCountTextActive]}>
                  {visibleSchedules.length}
                </Text>
              </View>
            </View>
            {activeTab === 'mingguan' ? <View style={styles.folderIndicator} /> : null}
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
                Sesi
              </Text>
              <View style={[styles.folderCountPill, activeTab === 'sesi' && styles.folderCountPillActive]}>
                <Text style={[styles.folderCountText, activeTab === 'sesi' && styles.folderCountTextActive]}>
                  {activeSessions.length + upcomingSessions.length}
                </Text>
              </View>
            </View>
            {activeTab === 'sesi' ? <View style={styles.folderIndicator} /> : null}
          </Pressable>
        </View>

        {activeTab === 'mingguan' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayStrip}
          >
            {DAY_FILTERS.map((item) => {
              const selected = selectedDay === item.day;
              return (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedDay(item.day)}
                  style={({ pressed }) => [
                    styles.dayPill,
                    selected && styles.dayPillSelected,
                    pressed && !selected && styles.dayPillPressed,
                  ]}
                >
                  <Text style={[styles.dayPillText, selected && styles.dayPillTextSelected]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {dashboard.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {dashboard.error ? <Text style={styles.error}>{dashboard.error}</Text> : null}

        {activeTab === 'mingguan' ? (
          groupedSchedules.length === 0 && !dashboard.loading ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="calendar-outline" size={22} color={colors.primaryDark} />
              </View>
              <Text style={styles.emptyTitle}>Belum ada jadwal mingguan</Text>
              <Text style={styles.muted}>
                {selectedDay !== null
                  ? `Tidak ada jadwal praktikum pada hari ${DAY_NAMES[selectedDay]}.`
                  : 'Jadwal praktikum akan tampil otomatis di sini.'}
              </Text>
            </View>
          ) : (
            <View style={styles.dayGroups}>
              {groupedSchedules.map(({ day, schedules }) => (
                <View key={day} style={styles.groupedCard}>
                  <View style={styles.groupedHeader}>
                    <View style={styles.groupedHeaderLeft}>
                      <Ionicons name="calendar" size={14} color={colors.primary} />
                      <Text style={styles.groupedHeaderTitle}>{DAY_NAMES[day] ?? 'Hari'}</Text>
                    </View>
                    <View style={styles.headerCountPill}>
                      <Text style={styles.headerCountText}>{schedules.length}</Text>
                    </View>
                  </View>
                  {schedules.map((schedule, index) => {
                    const courseLabel = courseNameById.get(schedule.courseId) ?? schedule.courseId;
                    const classLabel = classNameById.get(schedule.classId);
                    const labLabel = schedule.laboratoryId
                      ? labNameById.get(schedule.laboratoryId)
                      : undefined;
                    return (
                      <Pressable
                        key={schedule.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Detail jadwal ${courseLabel}`}
                        onPress={() =>
                          router.push({
                            pathname: '/schedule/schedule/[id]',
                            params: { id: schedule.id },
                          })
                        }
                        style={({ pressed }) => [
                          styles.scheduleRow,
                          index > 0 && styles.rowBorder,
                          pressed && styles.rowPressed,
                        ]}
                      >
                        <View style={styles.timePill}>
                          <Text style={styles.timeStart}>{schedule.startTime}</Text>
                          <Text style={styles.timeEnd}>{schedule.endTime}</Text>
                        </View>
                        <View style={styles.rowCopy}>
                          <Text style={styles.rowTitle} numberOfLines={2}>
                            {courseLabel}
                          </Text>
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {[
                              classLabel ? `Kelas ${classLabel}` : null,
                              labLabel ?? null,
                            ].filter(Boolean).join(' · ') || 'Detail kelas belum tersedia'}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          )
        ) : (
          <View style={styles.dayGroups}>
            <View style={styles.groupedCard}>
              <View style={styles.groupedHeader}>
                <Text style={styles.groupedHeaderTitle}>Sesi berlangsung</Text>
                <View style={styles.headerCountPill}>
                  <Text style={styles.headerCountText}>{activeSessions.length}</Text>
                </View>
              </View>
              {activeSessions.length === 0 ? (
                <View style={styles.emptyInlineWrap}>
                  <Text style={styles.muted}>Tidak ada sesi yang sedang berlangsung.</Text>
                </View>
              ) : (
                activeSessions.map((session, index) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    live
                    bordered={index > 0}
                    labName={session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined}
                    onPress={() =>
                      router.push({ pathname: '/schedule/[id]', params: { id: session.id } })
                    }
                  />
                ))
              )}
            </View>

            <View style={styles.groupedCard}>
              <View style={styles.groupedHeader}>
                <Text style={styles.groupedHeaderTitle}>Sesi mendatang</Text>
                <View style={styles.headerCountPill}>
                  <Text style={styles.headerCountText}>{upcomingSessions.length}</Text>
                </View>
              </View>
              {upcomingSessions.length === 0 ? (
                <View style={styles.emptyInlineWrap}>
                  <Text style={styles.muted}>Belum ada sesi mendatang yang terjadwal.</Text>
                </View>
              ) : (
                upcomingSessions.map((session, index) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    bordered={index > 0}
                    labName={session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined}
                    onPress={() =>
                      router.push({ pathname: '/schedule/[id]', params: { id: session.id } })
                    }
                    onMoveSchedule={
                      getEffectiveSessionStatus(session, now) === 'terjadwal'
                        ? () => router.push(manageHref('/assistant/manage/session-form', session.id))
                        : undefined
                    }
                  />
                ))
              )}
            </View>
          </View>
        )}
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

function SessionRow({
  session,
  live,
  bordered,
  labName,
  onPress,
  onMoveSchedule,
}: {
  session: SessionDoc;
  live?: boolean;
  bordered?: boolean;
  labName?: string;
  onPress?: () => void;
  onMoveSchedule?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Detail sesi ${session.practicumName}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.scheduleRow,
        bordered && styles.rowBorder,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.iconTile}>
        <Ionicons
          name={live ? 'book-outline' : 'calendar-outline'}
          size={18}
          color={live ? colors.primary : colors.primaryDark}
        />
      </View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {session.practicumName} · Kelas {session.className}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {[sessionDate(session.startsAt), labName ?? null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {live ? (
        <View style={styles.liveBadge}>
          <Text style={styles.liveBadgeText}>Dibuka</Text>
        </View>
      ) : onMoveSchedule ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pindah sesi ${session.practicumName}`}
          onPress={onMoveSchedule}
          style={({ pressed }) => [styles.moveButton, pressed && styles.moveButtonPressed]}
        >
          <Ionicons name="calendar-outline" size={14} color={colors.primaryDark} />
          <Text style={styles.moveButtonText}>Pindah Sesi</Text>
        </Pressable>
      ) : null}
      {!onMoveSchedule ? (
        <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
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
  countBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  countBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: -spacing.xs,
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
  filterTriggerTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  filterTriggerTextPressed: { color: colors.textOnPrimary },
  resetPill: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPillPressed: { backgroundColor: colors.primary, transform: [{ scale: 0.96 }] },
  resetPillText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  resetPillTextPressed: { color: colors.textOnPrimary },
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
    paddingHorizontal: spacing.md,
    borderRadius: 16,
    backgroundColor: '#F6F0F3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  folderTabPressed: { backgroundColor: colors.primarySofter },
  folderTabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  folderTabText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 13 },
  folderTabTextActive: { color: colors.ink, fontFamily: fonts.bold },
  folderCountPill: {
    minWidth: 22,
    height: 20,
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
  dayStrip: { gap: spacing.xs, paddingVertical: 2 },
  dayPill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  dayPillPressed: { backgroundColor: colors.primarySofter },
  dayPillText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12.5 },
  dayPillTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  dayGroups: { gap: spacing.md },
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
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
  },
  rowPressed: { backgroundColor: colors.primarySofter },
  timePill: {
    width: 60,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#FCE4EE',
    borderWidth: 1,
    borderColor: '#F6C7DA',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  timeStart: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  timeEnd: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileLive: { backgroundColor: colors.successBg },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 19,
  },
  rowMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  liveBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  liveBadgeText: { color: colors.success, fontFamily: fonts.bold, fontSize: 11 },
  moveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: '#F3C7DA',
  },
  moveButtonPressed: {
    backgroundColor: '#FBE5EE',
  },
  moveButtonText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  emptyInlineWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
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
  muted: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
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
  sheetTitle: { color: colors.ink, fontFamily: fonts.heading, fontSize: 18 },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetClosePressed: { backgroundColor: colors.primary },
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
  sheetOptionText: { flex: 1, color: colors.ink, fontFamily: fonts.semiBold, fontSize: 14 },
  sheetOptionTextSelected: { color: colors.primaryDark, fontFamily: fonts.bold },
});
