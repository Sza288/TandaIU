import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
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
import { colors, fonts, radius, spacing } from '../../theme';
import type { LaboratoryDoc } from '../../types/praktikum';

export default function AslabLaboratoriesScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const laboratories = useAslabLaboratories(profile?.role === 'aslab' ? profile.uid : null);
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);
  const courseNames = new Map(courseCatalog.data.map((course) => [course.id, course.name]));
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
        eyebrow="Dashboard Aslab"
        title="Laboratorium"
        onBack={() => goBackOr(router, '/aslab')}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/aslab/laboratory-form' as Href)}
            style={styles.primaryButton}
          >
            <Ionicons name="add" size={19} color={colors.textOnPrimary} />
            <Text style={styles.primaryText}>Tambah laboratorium</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/aslab/laboratory-import' as Href)}
            style={styles.secondaryButton}
          >
            <Ionicons name="cloud-upload-outline" size={18} color={colors.primaryDark} />
            <Text style={styles.secondaryText}>Impor CSV</Text>
          </Pressable>
        </View>

        {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {courseCatalog.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
        {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!laboratories.loading && !laboratories.error && laboratories.data.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="business-outline" size={28} color={colors.primary} />
            <Text style={styles.title}>Belum ada laboratorium dalam scope</Text>
            <Text style={styles.muted}>
              Aslab dapat mengelola seluruh laboratorium. Tambahkan laboratorium baru atau muat ulang data.
            </Text>
          </View>
        ) : null}

        {laboratories.data.map((laboratory) => (
          <View key={laboratory.id} style={styles.card}>
            <View style={styles.cardTitleRow}>
              <Text style={styles.title}>{laboratory.name}</Text>
              <Text style={[
                styles.status,
                laboratory.isActive ? styles.active : styles.inactive,
              ]}>
                {laboratory.isActive ? 'Aktif' : 'Nonaktif'}
              </Text>
            </View>
            <Text style={styles.muted}>
              {laboratory.courseIds.map((id) => courseNames.get(id) ?? id).join(' · ')
                || 'Belum terhubung ke mata kuliah'}
            </Text>
            <Text style={styles.muted}>Lantai {laboratory.lantai} · Radius {laboratory.radius} m</Text>
            <Text style={styles.muted}>
              {laboratory.latitude.toFixed(6)}, {laboratory.longitude.toFixed(6)}
            </Text>
            <Text style={styles.muted}>Grace period {laboratory.gracePeriodMinutes} menit</Text>
            <View style={styles.cardActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(
                  `/aslab/laboratory-form?id=${encodeURIComponent(laboratory.id)}` as Href,
                )}
                style={styles.editButton}
              >
                <Ionicons name="create-outline" size={17} color={colors.primaryDark} />
                <Text style={styles.secondaryText}>Edit</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busyId === laboratory.id}
                onPress={() => toggleActive(laboratory)}
                style={styles.editButton}
              >
                {busyId === laboratory.id
                  ? <ActivityIndicator size="small" color={colors.primary} />
                  : <Ionicons
                    name={laboratory.isActive ? 'pause-outline' : 'play-outline'}
                    size={17}
                    color={colors.primaryDark}
                  />}
                <Text style={styles.secondaryText}>
                  {laboratory.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                </Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  actionRow: { gap: spacing.sm },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
  primaryText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  secondaryButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  secondaryText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { flex: 1, color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  status: { overflow: 'hidden', borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 3, fontFamily: fonts.bold, fontSize: 12 },
  active: { color: colors.success, backgroundColor: colors.successBg },
  inactive: { color: colors.neutral, backgroundColor: colors.neutralBg },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingTop: spacing.xs },
  editButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.primarySofter },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
  empty: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl, borderRadius: radius.md, backgroundColor: colors.surface },
});
