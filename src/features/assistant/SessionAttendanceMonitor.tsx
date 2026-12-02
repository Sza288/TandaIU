import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AttendanceRecord } from '../../services/attendanceService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatTime } from '../../utils/format';
import type {
  AttendanceMonitoringItem,
  AttendanceMonitoringStats,
  MonitoringParticipantStatus,
  MonitoringPermitStatus,
  SessionEnrollmentRoster,
} from './attendanceMonitoring';
import LateStatusBadge from './LateStatusBadge';

type Props = {
  items: readonly AttendanceMonitoringItem[];
  stats: AttendanceMonitoringStats;
  roster: SessionEnrollmentRoster | null;
  loading: boolean;
  error: string | null;
  canManageAttendance: boolean;
  cancellingAttendanceId?: string | null;
  onRetry: () => void;
  onRequestCancel?: (attendance: AttendanceRecord) => void;
};

const PARTICIPANT_STATUS_CONFIG: Record<
  MonitoringParticipantStatus,
  {
    label: string;
    bg: string;
    text: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  hadir: {
    label: 'Hadir',
    bg: colors.successBg,
    text: colors.success,
    icon: 'checkmark-circle',
  },
  izin: {
    label: 'Izin',
    bg: colors.primarySoft,
    text: colors.primaryDark,
    icon: 'document-text-outline',
  },
  dibatalkan: {
    label: 'Dibatalkan',
    bg: colors.warningBg,
    text: colors.warning,
    icon: 'close-circle-outline',
  },
  tidak_hadir: {
    label: 'Tidak hadir',
    bg: colors.neutralBg,
    text: colors.neutral,
    icon: 'remove-circle-outline',
  },
};

const PERMIT_STATUS_LABELS: Record<MonitoringPermitStatus, string> = {
  approved: 'Status izin: Disetujui (read-only)',
  pending: 'Status izin: Menunggu review (read-only)',
  rejected: 'Status izin: Ditolak (read-only)',
};

