import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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
import { useClasses } from '../../hooks/useClasses';
import {
  useAllClassEnrollments,
  useAsprakAssignments,
  useEligibleAspraks,
  useEligiblePraktikans,
} from '../../hooks/useDistribution';
import { useEnrollments } from '../../hooks/useEnrollments';
import {
  assignMultipleAspraksToClass,
  describeClassMembershipError,
  enrollMultiplePraktikansToClass,
  removeAsprakFromClass,
  removePraktikanFromClass,
} from '../../services/distributionService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { MAX_ASPRAK_PER_CLASS } from '../../types/praktikum';
import { getCourseById } from '../../utils/academic';
import { useAuthSession } from '../auth/AuthSessionContext';
import { confirmAction, goBackOr } from '../crud/crud.utils';

type RoleView = 'praktikan' | 'asprak';
type SubTab = 'enrolled' | 'add';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AslabDistributionScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const aslabUid = profile?.role === 'aslab' ? profile.uid : null;

  const classes = useClasses();
  const courseCatalog = useAslabCourseCatalog(aslabUid);
  const allEnrollments = useAllClassEnrollments(Boolean(aslabUid));
  const allAsprakAssignments = useAsprakAssignments(undefined, { allowAll: Boolean(aslabUid) });

  const [roleView, setRoleView] = useState<RoleView>('praktikan');
  const [courseFilter, setCourseFilter] = useState<string>('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [subTab, setSubTab] = useState<SubTab>('enrolled');
  const [search, setSearch] = useState<string>('');

  const [selectedStudentUids, setSelectedStudentUids] = useState<Set<string>>(() => new Set());
  const [selectedAsprakUids, setSelectedAsprakUids] = useState<Set<string>>(() => new Set());
  const [showManualAsprakUid, setShowManualAsprakUid] = useState(false);
  const [manualAsprakUid, setManualAsprakUid] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );

  const courseNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of courseCatalog.data) {
      map.set(item.id, item.name);
    }
    return map;
  }, [courseCatalog.data]);

  const resolveCourseLabel = (courseId: string): string =>
    courseNameById.get(courseId) ?? getCourseById(courseId)?.name ?? courseId;

  const sortedClasses = useMemo(
    () =>
      [...classes.data].sort(
        (a, b) =>
          a.courseId.localeCompare(b.courseId)
          || a.className.localeCompare(b.className, 'id'),
      ),
    [classes.data],
  );

  const visibleClasses = useMemo(
    () =>
      courseFilter
        ? sortedClasses.filter((item) => item.courseId === courseFilter)
        : sortedClasses,
    [courseFilter, sortedClasses],
  );

  const selectedClass =
    visibleClasses.find((item) => item.id === selectedClassId) ?? visibleClasses[0] ?? null;

  const enrolledCountByClassId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allEnrollments.data) {
      counts.set(item.classId, (counts.get(item.classId) ?? 0) + 1);
    }
    return counts;
  }, [allEnrollments.data]);

  const activeAsprakCountByClassId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allAsprakAssignments.data) {
      if (item.active === false || !item.classId) continue;
      counts.set(item.classId, (counts.get(item.classId) ?? 0) + 1);
    }
    return counts;
  }, [allAsprakAssignments.data]);

  const classEnrollments = useEnrollments(
    selectedClass ? { classId: selectedClass.id } : undefined,
  );
  const classAsprakAssignments = useAsprakAssignments(
    selectedClass ? { classId: selectedClass.id } : undefined,
  );

  const eligiblePraktikans = useEligiblePraktikans(
    selectedClass
      ? {
          classId: selectedClass.id,
          courseId: selectedClass.courseId,
          semester: selectedClass.semester,
          semesterParity: selectedClass.semesterParity,
        }
      : undefined,
  );
  const eligibleAspraks = useEligibleAspraks();

  const asprakDirectoryByUid = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const item of eligibleAspraks.data) {
      map.set(item.uid, { name: item.name, email: item.email });
    }
    return map;
  }, [eligibleAspraks.data]);

  const enrolledStudentUids = useMemo(
    () => new Set(classEnrollments.data.map((item) => item.praktikanId)),
    [classEnrollments.data],
  );

  const activeClassAspraks = useMemo(
    () => classAsprakAssignments.data.filter((item) => item.active !== false),
    [classAsprakAssignments.data],
  );

  const assignedAsprakUids = useMemo(
    () => new Set(activeClassAspraks.map((item) => item.uid)),
    [activeClassAspraks],
  );

  const remainingAsprakSlots = Math.max(0, MAX_ASPRAK_PER_CLASS - activeClassAspraks.length);

  const normalizedQuery = search.trim().toLocaleLowerCase('id-ID');

  const filteredEnrolledStudents = useMemo(
    () =>
      classEnrollments.data.filter(
        (item) =>
          !normalizedQuery
          || item.praktikanName.toLocaleLowerCase('id-ID').includes(normalizedQuery)
          || item.studentCode.toLocaleLowerCase('id-ID').includes(normalizedQuery),
      ),
    [classEnrollments.data, normalizedQuery],
  );

  const candidateStudents = useMemo(
    () =>
      eligiblePraktikans.data.filter(
        (student) =>
          !enrolledStudentUids.has(student.uid)
          && (!normalizedQuery
            || student.name.toLocaleLowerCase('id-ID').includes(normalizedQuery)
            || student.studentCode.toLocaleLowerCase('id-ID').includes(normalizedQuery)),
      ),
    [eligiblePraktikans.data, enrolledStudentUids, normalizedQuery],
  );

  const filteredAssignedAspraks = useMemo(
    () =>
      activeClassAspraks.filter((assignment) => {
        if (!normalizedQuery) return true;
        const identity = asprakDirectoryByUid.get(assignment.uid);
        const haystack = `${identity?.name ?? ''} ${identity?.email ?? ''} ${assignment.uid}`
          .toLocaleLowerCase('id-ID');
        return haystack.includes(normalizedQuery);
      }),
    [activeClassAspraks, asprakDirectoryByUid, normalizedQuery],
  );

  const candidateAspraks = useMemo(
    () =>
      eligibleAspraks.data.filter((asprak) => {
        if (assignedAsprakUids.has(asprak.uid)) return false;
        if (!normalizedQuery) return true;
        const haystack = `${asprak.name} ${asprak.email} ${asprak.uid}`.toLocaleLowerCase('id-ID');
        return haystack.includes(normalizedQuery);
      }),
    [assignedAsprakUids, eligibleAspraks.data, normalizedQuery],
  );

  const allCandidateStudentsSelected =
    candidateStudents.length > 0
    && candidateStudents.every((student) => selectedStudentUids.has(student.uid));

  const toggleStudentSelection = (uid: string) => {
    setFeedback(null);
    setSelectedStudentUids((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllStudents = () => {
    setFeedback(null);
    setSelectedStudentUids((current) => {
      const next = new Set(current);
      if (allCandidateStudentsSelected) {
        for (const student of candidateStudents) next.delete(student.uid);
      } else {
        for (const student of candidateStudents) next.add(student.uid);
      }
      return next;
    });
  };

  const toggleAsprakSelection = (uid: string) => {
    setFeedback(null);
    setSelectedAsprakUids((current) => {
      const next = new Set(current);
      if (next.has(uid)) {
        next.delete(uid);
        return next;
      }
      if (next.size >= remainingAsprakSlots) {
        setFeedback({
          tone: 'error',
          message: `Sisa kuota kelas ini hanya ${remainingAsprakSlots} Asprak (maksimal ${MAX_ASPRAK_PER_CLASS} per kelas).`,
        });
        return current;
      }
      next.add(uid);
      return next;
    });
  };

  const handleEnrollStudents = async () => {
    if (!selectedClass || selectedStudentUids.size === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const summary = await enrollMultiplePraktikansToClass({
        classId: selectedClass.id,
        praktikanUids: Array.from(selectedStudentUids),
      });
      setSelectedStudentUids(new Set());
      eligiblePraktikans.reload();
      if (summary.failed.length === 0) {
        setFeedback({
          tone: 'success',
          message: `${summary.succeeded} praktikan berhasil didaftarkan ke Kelas ${selectedClass.className}.`,
        });
        setSubTab('enrolled');
      } else {
        setFeedback({
          tone: 'error',
          message:
            summary.succeeded > 0
              ? `${summary.succeeded} berhasil, ${summary.failed.length} gagal (${summary.failed[0].reason}).`
              : summary.failed[0].reason,
        });
      }
    } catch (error) {
      setFeedback({ tone: 'error', message: describeClassMembershipError(error) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignAspraks = async () => {
    if (!selectedClass) return;
    const targets = showManualAsprakUid
      ? [manualAsprakUid.trim()].filter(Boolean)
      : Array.from(selectedAsprakUids);
    if (targets.length === 0) return;

    if (targets.length > remainingAsprakSlots) {
      setFeedback({
        tone: 'error',
        message: `Kelas ini hanya menyisakan ${remainingAsprakSlots} slot Asprak (maksimal ${MAX_ASPRAK_PER_CLASS} per kelas).`,
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const summary = await assignMultipleAspraksToClass({
        classId: selectedClass.id,
        uids: targets,
      });
      setSelectedAsprakUids(new Set());
      setManualAsprakUid('');
      eligibleAspraks.reload();
      if (summary.failed.length === 0) {
        setFeedback({
          tone: 'success',
          message: `${summary.succeeded} Asprak berhasil ditugaskan ke Kelas ${selectedClass.className}.`,
        });
        setSubTab('enrolled');
      } else {
        setFeedback({
          tone: 'error',
          message:
            summary.succeeded > 0
              ? `${summary.succeeded} berhasil, ${summary.failed.length} gagal (${summary.failed[0].reason}).`
              : summary.failed[0].reason,
        });
      }
    } catch (error) {
      setFeedback({ tone: 'error', message: describeClassMembershipError(error) });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmRemoveStudent = (praktikanUid: string, name: string) => {
    if (!selectedClass) return;
    confirmAction({
      title: 'Keluarkan dari kelas?',
      message: `${name} akan dikeluarkan dari Kelas ${selectedClass.className}. Riwayat presensi lama tidak dihapus.`,
      confirmLabel: 'Keluarkan',
      destructive: true,
      onConfirm: () => {
        setRemovingKey(praktikanUid);
        setFeedback(null);
        void removePraktikanFromClass({ classId: selectedClass.id, praktikanUid })
          .then(() => {
            eligiblePraktikans.reload();
            setFeedback({
              tone: 'success',
              message: `${name} dikeluarkan dari Kelas ${selectedClass.className}.`,
            });
          })
          .catch((error: unknown) =>
            setFeedback({ tone: 'error', message: describeClassMembershipError(error) }),
          )
          .finally(() => setRemovingKey(null));
      },
    });
  };

  const confirmRemoveAsprak = (uid: string, label: string) => {
    if (!selectedClass) return;
    confirmAction({
      title: 'Cabut penugasan Asprak?',
      message: `${label} tidak lagi mengelola Kelas ${selectedClass.className}.`,
      confirmLabel: 'Cabut',
      destructive: true,
      onConfirm: () => {
        setRemovingKey(uid);
        setFeedback(null);
        void removeAsprakFromClass({ classId: selectedClass.id, uid })
          .then(() => {
            eligibleAspraks.reload();
            setFeedback({
              tone: 'success',
              message: `Penugasan ${label} pada Kelas ${selectedClass.className} telah dicabut.`,
            });
          })
          .catch((error: unknown) =>
            setFeedback({ tone: 'error', message: describeClassMembershipError(error) }),
          )
          .finally(() => setRemovingKey(null));
      },
    });
  };

  const isPraktikan = roleView === 'praktikan';
  const pendingAddCount = isPraktikan
    ? selectedStudentUids.size
    : showManualAsprakUid
      ? (manualAsprakUid.trim() ? 1 : 0)
      : selectedAsprakUids.size;

  const canSubmitAdd =
    Boolean(selectedClass)
    && pendingAddCount > 0
    && (!isPraktikan ? remainingAsprakSlots >= pendingAddCount : true)
    && !submitting;

  const activeCourseLabel = courseFilter
    ? courseNameById.get(courseFilter) ?? 'Mata kuliah terpilih'
    : 'Semua mata kuliah';

  const selectCourseFilter = (courseId: string) => {
    setCourseFilter(courseId);
    setSelectedClassId('');
    setSelectedStudentUids(new Set());
    setSelectedAsprakUids(new Set());
    setFeedback(null);
    setFilterSheetOpen(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Pengelolaan Aslab · Per Kelas"
        title="Distribusi Anggota Kelas"
        onBack={() => goBackOr(router, '/aslab')}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topPanel}>
          <View style={styles.segmented}>
            {([
              { key: 'praktikan', label: 'Praktikan Kelas' },
              { key: 'asprak', label: 'Asprak Kelas (Maks 2)' },
            ] as const).map((item) => {
              const active = item.key === roleView;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setRoleView(item.key);
                    setSelectedStudentUids(new Set());
                    setSelectedAsprakUids(new Set());
                    setFeedback(null);
                  }}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.filterBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Filter mata kuliah"
              onPress={() => setFilterSheetOpen(true)}
              style={({ pressed }) => [
                styles.filterTrigger,
                courseFilter ? styles.filterTriggerActive : null,
                pressed && styles.filterTriggerPressed,
              ]}
            >
              {({ pressed }) => (
                <>
                  <Ionicons
                    name="options-outline"
                    size={15}
                    color={pressed ? colors.textOnPrimary : courseFilter ? colors.primaryDark : colors.inkSoft}
                  />
                  <Text
                    style={[
                      styles.filterTriggerText,
                      courseFilter ? styles.filterTriggerTextActive : null,
                      pressed && styles.filterTriggerTextPressed,
                    ]}
                    numberOfLines={1}
                  >
                    {activeCourseLabel}
                  </Text>
                  <Ionicons
                    name="chevron-down"
                    size={14}
                    color={pressed ? colors.textOnPrimary : courseFilter ? colors.primaryDark : colors.inkSoft}
                  />
                </>
              )}
            </Pressable>

            {courseFilter ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset filter mata kuliah"
                onPress={() => selectCourseFilter('')}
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

          <View style={styles.stripHeader}>
            <Text style={styles.stripLabel}>Pilih kelas praktikum</Text>
          </View>

          {classes.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {classes.error ? <Text style={styles.error}>{classes.error}</Text> : null}

          {!classes.loading && visibleClasses.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.classStrip}
              keyboardShouldPersistTaps="handled"
            >
              {visibleClasses.map((item) => {
                const selected = item.id === selectedClass?.id;
                const countLabel = isPraktikan
                  ? `${enrolledCountByClassId.get(item.id) ?? 0} mhs`
                  : `${activeAsprakCountByClassId.get(item.id) ?? 0}/${MAX_ASPRAK_PER_CLASS} asprak`;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setSelectedClassId(item.id);
                      setSelectedStudentUids(new Set());
                      setSelectedAsprakUids(new Set());
                      setFeedback(null);
                    }}
                    style={[styles.classChip, selected && styles.classChipSelected]}
                  >
                    <Text
                      style={[styles.classChipTitle, selected && styles.classChipTextSelected]}
                      numberOfLines={1}
                    >
                      Kelas {item.className} · {resolveCourseLabel(item.courseId)}
                    </Text>
                    <Text
                      style={[styles.classChipMeta, selected && styles.classChipTextSelected]}
                      numberOfLines={1}
                    >
                      Sem {item.semester ?? '—'} · {countLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.quickActions}>
            <Pressable
              accessibilityRole="button"
              disabled={isPraktikan && !selectedClass}
              onPress={() => {
                const href = isPraktikan
                  ? `/aslab/distribution-bulk?mode=praktikan&classId=${encodeURIComponent(selectedClass?.id ?? '')}`
                  : '/aslab/distribution-bulk?mode=asprak';
                router.push(href as Href);
              }}
              style={({ pressed }) => [
                styles.quickActionBtn,
                isPraktikan && !selectedClass && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="cloud-upload-outline" size={16} color={colors.primaryDark} />
              <Text style={styles.quickActionText} numberOfLines={1}>
                {isPraktikan ? 'Impor CSV Kelas' : 'Impor Global CSV'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={19} color={colors.primary} />
            <TextInput
              accessibilityLabel="Cari anggota kelas"
              value={search}
              onChangeText={setSearch}
              placeholder={
                isPraktikan
                  ? 'Cari nama atau NIM praktikan...'
                  : 'Cari nama, email, atau UID Asprak...'
              }
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
                <Ionicons name="close-circle" size={19} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.subSegmented}>
            {([
              {
                key: 'enrolled',
                label: isPraktikan
                  ? `Terdaftar (${classEnrollments.data.length})`
                  : `Ditugaskan (${activeClassAspraks.length}/${MAX_ASPRAK_PER_CLASS})`,
              },
              {
                key: 'add',
                label: isPraktikan
                  ? `Tambah (${candidateStudents.length})`
                  : `Tambah (Sisa ${remainingAsprakSlots})`,
              },
            ] as const).map((item) => {
              const active = item.key === subTab;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setSubTab(item.key);
                    setFeedback(null);
                  }}
                  style={[styles.subSegmentBtn, active && styles.subSegmentBtnActive]}
                >
                  <Text style={[styles.subSegmentText, active && styles.subSegmentTextActive]}>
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
            <View
              style={[
                styles.feedbackBanner,
                feedback.tone === 'error' ? styles.feedbackError : styles.feedbackSuccess,
              ]}
            >
              <Ionicons
                name={feedback.tone === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                size={18}
                color={feedback.tone === 'error' ? colors.danger : colors.primaryDark}
              />
              <Text
                style={[
                  styles.feedbackText,
                  feedback.tone === 'error' ? styles.feedbackErrorText : null,
                ]}
              >
                {feedback.message}
              </Text>
            </View>
          ) : null}

          {!classes.loading && !classes.error && visibleClasses.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="school-outline" size={28} color={colors.primary} />
              <Text style={styles.emptyTitle}>Belum ada kelas praktikum</Text>
              <Text style={styles.muted}>
                Tambahkan kelas terlebih dahulu pada menu Kelola Praktikum.
              </Text>
            </View>
          ) : null}

          {selectedClass && isPraktikan && subTab === 'enrolled' ? (
            <>
              {classEnrollments.loading ? <ActivityIndicator color={colors.primary} /> : null}
              {classEnrollments.error ? (
                <Text style={styles.error}>{classEnrollments.error}</Text>
              ) : null}
              {!classEnrollments.loading
              && !classEnrollments.error
              && filteredEnrolledStudents.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="people-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>
                    {normalizedQuery ? 'Tidak ditemukan' : 'Belum ada praktikan di kelas ini'}
                  </Text>
                  <Text style={styles.muted}>
                    {normalizedQuery
                      ? 'Coba kata kunci nama atau NIM lain.'
                      : 'Buka tab Tambah (satuan/banyak) atau tombol Impor CSV Kelas di atas.'}
                  </Text>
                </View>
              ) : null}

              {filteredEnrolledStudents.map((record) => (
                <View key={record.id} style={styles.rowCard}>
                  <View style={[styles.avatar, styles.enrolledAvatar]}>
                    <Text style={styles.avatarText}>{getInitials(record.praktikanName)}</Text>
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {record.praktikanName}
                    </Text>
                    <Text style={styles.muted}>
                      NIM {record.studentCode} · Semester {record.semester}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Keluarkan ${record.praktikanName}`}
                    disabled={removingKey === record.praktikanId}
                    onPress={() => confirmRemoveStudent(record.praktikanId, record.praktikanName)}
                    style={styles.removeButton}
                  >
                    {removingKey === record.praktikanId ? (
                      <ActivityIndicator size="small" color={colors.danger} />
                    ) : (
                      <Text style={styles.removeText}>Keluarkan</Text>
                    )}
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}

          {selectedClass && isPraktikan && subTab === 'add' ? (
            <>
              <View style={styles.selectionToolbar}>
                <Text style={styles.muted}>
                  Pilih satu (single) atau beberapa (multiple) praktikan
                </Text>
                {candidateStudents.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={toggleSelectAllStudents}
                    style={styles.selectAllBtn}
                  >
                    <Ionicons
                      name={allCandidateStudentsSelected ? 'checkbox' : 'square-outline'}
                      size={16}
                      color={colors.primaryDark}
                    />
                    <Text style={styles.selectAllText}>
                      {allCandidateStudentsSelected
                        ? 'Batal semua'
                        : `Pilih semua (${candidateStudents.length})`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {eligiblePraktikans.loading ? <ActivityIndicator color={colors.primary} /> : null}
              {eligiblePraktikans.error ? (
                <Text style={styles.error}>{eligiblePraktikans.error}</Text>
              ) : null}

              {!eligiblePraktikans.loading
              && !eligiblePraktikans.error
              && candidateStudents.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="checkmark-done-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>Tidak ada kandidat praktikan tersisa</Text>
                  <Text style={styles.muted}>
                    Semua praktikan semester {selectedClass.semester ?? '—'} sudah terdaftar atau tidak cocok dengan pencarian.
                  </Text>
                </View>
              ) : null}

              {candidateStudents.map((student) => {
                const selected = selectedStudentUids.has(student.uid);
                return (
                  <Pressable
                    key={student.uid}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleStudentSelection(student.uid)}
                    style={[styles.rowCard, selected && styles.rowCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(student.name)}</Text>
                    </View>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {student.name}
                      </Text>
                      <Text style={styles.muted}>
                        NIM {student.studentCode} · Semester {student.semester}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={selected ? colors.primary : colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </>
          ) : null}

          {selectedClass && !isPraktikan && subTab === 'enrolled' ? (
            <>
              {classAsprakAssignments.loading ? (
                <ActivityIndicator color={colors.primary} />
              ) : null}
              {classAsprakAssignments.error ? (
                <Text style={styles.error}>{classAsprakAssignments.error}</Text>
              ) : null}
              {!classAsprakAssignments.loading
              && !classAsprakAssignments.error
              && filteredAssignedAspraks.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="school-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>Belum ada Asprak di kelas ini</Text>
                  <Text style={styles.muted}>
                    Satu kelas dapat diisi maksimal {MAX_ASPRAK_PER_CLASS} Asprak melalui tab Tambah atau Impor Global CSV.
                  </Text>
                </View>
              ) : null}

              {filteredAssignedAspraks.map((assignment) => {
                const identity = asprakDirectoryByUid.get(assignment.uid);
                const displayName = identity?.name ?? assignment.uid;
                return (
                  <View key={assignment.id} style={styles.rowCard}>
                    <View style={[styles.avatar, styles.enrolledAvatar]}>
                      <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                    </View>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {displayName}
                      </Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {identity ? identity.email : `UID ${assignment.uid}`}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Cabut ${displayName}`}
                      disabled={removingKey === assignment.uid}
                      onPress={() => confirmRemoveAsprak(assignment.uid, displayName)}
                      style={styles.removeButton}
                    >
                      {removingKey === assignment.uid ? (
                        <ActivityIndicator size="small" color={colors.danger} />
                      ) : (
                        <Text style={styles.removeText}>Cabut</Text>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </>
          ) : null}

          {selectedClass && !isPraktikan && subTab === 'add' ? (
            <>
              <View style={styles.selectionToolbar}>
                <Text style={styles.muted}>
                  {remainingAsprakSlots === 0
                    ? `Kuota penuh (${MAX_ASPRAK_PER_CLASS}/${MAX_ASPRAK_PER_CLASS} Asprak)`
                    : `Pilih hingga ${remainingAsprakSlots} Asprak untuk Kelas ${selectedClass.className}`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setShowManualAsprakUid((prev) => !prev);
                    setFeedback(null);
                  }}
                >
                  <Text style={styles.selectAllText}>
                    {showManualAsprakUid ? 'Pilih direktori' : 'Input UID manual'}
                  </Text>
                </Pressable>
              </View>

              {remainingAsprakSlots === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="shield-checkmark-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>Kuota Asprak kelas penuh (2/2)</Text>
                  <Text style={styles.muted}>
                    Cabut atau transfer salah satu Asprak terlebih dahulu bila ingin mengganti pengelola kelas ini.
                  </Text>
                </View>
              ) : showManualAsprakUid ? (
                <TextInput
                  accessibilityLabel="UID akun Asprak"
                  value={manualAsprakUid}
                  onChangeText={setManualAsprakUid}
                  placeholder="Tempel UID akun Asprak..."
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  style={styles.manualUidInput}
                />
              ) : (
                <>
                  {eligibleAspraks.loading ? <ActivityIndicator color={colors.primary} /> : null}
                  {eligibleAspraks.error ? (
                    <Text style={styles.error}>{eligibleAspraks.error}</Text>
                  ) : null}
                  {!eligibleAspraks.loading
                  && !eligibleAspraks.error
                  && candidateAspraks.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Text style={styles.emptyTitle}>Tidak ada kandidat Asprak</Text>
                      <Text style={styles.muted}>
                        Pastikan koleksi `asprakDirectory` terisi atau gunakan Input UID manual di kanan atas.
                      </Text>
                    </View>
                  ) : null}

                  {candidateAspraks.map((asprak) => {
                    const selected = selectedAsprakUids.has(asprak.uid);
                    return (
                      <Pressable
                        key={asprak.uid}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected }}
                        onPress={() => toggleAsprakSelection(asprak.uid)}
                        style={[styles.rowCard, selected && styles.rowCardSelected]}
                      >
                        <View style={styles.avatar}>
                          <Text style={styles.avatarText}>{getInitials(asprak.name)}</Text>
                        </View>
                        <View style={styles.rowCopy}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {asprak.name}
                          </Text>
                          <Text style={styles.muted} numberOfLines={1}>
                            {asprak.email}
                          </Text>
                        </View>
                        <Ionicons
                          name={selected ? 'checkbox' : 'square-outline'}
                          size={22}
                          color={selected ? colors.primary : colors.textMuted}
                        />
                      </Pressable>
                    );
                  })}
                </>
              )}
            </>
          ) : null}
        </ScrollView>

        {selectedClass && subTab === 'add' && (isPraktikan || remainingAsprakSlots > 0) ? (
          <View style={styles.footerBar}>
            <Pressable
              accessibilityRole="button"
              disabled={!canSubmitAdd}
              onPress={() => {
                if (isPraktikan) void handleEnrollStudents();
                else void handleAssignAspraks();
              }}
              style={({ pressed }) => [
                styles.submitButton,
                !canSubmitAdd && styles.disabled,
                pressed && canSubmitAdd && styles.pressed,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.textOnPrimary} />
              ) : (
                <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />
              )}
              <Text style={styles.submitText}>
                {isPraktikan
                  ? pendingAddCount > 0
                    ? `Daftarkan ${pendingAddCount} Praktikan ke Kelas ${selectedClass.className}`
                    : `Pilih Praktikan untuk Kelas ${selectedClass.className}`
                  : pendingAddCount > 0
                    ? `Tugaskan ${pendingAddCount} Asprak ke Kelas ${selectedClass.className}`
                    : `Pilih Asprak (Maks ${remainingAsprakSlots})`}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>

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
                selected={courseFilter === ''}
                onPress={() => selectCourseFilter('')}
              />
              {courseCatalog.data.map((course) => (
                <FilterOptionRow
                  key={course.id}
                  label={course.name}
                  selected={courseFilter === course.id}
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
    paddingHorizontal: spacing.xs,
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12.5 },
  segmentTextActive: { color: colors.textOnPrimary },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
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
  stripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  stripLabel: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  classStrip: { gap: spacing.sm, paddingVertical: 2 },
  classChip: {
    maxWidth: 230,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    gap: 2,
  },
  classChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  classChipTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  classChipMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 11 },
  classChipTextSelected: { color: colors.textOnPrimary },
  quickActions: { flexDirection: 'row', gap: spacing.sm },
  quickActionBtn: {
    flex: 1,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  quickActionText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  searchBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13.5,
  },
  subSegmented: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 3,
    gap: 4,
  },
  subSegmentBtn: {
    flex: 1,
    minHeight: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subSegmentBtnActive: { backgroundColor: colors.primarySofter },
  subSegmentText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  subSegmentTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  selectionToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  selectAllText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  manualUidInput: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  feedbackSuccess: { backgroundColor: colors.primarySofter },
  feedbackError: { backgroundColor: colors.dangerBg },
  feedbackText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12.5 },
  feedbackErrorText: { color: colors.danger },
  rowCard: {
    minHeight: 62,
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
  rowCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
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
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  removeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
  },
  removeText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
  footerBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  submitButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    ...shadows.floating,
  },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13.5 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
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
  rowPressed: { backgroundColor: colors.primarySofter },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
