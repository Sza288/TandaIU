import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useClasses } from '../../hooks/useClasses';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useAslabReportingData } from '../../hooks/useReportingData';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, spacing } from '../../theme';
import { getCourseById } from '../../utils/academic';
import { formatDateLong, formatDateTime, formatTimeRange } from '../../utils/format';
import { getMeetingNumber } from '../../utils/session';
import { useAuthSession } from '../auth/AuthSessionContext';
import {
  FINE_STATUSES,
  FINE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type FineStatus,
  type PaymentStatus,
} from '../payment/payment.types';
import { formatRupiah } from '../payment/payment.utils';
import {
  buildAttendanceRecapCsv,
  buildFinesCsv,
  buildReportFilename,
} from '../reporting/csvExporter';
import ExportConfirmModal, { type ExportScopeChoice } from '../reporting/ExportConfirmModal';
import { saveAndShareExportFile } from '../reporting/fileDownload';
import FinancialCharts from '../reporting/FinancialCharts';
import {
  buildAttendanceRecapPdf,
  buildFinesReportPdf,
} from '../reporting/pdfExporter';
import {
  DEFAULT_ATTENDANCE_RECAP_FILTER,
  DEFAULT_FINE_FILTER,
  type AttendanceRecapFilterState,
  type AuditLogEntry,
  type ExportScopeOption,
  type FineFilterState,
  type FineSortKey,
  type ReportPeriodKey,
} from '../reporting/reporting.types';
import {
  buildMultiClassAttendanceRecap,
  computeFinancialStatistics,
  enrichFineRecords,
  filterAndSortFines,
  resolvePeriodRange,
} from '../reporting/reporting.utils';

type HistoryTab = 'denda' | 'statistik' | 'kehadiran' | 'audit';

type ExportModalState = {
  target: 'fines' | 'attendance';
  format: 'csv' | 'pdf';
};

type FeedbackBanner = {
  tone: 'success' | 'error';
  message: string;
};

const ALL_PERIOD_OPTIONS: { key: ReportPeriodKey; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
  { key: 'custom', label: 'Tanggal' },
];

function truncateFilenameMiddle(filename: string, maxLength = 30): string {
  if (filename.length <= maxLength) return filename;
  return `${filename.slice(0, 16)}...${filename.slice(-11)}`;
}

const SORT_OPTIONS: { key: FineSortKey; label: string }[] = [
  { key: 'date_desc', label: 'Terbaru' },
  { key: 'date_asc', label: 'Terlama' },
  { key: 'amount_desc', label: 'Nominal Tertinggi' },
  { key: 'amount_asc', label: 'Nominal Terendah' },
];

const FINE_STATUS_STYLE: Record<FineStatus, { label: string; bg: string; fg: string }> = {
  unpaid: { label: FINE_STATUS_LABELS.unpaid, bg: colors.warningBg, fg: colors.warning },
  pending: { label: FINE_STATUS_LABELS.pending, bg: colors.warningBg, fg: colors.warning },
  paid: { label: FINE_STATUS_LABELS.paid, bg: colors.successBg, fg: colors.success },
  failed: { label: FINE_STATUS_LABELS.failed, bg: colors.dangerBg, fg: colors.danger },
  cancelled: { label: FINE_STATUS_LABELS.cancelled, bg: colors.neutralBg, fg: colors.neutral },
};

const PAYMENT_STATUS_STYLE: Record<PaymentStatus, { label: string; bg: string; fg: string }> = {
  pending: { label: PAYMENT_STATUS_LABELS.pending, bg: colors.warningBg, fg: colors.warning },
  success: { label: PAYMENT_STATUS_LABELS.success, bg: colors.successBg, fg: colors.success },
  failed: { label: PAYMENT_STATUS_LABELS.failed, bg: colors.dangerBg, fg: colors.danger },
  expired: { label: PAYMENT_STATUS_LABELS.expired, bg: colors.dangerBg, fg: colors.danger },
  cancelled: { label: PAYMENT_STATUS_LABELS.cancelled, bg: colors.neutralBg, fg: colors.neutral },
};

function resolveFineDisplayBadge(
  fineStatus: FineStatus,
  paymentStatus: PaymentStatus | null,
): { label: string; bg: string; fg: string } {
  if (fineStatus === 'paid') return FINE_STATUS_STYLE.paid;
  if (paymentStatus) return PAYMENT_STATUS_STYLE[paymentStatus];
  return FINE_STATUS_STYLE[fineStatus];
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  fine_created: 'Tagihan Denda Dibuat',
  payment_created: 'Inisiasi Pembayaran',
  payment_create_failed: 'Gagal Membuat Transaksi',
  webhook_status_update: 'Webhook Midtrans',
  verify_payment_status: 'Verifikasi Pembayaran',
  permit_approved_fine_cancelled: 'Izin Disetujui · Denda Dibatalkan',
  permit_approved_reconciliation: 'Izin Disetujui · Perlu Rekonsiliasi',
  permit_rejected: 'Izin Ditolak',
};