export default function SessionAttendanceMonitor({
  items,
  stats,
  roster,
  loading,
  error,
  canManageAttendance,
  cancellingAttendanceId = null,
  onRetry,
  onRequestCancel,
}: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>MONITORING ROSTER</Text>
          <Text style={styles.title}>Daftar Peserta Sesi</Text>
        </View>
        <View style={styles.livePill}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>Realtime</Text>
        </View>
      </View>

      <View style={styles.statsGrid}>
        <StatBox label="Hadir" value={stats.hadir} tone="success" />
        <StatBox label="Izin" value={stats.izin} tone="primary" />
        <StatBox label="Dibatalkan" value={stats.dibatalkan} tone="warning" />
        <StatBox label="Tidak hadir" value={stats.tidakHadir} tone="neutral" />
      </View>

      {roster?.requiresManualReview ? (
        <View style={styles.manualBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <Text style={styles.manualBannerText}>
            {roster.reason ?? 'Roster sesi legacy memerlukan pemeriksaan manual.'}
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Memuat roster, presensi, dan status izin...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerState}>
          <Ionicons name="cloud-offline-outline" size={32} color={colors.danger} />
          <Text style={styles.stateTitle}>Monitoring presensi tidak dapat dimuat</Text>
          <Text style={styles.stateText}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Coba muat ulang monitoring presensi"
            onPress={onRetry}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
          >
            <Text style={styles.retryText}>Coba Lagi</Text>
          </Pressable>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.centerState}>
          <Ionicons name="people-outline" size={32} color={colors.textSecondary} />
          <Text style={styles.stateTitle}>Belum ada peserta pada roster</Text>
          <Text style={styles.stateText}>
            Peserta terdaftar pada jadwal sesi dan catatan presensi akan muncul di sini.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          <Text style={styles.countText}>
            Menampilkan {items.length} peserta · Pembatalan hanya menonaktifkan presensi (efek tagihan menunggu K-01).
          </Text>
          {items.map((item) => {
            const statusStyle = PARTICIPANT_STATUS_CONFIG[item.status];
            const attendance = item.attendance;
            const isCancellingThis =
              Boolean(attendance?.id) && cancellingAttendanceId === attendance?.id;
            const showCancelButton =
              canManageAttendance && item.canCancel && Boolean(attendance) && Boolean(onRequestCancel);

            return (
              <View key={item.praktikanId} style={styles.participantCard}>
                <View style={styles.participantTop}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {item.praktikanName.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.participantCopy}>
                    <Text style={styles.participantName} numberOfLines={2}>
                      {item.praktikanName}
                    </Text>
                    <Text style={styles.participantMeta}>
                      {item.studentCode ? `NIM ${item.studentCode}` : `UID ${item.praktikanId}`}
                      {!item.inRoster ? ' · Di luar roster jadwal' : ''}
                    </Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: statusStyle.bg }]}>
                    <Ionicons name={statusStyle.icon} size={14} color={statusStyle.text} />
                    <Text style={[styles.badgeText, { color: statusStyle.text }]}>
                      {statusStyle.label}
                    </Text>
                  </View>
                </View>

                {attendance?.attendedAt ? (
                  <Text style={styles.detailText}>
                    Waktu presensi: {formatTime(attendance.attendedAt)} WIB
                    {attendance.attendanceMethod
                      ? ` · Metode ${attendance.attendanceMethod === 'qr' ? 'QR' : 'Lokasi'}`
                      : ''}
                    {typeof attendance.distanceMeters === 'number'
                      ? ` · Jarak ${Math.round(attendance.distanceMeters)} m`
                      : ''}
                  </Text>
                ) : null}

                {item.status === 'hadir' ? (
                  <LateStatusBadge
                    lateStatus={attendance?.lateStatus}
                    graceDeadlineAt={attendance?.graceDeadlineAt}
                  />
                ) : null}

                {item.permitStatus ? (
                  <Text style={styles.permitText}>{PERMIT_STATUS_LABELS[item.permitStatus]}</Text>
                ) : null}

                {item.status === 'dibatalkan' && attendance?.cancelReason ? (
                  <Text style={styles.detailText}>Alasan batal: {attendance.cancelReason}</Text>
                ) : null}

                {showCancelButton && attendance ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Batalkan presensi ${item.praktikanName}`}
                    disabled={cancellingAttendanceId !== null}
                    onPress={() => onRequestCancel?.(attendance)}
                    style={({ pressed }) => [
                      styles.cancelButton,
                      cancellingAttendanceId !== null && styles.cancelButtonDisabled,
                      pressed && cancellingAttendanceId === null && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={18}
                      color={cancellingAttendanceId !== null ? colors.textMuted : colors.danger}
                    />
                    <Text
                      style={[
                        styles.cancelButtonText,
                        cancellingAttendanceId !== null && styles.cancelButtonTextDisabled,
                      ]}
                    >
                      {isCancellingThis ? 'Membatalkan...' : 'Batalkan Presensi'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function StatBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'success' | 'primary' | 'warning' | 'neutral';
}) {
  const bg =
    tone === 'success'
      ? colors.successBg
      : tone === 'primary'
        ? colors.primarySoft
        : tone === 'warning'
          ? colors.warningBg
          : colors.neutralBg;
  const textColor =
    tone === 'success'
      ? colors.success
      : tone === 'primary'
        ? colors.primaryDark
        : tone === 'warning'
          ? colors.warning
          : colors.neutral;

  return (
    <View style={[styles.statBox, { backgroundColor: bg }]}>
      <Text style={[styles.statValue, { color: textColor }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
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
    fontSize: 12,
    letterSpacing: 0.8,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 18,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.success,
  },
  liveText: {
    color: colors.success,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statBox: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  statValue: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  statLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  manualBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningBg,
  },
  manualBannerText: {
    flex: 1,
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  stateText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 44,
    minWidth: 120,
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
    fontSize: 14,
  },
  list: {
    gap: spacing.sm,
  },
  countText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  participantCard: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  participantTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  participantCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  participantName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  participantMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  detailText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  permitText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  cancelButton: {
    minHeight: 44,
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  cancelButtonDisabled: {
    borderColor: colors.neutralBorder,
    backgroundColor: colors.neutralBg,
  },
  cancelButtonText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  cancelButtonTextDisabled: {
    color: colors.textMuted,
  },
  pressed: {
    opacity: 0.85,
  },
});
