import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useClasses } from '../../hooks/useClasses';
import { createAsprakAssignment } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, spacing } from '../../theme';
import { getCourseById } from '../../utils/academic';
import FormScaffold from '../crud/FormScaffold';
import { FormTextField } from '../crud/FormField';

export default function AsprakFormScreen() {
  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );
  const classes = useClasses();

  const [uid, setUid] = useState('');
  const [selectedLabId, setSelectedLabId] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedLab = activeLaboratories.find((item) => item.id === selectedLabId)
    ?? activeLaboratories[0];

  const toggleClass = (classId: string) => {
    setSelectedClassIds((current) => {
      const next = new Set(current);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  const canSubmit = Boolean(selectedLab && uid.trim() && selectedClassIds.size > 0) && !submitting;

  const handleSubmit = async () => {
    if (!selectedLab || !uid.trim() || selectedClassIds.size === 0) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await createAsprakAssignment({
        laboratoryId: selectedLab.id,
        uid: uid.trim(),
        classIds: Array.from(selectedClassIds),
        scheduleIds: [],
      });
      router.replace('/aslab/manage/laboratory-members' as Href);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal menugaskan Asprak.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormScaffold
      title="Tambah Asprak"
      eyebrow="Anggota Laboratorium"
      submitLabel="Simpan Penugasan"
      onSubmit={() => {
        void handleSubmit();
      }}
      submitting={submitting}
      submitDisabled={!canSubmit}
      formError={formError}
      backHref={'/aslab/manage/laboratory-members' as Href}
    >
      <View style={styles.note}>
        <Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} />
        <Text style={styles.noteText}>
          Masukkan UID akun Asprak. Penugasan ini hanya mengelola scope kerja Asprak, bukan
          pendaftaran praktikan.
        </Text>
      </View>

      <FormTextField
        label="UID akun Asprak"
        value={uid}
        onChangeText={setUid}
        placeholder="Contoh: UID dari akun Asprak"
      />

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
              onPress={() => setSelectedLabId(item.id)}
              style={[styles.labOption, selected && styles.labOptionSelected]}
            >
              <Text style={[styles.labName, selected && styles.selectedText]}>{item.name}</Text>
            </Pressable>
          );
        }) : null}
      </View>

      <Text style={styles.sectionTitle}>Pilih kelas yang dikelola</Text>
      {classes.loading ? <ActivityIndicator color={colors.primary} /> : null}
      {classes.error ? <Text style={styles.error}>{classes.error}</Text> : null}
      {!classes.loading && !classes.error && classes.data.length === 0 ? (
        <Text style={styles.muted}>Belum ada kelas yang ditugaskan ke akun ini.</Text>
      ) : null}
      {!classes.loading ? classes.data.map((item) => {
        const selected = selectedClassIds.has(item.id);
        return (
          <Pressable
            key={item.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            onPress={() => toggleClass(item.id)}
            style={[styles.classRow, selected && styles.classRowSelected]}
          >
            <Ionicons
              name={selected ? 'checkbox' : 'square-outline'}
              size={20}
              color={colors.primary}
            />
            <View style={styles.classCopy}>
              <Text style={styles.className}>
                {getCourseById(item.courseId)?.name ?? item.courseId}
              </Text>
              <Text style={styles.muted}>Kelas {item.className}</Text>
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
  noteText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 18 },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  labList: { gap: spacing.sm },
  labOption: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.md },
  labOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  labName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  selectedText: { color: colors.primaryDark },
  classRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  classRowSelected: { backgroundColor: colors.primarySofter, borderRadius: radius.sm },
  classCopy: { flex: 1, gap: 2 },
  className: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
