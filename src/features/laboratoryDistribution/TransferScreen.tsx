import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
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
import {
  useAsprakAssignments,
  useEligibleAspraks,
  useEligiblePraktikans,
  useLaboratoryMembers,
} from '../../hooks/useLaboratoryMembers';
import {
  transferAsprakAssignment,
  transferLaboratoryMember,
} from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import type { LaboratoryMemberRole } from '../../types/praktikum';
import { goBackOr } from '../crud/crud.utils';

type ParityFilter = 'semua' | AcademicTerm;

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function TransferScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string | string[] }>();
  const initialRoleRaw = Array.isArray(params.role) ? params.role[0] : params.role;

  const [roleView, setRoleView] = useState<LaboratoryMemberRole>(
    initialRoleRaw === 'asprak' ? 'asprak' : 'praktikan',
  );
  const [parityFilter, setParityFilter] = useState<ParityFilter>('semua');
  const [search, setSearch] = useState('');

  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );

  const [fromLabId, setFromLabId] = useState('');
  const [toLabId, setToLabId] = useState('');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fromLab = activeLaboratories.find((item) => item.id === fromLabId)
    ?? activeLaboratories[0];
  const targetLabs = activeLaboratories.filter((item) => item.id !== fromLab?.id);
  const toLab = targetLabs.find((item) => item.id === toLabId) ?? targetLabs[0];

  const members = useLaboratoryMembers(
    fromLab ? { laboratoryId: fromLab.id, role: 'praktikan' } : undefined,
  );
  const assignments = useAsprakAssignments(
    fromLab ? { laboratoryId: fromLab.id } : undefined,
  );
  const ganjilDir = useEligiblePraktikans({ semesterParity: 'ganjil' });
  const genapDir = useEligiblePraktikans({ semesterParity: 'genap' });
  const asprakDir = useEligibleAspraks();

  const directoryByUid = useMemo(() => {
    const map = new Map<string, {
      name: string;
      studentCode: string;
      semester: number;
      parity: AcademicTerm;
    }>();
    for (const student of ganjilDir.data) {
      map.set(student.uid, {
        name: student.name,
        studentCode: student.studentCode,
        semester: student.semester,
        parity: 'ganjil',
      });
    }
    for (const student of genapDir.data) {
      map.set(student.uid, {
        name: student.name,
        studentCode: student.studentCode,
        semester: student.semester,
        parity: 'genap',
      });
    }
    return map;
  }, [ganjilDir.data, genapDir.data]);

  const asprakByUid = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const asprak of asprakDir.data) {
      map.set(asprak.uid, { name: asprak.name, email: asprak.email });
    }
    return map;
  }, [asprakDir.data]);

  const activeMembers = useMemo(
    () => members.data.filter((item) => item.active !== false),
    [members.data],
  );
  const activeAssignments = useMemo(
    () => assignments.data.filter((item) => item.active !== false),
    [assignments.data],
  );

  const visibleMembers = useMemo(() => {
    const queryText = search.trim().toLocaleLowerCase('id-ID');
    return activeMembers.filter((member) => {
      const identity = directoryByUid.get(member.uid);
      if (parityFilter !== 'semua' && identity?.parity !== parityFilter) {
        return false;
      }
      if (!queryText) return true;
      const haystack = `${identity?.name ?? ''} ${identity?.studentCode ?? ''} ${member.uid}`
        .toLocaleLowerCase('id-ID');
      return haystack.includes(queryText);
    });
  }, [activeMembers, directoryByUid, parityFilter, search]);

  const visibleAssignments = useMemo(() => {
    const queryText = search.trim().toLocaleLowerCase('id-ID');
    if (!queryText) return activeAssignments;
    return activeAssignments.filter((assignment) => {
      const identity = asprakByUid.get(assignment.uid);
      const haystack = `${identity?.name ?? ''} ${identity?.email ?? ''} ${assignment.uid}`
        .toLocaleLowerCase('id-ID');
      return haystack.includes(queryText);
    });
  }, [activeAssignments, asprakByUid, search]);

  const isPraktikan = roleView === 'praktikan';
  const visibleUids = useMemo(
    () => (isPraktikan ? visibleMembers.map((m) => m.uid) : visibleAssignments.map((a) => a.uid)),
    [isPraktikan, visibleAssignments, visibleMembers],
  );
  const allVisibleSelected = visibleUids.length > 0
    && visibleUids.every((uid) => selectedUids.has(uid));

  const toggleUid = (uid: string) => {
    setSelectedUids((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedUids((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const uid of visibleUids) next.delete(uid);
      } else {
        for (const uid of visibleUids) next.add(uid);
      }
      return next;
    });
  };

  const selectedCount = selectedUids.size;
  const canSubmit = Boolean(fromLab && toLab && selectedCount > 0) && !submitting;
  const loadingList = isPraktikan
    ? (members.loading || ganjilDir.loading || genapDir.loading)
    : (assignments.loading || asprakDir.loading);
  const listError = isPraktikan ? members.error : assignments.error;

  const handleSubmit = async () => {
    if (!fromLab || !toLab || selectedCount === 0) return;
    setSubmitting(true);
    setFeedback(null);

    const targets = Array.from(selectedUids);
    let moved = 0;
    const failedReasons: string[] = [];

    for (const uid of targets) {
      try {
        if (isPraktikan) {
          await transferLaboratoryMember({
            uid,
            fromLaboratoryId: fromLab.id,
            toLaboratoryId: toLab.id,
            role: 'praktikan',
          });
        } else {
          await transferAsprakAssignment({
            uid,
            fromLaboratoryId: fromLab.id,
            toLaboratoryId: toLab.id,
          });
        }
        moved += 1;
      } catch (error) {
        failedReasons.push(error instanceof Error ? error.message : 'Gagal memindahkan anggota.');
      }
    }

    setSubmitting(false);
    setSelectedUids(new Set());

    const label = isPraktikan ? 'praktikan' : 'asisten';
    if (failedReasons.length === 0) {
      setFeedback(`${moved} ${label} berhasil dipindahkan ke ${toLab.name}. Jadwal dan enrollment lama tidak berubah.`);
    } else if (moved > 0) {
      setFeedback(`${moved} ${label} dipindahkan, ${failedReasons.length} gagal (${failedReasons[0]}).`);
    } else {
      setFeedback(failedReasons[0]);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Distribusi Anggota"
        title="Transfer Anggota"
        onBack={() => goBackOr(router, '/aslab/manage/laboratory-members' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topPanel}>
          <View style={styles.segmented}>
            {([
              { key: 'praktikan', label: `Praktikan (${activeMembers.length})` },
              { key: 'asprak', label: `Asisten (${activeAssignments.length})` },
            ] as const).map((item) => {
              const active = item.key === roleView;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setRoleView(item.key);
                    setSelectedUids(new Set());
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

          <View style={styles.routeBlock}>
            <View style={styles.routeRow}>
              <Text style={styles.routeTag}>Dari</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.labStrip}
                keyboardShouldPersistTaps="handled"
              >
                {activeLaboratories.map((item) => {
                  const selected = item.id === fromLab?.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setFromLabId(item.id);
                        setSelectedUids(new Set());
                        setFeedback(null);
                      }}
                      style={[styles.labChip, selected && styles.labChipSelected]}
                    >
                      <Text style={[styles.labChipText, selected && styles.labChipTextSelected]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.routeRow}>
              <Text style={styles.routeTag}>Ke</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.labStrip}
                keyboardShouldPersistTaps="handled"
              >
                {targetLabs.map((item) => {
                  const selected = item.id === toLab?.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setToLabId(item.id);
                        setFeedback(null);
                      }}
                      style={[styles.labChip, selected && styles.labChipTargetSelected]}
                    >
                      <Text style={[styles.labChipText, selected && styles.labChipTextSelected]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={19} color={colors.primary} />
            <TextInput
              accessibilityLabel="Cari anggota untuk transfer"
              value={search}
              onChangeText={setSearch}
              placeholder={isPraktikan ? 'Cari nama atau NIM praktikan...' : 'Cari nama atau email asisten...'}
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

          <View style={styles.filterActionRow}>
            {isPraktikan ? (
              <View style={styles.parityGroup}>
                {([
                  { key: 'semua', label: 'Semua' },
                  { key: 'ganjil', label: 'Ganjil' },
                  { key: 'genap', label: 'Genap' },
                ] as const).map((item) => {
                  const active = item.key === parityFilter;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setParityFilter(item.key);
                        setSelectedUids(new Set());
                      }}
                      style={[styles.parityChip, active && styles.parityChipActive]}
                    >
                      <Text style={[styles.parityChipText, active && styles.parityChipTextActive]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <Text style={styles.muted}>Pilih satu atau beberapa asisten</Text>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={visibleUids.length === 0}
              onPress={toggleSelectAll}
              style={[styles.selectAllBtn, visibleUids.length === 0 && styles.disabled]}
            >
              <Ionicons
                name={allVisibleSelected ? 'checkbox' : 'square-outline'}
                size={16}
                color={colors.primaryDark}
              />
              <Text style={styles.selectAllText}>
                {allVisibleSelected ? 'Batal semua' : `Pilih semua (${visibleUids.length})`}
              </Text>
            </Pressable>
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

          {loadingList ? <ActivityIndicator color={colors.primary} /> : null}
          {listError ? <Text style={styles.error}>{listError}</Text> : null}

          {isPraktikan ? (
            <>
              {!members.loading && !members.error && activeMembers.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="people-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>Belum ada praktikan di {fromLab?.name ?? 'lab ini'}</Text>
                  <Text style={styles.muted}>Pilih laboratorium asal lain yang memiliki anggota aktif.</Text>
                </View>
              ) : null}
              {!members.loading && !members.error && activeMembers.length > 0 && visibleMembers.length === 0 ? (
                <Text style={styles.muted}>Tidak ada praktikan yang cocok dengan filter atau pencarian.</Text>
              ) : null}
              {!members.loading ? visibleMembers.map((member) => {
                const identity = directoryByUid.get(member.uid);
                const displayName = identity?.name ?? member.uid;
                const selected = selectedUids.has(member.uid);
                return (
                  <Pressable
                    key={member.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleUid(member.uid)}
                    style={[styles.memberCard, selected && styles.memberCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                    </View>
                    <View style={styles.memberCopy}>
                      <Text style={styles.memberName} numberOfLines={1}>{displayName}</Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {identity
                          ? `NIM ${identity.studentCode} · Semester ${identity.semester}`
                          : `UID ${member.uid}`}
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
            </>
          ) : (
            <>
              {!assignments.loading && !assignments.error && activeAssignments.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="school-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>Belum ada asisten di {fromLab?.name ?? 'lab ini'}</Text>
                  <Text style={styles.muted}>Pilih laboratorium asal lain yang memiliki penugasan asisten.</Text>
                </View>
              ) : null}
              {!assignments.loading && !assignments.error && activeAssignments.length > 0
                && visibleAssignments.length === 0 ? (
                  <Text style={styles.muted}>Tidak ada asisten yang cocok dengan pencarian ini.</Text>
                ) : null}
              {!assignments.loading ? visibleAssignments.map((assignment) => {
                const identity = asprakByUid.get(assignment.uid);
                const displayName = identity?.name ?? assignment.uid;
                const selected = selectedUids.has(assignment.uid);
                return (
                  <Pressable
                    key={assignment.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleUid(assignment.uid)}
                    style={[styles.memberCard, selected && styles.memberCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                    </View>
                    <View style={styles.memberCopy}>
                      <Text style={styles.memberName} numberOfLines={1}>{displayName}</Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {identity ? `${identity.email} · ` : ''}
                        {assignment.classIds.length} kelas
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
            </>
          )}
        </ScrollView>

        <View style={styles.footerBar}>
          {selectedCount > 0 && fromLab && toLab ? (
            <View style={styles.summaryRow}>
              <Ionicons name="swap-horizontal" size={16} color={colors.primaryDark} />
              <Text style={styles.summaryText} numberOfLines={1}>
                {selectedCount} {isPraktikan ? 'praktikan' : 'asisten'} · {fromLab.name} → {toLab.name}
              </Text>
            </View>
          ) : (
            <Text style={styles.footerHint}>
              Transfer tidak mengubah jadwal, sesi, atau enrollment lama.
            </Text>
          )}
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
                <Ionicons name="swap-horizontal-outline" size={18} color={colors.textOnPrimary} />
                <Text style={styles.submitText}>
                  {selectedCount > 0
                    ? `Pindahkan ${selectedCount} ${isPraktikan ? 'Praktikan' : 'Asisten'}`
                    : `Pilih ${isPraktikan ? 'Praktikan' : 'Asisten'} untuk Transfer`}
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
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  routeBlock: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  routeTag: {
    width: 34,
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  labStrip: { gap: spacing.xs, paddingVertical: 2 },
  labChip: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  labChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  labChipTargetSelected: { borderColor: colors.primaryDark, backgroundColor: colors.primaryDark },
  labChipText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 12 },
  labChipTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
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
    minHeight: 42,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  filterActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  parityGroup: { flexDirection: 'row', gap: 6 },
  parityChip: {
    minHeight: 30,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  parityChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  parityChipText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 11 },
  parityChipTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  selectAllText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  memberCard: {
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
  memberCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  memberCopy: { flex: 1, gap: 2 },
  memberName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  footerBar: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  summaryText: { flex: 1, color: colors.primaryDeep, fontFamily: fonts.bold, fontSize: 13 },
  footerHint: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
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
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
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
  feedback: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
