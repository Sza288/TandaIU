import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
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
import { ACTIVE_ACADEMIC_TERM } from '../../config/academicTerm';
import { useClasses } from '../../hooks/useClasses';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useEligibleAspraks, useEligiblePraktikans } from '../../hooks/useLaboratoryMembers';
import {
  createAsprakAssignment,
  createLaboratoryMember,
} from '../../services/laboratoryMembershipService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { AcademicTerm } from '../../types';
import { goBackOr } from '../crud/crud.utils';
import {
  buildAsprakTemplateCsv,
  buildPraktikanTemplateCsv,
  createAsprakXlsxTemplate,
  createPraktikanXlsxTemplate,
  findDuplicateKeys,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  parseAsprakCsv,
  parseAsprakXlsx,
  parsePraktikanCsv,
  parsePraktikanXlsx,
  validateAsprakImportData,
  validatePraktikanImportData,
  type ImportedAsprakRow,
  type ImportedPraktikanRow,
} from './importTemplates';

type Step = 1 | 2 | 3 | 4;

type ImportResult = {
  created: number;
  failed: { line: number; reason: string }[];
};

const STEP_LABELS: { value: Step; label: string }[] = [
  { value: 1, label: 'Unggah' },
  { value: 2, label: 'Review' },
  { value: 3, label: 'Konfirmasi' },
  { value: 4, label: 'Hasil' },
];

