import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FINE_STATUS_LABELS, type Fine } from '../features/payment/payment.types';
import { formatRupiah } from '../features/payment/payment.utils';
import { resolveStoredLateMinutes } from '../features/assistant/lateAttendance.utils';
import type { AttendanceRecord } from '../services/attendanceService';
import { colors, fonts, radius, shadows, spacing } from '../theme';
import { formatDateTime } from '../utils/format';
import AttendanceLocationDetails from './AttendanceLocationDetails';

type Props = {
  record: AttendanceRecord | null;
  fine?: Fine | null;
  fines?: Fine[];
  sessionStartsAt?: string;
  onClose: () => void;
  onCancel?: (record: AttendanceRecord, reason: string) => void;
};

export default function AttendanceDetailModal({
  record,
  fine,
  fines,
  sessionStartsAt,
  onClose,
  onCancel,
}: Props) {
  const [reason, setReason] = useState('');

  const close = () => {
    setReason('');
    onClose();
  };

  const status = record?.status === 'dibatalkan'
    ? 'Dibatalkan'
    : record?.status === 'izin'
      ? record.excuseReason === 'sakit' ? 'Sakit' : 'Izin'
      : 'Hadir';
  const linkedFines = fines && fines.length > 0 ? fines : fine ? [fine] : [];
  const primaryFine = linkedFines[0] ?? null;
  const storedLateMinutes = record ? resolveStoredLateMinutes(record, primaryFine) : null;
  const storedGraceDeadlineAt = record?.graceDeadlineAt ?? primaryFine?.graceDeadlineAt;
  const latenessLabel = record?.status !== 'hadir'
    ? null
    : record.lateStatus === 'terlambat'
      ? storedLateMinutes !== null && storedLateMinutes > 0
        ? `Terlambat (${storedLateMinutes} menit)`
        : 'Terlambat'
      : record.lateStatus === 'tepat_waktu'
        ? 'Tepat Waktu'
        : 'Belum dievaluasi backend';

  return (
    <Modal
      visible={record !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.overlay}>
        {record ? (
          <View style={styles.sheet}>
            <View style={styles.header}>
              <View style={styles.headerCopy}>
                <Text style={styles.eyebrow}>REKAP PRESENSI</Text>
                <Text style={styles.title}>Detail Kehadiran</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup detail kehadiran"
                hitSlop={8}
                onPress={close}
              >
                <Ionicons name="close-circle" size={27} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <View style={styles.identity}>
                <Text style={styles.name}>{record.praktikanName}</Text>
                <Text style={styles.meta}>Status presensi: {status}</Text>
                {sessionStartsAt ? (
                  <Text style={styles.meta}>
                    Waktu mulai sesi: {formatDateTime(sessionStartsAt)}
                  </Text>
                ) : null}
                {record.status === 'hadir' ? (
                  <Text style={styles.meta}>
                    Batas toleransi:{' '}
                    {storedGraceDeadlineAt
                      ? formatDateTime(storedGraceDeadlineAt)
                      : 'Belum dievaluasi backend'}
                  </Text>
                ) : null}
                <Text style={styles.meta}>
                  Waktu check-in:{' '}
                  {record.attendedAt ? formatDateTime(record.attendedAt) : 'Tidak tercatat'}
                </Text>
                {latenessLabel ? (
                  <Text
                    style={[
                      styles.meta,
                      record.lateStatus === 'terlambat' && styles.lateMeta,
                    ]}
                  >
                    Status keterlambatan: {latenessLabel}
                  </Text>
                ) : null}
              </View>

              {linkedFines.length > 0 ? (
                <View style={styles.fineBox}>
                  <Text style={styles.auditTitle}>
                    Detail Tagihan Denda (Read-Only)
                    {linkedFines.length > 1 ? ` · ${linkedFines.length} tagihan` : ''}
                  </Text>
                  {linkedFines.map((item, idx) => (
                    <View
                      key={item.id}
                      style={[styles.fineItem, idx > 0 && styles.fineItemDivider]}
                    >
                      <Text style={styles.meta}>Nominal: {formatRupiah(item.amount)}</Text>
                      <Text style={styles.meta}>
                        Status tagihan: {FINE_STATUS_LABELS[item.status]}
                      </Text>
                      {item.reason ? <Text style={styles.meta}>Alasan: {item.reason}</Text> : null}
                      {item.createdAt ? (
                        <Text style={styles.meta}>Diterbitkan: {formatDateTime(item.createdAt)}</Text>
                      ) : null}
                      {item.paidAt ? (
                        <Text style={styles.meta}>Lunas pada: {formatDateTime(item.paidAt)}</Text>
                      ) : null}
                      {item.cancelledAt ? (
                        <Text style={styles.meta}>
                          Dibatalkan pada: {formatDateTime(item.cancelledAt)}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : record.status === 'hadir' && record.lateStatus === 'terlambat' ? (
                <View style={styles.fineBox}>
                  <Text style={styles.auditTitle}>Detail Tagihan Denda (Read-Only)</Text>
                  <Text style={styles.meta}>
                    Belum ada dokumen tagihan denda untuk keterlambatan ini (nominal K-02 belum
                    dikonfigurasi di backend atau belum diterbitkan).
                  </Text>
                </View>
              ) : null}

              <AttendanceLocationDetails attendance={record} />

              {record.status === 'dibatalkan' ? (
                <View style={styles.audit}>
                  <Text style={styles.auditTitle}>Audit pembatalan</Text>
                  <Text style={styles.meta}>
                    Waktu: {record.cancelledAt ? formatDateTime(record.cancelledAt) : 'Tidak tercatat'}
                  </Text>
                  <Text style={styles.meta}>
                    Dibatalkan oleh: {record.cancelledBy ?? 'Tidak tercatat'}
                  </Text>
                  {record.cancelReason ? (
                    <Text style={styles.meta}>Alasan: {record.cancelReason}</Text>
                  ) : null}
                </View>
              ) : null}

              {record.status === 'hadir' && onCancel ? (
                <View style={styles.cancelSection}>
                  <Text style={styles.cancelLabel}>Alasan pembatalan (opsional)</Text>
                  <TextInput
                    accessibilityLabel="Alasan pembatalan presensi"
                    value={reason}
                    onChangeText={setReason}
                    placeholder="Contoh: metadata lokasi tidak sesuai"
                    placeholderTextColor={colors.textMuted}
                    maxLength={300}
                    multiline
                    style={styles.reasonInput}
                  />
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.actions}>
              {record.status === 'hadir' && onCancel ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Batalkan Presensi"
                  onPress={() => {
                    onCancel(record, reason.trim());
                    close();
                  }}
                  style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
                >
                  <Text style={styles.cancelButtonText}>Batalkan Presensi</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={close}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              >
                <Text style={styles.closeButtonText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(60, 15, 35, 0.42)',
  },
  sheet: {
    maxHeight: '90%',
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    ...shadows.floating,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerCopy: {
    gap: 2,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  title: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  content: {
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  identity: {
    gap: 3,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  lateMeta: {
    color: colors.danger,
    fontFamily: fonts.bold,
  },
  audit: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningBg,
  },
  fineBox: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.primarySofter,
  },
  fineItem: {
    gap: 2,
  },
  fineItemDivider: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  auditTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  cancelSection: {
    gap: spacing.xs,
  },
  cancelLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  reasonInput: {
    minHeight: 72,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cancelButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
  },
  cancelButtonText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  closeButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  closeButtonText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.85,
  },
});
