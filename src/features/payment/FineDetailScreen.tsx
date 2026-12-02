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
import {
  createFinePayment,
  getPaymentErrorMessage,
  openMidtransCheckout,
  verifyPayment,
} from '../../services/paymentService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateLong, formatDateTime } from '../../utils/format';
import { FineStatusBadge, PaymentStatusBadge } from './PaymentBadges';
import type { Payment, PaymentStatus } from './payment.types';
import { paymentDetailHref } from './paymentRoutes';
import {
  canStartPayment,
  formatRupiah,
  paymentStatusHint,
} from './payment.utils';

type Feedback = {
  tone: 'success' | 'warning' | 'error';
  title: string;
  message: string;
};

function statusIcon(status: string): keyof typeof Ionicons.glyphMap {
  if (status === 'paid') return 'checkmark-circle';
  if (status === 'cancelled') return 'close-circle';
  if (status === 'pending') return 'time';
  if (status === 'failed') return 'alert-circle';
  return 'alert-circle-outline';
}

function statusTone(status: string): { background: string; color: string } {
  if (status === 'paid') return { background: colors.successBg, color: colors.success };
  if (status === 'cancelled') return { background: colors.neutralBg, color: colors.neutral };
  if (status === 'pending') return { background: colors.warningBg, color: colors.warning };
  if (status === 'failed') return { background: colors.dangerBg, color: colors.danger };
  return { background: colors.warningBg, color: colors.warning };
}

