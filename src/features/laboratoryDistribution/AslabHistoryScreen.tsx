
import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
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

import BottomNav from '../../components/BottomNav';
import StatusBadge from '../../components/StatusBadge';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useClasses } from '../../hooks/useClasses';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useAslabReportingData } from '../../hooks/useReportingData';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { getCourseById } from '../../utils/academic';
import { formatDateLong, formatDateTime, formatTimeRange } from '../../utils/format';
import { getMeetingNumber } from '../../utils/session';
import { useAuthSession } from '../auth/AuthSessionContext';

import {
  FINE_STATUSES,
  FINE_STATUS_LABELS,
  type FineStatus,
} from '../payment/payment.types';
import { formatRupiah } from '../payment/payment.utils';

import {
  buildAttendanceRecapCsv,
  buildFinesCsv,
  buildReportFilename,
} from '../reporting/csvExporter';
import ExportConfirmModal, {
  type ExportScopeChoice,
} from '../reporting/ExportConfirmModal';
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

const PERIOD_OPTIONS: { key: ReportPeriodKey; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
  { key: 'custom', label: 'Tanggal' },
];

const SORT_OPTIONS: { key: FineSortKey; label: string }[] = [
  { key: 'date_desc', label: 'Terbaru' },
  { key: 'date_asc', label: 'Terlama' },
  { key: 'amount_desc', label: 'Nominal Tertinggi' },
  { key: 'amount_asc', label: 'Nominal Terendah' },
];

const FINE_STATUS_STYLE: Record<
  FineStatus,
  { label: string; bg: string; fg: string }
