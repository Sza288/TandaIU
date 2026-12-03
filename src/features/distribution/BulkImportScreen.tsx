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
import { useClasses } from '../../hooks/useClasses';
import {
  useAsprakAssignments,
  useEligibleAspraks,
  useEligiblePraktikans,
} from '../../hooks/useDistribution';
import { useEnrollments } from '../../hooks/useEnrollments';
import {
  assignAsprakToClass,
  describeClassMembershipError,
  enrollPraktikanToClass,
} from '../../services/distributionService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { MAX_ASPRAK_PER_CLASS } from '../../types/praktikum';
import { getCourseById } from '../../utils/academic';
import { goBackOr } from '../crud/crud.utils';
import {
  buildAsprakTemplateCsv,
  buildPraktikanTemplateCsv,
  computeAsprakQuotaErrorsByLine,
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

async function downloadImportTemplate(
  mode: 'praktikan' | 'asprak',
  format: 'csv' | 'xlsx',
  sampleClassId?: string,
) {
  const isExcel = format === 'xlsx';
  const isAsprak = mode === 'asprak';
  const filename = isAsprak
    ? isExcel
      ? 'template-asprak-global.xlsx'
      : 'template-asprak-global.csv'
    : isExcel
      ? 'template-distribusi-praktikan.xlsx'
      : 'template-distribusi-praktikan.csv';
  const content = isAsprak
    ? isExcel
      ? createAsprakXlsxTemplate(sampleClassId)
      : buildAsprakTemplateCsv(sampleClassId)
    : isExcel
      ? createPraktikanXlsxTemplate()
      : buildPraktikanTemplateCsv();
  const mimeType = isExcel
    ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : 'text/csv;charset=utf-8';

  if (Platform.OS === 'web') {
    const blobContent =
      typeof content === 'string' ? content : Uint8Array.from(content).buffer;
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
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Fitur berbagi file tidak tersedia pada perangkat ini.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType,
    dialogTitle: `Simpan ${isExcel ? 'template Excel' : 'template CSV'}`,
    ...(isExcel ? {} : { UTI: 'public.comma-separated-values-text' }),
  });
}

