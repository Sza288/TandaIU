import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ScreenHeader from '../../components/ScreenHeader';
import { useFines, usePayments } from '../../hooks/useFines';
import { usePendingPaymentSync } from '../../hooks/usePendingPaymentSync';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatDateTime } from '../../utils/format';
import { FineStatusBadge, PaymentStatusBadge } from './PaymentBadges';
import {
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  type PaymentStatus,
} from './payment.types';
import { PAYMENT_ROUTES, paymentDetailHref } from './paymentRoutes';
import { formatRupiah, paymentStatusHint } from './payment.utils';

type FilterKey = 'all' | PaymentStatus;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  ...PAYMENT_STATUSES.map((status) => ({ key: status, label: PAYMENT_STATUS_LABELS[status] })),
];

export default function PaymentHistoryScreen() {
  const params = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const selectedPaymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0]
    : params.paymentId;
  const payments = usePayments();
  const fines = useFines();
  const sessionResult = useSessions();
  const [filter, setFilter] = useState<FilterKey>('all');
  const { syncNow } = usePendingPaymentSync(payments.data);

  const sessionById = useMemo(
    () => new Map(sessionResult.data.map((session) => [session.id, session])),
    [sessionResult.data],
  );
  const fineById = useMemo(
    () => new Map(fines.data.map((fine) => [fine.id, fine])),
    [fines.data],
  );

  const counts = useMemo(() => {
    const next: Record<string, number> = { all: payments.data.length };
    PAYMENT_STATUSES.forEach((status) => {
      next[status] = payments.data.filter((payment) => payment.status === status).length;
    });
    return next;
  }, [payments.data]);

  const visiblePayments = useMemo(
    () => payments.data.filter((payment) => filter === 'all' || payment.status === filter),
    [filter, payments.data],
  );

  const successTotal = useMemo(
    () => payments.data
      .filter((payment) => payment.status === 'success')
      .reduce((total, payment) => total + payment.amount, 0),
    [payments.data],
  );
  const pendingCount = useMemo(
    () => payments.data.filter((payment) => payment.status === 'pending').length,
    [payments.data],
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/praktikan');
  };

  const loading = payments.loading && payments.data.length === 0;
  const fatalError = payments.error && payments.data.length === 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Riwayat Pembayaran"
        eyebrow="Peran Praktikan"
        onBack={handleBack}
        fallbackHref="/praktikan"
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={false}
            onRefresh={() => {
              payments.retry();
              fines.retry();
              void syncNow();
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        <View style={styles.summaryCard}>
          <View style={styles.summaryTop}>
            <View style={styles.summaryIcon}>
              <Ionicons name="card-outline" size={24} color={colors.primary} />
            </View>
            <View style={styles.summaryCopy}>
              <Text style={styles.summaryLabel}>Total pembayaran berhasil</Text>
              <Text style={styles.summaryAmount}>{formatRupiah(successTotal)}</Text>
              <Text style={styles.summaryMeta}>
                {payments.data.length} transaksi
                {pendingCount > 0 ? ` · ${pendingCount} menunggu` : ''}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.summaryNavButton}
            onPress={() => router.replace(PAYMENT_ROUTES.fineList as Href)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Buka daftar tagihan denda"
          >
            <Ionicons name="receipt-outline" size={16} color={colors.primaryDark} />
            <Text style={styles.summaryNavText}>Lihat Daftar Tagihan</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primaryDark} />
          </TouchableOpacity>
        </View>

        {payments.fromCache ? (
          <View style={styles.infoBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
            <Text style={styles.infoBannerText}>
              Menampilkan riwayat tersimpan. Data terbaru dimuat saat koneksi tersedia.
            </Text>
          </View>
        ) : null}

        {payments.error && payments.data.length > 0 ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorBannerText}>{payments.error}</Text>
            <TouchableOpacity
              onPress={payments.retry}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang riwayat pembayaran"
              style={styles.bannerAction}
            >
              <Text style={styles.bannerActionText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          accessibilityLabel="Filter status pembayaran"
        >
          {FILTERS.map((item) => {
            const active = item.key === filter;
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(item.key)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Filter ${item.label}`}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {item.label}
                </Text>
                <View style={[styles.filterCount, active && styles.filterCountActive]}>
                  <Text style={[styles.filterCountText, active && styles.filterCountTextActive]}>
                    {counts[item.key] ?? 0}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateTitle}>Memuat riwayat pembayaran...</Text>
            <Text style={styles.stateCopy}>Transaksi diambil dari backend.</Text>
          </View>
        ) : fatalError ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="cloud-offline-outline" size={26} color={colors.danger} />
            </View>
            <Text style={styles.stateTitle}>Riwayat tidak dapat dimuat</Text>
            <Text style={styles.stateCopy}>{payments.error}</Text>
            <TouchableOpacity
              style={styles.primaryAction}
              onPress={payments.retry}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.primaryActionText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : visiblePayments.length === 0 ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="card-outline" size={26} color={colors.primary} />
            </View>
            <Text style={styles.stateTitle}>
              {filter === 'all' ? 'Belum ada transaksi pembayaran' : 'Tidak ada transaksi pada filter ini'}
            </Text>
            <Text style={styles.stateCopy}>
              Riwayat pembayaran tagihan denda akan tersimpan di sini setelah kamu memulai transaksi.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {visiblePayments.map((payment) => {
              const session = sessionById.get(payment.sessionId);
              const fine = fineById.get(payment.fineId);
              const selected = payment.id === selectedPaymentId;
              return (
                <TouchableOpacity
                  key={payment.id}
                  style={[styles.card, selected && styles.cardSelected]}
                  onPress={() => router.push(paymentDetailHref(payment.id) as Href)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`Buka transaksi ${payment.gatewayOrderId || payment.id}`}
                >
                  {selected ? (
                    <View style={styles.selectedTag}>
                      <Ionicons name="notifications-outline" size={12} color={colors.primaryDark} />
                      <Text style={styles.selectedTagText}>Transaksi dari notifikasi</Text>
                    </View>
                  ) : null}
                  <View style={styles.cardTop}>
                    <View style={styles.cardIcon}>
                      <Ionicons name="card-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={styles.cardCopy}>
                      <View style={styles.cardBadgeRow}>
                        <PaymentStatusBadge status={payment.status} />
                      </View>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {session?.practicumName ?? 'Pembayaran tagihan praktikum'}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={2}>
                        {session ? `Kelas ${session.className}` : 'Sesi terkait tidak ditemukan'}
                      </Text>
                      <Text style={styles.cardOrder} numberOfLines={1}>
                        {payment.gatewayOrderId || payment.id}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardMiddle}>
                    <Text style={styles.amountValue}>{formatRupiah(payment.amount)}</Text>
                    <Text style={styles.dateText}>{formatDateTime(payment.createdAt)}</Text>
                  </View>

                  {payment.paymentType ? (
                    <Text style={styles.methodText}>Metode: {payment.paymentType}</Text>
                  ) : null}

                  <Text style={styles.hint}>{paymentStatusHint(payment.status)}</Text>

                  <View style={styles.cardFooter}>
                    <View style={styles.fineRow}>
                      <Text style={styles.fineLabel}>Status tagihan</Text>
                      {fine ? (
                        <FineStatusBadge status={fine.status} />
                      ) : (
                        <Text style={styles.fineMissing}>Tidak tersedia</Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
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
  summaryCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  summaryNavButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primarySofter,
  },
  summaryNavText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  summaryIcon: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.primarySofter,
  },
  summaryCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  summaryLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  summaryAmount: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 26,
  },
  summaryMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  infoBannerText: {
    flex: 1,
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 19,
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
  errorBannerText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 19,
  },
  bannerAction: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  bannerActionText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 2,
  },
  filterChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  filterText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  filterTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  filterCount: {
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralBg,
  },
  filterCountActive: {
    backgroundColor: colors.surface,
  },
  filterCountText: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  filterCountTextActive: {
    color: colors.primaryDark,
  },
  list: {
    gap: spacing.sm,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  cardSelected: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  selectedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  selectedTagText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  cardIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 2,
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 22,
  },
  cardMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  cardOrder: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  cardMiddle: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  amountValue: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  dateText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  methodText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  fineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  fineLabel: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  fineMissing: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  stateIcon: {
    width: 52,
    height: 52,
    marginBottom: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    textAlign: 'center',
  },
  stateCopy: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  primaryAction: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  primaryActionText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
});
