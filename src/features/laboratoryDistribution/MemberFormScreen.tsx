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
import { ACTIVE_ACADEMIC_TERM } from '../../config/academicTerm';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useEligiblePraktikans } from '../../hooks/useLaboratoryMembers';
import { createLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import { goBackOr } from '../crud/crud.utils';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function MemberFormScreen() {
  const [parity, setParity] = useState<AcademicTerm>(ACTIVE_ACADEMIC_TERM);

  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );

  const [selectedLabId, setSelectedLabId] = useState('');
  const selectedLab = activeLaboratories.find((item) => item.id === selectedLabId)
    ?? activeLaboratories[0];

  const eligible = useEligiblePraktikans({
    semesterParity: parity,
    laboratoryId: selectedLab?.id,
  });

  const [search, setSearch] = useState('');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const visibleStudents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    if (!query) return eligible.data;
    return eligible.data.filter((student) => {
      const haystack = `${student.name} ${student.studentCode}`.toLocaleLowerCase('id-ID');
      return haystack.includes(query);
    });
  }, [eligible.data, search]);

  const allVisibleSelected = visibleStudents.length > 0
    && visibleStudents.every((student) => selectedUids.has(student.uid));

  const toggleStudent = (uid: string) => {
    setSelectedUids((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedUids((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const student of visibleStudents) next.delete(student.uid);
      } else {
        for (const student of visibleStudents) next.add(student.uid);
      }
      return next;
    });
  };

  const selectedCount = selectedUids.size;
  const canSubmit = Boolean(selectedLab && selectedCount > 0) && !submitting;

  const handleSubmit = async () => {
    if (!selectedLab || selectedCount === 0) return;
    setSubmitting(true);
    setFormError(null);

    const targets = Array.from(selectedUids);
    const failedMessages: string[] = [];
    let created = 0;

    for (const uid of targets) {
      try {
        await createLaboratoryMember({
          laboratoryId: selectedLab.id,
          uid,
          role: 'praktikan',
        });
        created += 1;
      } catch (error) {
        failedMessages.push(error instanceof Error ? error.message : 'Gagal mendaftarkan praktikan.');
      }
    }

    setSubmitting(false);

    if (failedMessages.length === 0) {
      router.replace('/aslab/manage/laboratory-members' as Href);
      return;
    }

    setSelectedUids(new Set());
    eligible.reload();
    setFormError(
      created > 0
        ? `${created} praktikan tersimpan, ${failedMessages.length} gagal (${failedMessages[0]}).`
        : failedMessages[0],
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Distribusi Anggota"
        title="Tambah Praktikan"
        onBack={() => goBackOr(router, '/aslab/manage/laboratory-members' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topPanel}>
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
              <View style={styles.parityPills}>
                {(['ganjil', 'genap'] as const).map((item) => {
                  const active = item === parity;
                  return (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setParity(item);
                        setSelectedUids(new Set());
                        setFormError(null);
                      }}
                      style={[styles.parityChip, active && styles.parityChipActive]}
                    >
                      <Text style={[styles.parityText, active && styles.parityTextActive]}>
                        {item === 'ganjil' ? 'Ganjil' : 'Genap'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
            {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}

            {!laboratories.loading && activeLaboratories.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.labStrip}
                keyboardShouldPersistTaps="handled"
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
                        setSelectedUids(new Set());
                        setFormError(null);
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

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={19} color={colors.primary} />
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
                <Ionicons name="close-circle" size={19} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.selectionBar}>
            <Pressable
              accessibilityRole="button"
              disabled={visibleStudents.length === 0}
              onPress={toggleSelectAllVisible}
              style={[styles.selectAllBtn, visibleStudents.length === 0 && styles.disabled]}
            >
              <Ionicons
                name={allVisibleSelected ? 'checkbox' : 'square-outline'}
                size={18}
                color={colors.primaryDark}
              />
              <Text style={styles.selectAllText}>
                {allVisibleSelected
                  ? 'Batal pilih semua'
                  : `Pilih semua (${visibleStudents.length})`}
              </Text>
            </Pressable>
            {selectedCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedUids(new Set())}
                style={styles.clearBtn}
              >
                <Text style={styles.clearBtnText}>Reset ({selectedCount})</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.listContent}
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

          {eligible.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {eligible.error ? <Text style={styles.error}>{eligible.error}</Text> : null}
          {!eligible.loading && !eligible.error && eligible.data.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="checkmark-done-outline" size={28} color={colors.primary} />
              <Text style={styles.emptyTitle}>Semua praktikan sudah terdaftar</Text>
              <Text style={styles.muted}>
                Tidak ada praktikan semester {parity} yang tersisa untuk {selectedLab?.name ?? 'lab ini'}.
              </Text>
            </View>
          ) : null}
          {!eligible.loading && !eligible.error && eligible.data.length > 0
            && visibleStudents.length === 0 ? (
              <Text style={styles.muted}>Tidak ada praktikan yang cocok dengan pencarian ini.</Text>
            ) : null}

          {!eligible.loading ? visibleStudents.map((student) => {
            const selected = selectedUids.has(student.uid);
            return (
              <Pressable
                key={student.uid}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                onPress={() => toggleStudent(student.uid)}
                style={[styles.studentCard, selected && styles.studentCardSelected]}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{getInitials(student.name)}</Text>
                </View>
                <View style={styles.studentCopy}>
                  <Text style={styles.studentName} numberOfLines={1}>{student.name}</Text>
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
          }) : null}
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
                <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />
                <Text style={styles.submitText}>
                  {selectedCount > 0
                    ? `Daftarkan ${selectedCount} Praktikan ke ${selectedLab?.name ?? 'Lab'}`
                    : 'Pilih praktikan untuk didaftarkan'}
                </Text>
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
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    ...shadows.card,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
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
    width: 34,
    height: 34,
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
  targetLabTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  parityPills: { flexDirection: 'row', gap: 4 },
  parityChip: {
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  parityChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  parityText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 11 },
  parityTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  labStrip: { gap: spacing.xs, paddingVertical: 2 },
  labChip: {
    minHeight: 36,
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
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  selectAllText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  clearBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySofter,
  },
  clearBtnText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
  },
  studentCard: {
    minHeight: 64,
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
  studentCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  studentCopy: { flex: 1, gap: 2 },
  studentName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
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
    paddingHorizontal: spacing.md,
    ...shadows.floating,
  },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  error: { flex: 1, color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
