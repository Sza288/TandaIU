import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { ReactNode, useMemo, useState } from 'react';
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
import StatusBadge from '../../components/StatusBadge';
import { useClasses } from '../../hooks/useClasses';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useSchedules } from '../../hooks/useSchedules';
import { useSessions } from '../../hooks/useSessions';
import {
  deleteClass,
  deleteSchedule,
  deleteSession,
} from '../../services/practicumService';
import { setLaboratoryActive } from '../../services/laboratoryService';
import type { LaboratoryDoc } from '../../types/praktikum';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateShort, formatTimeRange } from '../../utils/format';
import { compareByRecentFirst } from '../../utils/recentOrder';
import CrudCard from './CrudCard';
import {
  DAY_LABELS,
  confirmAction,
  getCourseName,
  getErrorMessage,
  goBackOr,
  manageHref,
  showMessage,
} from './crud.utils';

type TabKey = 'classes' | 'schedules' | 'sessions' | 'laboratories';
type CrudKind = 'class' | 'schedule' | 'session' | 'laboratory';

const TABS: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'classes', label: 'Kelas', icon: 'school-outline' },
  { key: 'schedules', label: 'Jadwal', icon: 'calendar-outline' },
  { key: 'sessions', label: 'Sesi', icon: 'time-outline' },
];

const FORM_PATHS: Record<CrudKind, string> = {
  class: '/assistant/manage/class-form',
  schedule: '/assistant/manage/schedule-form',
  session: '/assistant/manage/session-form',
  laboratory: '/assistant/manage/laboratory-form',
};

