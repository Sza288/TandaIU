import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuthSession } from '../auth/AuthSessionContext';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useEligiblePraktikans } from '../../hooks/useLaboratoryMembers';
import { createLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, spacing } from '../../theme';
import FormScaffold from '../crud/FormScaffold';

export default function MemberFormScreen() {
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const parity = profile?.role === 'asisten' ? profile.assistantSemesterParity : undefined;

  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );

  const [selectedLabId, setSelectedLabId] = useState('');
  const selectedLab = activeLaboratories.find((item) => item.id === selectedLabId)
    ?? activeLaboratories[0];

  const eligible = useEligiblePraktikans(
    parity ? { semesterParity: parity, laboratoryId: selectedLab?.id } : undefined,
  );

  const [search, setSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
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

  const canSubmit = Boolean(selectedLab && selectedUid) && !submitting;

  const handleSubmit = async () => {
    if (!selectedLab || !selectedUid) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await createLaboratoryMember({
        laboratoryId: selectedLab.id,
        uid: selectedUid,
        role: 'praktikan',
      });
      router.replace('/assistant/manage/laboratory-members' as Href);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal mendaftarkan praktikan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormScaffold
      title="Tambah Praktikan"
      eyebrow="Anggota Laboratorium"
      submitLabel="Daftarkan Praktikan"
      onSubmit={() => {
        void handleSubmit();
      }}
      submitting={submitting}
      submitDisabled={!canSubmit}
      formError={formError}
    >
      <View style={styles.note}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.primaryDark} />
        <Text style={styles.noteText}>
          {parity
            ? `Hanya praktikan semester ${parity} yang belum terdaftar di laboratorium terpilih.`
            : 'Penugasan semester akun ini belum dikonfigurasi admin.'}
        </Text>
      </View>

      <Text style={styles.sectionTitle}>Pilih laboratorium</Text>
      {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
      {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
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
                setSelectedUid('');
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

      <Text style={styles.sectionTitle}>Pilih praktikan</Text>
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={19} color={colors.primary} />
        <TextInput
          accessibilityLabel="Cari praktikan"
          value={search}
          onChangeText={setSearch}
          placeholder="Cari nama atau NIM"
          placeholderTextColor={colors.textMuted}
          style={styles.searchInput}
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
            <Ionicons name="close-circle" size={19} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {eligible.loading ? <ActivityIndicator color={colors.primary} /> : null}
      {eligible.error ? <Text style={styles.error}>{eligible.error}</Text> : null}
      {!eligible.loading && !eligible.error && eligible.data.length === 0 ? (
        <Text style={styles.muted}>
          Tidak ada praktikan semester {parity ?? '—'} yang tersedia untuk laboratorium ini.
        </Text>
      ) : null}
      {!eligible.loading && !eligible.error && eligible.data.length > 0
        && visibleStudents.length === 0 ? (
          <Text style={styles.muted}>Tidak ada praktikan yang cocok dengan pencarian ini.</Text>
        ) : null}
      {!eligible.loading ? visibleStudents.map((student) => {
        const selected = student.uid === selectedUid;
        return (
          <Pressable
            key={student.uid}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => setSelectedUid(student.uid)}
            style={[styles.studentRow, selected && styles.studentRowSelected]}
          >
            <Ionicons
              name={selected ? 'radio-button-on' : 'radio-button-off'}
              size={20}
              color={colors.primary}
            />
            <View style={styles.studentCopy}>
              <Text style={styles.studentName}>{student.name}</Text>
              <Text style={styles.muted}>
                NIM {student.studentCode} · Semester {student.semester}
              </Text>
            </View>
          </Pressable>
        );
      }) : null}
    </FormScaffold>
  );
}

const styles = StyleSheet.create({
  note: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.md, backgroundColor: colors.primarySofter, borderRadius: radius.md,
  },
  noteText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  labList: { gap: spacing.sm },
  labOption: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.md, gap: 3 },
  labOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  labName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  labMeta: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  selectedText: { color: colors.primaryDark },
  searchBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  studentRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  studentRowSelected: { backgroundColor: colors.primarySofter, borderRadius: radius.sm },
  studentCopy: { flex: 1, gap: 3 },
  studentName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
