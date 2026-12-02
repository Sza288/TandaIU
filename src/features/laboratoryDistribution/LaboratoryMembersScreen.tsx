import { Ionicons } from '@expo/vector-icons';
import { router, Stack, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { ACTIVE_ACADEMIC_TERM } from '../../config/academicTerm';
import { useLaboratories } from '../../hooks/useLaboratories';
import {
  useAsprakAssignments,
  useEligibleAspraks,
  useEligiblePraktikans,
  useLaboratoryMembers,
} from '../../hooks/useLaboratoryMembers';
import { removeLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import { goBackOr } from '../crud/crud.utils';

type MemberView = 'praktikan' | 'asprak';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function LaboratoryMembersScreen() {
  const [parity, setParity] = useState<AcademicTerm>(ACTIVE_ACADEMIC_TERM);

  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );

  const [view, setView] = useState<MemberView>('praktikan');
  const [selectedLabId, setSelectedLabId] = useState('');
  const selectedLab = activeLaboratories.find((item) => item.id === selectedLabId)
    ?? activeLaboratories[0];

  const members = useLaboratoryMembers(
    selectedLab ? { laboratoryId: selectedLab.id, role: 'praktikan' } : undefined,
  );
  const assignments = useAsprakAssignments(
    selectedLab ? { laboratoryId: selectedLab.id } : undefined,
  );
  const ganjilDirectory = useEligiblePraktikans({ semesterParity: 'ganjil' });
  const genapDirectory = useEligiblePraktikans({ semesterParity: 'genap' });
  const asprakDirectory = useEligibleAspraks();

  const [search, setSearch] = useState('');
  const [removingUid, setRemovingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const asprakByUid = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const asprak of asprakDirectory.data) {
      map.set(asprak.uid, { name: asprak.name, email: asprak.email });
    }
    return map;
  }, [asprakDirectory.data]);

  const directoryByName = useMemo(() => {
    const map = new Map<string, { name: string; studentCode: string; parity: AcademicTerm }>();
    for (const student of ganjilDirectory.data) {
      map.set(student.uid, { name: student.name, studentCode: student.studentCode, parity: 'ganjil' });
    }
    for (const student of genapDirectory.data) {
      map.set(student.uid, { name: student.name, studentCode: student.studentCode, parity: 'genap' });
    }
    return map;
  }, [ganjilDirectory.data, genapDirectory.data]);

  const activeMembers = useMemo(
    () => members.data.filter((item) => item.active !== false),
    [members.data],
  );

  const activeAssignments = useMemo(
    () => assignments.data.filter((item) => item.active !== false),
    [assignments.data],
  );

  const visibleMembers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    return activeMembers.filter((member) => {
      const identity = directoryByName.get(member.uid);
      if (identity && identity.parity !== parity) return false;
      if (!query) return true;
      const haystack = `${identity?.name ?? ''} ${identity?.studentCode ?? ''} ${member.uid}`
        .toLocaleLowerCase('id-ID');
      return haystack.includes(query);
    });
  }, [activeMembers, directoryByName, parity, search]);

  const visibleAssignments = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    if (!query) return activeAssignments;
    return activeAssignments.filter((assignment) => {
      const identity = asprakByUid.get(assignment.uid);
      const haystack = `${identity?.name ?? ''} ${identity?.email ?? ''} ${assignment.uid}`
        .toLocaleLowerCase('id-ID');
      return haystack.includes(query);
    });
  }, [activeAssignments, asprakByUid, search]);

  const handleRemoveMember = async (member: { laboratoryId: string; uid: string }) => {
    setRemovingUid(member.uid);
    setFeedback(null);
    try {
      await removeLaboratoryMember(member);
      setFeedback('Anggota dikeluarkan dari laboratorium.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Gagal mengeluarkan anggota.');
    } finally {
      setRemovingUid(null);
    }
  };

  const isPraktikan = view === 'praktikan';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Distribusi Anggota"
        onBack={() => goBackOr(router, '/aslab' as Href)}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.segmented}>
          {([
            { key: 'praktikan', label: `Praktikan (${activeMembers.length})` },
            { key: 'asprak', label: `Asisten (${activeAssignments.length})` },
          ] as const).map((item) => {
            const active = item.key === view;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setView(item.key);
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

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={20} color={colors.primary} />
          <TextInput
            accessibilityLabel="Cari anggota"
            value={search}
            onChangeText={setSearch}
            placeholder={isPraktikan ? 'Cari nama, NIM, atau UID praktikan...' : 'Cari nama, email, atau UID asisten...'}
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
              <Ionicons name="close-circle" size={20} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterGroup}>
          <View style={styles.filterHeader}>
            <Text style={styles.sectionTitle}>Laboratorium</Text>
            {isPraktikan ? (
              <View style={styles.parityPills}>
                {(['ganjil', 'genap'] as const).map((item) => {
                  const active = item === parity;
                  return (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setParity(item)}
                      style={[styles.parityChip, active && styles.parityChipActive]}
                    >
                      <Text style={[styles.parityText, active && styles.parityTextActive]}>
                        {item === 'ganjil' ? 'Ganjil' : 'Genap'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
          {!laboratories.loading && !laboratories.error && activeLaboratories.length === 0 ? (
            <Text style={styles.muted}>Belum ada laboratorium aktif.</Text>
          ) : null}

          {!laboratories.loading && activeLaboratories.length > 0 ? (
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
                      setFeedback(null);
                    }}
                    style={[styles.labChip, selected && styles.labChipSelected]}
                  >
                    <Text style={[styles.labChipName, selected && styles.labChipTextSelected]}>
                      {item.name}
                    </Text>
                    <Text style={[styles.labChipMeta, selected && styles.labChipTextSelected]}>
                      Lt. {item.lantai}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {selectedLab ? (
          <>
            {isPraktikan ? (
              <View style={styles.actionSection}>
                <Text style={styles.sectionTitle}>Aksi Distribusi</Text>
                <View style={styles.actionGrid}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-member-form' as Href)}
                    style={({ pressed }) => [styles.primaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.primaryActionIcon}>
                      <Ionicons name="person-add-outline" size={20} color={colors.textOnPrimary} />
                    </View>
                    <Text style={styles.primaryActionTitle}>Tambah</Text>
                    <Text style={styles.primaryActionSub}>Pilih manual</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-member-bulk' as Href)}
                    style={({ pressed }) => [styles.secondaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.secondaryActionIcon}>
                      <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
                    </View>
                    <Text style={styles.secondaryActionTitle}>Impor</Text>
                    <Text style={styles.secondaryActionSub}>Excel/CSV</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-member-transfer' as Href)}
                    style={({ pressed }) => [styles.secondaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.secondaryActionIcon}>
                      <Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} />
                    </View>
                    <Text style={styles.secondaryActionTitle}>Transfer</Text>
                    <Text style={styles.secondaryActionSub}>Pindah lab</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.actionSection}>
                <Text style={styles.sectionTitle}>Aksi Distribusi</Text>
                <View style={styles.actionGrid}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-asprak-form' as Href)}
                    style={({ pressed }) => [styles.primaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.primaryActionIcon}>
                      <Ionicons name="person-add-outline" size={20} color={colors.textOnPrimary} />
                    </View>
                    <Text style={styles.primaryActionTitle}>Tambah</Text>
                    <Text style={styles.primaryActionSub}>Pilih asisten</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-member-bulk?mode=asprak' as Href)}
                    style={({ pressed }) => [styles.secondaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.secondaryActionIcon}>
                      <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
                    </View>
                    <Text style={styles.secondaryActionTitle}>Impor</Text>
                    <Text style={styles.secondaryActionSub}>Excel/CSV</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/manage/laboratory-member-transfer?role=asprak' as Href)}
                    style={({ pressed }) => [styles.secondaryActionTile, pressed && styles.pressed]}
                  >
                    <View style={styles.secondaryActionIcon}>
                      <Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} />
                    </View>
                    <Text style={styles.secondaryActionTitle}>Transfer</Text>
                    <Text style={styles.secondaryActionSub}>Pindah lab</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {feedback ? (
              <View style={styles.feedbackBanner}>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.primaryDark} />
                <Text style={styles.feedback}>{feedback}</Text>
              </View>
            ) : null}

            <View style={styles.listHeader}>
              <Text style={styles.sectionTitle}>
                {isPraktikan ? `Daftar Praktikan · ${selectedLab.name}` : `Daftar Asisten · ${selectedLab.name}`}
              </Text>
            </View>

            {isPraktikan ? (
              <>
                {members.loading ? <ActivityIndicator color={colors.primary} /> : null}
                {members.error ? <Text style={styles.error}>{members.error}</Text> : null}
                {!members.loading && !members.error && activeMembers.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Ionicons name="people-outline" size={28} color={colors.primary} />
                    <Text style={styles.emptyTitle}>Belum ada praktikan</Text>
                    <Text style={styles.muted}>
                      Tambahkan praktikan satuan atau impor dari Excel/CSV untuk laboratorium ini.
                    </Text>
                  </View>
                ) : null}
                {!members.loading && !members.error && activeMembers.length > 0
                  && visibleMembers.length === 0 ? (
                    <Text style={styles.muted}>Tidak ada anggota yang cocok dengan pencarian ini.</Text>
                  ) : null}
                {!members.loading ? visibleMembers.map((member) => {
                  const identity = directoryByName.get(member.uid);
                  const displayName = identity?.name ?? member.uid;
                  return (
                    <View key={member.id} style={styles.memberCard}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                      </View>
                      <View style={styles.memberCopy}>
                        <Text style={styles.memberName} numberOfLines={1}>{displayName}</Text>
                        <Text style={styles.muted} numberOfLines={1}>
                          {identity ? `NIM ${identity.studentCode}` : `UID ${member.uid}`}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Keluarkan ${displayName}`}
                        disabled={removingUid === member.uid}
                        onPress={() => {
                          void handleRemoveMember({
                            laboratoryId: member.laboratoryId,
                            uid: member.uid,
                          });
                        }}
                        style={({ pressed }) => [
                          styles.removeButton,
                          pressed && removingUid !== member.uid ? styles.pressed : null,
                          removingUid === member.uid ? styles.disabled : null,
                        ]}
                      >
                        {removingUid === member.uid ? (
                          <ActivityIndicator size="small" color={colors.danger} />
                        ) : (
                          <Text style={styles.removeText}>Keluarkan</Text>
                        )}
                      </Pressable>
                    </View>
                  );
                }) : null}
              </>
            ) : (
              <>
                {assignments.loading ? <ActivityIndicator color={colors.primary} /> : null}
                {assignments.error ? <Text style={styles.error}>{assignments.error}</Text> : null}
                {!assignments.loading && !assignments.error && activeAssignments.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Ionicons name="school-outline" size={28} color={colors.primary} />
                    <Text style={styles.emptyTitle}>Belum ada asisten</Text>
                    <Text style={styles.muted}>
                      Ketuk Tambah untuk menugaskan asisten ke laboratorium ini.
                    </Text>
                  </View>
                ) : null}
                {!assignments.loading && !assignments.error && activeAssignments.length > 0
                  && visibleAssignments.length === 0 ? (
                    <Text style={styles.muted}>Tidak ada asisten yang cocok dengan pencarian ini.</Text>
                  ) : null}
                {!assignments.loading ? visibleAssignments.map((assignment) => {
                  const identity = asprakByUid.get(assignment.uid);
                  const displayName = identity?.name ?? assignment.uid;
                  return (
                    <View key={assignment.id} style={styles.memberCard}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                      </View>
                      <View style={styles.memberCopy}>
                        <Text style={styles.memberName} numberOfLines={1}>{displayName}</Text>
                        <Text style={styles.muted} numberOfLines={1}>
                          {identity ? `${identity.email} · ` : ''}
                          {assignment.classIds.length} kelas · {assignment.scheduleIds.length} jadwal
                        </Text>
                      </View>
                      <View style={styles.assignedBadge}>
                        <Text style={styles.assignedBadgeText}>Aktif</Text>
                      </View>
                    </View>
                  );
                }) : null}
              </>
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  searchBox: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.pill,
    ...shadows.card,
  },
  searchInput: {
    flex: 1,
    minHeight: 46,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  filterGroup: { gap: spacing.sm },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  parityPills: { flexDirection: 'row', gap: 6 },
  parityChip: {
    minHeight: 30,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  parityChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  parityText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  parityTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  labStrip: { gap: spacing.sm, paddingVertical: 2 },
  labChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  labChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  labChipName: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  labChipMeta: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  labChipTextSelected: { color: colors.textOnPrimary },
  actionSection: {
    gap: spacing.sm,
  },
  actionGrid: { flexDirection: 'row', gap: spacing.sm },
  primaryActionTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  primaryActionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionTitle: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  primaryActionSub: { color: colors.primarySoft, fontFamily: fonts.regular, fontSize: 11 },
  secondaryActionTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  secondaryActionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionTitle: { color: colors.primaryDeep, fontFamily: fonts.bold, fontSize: 13 },
  secondaryActionSub: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 11 },
  primaryActionFull: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  primaryActionText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  memberCard: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 14 },
  memberCopy: { flex: 1, gap: 2 },
  memberName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  removeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
  },
  removeText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
  assignedBadge: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  assignedBadgeText: { color: colors.success, fontFamily: fonts.bold, fontSize: 12 },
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
  disabled: { opacity: 0.6 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  feedback: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
