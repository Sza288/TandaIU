import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ScreenHeader from '../../components/ScreenHeader';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabSchedules } from '../../hooks/useAslabSchedules';
import { useAuthSession } from '../auth/AuthSessionContext';
import {
  addStudentToSchedule,
  aslabPraktikanDirectoryReader,
  getAslabClasses,
  getCallableErrorMessage,
  type AslabClassLabel,
  type EnrollmentSetup,
  withdrawStudentFromSchedule,
} from '../../services/aslabService';
import { confirmAction, DAY_LABELS, goBackOr } from '../crud/crud.utils';
import { colors, fonts, radius, shadows, spacing } from '../../theme';

type EnrollmentTab = 'add' | 'enrolled';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AslabEnrollmentScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const aslabUid = profile?.role === 'aslab' ? profile.uid : null;
  const scope = useAslabSchedules(aslabUid);
  const courseCatalog = useAslabCourseCatalog(aslabUid);
  const courseNames = useMemo(
    () => new Map(courseCatalog.data.map((course) => [course.id, course.name])),
    [courseCatalog.data],
  );
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
  const [activeTab, setActiveTab] = useState<EnrollmentTab>('add');
  const [classLabelsState, setClassLabelsState] = useState<{
    uid: string;
    data: AslabClassLabel[];
    error: string | null;
  } | null>(null);
  const [setupResult, setSetupResult] = useState<{
    scheduleId: string;
    refreshKey: number;
    setup?: EnrollmentSetup;
    error?: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [selectedStudentUid, setSelectedStudentUid] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const activeSchedules = useMemo(
    () => scope.schedules.filter((schedule) => {
      const laboratory = scope.laboratories.find((item) => item.id === schedule.laboratoryId);
      return laboratory?.isActive !== false
        && Boolean(laboratory?.courseIds.includes(schedule.courseId));
    }).sort((a, b) => a.courseId.localeCompare(b.courseId)
      || a.classId.localeCompare(b.classId)
      || a.dayOfWeek - b.dayOfWeek
      || a.startTime.localeCompare(b.startTime)),
    [scope.laboratories, scope.schedules],
  );

  const effectiveScheduleId = activeSchedules.some((item) => item.id === selectedScheduleId)
    ? selectedScheduleId
    : activeSchedules[0]?.id ?? '';

  useFocusEffect(useCallback(() => {
    if (!aslabUid) return undefined;
    let active = true;
    void getAslabClasses().then((data) => {
      if (active) setClassLabelsState({ uid: aslabUid, data, error: null });
    }).catch((error: unknown) => {
      if (active) setClassLabelsState({
        uid: aslabUid,
        data: [],
        error: getCallableErrorMessage(error, 'Nama kelas'),
      });
    });
    return () => {
      active = false;
    };
  }, [aslabUid]));

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    if (!effectiveScheduleId) return undefined;
    void aslabPraktikanDirectoryReader.readForSchedule(effectiveScheduleId)
      .then((result) => {
        if (!cancelled) {
          setSetupResult({ scheduleId: effectiveScheduleId, refreshKey, setup: result });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSetupResult({
            scheduleId: effectiveScheduleId,
            refreshKey,
            error: getCallableErrorMessage(error),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveScheduleId, refreshKey]));

  const currentSetupResult = setupResult?.scheduleId === effectiveScheduleId
    && setupResult.refreshKey === refreshKey
    ? setupResult
    : null;
  const setup = currentSetupResult?.setup ?? null;
  const loadingSetup = Boolean(effectiveScheduleId) && !currentSetupResult;
  const setupError = currentSetupResult?.error ?? null;
  const classNameById = useMemo(() => {
    const labels = aslabUid && classLabelsState?.uid === aslabUid
      ? classLabelsState.data
      : [];
    return new Map(labels.map((item) => [item.id, item.className]));
  }, [aslabUid, classLabelsState]);
  const classLabelsError = aslabUid && classLabelsState?.uid === aslabUid
    ? classLabelsState.error
    : null;

  const enrolledUids = useMemo(
    () => new Set(
      setup?.enrollments
        .filter((enrollment) => enrollment.active && enrollment.enrolled)
        .map((enrollment) => enrollment.praktikanId) ?? [],
    ),
    [setup?.enrollments],
  );

  const normalizedQuery = search.trim().toLocaleLowerCase('id-ID');

  const visibleStudents = useMemo(
    () => (setup?.students ?? []).filter((student) => (!normalizedQuery
      || student.name.toLocaleLowerCase('id-ID').includes(normalizedQuery)
      || student.studentCode.toLocaleLowerCase('id-ID').includes(normalizedQuery))
      && !enrolledUids.has(student.uid)),
    [enrolledUids, normalizedQuery, setup?.students],
  );

  const enrolledStudents = useMemo(
    () => (setup?.enrollments ?? []).filter((enrollment) => enrollment.active
      && enrollment.enrolled
      && (!normalizedQuery
        || enrollment.name.toLocaleLowerCase('id-ID').includes(normalizedQuery)
        || enrollment.studentCode.toLocaleLowerCase('id-ID').includes(normalizedQuery))),
    [normalizedQuery, setup?.enrollments],
  );

  const totalEnrolledCount = useMemo(
    () => (setup?.enrollments ?? []).filter((e) => e.active && e.enrolled).length,
    [setup?.enrollments],
  );

  const addSelectedStudent = async () => {
    if (!effectiveScheduleId || !selectedStudentUid) return;
    const student = setup?.students.find((item) => item.uid === selectedStudentUid);
    setBusyUid(selectedStudentUid);
    setFeedback(null);
    try {
      await addStudentToSchedule(effectiveScheduleId, selectedStudentUid);
      setFeedback(`${student?.name ?? 'Praktikan'} berhasil ditambahkan ke jadwal.`);
      setSelectedStudentUid('');
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setFeedback(getCallableErrorMessage(error));
    } finally {
      setBusyUid(null);
    }
  };

  const confirmWithdraw = (uid: string, name: string) => {
    confirmAction({
      title: 'Tarik enrollment?',
      message: `${name} tidak lagi menjadi peserta jadwal ini. Riwayat presensi tidak dihapus.`,
      confirmLabel: 'Tarik enrollment',
      destructive: true,
      onConfirm: () => {
        setBusyUid(uid);
        setFeedback(null);
        void withdrawStudentFromSchedule(effectiveScheduleId, uid)
          .then(() => {
            setFeedback(`Enrollment ${name} telah ditarik dari jadwal ini.`);
            setRefreshKey((current) => current + 1);
          })
          .catch((error: unknown) => setFeedback(getCallableErrorMessage(error)))
          .finally(() => setBusyUid(null));
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Pengelolaan Aslab"
        title="Enrollment Praktikan"
        onBack={() => goBackOr(router, '/aslab')}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topPanel}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={20} color={colors.primary} />
            <TextInput
              accessibilityLabel="Cari praktikan"
              value={search}
              onChangeText={setSearch}
              placeholder="Cari nama atau NIM praktikan..."
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
                <Ionicons name="close-circle" size={20} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.scheduleHeader}>
            <Text style={styles.stripLabel}>Pilih jadwal</Text>
            {setup ? (
              <Text style={styles.semesterPill}>Semester {setup.schedule.semester}</Text>
            ) : null}
          </View>

          {scope.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {scope.error ? <Text style={styles.error}>{scope.error}</Text> : null}
          {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
          {classLabelsError ? <Text style={styles.error}>{classLabelsError}</Text> : null}

          {!scope.loading && activeSchedules.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.scheduleStrip}
              keyboardShouldPersistTaps="handled"
            >
              {activeSchedules.map((schedule) => {
                const selected = schedule.id === effectiveScheduleId;
                const laboratory = scope.laboratories.find((item) => item.id === schedule.laboratoryId);
                const courseName = courseNames.get(schedule.courseId) ?? schedule.courseId;
                const className = classNameById.get(schedule.classId);
                return (
                  <Pressable
                    key={schedule.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setSelectedScheduleId(schedule.id);
                      setSelectedStudentUid('');
                      setFeedback(null);
                    }}
                    style={[styles.scheduleChip, selected && styles.scheduleChipSelected]}
                  >
                    <Text
                      style={[styles.scheduleChipCourse, selected && styles.scheduleChipTextSelected]}
                      numberOfLines={1}
                    >
                      {courseName}{className ? ` · ${className}` : ''}
                    </Text>
                    <Text
                      style={[styles.scheduleChipMeta, selected && styles.scheduleChipTextSelected]}
                      numberOfLines={1}
                    >
                      {DAY_LABELS[schedule.dayOfWeek] ?? '—'} {schedule.startTime} · {laboratory?.name ?? 'Lab'}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.segmented}>
            {([
              { key: 'add', label: `Tambah (${visibleStudents.length})` },
              { key: 'enrolled', label: `Terdaftar (${totalEnrolledCount})` },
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
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {feedback ? (
            <View style={styles.feedbackBanner}>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.primaryDark} />
              <Text style={styles.feedback}>{feedback}</Text>
            </View>
          ) : null}

          {!scope.loading && !scope.error && activeSchedules.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="calendar-outline" size={28} color={colors.primary} />
              <Text style={styles.emptyTitle}>Belum ada jadwal aktif</Text>
              <Text style={styles.muted}>Tambahkan jadwal pada laboratorium aktif terlebih dahulu.</Text>
            </View>
          ) : null}

          {loadingSetup ? <ActivityIndicator color={colors.primary} /> : null}
          {setupError ? <Text style={styles.error}>{setupError}</Text> : null}

          {setup && activeTab === 'add' ? (
            <>
              {setup.students.length === 0 ? (
                <Text style={styles.muted}>Direktori praktikan belum memiliki mahasiswa untuk semester ini.</Text>
              ) : null}
              {setup.students.length > 0 && visibleStudents.length === 0 ? (
                <Text style={styles.muted}>Tidak ada mahasiswa tersedia yang cocok dengan pencarian.</Text>
              ) : null}
              {visibleStudents.map((student) => {
                const selected = student.uid === selectedStudentUid;
                return (
                  <Pressable
                    key={student.uid}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => setSelectedStudentUid(selected ? '' : student.uid)}
                    style={[styles.studentCard, selected && styles.studentCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(student.name)}</Text>
                    </View>
                    <View style={styles.studentCopy}>
                      <Text style={styles.studentName} numberOfLines={1}>{student.name}</Text>
                      <Text style={styles.muted}>NIM {student.studentCode}</Text>
                    </View>
                    <Ionicons
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={selected ? colors.primary : colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </>
          ) : null}

          {setup && activeTab === 'enrolled' ? (
            <>
              {enrolledStudents.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="people-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>
                    {normalizedQuery ? 'Tidak ditemukan' : 'Belum ada peserta terdaftar'}
                  </Text>
                  <Text style={styles.muted}>
                    {normalizedQuery
                      ? 'Coba kata kunci nama atau NIM lain.'
                      : 'Pindah ke tab Tambah untuk mendaftarkan praktikan ke jadwal ini.'}
                  </Text>
                </View>
              ) : enrolledStudents.map((enrollment) => (
                <View key={enrollment.id} style={styles.studentCard}>
                  <View style={[styles.avatar, styles.enrolledAvatar]}>
                    <Ionicons name="checkmark" size={18} color={colors.success} />
                  </View>
                  <View style={styles.studentCopy}>
                    <Text style={styles.studentName} numberOfLines={1}>{enrollment.name}</Text>
                    <Text style={styles.muted}>NIM {enrollment.studentCode}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Tarik enrollment ${enrollment.name}`}
                    disabled={busyUid === enrollment.praktikanId}
                    onPress={() => confirmWithdraw(enrollment.praktikanId, enrollment.name)}
                    style={styles.withdrawButton}
                  >
                    {busyUid === enrollment.praktikanId
                      ? <ActivityIndicator size="small" color={colors.danger} />
                      : <Text style={styles.withdrawText}>Tarik</Text>}
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}
        </ScrollView>

        {setup && activeTab === 'add' ? (
          <View style={styles.footerBar}>
            <Pressable
              accessibilityRole="button"
              disabled={!selectedStudentUid || busyUid !== null}
              onPress={() => void addSelectedStudent()}
              style={({ pressed }) => [
                styles.addButton,
                (!selectedStudentUid || busyUid !== null) && styles.disabled,
                pressed && selectedStudentUid && busyUid === null && styles.pressed,
              ]}
            >
              {busyUid === selectedStudentUid && selectedStudentUid
                ? <ActivityIndicator color={colors.textOnPrimary} />
                : <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />}
              <Text style={styles.addText}>Daftarkan ke Jadwal Ini</Text>
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  topPanel: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  searchBox: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  scheduleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stripLabel: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  semesterPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 11,
    overflow: 'hidden',
  },
  scheduleStrip: { gap: spacing.sm, paddingVertical: 2 },
  scheduleChip: {
    maxWidth: 220,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    gap: 2,
  },
  scheduleChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  scheduleChipCourse: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  scheduleChipMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 11 },
  scheduleChipTextSelected: { color: colors.textOnPrimary },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  studentCard: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  studentCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  enrolledAvatar: { backgroundColor: colors.successBg },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  studentCopy: { flex: 1, gap: 2 },
  studentName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  withdrawButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
  },
  withdrawText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
  footerBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  addButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  addText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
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
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
  feedback: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
