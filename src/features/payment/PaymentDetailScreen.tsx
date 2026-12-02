import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import ScreenHeader from '../../components/ScreenHeader';
import { useFines, usePayments } from '../../hooks/useFines';
import { usePendingPaymentSync } from '../../hooks/usePendingPaymentSync';
import { useSessions } from '../../hooks/useSessions';
import { getPaymentErrorMessage, verifyPayment } from '../../services/paymentService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateLong, formatDateTime } from '../../utils/format';
import { useAuthSession } from '../auth/AuthSessionContext';
import { buildReportFilename } from '../reporting/csvExporter';
import ExportConfirmModal from '../reporting/ExportConfirmModal';
import { saveAndShareExportFile } from '../reporting/fileDownload';
import { buildPaymentReceiptPdf } from '../reporting/pdfExporter';
import { getMeetingNumber } from '../../utils/session';
import { FineStatusBadge, PaymentStatusBadge } from './PaymentBadges';
import type { PaymentStatus } from './payment.types';
import { fineDetailHref } from './paymentRoutes';
import { canStartPayment, formatRupiah, paymentStatusHint } from './payment.utils';

type Feedback = {
  tone: 'success' | 'warning' | 'error';
  title: string;
  message: string;
};

function paymentTone(status: PaymentStatus): { background: string; color: string } {
  if (status === 'success') return { background: colors.successBg, color: colors.success };
  if (status === 'pending') return { background: colors.warningBg, color: colors.warning };
  if (status === 'failed') return { background: colors.dangerBg, color: colors.danger };
  return { background: colors.neutralBg, color: colors.neutral };
}

function paymentIcon(status: PaymentStatus): keyof typeof Ionicons.glyphMap {
  if (status === 'success') return 'checkmark-circle';
  if (status === 'pending') return 'time';
  if (status === 'failed') return 'alert-circle';
  if (status === 'expired') return 'hourglass-outline';
  return 'close-circle';
}

function feedbackForStatus(status: PaymentStatus): Feedback {
  if (status === 'success') {
    return {
      tone: 'success',
      title: 'Pembayaran berhasil',
      message: 'Status sudah diverifikasi backend. Tagihan terkait lunas.',
    };
  }
  if (status === 'pending') {
    return {
      tone: 'warning',
      title: 'Pembayaran masih menunggu',
      message: 'Selesaikan pembayaran di Midtrans, lalu periksa status kembali.',
    };
  }
  if (status === 'expired') {
    return {
      tone: 'error',
      title: 'Transaksi kedaluwarsa',
      message: 'Tagihan tetap dapat dibayar ulang selama belum dibatalkan.',
    };
  }
  if (status === 'cancelled') {
    return {
      tone: 'error',
      title: 'Transaksi dibatalkan',
      message: 'Tagihan tetap dapat dibayar ulang selama belum lunas atau dibatalkan.',
    };
  }
  return {
    tone: 'error',
    title: 'Pembayaran gagal',
    message: 'Tagihan tetap dapat dibayar ulang selama belum lunas atau dibatalkan.',
  };
}

