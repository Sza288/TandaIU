import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter, type Href } from 'expo-router';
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

import ScreenHeader from '../../components/ScreenHeader';
import { confirmAction, goBackOr } from '../crud/crud.utils';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabLaboratories } from '../../hooks/useAslabLaboratories';
import { useAuthSession } from '../auth/AuthSessionContext';
import { setLaboratoryActive } from '../../services/laboratoryService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { LaboratoryDoc } from '../../types/praktikum';
import { getCourseById } from '../../utils/academic';

export default function AslabLaboratoriesScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const laboratories = useAslabLaboratories(profile?.role === 'aslab' ? profile.uid : null);
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);
  const courseNames = useMemo(
    () => new Map(courseCatalog.data.map((course) => [course.id, course.name])),
    [courseCatalog.data],
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleActive = (laboratory: LaboratoryDoc) => {
    const nextActive = !laboratory.isActive;
    confirmAction({
      title: nextActive ? 'Aktifkan laboratorium?' : 'Nonaktifkan laboratorium?',
      message: nextActive
        ? 'Laboratorium dapat dipilih untuk jadwal baru.'
        : 'Riwayat tetap tersimpan; laboratorium tidak boleh digunakan untuk jadwal baru.',
      confirmLabel: nextActive ? 'Aktifkan' : 'Nonaktifkan',
      destructive: !nextActive,
      onConfirm: () => {
        setBusyId(laboratory.id);
        setError(null);
        void setLaboratoryActive(laboratory.id, nextActive)
          .catch((cause: unknown) => {
            setError(cause instanceof Error ? cause.message : 'Status laboratorium gagal diperbarui.');
          })
          .finally(() => setBusyId(null));
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Data Laboratorium"
        onBack={() => goBackOr(router, '/aslab')}
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/aslab/laboratory-form' as Href)}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Ionicons name="add-circle-outline" size={19} color={colors.textOnPrimary} />
            <Text style={styles.primaryText}>Tambah Lab</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/aslab/laboratory-import' as Href)}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Ionicons name="cloud-upload-outline" size={18} color={colors.primaryDark} />
            <Text style={styles.secondaryText}>Impor Excel/CSV</Text>
          </Pressable>
        </View>

        {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {courseCatalog.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {!laboratories.loading && !laboratories.error && laboratories.data.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="business-outline" size={30} color={colors.primary} />
            <Text style={styles.emptyTitle}>Belum ada laboratorium tersedia</Text>
            <Text style={styles.emptyBody}>
              Tambahkan laboratorium baru atau impor massal dari file Excel/CSV.
            </Text>
          </View>
        ) : null}

        {laboratories.data.map((laboratory) => {
          const resolvedCourses = laboratory.courseIds.map(
            (id) => courseNames.get(id) ?? getCourseById(id)?.name ?? id,
          );
          return (
            <View key={laboratory.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.labIconWrap}>
                  <Ionicons name="business-outline" size={20} color={colors.primaryDark} />
                </View>
                <View style={styles.cardHeaderCopy}>
                  <Text style={styles.title}>{laboratory.name}</Text>
                  <Text style={styles.idText}>ID: {laboratory.id}</Text>
                </View>
                <View style={[
                  styles.statusBadge,
                  laboratory.isActive ? styles.activeBg : styles.inactiveBg,
                ]}>
                  <Text style={[
                    styles.statusText,
                    laboratory.isActive ? styles.activeText : styles.inactiveText,
                  ]}>
                    {laboratory.isActive ? 'Aktif' : 'Nonaktif'}
                  </Text>
                </View>
              </View>

              <View style={styles.specRow}>
                <View style={styles.specItem}>
                  <Text style={styles.specLabel}>Lantai</Text>
                  <Text style={styles.specValue}>Lt. {laboratory.lantai}</Text>
                </View>
                <View style={styles.specDivider} />
                <View style={styles.specItem}>
                  <Text style={styles.specLabel}>Radius</Text>
                  <Text style={styles.specValue}>{laboratory.radius} m</Text>
                </View>
                <View style={styles.specDivider} />
                <View style={styles.specItem}>
                  <Text style={styles.specLabel}>Toleransi Telat</Text>
                  <Text style={styles.specValue}>{laboratory.gracePeriodMinutes} mnt</Text>
                </View>
              </View>

              <View style={styles.coordRow}>
                <Ionicons name="location-outline" size={15} color={colors.primary} />
                <Text style={styles.coordText}>
                  {laboratory.latitude.toFixed(5)}, {laboratory.longitude.toFixed(5)}
                </Text>
              </View>

              <View style={styles.coursesSection}>
                <Text style={styles.coursesLabel}>
                  Mata kuliah ({resolvedCourses.length})
                </Text>
                {resolvedCourses.length === 0 ? (
                  <Text style={styles.muted}>Belum terhubung ke mata kuliah</Text>
                ) : (
                  <View style={styles.courseChips}>
                    {resolvedCourses.map((courseName, index) => (
                      <View key={`${laboratory.id}-${index}`} style={styles.courseChip}>
                        <Text style={styles.courseChipText}>{courseName}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.cardActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(
                    `/aslab/laboratory-form?id=${encodeURIComponent(laboratory.id)}` as Href,
                  )}
                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="create-outline" size={17} color={colors.primaryDark} />
                  <Text style={styles.actionBtnText}>Edit</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId === laboratory.id}
                  onPress={() => toggleActive(laboratory)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    laboratory.isActive ? styles.actionBtnDanger : styles.actionBtnSuccess,
                    pressed && styles.pressed,
                  ]}
                >
                  {busyId === laboratory.id ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons
                      name={laboratory.isActive ? 'pause-circle-outline' : 'play-circle-outline'}
                      size={17}
                      color={laboratory.isActive ? colors.danger : colors.success}
                    />
                  )}
                  <Text style={[
                    styles.actionBtnText,
                    laboratory.isActive ? styles.dangerText : styles.successText,
                  ]}>
                    {laboratory.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  primaryButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  primaryText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
  secondaryButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  secondaryText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  labIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeaderCopy: { flex: 1, gap: 2 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  idText: { color: colors.textMuted, fontFamily: fonts.semiBold, fontSize: 12 },
  statusBadge: { borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  activeBg: { backgroundColor: colors.successBg },
  inactiveBg: { backgroundColor: colors.neutralBg },
  statusText: { fontFamily: fonts.bold, fontSize: 12 },
  activeText: { color: colors.success },
  inactiveText: { color: colors.neutral },
  specRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  specItem: { flex: 1, alignItems: 'center', gap: 2 },
  specLabel: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 11 },
  specValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  specDivider: { width: 1, height: 28, backgroundColor: colors.border },
  coordRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coordText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  coursesSection: { gap: spacing.xs },
  coursesLabel: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  courseChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  courseChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  courseChipText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: spacing.sm, paddingTop: 2 },
  actionBtn: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  actionBtnDanger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerBg },
  actionBtnSuccess: { backgroundColor: colors.successBg, borderColor: colors.successBg },
  actionBtnText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  dangerText: { color: colors.danger },
  successText: { color: colors.success },
  pressed: { opacity: 0.85 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
  empty: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  emptyBody: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13, textAlign: 'center' },
});
