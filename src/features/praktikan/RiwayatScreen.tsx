import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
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
import BottomNav from '../../components/BottomNav';
import { usePraktikanAttendance } from '../../hooks/useAttendanceRecords';
import { useSessions } from '../../hooks/useSessions';
import { useAuthSession } from '../auth/AuthSessionContext';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatDateTime } from '../../utils/format';
import { deriveRiwayat, RiwayatRecord } from './praktikan.utils';
import { getAuthenticatedPraktikanIdentity } from './authenticatedIdentity';

type StatusFilter = 'semua' | 'hadir' | 'izin';

export default function RiwayatScreen() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('semua');
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const activePraktikan = getAuthenticatedPraktikanIdentity(profile);
  const attendanceResult = usePraktikanAttendance(profile?.uid);
  const sessionResult = useSessions();
  const records = useMemo(
    () => deriveRiwayat(attendanceResult.data, sessionResult.data, profile?.uid ?? null),
    [attendanceResult.data, profile?.uid, sessionResult.data],
  );
  const loading = attendanceResult.loading || sessionResult.loading;
  const error = attendanceResult.error ?? sessionResult.error;

  const hadirCount = useMemo(
    () => records.filter((item) => item.attendance.status === 'hadir').length,
    [records],
  );
  const izinCount = useMemo(
    () => records.filter((item) => item.attendance.status === 'izin').length,
    [records],
  );
  const filteredRecords = useMemo(
    () => (statusFilter === 'semua'
      ? records
      : records.filter((item) => item.attendance.status === statusFilter)),
    [records, statusFilter],
  );

  const filterOptions: { key: StatusFilter; label: string }[] = [
    { key: 'semua', label: `Semua (${records.length})` },
    { key: 'hadir', label: `Hadir (${hadirCount})` },
    { key: 'izin', label: `Izin (${izinCount})` },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Riwayat</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{filteredRecords.length} catatan</Text>
          </View>
        </View>

        {activePraktikan && !loading && !error ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterStrip}
          >
            {filterOptions.map((item) => {
              const selected = statusFilter === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setStatusFilter(item.key)}
                  style={({ pressed }) => [
                    styles.filterPill,
                    selected && styles.filterPillSelected,
                    pressed && !selected && styles.filterPillPressed,
                  ]}
                >
                  <Text style={[styles.filterPillText, selected && styles.filterPillTextSelected]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {!activePraktikan ? (
          <EmptyState
            icon="person-outline"
            title="Profil praktikan belum tersedia"
            description="Data profil akun belum tersedia. Coba muat ulang sesi atau masuk kembali."
          />
        ) : loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>Memuat riwayat presensi...</Text>
          </View>
        ) : error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Riwayat tidak dapat dimuat"
            description={error}
            danger
            actionLabel="Coba lagi"
            onAction={() => {
              attendanceResult.retry();
              sessionResult.retry();
            }}
          />
        ) : filteredRecords.length === 0 ? (
          <EmptyState
            icon="time-outline"
            title={
              statusFilter === 'semua'
                ? 'Belum ada riwayat presensi'
                : `Belum ada catatan ${statusFilter}`
            }
            description={
              statusFilter === 'semua'
                ? 'Presensi yang berhasil kamu catat akan tampil di sini secara realtime.'
                : 'Coba pilih filter lain untuk melihat catatan presensi lainnya.'
            }
          />
        ) : (
          <View style={styles.groupedCard}>
            <View style={styles.groupedHeader}>
              <View style={styles.groupedHeaderLeft}>
                <Ionicons name="time" size={14} color={colors.primary} />
                <Text style={styles.groupedHeaderTitle}>Catatan presensi</Text>
              </View>
              <View style={styles.headerCountPill}>
                <Text style={styles.headerCountText}>{filteredRecords.length}</Text>
              </View>
            </View>

            {filteredRecords.map(({ attendance, session }, index) => (
              <HistoryRow
                key={`${attendance.sessionId}-${attendance.praktikanId}`}
                attendance={attendance}
                session={session}
                bordered={index > 0}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <BottomNav />
    </SafeAreaView>
  );
}

function HistoryRow({
  attendance,
  session,
  bordered,
}: RiwayatRecord & { bordered?: boolean }) {
  const isExcused = attendance.status === 'izin';
  const statusLabel = isExcused ? 'Izin' : 'Hadir';
  const excuseLabel = attendance.excuseReason === 'sakit'
    ? 'Sakit'
    : attendance.excuseReason === 'izin-lainnya'
      ? 'Izin lainnya'
      : undefined;

  return (
    <View style={[styles.row, bordered && styles.rowBorder]}>
      <View style={[styles.rowIcon, isExcused && styles.rowIconIzin]}>
        <Ionicons
          name={isExcused ? 'document-text-outline' : 'checkmark-done-outline'}
          size={18}
          color={isExcused ? colors.warning : colors.primary}
        />
      </View>

      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {session?.practicumName ?? 'Sesi tidak ditemukan'}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          Kelas {session?.className ?? '-'} · {formatDateTime(attendance.attendedAt)}
        </Text>
        {isExcused && excuseLabel ? (
          <Text style={styles.excuseText}>Keterangan: {excuseLabel}</Text>
        ) : null}
      </View>

      <View style={[styles.statusBadge, isExcused ? styles.statusIzin : styles.statusHadir]}>
        <Text style={[styles.statusText, isExcused ? styles.statusTextIzin : styles.statusTextHadir]}>
          {statusLabel}
        </Text>
      </View>
    </View>
  );
}

function EmptyState({
  icon,
  title,
  description,
  danger,
  actionLabel,
  onAction,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  danger?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.stateCard}>
      <View style={[styles.stateIconCircle, danger && styles.stateIconCircleDanger]}>
        <Ionicons
          name={icon}
          size={22}
          color={danger ? colors.danger : colors.primaryDark}
        />
      </View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateText}>{description}</Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [styles.retryPill, pressed && styles.retryPillPressed]}
        >
          {({ pressed }) => (
            <Text style={[styles.retryPillText, pressed && styles.retryPillTextPressed]}>
              {actionLabel}
            </Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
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
    gap: spacing.md,
  },
  title: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  countBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  countBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  filterStrip: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  filterPill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterPillPressed: { backgroundColor: colors.primarySofter },
  filterPillText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  filterPillTextSelected: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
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
    fontSize: 14,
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconIzin: {
    backgroundColor: colors.warningBg,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 19,
  },
  rowMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  excuseText: {
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  statusHadir: { backgroundColor: colors.successBg },
  statusIzin: { backgroundColor: colors.warningBg },
  statusText: { fontFamily: fonts.bold, fontSize: 11.5 },
  statusTextHadir: { color: colors.success },
  statusTextIzin: { color: colors.warning },
  stateCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
  },
  stateIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stateIconCircleDanger: {
    backgroundColor: colors.dangerBg,
  },
  stateTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  stateText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryPill: {
    marginTop: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  retryPillText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  retryPillTextPressed: { color: colors.textOnPrimary },
});
