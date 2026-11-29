import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { colors, fonts, radius, spacing } from '../../theme';

export default function AslabEnrollmentScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const aslabUid = profile?.role === 'aslab' ? profile.uid : null;
  const scope = useAslabSchedules(aslabUid);
  const courseCatalog = useAslabCourseCatalog(aslabUid);
  const courseNames = new Map(courseCatalog.data.map((course) => [course.id, course.name]));
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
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
    if (!selectedScheduleId) return undefined;
    void aslabPraktikanDirectoryReader.readForSchedule(selectedScheduleId)
      .then((result) => {
        if (!cancelled) {
          setSetupResult({ scheduleId: selectedScheduleId, refreshKey, setup: result });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSetupResult({
            scheduleId: selectedScheduleId,
            refreshKey,
            error: getCallableErrorMessage(error),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedScheduleId, refreshKey]));

  const currentSetupResult = setupResult?.scheduleId === selectedScheduleId
    && setupResult.refreshKey === refreshKey
    ? setupResult
    : null;
  const setup = currentSetupResult?.setup ?? null;
  const loadingSetup = Boolean(selectedScheduleId) && !currentSetupResult;
  const setupError = currentSetupResult?.error ?? null;
  const classLabels = aslabUid && classLabelsState?.uid === aslabUid
    ? classLabelsState.data
    : [];
  const classNameById = new Map(classLabels.map((item) => [item.id, item.className]));
  const classLabelsLoading = Boolean(aslabUid && classLabelsState?.uid !== aslabUid);
  const classLabelsError = aslabUid && classLabelsState?.uid === aslabUid
    ? classLabelsState.error
    : null;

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
  const enrolledUids = new Set(
    setup?.enrollments
      .filter((enrollment) => enrollment.active && enrollment.enrolled)
      .map((enrollment) => enrollment.praktikanId) ?? [],
  );
  const visibleStudents = (setup?.students ?? []).filter((student) => {
    const queryText = search.trim().toLocaleLowerCase('id-ID');
    return (!queryText
      || student.name.toLocaleLowerCase('id-ID').includes(queryText)
      || student.studentCode.toLocaleLowerCase('id-ID').includes(queryText))
      && !enrolledUids.has(student.uid);
  });
  const enrolledStudents = setup?.enrollments.filter((enrollment) =>
    enrollment.active && enrollment.enrolled) ?? [];

  const addSelectedStudent = async () => {
    if (!selectedScheduleId || !selectedStudentUid) return;
    const student = setup?.students.find((item) => item.uid === selectedStudentUid);
    setBusyUid(selectedStudentUid);
    setFeedback(null);
    try {
      await addStudentToSchedule(selectedScheduleId, selectedStudentUid);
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
        void withdrawStudentFromSchedule(selectedScheduleId, uid)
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
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Pengelolaan Aslab"
        title="Enrollment Praktikan"
        onBack={() => goBackOr(router, '/aslab')}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Pilih jadwal praktikum</Text>
        {scope.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {courseCatalog.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {classLabelsLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {scope.error ? <Text style={styles.error}>{scope.error}</Text> : null}
        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
        {classLabelsError ? <Text style={styles.error}>{classLabelsError}</Text> : null}
        {!scope.loading && !scope.error && activeSchedules.length === 0 ? (
          <Text style={styles.muted}>Belum ada jadwal aktif pada laboratorium dalam scope.</Text>
        ) : null}
        <View style={styles.scheduleList}>
          {activeSchedules.map((schedule) => {
            const selected = schedule.id === selectedScheduleId;
            const laboratory = scope.laboratories.find((item) => item.id === schedule.laboratoryId);
            return (
              <Pressable
                key={schedule.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setSelectedScheduleId(schedule.id);
                  setSelectedStudentUid('');
                  setFeedback(null);
                  setSearch('');
                }}
                style={[styles.scheduleOption, selected && styles.scheduleSelected]}
              >
                <View style={styles.scheduleCopy}>
                  <Text style={[styles.course, selected && styles.selectedText]}>
                    {courseNames.get(schedule.courseId) ?? 'Mata kuliah belum tersedia'}
                  </Text>
                  <Text style={[styles.scheduleTitle, selected && styles.selectedText]}>
                    Kelas {classNameById.get(schedule.classId) || 'belum diketahui'}
                    {' · '}{DAY_LABELS[schedule.dayOfWeek] ?? 'Hari belum tersedia'}
                  </Text>
                  <Text style={styles.muted}>
                    {schedule.startTime}–{schedule.endTime}
                    {' · '}{laboratory?.name ?? 'Laboratorium belum tersedia'}
                  </Text>
                </View>
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={selected ? colors.primary : colors.textMuted}
                />
              </Pressable>
            );
          })}
        </View>

        {loadingSetup ? <ActivityIndicator color={colors.primary} /> : null}
        {setupError ? <Text style={styles.error}>{setupError}</Text> : null}
        {setup ? (
          <>
            <View style={styles.scheduleSummary}>
              <Text style={styles.sectionTitle}>
                {courseNames.get(setup.schedule.courseId) ?? 'Mata kuliah belum tersedia'}
              </Text>
              <Text style={styles.muted}>
                Kelas {setup.schedule.className.trim()
                  || classNameById.get(setup.schedule.classId)
                  || 'belum diketahui'} · Semester {setup.schedule.semester}
              </Text>
              <Text style={styles.muted}>
                {typeof setup.schedule.dayOfWeek === 'number'
                  ? DAY_LABELS[setup.schedule.dayOfWeek] ?? 'Hari belum tersedia'
                  : 'Hari belum tersedia'}
                {' · '}{setup.schedule.startTime && setup.schedule.endTime
                  ? `${setup.schedule.startTime}–${setup.schedule.endTime}`
                  : 'Waktu belum tersedia'}
                {' · '}{setup.schedule.laboratoryName || 'Laboratorium belum tersedia'}
              </Text>
            </View>

            <Text style={styles.sectionTitle}>
              Peserta terdaftar ({enrolledStudents.length})
            </Text>
            {enrolledStudents.length === 0 ? (
              <Text style={styles.muted}>Belum ada praktikan yang terdaftar pada jadwal ini.</Text>
            ) : enrolledStudents.map((enrollment) => (
              <View key={enrollment.id} style={styles.studentRow}>
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                <View style={styles.studentCopy}>
                  <Text style={styles.studentName}>{enrollment.name}</Text>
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

            <Text style={styles.sectionTitle}>Tambahkan praktikan</Text>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={18} color={colors.primary} />
              <TextInput
                accessibilityLabel="Cari praktikan"
                value={search}
                onChangeText={setSearch}
                placeholder="Cari nama atau NIM"
                placeholderTextColor={colors.textMuted}
                style={styles.searchInput}
              />
            </View>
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
                  style={[styles.studentOption, selected && styles.studentSelected]}
                >
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={selected ? colors.primary : colors.textMuted}
                  />
                  <View style={styles.studentCopy}>
                    <Text style={styles.studentName}>{student.name}</Text>
                    <Text style={styles.muted}>NIM {student.studentCode}</Text>
                  </View>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              disabled={!selectedStudentUid || busyUid !== null}
              onPress={() => void addSelectedStudent()}
              style={[styles.addButton, (!selectedStudentUid || busyUid !== null) && styles.disabled]}
            >
              {busyUid === selectedStudentUid && selectedStudentUid
                ? <ActivityIndicator color={colors.textOnPrimary} />
                : <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />}
              <Text style={styles.addText}>Daftarkan ke jadwal ini</Text>
            </Pressable>
          </>
        ) : null}
        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  scheduleList: { gap: spacing.sm },
  scheduleOption: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  scheduleSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  scheduleCopy: { flex: 1, gap: 3 },
  course: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  scheduleTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  selectedText: { color: colors.primaryDark },
  scheduleSummary: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  studentRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderBottomWidth: 1, borderColor: colors.border },
  studentOption: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: radius.sm },
  studentSelected: { backgroundColor: colors.primarySofter },
  studentCopy: { flex: 1, gap: 2 },
  studentName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  searchBox: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 44, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  withdrawButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.dangerBg },
  withdrawText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
  addButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
  addText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  disabled: { opacity: 0.55 },
  feedback: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