async function downloadImportTemplate(mode: 'praktikan' | 'asprak', format: 'csv' | 'xlsx') {
  const isExcel = format === 'xlsx';
  const isAsprak = mode === 'asprak';
  const filename = isAsprak
    ? (isExcel ? 'template-asprak.xlsx' : 'template-asprak.csv')
    : (isExcel ? 'template-praktikan.xlsx' : 'template-praktikan.csv');
  const content = isAsprak
    ? (isExcel ? createAsprakXlsxTemplate() : buildAsprakTemplateCsv())
    : (isExcel ? createPraktikanXlsxTemplate() : buildPraktikanTemplateCsv());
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

export default function BulkImportScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const router = useRouter();
  const modeRaw = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const mode = modeRaw === 'asprak' ? 'asprak' : 'praktikan';

  const [parity, setParity] = useState<AcademicTerm>(ACTIVE_ACADEMIC_TERM);
  const directory = useEligiblePraktikans({ semesterParity: parity });
  const asprakDirectory = useEligibleAspraks();
  const laboratories = useLaboratories();
  const classes = useClasses();

  const [step, setStep] = useState<Step>(1);
  const [text, setText] = useState('');
  const [showManualCsv, setShowManualCsv] = useState(false);
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportedPraktikanRow[]>([]);
  const [asprakRows, setAsprakRows] = useState<ImportedAsprakRow[]>([]);
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [rejectedLines, setRejectedLines] = useState<Set<number>>(() => new Set());
  const [result, setResult] = useState<ImportResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const isAsprak = mode === 'asprak';

  const uidByStudentCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const student of directory.data) {
      map.set(student.studentCode, student.uid);
    }
    return map;
  }, [directory.data]);

  const uidByAsprakEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const asprak of asprakDirectory.data) {
      map.set(asprak.email.trim().toLowerCase(), asprak.uid);
    }
    return map;
  }, [asprakDirectory.data]);

  const activeLabs = useMemo(
    () => laboratories.data.filter((lab) => lab.isActive !== false),
    [laboratories.data],
  );

  const validClassIds = useMemo(
    () => new Set(classes.data.map((item) => item.id)),
    [classes.data],
  );

  const resolveActiveLabId = (rawValue: string): string | null => {
    const cleaned = rawValue.trim();
    if (!cleaned) return null;
    const lowered = cleaned.toLocaleLowerCase('id-ID');
    const matched = activeLabs.find(
      (lab) => lab.id.toLocaleLowerCase('id-ID') === lowered
        || lab.name.trim().toLocaleLowerCase('id-ID') === lowered,
    );
    return matched?.id ?? null;
  };

  const duplicateKeys = useMemo(
    () => (isAsprak
      ? findDuplicateKeys(asprakRows.map((row) => `${row.data.email.trim().toLowerCase()}::${row.data.laboratoryId.trim().toLowerCase()}`))
      : findDuplicateKeys(rows.map((row) => row.data.studentCode.trim()))),
    [asprakRows, isAsprak, rows],
  );

  const getRowBlockingError = (row: ImportedPraktikanRow): string | undefined => {
    if (row.error) return row.error;
    const code = row.data.studentCode.trim();
    if (duplicateKeys.has(code)) return 'Duplikat NIM pada baris lain.';
    if (!laboratories.loading && activeLabs.length > 0 && !resolveActiveLabId(row.data.laboratoryId)) {
      return 'ID atau nama laboratorium tidak ditemukan / nonaktif.';
    }
    if (!directory.loading && !uidByStudentCode.has(code)) {
      return `NIM tidak ditemukan di direktori semester ${parity}.`;
    }
    return undefined;
  };

  const getAsprakRowBlockingError = (row: ImportedAsprakRow): string | undefined => {
    if (row.error) return row.error;
    const key = `${row.data.email.trim().toLowerCase()}::${row.data.laboratoryId.trim().toLowerCase()}`;
    if (duplicateKeys.has(key)) return 'Duplikat email & laboratorium pada baris lain.';
    if (!laboratories.loading && activeLabs.length > 0 && !resolveActiveLabId(row.data.laboratoryId)) {
      return 'ID atau nama laboratorium tidak ditemukan / nonaktif.';
    }
    if (!classes.loading && validClassIds.size > 0 && !validClassIds.has(row.data.classId.trim())) {
      return 'ID kelas tidak ditemukan di daftar kelas yang tersedia.';
    }
    if (!asprakDirectory.loading && !uidByAsprakEmail.has(row.data.email.trim().toLowerCase())) {
      return 'Email tidak ditemukan di direktori asisten.';
    }
    return undefined;
  };

  const acceptedRows = rows.filter(
    (row) => !getRowBlockingError(row) && !rejectedLines.has(row.line),
  );
  const acceptedAsprakRows = asprakRows.filter(
    (row) => !getAsprakRowBlockingError(row) && !rejectedLines.has(row.line),
  );
  const totalParsedCount = isAsprak ? asprakRows.length : rows.length;
  const acceptedCount = isAsprak ? acceptedAsprakRows.length : acceptedRows.length;

  const handleDownloadTemplate = async (format: 'csv' | 'xlsx') => {
    setStatusError(null);
    setDownloadingFormat(format);
    try {
      await downloadImportTemplate(mode, format);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Gagal mengunduh template.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handlePickFile = async () => {
    setStatusError(null);
    setPicking(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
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
      if (picked.canceled) return;
      const asset = picked.assets[0];
      const extension = asset.name.split('.').at(-1)?.toLocaleLowerCase('id-ID');
      if (extension !== 'csv' && extension !== 'xlsx') {
        throw new Error('Pilih berkas .xlsx atau .csv.');
      }
      const file = asset.file ?? new File(asset.uri);
      const size = asset.size ?? file.size;
      if (size > MAX_IMPORT_BYTES) {
        throw new Error('Ukuran file Excel/CSV maksimal 1 MB.');
      }
      if (isAsprak) {
        const parsed = extension === 'csv'
          ? parseAsprakCsv(await file.text())
          : parseAsprakXlsx(await file.arrayBuffer());
        if (parsed.length === 0) throw new Error('File tidak berisi baris data asisten.');
        if (parsed.length > MAX_IMPORT_ROWS) {
          throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris asisten per file.`);
        }
        setAsprakRows(parsed);
        setRows([]);
      } else {
        const parsed = extension === 'csv'
          ? parsePraktikanCsv(await file.text())
          : parsePraktikanXlsx(await file.arrayBuffer());
        if (parsed.length === 0) throw new Error('File tidak berisi baris data praktikan.');
        if (parsed.length > MAX_IMPORT_ROWS) {
          throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris praktikan per file.`);
        }
        setRows(parsed);
        setAsprakRows([]);
      }
      setPickedFileName(asset.name);
      setRejectedLines(new Set());
      setEditingLine(null);
      setResult(null);
      setStep(2);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Gagal membaca file impor.');
    } finally {
      setPicking(false);
    }
  };

  const handleParseManual = () => {
    setStatusError(null);
    try {
      if (isAsprak) {
        setAsprakRows(parseAsprakCsv(text));
        setRows([]);
      } else {
        setRows(parsePraktikanCsv(text));
        setAsprakRows([]);
      }
      setPickedFileName('Input CSV manual');
      setRejectedLines(new Set());
      setEditingLine(null);
      setResult(null);
      setStep(2);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Gagal memproses teks CSV.');
    }
  };

  const updateAsprakRowField = (
    line: number,
    field: 'email' | 'name' | 'semesterParity' | 'laboratoryId' | 'classId',
    value: string,
  ) => {
    setAsprakRows((current) => current.map((row) => {
      if (row.line !== line) return row;
      const nextData = {
        ...row.data,
        [field]: field === 'semesterParity'
          ? (value.trim().toLowerCase() === 'genap' ? 'genap' : 'ganjil')
          : value,
      };
      const parityErr = field === 'semesterParity'
        && value.trim().toLowerCase() !== 'ganjil'
        && value.trim().toLowerCase() !== 'genap'
        ? 'semesterParity harus ganjil atau genap.'
        : undefined;
      return {
        ...row,
        data: nextData,
        error: parityErr ?? validateAsprakImportData(nextData),
      };
    }));
  };

  const updateRowField = (
    line: number,
    field: 'studentCode' | 'name' | 'email' | 'semester' | 'laboratoryId',
    value: string,
  ) => {
    setRows((current) => current.map((row) => {
      if (row.line !== line) return row;
      const nextData = {
        ...row.data,
        [field]: field === 'semester' ? Number(value) : value,
      };
      return {
        ...row,
        data: nextData,
        error: validatePraktikanImportData(nextData),
      };
    }));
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
    if (acceptedCount === 0) return;
    setSubmitting(true);

    const failed: ImportResult['failed'] = [];
    let created = 0;

    if (isAsprak) {
      for (const row of acceptedAsprakRows) {
        const uid = uidByAsprakEmail.get(row.data.email.trim().toLowerCase());
        if (!uid) {
          failed.push({ line: row.line, reason: 'Email tidak ditemukan di direktori asisten.' });
          continue;
        }
        const resolvedLabId = resolveActiveLabId(row.data.laboratoryId) ?? row.data.laboratoryId.trim();
        try {
          await createAsprakAssignment({
            laboratoryId: resolvedLabId,
            uid,
            classIds: [row.data.classId.trim()],
            scheduleIds: [],
          });
          created += 1;
        } catch (error) {
          failed.push({
            line: row.line,
            reason: error instanceof Error ? error.message : 'Gagal disimpan.',
          });
        }
      }
    } else {
      for (const row of acceptedRows) {
        const uid = uidByStudentCode.get(row.data.studentCode.trim());
        if (!uid) {
          failed.push({ line: row.line, reason: 'NIM tidak ditemukan di direktori mahasiswa.' });
          continue;
        }
        const resolvedLabId = resolveActiveLabId(row.data.laboratoryId) ?? row.data.laboratoryId.trim();
        try {
          await createLaboratoryMember({
            laboratoryId: resolvedLabId,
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
    }

    setResult({ created, failed });
    setSubmitting(false);
    setStep(4);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Distribusi Anggota"
        title={isAsprak ? 'Impor Asisten' : 'Impor Praktikan'}
        onBack={() => goBackOr(router, '/aslab/manage/laboratory-members' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!isAsprak ? (
            <View style={styles.parityCard}>
              <Text style={styles.parityLabel}>Semester direktori praktikan</Text>
              <View style={styles.segmented}>
                {(['ganjil', 'genap'] as const).map((item) => {
                  const active = item === parity;
                  return (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setParity(item)}
                      style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                    >
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                        Semester {item === 'ganjil' ? 'Ganjil' : 'Genap'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {isAsprak && !asprakDirectory.loading && asprakDirectory.data.length === 0 ? (
            <View style={styles.warning}>
              <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
              <Text style={styles.warningText}>
                Koleksi asprakDirectory belum berisi data. Jalankan migrasi akun asisten ke
                Firestore agar email dapat dipetakan ke UID.
              </Text>
            </View>
          ) : null}

          <View style={styles.stepper}>
            {STEP_LABELS.map((item) => {
              const active = step >= item.value;
              const current = step === item.value;
              return (
                <View key={item.value} style={styles.stepItem}>
                  <View style={[styles.stepDot, active && styles.stepDotActive]}>
                    <Text style={[styles.stepNumber, active && styles.stepNumberActive]}>
                      {item.value}
                    </Text>
                  </View>
                  <Text style={[styles.stepLabel, current && styles.stepLabelCurrent]}>
                    {item.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {statusError ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{statusError}</Text>
            </View>
          ) : null}

          {step === 1 ? (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>1. Unduh template</Text>
                <Text style={styles.muted}>
                  {isAsprak
                    ? 'Format kolom: email, name, semesterParity, laboratoryId, classId.'
                    : 'Format kolom: studentCode, name, email, semester, laboratoryId.'}
                </Text>
                <View style={styles.templateActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(downloadingFormat)}
                    onPress={() => {
                      void handleDownloadTemplate('xlsx');
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      styles.flexButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    {downloadingFormat === 'xlsx' ? (
                      <ActivityIndicator size="small" color={colors.primaryDark} />
                    ) : (
                      <Ionicons name="document-outline" size={18} color={colors.primaryDark} />
                    )}
                    <Text style={styles.secondaryButtonText}>Template Excel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(downloadingFormat)}
                    onPress={() => {
                      void handleDownloadTemplate('csv');
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      styles.flexButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    {downloadingFormat === 'csv' ? (
                      <ActivityIndicator size="small" color={colors.primaryDark} />
                    ) : (
                      <Ionicons name="download-outline" size={18} color={colors.primaryDark} />
                    )}
                    <Text style={styles.secondaryButtonText}>Template CSV</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>2. Unggah file Excel atau CSV</Text>
                <Text style={styles.muted}>
                  Pilih berkas .xlsx atau .csv (maksimal 1 MB, 200 baris) untuk ditinjau per baris.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={picking}
                  onPress={() => {
                    void handlePickFile();
                  }}
                  style={({ pressed }) => [
                    styles.uploadZone,
                    picking && styles.disabled,
                    pressed && !picking && styles.pressed,
                  ]}
                >
                  {picking ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <View style={styles.uploadIconWrap}>
                      <Ionicons name="cloud-upload-outline" size={26} color={colors.primary} />
                    </View>
                  )}
                  <Text style={styles.uploadTitle}>
                    {picking ? 'Membaca file...' : 'Pilih file .xlsx atau .csv'}
                  </Text>
                  <Text style={styles.muted}>Ketuk untuk membuka pengelola berkas</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => setShowManualCsv((prev) => !prev)}
                style={styles.toggleManual}
              >
                <Ionicons
                  name={showManualCsv ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={colors.primaryDark}
                />
                <Text style={styles.toggleManualText}>
                  {showManualCsv ? 'Sembunyikan input teks CSV' : 'Atau tempel teks CSV manual'}
                </Text>
              </Pressable>

              {showManualCsv ? (
                <View style={styles.card}>
                  <View style={styles.guideBox}>
                    <Text style={styles.guideTitle}>Panduan format CSV manual</Text>
                    <Text style={styles.guideText}>
                      Tulis 1 praktikan per baris dengan 5 kolom dipisah koma (header boleh disertakan):
                    </Text>
                    <Text style={styles.guideCode}>
                      {isAsprak
                        ? 'email,name,semesterParity,laboratoryId,classId'
                        : 'studentCode,name,email,semester,laboratoryId'}
                    </Text>
                    {isAsprak ? (
                      <>
                        <Text style={styles.guideBullet}>• email: Email akun asisten terdaftar di direktori</Text>
                        <Text style={styles.guideBullet}>• name: Nama lengkap asisten</Text>
                        <Text style={styles.guideBullet}>• semesterParity: ganjil atau genap</Text>
                        <Text style={styles.guideBullet}>• laboratoryId: ID atau nama laboratorium aktif</Text>
                        <Text style={styles.guideBullet}>• classId: ID kelas yang dikelola</Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.guideBullet}>• studentCode: NIM terdaftar di direktori</Text>
                        <Text style={styles.guideBullet}>• name: Nama lengkap praktikan</Text>
                        <Text style={styles.guideBullet}>• email: Format email valid (mis. nama@tandaiu.com)</Text>
                        <Text style={styles.guideBullet}>• semester: Bilangan bulat positif (mis. 3)</Text>
                        <Text style={styles.guideBullet}>• laboratoryId: ID atau nama laboratorium aktif tujuan</Text>
                      </>
                    )}
                    {activeLabs.length > 0 ? (
                      <Text style={styles.guideBullet}>
                        Lab aktif: {activeLabs.map((lab) => `${lab.name} (${lab.id})`).join(', ')}
                      </Text>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setText(isAsprak ? buildAsprakTemplateCsv() : buildPraktikanTemplateCsv())}
                      style={styles.fillExampleButton}
                    >
                      <Ionicons name="copy-outline" size={14} color={colors.primaryDark} />
                      <Text style={styles.fillExampleText}>Isi contoh template</Text>
                    </Pressable>
                  </View>
                  <TextInput
                    accessibilityLabel="Data CSV"
                    value={text}
                    onChangeText={setText}
                    multiline
                    numberOfLines={6}
                    placeholder={isAsprak
                      ? 'email,name,semesterParity,laboratoryId,classId'
                      : 'studentCode,name,email,semester,laboratoryId'}
                    placeholderTextColor={colors.textMuted}
                    style={styles.textArea}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={!text.trim()}
                    onPress={handleParseManual}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      !text.trim() && styles.disabled,
                      pressed && text.trim() && styles.pressed,
                    ]}
                  >
                    <Text style={styles.primaryButtonText}>Lanjut ke review</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : null}

          {step === 2 ? (
            <>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewHeaderCopy}>
                  <Text style={styles.sectionTitle}>Review baris ({totalParsedCount})</Text>
                  {pickedFileName ? <Text style={styles.muted}>{pickedFileName}</Text> : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setStep(1)}
                  style={styles.ghostChip}
                >
                  <Text style={styles.ghostChipText}>Ganti file</Text>
                </Pressable>
              </View>

              {totalParsedCount === 0 ? (
                <Text style={styles.muted}>Tidak ada baris yang terbaca.</Text>
              ) : null}

              {isAsprak ? asprakRows.map((row) => {
                const blockingError = getAsprakRowBlockingError(row);
                const rejected = rejectedLines.has(row.line);
                const accepted = !blockingError && !rejected;
                const isEditing = editingLine === row.line;

                return (
                  <View key={row.line} style={styles.reviewCard}>
                    <View style={styles.reviewTop}>
                      <View style={styles.reviewCopy}>
                        <Text style={styles.reviewTitle}>
                          Baris {row.line} · {row.data.name || 'Tanpa nama'}
                        </Text>
                        <Text style={styles.muted}>
                          {row.data.email || '—'} · Lab {row.data.laboratoryId || '—'} · Kelas {row.data.classId || '—'}
                        </Text>
                        {blockingError ? <Text style={styles.errorText}>{blockingError}</Text> : null}
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: accepted }}
                        disabled={Boolean(blockingError)}
                        onPress={() => toggleAccept(row.line)}
                        style={[
                          styles.acceptButton,
                          accepted ? styles.acceptButtonOn : styles.acceptButtonOff,
                          Boolean(blockingError) && styles.disabled,
                        ]}
                      >
                        <Text style={accepted ? styles.acceptTextOn : styles.acceptTextOff}>
                          {blockingError ? 'Tidak valid' : accepted ? 'Diterima' : 'Ditolak'}
                        </Text>
                      </Pressable>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setEditingLine(isEditing ? null : row.line)}
                      style={styles.editToggle}
                    >
                      <Ionicons
                        name={isEditing ? 'checkmark-outline' : 'create-outline'}
                        size={15}
                        color={colors.primaryDark}
                      />
                      <Text style={styles.editToggleText}>
                        {isEditing ? 'Selesai edit' : 'Edit baris'}
                      </Text>
                    </Pressable>

                    {isEditing ? (
                      <View style={styles.editGrid}>
                        <TextInput
                          value={row.data.email}
                          onChangeText={(value) => updateAsprakRowField(row.line, 'email', value)}
                          placeholder="Email asisten"
                          placeholderTextColor={colors.textMuted}
                          autoCapitalize="none"
                          style={styles.inlineInput}
                        />
                        <TextInput
                          value={row.data.name}
                          onChangeText={(value) => updateAsprakRowField(row.line, 'name', value)}
                          placeholder="Nama lengkap"
                          placeholderTextColor={colors.textMuted}
                          style={styles.inlineInput}
                        />
                        <View style={styles.inlineRow}>
                          <TextInput
                            value={row.data.semesterParity}
                            onChangeText={(value) => updateAsprakRowField(row.line, 'semesterParity', value)}
                            placeholder="ganjil / genap"
                            placeholderTextColor={colors.textMuted}
                            autoCapitalize="none"
                            style={[styles.inlineInput, styles.flex]}
                          />
                          <TextInput
                            value={row.data.laboratoryId}
                            onChangeText={(value) => updateAsprakRowField(row.line, 'laboratoryId', value)}
                            placeholder="ID / Nama Lab"
                            placeholderTextColor={colors.textMuted}
                            autoCapitalize="none"
                            style={[styles.inlineInput, styles.flex]}
                          />
                        </View>
                        <TextInput
                          value={row.data.classId}
                          onChangeText={(value) => updateAsprakRowField(row.line, 'classId', value)}
                          placeholder="ID Kelas"
                          placeholderTextColor={colors.textMuted}
                          autoCapitalize="none"
                          style={styles.inlineInput}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              }) : rows.map((row) => {
                const blockingError = getRowBlockingError(row);
                const rejected = rejectedLines.has(row.line);
                const accepted = !blockingError && !rejected;
                const isEditing = editingLine === row.line;

                return (
                  <View key={row.line} style={styles.reviewCard}>
                    <View style={styles.reviewTop}>
                      <View style={styles.reviewCopy}>
                        <Text style={styles.reviewTitle}>
                          Baris {row.line} · {row.data.name || 'Tanpa nama'}
                        </Text>
                        <Text style={styles.muted}>
                          NIM {row.data.studentCode || '—'} · Lab {row.data.laboratoryId || '—'} · Sem {Number.isFinite(row.data.semester) ? row.data.semester : '—'}
                        </Text>
                        {blockingError ? <Text style={styles.errorText}>{blockingError}</Text> : null}
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: accepted }}
                        disabled={Boolean(blockingError)}
                        onPress={() => toggleAccept(row.line)}
                        style={[
                          styles.acceptButton,
                          accepted ? styles.acceptButtonOn : styles.acceptButtonOff,
                          Boolean(blockingError) && styles.disabled,
                        ]}
                      >
                        <Text style={accepted ? styles.acceptTextOn : styles.acceptTextOff}>
                          {blockingError ? 'Tidak valid' : accepted ? 'Diterima' : 'Ditolak'}
                        </Text>
                      </Pressable>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setEditingLine(isEditing ? null : row.line)}
                      style={styles.editToggle}
                    >
                      <Ionicons
                        name={isEditing ? 'checkmark-outline' : 'create-outline'}
                        size={15}
                        color={colors.primaryDark}
                      />
                      <Text style={styles.editToggleText}>
                        {isEditing ? 'Selesai edit' : 'Edit baris'}
                      </Text>
                    </Pressable>

                    {isEditing ? (
                      <View style={styles.editGrid}>
                        <TextInput
                          value={row.data.studentCode}
                          onChangeText={(value) => updateRowField(row.line, 'studentCode', value)}
                          placeholder="NIM (studentCode)"
                          placeholderTextColor={colors.textMuted}
                          style={styles.inlineInput}
                        />
                        <TextInput
                          value={row.data.name}
                          onChangeText={(value) => updateRowField(row.line, 'name', value)}
                          placeholder="Nama lengkap"
                          placeholderTextColor={colors.textMuted}
                          style={styles.inlineInput}
                        />
                        <TextInput
                          value={row.data.email}
                          onChangeText={(value) => updateRowField(row.line, 'email', value)}
                          placeholder="Email"
                          placeholderTextColor={colors.textMuted}
                          autoCapitalize="none"
                          style={styles.inlineInput}
                        />
                        <View style={styles.inlineRow}>
                          <TextInput
                            value={Number.isFinite(row.data.semester) ? String(row.data.semester) : ''}
                            onChangeText={(value) => updateRowField(row.line, 'semester', value)}
                            placeholder="Semester"
                            placeholderTextColor={colors.textMuted}
                            keyboardType="number-pad"
                            style={[styles.inlineInput, styles.flex]}
                          />
                          <TextInput
                            value={row.data.laboratoryId}
                            onChangeText={(value) => updateRowField(row.line, 'laboratoryId', value)}
                            placeholder="ID Laboratorium"
                            placeholderTextColor={colors.textMuted}
                            autoCapitalize="none"
                            style={[styles.inlineInput, styles.flex]}
                          />
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}

              <Pressable
                accessibilityRole="button"
                disabled={acceptedCount === 0 || submitting}
                onPress={() => setStep(3)}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (acceptedCount === 0 || submitting) && styles.disabled,
                  pressed && acceptedCount > 0 && !submitting && styles.pressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  Lanjut ({acceptedCount} baris diterima)
                </Text>
              </Pressable>
            </>
          ) : null}

          {step === 3 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Konfirmasi penyimpanan</Text>
              <Text style={styles.muted}>
                {isAsprak
                  ? `${acceptedCount} penugasan asisten akan disimpan ke laboratorium dan kelas masing-masing.`
                  : `${acceptedCount} praktikan akan didaftarkan sebagai anggota laboratorium masing-masing. Baris yang ditolak tidak akan disimpan dan enrollment jadwal tidak diubah.`}
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => setStep(2)}
                  style={[styles.secondaryButton, styles.flexButton]}
                >
                  <Text style={styles.secondaryButtonText}>Kembali</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => {
                    void handleSubmit();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    styles.flexButton,
                    submitting && styles.disabled,
                    pressed && !submitting && styles.pressed,
                  ]}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.textOnPrimary} />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      Simpan ({acceptedCount})
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {step === 4 && result ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Hasil impor</Text>
              <View style={styles.resultSummary}>
                <Ionicons
                  name={result.created === 0
                    ? 'close-circle'
                    : result.failed.length > 0
                      ? 'alert-circle'
                      : 'checkmark-circle'}
                  size={26}
                  color={result.created === 0
                    ? colors.danger
                    : result.failed.length > 0
                      ? colors.warning
                      : colors.success}
                />
                <Text
                  style={[
                    styles.resultText,
                    result.created === 0 && styles.resultTextFailed,
                    result.created > 0 && result.failed.length > 0 && styles.resultTextPartial,
                  ]}
                >
                  {result.created === 0
                    ? `0 ${isAsprak ? 'asisten' : 'praktikan'} berhasil disimpan.`
                    : `${result.created} ${isAsprak ? 'asisten' : 'praktikan'} berhasil disimpan.`}
                </Text>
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
              <View style={styles.confirmActions}>
                {result.failed.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setStep(2)}
                    style={[styles.secondaryButton, styles.flexButton]}
                  >
                    <Text style={styles.secondaryButtonText}>Perbaiki baris</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.back()}
                  style={({ pressed }) => [styles.primaryButton, styles.flexButton, pressed && styles.pressed]}
                >
                  <Text style={styles.primaryButtonText}>Selesai</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  parityCard: {
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  parityLabel: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 13 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.warningBg,
    borderRadius: radius.lg,
  },
  warningText: { flex: 1, color: colors.warning, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  stepper: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
  },
  stepItem: { alignItems: 'center', gap: 4, flex: 1 },
  stepDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  stepDotActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepNumber: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  stepNumberActive: { color: colors.textOnPrimary },
  stepLabel: { color: colors.textMuted, fontFamily: fonts.semiBold, fontSize: 12 },
  stepLabelCurrent: { color: colors.primaryDark, fontFamily: fonts.bold },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  sectionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 18 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  templateActions: { flexDirection: 'row', gap: spacing.sm },
  flexButton: { flex: 1 },
  uploadZone: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  uploadIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  uploadTitle: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 15 },
  toggleManual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  toggleManualText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13 },
  guideBox: {
    gap: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  guideTitle: { color: colors.primaryDeep, fontFamily: fonts.bold, fontSize: 13 },
  guideText: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  guideCode: {
    marginVertical: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  guideBullet: { color: colors.text, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  fillExampleButton: {
    alignSelf: 'flex-start',
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  fillExampleText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  textArea: {
    minHeight: 130,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  reviewHeaderCopy: { flex: 1, gap: 2 },
  ghostChip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  ghostChipText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  reviewCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  reviewCopy: { flex: 1, gap: 3 },
  reviewTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  acceptButton: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  acceptButtonOn: { backgroundColor: colors.successBg, borderColor: colors.successBg },
  acceptButtonOff: { backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong },
  acceptTextOn: { color: colors.success, fontFamily: fonts.bold, fontSize: 12 },
  acceptTextOff: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  editToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  editToggleText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12 },
  editGrid: { gap: spacing.sm, paddingTop: spacing.xs },
  inlineRow: { flexDirection: 'row', gap: spacing.sm },
  inlineInput: {
    minHeight: 42,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  confirmActions: { flexDirection: 'row', gap: spacing.sm },
  primaryButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 15 },
  secondaryButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.primarySofter,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  resultSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  resultText: { flex: 1, color: colors.success, fontFamily: fonts.bold, fontSize: 15 },
  resultTextFailed: { color: colors.danger },
  resultTextPartial: { color: colors.warning },
  resultFailed: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.dangerBg },
  errorText: { flex: 1, color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 18 },
});
