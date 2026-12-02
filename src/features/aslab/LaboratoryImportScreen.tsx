import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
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
import { confirmAction, goBackOr } from '../crud/crud.utils';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useAslabLaboratories } from '../../hooks/useAslabLaboratories';
import { useAuthSession } from '../auth/AuthSessionContext';
import { addLaboratoryCourse, createLaboratory } from '../../services/laboratoryService';
import { getCallableErrorMessage } from '../../services/aslabService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { LaboratoryInput } from '../../types/praktikum';
import {
  createLaboratoryXlsxTemplate,
  LABORATORY_CSV_TEMPLATE,
  MAX_LABORATORY_IMPORT_BYTES,
  MAX_LABORATORY_IMPORT_ROWS,
  parseLaboratoryCsv,
  parseLaboratoryXlsx,
  validateLaboratoryImportRow,
  type LaboratoryImportRow,
  type LaboratoryImportStatus,
} from './laboratoryCsv';
import { saveLaboratoryImportRows } from './laboratoryImport';

const STATUS_LABELS: Record<LaboratoryImportStatus, string> = {
  pending: 'Menunggu',
  valid: 'Valid',
  invalid: 'Perlu diperbaiki',
  accepted: 'Diterima',
  rejected: 'Ditolak',
};

async function downloadTemplate(format: 'csv' | 'xlsx', courseId: string) {
  const isExcel = format === 'xlsx';
  const filename = isExcel ? 'template-laboratorium.xlsx' : 'template-laboratorium.csv';
  const content = isExcel ? createLaboratoryXlsxTemplate(courseId) : LABORATORY_CSV_TEMPLATE;
  const mimeType = isExcel
    ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : 'text/csv;charset=utf-8';
  if (Platform.OS === 'web') {
    const blobContent = typeof content === 'string'
      ? content
      : Uint8Array.from(content).buffer;
    const url = URL.createObjectURL(new Blob([blobContent], { type: mimeType }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }
  const file = new File(Paths.cache, filename);
  await file.write(content);
  if (!await Sharing.isAvailableAsync()) {
    throw new Error('Fitur berbagi file tidak tersedia pada perangkat ini.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType,
    dialogTitle: `Simpan ${isExcel ? 'template Excel' : 'template CSV'}`,
    ...(isExcel ? {} : { UTI: 'public.comma-separated-values-text' }),
  });
}

export default function LaboratoryImportScreen() {
  const router = useRouter();
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const laboratories = useAslabLaboratories(profile?.role === 'aslab' ? profile.uid : null);
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);
  const [courseId, setCourseId] = useState('');
  const [rows, setRows] = useState<LaboratoryImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revalidateRows = (items: LaboratoryImportRow[]) => items.map((row) => {
    if (row.status === 'rejected' || row.saved) return row;
    return validateLaboratoryImportRow(row, laboratories.data, courseId, items);
  });

  const pickFile = async () => {
    if (!courseId) {
      setError('Pilih mata kuliah untuk konteks impor terlebih dahulu.');
      return;
    }
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv',
          'text/comma-separated-values',
          'application/csv',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ],
        copyToCacheDirectory: true,
        multiple: false,
        base64: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const extension = asset.name.split('.').at(-1)?.toLocaleLowerCase('id-ID');
      if (extension !== 'csv' && extension !== 'xlsx') throw new Error('Pilih berkas .csv atau .xlsx.');
      const file = asset.file ?? new File(asset.uri);
      const size = asset.size ?? file.size;
      if (size > MAX_LABORATORY_IMPORT_BYTES) {
        throw new Error('Ukuran file CSV/Excel maksimal 1 MB.');
      }
      const parsed = extension === 'csv'
        ? parseLaboratoryCsv(await file.text(), laboratories.data, courseId)
        : parseLaboratoryXlsx(await file.arrayBuffer(), laboratories.data, courseId);
      if (parsed.length > MAX_LABORATORY_IMPORT_ROWS) {
        throw new Error(`Maksimal ${MAX_LABORATORY_IMPORT_ROWS} baris laboratorium per file.`);
      }
      setRows(parsed);
    } catch (cause) {
      setError(getCallableErrorMessage(cause));
    }
  };

  const editRow = (id: string, field: keyof Pick<
    LaboratoryImportRow,
    'name' | 'floor' | 'latitude' | 'longitude' | 'radius' | 'gracePeriodMinutes'
  >, value: string) => {
    setRows((current) => revalidateRows(current.map((row) => row.id === id
      ? { ...row, [field]: value, status: 'pending', operation: null, saved: false }
      : row)));
  };

  const saveAccepted = async () => {
    const acceptedRows = rows.filter((row) => row.status === 'accepted' && !row.saved);
    if (!courseId || acceptedRows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await saveLaboratoryImportRows(acceptedRows, async (row) => {
        if (row.operation === 'link' && row.existingLaboratoryId) {
          await addLaboratoryCourse(row.existingLaboratoryId, courseId);
        } else {
          const input: LaboratoryInput = {
            name: row.name.trim(),
            lantai: Number(row.floor),
            latitude: Number(row.latitude),
            longitude: Number(row.longitude),
            radius: Number(row.radius),
            gracePeriodMinutes: Number(row.gracePeriodMinutes),
            courseIds: [courseId],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await createLaboratory(input);
        }
      }, (savedRow, result) => {
        setRows((current) => current.map((row) => row.id !== savedRow.id
          ? row
          : result.saved
            ? { ...row, saved: true, error: undefined }
            : { ...row, saved: false, error: getCallableErrorMessage(result.error) }));
      });
    } finally {
      setBusy(false);
    }
  };

  const acceptedCount = rows.filter((row) => row.status === 'accepted' && !row.saved).length;
  const courseName = courseCatalog.data.find((course) => course.id === courseId)?.name ?? '';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Laboratorium"
        title="Impor CSV / Excel"
        onBack={() => goBackOr(router, '/aslab/laboratories')}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sectionTitle}>Pilih mata kuliah konteks</Text>
          {courseCatalog.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {courseCatalog.error ? <Text style={styles.error}>{courseCatalog.error}</Text> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.courseRow}>
            {courseCatalog.data.map((course) => (
              <Pressable
                key={course.id}
                accessibilityRole="button"
                accessibilityState={{ selected: courseId === course.id }}
                onPress={() => {
                  setCourseId(course.id);
                  setRows([]);
                  setError(null);
                }}
                style={[styles.courseChip, courseId === course.id && styles.courseChipSelected]}
              >
                <Text style={[styles.courseText, courseId === course.id && styles.courseTextSelected]}>
                  {course.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {!courseCatalog.loading && !courseCatalog.error && courseCatalog.data.length === 0 ? (
            <Text style={styles.error}>Katalog mata kuliah belum tersedia.</Text>
          ) : null}

          <View style={styles.note}>
            <Text style={styles.noteText}>
              CSV/Excel columns: name, floor, latitude, longitude, radius, gracePeriodMinutes.
              courseId dicatat sebagai konteks upload dari pilihan di atas; relasi lama tidak ditimpa.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={busy || !courseId || Boolean(courseCatalog.error)}
            onPress={() => {
              setError(null);
              void downloadTemplate('csv', courseId).catch((cause: unknown) =>
                setError(getCallableErrorMessage(cause)));
            }}
            style={styles.secondaryButton}
          >
            <Ionicons name="download-outline" size={18} color={colors.primaryDark} />
            <Text style={styles.secondaryText}>Unduh template CSV</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || !courseId || Boolean(courseCatalog.error)}
            onPress={() => {
              setError(null);
              void downloadTemplate('xlsx', courseId).catch((cause: unknown) =>
                setError(getCallableErrorMessage(cause)));
            }}
            style={styles.secondaryButton}
          >
            <Ionicons name="download-outline" size={18} color={colors.primaryDark} />
            <Text style={styles.secondaryText}>Unduh template Excel</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || laboratories.loading || courseCatalog.loading || !courseId || Boolean(courseCatalog.error)}
            onPress={() => void pickFile()}
            style={[styles.primaryButton, (!courseId || laboratories.loading) && styles.disabled]}
          >
            <Ionicons name="cloud-upload-outline" size={18} color={colors.textOnPrimary} />
            <Text style={styles.primaryText}>Pilih file CSV atau Excel</Text>
          </Pressable>

          {laboratories.loading ? <ActivityIndicator color={colors.primary} /> : null}
          {laboratories.error ? <Text style={styles.error}>{laboratories.error}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          {rows.length > 0 ? (
            <>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewCopy}>
                  <Text style={styles.sectionTitle}>Review {rows.length} baris</Text>
                  <Text style={styles.muted}>Mata kuliah: {courseName}</Text>
                </View>
              </View>
              {rows.map((row) => (
                <ImportRowCard
                  key={row.id}
                  row={row}
                  busy={busy}
                  onEdit={(field, value) => editRow(row.id, field, value)}
                  onAccept={() => setRows((current) => current.map((item) =>
                    item.id === row.id && item.status === 'valid'
                      ? { ...item, status: 'accepted' }
                      : item))}
                  onReject={() => setRows((current) => current.map((item) =>
                    item.id === row.id ? { ...item, status: 'rejected', saved: false } : item))}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                disabled={busy || acceptedCount === 0}
                onPress={() => confirmAction({
                  title: 'Simpan baris yang diterima?',
                  message: `${acceptedCount} laboratorium untuk ${courseName} akan diproses satu per satu.`,
                  confirmLabel: 'Simpan',
                  destructive: false,
                  onConfirm: () => {
                    void saveAccepted();
                  },
                })}
                style={[styles.primaryButton, (busy || acceptedCount === 0) && styles.disabled]}
              >
                {busy ? <ActivityIndicator color={colors.textOnPrimary} /> : null}
                <Text style={styles.primaryText}>
                  {busy ? 'Menyimpan...' : `Simpan ${acceptedCount} baris diterima`}
                </Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ImportRowCard({
  row,
  busy,
  onEdit,
  onAccept,
  onReject,
}: {
  row: LaboratoryImportRow;
  busy: boolean;
  onEdit: (
    field: keyof Pick<LaboratoryImportRow, 'name' | 'floor' | 'latitude' | 'longitude' | 'radius' | 'gracePeriodMinutes'>,
    value: string,
  ) => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  const editable = !busy && !row.saved && row.status !== 'rejected';
  return (
    <View style={styles.rowCard}>
      <View style={styles.rowHeading}>
        <Text style={styles.cardTitle}>Baris {row.rowNumber}</Text>
        <Text style={[
          styles.status,
          row.status === 'invalid' ? styles.statusInvalid : null,
          row.status === 'accepted' || row.status === 'valid' ? styles.statusOkay : null,
          row.status === 'rejected' ? styles.statusRejected : null,
        ]}>
          {row.saved ? 'Tersimpan' : STATUS_LABELS[row.status]}
        </Text>
      </View>
      <TextInput
        accessibilityLabel={`Nama laboratorium baris ${row.rowNumber}`}
        value={row.name}
        onChangeText={(value) => onEdit('name', value)}
        editable={editable}
        placeholder="Nama laboratorium"
        style={styles.nameInput}
      />
      <View style={styles.inputGrid}>
        <ImportField label="Lantai" value={row.floor} onChange={(value) => onEdit('floor', value)} editable={editable} />
        <ImportField label="Latitude" value={row.latitude} onChange={(value) => onEdit('latitude', value)} editable={editable} />
        <ImportField label="Longitude" value={row.longitude} onChange={(value) => onEdit('longitude', value)} editable={editable} />
        <ImportField label="Radius (m)" value={row.radius} onChange={(value) => onEdit('radius', value)} editable={editable} />
        <ImportField label="Grace (menit)" value={row.gracePeriodMinutes} onChange={(value) => onEdit('gracePeriodMinutes', value)} editable={editable} />
      </View>
      {row.error ? <Text style={styles.error}>{row.error}</Text> : null}
      {row.operation === 'link' ? <Text style={styles.muted}>Akan menghubungkan mata kuliah ke lab yang sudah ada.</Text> : null}
      {row.status !== 'rejected' && !row.saved ? (
        <View style={styles.rowActions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy || row.status !== 'valid'}
            onPress={onAccept}
            style={[styles.rowButton, row.status !== 'valid' && styles.disabled]}
          >
            <Text style={styles.rowButtonText}>Terima</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={onReject} style={styles.rejectButton}>
            <Text style={styles.rejectText}>Tolak</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function ImportField({
  label,
  value,
  onChange,
  editable,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        editable={editable}
        keyboardType="numbers-and-punctuation"
        style={styles.fieldInput}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  sectionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  courseRow: { gap: spacing.sm },
  courseChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  courseChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  courseText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  courseTextSelected: { color: colors.textOnPrimary },
  note: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  noteText: { color: colors.primaryDark, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.primary },
  primaryText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  secondaryButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primarySofter },
  secondaryText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  disabled: { opacity: 0.55 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 18 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  reviewCopy: { flex: 1, gap: spacing.xs },
  rowCard: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  rowHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  status: { overflow: 'hidden', borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 3, color: colors.textSecondary, backgroundColor: colors.neutralBg, fontFamily: fonts.bold, fontSize: 12 },
  statusInvalid: { color: colors.danger, backgroundColor: colors.dangerBg },
  statusOkay: { color: colors.success, backgroundColor: colors.successBg },
  statusRejected: { color: colors.neutral, backgroundColor: colors.neutralBg },
  nameInput: { minHeight: 42, borderBottomWidth: 1, borderColor: colors.border, color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
  inputGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { width: '31%', minWidth: 82, gap: 3 },
  fieldLabel: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  fieldInput: { minHeight: 38, paddingHorizontal: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, color: colors.text, fontFamily: fonts.regular, fontSize: 13 },
  rowActions: { flexDirection: 'row', gap: spacing.sm },
  rowButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.primarySofter },
  rowButtonText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  rejectButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.dangerBg },
  rejectText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 12 },
});