export default function AslabHistoryScreen() {
  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const reporting = useAslabReportingData();
  const { data: sessions } = useSessions();
  const { data: classes } = useClasses();
  const laboratories = useLaboratories();
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);

  const [activeTab, setActiveTab] = useState<HistoryTab>('denda');
  const [fineFilter, setFineFilter] = useState<FineFilterState>(DEFAULT_FINE_FILTER);
  const [fineFilterSheetOpen, setFineFilterSheetOpen] = useState(false);
  const [draftFineFilter, setDraftFineFilter] = useState<FineFilterState>(DEFAULT_FINE_FILTER);
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceRecapFilterState>(
    DEFAULT_ATTENDANCE_RECAP_FILTER,
  );
  const [attendanceFilterSheetOpen, setAttendanceFilterSheetOpen] = useState(false);
  const [draftAttendanceFilter, setDraftAttendanceFilter] = useState<AttendanceRecapFilterState>(
    DEFAULT_ATTENDANCE_RECAP_FILTER,
  );

  const [exportSheetTarget, setExportSheetTarget] = useState<'fines' | 'attendance' | null>(null);
  const [exportModal, setExportModal] = useState<ExportModalState | null>(null);
  const [exportScope, setExportScope] = useState<ExportScopeOption>('filtered');
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const labNameById = useMemo(
    () => new Map(laboratories.data.map((lab) => [lab.id, lab.name])),
    [laboratories.data],
  );
  const courseNameById = useMemo(() => {
    const map = new Map<string, string>();
    courseCatalog.data.forEach((course) => map.set(course.id, course.name));
    sessions.forEach((session) => {
      if (session.courseId && session.practicumName && !map.has(session.courseId)) {
        map.set(session.courseId, session.practicumName);
      }
    });
    return map;
  }, [courseCatalog.data, sessions]);

  const allEnrichedFines = useMemo(
    () =>
      enrichFineRecords({
        fines: reporting.fines,
        payments: reporting.payments,
        sessions,
        classes,
        enrollments: reporting.enrollments,
        students: reporting.students,
        laboratories: laboratories.data,
        courseNameById,
      }),
    [
      reporting.fines,
      reporting.payments,
      sessions,
      classes,
      reporting.enrollments,
      reporting.students,
      laboratories.data,
      courseNameById,
    ],
  );

  const filteredFines = useMemo(
    () => filterAndSortFines(allEnrichedFines, fineFilter),
    [allEnrichedFines, fineFilter],
  );

  const filteredStats = useMemo(
    () => computeFinancialStatistics(filteredFines, reporting.payments),
    [filteredFines, reporting.payments],
  );

  const attendanceRows = useMemo(
    () =>
      buildMultiClassAttendanceRecap({
        sessions,
        attendances: reporting.attendances,
        enrollments: reporting.enrollments,
        classes,
        students: reporting.students,
        courseNameById,
        filter: attendanceFilter,
      }),
    [
      sessions,
      reporting.attendances,
      reporting.enrollments,
      classes,
      reporting.students,
      courseNameById,
      attendanceFilter,
    ],
  );

  const closedSessions = useMemo(
    () =>
      sessions
        .filter((session) => session.status === 'ditutup')
        .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)),
    [sessions],
  );

  const classOptions = useMemo(() => {
    const map = new Map<string, string>();
    classes.forEach((c) => map.set(c.id, `Kelas ${c.className}`));
    allEnrichedFines.forEach((f) => {
      if (f.classId && !map.has(f.classId)) map.set(f.classId, `Kelas ${f.className}`);
    });
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [classes, allEnrichedFines]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, string>();
    courseNameById.forEach((name, id) => map.set(id, name));
    allEnrichedFines.forEach((f) => {
      if (f.courseId && !map.has(f.courseId)) map.set(f.courseId, f.courseName);
    });
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [courseNameById, allEnrichedFines]);

  const draftSessionOptions = useMemo(
    () =>
      sessions
        .filter(
          (s) =>
            (!draftFineFilter.classId || s.classId === draftFineFilter.classId)
            && (!draftFineFilter.courseId || s.courseId === draftFineFilter.courseId),
        )
        .map((s) => ({
          id: s.id,
          label: `${s.practicumName} · Kls ${s.className} (P${getMeetingNumber(s, sessions)})`,
        })),
    [sessions, draftFineFilter.classId, draftFineFilter.courseId],
  );

  const activeFineFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (fineFilter.period !== 'semua' || fineFilter.dateFrom || fineFilter.dateTo) {
      chips.push({
        key: 'period',
        label: `Periode: ${resolvePeriodRange(fineFilter).label}`,
        onRemove: () =>
          setFineFilter((prev) => ({ ...prev, period: 'semua', dateFrom: '', dateTo: '' })),
      });
    }
    if (fineFilter.status !== 'all') {
      chips.push({
        key: 'status',
        label: `Status: ${FINE_STATUS_LABELS[fineFilter.status]}`,
        onRemove: () => setFineFilter((prev) => ({ ...prev, status: 'all' })),
      });
    }
    if (fineFilter.courseId) {
      const label = courseOptions.find((c) => c.id === fineFilter.courseId)?.label ?? fineFilter.courseId;
      chips.push({
        key: 'course',
        label: label,
        onRemove: () => setFineFilter((prev) => ({ ...prev, courseId: '', sessionId: '' })),
      });
    }
    if (fineFilter.classId) {
      const label = classOptions.find((c) => c.id === fineFilter.classId)?.label ?? fineFilter.classId;
      chips.push({
        key: 'class',
        label: label,
        onRemove: () => setFineFilter((prev) => ({ ...prev, classId: '', sessionId: '' })),
      });
    }
    if (fineFilter.sessionId) {
      const sessionObj = sessions.find((s) => s.id === fineFilter.sessionId);
      const label = sessionObj
        ? `P${getMeetingNumber(sessionObj, sessions)} · Kls ${sessionObj.className}`
        : fineFilter.sessionId;
      chips.push({
        key: 'session',
        label: `Sesi: ${label}`,
        onRemove: () => setFineFilter((prev) => ({ ...prev, sessionId: '' })),
      });
    }
    if (fineFilter.sortBy !== 'date_desc') {
      const label = SORT_OPTIONS.find((s) => s.key === fineFilter.sortBy)?.label ?? fineFilter.sortBy;
      chips.push({
        key: 'sort',
        label: `Urut: ${label}`,
        onRemove: () => setFineFilter((prev) => ({ ...prev, sortBy: 'date_desc' })),
      });
    }
    return chips;
  }, [fineFilter, courseOptions, classOptions, sessions]);

  const activeAttendanceFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (attendanceFilter.courseId) {
      const label = courseOptions.find((c) => c.id === attendanceFilter.courseId)?.label ?? attendanceFilter.courseId;
      chips.push({
        key: 'course',
        label,
        onRemove: () => setAttendanceFilter((prev) => ({ ...prev, courseId: '' })),
      });
    }
    if (attendanceFilter.classId) {
      const label = classOptions.find((c) => c.id === attendanceFilter.classId)?.label ?? attendanceFilter.classId;
      chips.push({
        key: 'class',
        label,
        onRemove: () => setAttendanceFilter((prev) => ({ ...prev, classId: '' })),
      });
    }
    if (attendanceFilter.dateFrom || attendanceFilter.dateTo) {
      chips.push({
        key: 'dates',
        label: `${attendanceFilter.dateFrom || '...'} s.d. ${attendanceFilter.dateTo || '...'}`,
        onRemove: () => setAttendanceFilter((prev) => ({ ...prev, dateFrom: '', dateTo: '' })),
      });
    }
    return chips;
  }, [attendanceFilter, courseOptions, classOptions]);

  const openFineFilterSheet = () => {
    setDraftFineFilter(fineFilter);
    setFineFilterSheetOpen(true);
  };

  const openAttendanceFilterSheet = () => {
    setDraftAttendanceFilter(attendanceFilter);
    setAttendanceFilterSheetOpen(true);
  };

  const hasActiveFineFilter = Boolean(
    fineFilter.searchQuery.trim()
      || fineFilter.classId
      || fineFilter.courseId
      || fineFilter.sessionId
      || fineFilter.status !== 'all'
      || fineFilter.period !== 'semua'
      || fineFilter.dateFrom
      || fineFilter.dateTo
      || fineFilter.sortBy !== 'date_desc',
  );

  const classOnlyFines = useMemo(
    () =>
      fineFilter.classId
        ? allEnrichedFines.filter((item) => item.classId === fineFilter.classId)
        : allEnrichedFines,
    [allEnrichedFines, fineFilter.classId],
  );

  const periodOnlyFines = useMemo(
    () =>
      filterAndSortFines(allEnrichedFines, {
        ...DEFAULT_FINE_FILTER,
        period: fineFilter.period,
        dateFrom: fineFilter.dateFrom,
        dateTo: fineFilter.dateTo,
      }),
    [allEnrichedFines, fineFilter.period, fineFilter.dateFrom, fineFilter.dateTo],
  );

  const selectedFinesForExport = useMemo(() => {
    if (exportScope === 'all') return allEnrichedFines;
    if (exportScope === 'by_class') return classOnlyFines;
    if (exportScope === 'by_period') return periodOnlyFines;
    return filteredFines;
  }, [exportScope, allEnrichedFines, classOnlyFines, periodOnlyFines, filteredFines]);

  const fineScopeChoices: ExportScopeChoice[] = useMemo(() => {
    const classLabel = fineFilter.classId
      ? classOptions.find((c) => c.id === fineFilter.classId)?.label ?? fineFilter.classId
      : 'Semua kelas';
    const periodLabel = resolvePeriodRange(fineFilter).label;
    return [
      {
        key: 'filtered',
        label: 'Sesuai filter aktif',
        description: hasActiveFineFilter
          ? 'Menggunakan seluruh filter & pencarian yang sedang dipilih.'
          : 'Sama dengan seluruh data saat ini.',
        count: filteredFines.length,
      },
      {
        key: 'all',
        label: 'Seluruh data denda',
        description: 'Mengekspor semua denda dalam cakupan akses Anda.',
        count: allEnrichedFines.length,
      },
      {
        key: 'by_class',
        label: `Berdasarkan kelas (${classLabel})`,
        description: 'Hanya denda pada kelas terpilih tanpa filter status/pencarian.',
        count: classOnlyFines.length,
      },
      {
        key: 'by_period',
        label: `Berdasarkan periode (${periodLabel})`,
        description: 'Hanya denda pada rentang waktu yang dipilih.',
        count: periodOnlyFines.length,
      },
    ];
  }, [
    fineFilter,
    classOptions,
    hasActiveFineFilter,
    filteredFines.length,
    allEnrichedFines.length,
    classOnlyFines.length,
    periodOnlyFines.length,
  ]);

  const exportContextLabel = useMemo(() => {
    if (!exportModal) return '';
    if (exportModal.target === 'attendance') {
      if (attendanceFilter.classId) {
        return classOptions.find((c) => c.id === attendanceFilter.classId)?.label ?? 'Kelas';
      }
      if (attendanceFilter.courseId) {
        return courseOptions.find((c) => c.id === attendanceFilter.courseId)?.label ?? 'Praktikum';
      }
      return 'Semua_Kelas';
    }
    if (exportScope === 'all') return 'Semua_Praktikum';
    if (exportScope === 'by_class' && fineFilter.classId) {
      return classOptions.find((c) => c.id === fineFilter.classId)?.label ?? 'Kelas';
    }
    if (fineFilter.courseId) {
      return courseOptions.find((c) => c.id === fineFilter.courseId)?.label ?? 'Praktikum';
    }
    if (fineFilter.classId) {
      return classOptions.find((c) => c.id === fineFilter.classId)?.label ?? 'Kelas';
    }
    return 'Semua_Praktikum';
  }, [exportModal, exportScope, attendanceFilter, fineFilter, classOptions, courseOptions]);

  const exportFilename = useMemo(() => {
    if (!exportModal) return '';
    return buildReportFilename({
      prefix: exportModal.target === 'fines' ? 'Laporan_Denda' : 'Rekap_Kehadiran',
      contextLabel: exportContextLabel,
      extension: exportModal.format,
    });
  }, [exportModal, exportContextLabel]);

  const handleConfirmExport = async () => {
    if (!exportModal || exporting) return;
    setExporting(true);
    setFeedback(null);
    try {
      if (exportModal.target === 'fines') {
        const targetRecords = selectedFinesForExport;
        if (exportModal.format === 'csv') {
          const csv = buildFinesCsv(targetRecords);
          await saveAndShareExportFile({
            filename: exportFilename,
            mimeType: 'text/csv;charset=utf-8',
            uti: 'public.comma-separated-values-text',
            dialogTitle: 'Simpan Laporan Denda CSV',
            content: csv,
          });
        } else {
          const stats = computeFinancialStatistics(targetRecords, reporting.payments);
          const courseLabel = fineFilter.courseId && exportScope !== 'all'
            ? courseOptions.find((c) => c.id === fineFilter.courseId)?.label ?? 'Semua Mata Praktikum'
            : 'Semua Mata Praktikum';
          const classLabel = fineFilter.classId && (exportScope === 'filtered' || exportScope === 'by_class')
            ? classOptions.find((c) => c.id === fineFilter.classId)?.label ?? 'Semua Kelas'
            : 'Semua Kelas';
          const periodLabel = exportScope === 'all' || exportScope === 'by_class'
            ? 'Semua Periode'
            : resolvePeriodRange(fineFilter).label;
          const scopeDesc = fineScopeChoices.find((s) => s.key === exportScope)?.label ?? 'Sesuai filter';

          const pdfBytes = buildFinesReportPdf(targetRecords, stats, {
            courseLabel,
            classLabel,
            periodLabel,
            scopeDescription: scopeDesc,
            generatedByName: profile?.name,
            generatedByRole: profile?.role === 'aslab' ? 'Asisten Laboratorium' : profile?.role,
          });
          await saveAndShareExportFile({
            filename: exportFilename,
            mimeType: 'application/pdf',
            uti: 'com.adobe.pdf',
            dialogTitle: 'Simpan Laporan Denda PDF',
            content: pdfBytes,
          });
        }
      } else {
        if (exportModal.format === 'csv') {
          const csv = buildAttendanceRecapCsv(attendanceRows);
          await saveAndShareExportFile({
            filename: exportFilename,
            mimeType: 'text/csv;charset=utf-8',
            uti: 'public.comma-separated-values-text',
            dialogTitle: 'Simpan Rekap Kehadiran CSV',
            content: csv,
          });
        } else {
          const pdfBytes = buildAttendanceRecapPdf(attendanceRows, {
            courseLabel: attendanceFilter.courseId
              ? courseOptions.find((c) => c.id === attendanceFilter.courseId)?.label ?? 'Semua Mata Praktikum'
              : 'Semua Mata Praktikum',
            classLabel: attendanceFilter.classId
              ? classOptions.find((c) => c.id === attendanceFilter.classId)?.label ?? 'Semua Kelas'
              : 'Semua Kelas',
            periodLabel:
              attendanceFilter.dateFrom || attendanceFilter.dateTo
                ? `${attendanceFilter.dateFrom || '...'} s.d. ${attendanceFilter.dateTo || '...'}`
                : 'Semua Periode',
            generatedByName: profile?.name,
            generatedByRole: profile?.role === 'aslab' ? 'Asisten Laboratorium' : profile?.role,
          });
          await saveAndShareExportFile({
            filename: exportFilename,
            mimeType: 'application/pdf',
            uti: 'com.adobe.pdf',
            dialogTitle: 'Simpan Rekap Kehadiran PDF',
            content: pdfBytes,
          });
        }
      }

      setExportModal(null);
      setFeedback({
        tone: 'success',
        message: `File ${truncateFilenameMiddle(exportFilename)} berhasil dibuat.`,
      });
    } catch (error) {
      setExportModal(null);
      setFeedback({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Ekspor file gagal diproses.',
      });
    } finally {
      setExporting(false);
    }
  };

  const unpaidActiveCount =
    filteredStats.unpaidCount + filteredStats.pendingCount + filteredStats.failedCount;
  const activePeriodLabel = resolvePeriodRange(fineFilter).label;

  const tabs: { key: HistoryTab; label: string; count?: number }[] = [
    { key: 'denda', label: 'Denda', count: filteredFines.length },
    { key: 'statistik', label: 'Statistik' },
    { key: 'kehadiran', label: 'Kehadiran', count: attendanceRows.length },
    { key: 'audit', label: 'Audit', count: reporting.auditLogs.length },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={false}
            onRefresh={reporting.retry}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Riwayat</Text>
        </View>

        <DashboardHeroCard
          eyebrow={`Total denda (${activePeriodLabel})`}
          primaryValue={formatRupiah(filteredStats.totalFineAmount)}
          icon="receipt-outline"
          stats={[
            { label: 'Lunas', value: String(filteredStats.paidCount), icon: 'checkmark-circle-outline' },
            { label: 'Belum bayar', value: String(unpaidActiveCount), icon: 'time-outline' },
            { label: 'Sesi selesai', value: String(closedSessions.length), icon: 'book-outline' },
          ]}
        />

        {feedback ? (
          <View
            style={[
              styles.feedbackBanner,
              feedback.tone === 'success' ? styles.feedbackSuccess : styles.feedbackError,
            ]}
          >
            <Ionicons
              name={feedback.tone === 'success' ? 'checkmark-circle' : 'alert-circle'}
              size={18}
              color={feedback.tone === 'success' ? colors.success : colors.danger}
            />
            <View style={styles.feedbackTextWrap}>
              <Text
                style={styles.feedbackText}
                numberOfLines={2}
                ellipsizeMode="middle"
              >
                {feedback.message}
              </Text>
            </View>
            <Pressable
              onPress={() => setFeedback(null)}
              accessibilityLabel="Tutup pesan"
              hitSlop={8}
            >
              <Ionicons name="close" size={16} color={colors.inkSoft} />
            </Pressable>
          </View>
        ) : null}

        {reporting.error ? (
          <View style={styles.errorBanner}>
            <Ionicons name="cloud-offline-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{reporting.error}</Text>
            <Pressable onPress={reporting.retry} style={styles.retryPill}>
              <Text style={styles.retryPillText}>Coba Lagi</Text>
            </Pressable>
          </View>
        ) : null}

        {reporting.loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>Memuat data aktual dari Firestore...</Text>
          </View>
        ) : null}

        <View style={styles.overviewSection}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.folderTabRow}
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(tab.key)}
                  style={({ pressed }) => [
                    styles.folderTab,
                    active && styles.folderTabActive,
                    pressed && !active && styles.folderTabPressed,
                  ]}
                >
                  <View style={styles.folderTabLabelRow}>
                    <Text style={[styles.folderTabText, active && styles.folderTabTextActive]}>
                      {tab.label}
                    </Text>
                    {typeof tab.count === 'number' ? (
                      <View style={[styles.folderCountPill, active && styles.folderCountPillActive]}>
                        <Text style={[styles.folderCountText, active && styles.folderCountTextActive]}>
                          {tab.count}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {active ? <View style={styles.folderIndicator} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>

          {/* TAB 1: DENDA + FILTER SHEET + SORT + EKSPOR SHEET */}
          {activeTab === 'denda' ? (
            <>
              <View style={styles.toolbarCard}>
                <View style={styles.searchRow}>
                  <View style={styles.searchInputWrap}>
                    <Ionicons name="search-outline" size={18} color={colors.inkSoft} />
                    <TextInput
                      style={styles.searchInput}
                      value={fineFilter.searchQuery}
                      onChangeText={(text) => setFineFilter((prev) => ({ ...prev, searchQuery: text }))}
                      placeholder="Cari nama praktikan, NIM, atau Order ID..."
                      placeholderTextColor={colors.inkMuted}
                      accessibilityLabel="Cari nama praktikan atau NIM"
                    />
                    {fineFilter.searchQuery ? (
                      <Pressable
                        onPress={() => setFineFilter((prev) => ({ ...prev, searchQuery: '' }))}
                        accessibilityLabel="Hapus pencarian"
                        hitSlop={8}
                      >
                        <Ionicons name="close-circle" size={18} color={colors.inkSoft} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      activeFineFilterChips.length > 0
                        ? `Buka filter denda, ${activeFineFilterChips.length} filter aktif`
                        : 'Buka filter denda'
                    }
                    onPress={openFineFilterSheet}
                    style={({ pressed }) => [
                      styles.filterIconBtn,
                      activeFineFilterChips.length > 0 && styles.filterIconBtnActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="options-outline"
                      size={20}
                      color={
                        activeFineFilterChips.length > 0 ? colors.textOnPrimary : colors.primaryDark
                      }
                    />
                    {activeFineFilterChips.length > 0 ? (
                      <View style={styles.filterBadge}>
                        <Text style={styles.filterBadgeText}>
                          {activeFineFilterChips.length}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                </View>

                {activeFineFilterChips.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.activeChipsRow}
                  >
                    {activeFineFilterChips.map((chip) => (
                      <Pressable
                        key={chip.key}
                        accessibilityRole="button"
                        accessibilityLabel={`Hapus filter ${chip.label}`}
                        onPress={chip.onRemove}
                        style={({ pressed }) => [styles.activeChip, pressed && styles.pressed]}
                      >
                        <Text style={styles.activeChipText}>{chip.label}</Text>
                        <Ionicons name="close" size={14} color={colors.primaryDark} />
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </View>

              <View style={styles.groupedCard}>
                <View style={styles.groupedHeader}>
                  <View style={styles.groupedHeaderLeft}>
                    <Ionicons name="receipt" size={15} color={colors.primary} />
                    <Text style={styles.groupedHeaderTitle}>Daftar Denda</Text>
                    <View style={styles.headerCountPill}>
                      <Text style={styles.headerCountText}>
                        {filteredFines.length}/{allEnrichedFines.length}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ekspor laporan denda"
                    onPress={() => setExportSheetTarget('fines')}
                    style={({ pressed }) => [styles.exportIconBtn, pressed && styles.pressed]}
                  >
                    <Ionicons name="download-outline" size={16} color={colors.primaryDark} />
                    <Text style={styles.exportIconBtnText}>Ekspor</Text>
                  </Pressable>
                </View>

                {!reporting.loading && filteredFines.length === 0 ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="receipt-outline" size={22} color={colors.primaryDark} />
                    </View>
                    <Text style={styles.emptyTitle}>
                      {hasActiveFineFilter
                        ? 'Tidak ada data yang cocok dengan filter'
                        : 'Belum ada catatan denda'}
                    </Text>
                    <Text style={styles.emptyBody}>
                      {hasActiveFineFilter
                        ? 'Ubah kata kunci pencarian atau reset filter untuk melihat semua denda.'
                        : 'Tagihan denda keterlambatan dari Firestore akan tampil otomatis di sini.'}
                    </Text>
                    {hasActiveFineFilter ? (
                      <Pressable
                        onPress={() => setFineFilter(DEFAULT_FINE_FILTER)}
                        style={styles.emptyActionBtn}
                      >
                        <Text style={styles.emptyActionText}>Reset Filter</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  filteredFines.map((fine, index) => {
                    const badge = resolveFineDisplayBadge(fine.fineStatus, fine.paymentStatus);
                    return (
                      <Pressable
                        key={fine.fineId}
                        accessibilityRole="button"
                        accessibilityLabel={`Buka detail denda ${fine.studentName}, ${formatRupiah(fine.amount)}, ${badge.label}`}
                        onPress={() =>
                          router.push({
                            pathname: '/aslab/fine/[fineId]',
                            params: { fineId: fine.fineId },
                          })
                        }
                        style={({ pressed }) => [
                          styles.fineListItem,
                          index > 0 && styles.rowBorder,
                          pressed && styles.fineListItemPressed,
                        ]}
                      >
                        <View style={styles.fineListBody}>
                          <View style={styles.fineTopLine}>
                            <Text style={styles.fineStudentName} numberOfLines={2}>
                              {fine.studentName}
                            </Text>
                            <Text style={styles.fineAmount}>{formatRupiah(fine.amount)}</Text>
                          </View>
                          <View style={styles.fineSubLine}>
                            <Text style={styles.fineCourseShort} numberOfLines={1}>
                              {fine.courseName} · Kelas {fine.className}
                            </Text>
                            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                              <Text style={[styles.badgeText, { color: badge.fg }]}>
                                {badge.label}
                              </Text>
                            </View>
                          </View>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={colors.inkSoft} />
                      </Pressable>
                    );
                  })
                )}
              </View>
            </>
          ) : null}

          {/* TAB 2: DASHBOARD STATISTIK KEUANGAN */}
          {activeTab === 'statistik' ? (
            <View style={styles.statistikWrap}>
              <FinancialCharts stats={filteredStats} />
            </View>
          ) : null}

          {/* TAB 3: REKAP KEHADIRAN + FILTER SHEET + EKSPOR SHEET */}
          {activeTab === 'kehadiran' ? (
            <>
              <View style={styles.toolbarCard}>
                <View style={styles.searchRow}>
                  <View style={styles.searchInputWrap}>
                    <Ionicons name="search-outline" size={18} color={colors.inkSoft} />
                    <TextInput
                      style={styles.searchInput}
                      value={attendanceFilter.searchQuery}
                      onChangeText={(text) =>
                        setAttendanceFilter((prev) => ({ ...prev, searchQuery: text }))
                      }
                      placeholder="Cari nama praktikan atau NIM..."
                      placeholderTextColor={colors.inkMuted}
                    />
                    {attendanceFilter.searchQuery ? (
                      <Pressable
                        onPress={() => setAttendanceFilter((prev) => ({ ...prev, searchQuery: '' }))}
                        accessibilityLabel="Hapus pencarian kehadiran"
                        hitSlop={8}
                      >
                        <Ionicons name="close-circle" size={18} color={colors.inkSoft} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      activeAttendanceFilterChips.length > 0
                        ? `Buka filter kehadiran, ${activeAttendanceFilterChips.length} filter aktif`
                        : 'Buka filter kehadiran'
                    }
                    onPress={openAttendanceFilterSheet}
                    style={({ pressed }) => [
                      styles.filterIconBtn,
                      activeAttendanceFilterChips.length > 0 && styles.filterIconBtnActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="options-outline"
                      size={20}
                      color={
                        activeAttendanceFilterChips.length > 0
                          ? colors.textOnPrimary
                          : colors.primaryDark
                      }
                    />
                    {activeAttendanceFilterChips.length > 0 ? (
                      <View style={styles.filterBadge}>
                        <Text style={styles.filterBadgeText}>
                          {activeAttendanceFilterChips.length}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                </View>

                {activeAttendanceFilterChips.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.activeChipsRow}
                  >
                    {activeAttendanceFilterChips.map((chip) => (
                      <Pressable
                        key={chip.key}
                        accessibilityRole="button"
                        accessibilityLabel={`Hapus filter ${chip.label}`}
                        onPress={chip.onRemove}
                        style={({ pressed }) => [styles.activeChip, pressed && styles.pressed]}
                      >
                        <Text style={styles.activeChipText}>{chip.label}</Text>
                        <Ionicons name="close" size={14} color={colors.primaryDark} />
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </View>

              <Text style={styles.srsNote}>
                Aturan SRS: Izin dicatat terpisah (tidak dihitung Hadir). Tidak Hadir dihitung pada sesi berstatus ditutup.
              </Text>

              <View style={styles.groupedCard}>
                <View style={styles.groupedHeader}>
                  <View style={styles.groupedHeaderLeft}>
                    <Ionicons name="people" size={15} color={colors.primary} />
                    <Text style={styles.groupedHeaderTitle}>Rekap Kehadiran</Text>
                    <View style={styles.headerCountPill}>
                      <Text style={styles.headerCountText}>{attendanceRows.length}</Text>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ekspor rekap kehadiran"
                    onPress={() => setExportSheetTarget('attendance')}
                    style={({ pressed }) => [styles.exportIconBtn, pressed && styles.pressed]}
                  >
                    <Ionicons name="download-outline" size={16} color={colors.primaryDark} />
                    <Text style={styles.exportIconBtnText}>Ekspor</Text>
                  </Pressable>
                </View>

                {attendanceRows.length === 0 ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="people-outline" size={22} color={colors.primaryDark} />
                    </View>
                    <Text style={styles.emptyTitle}>Belum ada data rekap kehadiran</Text>
                    <Text style={styles.emptyBody}>
                      Data enrollment dan presensi Firestore pada filter terpilih akan muncul di sini.
                    </Text>
                  </View>
                ) : (
                  attendanceRows.map((row, index) => (
                    <View
                      key={row.key}
                      style={[styles.fineRow, index > 0 && styles.rowBorder]}
                    >
                      <View style={styles.rowIcon}>
                        <Ionicons name="person-outline" size={18} color={colors.primary} />
                      </View>
                      <View style={styles.fineCopy}>
                        <Text style={styles.fineName} numberOfLines={1}>
                          {row.studentName}
                          {row.studentCode !== '-' ? ` · ${row.studentCode}` : ''}
                        </Text>
                        <Text style={styles.fineMeta} numberOfLines={1}>
                          {row.courseName} · Kelas {row.className}
                        </Text>
                        <Text style={styles.fineLab}>
                          Sesi: {row.totalSessions} · Hadir: {row.hadirCount} · Izin: {row.izinCount} · Tidak Hadir: {row.tidakHadirCount}
                        </Text>
                      </View>
                      <View style={styles.percentPill}>
                        <Text style={styles.percentText}>{row.attendancePercent}%</Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </>
          ) : null}

          {/* TAB 4: AUDIT LOG & AKTIVITAS SESI SELESAI */}
          {activeTab === 'audit' ? (
            <>
              <View style={styles.groupedCard}>
                <View style={styles.groupedHeader}>
                  <View style={styles.groupedHeaderLeft}>
                    <Ionicons name="shield-checkmark" size={14} color={colors.primary} />
                    <Text style={styles.groupedHeaderTitle}>Audit Log Denda &amp; Pembayaran</Text>
                  </View>
                  <View style={styles.headerCountPill}>
                    <Text style={styles.headerCountText}>{reporting.auditLogs.length}</Text>
                  </View>
                </View>

                {reporting.auditLogs.length === 0 ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="shield-checkmark-outline" size={22} color={colors.primaryDark} />
                    </View>
                    <Text style={styles.emptyTitle}>Belum ada catatan audit</Text>
                    <Text style={styles.emptyBody}>
                      Setiap perubahan status pembayaran, webhook Midtrans, verifikasi, dan pembatalan denda tercatat otomatis oleh backend.
                    </Text>
                  </View>
                ) : (
                  reporting.auditLogs.slice(0, 50).map((log, index) => (
                    <AuditLogRow key={log.id} log={log} bordered={index > 0} />
                  ))
                )}
              </View>

              <View style={styles.groupedCard}>
                <View style={styles.groupedHeader}>
                  <View style={styles.groupedHeaderLeft}>
                    <Ionicons name="time" size={14} color={colors.primary} />
                    <Text style={styles.groupedHeaderTitle}>Aktivitas Sesi Selesai</Text>
                  </View>
                  <View style={styles.headerCountPill}>
                    <Text style={styles.headerCountText}>{closedSessions.length}</Text>
                  </View>
                </View>

                {closedSessions.length === 0 ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="time-outline" size={22} color={colors.primaryDark} />
                    </View>
                    <Text style={styles.emptyTitle}>Belum ada sesi selesai</Text>
                    <Text style={styles.emptyBody}>
                      Sesi praktikum yang telah ditutup akan tercatat di sini.
                    </Text>
                  </View>
                ) : (
                  closedSessions.slice(0, 20).map((session, index) => {
                    const course = getCourseById(session.courseId);
                    const labLabel = session.laboratoryId ? labNameById.get(session.laboratoryId) : undefined;
                    return (
                      <View key={session.id} style={[styles.fineRow, index > 0 && styles.rowBorder]}>
                        <View style={styles.rowIcon}>
                          <Ionicons name="book-outline" size={18} color={colors.primary} />
                        </View>
                        <View style={styles.fineCopy}>
                          <Text style={styles.sessionMetaTop} numberOfLines={1}>
                            {course ? `Semester ${course.semester} · ` : ''}Pertemuan {getMeetingNumber(session, sessions)}
                            {labLabel ? ` · ${labLabel}` : ''}
                          </Text>
                          <Text style={styles.fineName} numberOfLines={1}>
                            {session.practicumName} · Kelas {session.className}
                          </Text>
                          <Text style={styles.fineLab} numberOfLines={1}>
                            {formatDateLong(session.startsAt)} · {formatTimeRange(session.startsAt, session.endsAt)}
                          </Text>
                        </View>
                        <View style={styles.closedBadge}>
                          <Text style={styles.closedBadgeText}>Selesai</Text>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>

      {/* BOTTOM SHEET: FILTER DENDA */}
      <Modal
        visible={fineFilterSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFineFilterSheetOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setFineFilterSheetOpen(false)}
            accessibilityLabel="Tutup filter denda"
          />
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter &amp; Urutkan Denda</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={() => setFineFilterSheetOpen(false)}
                style={styles.sheetCloseBtn}
              >
                <Ionicons name="close" size={20} color={colors.ink} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.sheetBody}
              contentContainerStyle={styles.sheetBodyContent}
              showsVerticalScrollIndicator={false}
            >
              <FilterChipGroup
                label="Periode"
                options={ALL_PERIOD_OPTIONS.map((p) => ({ id: p.key, label: p.label }))}
                selectedId={draftFineFilter.period}
                onSelect={(id) =>
                  setDraftFineFilter((prev) => ({ ...prev, period: id as ReportPeriodKey }))
                }
              />

              {draftFineFilter.period === 'custom' ? (
                <View style={styles.dateRangeRow}>
                  <View style={styles.dateField}>
                    <Text style={styles.filterGroupLabel}>Dari (YYYY-MM-DD)</Text>
                    <TextInput
                      style={styles.dateInput}
                      value={draftFineFilter.dateFrom}
                      onChangeText={(text) => setDraftFineFilter((p) => ({ ...p, dateFrom: text }))}
                      placeholder="2026-11-01"
                      placeholderTextColor={colors.inkMuted}
                    />
                  </View>
                  <View style={styles.dateField}>
                    <Text style={styles.filterGroupLabel}>Sampai (YYYY-MM-DD)</Text>
                    <TextInput
                      style={styles.dateInput}
                      value={draftFineFilter.dateTo}
                      onChangeText={(text) => setDraftFineFilter((p) => ({ ...p, dateTo: text }))}
                      placeholder="2026-12-31"
                      placeholderTextColor={colors.inkMuted}
                    />
                  </View>
                </View>
              ) : null}

              <FilterChipGroup
                label="Status Pembayaran"
                options={[
                  { id: 'all', label: 'Semua' },
                  ...FINE_STATUSES.map((s) => ({ id: s, label: FINE_STATUS_LABELS[s] })),
                ]}
                selectedId={draftFineFilter.status}
                onSelect={(id) =>
                  setDraftFineFilter((prev) => ({ ...prev, status: id as 'all' | FineStatus }))
                }
              />

              {courseOptions.length > 0 ? (
                <FilterChipGroup
                  label="Mata Praktikum"
                  options={[{ id: '', label: 'Semua' }, ...courseOptions]}
                  selectedId={draftFineFilter.courseId}
                  onSelect={(id) =>
                    setDraftFineFilter((prev) => ({ ...prev, courseId: id, sessionId: '' }))
                  }
                />
              ) : null}

              {classOptions.length > 0 ? (
                <FilterChipGroup
                  label="Kelas"
                  options={[{ id: '', label: 'Semua' }, ...classOptions]}
                  selectedId={draftFineFilter.classId}
                  onSelect={(id) =>
                    setDraftFineFilter((prev) => ({ ...prev, classId: id, sessionId: '' }))
                  }
                />
              ) : null}

              {draftSessionOptions.length > 0 ? (
                <FilterChipGroup
                  label="Sesi / Pertemuan"
                  options={[{ id: '', label: 'Semua' }, ...draftSessionOptions]}
                  selectedId={draftFineFilter.sessionId}
                  onSelect={(id) => setDraftFineFilter((prev) => ({ ...prev, sessionId: id }))}
                />
              ) : null}

              <FilterChipGroup
                label="Urutkan"
                options={SORT_OPTIONS.map((s) => ({ id: s.key, label: s.label }))}
                selectedId={draftFineFilter.sortBy}
                onSelect={(id) =>
                  setDraftFineFilter((prev) => ({ ...prev, sortBy: id as FineSortKey }))
                }
              />
            </ScrollView>

            <View style={styles.sheetFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const resetState: FineFilterState = {
                    ...DEFAULT_FINE_FILTER,
                    searchQuery: fineFilter.searchQuery,
                  };
                  setDraftFineFilter(resetState);
                  setFineFilter(resetState);
                  setFineFilterSheetOpen(false);
                }}
                style={({ pressed }) => [styles.sheetResetBtn, pressed && styles.pressed]}
              >
                <Text style={styles.sheetResetText}>Reset</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setFineFilter((prev) => ({
                    ...draftFineFilter,
                    searchQuery: prev.searchQuery,
                  }));
                  setFineFilterSheetOpen(false);
                }}
                style={({ pressed }) => [styles.sheetApplyBtn, pressed && styles.pressed]}
              >
                <Text style={styles.sheetApplyText}>Terapkan</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* BOTTOM SHEET: FILTER KEHADIRAN */}
      <Modal
        visible={attendanceFilterSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAttendanceFilterSheetOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setAttendanceFilterSheetOpen(false)}
            accessibilityLabel="Tutup filter kehadiran"
          />
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Rekap Kehadiran</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={() => setAttendanceFilterSheetOpen(false)}
                style={styles.sheetCloseBtn}
              >
                <Ionicons name="close" size={20} color={colors.ink} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.sheetBody}
              contentContainerStyle={styles.sheetBodyContent}
              showsVerticalScrollIndicator={false}
            >
              {courseOptions.length > 0 ? (
                <FilterChipGroup
                  label="Mata Praktikum"
                  options={[{ id: '', label: 'Semua' }, ...courseOptions]}
                  selectedId={draftAttendanceFilter.courseId}
                  onSelect={(id) => setDraftAttendanceFilter((p) => ({ ...p, courseId: id }))}
                />
              ) : null}

              {classOptions.length > 0 ? (
                <FilterChipGroup
                  label="Kelas"
                  options={[{ id: '', label: 'Semua' }, ...classOptions]}
                  selectedId={draftAttendanceFilter.classId}
                  onSelect={(id) => setDraftAttendanceFilter((p) => ({ ...p, classId: id }))}
                />
              ) : null}

              <View style={styles.dateRangeRow}>
                <View style={styles.dateField}>
                  <Text style={styles.filterGroupLabel}>Dari (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.dateInput}
                    value={draftAttendanceFilter.dateFrom}
                    onChangeText={(text) =>
                      setDraftAttendanceFilter((p) => ({ ...p, dateFrom: text }))
                    }
                    placeholder="2026-11-01"
                    placeholderTextColor={colors.inkMuted}
                  />
                </View>
                <View style={styles.dateField}>
                  <Text style={styles.filterGroupLabel}>Sampai (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.dateInput}
                    value={draftAttendanceFilter.dateTo}
                    onChangeText={(text) =>
                      setDraftAttendanceFilter((p) => ({ ...p, dateTo: text }))
                    }
                    placeholder="2026-12-31"
                    placeholderTextColor={colors.inkMuted}
                  />
                </View>
              </View>
            </ScrollView>

            <View style={styles.sheetFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const resetState: AttendanceRecapFilterState = {
                    ...DEFAULT_ATTENDANCE_RECAP_FILTER,
                    searchQuery: attendanceFilter.searchQuery,
                  };
                  setDraftAttendanceFilter(resetState);
                  setAttendanceFilter(resetState);
                  setAttendanceFilterSheetOpen(false);
                }}
                style={({ pressed }) => [styles.sheetResetBtn, pressed && styles.pressed]}
              >
                <Text style={styles.sheetResetText}>Reset</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setAttendanceFilter((prev) => ({
                    ...draftAttendanceFilter,
                    searchQuery: prev.searchQuery,
                  }));
                  setAttendanceFilterSheetOpen(false);
                }}
                style={({ pressed }) => [styles.sheetApplyBtn, pressed && styles.pressed]}
              >
                <Text style={styles.sheetApplyText}>Terapkan</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ACTION SHEET: EKSPOR CSV / PDF */}
      <Modal
        visible={Boolean(exportSheetTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setExportSheetTarget(null)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setExportSheetTarget(null)}
            accessibilityLabel="Tutup pilihan ekspor"
          />
          <View style={styles.actionSheetContainer}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {exportSheetTarget === 'fines'
                  ? 'Ekspor Laporan Denda'
                  : 'Ekspor Rekap Kehadiran'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={() => setExportSheetTarget(null)}
                style={styles.sheetCloseBtn}
              >
                <Ionicons name="close" size={20} color={colors.ink} />
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const target = exportSheetTarget;
                setExportSheetTarget(null);
                if (!target) return;
                if (target === 'fines') setExportScope('filtered');
                setExportModal({ target, format: 'csv' });
              }}
              style={({ pressed }) => [styles.actionSheetRow, pressed && styles.actionSheetRowPressed]}
            >
              <View style={styles.rowIcon}>
                <Ionicons name="grid-outline" size={20} color={colors.primaryDark} />
              </View>
              <View style={styles.actionSheetCopy}>
                <Text style={styles.actionSheetTitle}>Ekspor CSV</Text>
                <Text style={styles.actionSheetDesc}>Format tabel untuk Excel atau Google Sheets</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const target = exportSheetTarget;
                setExportSheetTarget(null);
                if (!target) return;
                if (target === 'fines') setExportScope('filtered');
                setExportModal({ target, format: 'pdf' });
              }}
              style={({ pressed }) => [styles.actionSheetRow, pressed && styles.actionSheetRowPressed]}
            >
              <View style={styles.rowIcon}>
                <Ionicons name="document-text-outline" size={20} color={colors.primaryDark} />
              </View>
              <View style={styles.actionSheetCopy}>
                <Text style={styles.actionSheetTitle}>Ekspor PDF</Text>
                <Text style={styles.actionSheetDesc}>Dokumen laporan siap cetak dan arsip</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} />
            </Pressable>
          </View>
        </View>
      </Modal>

      <ExportConfirmModal
        visible={Boolean(exportModal)}
        title={
          exportModal?.target === 'fines'
            ? 'Konfirmasi Ekspor Laporan Denda'
            : 'Konfirmasi Ekspor Rekap Kehadiran'
        }
        format={exportModal?.format ?? 'csv'}
        scopes={exportModal?.target === 'fines' ? fineScopeChoices : undefined}
        selectedScope={exportModal?.target === 'fines' ? exportScope : undefined}
        onSelectScope={exportModal?.target === 'fines' ? setExportScope : undefined}
        filenamePreview={exportFilename}
        recordCount={
          exportModal?.target === 'fines'
            ? selectedFinesForExport.length
            : attendanceRows.length
        }
        busy={exporting}
        onCancel={() => setExportModal(null)}
        onConfirm={() => void handleConfirmExport()}
      />

      <BottomNav />
    </SafeAreaView>
  );
}

function FilterChipGroup({
  label,
  options,
  selectedId,
  onSelect,
}: {
  label: string;
  options: { id: string; label: string }[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.filterGroup}>
      <Text style={styles.filterGroupLabel}>{label}</Text>
      <View style={styles.sheetChipWrap}>
        {options.map((opt) => {
          const selected = opt.id === selectedId;
          return (
            <Pressable
              key={opt.id || '__all'}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onSelect(opt.id)}
              style={({ pressed }) => [
                styles.subFilterPill,
                selected && styles.subFilterPillSelected,
                pressed && !selected && styles.subFilterPillPressed,
              ]}
            >
              <Text style={[styles.subFilterText, selected && styles.subFilterTextSelected]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function AuditLogRow({ log, bordered }: { log: AuditLogEntry; bordered: boolean }) {
  const actionLabel = AUDIT_ACTION_LABELS[log.action] ?? log.action;
  const paymentDiff =
    log.paymentStatusBefore || log.paymentStatusAfter
      ? `Payment: ${log.paymentStatusBefore ?? '-'} → ${log.paymentStatusAfter ?? '-'}`
      : null;
  const fineDiff =
    log.fineStatusBefore || log.fineStatusAfter
      ? `Denda: ${log.fineStatusBefore ?? '-'} → ${log.fineStatusAfter ?? '-'}`
      : null;

  return (
    <View style={[styles.auditRow, bordered && styles.rowBorder]}>
      <View style={styles.auditTop}>
        <Text style={styles.auditAction}>{actionLabel}</Text>
        <Text style={styles.auditTime}>{formatDateTime(log.createdAt)}</Text>
      </View>
      <Text style={styles.auditMeta}>
        Aktor: {log.actorUid} ({log.actorRole}) · Sumber: {log.source}
      </Text>
      {paymentDiff || fineDiff ? (
        <Text style={styles.auditDiff}>
          {[paymentDiff, fineDiff].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      <Text style={styles.auditRef} numberOfLines={2}>
        {log.gatewayOrderId ? `Order: ${log.gatewayOrderId} · ` : ''}
        {log.fineId ? `Denda: ${log.fineId}` : `Target: ${log.targetId}`}
        {log.reconciliationRequired ? ' · PERLU REKONSILIASI' : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  feedbackBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  feedbackTextWrap: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  feedbackSuccess: { backgroundColor: colors.successBg, borderColor: '#BBF7D0' },
  feedbackError: { backgroundColor: colors.dangerBg, borderColor: '#FECACA' },
  feedbackText: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 16,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12 },
  retryPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  retryPillText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 11.5 },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 16,
    backgroundColor: '#FAF6F8',
  },
  loadingText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 12.5 },
  overviewSection: { gap: spacing.md },
  statistikWrap: {
    paddingTop: 2,
  },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 2,
  },
  folderTab: {
    paddingTop: 10,
    paddingBottom: 9,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: '#F8EFF3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  folderTabPressed: { backgroundColor: colors.primarySofter },
  folderTabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  folderTabText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 12.5 },
  folderTabTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  folderCountPill: {
    minWidth: 20,
    height: 19,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: { backgroundColor: colors.primarySofter },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: { color: colors.primaryDark },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  toolbarCard: {
    borderRadius: 20,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    padding: spacing.md,
    gap: spacing.sm,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  searchInputWrap: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F5D6E3',
  },
  searchInput: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    paddingVertical: 8,
  },
  filterIconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterIconBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDark,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  activeChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: 2,
  },
  activeChip: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: '#F5D6E3',
  },
  activeChipText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  exportIconBtn: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F5D6E3',
  },
  exportIconBtnText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  pressed: { opacity: 0.85 },
  filterGroup: { gap: spacing.sm },
  filterGroupLabel: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  sheetChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  subFilterPill: {
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subFilterPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  subFilterPillPressed: { backgroundColor: colors.primarySofter },
  subFilterText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 14 },
  subFilterTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  dateRangeRow: { flexDirection: 'row', gap: spacing.sm },
  dateField: { flex: 1, gap: 6 },
  dateInput: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F5D6E3',
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(43, 18, 32, 0.36)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    maxHeight: '84%',
    gap: spacing.md,
  },
  actionSheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: '#E8C5D4',
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sheetTitle: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  sheetCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    maxHeight: 420,
  },
  sheetBodyContent: {
    gap: spacing.lg,
    paddingVertical: spacing.xs,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#F6DCE7',
  },
  sheetResetBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#F5D6E3',
    backgroundColor: '#FDF2F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetResetText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  sheetApplyBtn: {
    flex: 2,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  actionSheetRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: '#F6DCE7',
  },
  actionSheetRowPressed: {
    backgroundColor: colors.primarySofter,
  },
  actionSheetCopy: {
    flex: 1,
    gap: 2,
  },
  actionSheetTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  actionSheetDesc: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  srsNote: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    paddingHorizontal: 4,
  },
  groupedCard: {
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    overflow: 'hidden',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    backgroundColor: '#FDF0F5',
    borderBottomWidth: 1,
    borderBottomColor: '#F6DCE7',
  },
  groupedHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  groupedHeaderTitle: {
    color: colors.primaryDark,
    fontFamily: fonts.heading,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  headerCountPill: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCountText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  fineListItem: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: colors.surface,
  },
  fineListItemPressed: {
    backgroundColor: colors.primarySofter,
  },
  fineListBody: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  fineTopLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  fineStudentName: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 140,
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    lineHeight: 21,
  },
  fineSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  fineCourseShort: {
    flex: 1,
    minWidth: 0,
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  fineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: '#F7E6EE' },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fineCopy: { flex: 1, gap: 3 },
  sessionMetaTop: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  fineName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14.5, lineHeight: 20 },
  fineMeta: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  fineLab: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    fontVariant: ['tabular-nums'],
  },
  fineOrder: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  fineAmount: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 12 },
  percentPill: {
    minWidth: 46,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
  },
  percentText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  closedBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: '#FAF2F6',
  },
  closedBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  auditRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    gap: 3,
    backgroundColor: colors.surface,
  },
  auditTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  auditAction: { flex: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 13 },
  auditTime: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  auditMeta: { color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 11.5 },
  auditDiff: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 11.5 },
  auditRef: {
    color: colors.inkMuted,
    fontFamily: fonts.regular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  emptyCardBody: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
  emptyBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  emptyActionBtn: {
    marginTop: spacing.xs,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  emptyActionText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 12 },
});
