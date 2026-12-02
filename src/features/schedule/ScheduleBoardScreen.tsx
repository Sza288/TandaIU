
import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { useClasses } from '../../hooks/useClasses';
import { useEnrollments } from '../../hooks/useEnrollments';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useSchedules } from '../../hooks/useSchedules';
import { useAuthSession } from '../auth/AuthSessionContext';
import { getCourseById } from '../../utils/academic';
import type { ScheduleDoc } from '../../types/praktikum';
import { colors, fonts, radius, spacing } from '../../theme';

type DayKey = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const WEEKDAYS: DayKey[] = [1, 2, 3, 4, 5];

const DAY_LABEL: Record<number, string> = {
  0: 'Minggu',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
};

const DAY_FILTERS: { day: DayKey | null; label: string }[] = [
  { day: null, label: 'Semua' },
  { day: 1, label: 'Sen' },
  { day: 2, label: 'Sel' },
  { day: 3, label: 'Rab' },
  { day: 4, label: 'Kam' },
  { day: 5, label: 'Jum' },
];

export default function ScheduleBoardScreen() {
  const [selectedDay, setSelectedDay] = useState<DayKey | null>(null);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/praktikan');
    }
  };

  const authSession = useAuthSession();
  const profile =
    authSession?.status === 'authenticated'
      ? authSession.profile
      : null;

  const role = profile?.role ?? null;
  const praktikanId =
    role === 'praktikan' ? profile?.uid ?? null : null;

  const enrollmentResult = useEnrollments(
    praktikanId ? { praktikanId } : undefined,
  );

  const enrolledClassIds = useMemo(
    () =>
      [...new Set(
        enrollmentResult.data.map((item) => item.classId),
      )].sort(),
    [enrollmentResult.data],
  );

  const scheduleResult = useSchedules(
    role === 'praktikan'
      ? { classIds: enrolledClassIds }
      : undefined,
  );

  const classResult = useClasses({
    classIds: enrolledClassIds,
  });

  const laboratoryResult = useLaboratories();

  const classById = useMemo(
    () =>
      new Map(
        classResult.data.map((item) => [item.id, item]),
      ),
    [classResult.data],
  );

  const laboratoryById = useMemo(
    () =>
      new Map(
        laboratoryResult.data.map((item) => [item.id, item]),
      ),
    [laboratoryResult.data],
  );

  const allGroups = useMemo(() => {
    const byDay = new Map<DayKey, ScheduleDoc[]>();

    for (const schedule of scheduleResult.data) {
      if (!classById.has(schedule.classId)) continue;

      const day = schedule.dayOfWeek as DayKey;

      if (!WEEKDAYS.includes(day)) continue;

      const current = byDay.get(day) ?? [];

      current.push(schedule);
      byDay.set(day, current);
    }

    return WEEKDAYS
      .filter((day) => (byDay.get(day)?.length ?? 0) > 0)
      .map((day) => ({
        day,
        schedules: [...(byDay.get(day) ?? [])].sort(
          (a, b) => a.startTime.localeCompare(b.startTime),
        ),
      }));
  }, [classById, scheduleResult.data]);

  const groups = useMemo(
    () =>
      selectedDay === null
        ? allGroups
        : allGroups.filter(
            (group) => group.day === selectedDay,
          ),
    [allGroups, selectedDay],
  );

  const loading =
    classResult.loading ||
    scheduleResult.loading ||
    (role === 'praktikan' && enrollmentResult.loading);

  const error =
    classResult.error ??
    scheduleResult.error ??
    (role === 'praktikan'
      ? enrollmentResult.error
      : null);

  return (
    <SafeAreaView
      style={styles.container}
      edges={['top', 'left', 'right']}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={handleBack}
            style={styles.headerButton}
          >
            <Ionicons
              name="chevron-back"
              size={25}
              color={colors.text}
            />
          </Pressable>

          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>
              {role === 'asprak'
                ? 'PERAN ASPRAK'
                : role === 'asisten'
                  ? 'PERAN ASISTEN'
                  : role === 'praktikan'
                    ? 'PERAN PRAKTIKAN'
                    : 'JADWAL'}
            </Text>

            <Text style={styles.title}>
              Jadwal Mingguan
            </Text>
          </View>
        </View>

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
                  pressed &&
                    !selected &&
                    styles.dayPillPressed,
                ]}
              >
                <Text
                  style={[
                    styles.dayPillText,
                    selected && styles.dayPillTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>
              Memuat jadwal...
            </Text>
          </View>
        ) : error ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIconCircleDanger}>
              <Ionicons
                name="cloud-offline-outline"
                size={22}
                color={colors.danger}
              />
            </View>

            <Text style={styles.stateTitle}>
              Jadwal tidak dapat dimuat
            </Text>

            <Text style={styles.stateText}>
              {error}
            </Text>
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIconCircle}>
              <Ionicons
                name="calendar-clear-outline"
                size={22}
                color={colors.primaryDark}
              />
            </View>

            <Text style={styles.stateTitle}>
              Belum ada jadwal
            </Text>

            <Text style={styles.stateText}>
              {selectedDay !== null
                ? `Tidak ada jadwal praktikum pada hari ${DAY_LABEL[selectedDay]}.`
                : 'Jadwal praktikum Senin sampai Jumat akan tampil di sini.'}
            </Text>
          </View>
        ) : (
          <View style={styles.dayGroups}>
            {groups.map(({ day, schedules }) => (
              <View
                key={day}
                style={styles.groupedCard}
              >
                <View style={styles.groupedHeader}>
                  <View style={styles.groupedHeaderLeft}>
                    <Ionicons
                      name="calendar"
                      size={14}
                      color={colors.primary}
                    />

                    <Text style={styles.groupedHeaderTitle}>
                      {DAY_LABEL[day]}
                    </Text>
                  </View>

                  <View style={styles.headerCountPill}>
                    <Text style={styles.headerCountText}>
                      {schedules.length}
                    </Text>
                  </View>
                </View>

                {schedules.map((schedule, index) => {
                  const classDoc = classById.get(
                    schedule.classId,
                  );

                  const laboratoryName =
                    (schedule.laboratoryId
                      ? laboratoryById.get(
                          schedule.laboratoryId,
                        )?.name
                      : undefined) ??
                    schedule.room ??
                    'Laboratorium tidak diketahui';

                  const courseName =
                    getCourseById(schedule.courseId)?.name ??
                    classDoc?.className ??
                    'Praktikum';

                  return (
                    <Pressable
                      key={schedule.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Jadwal ${courseName}`}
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
                        <Text style={styles.timeStart}>
                          {schedule.startTime}
                        </Text>

                        <Text style={styles.timeEnd}>
                          {schedule.endTime}
                        </Text>
                      </View>

                      <View style={styles.rowCopy}>
                        <Text
                          style={styles.rowTitle}
                          numberOfLines={2}
                        >
                          {courseName}
                        </Text>

                        <Text
                          style={styles.rowMeta}
                          numberOfLines={1}
                        >
                          {[
                            classDoc
                              ? `Kelas ${classDoc.className}`
                              : null,
                            laboratoryName,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>

                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color="#D88AA8"
                      />
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    gap: spacing.lg,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  title: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  dayStrip: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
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
  dayPillPressed: {
    backgroundColor: colors.primarySofter,
  },
  dayPillText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  dayPillTextSelected: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
  },
  dayGroups: {
    gap: spacing.md,
  },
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
  rowPressed: {
    backgroundColor: colors.primarySofter,
  },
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
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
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
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
  },
  stateIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stateIconCircleDanger: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stateTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  stateText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
