import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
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
import { useEligiblePraktikans } from '../../hooks/useLaboratoryMembers';
import { createLaboratoryMember } from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import { goBackOr } from '../crud/crud.utils';
import {
  buildPraktikanTemplateCsv,
  findDuplicateKeys,
  parsePraktikanCsv,
  type ImportedPraktikanRow,
} from './importTemplates';

type Step = 1 | 2 | 3 | 4;

type ImportResult = {
  created: number;
  failed: { line: number; reason: string }[];
};

export default function BulkImportScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const router = useRouter();
  const modeRaw = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const mode = modeRaw === 'asprak' ? 'asprak' : 'praktikan';

  const [parity, setParity] = useState<AcademicTerm>(ACTIVE_ACADEMIC_TERM);

  const directory = useEligiblePraktikans({ semesterParity: parity });

  const [step, setStep] = useState<Step>(1);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ImportedPraktikanRow[]>([]);
  const [rejectedLines, setRejectedLines] = useState<Set<number>>(() => new Set());
  const [result, setResult] = useState<ImportResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const templateCsv = buildPraktikanTemplateCsv();
  const isAsprak = mode === 'asprak';

  const uidByStudentCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const student of directory.data) {
      map.set(student.studentCode, student.uid);
    }
    return map;
  }, [directory.data]);

  const duplicateKeys = useMemo(
    () => findDuplicateKeys(rows.map((row) => row.data.studentCode)),
    [rows],
  );

  const validRows = rows.filter((row) => !row.error);
  const acceptedRows = validRows.filter(
    (row) => !duplicateKeys.has(row.data.studentCode) && !rejectedLines.has(row.line),
  );

  const handleParse = () => {
    setRows(parsePraktikanCsv(text));
    setRejectedLines(new Set());
    setResult(null);
    setStep(2);
  };

  const toggleAccept = (line: number) => {
    setRejectedLines((current) => {
      const next = new Set(current);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (isAsprak || acceptedRows.length === 0) return;
    setSubmitting(true);

    const failed: ImportResult['failed'] = [];
    let created = 0;

    for (const row of acceptedRows) {
      const uid = uidByStudentCode.get(row.data.studentCode);
      if (!uid) {
        failed.push({ line: row.line, reason: 'NIM tidak ditemukan di direktori mahasiswa.' });
        continue;
      }
      try {
        await createLaboratoryMember({
          laboratoryId: row.data.laboratoryId,
          uid,
          role: 'praktikan',
        });
        created += 1;
      } catch (error) {
        failed.push({
          line: row.line,
          reason: error instanceof Error ? error.message : 'Gagal disimpan.',
        });
      }
    }

    setResult({ created, failed });
    setSubmitting(false);
    setStep(4);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Manajemen Laboratorium"
        title="Impor Praktikan"
        onBack={() => goBackOr(router, '/aslab' as Href)}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!isAsprak ? (
          <View style={styles.parityBlock}>
            <Text style={styles.parityLabel}>Semester praktikan</Text>
            <View style={styles.parityRow}>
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
                    <Text style={[styles.parityChipText, active && styles.parityChipTextActive]}>
                      {item === 'ganjil' ? 'Ganjil' : 'Genap'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {isAsprak ? (
          <View style={styles.warning}>
            <Ionicons name="construct-outline" size={18} color={colors.warning} />
            <Text style={styles.warningText}>
              Impor Asprak memerlukan direktori akun Asprak yang belum tersedia. Modul ini
              akan diaktifkan setelah kontrak direktori Asprak disepakati.
            </Text>
          </View>
        ) : null}

        <View style={styles.steps}>
          {[1, 2, 3, 4].map((value) => (
            <View key={value} style={[styles.stepDot, step >= value ? styles.stepDotActive : null]}>
              <Text style={[styles.stepText, step >= value ? styles.stepTextActive : null]}>
                {value}
              </Text>
            </View>
          ))}
        </View>

        {step === 1 ? (
          <>
            <Text style={styles.sectionTitle}>Template CSV</Text>
            <Text style={styles.muted}>
              Salin baris contoh berikut, isi dengan data praktikan, lalu tempel di kolom bawah.
              Baris header boleh disertakan.
            </Text>
            <View style={styles.templateBox}>
              <Text style={styles.templateText}>{templateCsv}</Text>
            </View>

            <Text style={styles.sectionTitle}>Data yang diimpor</Text>
            <TextInput
              accessibilityLabel="Data CSV"
              value={text}
              onChangeText={setText}
              multiline
              numberOfLines={8}
              placeholder="studentCode,name,email,semester,laboratoryId"
              placeholderTextColor={colors.textMuted}
              style={styles.textArea}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!text.trim() || isAsprak}
              onPress={handleParse}
              style={({ pressed }) => [
                styles.primaryButton,
                (!text.trim() || isAsprak) ? styles.disabled : null,
                pressed && text.trim() && !isAsprak ? styles.pressed : null,
              ]}
            >
              <Text style={styles.primaryButtonText}>Lanjut ke review</Text>
            </Pressable>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={styles.sectionTitle}>Review baris ({rows.length})</Text>
            {rows.length === 0 ? (
              <Text style={styles.muted}>Tidak ada baris yang terbaca.</Text>
            ) : null}
            {rows.map((row) => {
              const duplicate = duplicateKeys.has(row.data.studentCode);
              const rejected = rejectedLines.has(row.line);
              const accepted = !row.error && !duplicate && !rejected;
              return (
                <View key={row.line} style={styles.reviewRow}>
                  <View style={styles.reviewCopy}>
                    <Text style={styles.reviewTitle}>
                      Baris {row.line} · {row.data.name || 'Tanpa nama'}
                    </Text>
                    <Text style={styles.muted}>
                      NIM {row.data.studentCode || '—'} · {row.data.laboratoryId || '—'}
                    </Text>
                    {row.error ? <Text style={styles.errorText}>{row.error}</Text> : null}
                    {duplicate ? <Text style={styles.errorText}>Duplikat NIM pada baris lain.</Text> : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: accepted }}
                    disabled={Boolean(row.error) || duplicate}
                    onPress={() => toggleAccept(row.line)}
                    style={[
                      styles.acceptButton,
                      accepted ? styles.acceptButtonOn : styles.acceptButtonOff,
                      (Boolean(row.error) || duplicate) ? styles.disabled : null,
                    ]}
                  >
                    <Text style={accepted ? styles.acceptTextOn : styles.acceptTextOff}>
                      {accepted ? 'Diterima' : 'Ditolak'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
            <Pressable
              accessibilityRole="button"
              disabled={acceptedRows.length === 0 || isAsprak || submitting}
              onPress={() => setStep(3)}
              style={({ pressed }) => [
                styles.primaryButton,
                (acceptedRows.length === 0 || isAsprak || submitting) ? styles.disabled : null,
                pressed && acceptedRows.length > 0 && !isAsprak && !submitting ? styles.pressed : null,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                Lanjut ({acceptedRows.length} baris diterima)
              </Text>
            </Pressable>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <Text style={styles.sectionTitle}>Konfirmasi</Text>
            <Text style={styles.muted}>
              {acceptedRows.length} praktikan akan didaftarkan sebagai anggota laboratorium
              masing-masing. Baris yang ditolak tidak akan disimpan.
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={() => {
                void handleSubmit();
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                submitting ? styles.disabled : null,
                pressed && !submitting ? styles.pressed : null,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.textOnPrimary} />
              ) : (
                <Text style={styles.primaryButtonText}>
                  Simpan {acceptedRows.length} praktikan
                </Text>
              )}
            </Pressable>
          </>
        ) : null}

        {step === 4 && result ? (
          <>
            <Text style={styles.sectionTitle}>Hasil impor</Text>
            <View style={styles.resultSummary}>
              <Ionicons name="checkmark-circle" size={22} color={colors.success} />
              <Text style={styles.resultText}>{result.created} praktikan berhasil disimpan.</Text>
            </View>
            {result.failed.length > 0 ? (
              <View style={styles.resultFailed}>
                {result.failed.map((item) => (
                  <Text key={item.line} style={styles.errorText}>
                    Baris {item.line}: {item.reason}
                  </Text>
                ))}
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Selesai</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  parityBlock: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.primarySofter, borderRadius: radius.md },
  parityLabel: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  parityRow: { flexDirection: 'row', gap: spacing.sm },
  parityChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  parityChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  parityChipText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  parityChipTextActive: { color: colors.primaryDark },
  warning: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.md, backgroundColor: colors.warningBg, borderRadius: radius.md,
  },
  warningText: { flex: 1, color: colors.warning, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 18 },
  steps: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center' },
  stepDot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  stepDotActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  stepTextActive: { color: colors.textOnPrimary },
  sectionTitle: { marginTop: spacing.sm, color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  templateBox: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  templateText: { color: colors.text, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20 },
  textArea: { minHeight: 160, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, color: colors.text, fontFamily: fonts.regular, fontSize: 14, textAlignVertical: 'top' },
  reviewRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  reviewCopy: { flex: 1, gap: 3 },
  reviewTitle: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  acceptButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1 },
  acceptButtonOn: { backgroundColor: colors.successBg, borderColor: colors.successBg },
  acceptButtonOff: { backgroundColor: colors.surface, borderColor: colors.borderStrong },
  acceptTextOn: { color: colors.success, fontFamily: fonts.bold, fontSize: 12 },
  acceptTextOff: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  disabled: { opacity: 0.55 },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary },
  pressed: { opacity: 0.85 },
  primaryButtonText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  resultSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  resultText: { color: colors.success, fontFamily: fonts.bold, fontSize: 14 },
  resultFailed: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.dangerBg },
  errorText: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 17 },
});