function feedbackForPaymentStatus(status: PaymentStatus): Feedback {
  if (status === 'success') {
    return {
      tone: 'success',
      title: 'Pembayaran berhasil',
      message: 'Status sudah diverifikasi backend. Tagihan ini lunas.',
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

export default function FineDetailScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ fineId?: string | string[] }>();
  const fineId = Array.isArray(params.fineId) ? params.fineId[0] : params.fineId;
  const fines = useFines();
  const payments = usePayments();
  const sessionResult = useSessions();
  const [busy, setBusy] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const fine = useMemo(
    () => fines.data.find((item) => item.id === fineId),
    [fineId, fines.data],
  );
  const session = fine ? sessionResult.data.find((item) => item.id === fine.sessionId) : undefined;
  const finePayments = useMemo(
    () => (fine ? payments.data.filter((payment) => payment.fineId === fine.id) : []),
    [fine, payments.data],
  );

  usePendingPaymentSync(finePayments, (results) => {
    const resolved = results.find((item) => item.paymentStatus !== 'pending');
    if (resolved) {
      setFeedback(feedbackForPaymentStatus(resolved.paymentStatus));
    }
  });

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/praktikan/fines' as Href);
  };

  const handlePay = async () => {
    if (!fine || busy) return;
    setBusy(true);
    setFeedback({
      tone: 'warning',
      title: 'Membuka Midtrans',
      message: 'Selesaikan pembayaran pada halaman Midtrans Sandbox yang terbuka.',
    });
    try {
      const created = await createFinePayment(fine.id);
      await openMidtransCheckout(created.redirectUrl);
      setFeedback({
        tone: 'warning',
        title: 'Memeriksa pembayaran',
        message: 'Status transaksi sedang diverifikasi ke backend.',
      });
      const verified = await verifyPayment(created.paymentId);
      setFeedback(feedbackForPaymentStatus(verified.paymentStatus));
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Pembayaran tidak dapat diproses',
        message: getPaymentErrorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (payment: Payment) => {
    if (verifyingId) return;
    setVerifyingId(payment.id);
    setFeedback(null);
    try {
      const result = await verifyPayment(payment.id);
      setFeedback(feedbackForPaymentStatus(result.paymentStatus));
    } catch (error) {
      setFeedback({
        tone: 'error',
        title: 'Status belum dapat diperiksa',
        message: getPaymentErrorMessage(error),
      });
    } finally {
      setVerifyingId(null);
    }
  };

  const loading = fines.loading && !fine;
  const tone = fine ? statusTone(fine.status) : null;
  const canPay = Boolean(fine && canStartPayment(fine.status));

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Rincian Tagihan"
        eyebrow="Peran Praktikan"
        onBack={handleBack}
        fallbackHref={'/praktikan/fines' as Href}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.centeredTitle}>Memuat tagihan...</Text>
        </View>
      ) : !fine ? (
        <View style={styles.centered}>
          <View style={styles.stateIcon}>
            <Ionicons name="receipt-outline" size={28} color={colors.primary} />
          </View>
          <Text style={styles.centeredTitle}>
            {fines.error ? 'Tagihan tidak dapat dimuat' : 'Tagihan tidak ditemukan'}
          </Text>
          <Text style={styles.centeredCopy}>
            {fines.error
              ?? 'Tagihan ini mungkin bukan milik akun yang sedang masuk atau sudah tidak tersedia.'}
          </Text>
          <TouchableOpacity
            style={styles.primaryAction}
            onPress={fines.error ? fines.retry : handleBack}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.primaryActionText}>
              {fines.error ? 'Coba Lagi' : 'Kembali ke daftar'}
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
                    name={statusIcon(fine.status)}
                    size={26}
                    color={tone?.color ?? colors.primary}
                  />
                </View>
                <View style={styles.statusHeaderCopy}>
                  <Text style={styles.statusEyebrow}>STATUS TAGIHAN</Text>
                  <FineStatusBadge status={fine.status} />
                </View>
              </View>
              <View style={styles.statusCopy}>
                <Text style={styles.statusTitle}>{formatRupiah(fine.amount)}</Text>
                <Text style={styles.statusMeta}>
                  {fine.status === 'unpaid'
                    ? 'Belum ada pembayaran aktif.'
                    : fine.status === 'pending'
                      ? 'Ada transaksi yang masih menunggu penyelesaian.'
                      : fine.status === 'paid'
                        ? 'Pembayaran sudah diverifikasi backend.'
                        : fine.status === 'cancelled'
                          ? 'Tagihan tidak lagi dapat ditagih.'
                          : 'Percobaan terakhir gagal; tagihan dapat dibayar ulang.'}
                </Text>
              </View>
            </View>

            {fine.reconciliationRequired ? (
              <View style={styles.warningCard}>
                <Ionicons name="alert-circle" size={18} color={colors.warning} />
                <Text style={styles.warningText}>
                  Tagihan ini perlu rekonsiliasi manual (K-04). Status pembayaran tidak diubah
                  otomatis oleh keputusan izin.
                </Text>
              </View>
            ) : null}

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

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Informasi Tagihan</Text>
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
                icon="document-text-outline"
                label="Alasan"
                value={fine.reason ?? 'Denda keterlambatan praktikum'}
              />
              <InfoRow
                icon="time-outline"
                label="Dibuat"
                value={formatDateTime(fine.createdAt)}
              />
              {fine.updatedAt ? (
                <InfoRow
                  icon="refresh-outline"
                  label="Diperbarui"
                  value={formatDateTime(fine.updatedAt)}
                />
              ) : null}
              {fine.paidAt ? (
                <InfoRow
                  icon="checkmark-done-outline"
                  label="Dibayar"
                  value={formatDateTime(fine.paidAt)}
                />
              ) : null}
              {fine.cancelledAt ? (
                <InfoRow
                  icon="close-circle-outline"
                  label="Dibatalkan"
                  value={formatDateTime(fine.cancelledAt)}
                />
              ) : null}
              {fine.cancelReason ? (
                <InfoRow
                  icon="information-circle-outline"
                  label="Alasan pembatalan"
                  value={fine.cancelReason}
                />
              ) : null}
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>Transaksi Pembayaran</Text>
                <Text style={styles.sectionCount}>
                  {finePayments.length === 0 ? 'Belum ada' : `${finePayments.length} transaksi`}
                </Text>
              </View>

              {payments.error && finePayments.length === 0 ? (
                <Text style={styles.inlineError}>{payments.error}</Text>
              ) : finePayments.length === 0 ? (
                <Text style={styles.sectionEmpty}>
                  Transaksi Midtrans akan tercatat di sini setelah kamu memulai pembayaran.
                </Text>
              ) : (
                <View style={styles.paymentList}>
                  {finePayments.map((payment) => {
                    const isVerifying = verifyingId === payment.id;
                    return (
                      <View key={payment.id} style={styles.paymentCard}>
                        <TouchableOpacity
                          style={styles.paymentTop}
                          onPress={() => router.push(paymentDetailHref(payment.id) as Href)}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`Buka transaksi ${payment.gatewayOrderId}`}
                        >
                          <View style={styles.paymentCopy}>
                            <Text style={styles.paymentOrder} numberOfLines={1}>
                              {payment.gatewayOrderId || payment.id}
                            </Text>
                            <Text style={styles.paymentMeta}>
                              {formatDateTime(payment.createdAt)}
                            </Text>
                          </View>
                          <PaymentStatusBadge status={payment.status} />
                        </TouchableOpacity>
                        <Text style={styles.paymentHint}>
                          {paymentStatusHint(payment.status)}
                        </Text>
                        {payment.status === 'pending' ? (
                          <TouchableOpacity
                            style={[styles.verifyButton, isVerifying && styles.buttonDisabled]}
                            onPress={() => void handleVerify(payment)}
                            disabled={Boolean(verifyingId)}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel="Periksa status transaksi"
                          >
                            {isVerifying ? (
                              <ActivityIndicator size="small" color={colors.primaryDark} />
                            ) : (
                              <Ionicons name="refresh" size={15} color={colors.primaryDark} />
                            )}
                            <Text style={styles.verifyButtonText}>Periksa Status</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            <View style={styles.securityCard}>
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
              <Text style={styles.securityText}>
                Pembayaran diproses melalui backend dan Midtrans Sandbox. Status berhasil hanya
                ditetapkan setelah verifikasi server; aplikasi tidak menyimpan Server Key.
              </Text>
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionDock,
              { paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            {canPay ? (
              <>
                <TouchableOpacity
                  style={[styles.payButton, busy && styles.buttonDisabled]}
                  onPress={() => void handlePay()}
                  disabled={busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={
                    fine.status === 'pending' ? 'Lanjutkan pembayaran' : 'Bayar tagihan sekarang'
                  }
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.textOnPrimary} />
                  ) : (
                    <Ionicons name="card-outline" size={20} color={colors.textOnPrimary} />
                  )}
                  <Text style={styles.payButtonText}>
                    {busy
                      ? 'Memproses...'
                      : fine.status === 'pending'
                        ? 'Lanjutkan Pembayaran'
                        : 'Bayar Sekarang'}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.actionHint}>
                  Nominal {formatRupiah(fine.amount)} · pembayaran aman melalui Midtrans.
                </Text>
              </>
            ) : (
              <Text style={styles.actionHint}>
                {fine.status === 'paid'
                  ? 'Tagihan ini sudah lunas.'
                  : fine.status === 'cancelled'
                    ? 'Tagihan ini sudah dibatalkan dan tidak dapat dibayar.'
                    : 'Tidak ada tindakan pembayaran yang tersedia.'}
              </Text>
            )}
          </View>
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
  inlineError: {
    color: colors.danger,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 19,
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
  paymentList: {
    gap: spacing.sm,
  },
  paymentCard: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  paymentTop: {
    minHeight: 44,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  paymentCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  paymentOrder: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  paymentMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  paymentHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  verifyButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primarySofter,
  },
  verifyButtonText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13,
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
  payButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDark,
  },
  payButtonText: {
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