export default function ManageScreen() {
  const [tab, setTab] = useState<TabKey>('classes');
  const [deletingClassId, setDeletingClassId] = useState<string | null>(null);
  const [deletingScheduleId, setDeletingScheduleId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [togglingLaboratoryId, setTogglingLaboratoryId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [sessionQuery, setSessionQuery] = useState('');

  const classes = useClasses();
  const schedules = useSchedules();
  const sessions = useSessions();
  const laboratories = useLaboratories();

  const classById = new Map(classes.data.map((item) => [item.id, item]));
  const laboratoryById = new Map(laboratories.data.map((item) => [item.id, item]));

  /**
   * Hanya sesi `terjadwal` yang ditampilkan: sesi yang sedang dibuka atau sudah
   * ditutup tidak dapat diubah, jadi tidak perlu muncul di pengelolaan.
   */
  const scheduledSessions = useMemo(
    () => sessions.data.filter((item) => item.status === 'terjadwal'),
    [sessions.data],
  );

  const filteredSessions = useMemo(() => {
    const needle = sessionQuery.trim().toLocaleLowerCase('id-ID');
    return scheduledSessions
      .filter((item) => {
        if (!needle) return true;
        return [
          item.practicumName,
          getCourseName(item.courseId),
          item.className,
          item.lecturer ?? '',
        ].some((value) => value.toLocaleLowerCase('id-ID').includes(needle));
      })
      .sort((a, b) => compareByRecentFirst(
        'sessions',
        a,
        b,
        (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
      ));
  }, [scheduledSessions, sessionQuery]);

  const resetSessionFilters = () => {
    setSessionQuery('');
  };

  const openForm = (kind: CrudKind, id?: string) => {
    router.push(manageHref(FORM_PATHS[kind], id));
  };

  const runDeleteSchedule = async (id: string) => {
    setDeletingScheduleId(id);
    setDeleteError(null);
    try {
      await deleteSchedule(id);
    } catch (error) {
      showMessage('Jadwal tidak dapat dihapus', getErrorMessage(error));
    } finally {
      setDeletingScheduleId(null);
    }
  };

  const confirmDeleteSchedule = (id: string) => {
    confirmAction({
      title: 'Hapus jadwal ini?',
      message:
        'Semua sesi dari jadwal ini ikut terhapus, beserta catatan kehadiran, izin, ulasan, dan token presensinya.',
      onConfirm: () => {
        void runDeleteSchedule(id);
      },
    });
  };

  const runDeleteSession = async (id: string) => {
    setDeletingSessionId(id);
    setDeleteError(null);
    try {
      await deleteSession(id);
    } catch (error) {
      showMessage('Sesi tidak dapat dihapus', getErrorMessage(error));
    } finally {
      setDeletingSessionId(null);
    }
  };

  const confirmDeleteSession = (item: { id: string; practicumName: string }) => {
    confirmAction({
      title: `Hapus sesi ${item.practicumName}?`,
      message:
        'Sesi dihapus tanpa menghapus kelas dan jadwalnya. Sesi yang sudah dibuka atau ditutup tidak dapat dihapus.',
      onConfirm: () => {
        void runDeleteSession(item.id);
      },
    });
  };

  const runDeleteClass = async (id: string) => {
    setDeletingClassId(id);
    setDeleteError(null);
    try {
      await deleteClass(id);
    } catch (error) {
      showMessage('Kelas tidak dapat dihapus', getErrorMessage(error));
    } finally {
      setDeletingClassId(null);
    }
  };

  const confirmDeleteClass = (item: { id: string; className: string }) => {
    confirmAction({
      title: `Hapus Kelas ${item.className}?`,
      message:
        'Sesi dan enrollment kelas ini ikut terhapus. Kelas yang masih memiliki jadwal, sesi terjadwal, atau sesi yang sedang dibuka tidak dapat dihapus.',
      onConfirm: () => {
        void runDeleteClass(item.id);
      },
    });
  };

  const runSetLaboratoryActive = async (id: string, isActive: boolean) => {
    setTogglingLaboratoryId(id);
    setDeleteError(null);
    try {
      await setLaboratoryActive(id, isActive);
    } catch (error) {
      setDeleteError(getErrorMessage(error));
    } finally {
      setTogglingLaboratoryId(null);
    }
  };

  const confirmToggleLaboratory = (laboratory: LaboratoryDoc) => {
    const isActive = laboratory.isActive !== false;
    confirmAction({
      title: isActive ? `Nonaktifkan ${laboratory.name}?` : `Aktifkan ${laboratory.name}?`,
      message: isActive
        ? 'Laboratorium tidak dapat dipilih untuk sesi baru, tetapi data dan riwayat sesi yang sudah ada tetap tersimpan. Laboratorium dapat diaktifkan kembali.'
        : 'Laboratorium dapat dipilih kembali untuk sesi praktikum.',
      confirmLabel: isActive ? 'Nonaktifkan' : 'Aktifkan',
      destructive: isActive,
      onConfirm: () => {
        void runSetLaboratoryActive(laboratory.id, !isActive);
      },
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        title="Kelola Praktikum"
        eyebrow="Peran Aslab"
        onBack={() => goBackOr(router, '/aslab')}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {deleteError ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{deleteError}</Text>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka pendaftaran praktikan"
          onPress={() => router.push('/assistant/manage/enrollments')}
          style={({ pressed }) => [styles.enrollmentLink, pressed ? styles.pressed : null]}
        >
          <Ionicons name="person-add-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.enrollmentLinkText}>Pendaftaran Praktikan</Text>
          <Text style={styles.filterCount}>Tinjau pendaftar</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.primaryDark} />
        </Pressable>

        <View style={styles.tabs}>
          {TABS.map((item) => {
            const active = item.key === tab;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Tab ${item.label}`}
                onPress={() => setTab(item.key)}
                style={({ pressed }) => [
                  styles.tab,
                  active ? styles.tabActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={active ? colors.textOnPrimary : colors.textSecondary}
                />
                <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'classes' ? (
          <SectionShell
            title="Daftar Kelas"
            addLabel="Tambah Kelas"
            onAdd={() => openForm('class')}
            loading={classes.loading}
            error={classes.error}
            isEmpty={classes.data.length === 0}
            emptyIcon="school-outline"
            emptyTitle="Belum ada kelas"
            emptyBody="Tambahkan kelas praktikum untuk mulai menyusun jadwal."
          >
            {classes.data.map((item) => (
              <CrudCard
                key={item.id}
                icon="school-outline"
                eyebrow={getCourseName(item.courseId)}
                title={`Kelas ${item.className}`}
                onEdit={() => openForm('class', item.id)}
                onDelete={() => confirmDeleteClass(item)}
                deleting={deletingClassId === item.id}
              >
                <Text style={styles.meta}>
                  Dibuat {formatDateShort(item.createdAt)}
                </Text>
              </CrudCard>
            ))}
          </SectionShell>
        ) : null}

        {tab === 'schedules' ? (
          <SectionShell
            title="Daftar Jadwal"
            addLabel="Tambah Jadwal"
            onAdd={() => openForm('schedule')}
            loading={schedules.loading}
            error={schedules.error}
            isEmpty={schedules.data.length === 0}
            emptyIcon="calendar-outline"
            emptyTitle="Belum ada jadwal"
            emptyBody="Jadwal praktikum akan muncul di sini setelah ditambahkan."
          >
            {schedules.data.map((item) => {
              const classDoc = classById.get(item.classId);
              const dayLabel = DAY_LABELS[item.dayOfWeek] ?? '-';
              const laboratoryName = (item.laboratoryId
                ? laboratoryById.get(item.laboratoryId)?.name
                : undefined)
                ?? item.room
                ?? 'Laboratorium tidak diketahui';

              return (
                <CrudCard
                  key={item.id}
                  icon="calendar-outline"
                  eyebrow={getCourseName(item.courseId)}
                  title={
                    classDoc ? `Kelas ${classDoc.className}` : `Kelas ${item.classId}`
                  }
                  onEdit={() => openForm('schedule', item.id)}
                  onDelete={() => confirmDeleteSchedule(item.id)}
                  deleting={deletingScheduleId === item.id}
                >
                  <Text style={styles.meta}>
                    {dayLabel} · {item.startTime}-{item.endTime}
                  </Text>
                  <Text style={styles.meta}>Laboratorium {laboratoryName}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Buat sesi dari jadwal ${laboratoryName}`}
                    onPress={() => router.push(manageHref('/assistant/manage/schedule-generate', item.id))}
                    style={({ pressed }) => [
                      styles.generateButton,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Ionicons name="add-circle-outline" size={15} color={colors.primaryDark} />
                    <Text style={styles.generateText}>Buat Sesi</Text>
                  </Pressable>
                </CrudCard>
              );
            })}
          </SectionShell>
        ) : null}

        {tab === 'sessions' ? (
          <SectionShell
            title="Daftar Sesi"
            loading={sessions.loading}
            error={sessions.error}
            isEmpty={sessions.data.length === 0}
            emptyIcon="time-outline"
            emptyTitle="Belum ada sesi"
            emptyBody="Sesi praktikum yang ditambahkan akan tampil di sini."
            emptyAction={null}
            addLabel="Tambah Sesi"
            onAdd={() => openForm('session')}
          >
            <View style={styles.filterPanel}>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={18} color={colors.primary} />
                <TextInput
                  value={sessionQuery}
                  onChangeText={setSessionQuery}
                  placeholder="Cari praktikum, kelas, atau dosen..."
                  placeholderTextColor={colors.textMuted}
                  style={styles.searchInput}
                  returnKeyType="search"
                  accessibilityLabel="Cari sesi praktikum"
                />
                {sessionQuery.length > 0 ? (
                  <Pressable
                    onPress={() => setSessionQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Hapus pencarian sesi"
                    hitSlop={8}
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.filterFooter}>
                <Text style={styles.filterCount}>
                  {filteredSessions.length} dari {scheduledSessions.length} sesi terjadwal
                </Text>
                {sessionQuery.trim() ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Reset filter sesi"
                    onPress={resetSessionFilters}
                    hitSlop={6}
                  >
                    <Text style={styles.filterReset}>Reset</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {filteredSessions.length === 0 ? (
              <View style={styles.stateCard}>
                <Ionicons name="search-outline" size={30} color={colors.textSecondary} />
                <Text style={styles.stateTitle}>Tidak ada sesi yang cocok</Text>
                <Text style={styles.stateBody}>
                  Ubah kata kunci atau status untuk melihat sesi lain.
                </Text>
              </View>
            ) : (
              filteredSessions.map((item) => {
                const lecturerName = item.lecturer?.trim();
                const laboratoryName = item.laboratoryId
                  ? laboratoryById.get(item.laboratoryId)?.name
                  : undefined;
                // Jadwal sesi hanya boleh dipindah sebelum dibuka. Sesi yang
                // sedang dibuka atau sudah ditutup tidak bisa diedit lagi.
                const editable = item.status === 'terjadwal';

                return (
                  <CrudCard
                    key={item.id}
                    icon="flask-outline"
                    eyebrow={getCourseName(item.courseId)}
                    title={item.practicumName}
                    {...(editable ? { onEdit: () => openForm('session', item.id) } : {})}
                    onDelete={() => confirmDeleteSession(item)}
                    deleting={deletingSessionId === item.id}
                  >
                    <Text style={styles.meta}>
                      Kelas {item.className} · {formatDateShort(item.startsAt)}
                    </Text>
                    <Text style={styles.meta}>
                      {formatTimeRange(item.startsAt, item.endsAt)}
                    </Text>
                    <View style={styles.metaRow}>
                      <Ionicons
                        name="person-outline"
                        size={13}
                        color={lecturerName ? colors.primary : colors.textMuted}
                      />
                      <Text style={[styles.meta, !lecturerName ? styles.metaMuted : null]}>
                        {lecturerName || 'Dosen belum diisi'}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Ionicons
                        name="business-outline"
                        size={13}
                        color={laboratoryName ? colors.primary : colors.textMuted}
                      />
                      <Text style={[styles.meta, !laboratoryName ? styles.metaMuted : null]}>
                        {laboratoryName || 'Laboratorium belum diatur'}
                      </Text>
                    </View>
                    <View style={styles.statusRow}>
                      <Text style={styles.meta}>Kelas {item.className}</Text>
                      <StatusBadge status={item.status} />
                    </View>
                  </CrudCard>
                );
              })
            )}
          </SectionShell>
        ) : null}

        {tab === 'laboratories' ? (
          <SectionShell
            title="Daftar Laboratorium"
            addLabel="Tambah Laboratorium"
            onAdd={() => openForm('laboratory')}
            loading={laboratories.loading}
            error={laboratories.error}
            isEmpty={laboratories.data.length === 0}
            emptyIcon="business-outline"
            emptyTitle="Belum ada laboratorium"
            emptyBody="Tambahkan laboratorium agar sesi praktikum dapat dipakai untuk presensi berbasis lokasi."
            emptyAction={null}
          >
            {laboratories.data.map((item) => {
              const isActive = item.isActive !== false;
              return (
                <CrudCard
                  key={item.id}
                  icon="business-outline"
                  eyebrow={`Lantai ${item.lantai}${isActive ? '' : ' · Nonaktif'}`}
                  title={item.name}
                  onEdit={() => openForm('laboratory', item.id)}
                >
                  <View style={styles.metaRow}>
                    <Ionicons name="location-outline" size={13} color={colors.textMuted} />
                    <Text style={styles.meta}>
                      {item.latitude}, {item.longitude}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Ionicons name="radio-outline" size={13} color={colors.textMuted} />
                    <Text style={styles.meta}>Radius {item.radius} m</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Ionicons
                      name={isActive ? 'checkmark-circle-outline' : 'pause-circle-outline'}
                      size={13}
                      color={isActive ? colors.success : colors.textMuted}
                    />
                    <Text style={[styles.meta, !isActive ? styles.metaMuted : null]}>
                      {isActive
                        ? 'Aktif dan dapat dipilih untuk sesi'
                        : 'Nonaktif, tidak dapat dipilih untuk sesi'}
                    </Text>
                  </View>
                  <View style={styles.labActionRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        isActive ? `Nonaktifkan ${item.name}` : `Aktifkan ${item.name}`
                      }
                      disabled={togglingLaboratoryId === item.id}
                      onPress={() => confirmToggleLaboratory(item)}
                      style={({ pressed }) => [
                        styles.labToggleButton,
                        togglingLaboratoryId === item.id ? styles.labToggleDisabled : null,
                        pressed && togglingLaboratoryId !== item.id ? styles.labTogglePressed : null,
                      ]}
                    >
                      {togglingLaboratoryId === item.id ? (
                        <ActivityIndicator size="small" color={colors.primaryDark} />
                      ) : (
                        <>
                          <Ionicons
                            name={isActive ? 'pause-outline' : 'play-outline'}
                            size={14}
                            color={colors.primaryDark}
                          />
                          <Text style={styles.labToggleText}>
                            {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </CrudCard>
              );
            })}
          </SectionShell>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionShell({
  title,
  addLabel,
  onAdd,
  loading,
  error,
  isEmpty,
  emptyIcon,
  emptyTitle,
  emptyBody,
  emptyAction,
  children,
}: {
  title: string;
  addLabel?: string;
  onAdd?: () => void;
  loading: boolean;
  error: string | null;
  isEmpty: boolean;
  emptyIcon: keyof typeof Ionicons.glyphMap;
  emptyTitle: string;
  emptyBody: string;
  emptyAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={addLabel ?? 'Tambah'}
            onPress={onAdd}
            style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}
          >
            <Ionicons name="add" size={16} color={colors.textOnPrimary} />
            <Text style={styles.addText}>Tambah</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.stateCard}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateBody}>Memuat data...</Text>
        </View>
      ) : isEmpty ? (
        <View style={styles.stateCard}>
          <Ionicons name={emptyIcon} size={34} color={colors.textSecondary} />
          <Text style={styles.stateTitle}>{emptyTitle}</Text>
          <Text style={styles.stateBody}>{emptyBody}</Text>
          {emptyAction}
        </View>
      ) : (
        <View style={styles.list}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  tabs: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  enrollmentLink: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  enrollmentLinkText: {
    flex: 1,
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: radius.pill,
  },
  tabActive: {
    backgroundColor: colors.primary,
  },
  tabText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  tabTextActive: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
  },
  section: {
    gap: spacing.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 17,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  addText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  list: {
    gap: spacing.md,
  },
  filterPanel: {
    gap: spacing.sm,
  },
  searchBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  filterChips: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  filterChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  filterChipTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  filterFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  filterCount: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  filterReset: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  metaMuted: {
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  labActionRow: {
    flexDirection: 'row',
    marginTop: spacing.xs,
  },
  labToggleButton: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  labToggleDisabled: {
    opacity: 0.6,
  },
  labTogglePressed: {
    opacity: 0.8,
  },
  labToggleText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  generateButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  generateText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  stateBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  seedButton: {
    minHeight: 42,
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  seedButtonDisabled: {
    opacity: 0.6,
  },
  seedText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.82,
  },
});