export default function BulkImportScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[]; classId?: string | string[] }>();
  const router = useRouter();
  const modeRaw = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const initialClassId = (Array.isArray(params.classId) ? params.classId[0] : params.classId) ?? '';
  const mode = modeRaw === 'asprak' ? 'asprak' : 'praktikan';
  const isAsprak = mode === 'asprak';

  const classes = useClasses();
  const sortedClasses = useMemo(
    () =>
      [...classes.data].sort(
        (a, b) =>
          a.courseId.localeCompare(b.courseId) || a.className.localeCompare(b.className, 'id'),
      ),
    [classes.data],
  );

  const [selectedClassId, setSelectedClassId] = useState(initialClassId);
  const selectedClass =
    sortedClasses.find((item) => item.id === selectedClassId) ?? sortedClasses[0] ?? null;

  const classDirectory = useEligiblePraktikans(
    !isAsprak && selectedClass
      ? {
          courseId: selectedClass.courseId,
          semester: selectedClass.semester,
          semesterParity: selectedClass.semesterParity,
        }
      : undefined,
  );
  const classEnrollments = useEnrollments(
    !isAsprak && selectedClass ? { classId: selectedClass.id } : undefined,
  );
  const asprakDirectory = useEligibleAspraks();
  const allAsprakAssignments = useAsprakAssignments(undefined, { allowAll: isAsprak });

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

  const studentByCode = useMemo(() => {
    const map = new Map<string, { uid: string; name: string; semester: number }>();
    for (const student of classDirectory.data) {
      map.set(student.studentCode.trim(), {
        uid: student.uid,
        name: student.name,
        semester: student.semester,
      });
    }
    return map;
  }, [classDirectory.data]);

  const studentByUid = useMemo(() => {
    const map = new Map<string, { studentCode: string; name: string; semester: number }>();
    for (const student of classDirectory.data) {
      map.set(student.uid, {
        studentCode: student.studentCode,
        name: student.name,
        semester: student.semester,
      });
    }
    return map;
  }, [classDirectory.data]);

  const enrolledUidsInSelectedClass = useMemo(
    () => new Set(classEnrollments.data.map((item) => item.praktikanId)),
    [classEnrollments.data],
  );

  const asprakUidByEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const asprak of asprakDirectory.data) {
      map.set(asprak.email.trim().toLowerCase(), asprak.uid);
    }
    return map;
  }, [asprakDirectory.data]);

  const knownAsprakUids = useMemo(
    () => new Set(asprakDirectory.data.map((item) => item.uid)),
    [asprakDirectory.data],
  );

  const classById = useMemo(
    () => new Map(sortedClasses.map((item) => [item.id, item])),
    [sortedClasses],
  );

  const resolveClassId = (rawValue: string): string | null => {
    const cleaned = rawValue.trim();
    if (!cleaned) return null;
    if (classById.has(cleaned)) return cleaned;
    const lowered = cleaned.toLocaleLowerCase('id-ID');
    const byIdCaseInsensitive = sortedClasses.find(
      (item) => item.id.toLocaleLowerCase('id-ID') === lowered,
    );
    if (byIdCaseInsensitive) return byIdCaseInsensitive.id;
    const byUniqueClassName = sortedClasses.filter(
      (item) => item.className.trim().toLocaleLowerCase('id-ID') === lowered,
    );
    return byUniqueClassName.length === 1 ? byUniqueClassName[0].id : null;
  };

  const resolveAsprakUid = (row: ImportedAsprakRow): string | null => {
    const explicitUid = row.data.uid?.trim() ?? '';
    if (explicitUid) {
      if (knownAsprakUids.size === 0 || knownAsprakUids.has(explicitUid)) return explicitUid;
      return explicitUid;
    }
    const email = row.data.email.trim().toLowerCase();
    return email ? (asprakUidByEmail.get(email) ?? null) : null;
  };

  const existingActiveAsprakUidsByClassId = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of allAsprakAssignments.data) {
      if (item.active === false || !item.classId || !item.uid) continue;
      const set = map.get(item.classId) ?? new Set<string>();
      set.add(item.uid);
      map.set(item.classId, set);
    }
    return map;
  }, [allAsprakAssignments.data]);

  const duplicateKeys = useMemo(
    () =>
      isAsprak
        ? findDuplicateKeys(
            asprakRows.map((row) => {
              const idKey = (row.data.uid?.trim() || row.data.email.trim().toLowerCase());
              const cKey = (resolveClassId(row.data.classId) ?? row.data.classId.trim()).toLowerCase();
              return idKey && cKey ? `${idKey}::${cKey}` : '';
            }),
          )
        : findDuplicateKeys(rows.map((row) => row.data.studentCode.trim())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [asprakRows, isAsprak, rows, sortedClasses],
  );

  const getBaseAsprakError = (row: ImportedAsprakRow): string | undefined => {
    if (row.error) return row.error;
    const resolvedClassId = resolveClassId(row.data.classId);
    const idKey = row.data.uid?.trim() || row.data.email.trim().toLowerCase();
    const cKey = (resolvedClassId ?? row.data.classId.trim()).toLowerCase();
    if (idKey && cKey && duplicateKeys.has(`${idKey}::${cKey}`)) {
      return 'Duplikat Asprak & kelas pada baris lain di file ini.';
    }
    if (!classes.loading && sortedClasses.length > 0 && !resolvedClassId) {
      return 'ID kelas tidak ditemukan pada daftar kelas praktikum.';
    }
    if (!asprakDirectory.loading && !resolveAsprakUid(row)) {
      return 'Email Asprak tidak ditemukan di asprakDirectory (isi email valid atau kolom uid).';
    }
    return undefined;
  };

  const asprakQuotaErrorsByLine = useMemo(() => {
    if (!isAsprak) return new Map<number, string>();
    return computeAsprakQuotaErrorsByLine({
      rows: asprakRows.map((row) => {
        const baseError = getBaseAsprakError(row);
        const rejected = rejectedLines.has(row.line);
        return {
          line: row.line,
          resolvedClassId: resolveClassId(row.data.classId),
          resolvedUid: resolveAsprakUid(row),
          skip: Boolean(baseError) || rejected,
        };
      }),
      existingActiveUidsByClassId: existingActiveAsprakUidsByClassId,
      maxPerClass: MAX_ASPRAK_PER_CLASS,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    asprakRows,
    existingActiveAsprakUidsByClassId,
    isAsprak,
    rejectedLines,
    sortedClasses,
    asprakDirectory.data,
    duplicateKeys,
  ]);

  const getPraktikanRowBlockingError = (row: ImportedPraktikanRow): string | undefined => {
    if (row.error) return row.error;
    if (!selectedClass) return 'Pilih kelas tujuan terlebih dahulu.';
    const code = row.data.studentCode.trim();
    if (duplicateKeys.has(code)) return 'Duplikat NIM pada baris lain.';
    if (row.data.classId && row.data.classId.trim() !== selectedClass.id) {
      return `Kolom classId (${row.data.classId}) berbeda dari kelas terpilih (${selectedClass.id}).`;
    }
    if (row.data.courseId && row.data.courseId.trim() !== selectedClass.courseId) {
      return `Kolom courseId (${row.data.courseId}) tidak sesuai dengan kelas terpilih.`;
    }
    if (
      row.data.semester !== undefined
      && selectedClass.semester !== undefined
      && row.data.semester !== selectedClass.semester
    ) {
      return `Semester baris (${row.data.semester}) tidak sesuai semester kelas (${selectedClass.semester}).`;
    }
    if (!classDirectory.loading) {
      const explicitUid = row.data.praktikanId?.trim();
      const matched = explicitUid ? studentByUid.get(explicitUid) : studentByCode.get(code);
      if (!matched) {
        return `NIM ${code} tidak ditemukan pada direktori praktikan semester ${selectedClass.semester ?? '—'}.`;
      }
      const targetUid = explicitUid || studentByCode.get(code)?.uid || '';
      if (targetUid && enrolledUidsInSelectedClass.has(targetUid)) {
        return `Praktikan sudah terdaftar di Kelas ${selectedClass.className}.`;
      }
    }
    return undefined;
  };

  const getAsprakRowBlockingError = (row: ImportedAsprakRow): string | undefined =>
    getBaseAsprakError(row) ?? asprakQuotaErrorsByLine.get(row.line);

  const acceptedPraktikanRows = rows.filter(
    (row) => !getPraktikanRowBlockingError(row) && !rejectedLines.has(row.line),
  );
  const acceptedAsprakRows = asprakRows.filter(
    (row) => !getAsprakRowBlockingError(row) && !rejectedLines.has(row.line),
  );

  const totalParsedCount = isAsprak ? asprakRows.length : rows.length;
  const acceptedCount = isAsprak ? acceptedAsprakRows.length : acceptedPraktikanRows.length;

  const sampleClassId = selectedClass?.id ?? sortedClasses[0]?.id ?? 'class-id';

  const handleDownloadTemplate = async (format: 'csv' | 'xlsx') => {
    setStatusError(null);
    setDownloadingFormat(format);
    try {
      await downloadImportTemplate(mode, format, sampleClassId);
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
        const parsed =
          extension === 'csv'
            ? parseAsprakCsv(await file.text())
            : parseAsprakXlsx(await file.arrayBuffer());
        if (parsed.length === 0) throw new Error('File tidak berisi baris data Asprak.');
        setAsprakRows(parsed);
        setRows([]);
      } else {
        const parsed =
          extension === 'csv'
            ? parsePraktikanCsv(await file.text())
            : parsePraktikanXlsx(await file.arrayBuffer());
        if (parsed.length === 0) throw new Error('File tidak berisi baris data praktikan.');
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
        const parsed = parseAsprakCsv(text);
        if (parsed.length === 0) throw new Error('Teks CSV tidak berisi baris data Asprak.');
        setAsprakRows(parsed);
        setRows([]);
      } else {
        const parsed = parsePraktikanCsv(text);
        if (parsed.length === 0) throw new Error('Teks CSV tidak berisi baris data praktikan.');
        setRows(parsed);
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

  const updatePraktikanField = (
    line: number,
    field: 'studentCode' | 'praktikanName' | 'praktikanId',
    value: string,
  ) => {
    setRows((current) =>
      current.map((row) => {
        if (row.line !== line) return row;
        const nextData = {
          ...row.data,
          [field]: value,
        };
        if (!nextData.praktikanId?.trim()) delete nextData.praktikanId;
        return {
          ...row,
          data: nextData,
          error: validatePraktikanImportData(nextData),
        };
      }),
    );
  };

  const updateAsprakField = (
    line: number,
    field: 'email' | 'name' | 'classId' | 'uid',
    value: string,
  ) => {
    setAsprakRows((current) =>
      current.map((row) => {
        if (row.line !== line) return row;
        const nextData = {
          ...row.data,
          [field]: value,
        };
        if (!nextData.uid?.trim()) delete nextData.uid;
        return {
          ...row,
          data: nextData,
          error: validateAsprakImportData(nextData),
        };
      }),
    );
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
        const uid = resolveAsprakUid(row);
        const resolvedClassId = resolveClassId(row.data.classId);
        if (!uid) {
          failed.push({ line: row.line, reason: 'UID/email Asprak tidak ditemukan.' });
          continue;
        }
        if (!resolvedClassId) {
          failed.push({ line: row.line, reason: 'ID kelas tidak valid.' });
          continue;
        }
        try {
          await assignAsprakToClass({ classId: resolvedClassId, uid });
          created += 1;
        } catch (error) {
          failed.push({ line: row.line, reason: describeClassMembershipError(error) });
        }
      }
    } else if (selectedClass) {
      for (const row of acceptedPraktikanRows) {
        const explicitUid = row.data.praktikanId?.trim();
        const uid = explicitUid || studentByCode.get(row.data.studentCode.trim())?.uid;
        if (!uid) {
          failed.push({ line: row.line, reason: 'NIM tidak ditemukan di direktori mahasiswa.' });
          continue;
        }
        try {
          await enrollPraktikanToClass({ classId: selectedClass.id, praktikanUid: uid });
          created += 1;
        } catch (error) {
          failed.push({ line: row.line, reason: describeClassMembershipError(error) });
        }
      }
    }

    setResult({ created, failed });
    setSubmitting(false);
    setStep(4);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow={isAsprak ? 'Global Lintas Kelas · Maks 2/Kelas' : 'Distribusi Anggota Per Kelas'}
        title={isAsprak ? 'Impor Global Asprak' : 'Impor Praktikan Kelas'}
        onBack={() => goBackOr(router, '/aslab/distributions' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!isAsprak ? (
            <View style={styles.scopeCard}>
              <Text style={styles.scopeEyebrow}>KELAS TUJUAN DISTRIBUSI</Text>
              <Text style={styles.scopeTitle}>
                {selectedClass
                  ? `Kelas ${selectedClass.className} · ${getCourseById(selectedClass.courseId)?.name ?? selectedClass.courseId} (Sem ${selectedClass.semester ?? '—'})`
                  : 'Pilih kelas praktikum'}
              </Text>
              {sortedClasses.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.classStrip}
                >
                  {sortedClasses.map((item) => {
                    const active = item.id === selectedClass?.id;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setSelectedClassId(item.id)}
                        style={[styles.classChip, active && styles.classChipActive]}
                      >
                        <Text
                          style={[styles.classChipText, active && styles.classChipTextActive]}
                          numberOfLines={1}
                        >
                          Kelas {item.className} · {getCourseById(item.courseId)?.name ?? item.courseId}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>
          ) : (
            <View style={styles.scopeCard}>
              <Text style={styles.scopeEyebrow}>CAKUPAN GLOBAL SEMUA KELAS</Text>
              <Text style={styles.scopeTitle}>
                1 file CSV/Excel dapat menugaskan Asprak ke banyak kelas sekaligus (maks. {MAX_ASPRAK_PER_CLASS} Asprak aktif/kelas)
              </Text>
              {sortedClasses.length > 0 ? (
                <Text style={styles.muted}>
                  ID Kelas tersedia:{' '}
                  {sortedClasses
                    .map((item) => {
                      const activeCount = existingActiveAsprakUidsByClassId.get(item.id)?.size ?? 0;
                      return `${item.className}=${item.id} (${activeCount}/${MAX_ASPRAK_PER_CLASS})`;
                    })
                    .join(', ')}
                </Text>
              ) : null}
            </View>
          )}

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
                <Text style={styles.cardTitle}>1. Unduh template sesuai dokumen Firestore</Text>
                <Text style={styles.muted}>
                  {isAsprak
                    ? `Format kolom global: email, name, classId (opsional uid). Maksimal ${MAX_ASPRAK_PER_CLASS} Asprak per kelas.`
                    : 'Format kolom per kelas: studentCode, praktikanName (opsional praktikanId; classId/courseId/semester otomatis dari kelas terpilih).'}
                </Text>
                <View style={styles.templateActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(downloadingFormat)}
                    onPress={() => void handleDownloadTemplate('csv')}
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
                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(downloadingFormat)}
                    onPress={() => void handleDownloadTemplate('xlsx')}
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
                </View>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>2. Unggah berkas CSV atau Excel</Text>
                <Text style={styles.muted}>
                  Pilih berkas .csv atau .xlsx (maks. 1 MB, {MAX_IMPORT_ROWS} baris) untuk ditinjau sebelum disimpan.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={picking}
                  onPress={() => void handlePickFile()}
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
                    {picking ? 'Membaca berkas...' : 'Pilih berkas .csv atau .xlsx'}
                  </Text>
                  <Text style={styles.muted}>Ketuk untuk memilih dari perangkat</Text>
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
                    <Text style={styles.guideTitle}>Contoh format CSV</Text>
                    <Text style={styles.guideCode}>
                      {isAsprak ? 'email,name,classId' : 'studentCode,praktikanName'}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setText(
                          isAsprak
                            ? buildAsprakTemplateCsv(sampleClassId)
                            : buildPraktikanTemplateCsv(),
                        )
                      }
                      style={styles.fillExampleButton}
                    >
                      <Ionicons name="copy-outline" size={14} color={colors.primaryDark} />
                      <Text style={styles.fillExampleText}>Isi contoh CSV</Text>
                    </Pressable>
                  </View>
                  <TextInput
                    accessibilityLabel="Data CSV"
                    value={text}
                    onChangeText={setText}
                    multiline
                    numberOfLines={6}
                    placeholder={isAsprak ? 'email,name,classId' : 'studentCode,praktikanName'}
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
                    <Text style={styles.primaryButtonText}>Lanjut ke Review</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : null}

          {step === 2 ? (
            <>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewHeaderCopy}>
                  <Text style={styles.sectionTitle}>
                    Review baris ({acceptedCount} valid dari {totalParsedCount})
                  </Text>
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

              {isAsprak
                ? asprakRows.map((row) => {
                    const blockingError = getAsprakRowBlockingError(row);
                    const rejected = rejectedLines.has(row.line);
                    const accepted = !blockingError && !rejected;
                    const isEditing = editingLine === row.line;
                    const resolvedCid = resolveClassId(row.data.classId);
                    const classDoc = resolvedCid ? classById.get(resolvedCid) : undefined;

                    return (
                      <View key={row.line} style={styles.reviewCard}>
                        <View style={styles.reviewTop}>
                          <View style={styles.reviewCopy}>
                            <Text style={styles.reviewTitle}>
                              Baris {row.line} · {row.data.name || 'Tanpa nama'}
                            </Text>
                            <Text style={styles.muted}>
                              {row.data.email || row.data.uid || '—'} ·{' '}
                              {classDoc
                                ? `Kelas ${classDoc.className} (${classDoc.id})`
                                : `Kelas ${row.data.classId || '—'}`}
                            </Text>
                            {blockingError ? (
                              <Text style={styles.errorText}>{blockingError}</Text>
                            ) : null}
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
                              onChangeText={(val) => updateAsprakField(row.line, 'email', val)}
                              placeholder="Email Asprak"
                              placeholderTextColor={colors.textMuted}
                              autoCapitalize="none"
                              style={styles.inlineInput}
                            />
                            <TextInput
                              value={row.data.name}
                              onChangeText={(val) => updateAsprakField(row.line, 'name', val)}
                              placeholder="Nama lengkap Asprak"
                              placeholderTextColor={colors.textMuted}
                              style={styles.inlineInput}
                            />
                            <View style={styles.inlineRow}>
                              <TextInput
                                value={row.data.classId}
                                onChangeText={(val) => updateAsprakField(row.line, 'classId', val)}
                                placeholder="ID Kelas (classId)"
                                placeholderTextColor={colors.textMuted}
                                autoCapitalize="none"
                                style={[styles.inlineInput, styles.flex]}
                              />
                              <TextInput
                                value={row.data.uid ?? ''}
                                onChangeText={(val) => updateAsprakField(row.line, 'uid', val)}
                                placeholder="UID (opsional)"
                                placeholderTextColor={colors.textMuted}
                                autoCapitalize="none"
                                style={[styles.inlineInput, styles.flex]}
                              />
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                : rows.map((row) => {
                    const blockingError = getPraktikanRowBlockingError(row);
                    const rejected = rejectedLines.has(row.line);
                    const accepted = !blockingError && !rejected;
                    const isEditing = editingLine === row.line;

                    return (
                      <View key={row.line} style={styles.reviewCard}>
                        <View style={styles.reviewTop}>
                          <View style={styles.reviewCopy}>
                            <Text style={styles.reviewTitle}>
                              Baris {row.line} · {row.data.praktikanName || 'Tanpa nama'}
                            </Text>
                            <Text style={styles.muted}>
                              NIM {row.data.studentCode || '—'}
                              {selectedClass ? ` · Kelas ${selectedClass.className}` : ''}
                            </Text>
                            {blockingError ? (
                              <Text style={styles.errorText}>{blockingError}</Text>
                            ) : null}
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
                              onChangeText={(val) =>
                                updatePraktikanField(row.line, 'studentCode', val)
                              }
                              placeholder="NIM (studentCode)"
                              placeholderTextColor={colors.textMuted}
                              style={styles.inlineInput}
                            />
                            <TextInput
                              value={row.data.praktikanName}
                              onChangeText={(val) =>
                                updatePraktikanField(row.line, 'praktikanName', val)
                              }
                              placeholder="Nama lengkap (praktikanName)"
                              placeholderTextColor={colors.textMuted}
                              style={styles.inlineInput}
                            />
                            <TextInput
                              value={row.data.praktikanId ?? ''}
                              onChangeText={(val) =>
                                updatePraktikanField(row.line, 'praktikanId', val)
                              }
                              placeholder="UID praktikanId (opsional)"
                              placeholderTextColor={colors.textMuted}
                              autoCapitalize="none"
                              style={styles.inlineInput}
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}

              <Pressable
                accessibilityRole="button"
                disabled={acceptedCount === 0}
                onPress={() => setStep(3)}
                style={({ pressed }) => [
                  styles.primaryButton,
                  acceptedCount === 0 && styles.disabled,
                  pressed && acceptedCount > 0 && styles.pressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  Lanjut Konfirmasi ({acceptedCount} baris)
                </Text>
              </Pressable>
            </>
          ) : null}

          {step === 3 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Konfirmasi penyimpanan ke Firestore</Text>
              <Text style={styles.muted}>
                {isAsprak
                  ? `${acceptedCount} penugasan Asprak siap ditulis secara global ke koleksi asprakAssignments/{classId}_{uid} (batas maksimal ${MAX_ASPRAK_PER_CLASS} Asprak/kelas tervalidasi).`
                  : `${acceptedCount} praktikan siap didaftarkan ke Kelas ${selectedClass?.className ?? '—'} pada koleksi enrollments/{classId}_{praktikanId}.`}
              </Text>
              <View style={styles.templateActions}>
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
                  disabled={submitting || acceptedCount === 0}
                  onPress={() => void handleSubmit()}
                  style={[styles.primaryButton, styles.flexButton, submitting && styles.disabled]}
                >
                  {submitting ? <ActivityIndicator color={colors.textOnPrimary} /> : null}
                  <Text style={styles.primaryButtonText}>
                    {submitting ? 'Menyimpan...' : 'Simpan Sekarang'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {step === 4 && result ? (
            <View style={styles.card}>
              <View style={styles.resultHeader}>
                <Ionicons
                  name={result.failed.length === 0 ? 'checkmark-circle' : 'alert-circle'}
                  size={28}
                  color={result.failed.length === 0 ? colors.success : colors.warning}
                />
                <View style={styles.flex}>
                  <Text style={styles.cardTitle}>{result.created} baris berhasil disimpan</Text>
                  <Text style={styles.muted}>
                    {result.failed.length === 0
                      ? 'Seluruh baris valid berhasil tersimpan ke Firestore.'
                      : `${result.failed.length} baris gagal disimpan.`}
                  </Text>
                </View>
              </View>

              {result.failed.map((item) => (
                <Text key={item.line} style={styles.errorText}>
                  • Baris {item.line}: {item.reason}
                </Text>
              ))}

              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/aslab/distributions' as Href)}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>Kembali ke Distribusi Kelas</Text>
              </Pressable>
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
  scopeCard: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.card,
  },
  scopeEyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  scopeTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  classStrip: { gap: spacing.xs, paddingTop: 4 },
  classChip: {
    maxWidth: 230,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  classChipActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  classChipText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 12 },
  classChipTextActive: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  stepper: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  stepItem: { flex: 1, alignItems: 'center', gap: 4 },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  stepDotActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepNumber: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  stepNumberActive: { color: colors.textOnPrimary },
  stepLabel: { color: colors.textMuted, fontFamily: fonts.semiBold, fontSize: 11 },
  stepLabelCurrent: { color: colors.primaryDark, fontFamily: fonts.bold },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  templateActions: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
  flexButton: { flex: 1 },
  secondaryButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.primarySofter,
  },
  secondaryButtonText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  primaryButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    ...shadows.floating,
  },
  primaryButtonText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13.5 },
  uploadZone: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.primarySofter,
  },
  uploadIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  uploadTitle: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 14 },
  toggleManual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  toggleManualText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12.5 },
  guideBox: {
    gap: 4,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySofter,
  },
  guideTitle: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  guideCode: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 12 },
  fillExampleButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  fillExampleText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  textArea: {
    minHeight: 110,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  reviewHeaderCopy: { flex: 1, gap: 2 },
  sectionTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  ghostChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  ghostChipText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  reviewCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  reviewCopy: { flex: 1, gap: 2 },
  reviewTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 13.5 },
  acceptButton: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
  },
  acceptButtonOn: { backgroundColor: colors.successBg },
  acceptButtonOff: { backgroundColor: colors.dangerBg },
  acceptTextOn: { color: colors.success, fontFamily: fonts.bold, fontSize: 11.5 },
  acceptTextOff: { color: colors.danger, fontFamily: fonts.bold, fontSize: 11.5 },
  editToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  editToggleText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  editGrid: { gap: spacing.xs },
  inlineRow: { flexDirection: 'row', gap: spacing.xs },
  inlineInput: {
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
  },
  errorText: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 17 },
  resultHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
});
