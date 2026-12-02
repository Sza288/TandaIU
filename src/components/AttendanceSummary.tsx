import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AttendanceDetailModal from './AttendanceDetailModal';
import {
  filterAttendanceRecords,
  getAttendanceBadgeMeta,
  getLinkedFinesForRecord,
  resolveStoredLateMinutes,
  summarizeAttendanceLateness,
  type AttendanceMonitorFilter,
} from '../features/assistant/lateAttendance.utils';
import { FINE_STATUS_LABELS, type Fine } from '../features/payment/payment.types';
import { formatRupiah } from '../features/payment/payment.utils';
import {
  attendanceServiceMode,
  subscribeToAttendance,
  type AttendanceRecord,
} from '../services/attendanceService';
import { colors, fonts, radius, shadows, spacing } from '../theme';
import { formatTime } from '../utils/format';

type Props = {
  sessionId: string;
  sessionStartsAt?: string;
  title?: string;
  emptyMessage?: string;
  showStats?: boolean;
  onCancelAttendance?: (record: AttendanceRecord, reason: string) => void;
};

type ListenerState = {
  records: AttendanceRecord[];
  loading: boolean;
  error: string | null;
};

export default function AttendanceSummary({
  sessionId,
  sessionStartsAt,
  title = 'Rekap Presensi',
  emptyMessage = 'Belum ada praktikan yang melakukan presensi pada sesi ini.',
  showStats = true,
  onCancelAttendance,
}: Props) {
  const [state, setState] = useState<ListenerState>({
    records: [],
    loading: true,
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const [detailRecord, setDetailRecord] = useState<AttendanceRecord | null>(null);
  const [sessionFines, setSessionFines] = useState<Fine[]>([]);
  const [activeFilter, setActiveFilter] = useState<AttendanceMonitorFilter>('all');

  useEffect(() => {
    let active = true;

    const unsubscribe = subscribeToAttendance(
      sessionId,
      (records) => {
        if (!active) return;
        setState({ records, loading: false, error: null });
      },
      (message) => {
        if (!active) return;
        setState({ records: [], loading: false, error: message });
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [sessionId, reloadKey]);

  // S4-UI-18: Baca ringkasan tagihan denda sesi ini secara read-only (hanya koleksi `fines`, bukan `payments`).
  useEffect(() => {
    if (attendanceServiceMode !== 'firestore' || !sessionId) return undefined;
    let active = true;
    let unsub: (() => void) | null = null;

    void import('../services/paymentService')
      .then(({ subscribeToSessionFines }) => {
        if (!active) return;
        unsub = subscribeToSessionFines(
          sessionId,
          (fines) => {
            if (active) setSessionFines(fines);
          },
          () => {
            // Bila akun tidak memiliki scope denda sesi ini, abaikan secara aman tanpa merusak rekap presensi.
            if (active) setSessionFines([]);
          },
        );
      })
      .catch(() => {
        if (active) setSessionFines([]);
      });

    return () => {
      active = false;
      unsub?.();
    };
  }, [sessionId, reloadKey]);

  const stats = useMemo(
    () => summarizeAttendanceLateness(state.records),
    [state.records],
  );

  const filteredRecords = useMemo(
    () => filterAttendanceRecords(state.records, activeFilter),
    [state.records, activeFilter],
  );

  const filterOptions = useMemo(
    () => [
      { key: 'all' as const, label: `Semua (${stats.total})` },
      { key: 'terlambat' as const, label: `Terlambat (${stats.terlambat})` },
      { key: 'tepat_waktu' as const, label: `Tepat Waktu (${stats.tepatWaktu})` },
      { key: 'izin' as const, label: `Izin (${stats.izin})` },
      ...(stats.dibatalkan > 0
        ? [{ key: 'dibatalkan' as const, label: `Dibatalkan (${stats.dibatalkan})` }]
        : []),
    ],
    [stats],
  );

  const detailFines = useMemo(
    () => (detailRecord ? getLinkedFinesForRecord(detailRecord, sessionFines) : []),
    [detailRecord, sessionFines],
  );

  return (
    <>
      <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>REALTIME</Text>
          <Text style={styles.title}>{title}</Text>
        </View>
        <View style={styles.livePill}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>Live</Text>
        </View>
      </View>

      {showStats ? (
        <>
          <View style={styles.statsRow}>
            <View style={[styles.statBox, styles.statBoxHadir]}>
              <Text style={[styles.statValue, styles.statValueHadir]}>{stats.tepatWaktu}</Text>
              <Text style={styles.statLabel}>Tepat Waktu</Text>
            </View>
            <View style={[styles.statBox, styles.statBoxTerlambat]}>
              <Text style={[styles.statValue, styles.statValueTerlambat]}>{stats.terlambat}</Text>
              <Text style={styles.statLabel}>Terlambat</Text>
            </View>
            <View style={[styles.statBox, styles.statBoxIzin]}>
              <Text style={[styles.statValue, styles.statValueIzin]}>{stats.izin}</Text>
              <Text style={styles.statLabel}>Izin</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{stats.dibatalkan}</Text>
              <Text style={styles.statLabel}>Dibatalkan</Text>
            </View>
          </View>
          {stats.belumDievaluasi > 0 ? (
            <View style={styles.pendingEvalNotice}>
              <Ionicons name="information-circle-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.pendingEvalText}>
                {stats.belumDievaluasi} presensi hadir belum memiliki evaluasi keterlambatan dari
                backend.
              </Text>
            </View>
          ) : null}
        </>
      ) : null}

      {!state.loading && !state.error && state.records.length > 0 ? (
        <View style={styles.filterRow} accessibilityRole="tablist">
          {filterOptions.map((option) => {
            const selected = activeFilter === option.key;
            const isLateChip = option.key === 'terlambat';
            return (
              <Pressable
                key={option.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter ${option.label}`}
                onPress={() => setActiveFilter(option.key)}
                style={({ pressed }) => [
                  styles.filterChip,
                  selected && (isLateChip ? styles.filterChipLateActive : styles.filterChipActive),
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selected && styles.filterChipTextActive,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {state.loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Memuat rekap presensi...</Text>
        </View>
      ) : state.error ? (
        <View style={styles.centerState}>
          <Ionicons name="cloud-offline-outline" size={30} color={colors.danger} />
          <Text style={styles.stateTitle}>Rekap tidak dapat dimuat</Text>
          <Text style={styles.stateText}>{state.error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Coba muat ulang rekap presensi"
            onPress={() => {
              setState({ records: [], loading: true, error: null });
              setReloadKey((value) => value + 1);
            }}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
          >
            <Text style={styles.retryText}>Coba Lagi</Text>
          </Pressable>
        </View>
      ) : state.records.length === 0 ? (
        <View style={styles.centerState}>
          <Ionicons name="people-outline" size={30} color={colors.textSecondary} />
          <Text style={styles.stateTitle}>Belum ada presensi</Text>
          <Text style={styles.stateText}>{emptyMessage}</Text>
        </View>
      ) : filteredRecords.length === 0 ? (
        <View style={styles.centerState}>
          <Ionicons name="filter-outline" size={28} color={colors.textSecondary} />
          <Text style={styles.stateTitle}>
            {activeFilter === 'terlambat'
              ? 'Tidak ada praktikan terlambat'
              : 'Tidak ada data untuk filter ini'}
          </Text>
          <Text style={styles.stateText}>
            {activeFilter === 'terlambat'
              ? 'Belum ada presensi yang terdeteksi terlambat oleh backend pada sesi ini.'
              : 'Pilih filter lain untuk melihat daftar presensi praktikan.'}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {filteredRecords.map((record) => {
            const isCancelled = record.status === 'dibatalkan';
            const badge = getAttendanceBadgeMeta(record);
            const linkedFines = getLinkedFinesForRecord(record, sessionFines);
            const primaryFine = linkedFines[0] ?? null;
            const lateMinutes = resolveStoredLateMinutes(record, primaryFine);
            const badgeContainerStyle = badge.tone === 'danger'
              ? styles.badgeTerlambat
              : badge.tone === 'success'
                ? styles.badgeHadir
                : badge.tone === 'neutral'
                  ? styles.badgeNeutral
                  : styles.badgeIzin;
            const badgeIconName = badge.tone === 'danger'
              ? 'alert-circle'
              : badge.tone === 'success'
                ? 'checkmark-circle'
                : badge.tone === 'neutral'
                  ? 'close-circle-outline'
                  : 'document-text-outline';
            const badgeIconColor = badge.tone === 'danger'
              ? colors.danger
              : badge.tone === 'success'
                ? '#15803d'
                : badge.tone === 'neutral'
                  ? colors.textSecondary
                  : colors.primaryDark;
            const badgeLabelStyle = badge.tone === 'danger'
              ? styles.badgeTextTerlambat
              : badge.tone === 'success'
                ? styles.badgeTextHadir
                : badge.tone === 'neutral'
                  ? styles.badgeTextNeutral
                  : styles.badgeTextIzin;
            return (
              <View key={record.id} style={styles.row}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {record.praktikanName.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.name}>{record.praktikanName}</Text>
                  <Text style={styles.time}>
                    {record.attendedAt
                      ? `Check-in pukul ${formatTime(record.attendedAt)} WIB`
                      : 'Waktu presensi tidak tercatat'}
                  </Text>
                  {record.status === 'hadir' && record.lateStatus === 'terlambat' ? (
                    <Text style={styles.lateDetail}>
                      {lateMinutes !== null && lateMinutes > 0
                        ? `Terlambat ${lateMinutes} menit dari batas toleransi`
                        : 'Terlambat (tercatat oleh backend)'}
                    </Text>
                  ) : null}
                  {record.attendanceMethod ? (
                    <Text style={styles.time}>
                      Metode {record.attendanceMethod === 'qr' ? 'QR Asprak' : 'Lokasi'}
                    </Text>
                  ) : null}
                  {typeof record.distanceMeters === 'number' ? (
                    <Text style={styles.time}>Jarak {Math.round(record.distanceMeters)} m</Text>
                  ) : null}
                  {typeof record.accuracyMeters === 'number' ? (
                    <Text style={styles.time}>Akurasi {Math.round(record.accuracyMeters)} m</Text>
                  ) : null}
                  {isCancelled && record.cancelReason ? (
                    <Text style={styles.time}>Alasan: {record.cancelReason}</Text>
                  ) : null}
                  {primaryFine ? (
                    <Text style={styles.fineSummary}>
                      Tagihan: {formatRupiah(primaryFine.amount)} · {FINE_STATUS_LABELS[primaryFine.status]}
                      {linkedFines.length > 1 ? ` (+${linkedFines.length - 1} lainnya)` : ''}
                    </Text>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Lihat detail presensi ${record.praktikanName}`}
                    onPress={() => setDetailRecord(record)}
                    style={({ pressed }) => [styles.detailButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.detailButtonText}>Lihat Detail</Text>
                  </Pressable>
                </View>
                <View style={[styles.badge, badgeContainerStyle]}>
                  <Ionicons name={badgeIconName} size={12} color={badgeIconColor} />
                  <Text style={[styles.badgeText, badgeLabelStyle]}>
                    {badge.label}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
      </View>
      <AttendanceDetailModal
        record={detailRecord}
        fine={detailFines[0] ?? null}
        fines={detailFines}
        sessionStartsAt={sessionStartsAt}
        onClose={() => setDetailRecord(null)}
        onCancel={onCancelAttendance}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.success,
  },
  liveText: {
    color: colors.success,
    fontFamily: fonts.bold,
    fontSize: 10,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  statBoxHadir: {
    backgroundColor: '#f0fdf4',
  },
  statBoxTerlambat: {
    backgroundColor: colors.dangerBg,
  },
  statBoxIzin: {
    backgroundColor: colors.primarySoft,
  },
  statValue: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  statValueHadir: {
    color: '#15803d',
  },
  statValueTerlambat: {
    color: colors.danger,
  },
  statValueIzin: {
    color: colors.primaryDark,
  },
  statLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 10,
    textAlign: 'center',
  },
  pendingEvalNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.neutralBg,
  },
  pendingEvalText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 15,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.primarySofter,
  },
  filterChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterChipLateActive: {
    borderColor: colors.danger,
    backgroundColor: colors.danger,
  },
  filterChipText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  filterChipTextActive: {
    color: colors.textOnPrimary,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  stateText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 36,
    marginTop: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  retryText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  detailButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  detailButtonText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  pressed: {
    opacity: 0.85,
  },
  list: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  avatar: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  avatarText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  time: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  lateDetail: {
    color: colors.danger,
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  fineSummary: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  badgeHadir: {
    backgroundColor: colors.successBg,
  },
  badgeTerlambat: {
    backgroundColor: colors.dangerBg,
  },
  badgeIzin: {
    backgroundColor: colors.primarySoft,
  },
  badgeNeutral: {
    backgroundColor: colors.neutralBg,
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 10,
  },
  badgeTextHadir: {
    color: '#15803d',
  },
  badgeTextTerlambat: {
    color: colors.danger,
  },
  badgeTextIzin: {
    color: colors.primaryDark,
  },
  badgeTextNeutral: {
    color: colors.textSecondary,
  },
});