> = {
  unpaid: {
    label: FINE_STATUS_LABELS.unpaid,
    bg: colors.warningBg,
    fg: colors.warning,
  },
  pending: {
    label: FINE_STATUS_LABELS.pending,
    bg: colors.warningBg,
    fg: colors.warning,
  },
  paid: {
    label: FINE_STATUS_LABELS.paid,
    bg: colors.successBg,
    fg: colors.success,
  },
  failed: {
    label: FINE_STATUS_LABELS.failed,
    bg: colors.dangerBg,
    fg: colors.danger,
  },
  cancelled: {
    label: FINE_STATUS_LABELS.cancelled,
    bg: colors.neutralBg,
    fg: colors.neutral,
  },
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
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

  const courseCatalog = useAslabCourseCatalog(
    profile?.role === 'aslab' ? profile.uid : null,
  );

  const [activeTab, setActiveTab] = useState<HistoryTab>('denda');

  const [fineFilter, setFineFilter] =
    useState<FineFilterState>(DEFAULT_FINE_FILTER);

  const [showFilters, setShowFilters] = useState(false);

  const [attendanceFilter, setAttendanceFilter] =
    useState<AttendanceRecapFilterState>(
      DEFAULT_ATTENDANCE_RECAP_FILTER,
    );

  const [showAttendanceFilters, setShowAttendanceFilters] = useState(false);

  const [exportModal, setExportModal] =
    useState<ExportModalState | null>(null);

  const [exportScope, setExportScope] =
    useState<ExportScopeOption>('filtered');

  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const labNameById = useMemo(
    () => new Map(laboratories.data.map((lab) => [lab.id, lab.name])),
    [laboratories.data],
  );

  const courseNameById = useMemo(() => {
    const map = new Map<string, string>();

    courseCatalog.data.forEach((course) => {
      map.set(course.id, course.name);
    });

    sessions.forEach((session) => {
      if (
        session.courseId &&
        session.practicumName &&
        !map.has(session.courseId)
      ) {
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
        .sort(
          (a, b) =>
            Date.parse(b.startsAt) - Date.parse(a.startsAt),
        ),
    [sessions],
  );

  // Pilihan filter unik dari data aktual Firestore.
  const classOptions = useMemo(() => {
    const map = new Map<string, string>();

    classes.forEach((item) => {
      map.set(item.id, `Kelas ${item.className}`);
    });

    allEnrichedFines.forEach((fine) => {
      if (fine.classId && !map.has(fine.classId)) {
        map.set(fine.classId, `Kelas ${fine.className}`);
      }
    });

    return [...map.entries()].map(([id, label]) => ({
      id,
      label,
    }));
  }, [classes, allEnrichedFines]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, string>();

    courseNameById.forEach((name, id) => {
      map.set(id, name);
    });

    allEnrichedFines.forEach((fine) => {
      if (fine.courseId && !map.has(fine.courseId)) {
        map.set(fine.courseId, fine.courseName);
      }
    });

    return [...map.entries()].map(([id, label]) => ({
      id,
      label,
    }));
  }, [courseNameById, allEnrichedFines]);

  const sessionOptions = useMemo(
    () =>
      sessions
        .filter(
          (session) =>
            (!fineFilter.classId ||
              session.classId === fineFilter.classId) &&
            (!fineFilter.courseId ||
              session.courseId === fineFilter.courseId),
        )
        .map((session) => ({
          id: session.id,
          label: `${session.practicumName} · Kls ${session.className} (P${getMeetingNumber(session, sessions)})`,
        })),
    [sessions, fineFilter.classId, fineFilter.courseId],
  );

  const hasActiveFineFilter = Boolean(
    fineFilter.searchQuery.trim() ||
      fineFilter.classId ||
      fineFilter.courseId ||
      fineFilter.sessionId ||
      fineFilter.status !== 'all' ||
      fineFilter.period !== 'semua' ||
      fineFilter.dateFrom ||
      fineFilter.dateTo ||
      fineFilter.sortBy !== 'date_desc',
  );

  const hasActiveAttendanceFilter = Boolean(
    attendanceFilter.searchQuery.trim() ||
      attendanceFilter.classId ||
      attendanceFilter.courseId ||
      attendanceFilter.dateFrom ||
      attendanceFilter.dateTo,
  );

  // Data denda untuk pilihan cakupan ekspor.
  const classOnlyFines = useMemo(
    () =>
      fineFilter.classId
        ? allEnrichedFines.filter(
            (item) => item.classId === fineFilter.classId,
          )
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
    [
      allEnrichedFines,
      fineFilter.period,
      fineFilter.dateFrom,
      fineFilter.dateTo,
    ],
  );

  const selectedFinesForExport = useMemo(() => {
    if (exportScope === 'all') return allEnrichedFines;
    if (exportScope === 'by_class') return classOnlyFines;
    if (exportScope === 'by_period') return periodOnlyFines;
    return filteredFines;
  }, [
    exportScope,
    allEnrichedFines,
    classOnlyFines,
    periodOnlyFines,
    filteredFines,
  ]);

  const fineScopeChoices: ExportScopeChoice[] = useMemo(() => {
    const classLabel = fineFilter.classId
      ? classOptions.find((item) => item.id === fineFilter.classId)
          ?.label ?? fineFilter.classId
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
        description:
          'Hanya denda pada kelas terpilih tanpa filter status/pencarian.',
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
        return (
          classOptions.find(
            (item) => item.id === attendanceFilter.classId,
          )?.label ?? 'Kelas'
        );
      }

      if (attendanceFilter.courseId) {
        return (
          courseOptions.find(
            (item) => item.id === attendanceFilter.courseId,
          )?.label ?? 'Praktikum'
        );
      }

      return 'Semua_Kelas';
    }

    if (exportScope === 'all') return 'Semua_Praktikum';

    if (exportScope === 'by_class' && fineFilter.classId) {
      return (
        classOptions.find(
          (item) => item.id === fineFilter.classId,
        )?.label ?? 'Kelas'
      );
    }

    if (fineFilter.courseId) {
      return (
        courseOptions.find(
          (item) => item.id === fineFilter.courseId,
        )?.label ?? 'Praktikum'
      );
    }

    if (fineFilter.classId) {
      return (
        classOptions.find(
          (item) => item.id === fineFilter.classId,
        )?.label ?? 'Kelas'
      );
    }

    return 'Semua_Praktikum';
  }, [
    exportModal,
    exportScope,
    attendanceFilter,
    fineFilter,
    classOptions,
    courseOptions,
  ]);

  const exportFilename = useMemo(() => {
    if (!exportModal) return '';

    return buildReportFilename({
      prefix:
        exportModal.target === 'fines'
          ? 'Laporan_Denda'
          : 'Rekap_Kehadiran',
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
          const stats = computeFinancialStatistics(
            targetRecords,
            reporting.payments,
          );

          const courseLabel =
            fineFilter.courseId && exportScope !== 'all'
              ? courseOptions.find(
                  (item) => item.id === fineFilter.courseId,
                )?.label ?? 'Semua Mata Praktikum'
              : 'Semua Mata Praktikum';

          const classLabel =
            fineFilter.classId &&
            (exportScope === 'filtered' ||
              exportScope === 'by_class')
              ? classOptions.find(
                  (item) => item.id === fineFilter.classId,
                )?.label ?? 'Semua Kelas'
              : 'Semua Kelas';

          const periodLabel =
            exportScope === 'all' || exportScope === 'by_class'
              ? 'Semua Periode'
              : resolvePeriodRange(fineFilter).label;

          const scopeDesc =
            fineScopeChoices.find(
              (item) => item.key === exportScope,
            )?.label ?? 'Sesuai filter';

          const pdfBytes = buildFinesReportPdf(
            targetRecords,
            stats,
            {
              courseLabel,
              classLabel,
              periodLabel,
              scopeDescription: scopeDesc,
              generatedByName: profile?.name,
              generatedByRole:
                profile?.role === 'aslab'
                  ? 'Asisten Laboratorium'
                  : profile?.role,
            },
          );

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
          const pdfBytes = buildAttendanceRecapPdf(
            attendanceRows,
            {
              courseLabel: attendanceFilter.courseId
                ? courseOptions.find(
                    (item) => item.id === attendanceFilter.courseId,
                  )?.label ?? 'Semua Mata Praktikum'
                : 'Semua Mata Praktikum',

              classLabel: attendanceFilter.classId
                ? classOptions.find(
                    (item) => item.id === attendanceFilter.classId,
                  )?.label ?? 'Semua Kelas'
                : 'Semua Kelas',

              periodLabel:
                attendanceFilter.dateFrom ||
                attendanceFilter.dateTo
                  ? `${attendanceFilter.dateFrom || '...'} s.d. ${attendanceFilter.dateTo || '...'}`
                  : 'Semua Periode',

              generatedByName: profile?.name,
              generatedByRole:
                profile?.role === 'aslab'
                  ? 'Asisten Laboratorium'
                  : profile?.role,
            },
          );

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
        message: `File ${exportFilename} berhasil dibuat.`,
      });
    } catch (error) {
      setExportModal(null);
      setFeedback({
        tone: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Ekspor file gagal diproses.',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView
      style={styles.container}
      edges={['top', 'left', 'right']}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <View style={styles.topBarCopy}>
          <Text style={styles.eyebrow}>Administrasi Aslab</Text>
          <Text style={styles.headerTitle}>Riwayat &amp; Denda</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Muat ulang data laporan"
          onPress={reporting.retry}
          style={styles.refreshBtn}
        >
          <Ionicons
            name="refresh"
            size={18}
            color={colors.primaryDark}
          />
        </Pressable>
      </View>

      {/* Navigasi 4 Tab */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabBarWrap}
        contentContainerStyle={styles.tabStrip}
      >
        {([
          {
            key: 'denda',
            label: `Denda (${filteredFines.length})`,
          },
          {
            key: 'statistik',
            label: 'Statistik',
          },
          {
            key: 'kehadiran',
            label: `Kehadiran (${attendanceRows.length})`,
          },
          {
            key: 'audit',
            label: `Audit (${reporting.auditLogs.length})`,
          },
        ] as const).map((item) => {
          const active = item.key === activeTab;

          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveTab(item.key)}
              style={[
                styles.tabItem,
                active && styles.tabItemActive,
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  active && styles.tabTextActive,
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {feedback ? (
          <View
            style={[
              styles.feedbackBanner,
              feedback.tone === 'success'
                ? styles.feedbackSuccess
                : styles.feedbackError,
            ]}
          >
            <Ionicons
              name={
                feedback.tone === 'success'
                  ? 'checkmark-circle'
                  : 'alert-circle'
              }
              size={18}
              color={
                feedback.tone === 'success'
                  ? colors.success
                  : colors.danger
              }
            />

            <Text style={styles.feedbackText}>
              {feedback.message}
            </Text>

            <Pressable
              onPress={() => setFeedback(null)}
              accessibilityLabel="Tutup pesan"
            >
              <Ionicons
                name="close"
                size={16}
                color={colors.textSecondary}
              />
            </Pressable>
          </View>
        ) : null}

        {reporting.error ? (
          <View style={styles.errorBanner}>
            <Ionicons
              name="cloud-offline-outline"
              size={18}
              color={colors.danger}
            />

            <Text style={styles.errorText}>
              {reporting.error}
            </Text>

            <Pressable
              onPress={reporting.retry}
              style={styles.retryLink}
            >
              <Text style={styles.retryLinkText}>
                Coba Lagi
              </Text>
            </Pressable>
          </View>
        ) : null}

        {reporting.loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>
              Memuat data aktual dari Firestore...
            </Text>
          </View>
        ) : null}

        {/* TAB 1: KEUANGAN DENDA */}
        {activeTab === 'denda' ? (
          <>
            <View style={styles.summaryPanel}>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLabel}>
                  Total denda aktif
                </Text>

                <Text style={styles.summaryValue}>
                  {formatRupiah(filteredStats.totalFineAmount)}
                </Text>

                <Text style={styles.summarySub}>
                  Lunas {formatRupiah(filteredStats.paidAmount)} (
                  {filteredStats.paidCount}) · Belum{' '}
                  {filteredStats.unpaidCount +
                    filteredStats.pendingCount +
                    filteredStats.failedCount}
                </Text>
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryRightCell}>
                <Text style={styles.summaryLabel}>Hasil</Text>
                <Text style={styles.summaryCount}>
                  {filteredFines.length}
                </Text>
                <Text style={styles.summarySub}>
                  dari {allEnrichedFines.length}
                </Text>
              </View>
            </View>

            {/* Pencarian, filter, dan ekspor */}
            <View style={styles.toolbarCard}>
              <View style={styles.searchRow}>
                <View style={styles.searchInputWrap}>
                  <Ionicons
                    name="search-outline"
                    size={17}
                    color={colors.textMuted}
                  />

                  <TextInput
                    style={styles.searchInput}
                    value={fineFilter.searchQuery}
                    onChangeText={(text) =>
                      setFineFilter((prev) => ({
                        ...prev,
                        searchQuery: text,
                      }))
                    }
                    placeholder="Cari nama praktikan, NIM, atau Order ID..."
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Cari nama praktikan atau NIM"
                  />

                  {fineFilter.searchQuery ? (
                    <Pressable
                      onPress={() =>
                        setFineFilter((prev) => ({
                          ...prev,
                          searchQuery: '',
                        }))
                      }
                      accessibilityLabel="Hapus pencarian"
                    >
                      <Ionicons
                        name="close-circle"
                        size={17}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  ) : null}
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowFilters((value) => !value)}
                  style={[
                    styles.filterToggleBtn,
                    showFilters && styles.filterToggleActive,
                  ]}
                >
                  <Ionicons
                    name="options-outline"
                    size={17}
                    color={
                      showFilters
                        ? colors.textOnPrimary
                        : colors.primaryDark
                    }
                  />

                  <Text
                    style={[
                      styles.filterToggleText,
                      showFilters && styles.filterToggleTextActive,
                    ]}
                  >
                    Filter
                  </Text>
                </Pressable>
              </View>

              <View style={styles.exportRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setExportScope('filtered');
                    setExportModal({
                      target: 'fines',
                      format: 'csv',
                    });
                  }}
                  style={styles.exportBtnSecondary}
                >
                  <Ionicons
                    name="grid-outline"
                    size={16}
                    color={colors.primaryDark}
                  />
                  <Text style={styles.exportBtnSecondaryText}>
                    Ekspor CSV
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setExportScope('filtered');
                    setExportModal({
                      target: 'fines',
                      format: 'pdf',
                    });
                  }}
                  style={styles.exportBtnPrimary}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={16}
                    color={colors.textOnPrimary}
                  />
                  <Text style={styles.exportBtnPrimaryText}>
                    Ekspor PDF
                  </Text>
                </Pressable>
              </View>

              {showFilters ? (
                <View style={styles.filterPanel}>
                  <FilterChipGroup
                    label="Periode"
                    options={PERIOD_OPTIONS.map((item) => ({
                      id: item.key,
                      label: item.label,
                    }))}
                    selectedId={fineFilter.period}
                    onSelect={(id) =>
                      setFineFilter((prev) => ({
                        ...prev,
                        period: id as ReportPeriodKey,
                      }))
                    }
                  />

                  {fineFilter.period === 'custom' ? (
                    <View style={styles.dateRangeRow}>
                      <View style={styles.dateField}>
                        <Text style={styles.filterGroupLabel}>
                          Dari (YYYY-MM-DD)
                        </Text>

                        <TextInput
                          style={styles.dateInput}
                          value={fineFilter.dateFrom}
                          onChangeText={(text) =>
                            setFineFilter((prev) => ({
                              ...prev,
                              dateFrom: text,
                            }))
                          }
                          placeholder="2026-11-01"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>

                      <View style={styles.dateField}>
                        <Text style={styles.filterGroupLabel}>
                          Sampai (YYYY-MM-DD)
                        </Text>

                        <TextInput
                          style={styles.dateInput}
                          value={fineFilter.dateTo}
                          onChangeText={(text) =>
                            setFineFilter((prev) => ({
                              ...prev,
                              dateTo: text,
                            }))
                          }
                          placeholder="2026-12-31"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                    </View>
                  ) : null}

                  <FilterChipGroup
                    label="Status Pembayaran"
                    options={[
                      { id: 'all', label: 'Semua' },
                      ...FINE_STATUSES.map((status) => ({
                        id: status,
                        label: FINE_STATUS_LABELS[status],
                      })),
                    ]}
                    selectedId={fineFilter.status}
                    onSelect={(id) =>
                      setFineFilter((prev) => ({
                        ...prev,
                        status: id as 'all' | FineStatus,
                      }))
                    }
                  />

                  {courseOptions.length > 0 ? (
                    <FilterChipGroup
                      label="Mata Praktikum"
                      options={[
                        { id: '', label: 'Semua' },
                        ...courseOptions,
                      ]}
                      selectedId={fineFilter.courseId}
                      onSelect={(id) =>
                        setFineFilter((prev) => ({
                          ...prev,
                          courseId: id,
                          sessionId: '',
                        }))
                      }
                    />
                  ) : null}

                  {classOptions.length > 0 ? (
                    <FilterChipGroup
                      label="Kelas"
                      options={[
                        { id: '', label: 'Semua' },
                        ...classOptions,
                      ]}
                      selectedId={fineFilter.classId}
                      onSelect={(id) =>
                        setFineFilter((prev) => ({
                          ...prev,
                          classId: id,
                          sessionId: '',
                        }))
                      }
                    />
                  ) : null}

                  {sessionOptions.length > 0 ? (
                    <FilterChipGroup
                      label="Sesi / Pertemuan"
                      options={[
                        { id: '', label: 'Semua' },
                        ...sessionOptions,
                      ]}
                      selectedId={fineFilter.sessionId}
                      onSelect={(id) =>
                        setFineFilter((prev) => ({
                          ...prev,
                          sessionId: id,
                        }))
                      }
                    />
                  ) : null}

                  <FilterChipGroup
                    label="Urutkan"
                    options={SORT_OPTIONS.map((item) => ({
                      id: item.key,
                      label: item.label,
                    }))}
                    selectedId={fineFilter.sortBy}
                    onSelect={(id) =>
                      setFineFilter((prev) => ({
                        ...prev,
                        sortBy: id as FineSortKey,
                      }))
                    }
                  />

                  {hasActiveFineFilter ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setFineFilter(DEFAULT_FINE_FILTER)
                      }
                      style={styles.resetBtn}
                    >
                      <Ionicons
                        name="refresh-outline"
                        size={15}
                        color={colors.danger}
                      />
                      <Text style={styles.resetBtnText}>
                        Reset Semua Filter
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Daftar denda */}
            {!reporting.loading && filteredFines.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="receipt-outline"
                  size={32}
                  color={colors.primary}
                />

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
                    onPress={() =>
                      setFineFilter(DEFAULT_FINE_FILTER)
                    }
                    style={styles.emptyActionBtn}
                  >
                    <Text style={styles.emptyActionText}>
                      Reset Filter
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.flatList}>
                {filteredFines.map((fine, index) => {
                  const badge = FINE_STATUS_STYLE[fine.fineStatus];

                  return (
                    <View
                      key={fine.fineId}
                      style={[
                        styles.fineRow,
                        index > 0 && styles.rowBorder,
                      ]}
                    >
                      <View style={styles.fineCopy}>
                        <Text
                          style={styles.fineName}
                          numberOfLines={1}
                        >
                          {fine.studentName}
                          {fine.studentCode !== '-'
                            ? ` · ${fine.studentCode}`
                            : ''}
                        </Text>

                        <Text
                          style={styles.fineMeta}
                          numberOfLines={2}
                        >
                          {fine.courseName} · Kelas {fine.className} ·{' '}
                          {fine.sessionLabel}
                        </Text>

                        <Text
                          style={styles.fineLab}
                          numberOfLines={2}
                        >
                          {fine.reason} · {formatDateLong(fine.createdAt)}
                        </Text>

                        {fine.orderId ? (
                          <Text
                            style={styles.fineOrder}
                            numberOfLines={1}
                          >
                            Order: {fine.orderId}
                            {fine.paidAt
                              ? ` · Bayar ${formatDateTime(fine.paidAt)}`
                              : ''}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.fineRight}>
                        <Text style={styles.fineAmount}>
                          {formatRupiah(fine.amount)}
                        </Text>

                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: badge.bg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              { color: badge.fg },
                            ]}
                          >
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        {/* TAB 2: STATISTIK KEUANGAN */}
        {activeTab === 'statistik' ? (
          <FinancialCharts stats={filteredStats} />
        ) : null}

        {/* TAB 3: REKAP KEHADIRAN */}
        {activeTab === 'kehadiran' ? (
          <>
            <View style={styles.toolbarCard}>
              <View style={styles.searchRow}>
                <View style={styles.searchInputWrap}>
                  <Ionicons
                    name="search-outline"
                    size={17}
                    color={colors.textMuted}
                  />

                  <TextInput
                    style={styles.searchInput}
                    value={attendanceFilter.searchQuery}
                    onChangeText={(text) =>
                      setAttendanceFilter((prev) => ({
                        ...prev,
                        searchQuery: text,
                      }))
                    }
                    placeholder="Cari nama praktikan atau NIM..."
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setShowAttendanceFilters((value) => !value)
                  }
                  style={[
                    styles.filterToggleBtn,
                    showAttendanceFilters &&
                      styles.filterToggleActive,
                  ]}
                >
                  <Ionicons
                    name="options-outline"
                    size={17}
                    color={
                      showAttendanceFilters
                        ? colors.textOnPrimary
                        : colors.primaryDark
                    }
                  />

                  <Text
                    style={[
                      styles.filterToggleText,
                      showAttendanceFilters &&
                        styles.filterToggleTextActive,
                    ]}
                  >
                    Filter
                  </Text>
                </Pressable>
              </View>

              <View style={styles.exportRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setExportModal({
                      target: 'attendance',
                      format: 'csv',
                    })
                  }
                  style={styles.exportBtnSecondary}
                >
                  <Ionicons
                    name="grid-outline"
                    size={16}
                    color={colors.primaryDark}
                  />
                  <Text style={styles.exportBtnSecondaryText}>
                    Ekspor CSV
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setExportModal({
                      target: 'attendance',
                      format: 'pdf',
                    })
                  }
                  style={styles.exportBtnPrimary}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={16}
                    color={colors.textOnPrimary}
                  />
                  <Text style={styles.exportBtnPrimaryText}>
                    Ekspor PDF
                  </Text>
                </Pressable>
              </View>

              {showAttendanceFilters ? (
                <View style={styles.filterPanel}>
                  {courseOptions.length > 0 ? (
                    <FilterChipGroup
                      label="Mata Praktikum"
                      options={[
                        { id: '', label: 'Semua' },
                        ...courseOptions,
                      ]}
                      selectedId={attendanceFilter.courseId}
                      onSelect={(id) =>
                        setAttendanceFilter((prev) => ({
                          ...prev,
                          courseId: id,
                        }))
                      }
                    />
                  ) : null}

                  {classOptions.length > 0 ? (
                    <FilterChipGroup
                      label="Kelas"
                      options={[
                        { id: '', label: 'Semua' },
                        ...classOptions,
                      ]}
                      selectedId={attendanceFilter.classId}
                      onSelect={(id) =>
                        setAttendanceFilter((prev) => ({
                          ...prev,
                          classId: id,
                        }))
                      }
                    />
                  ) : null}

                  <View style={styles.dateRangeRow}>
                    <View style={styles.dateField}>
                      <Text style={styles.filterGroupLabel}>
                        Dari (YYYY-MM-DD)
                      </Text>

                      <TextInput
                        style={styles.dateInput}
                        value={attendanceFilter.dateFrom}
                        onChangeText={(text) =>
                          setAttendanceFilter((prev) => ({
                            ...prev,
                            dateFrom: text,
                          }))
                        }
                        placeholder="2026-11-01"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>

                    <View style={styles.dateField}>
                      <Text style={styles.filterGroupLabel}>
                        Sampai (YYYY-MM-DD)
                      </Text>

                      <TextInput
                        style={styles.dateInput}
                        value={attendanceFilter.dateTo}
                        onChangeText={(text) =>
                          setAttendanceFilter((prev) => ({
                            ...prev,
                            dateTo: text,
                          }))
                        }
                        placeholder="2026-12-31"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </View>

                  {hasActiveAttendanceFilter ? (
                    <Pressable
                      onPress={() =>
                        setAttendanceFilter(
                          DEFAULT_ATTENDANCE_RECAP_FILTER,
                        )
                      }
                      style={styles.resetBtn}
                    >
                      <Ionicons
                        name="refresh-outline"
                        size={15}
                        color={colors.danger}
                      />
                      <Text style={styles.resetBtnText}>
                        Reset Filter Kehadiran
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>

            <Text style={styles.srsNote}>
              Aturan SRS: Izin dicatat terpisah (tidak dihitung Hadir).
              Tidak Hadir dihitung pada sesi berstatus ditutup.
            </Text>

            {attendanceRows.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="people-outline"
                  size={32}
                  color={colors.primary}
                />

                <Text style={styles.emptyTitle}>
                  Belum ada data rekap kehadiran
                </Text>

                <Text style={styles.emptyBody}>
                  Data enrollment dan presensi Firestore pada filter
                  terpilih akan muncul di sini.
                </Text>
              </View>
            ) : (
              <View style={styles.flatList}>
                {attendanceRows.map((row, index) => (
                  <View
                    key={row.key}
                    style={[
                      styles.attendanceRow,
                      index > 0 && styles.rowBorder,
                    ]}
                  >
                    <View style={styles.fineCopy}>
                      <Text
                        style={styles.fineName}
                        numberOfLines={1}
                      >
                        {row.studentName}
                        {row.studentCode !== '-'
                          ? ` · ${row.studentCode}`
                          : ''}
                      </Text>

                      <Text
                        style={styles.fineMeta}
                        numberOfLines={1}
                      >
                        {row.courseName} · Kelas {row.className}
                      </Text>

                      <Text style={styles.fineLab}>
                        Sesi: {row.totalSessions} · Hadir:{' '}
                        {row.hadirCount} · Izin: {row.izinCount} ·
                        Tidak Hadir: {row.tidakHadirCount}
                      </Text>
                    </View>

                    <View style={styles.percentPill}>
                      <Text style={styles.percentText}>
                        {row.attendancePercent}%
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : null}

        {/* TAB 4: AUDIT LOG */}
        {activeTab === 'audit' ? (
          <>
            <Text style={styles.sectionHeading}>
              Audit Log Denda &amp; Pembayaran (
              {reporting.auditLogs.length})
            </Text>

            {reporting.auditLogs.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={30}
                  color={colors.primary}
                />

                <Text style={styles.emptyTitle}>
                  Belum ada catatan audit
                </Text>

                <Text style={styles.emptyBody}>
                  Setiap perubahan status pembayaran, webhook Midtrans,
                  verifikasi, dan pembatalan denda tercatat otomatis
                  oleh backend.
                </Text>
              </View>
            ) : (
              <View style={styles.flatList}>
                {reporting.auditLogs
                  .slice(0, 50)
                  .map((log, index) => (
                    <AuditLogRow
                      key={log.id}
                      log={log}
                      bordered={index > 0}
                    />
                  ))}
              </View>
            )}

            <Text style={styles.sectionHeading}>
              Aktivitas Sesi Selesai ({closedSessions.length})
            </Text>

            {closedSessions.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="time-outline"
                  size={30}
                  color={colors.primary}
                />

                <Text style={styles.emptyTitle}>
                  Belum ada sesi selesai
                </Text>

                <Text style={styles.emptyBody}>
                  Sesi praktikum yang telah ditutup akan tercatat di sini.
                </Text>
              </View>
            ) : (
              <View style={styles.sessionList}>
                {closedSessions.slice(0, 20).map((session) => {
                  const course = getCourseById(session.courseId);

                  const labLabel = session.laboratoryId
                    ? labNameById.get(session.laboratoryId)
                    : undefined;

                  return (
                    <View
                      key={session.id}
                      style={styles.card}
                    >
                      <View style={styles.cardTop}>
                        <View style={styles.cardCopy}>
                          <Text style={styles.cardEyebrow}>
                            {course
                              ? `Semester ${course.semester} · `
                              : ''}
                            Pertemuan{' '}
                            {getMeetingNumber(session, sessions)}
                            {labLabel ? ` · ${labLabel}` : ''}
                          </Text>

                          <Text style={styles.cardTitle}>
                            {session.practicumName}
                          </Text>

                          <Text style={styles.cardMeta}>
                            Kelas {session.className}
                          </Text>
                        </View>

                        <StatusBadge status={session.status} />
                      </View>

                      <View style={styles.metaRow}>
                        <View style={styles.metaItem}>
                          <Ionicons
                            name="calendar-outline"
                            size={14}
                            color={colors.primary}
                          />

                          <Text style={styles.metaText}>
                            {formatDateLong(session.startsAt)}
                          </Text>
                        </View>

                        <View style={styles.metaItem}>
                          <Ionicons
                            name="time-outline"
                            size={14}
                            color={colors.primary}
                          />

                          <Text style={styles.metaText}>
                            {formatTimeRange(
                              session.startsAt,
                              session.endsAt,
                            )}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>

      <ExportConfirmModal
        visible={Boolean(exportModal)}
        title={
          exportModal?.target === 'fines'
            ? 'Konfirmasi Ekspor Laporan Denda'
            : 'Konfirmasi Ekspor Rekap Kehadiran'
        }
        format={exportModal?.format ?? 'csv'}
        scopes={
          exportModal?.target === 'fines'
            ? fineScopeChoices
            : undefined
        }
        selectedScope={
          exportModal?.target === 'fines'
            ? exportScope
            : undefined
        }
        onSelectScope={
          exportModal?.target === 'fines'
            ? setExportScope
            : undefined
        }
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {options.map((option) => {
          const active = option.id === selectedId;

          return (
            <Pressable
              key={option.id || '__all'}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(option.id)}
              style={[
                styles.chip,
                active && styles.chipActive,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  active && styles.chipTextActive,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function AuditLogRow({
  log,
  bordered,
}: {
  log: AuditLogEntry;
  bordered: boolean;
}) {
  const actionLabel =
    AUDIT_ACTION_LABELS[log.action] ?? log.action;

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
        <Text style={styles.auditTime}>
          {formatDateTime(log.createdAt)}
        </Text>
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
        {log.gatewayOrderId
          ? `Order: ${log.gatewayOrderId} · `
          : ''}
        {log.fineId
          ? `Denda: ${log.fineId}`
          : `Target: ${log.targetId}`}
        {log.reconciliationRequired
          ? ' · PERLU REKONSILIASI'
          : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
  },

  topBarCopy: {
    gap: 1,
  },

  eyebrow: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },

  headerTitle: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 22,
  },

  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabBarWrap: {
    flexGrow: 0,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  tabStrip: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },

  tabItem: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },

  tabItemActive: {
    borderBottomColor: colors.primary,
  },

  tabText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },

  tabTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },

  content: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },

  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },

  feedbackSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },

  feedbackError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },

  feedbackText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },

  errorText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },

  retryLink: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },

  retryLinkText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 13,
  },

  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },

  loadingText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },

  summaryPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  summaryCell: {
    flex: 1.6,
    gap: 2,
  },

  summaryRightCell: {
    flex: 0.7,
    alignItems: 'flex-end',
    gap: 2,
  },

  summaryDivider: {
    width: 1,
    height: 46,
    backgroundColor: colors.border,
    marginHorizontal: spacing.md,
  },

  summaryLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  summaryValue: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },

  summaryCount: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 24,
    fontVariant: ['tabular-nums'],
  },

  summarySub: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },

  toolbarCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },

  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },

  searchInputWrap: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundAlt,
  },

  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    paddingVertical: 8,
  },

  filterToggleBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primarySofter,
  },

  filterToggleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  filterToggleText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
  },

  filterToggleTextActive: {
    color: colors.textOnPrimary,
  },

  exportRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },

  exportBtnSecondary: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primarySofter,
  },

  exportBtnSecondaryText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
  },

  exportBtnPrimary: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },

  exportBtnPrimaryText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },

  filterPanel: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  filterGroup: {
    gap: 4,
  },

  filterGroupLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },

  chipRow: {
    gap: spacing.xs,
    paddingVertical: 2,
  },

  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },

  chipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },

  chipText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  chipTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },

  dateRangeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },

  dateField: {
    flex: 1,
    gap: 4,
  },

  dateInput: {
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundAlt,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
  },

  resetBtn: {
    alignSelf: 'flex-start',
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
  },

  resetBtnText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 13,
  },

  srsNote: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },

  flatList: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },

  fineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
  },

  attendanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },

  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  fineCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },

  fineName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
  },

  fineMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  fineLab: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },

  fineOrder: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    marginTop: 2,
  },

  fineRight: {
    alignItems: 'flex-end',
    gap: 5,
  },

  fineAmount: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },

  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },

  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 11,
  },

  percentPill: {
    minWidth: 58,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
  },

  percentText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },

  sectionHeading: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 16,
    marginTop: spacing.xs,
  },

  auditRow: {
    padding: spacing.md,
    gap: 3,
  },

  auditTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },

  auditAction: {
    color: colors.primaryDeep,
    fontFamily: fonts.bold,
    fontSize: 13,
    flex: 1,
  },

  auditTime: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 11,
  },

  auditMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  auditDiff: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  auditRef: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 11,
  },

  sessionList: {
    gap: spacing.sm,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
    ...shadows.card,
  },

  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },

  cardCopy: {
    flex: 1,
    gap: 2,
  },

  cardEyebrow: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },

  cardTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },

  cardMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },

  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },

  metaText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },

  emptyCard: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    gap: spacing.xs,
  },

  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },

  emptyBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },

  emptyActionBtn: {
    minHeight: 40,
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },

  emptyActionText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
});
