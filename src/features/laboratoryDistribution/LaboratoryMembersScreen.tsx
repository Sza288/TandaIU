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
  useEligiblePraktikans,
  useLaboratoryMembers,
} from '../../hooks/useLaboratoryMembers';
import { removeLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import { goBackOr } from '../crud/crud.utils';

type MemberView = 'praktikan' | 'asprak';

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
  const directory = useEligiblePraktikans({ semesterParity: parity });

  const [search, setSearch] = useState('');
  const [removingUid, setRemovingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const directoryByName = useMemo(() => {
    const map = new Map<string, { name: string; studentCode: string }>();
    for (const student of directory.data) {
      map.set(student.uid, { name: student.name, studentCode: student.studentCode });
    }
    return map;
  }, [directory.data]);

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
    if (!query) return activeMembers;
    return activeMembers.filter((member) => {
      const identity = directoryByName.get(member.uid);
      const haystack = `${identity?.name ?? ''} ${identity?.studentCode ?? ''} ${member.uid}`
        .toLocaleLowerCase('id-ID');
      return haystack.includes(query);
    });
  }, [activeMembers, directoryByName, search]);

  const visibleAssignments = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    if (!query) return activeAssignments;
    return activeAssignments.filter((assignment) =>
      assignment.uid.toLocaleLowerCase('id-ID').includes(query));
  }, [activeAssignments, search]);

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
        title="Anggota Laboratorium"
        onBack={() => goBackOr(router, '/aslab' as Href)}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.parityBlock}>
          <Text style={styles.parityLabel}>Semester praktikan</Text>
          <View style={styles.viewRow}>
            {(['ganjil', 'genap'] as const).map((item) => {
              const active = item === parity;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setParity(item)}
                  style={[styles.viewChip, active && styles.viewChipActive]}
                >
                  <Text style={[styles.viewChipText, active && styles.viewChipTextActive]}>
                    {item === 'ganjil' ? 'Ganjil' : 'Genap'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.viewRow}>
          {([
            { key: 'praktikan', label: 'Praktikan' },
            { key: 'asprak', label: 'Asprak' },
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
                style={[styles.viewChip, active && styles.viewChipActive]}
              >
                <Text style={[styles.viewChipText, active && styles.viewChipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>Pilih laboratorium</Text>
        {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
        {!laboratories.loading && !laboratories.error && activeLaboratories.length === 0 ? (
          <Text style={styles.muted}>Belum ada laboratorium aktif.</Text>
        ) : null}
        <View style={styles.labList}>
          {!laboratories.loading ? activeLaboratories.map((item) => {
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
                style={[styles.labOption, selected && styles.labOptionSelected]}
              >
                <Text style={[styles.labName, selected && styles.selectedText]}>{item.name}</Text>
                <Text style={[styles.labMeta, selected && styles.selectedText]}>
                  Lantai {item.lantai}
                </Text>
              </Pressable>
            );
          }) : null}
        </View>

        {selectedLab ? (
          <>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={19} color={colors.primary} />
              <TextInput
                accessibilityLabel="Cari anggota"
                value={search}
                onChangeText={setSearch}
                placeholder="Cari nama, NIM, atau UID"
                placeholderTextColor={colors.textMuted}
                style={styles.searchInput}
              />
              {search ? (
                <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
                  <Ionicons name="close-circle" size={19} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </View>

            {isPraktikan ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/aslab/manage/laboratory-member-form' as Href)}
                  style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
                >
                  <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />
                  <Text style={styles.addButtonText}>Tambah Praktikan</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/aslab/manage/laboratory-member-bulk' as Href)}
                  style={({ pressed }) => [styles.importButton, pressed && styles.pressed]}
                >
                  <Ionicons name="document-text-outline" size={18} color={colors.primaryDark} />
                  <Text style={styles.importButtonText}>Impor Praktikan</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/aslab/manage/laboratory-member-transfer' as Href)}
                  style={({ pressed }) => [styles.importButton, pressed && styles.pressed]}
                >
                  <Ionicons name="swap-horizontal-outline" size={18} color={colors.primaryDark} />
                  <Text style={styles.importButtonText}>Transfer Praktikan</Text>
                </Pressable>

                {members.loading ? <ActivityIndicator color={colors.primary} /> : null}
                {members.error ? <Text style={styles.error}>{members.error}</Text> : null}
                {!members.loading && !members.error && activeMembers.length === 0 ? (
                  <Text style={styles.muted}>
                    Belum ada praktikan yang terdaftar di laboratorium ini.
                  </Text>
                ) : null}
                {!members.loading && !members.error && activeMembers.length > 0
                  && visibleMembers.length === 0 ? (
                    <Text style={styles.muted}>Tidak ada anggota yang cocok dengan pencarian ini.</Text>
                  ) : null}
                {!members.loading ? visibleMembers.map((member) => {
                  const identity = directoryByName.get(member.uid);
                  return (
                    <View key={member.id} style={styles.memberRow}>
                      <View style={styles.memberCopy}>
                        <Text style={styles.memberName}>{identity?.name ?? member.uid}</Text>
                        <Text style={styles.muted}>
                          {identity ? `NIM ${identity.studentCode}` : `UID ${member.uid}`}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Keluarkan ${identity?.name ?? member.uid}`}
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
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/aslab/manage/laboratory-asprak-form' as Href)}
                  style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
                >
                  <Ionicons name="person-add-outline" size={18} color={colors.textOnPrimary} />
                  <Text style={styles.addButtonText}>Tambah Asprak</Text>
                </Pressable>

                {assignments.loading ? <ActivityIndicator color={colors.primary} /> : null}
                {assignments.error ? <Text style={styles.error}>{assignments.error}</Text> : null}
                {!assignments.loading && !assignments.error && activeAssignments.length === 0 ? (
                  <Text style={styles.muted}>
                    Belum ada Asprak yang ditugaskan di laboratorium ini.
                  </Text>
                ) : null}
                {!assignments.loading && !assignments.error && activeAssignments.length > 0
                  && visibleAssignments.length === 0 ? (
                    <Text style={styles.muted}>Tidak ada Asprak yang cocok dengan pencarian ini.</Text>
                  ) : null}
                {!assignments.loading ? visibleAssignments.map((assignment) => (
                  <View key={assignment.id} style={styles.memberRow}>
                    <View style={styles.memberCopy}>
                      <Text style={styles.memberName}>{assignment.uid}</Text>
                      <Text style={styles.muted}>
                        {assignment.classIds.length} kelas · {assignment.scheduleIds.length} jadwal
                      </Text>
                    </View>
                    <Text style={styles.selectLabel}>Ditugaskan</Text>
                  </View>
                )) : null}
              </>
            )}

            {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  parityBlock: {
    gap: spacing.sm,
    padding: spacing.md, backgroundColor: colors.primarySofter, borderRadius: radius.md,
  },
  parityLabel: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  viewRow: { flexDirection: 'row', gap: spacing.sm },
  viewChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  viewChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  viewChipText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  viewChipTextActive: { color: colors.primaryDark },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  labList: { gap: spacing.sm },
  labOption: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.md, gap: 3 },
  labOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  labName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  labMeta: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  selectedText: { color: colors.primaryDark },
  searchBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  addButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary },
  pressed: { opacity: 0.85 },
  addButtonText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  importButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySofter },
  importButtonText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  memberRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  memberCopy: { flex: 1, gap: 3 },
  memberName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  removeButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.dangerBg, backgroundColor: colors.dangerBg },
  disabled: { opacity: 0.6 },
  removeText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
  selectLabel: { color: colors.success, fontFamily: fonts.bold, fontSize: 12 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  feedback: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
