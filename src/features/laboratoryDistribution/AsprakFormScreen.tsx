import { Ionicons } from '@expo/vector-icons';
import { router, Stack, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { useLaboratories } from '../../hooks/useLaboratories';
import { useClasses } from '../../hooks/useClasses';
import { useEligibleAspraks } from '../../hooks/useLaboratoryMembers';
import { createAsprakAssignment } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { getCourseById } from '../../utils/academic';
import { goBackOr } from '../crud/crud.utils';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AsprakFormScreen() {
  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );
  const classes = useClasses();

  const [selectedLabId, setSelectedLabId] = useState('');
  const selectedLab = activeLaboratories.find((item) => item.id === selectedLabId)
    ?? activeLaboratories[0];

  const eligibleAspraks = useEligibleAspraks({ laboratoryId: selectedLab?.id });

  const [search, setSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const [showManualUid, setShowManualUid] = useState(false);
  const [manualUid, setManualUid] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const visibleAspraks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    if (!query) return eligibleAspraks.data;
    return eligibleAspraks.data.filter((asprak) => {
      const haystack = `${asprak.name} ${asprak.email} ${asprak.uid}`.toLocaleLowerCase('id-ID');
      return haystack.includes(query);
    });
  }, [eligibleAspraks.data, search]);

  const effectiveUid = (showManualUid ? manualUid : selectedUid).trim();

  const toggleClass = (classId: string) => {
    setSelectedClassIds((current) => {
      const next = new Set(current);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  const canSubmit = Boolean(selectedLab && effectiveUid && selectedClassIds.size > 0) && !submitting;

  const handleSubmit = async () => {
    if (!selectedLab || !effectiveUid || selectedClassIds.size === 0) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await createAsprakAssignment({
        laboratoryId: selectedLab.id,
        uid: effectiveUid,
        classIds: Array.from(selectedClassIds),
        scheduleIds: [],
      });
      router.replace('/aslab/manage/laboratory-members' as Href);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal menugaskan asisten.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Distribusi Anggota"
        title="Tambah Asisten"
        onBack={() => goBackOr(router, '/aslab/manage/laboratory-members' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {formError ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.error}>{formError}</Text>
            </View>
          ) : null}

          <View style={styles.targetLabCard}>
            <View style={styles.targetLabTop}>
              <View style={styles.targetLabIcon}>
                <Ionicons name="business-outline" size={18} color={colors.primaryDark} />
              </View>
              <View style={styles.targetLabCopy}>
                <Text style={styles.targetLabEyebrow}>LABORATORIUM TUJUAN</Text>
                <Text style={styles.targetLabTitle} numberOfLines={1}>
                  {selectedLab ? `${selectedLab.name} · Lantai ${selectedLab.lantai}` : 'Pilih laboratorium'}
                </Text>
              </View>
            </View>
            {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
            {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
            {!laboratories.loading ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.labStrip}
              >
                {activeLaboratories.map((item) => {
                  const selected = item.id === selectedLab?.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setSelectedLabId(item.id);
                        setSelectedUid('');
                      }}
                      style={[styles.labChip, selected && styles.labChipSelected]}
                    >
                      {selected ? (
                        <Ionicons name="checkmark-circle" size={15} color={colors.textOnPrimary} />
                      ) : null}
                      <Text style={[styles.labChipText, selected && styles.labChipTextSelected]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Pilih akun asisten</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setShowManualUid((prev) => !prev);
                  setFormError(null);
                }}
              >
                <Text style={styles.modeSwitch}>
                  {showManualUid ? 'Pilih dari direktori' : 'Input UID manual'}
                </Text>
              </Pressable>
            </View>

            {showManualUid ? (
              <TextInput
                accessibilityLabel="UID akun asisten"
                value={manualUid}
                onChangeText={setManualUid}
                placeholder="Tempel UID akun asisten"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                style={styles.textInput}
              />
            ) : (
              <>
                <View style={styles.searchBox}>
                  <Ionicons name="search-outline" size={19} color={colors.primary} />
                  <TextInput
                    accessibilityLabel="Cari asisten"
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Cari nama atau email asisten..."
                    placeholderTextColor={colors.textMuted}
                    style={styles.searchInput}
                  />
                  {search ? (
                    <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
                      <Ionicons name="close-circle" size={19} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>

                {eligibleAspraks.loading ? <ActivityIndicator color={colors.primary} /> : null}
                {eligibleAspraks.error ? (
                  <Text style={styles.error}>{eligibleAspraks.error}</Text>
                ) : null}
                {!eligibleAspraks.loading && !eligibleAspraks.error && eligibleAspraks.data.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptyTitle}>Direktori asisten kosong</Text>
                    <Text style={styles.muted}>
                      Jalankan migrasi `asprakDirectory` ke Firestore atau gunakan opsi Input UID manual di atas.
                    </Text>
                  </View>
                ) : null}
                {!eligibleAspraks.loading && visibleAspraks.map((asprak) => {
                  const selected = asprak.uid === selectedUid;
                  return (
                    <Pressable
                      key={asprak.uid}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => setSelectedUid(asprak.uid)}
                      style={[styles.rowCard, selected && styles.rowCardSelected]}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{getInitials(asprak.name)}</Text>
                      </View>
                      <View style={styles.rowCopy}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{asprak.name}</Text>
                        <Text style={styles.muted} numberOfLines={1}>{asprak.email}</Text>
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
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              Kelas yang dikelola ({selectedClassIds.size} dipilih)
            </Text>
            {classes.loading ? <ActivityIndicator color={colors.primary} /> : null}
            {classes.error ? <Text style={styles.error}>{classes.error}</Text> : null}
            {!classes.loading && !classes.error && classes.data.length === 0 ? (
              <Text style={styles.muted}>Belum ada kelas yang tersedia.</Text>
            ) : null}
            {!classes.loading ? classes.data.map((item) => {
              const selected = selectedClassIds.has(item.id);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  onPress={() => toggleClass(item.id)}
                  style={[styles.rowCard, selected && styles.rowCardSelected]}
                >
                  <Ionicons
                    name={selected ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={selected ? colors.primary : colors.textMuted}
                  />
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>
                      {getCourseById(item.courseId)?.name ?? item.courseId}
                    </Text>
                    <Text style={styles.muted}>Kelas {item.className}</Text>
                  </View>
                </Pressable>
              );
            }) : null}
          </View>
        </ScrollView>

        <View style={styles.footerBar}>
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => {
              void handleSubmit();
            }}
            style={({ pressed }) => [
              styles.submitButton,
              !canSubmit && styles.disabled,
              pressed && canSubmit && styles.pressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.textOnPrimary} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.textOnPrimary} />
                <Text style={styles.submitText}>Simpan Penugasan Asisten</Text>
              </>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  section: { gap: spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  modeSwitch: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  targetLabCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    ...shadows.card,
  },
  targetLabTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  targetLabIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetLabCopy: { flex: 1, gap: 1 },
  targetLabEyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  targetLabTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  labStrip: { gap: spacing.xs, paddingVertical: 2 },
  labChip: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  labChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  labChipText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 12 },
  labChipTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  searchBox: {
    minHeight: 46,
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
    minHeight: 44,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  textInput: {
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
  rowCard: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  rowCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  emptyCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
  },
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
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { flex: 1, color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
