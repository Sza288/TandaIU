import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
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
import { useAuthSession } from '../auth/AuthSessionContext';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useEligiblePraktikans, useLaboratoryMembers } from '../../hooks/useLaboratoryMembers';
import { transferLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, spacing } from '../../theme';

export default function TransferScreen() {
  const router = useRouter();
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const parity = profile?.role === 'asisten' ? profile.assistantSemesterParity : undefined;

  const laboratories = useLaboratories();
  const activeLaboratories = useMemo(
    () => laboratories.data.filter((item) => item.isActive !== false),
    [laboratories.data],
  );

  const [fromLabId, setFromLabId] = useState('');
  const [toLabId, setToLabId] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fromLab = activeLaboratories.find((item) => item.id === fromLabId)
    ?? activeLaboratories[0];
  const targetLabs = activeLaboratories.filter((item) => item.id !== fromLab?.id);

  const members = useLaboratoryMembers(
    fromLab ? { laboratoryId: fromLab.id, role: 'praktikan' } : undefined,
  );
  const directory = useEligiblePraktikans(parity ? { semesterParity: parity } : undefined);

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

  const selectedIdentity = directoryByName.get(selectedUid);
  const toLab = targetLabs.find((item) => item.id === toLabId) ?? targetLabs[0];
  const canSubmit = Boolean(fromLab && toLab && selectedUid) && !submitting;

  const handleSubmit = async () => {
    if (!fromLab || !toLab || !selectedUid) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await transferLaboratoryMember({
        uid: selectedUid,
        fromLaboratoryId: fromLab.id,
        toLaboratoryId: toLab.id,
        role: 'praktikan',
      });
      setFeedback('Anggota berhasil dipindahkan.');
      setSelectedUid('');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Gagal memindahkan anggota.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Anggota Laboratorium"
        title="Transfer Praktikan"
        onBack={() => router.back()}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Laboratorium asal</Text>
        <View style={styles.labList}>
          {activeLaboratories.map((item) => {
            const selected = item.id === fromLab?.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setFromLabId(item.id);
                  setSelectedUid('');
                }}
                style={[styles.labOption, selected && styles.labOptionSelected]}
              >
                <Text style={[styles.labName, selected && styles.selectedText]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>Pilih praktikan</Text>
        {members.loading ? <ActivityIndicator color={colors.primary} /> : null}
        {members.error ? <Text style={styles.error}>{members.error}</Text> : null}
        {!members.loading && !members.error && activeMembers.length === 0 ? (
          <Text style={styles.muted}>Belum ada praktikan di laboratorium asal.</Text>
        ) : null}
        {!members.loading ? activeMembers.map((member) => {
          const identity = directoryByName.get(member.uid);
          const selected = member.uid === selectedUid;
          return (
            <Pressable
              key={member.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setSelectedUid(member.uid)}
              style={[styles.memberRow, selected && styles.memberRowSelected]}
            >
              <Ionicons
                name={selected ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={colors.primary}
              />
              <View style={styles.memberCopy}>
                <Text style={styles.memberName}>{identity?.name ?? member.uid}</Text>
                <Text style={styles.muted}>
                  {identity ? `NIM ${identity.studentCode}` : `UID ${member.uid}`}
                </Text>
              </View>
            </Pressable>
          );
        }) : null}

        <Text style={styles.sectionTitle}>Laboratorium tujuan</Text>
        <View style={styles.labList}>
          {targetLabs.map((item) => {
            const selected = item.id === toLab?.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setToLabId(item.id)}
                style={[styles.labOption, selected && styles.labOptionSelected]}
              >
                <Text style={[styles.labName, selected && styles.selectedText]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>

        {selectedIdentity && toLab ? (
          <View style={styles.summary}>
            <Text style={styles.summaryText}>
              Pindahkan {selectedIdentity.name} dari {fromLab?.name} ke {toLab.name}.
            </Text>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={() => {
            void handleSubmit();
          }}
          style={({ pressed }) => [
            styles.submitButton,
            !canSubmit ? styles.disabled : null,
            pressed && canSubmit ? styles.pressed : null,
          ]}
        >
          {submitting ? (
            <ActivityIndicator color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.submitText}>Pindahkan Praktikan</Text>
          )}
        </Pressable>
        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  labList: { gap: spacing.sm },
  labOption: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.md },
  labOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  labName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  selectedText: { color: colors.primaryDark },
  memberRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  memberRowSelected: { backgroundColor: colors.primarySofter, borderRadius: radius.sm },
  memberCopy: { flex: 1, gap: 3 },
  memberName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  summary: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  summaryText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 18 },
  submitButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.85 },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  feedback: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
