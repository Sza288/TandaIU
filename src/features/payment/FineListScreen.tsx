import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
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
import { formatDateLong } from '../../utils/format';
import { FineStatusBadge, PaymentStatusBadge } from './PaymentBadges';
import {
  FINE_STATUSES,
  FINE_STATUS_LABELS,
  type FineStatus,
} from './payment.types';
import { fineDetailHref, PAYMENT_ROUTES } from './paymentRoutes';
import {
  formatRupiah,
  isOutstandingFine,
  latestPaymentForFine,
  sumOutstandingFines,
} from './payment.utils';

type FilterKey = 'all' | FineStatus;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  ...FINE_STATUSES.map((status) => ({ key: status, label: FINE_STATUS_LABELS[status] })),
];

export default function FineListScreen() {
  const fines = useFines();
  const payments = usePayments();
  const sessionResult = useSessions();
  const [filter, setFilter] = useState<FilterKey>('all');
  const { syncNow } = usePendingPaymentSync(payments.data);

  const sessionById = useMemo(
    () => new Map(sessionResult.data.map((session) => [session.id, session])),
    [sessionResult.data],
  );

  const counts = useMemo(() => {
    const next: Record<string, number> = { all: fines.data.length };
    FINE_STATUSES.forEach((status) => {
      next[status] = fines.data.filter((fine) => fine.status === status).length;
    });
    return next;
  }, [fines.data]);

  const visibleFines = useMemo(
    () => fines.data.filter((fine) => filter === 'all' || fine.status === filter),
    [filter, fines.data],
  );

  const outstandingTotal = useMemo(() => sumOutstandingFines(fines.data), [fines.data]);
  const outstandingCount = useMemo(
    () => fines.data.filter(isOutstandingFine).length,
    [fines.data],
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/praktikan');
  };

  const loading = fines.loading && fines.data.length === 0;
  const fatalError = fines.error && fines.data.length === 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Tagihan Denda"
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
              fines.retry();
              payments.retry();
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
              <Ionicons name="receipt-outline" size={24} color={colors.primary} />
            </View>
            <View style={styles.summaryCopy}>
              <Text style={styles.summaryLabel}>Total belum lunas</Text>
              <Text style={styles.summaryAmount}>{formatRupiah(outstandingTotal)}</Text>
              <Text style={styles.summaryMeta}>
                {outstandingCount === 0
                  ? 'Tidak ada tagihan aktif'
                  : `${outstandingCount} tagihan perlu diselesaikan`}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.summaryNavButton}
            onPress={() => router.replace(PAYMENT_ROUTES.paymentHistory as Href)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Buka riwayat pembayaran"
          >
            <Ionicons name="card-outline" size={16} color={colors.primaryDark} />
            <Text style={styles.summaryNavText}>Lihat Riwayat Pembayaran</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primaryDark} />
          </TouchableOpacity>
        </View>

        {fines.fromCache ? (
          <View style={styles.infoBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
            <Text style={styles.infoBannerText}>
              Menampilkan riwayat tersimpan. Data terbaru dimuat saat koneksi tersedia.
            </Text>
          </View>
        ) : null}

        {fines.error && fines.data.length > 0 ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorBannerText}>{fines.error}</Text>
            <TouchableOpacity
              onPress={fines.retry}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang tagihan"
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
          accessibilityLabel="Filter status tagihan"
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
            <Text style={styles.stateTitle}>Memuat tagihan...</Text>
            <Text style={styles.stateCopy}>Data tagihan diambil dari backend.</Text>
          </View>
        ) : fatalError ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="cloud-offline-outline" size={26} color={colors.danger} />
            </View>
            <Text style={styles.stateTitle}>Tagihan tidak dapat dimuat</Text>
            <Text style={styles.stateCopy}>{fines.error}</Text>
            <TouchableOpacity
              style={styles.primaryAction}
              onPress={fines.retry}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.primaryActionText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : visibleFines.length === 0 ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="checkmark-done-outline" size={26} color={colors.primary} />
            </View>
            <Text style={styles.stateTitle}>
              {filter === 'all' ? 'Belum ada tagihan denda' : 'Tidak ada tagihan pada filter ini'}
            </Text>
            <Text style={styles.stateCopy}>
              Tagihan keterlambatan akan muncul di sini secara realtime.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {visibleFines.map((fine) => {
              const session = sessionById.get(fine.sessionId);
              const latestPayment = latestPaymentForFine(payments.data, fine.id);
              return (
                <TouchableOpacity
                  key={fine.id}
                  style={styles.card}
                  onPress={() => router.push(fineDetailHref(fine.id) as Href)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`Buka tagihan ${formatRupiah(fine.amount)}`}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.cardIcon}>
                      <Ionicons name="receipt-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={styles.cardCopy}>
                      <View style={styles.cardBadgeRow}>
                        <FineStatusBadge status={fine.status} />
                      </View>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {session?.practicumName ?? 'Tagihan denda praktikum'}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={2}>
                        {session
                          ? `Kelas ${session.className} · ${formatDateLong(session.startsAt)}`
                          : 'Sesi terkait tidak ditemukan'}
                      </Text>
                    </View>
                  </View>

                  {fine.reason ? (
                    <Text style={styles.cardReason} numberOfLines={2}>
                      {fine.reason}
                    </Text>
                  ) : null}

                  <View style={styles.cardFooter}>
                    <View style={styles.amountBlock}>
                      <Text style={styles.amountLabel}>Nominal tagihan</Text>
                      <Text style={styles.amountValue}>{formatRupiah(fine.amount)}</Text>
                    </View>
                    <View style={styles.cardFooterRight}>
                      {latestPayment ? (
                        <PaymentStatusBadge status={latestPayment.status} />
                      ) : (
                        <Text style={styles.noPaymentText}>Belum ada transaksi</Text>
                      )}
                      <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                    </View>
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
  cardReason: {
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
  amountBlock: {
    gap: 1,
  },
  amountLabel: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  amountValue: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  cardFooterRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  noPaymentText: {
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