export default function PaymentDetailScreen() {
  const insets = useSafeAreaInsets();
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const params = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const paymentId = Array.isArray(params.paymentId) ? params.paymentId[0] : params.paymentId;
  const payments = usePayments();
  const fines = useFines();
  const sessionResult = useSessions();
  const [busy, setBusy] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [exportingReceipt, setExportingReceipt] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const payment = useMemo(
    () => payments.data.find((item) => item.id === paymentId),
    [paymentId, payments.data],
  );
  const fine = payment ? fines.data.find((item) => item.id === payment.fineId) : undefined;
  const session = payment
    ? sessionResult.data.find((item) => item.id === payment.sessionId)
    : undefined;
  const activePaymentList = useMemo(() => (payment ? [payment] : []), [payment]);

  usePendingPaymentSync(activePaymentList, (results) => {
    const resolved = results.find((item) => item.paymentStatus !== 'pending');
    if (resolved) {
      setFeedback(feedbackForStatus(resolved.paymentStatus));
    }
  });

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/praktikan/payments' as Href);
  };

  const handleVerify = async () => {
    if (!payment || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await verifyPayment(payment.id);
      setFeedback(feedbackForStatus(result.paymentStatus));
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Status belum dapat diperiksa',
        message: getPaymentErrorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const canDownloadReceipt = Boolean(
    payment
    && profile
    && payment.uid === profile.uid
    && payment.status === 'success',
  );

  const receiptFilename = useMemo(
    () => buildReportFilename({
      prefix: 'Bukti_Pembayaran',
      contextLabel: payment?.gatewayOrderId || payment?.id || 'TandaIU',
      extension: 'pdf',
    }),
    [payment?.gatewayOrderId, payment?.id],
  );

  const handleDownloadReceipt = async () => {
    if (!payment || !profile || !canDownloadReceipt || exportingReceipt) return;
    setExportingReceipt(true);
    try {
      const meetingNo = session ? getMeetingNumber(session, sessionResult.data) : null;
      const pdfBytes = buildPaymentReceiptPdf({
        requesterUid: profile.uid,
        payment,
        studentName: profile.name || 'Praktikan',
        studentCode: profile.studentCode,
        practicumName: session?.practicumName ?? 'Praktikum TandaIU',
        className: session?.className,
        sessionLabel: meetingNo ? `Pertemuan ${meetingNo}` : payment.sessionId,
        fineReason: fine?.reason ?? 'Denda keterlambatan praktikum',
      });
      await saveAndShareExportFile({
        filename: receiptFilename,
        mimeType: 'application/pdf',
        uti: 'com.adobe.pdf',
        dialogTitle: 'Unduh Bukti Pembayaran',
        content: pdfBytes,
      });
      setReceiptModalOpen(false);
      setFeedback({
        tone: 'success',
        title: 'Bukti pembayaran berhasil dibuat',
        message: `File ${receiptFilename} siap disimpan atau dibagikan.`,
      });
    } catch (error) {
      setReceiptModalOpen(false);
      setFeedback({
        tone: 'error',
        title: 'Bukti pembayaran gagal dibuat',
        message: error instanceof Error ? error.message : 'Silakan coba beberapa saat lagi.',
      });
    } finally {
      setExportingReceipt(false);
    }
  };

  const loading = payments.loading && !payment;
  const tone = payment ? paymentTone(payment.status) : null;
  const canRetryPayment = Boolean(
    payment
    && fine
    && payment.status !== 'success'
    && payment.status !== 'pending'
    && canStartPayment(fine.status),
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Rincian Pembayaran"
        eyebrow="Peran Praktikan"
        onBack={handleBack}
        fallbackHref={'/praktikan/payments' as Href}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.centeredTitle}>Memuat transaksi...</Text>
        </View>
      ) : !payment ? (
        <View style={styles.centered}>
          <View style={styles.stateIcon}>
            <Ionicons name="card-outline" size={28} color={colors.primary} />
          </View>
          <Text style={styles.centeredTitle}>
            {payments.error ? 'Transaksi tidak dapat dimuat' : 'Transaksi tidak ditemukan'}
          </Text>
          <Text style={styles.centeredCopy}>
            {payments.error
              ?? 'Transaksi ini mungkin bukan milik akun yang sedang masuk atau sudah tidak tersedia.'}
          </Text>
          <TouchableOpacity
            style={styles.primaryAction}
            onPress={payments.error ? payments.retry : handleBack}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.primaryActionText}>
              {payments.error ? 'Coba Lagi' : 'Kembali ke riwayat'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.statusCard, { backgroundColor: tone?.background }]}>
              <View style={styles.statusTopRow}>
                <View style={[styles.statusIcon, { backgroundColor: colors.surface }]}>
                  <Ionicons
                    name={paymentIcon(payment.status)}
                    size={26}
                    color={tone?.color ?? colors.primary}
                  />
                </View>
                <View style={styles.statusHeaderCopy}>
                  <Text style={styles.statusEyebrow}>STATUS TRANSAKSI</Text>
                  <PaymentStatusBadge status={payment.status} />
                </View>
              </View>
              <View style={styles.statusCopy}>
                <Text style={styles.statusTitle}>{formatRupiah(payment.amount)}</Text>
                <Text style={styles.statusMeta}>{paymentStatusHint(payment.status)}</Text>
              </View>
            </View>

            {feedback ? (
              <View
                style={[
                  styles.feedback,
                  feedback.tone === 'success' && styles.feedbackSuccess,
                  feedback.tone === 'warning' && styles.feedbackWarning,
                  feedback.tone === 'error' && styles.feedbackError,
                ]}
                accessibilityLiveRegion="polite"
              >
                <Ionicons
                  name={
                    feedback.tone === 'success'
                      ? 'checkmark-circle'
                      : feedback.tone === 'warning'
                        ? 'time'
                        : 'alert-circle'
                  }
                  size={18}
                  color={
                    feedback.tone === 'success'
                      ? colors.success
                      : feedback.tone === 'warning'
                        ? colors.warning
                        : colors.danger
                  }
                />
                <View style={styles.feedbackCopy}>
                  <Text style={styles.feedbackTitle}>{feedback.title}</Text>
                  <Text style={styles.feedbackMessage}>{feedback.message}</Text>
                </View>
              </View>
            ) : null}

            {payment.reconciliationRequired ? (
              <View style={styles.warningCard}>
                <Ionicons name="alert-circle" size={18} color={colors.warning} />
                <Text style={styles.warningText}>
                  Transaksi ini ditandai perlu rekonsiliasi manual
                  {payment.reconciliationReason ? ` (${payment.reconciliationReason})` : ''}.
                  Status gateway tidak diubah otomatis.
                </Text>
              </View>
            ) : null}

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Informasi Transaksi</Text>
              <InfoRow
                icon="barcode-outline"
                label="Nomor order"
                value={payment.gatewayOrderId || payment.id}
              />
              <InfoRow
                icon="book-outline"
                label="Sesi praktikum"
                value={session?.practicumName ?? 'Sesi terkait tidak ditemukan'}
              />
              <InfoRow
                icon="people-outline"
                label="Kelas"
                value={session ? `Kelas ${session.className}` : '-'}
              />
              <InfoRow
                icon="calendar-outline"
                label="Tanggal sesi"
                value={session ? formatDateLong(session.startsAt) : '-'}
              />
              <InfoRow
                icon="time-outline"
                label="Dibuat"
                value={formatDateTime(payment.createdAt)}
              />
              <InfoRow
                icon="refresh-outline"
                label="Diperbarui"
                value={formatDateTime(payment.updatedAt)}
              />
              {payment.paidAt ? (
                <InfoRow
                  icon="checkmark-done-outline"
                  label="Dibayar"
                  value={formatDateTime(payment.paidAt)}
                />
              ) : null}
              {payment.paymentType ? (
                <InfoRow
                  icon="wallet-outline"
                  label="Metode"
                  value={payment.paymentType}
                />
              ) : null}
              {payment.gatewayStatus ? (
                <InfoRow
                  icon="information-circle-outline"
                  label="Status gateway"
                  value={`${payment.gatewayStatus}${payment.fraudStatus ? ` · fraud ${payment.fraudStatus}` : ''}`}
                />
              ) : null}
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>Tagihan Terkait</Text>
                <Text style={styles.sectionCount}>
                  {fine ? formatRupiah(fine.amount) : 'Tidak tersedia'}
                </Text>
              </View>
              {fine ? (
                <>
                  <View style={styles.fineRow}>
                    <Text style={styles.fineCopy}>Status tagihan</Text>
                    <FineStatusBadge status={fine.status} />
                  </View>
                  <TouchableOpacity
                    style={styles.linkButton}
                    onPress={() => router.push(fineDetailHref(fine.id) as Href)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Buka detail tagihan terkait"
                  >
                    <Ionicons name="receipt-outline" size={16} color={colors.primaryDark} />
                    <Text style={styles.linkButtonText}>Buka Detail Tagihan</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primaryDark} />
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.sectionEmpty}>
                  Detail tagihan belum dapat dimuat. Coba muat ulang dari halaman tagihan.
                </Text>
              )}
            </View>

            <View style={styles.securityCard}>
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
              <Text style={styles.securityText}>
                Status transaksi hanya berubah melalui verifikasi backend. Aplikasi tidak pernah
                mengirim status sukses dari perangkat dan tidak menyimpan Server Key Midtrans.
              </Text>
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionDock,
              { paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            {payment.status === 'pending' ? (
              <>
                <TouchableOpacity
                  style={[styles.primaryButton, busy && styles.buttonDisabled]}
                  onPress={() => void handleVerify()}
                  disabled={busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Periksa status pembayaran"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.textOnPrimary} />
                  ) : (
                    <Ionicons name="refresh" size={19} color={colors.textOnPrimary} />
                  )}
                  <Text style={styles.primaryButtonText}>
                    {busy ? 'Memeriksa...' : 'Periksa Status Pembayaran'}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.actionHint}>
                  Selesaikan pembayaran di Midtrans terlebih dahulu, lalu periksa status di sini.
                </Text>
              </>
            ) : canRetryPayment && fine ? (
              <>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={() => router.push(fineDetailHref(fine.id) as Href)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Bayar ulang tagihan"
                >
                  <Ionicons name="card-outline" size={19} color={colors.textOnPrimary} />
                  <Text style={styles.primaryButtonText}>Bayar Ulang Tagihan</Text>
                </TouchableOpacity>
                <Text style={styles.actionHint}>
                  Transaksi baru akan dibuat untuk tagihan yang sama.
                </Text>
              </>
            ) : canDownloadReceipt ? (
              <>
                <TouchableOpacity
                  style={[styles.primaryButton, exportingReceipt && styles.buttonDisabled]}
                  onPress={() => setReceiptModalOpen(true)}
                  disabled={exportingReceipt}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Unduh Bukti Pembayaran PDF"
                >
                  {exportingReceipt ? (
                    <ActivityIndicator size="small" color={colors.textOnPrimary} />
                  ) : (
                    <Ionicons name="document-text-outline" size={19} color={colors.textOnPrimary} />
                  )}
                  <Text style={styles.primaryButtonText}>Unduh Bukti Pembayaran</Text>
                </TouchableOpacity>
                <Text style={styles.actionHint}>
                  Bukti pembayaran resmi PDF hanya tersedia untuk transaksi terverifikasi berhasil.
                </Text>
              </>
            ) : (
              <Text style={styles.actionHint}>
                {payment.status === 'success'
                  ? 'Transaksi ini sudah berhasil dan tidak dapat diubah.'
                  : fine?.status === 'cancelled'
                    ? 'Tagihan terkait sudah dibatalkan sehingga tidak dapat dibayar.'
                    : 'Tidak ada tindakan yang tersedia untuk transaksi ini.'}
              </Text>
            )}
          </View>

          <ExportConfirmModal
            visible={receiptModalOpen}
            title="Unduh Bukti Pembayaran"
            format="pdf"
            filenamePreview={receiptFilename}
            recordCount={1}
            busy={exportingReceipt}
            onCancel={() => setReceiptModalOpen(false)}
            onConfirm={() => void handleDownloadReceipt()}
          />
        </>
      )}
    </SafeAreaView>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={17} color={colors.primary} />
      </View>
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxxl,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  centeredTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 18,
    textAlign: 'center',
  },
  centeredCopy: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  stateIcon: {
    width: 58,
    height: 58,
    marginBottom: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  primaryAction: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  primaryActionText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  statusCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  statusHeaderCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  statusIcon: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
  },
  statusCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statusEyebrow: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  statusTitle: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 24,
  },
  statusMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  feedback: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  feedbackSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },
  feedbackWarning: {
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  feedbackError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  feedbackCopy: {
    flex: 1,
    gap: 2,
  },
  feedbackTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  feedbackMessage: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  warningText: {
    flex: 1,
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 19,
  },
  sectionCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  sectionCount: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  sectionEmpty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: 4,
  },
  infoIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.primarySofter,
  },
  infoCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  infoLabel: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  infoValue: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  fineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  fineCopy: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  linkButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primarySofter,
  },
  linkButtonText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  securityCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.backgroundAlt,
  },
  securityText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  actionDock: {
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.floating,
  },
  primaryButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDark,
  },
  primaryButtonText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  actionHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
});
