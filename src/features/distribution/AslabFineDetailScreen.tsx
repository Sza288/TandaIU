import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import ScreenHeader from '../../components/ScreenHeader';
import { useAslabCourseCatalog } from '../../hooks/useAslabCourseCatalog';
import { useClasses } from '../../hooks/useClasses';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useAslabReportingData } from '../../hooks/useReportingData';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatDateLong, formatDateTime } from '../../utils/format';
import { useAuthSession } from '../auth/AuthSessionContext';
import {
  FINE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type Fine,
  type Payment,
} from '../payment/payment.types';
import { formatRupiah } from '../payment/payment.utils';
import { enrichFineRecords } from '../reporting/reporting.utils';

type TimelineEvent = {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
};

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

function truncateMiddle(value: string): string {
  if (value.length <= 22) return value;
  return `${value.slice(0, 11)}...${value.slice(-8)}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  Alert.alert('Kode Order', text);
  return true;
}

function getHeroStatusLabel(fine: Fine, latestPayment: Payment | undefined): string {
  if (fine.status === 'paid') return FINE_STATUS_LABELS.paid;
  if (latestPayment) return PAYMENT_STATUS_LABELS[latestPayment.status];
  return FINE_STATUS_LABELS[fine.status];
}

function getToneForPaymentStatus(status: Payment['status']): TimelineEvent['tone'] {
  if (status === 'success') return 'success';
  if (status === 'pending') return 'warning';
  if (status === 'failed' || status === 'expired') return 'danger';
  return 'neutral';
}

function getToneForFineStatus(status: Fine['status']): TimelineEvent['tone'] {
  if (status === 'paid') return 'success';
  if (status === 'unpaid' || status === 'pending') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

function getDotColor(tone: TimelineEvent['tone']): string {
  if (tone === 'success') return colors.success;
  if (tone === 'warning') return colors.warning;
  if (tone === 'danger') return colors.danger;
  return colors.neutral;
}

export default function AslabFineDetailScreen() {
  const params = useLocalSearchParams<{ fineId?: string | string[] }>();
  const fineId = Array.isArray(params.fineId) ? params.fineId[0] : params.fineId;

  const auth = useAuthSession();
  const profile = auth?.status === 'authenticated' ? auth.profile : null;
  const reporting = useAslabReportingData();
  const { data: sessions } = useSessions();
  const { data: classes } = useClasses();
  const laboratories = useLaboratories();
  const courseCatalog = useAslabCourseCatalog(profile?.role === 'aslab' ? profile.uid : null);

  const [copied, setCopied] = useState(false);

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

  const rawFine = useMemo(
    () => (fineId ? reporting.fines.find((item) => item.id === fineId) : undefined),
    [reporting.fines, fineId],
  );

  const enrichedFine = useMemo(() => {
    if (!rawFine) return undefined;
    return enrichFineRecords({
      fines: [rawFine],
      payments: reporting.payments,
      sessions,
      classes,
      enrollments: reporting.enrollments,
      students: reporting.students,
      laboratories: laboratories.data,
      courseNameById,
    })[0];
  }, [
    rawFine,
    reporting.payments,
    sessions,
    classes,
    reporting.enrollments,
    reporting.students,
    laboratories.data,
    courseNameById,
  ]);

  const relatedSession = useMemo(
    () => (rawFine ? sessions.find((s) => s.id === rawFine.sessionId) : undefined),
    [rawFine, sessions],
  );

  const relatedPayments = useMemo(
    () =>
      fineId
        ? reporting.payments
            .filter((payment) => payment.fineId === fineId)
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        : [],
    [reporting.payments, fineId],
  );

  const latestPayment = relatedPayments[0];

  const timeline = useMemo<TimelineEvent[]>(() => {
    if (!rawFine) return [];
    const events: TimelineEvent[] = [];

    events.push({
      id: `fine-status-${rawFine.id}`,
      title: `Status Denda: ${FINE_STATUS_LABELS[rawFine.status]}`,
      detail: rawFine.cancelReason
        ? rawFine.cancelReason
        : rawFine.reason || 'Tagihan denda keterlambatan praktikum',
      timestamp: rawFine.paidAt || rawFine.cancelledAt || rawFine.updatedAt || rawFine.createdAt,
      tone: getToneForFineStatus(rawFine.status),
    });

    relatedPayments.forEach((payment) => {
      const orderRef = payment.gatewayOrderId || payment.id;
      events.push({
        id: `payment-${payment.id}`,
        title: `Pembayaran: ${PAYMENT_STATUS_LABELS[payment.status]}`,
        detail: `${formatRupiah(payment.amount)} · Order ${truncateMiddle(orderRef)}${payment.paymentType ? ` · ${payment.paymentType}` : ''}`,
        timestamp: payment.paidAt || payment.updatedAt || payment.createdAt,
        tone: getToneForPaymentStatus(payment.status),
      });
    });

    reporting.auditLogs
      .filter((log) => log.fineId === rawFine.id || log.targetId === rawFine.id)
      .forEach((log) => {
        const diffs: string[] = [];
        if (log.fineStatusBefore || log.fineStatusAfter) {
          diffs.push(`Denda: ${log.fineStatusBefore ?? '-'} -> ${log.fineStatusAfter ?? '-'}`);
        }
        if (log.paymentStatusBefore || log.paymentStatusAfter) {
          diffs.push(`Pembayaran: ${log.paymentStatusBefore ?? '-'} -> ${log.paymentStatusAfter ?? '-'}`);
        }
        events.push({
          id: `audit-${log.id}`,
          title: AUDIT_ACTION_LABELS[log.action] ?? log.action,
          detail: diffs.length > 0 ? diffs.join(' · ') : `Sumber: ${log.source}`,
          timestamp: log.createdAt,
          tone: log.reconciliationRequired ? 'warning' : 'neutral',
        });
      });

    return events.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [rawFine, relatedPayments, reporting.auditLogs]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/aslab/history');
  };

  const handleCopyOrder = async (orderCode: string) => {
    const ok = await copyToClipboard(orderCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader title="Detail Denda" onBack={handleBack} fallbackHref="/aslab/history" />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {reporting.loading && !rawFine ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateTitle}>Memuat detail denda...</Text>
            <Text style={styles.stateBody}>Mengambil data aktual dari Firestore.</Text>
          </View>
        ) : !rawFine || !enrichedFine ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="receipt-outline" size={24} color={colors.primaryDark} />
            </View>
            <Text style={styles.stateTitle}>Tagihan denda tidak ditemukan</Text>
            <Text style={styles.stateBody}>
              Data denda dengan ID tersebut tidak tersedia atau tidak berada dalam cakupan akses Anda.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={handleBack}
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
            >
              <Text style={styles.backBtnText}>Kembali</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <DashboardHeroCard
              eyebrow={
                enrichedFine.studentCode !== '-'
                  ? `${enrichedFine.studentName} · ${enrichedFine.studentCode}`
                  : enrichedFine.studentName
              }
              primaryValue={formatRupiah(enrichedFine.amount)}
              icon="receipt-outline"
              statusLabel={getHeroStatusLabel(rawFine, latestPayment)}
              stats={[
                {
                  label: 'Status denda',
                  value: FINE_STATUS_LABELS[rawFine.status],
                },
                {
                  label: 'Pembayaran',
                  value: latestPayment ? PAYMENT_STATUS_LABELS[latestPayment.status] : 'Belum ada',
                },
                {
                  label: 'Kelas',
                  value: enrichedFine.className || '-',
                },
              ]}
            />

            {/* INFORMASI DENDA */}
            <View style={styles.groupedCard}>
              <View style={styles.groupedHeader}>
                <Ionicons name="information-circle" size={16} color={colors.primary} />
                <Text style={styles.groupedHeaderTitle}>Informasi Denda</Text>
              </View>
              <View style={styles.infoList}>
                <InfoRow label="Mata kuliah" value={enrichedFine.courseName || '-'} />
                <InfoRow
                  label="Kelas"
                  value={enrichedFine.className ? `Kelas ${enrichedFine.className}` : '-'}
                  bordered
                />
                <InfoRow
                  label="Sesi / Tanggal"
                  value={
                    relatedSession
                      ? `${enrichedFine.sessionLabel} · ${formatDateLong(relatedSession.startsAt)}`
                      : enrichedFine.sessionLabel || '-'
                  }
                  bordered
                />
                <InfoRow
                  label="Alasan / Deskripsi"
                  value={enrichedFine.reason || '-'}
                  bordered
                />
                <InfoRow
                  label="Tanggal dibuat"
                  value={formatDateTime(enrichedFine.createdAt)}
                  bordered
                />
              </View>
            </View>

            {/* PEMBAYARAN */}
            <View style={styles.groupedCard}>
              <View style={styles.groupedHeader}>
                <Ionicons name="card" size={16} color={colors.primary} />
                <Text style={styles.groupedHeaderTitle}>Pembayaran</Text>
              </View>
              {!latestPayment ? (
                <View style={styles.emptySection}>
                  <Text style={styles.emptySectionText}>Belum ada pembayaran</Text>
                </View>
              ) : (
                <View style={styles.infoList}>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Kode Order</Text>
                    <View style={styles.orderValueWrap}>
                      <Text style={styles.infoValue} numberOfLines={1}>
                        {truncateMiddle(latestPayment.gatewayOrderId || latestPayment.id)}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Salin kode order"
                        onPress={() =>
                          void handleCopyOrder(latestPayment.gatewayOrderId || latestPayment.id)
                        }
                        style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
                        hitSlop={6}
                      >
                        <Ionicons
                          name={copied ? 'checkmark-outline' : 'copy-outline'}
                          size={14}
                          color={copied ? colors.success : colors.primaryDark}
                        />
                        <Text style={[styles.copyBtnText, copied && styles.copyBtnTextDone]}>
                          {copied ? 'Disalin' : 'Salin'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                  <InfoRow
                    label="Metode"
                    value={latestPayment.paymentType || '-'}
                    bordered
                  />
                  <InfoRow
                    label="Waktu bayar"
                    value={latestPayment.paidAt ? formatDateTime(latestPayment.paidAt) : '-'}
                    bordered
                  />
                  <InfoRow
                    label="Status terakhir"
                    value={PAYMENT_STATUS_LABELS[latestPayment.status]}
                    bordered
                  />
                </View>
              )}
            </View>

            {/* RIWAYAT STATUS */}
            <View style={styles.groupedCard}>
              <View style={styles.groupedHeader}>
                <Ionicons name="time" size={16} color={colors.primary} />
                <Text style={styles.groupedHeaderTitle}>Riwayat Status</Text>
              </View>
              {timeline.length === 0 ? (
                <View style={styles.emptySection}>
                  <Text style={styles.emptySectionText}>Belum ada riwayat perubahan status.</Text>
                </View>
              ) : (
                <View style={styles.timelineList}>
                  {timeline.map((event, index) => (
                    <View
                      key={event.id}
                      style={[styles.timelineRow, index > 0 && styles.rowBorder]}
                    >
                      <View
                        style={[
                          styles.timelineDot,
                          { backgroundColor: getDotColor(event.tone) },
                        ]}
                      />
                      <View style={styles.timelineCopy}>
                        <Text style={styles.timelineTitle}>{event.title}</Text>
                        <Text style={styles.timelineDetail}>{event.detail}</Text>
                        <Text style={styles.timelineTime}>
                          {formatDateTime(event.timestamp)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({
  label,
  value,
  bordered,
}: {
  label: string;
  value: string;
  bordered?: boolean;
}) {
  return (
    <View style={[styles.infoRow, bordered && styles.rowBorder]}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  groupedCard: {
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    overflow: 'hidden',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: '#FDF0F5',
    borderBottomWidth: 1,
    borderBottomColor: '#F6DCE7',
  },
  groupedHeaderTitle: {
    color: colors.primaryDark,
    fontFamily: fonts.heading,
    fontSize: 14,
  },
  infoList: {
    paddingHorizontal: spacing.lg,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: 12,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
  },
  infoLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 19,
    minWidth: 110,
  },
  infoValue: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'right',
  },
  orderValueWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    minWidth: 0,
  },
  copyBtn: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: '#F5D6E3',
    flexShrink: 0,
  },
  copyBtnText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  copyBtnTextDone: {
    color: colors.success,
  },
  emptySection: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  emptySectionText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13.5,
  },
  timelineList: {
    paddingHorizontal: spacing.lg,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: 12,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    marginTop: 5,
    flexShrink: 0,
  },
  timelineCopy: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  timelineTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 19,
  },
  timelineDetail: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  timelineTime: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    backgroundColor: colors.surface,
  },
  stateIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 16,
    textAlign: 'center',
  },
  stateBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  backBtn: {
    marginTop: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.8,
  },
});
