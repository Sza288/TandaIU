import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import ScreenHeader from '../../components/ScreenHeader';
import { useFines, usePayments } from '../../hooks/useFines';
import { usePendingPaymentSync } from '../../hooks/usePendingPaymentSync';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatDateLong } from '../../utils/format';
import { FineStatusBadge, PaymentStatusBadge } from './PaymentBadges';
import {
  FINE_STATUSES,
  type Fine,
  type FineStatus,
  type Payment,
} from './payment.types';
import { fineDetailHref, PAYMENT_ROUTES } from './paymentRoutes';
import {
  formatRupiah,
  latestPaymentForFine,
  sumOutstandingFines,
} from './payment.utils';

type FilterKey = 'all' | FineStatus;

const SHORT_FINE_FILTER_LABELS: Record<FineStatus, string> = {
  unpaid: 'Belum bayar',
  pending: 'Menunggu',
  paid: 'Lunas',
  failed: 'Gagal',
  cancelled: 'Batal',
};

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'unpaid', label: SHORT_FINE_FILTER_LABELS.unpaid },
  { key: 'pending', label: SHORT_FINE_FILTER_LABELS.pending },
  { key: 'failed', label: SHORT_FINE_FILTER_LABELS.failed },
  { key: 'paid', label: SHORT_FINE_FILTER_LABELS.paid },
  { key: 'cancelled', label: SHORT_FINE_FILTER_LABELS.cancelled },
];

function getAccentStripColor(fine: Fine, latestPayment: Payment | undefined): string {
  if (fine.status === 'paid') return colors.success;
  if (latestPayment) {
    if (latestPayment.status === 'success') return colors.success;
    if (latestPayment.status === 'pending') return colors.warning;
    if (latestPayment.status === 'failed' || latestPayment.status === 'expired') return colors.danger;
    return colors.neutral;
  }
  if (fine.status === 'unpaid' || fine.status === 'pending') return colors.warning;
  if (fine.status === 'failed') return colors.danger;
  return colors.neutral;
}

function getHelpfulReason(reason?: string): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) return null;
  if (/^\[Data Uji\]/i.test(trimmed)) return null;
  return trimmed;
}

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
        <View style={styles.heroBlock}>
          <DashboardHeroCard
            eyebrow="Total belum lunas"
            primaryValue={formatRupiah(outstandingTotal)}
            icon="receipt-outline"
            stats={[
              {
                label: 'Belum bayar',
                value: String(counts.unpaid ?? 0),
                icon: 'alert-circle-outline',
              },
              {
                label: 'Menunggu',
                value: String(counts.pending ?? 0),
                icon: 'time-outline',
              },
              {
                label: 'Gagal',
                value: String(counts.failed ?? 0),
                icon: 'close-circle-outline',
              },
            ]}
          />

          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Buka riwayat pembayaran"
            onPress={() => router.replace(PAYMENT_ROUTES.paymentHistory as Href)}
            style={({ pressed }) => [styles.crossLinkRow, pressed && styles.pressed]}
          >
            <Text style={styles.crossLinkText}>Lihat Riwayat Pembayaran</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.primaryDark} />
          </Pressable>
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
            <Pressable
              onPress={fines.retry}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang tagihan"
              style={styles.bannerAction}
            >
              <Text style={styles.bannerActionText}>Coba Lagi</Text>
            </Pressable>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.folderTabRow}
          accessibilityLabel="Filter status tagihan"
        >
          {FILTERS.map((item) => {
            const active = item.key === filter;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Filter ${item.label}`}
                onPress={() => setFilter(item.key)}
                style={({ pressed }) => [
                  styles.folderTab,
                  active && styles.folderTabActive,
                  pressed && !active && styles.folderTabPressed,
                ]}
              >
                <View style={styles.folderTabLabelRow}>
                  <Text style={[styles.folderTabText, active && styles.folderTabTextActive]}>
                    {item.label}
                  </Text>
                  <View style={[styles.folderCountPill, active && styles.folderCountPillActive]}>
                    <Text style={[styles.folderCountText, active && styles.folderCountTextActive]}>
                      {counts[item.key] ?? 0}
                    </Text>
                  </View>
                </View>
                {active ? <View style={styles.folderIndicator} /> : null}
              </Pressable>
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
            <Pressable
              style={({ pressed }) => [styles.primaryAction, pressed && styles.pressed]}
              onPress={fines.retry}
              accessibilityRole="button"
            >
              <Text style={styles.primaryActionText}>Coba Lagi</Text>
            </Pressable>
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
              const stripColor = getAccentStripColor(fine, latestPayment);
              const helpfulReason = getHelpfulReason(fine.reason);

              return (
                <Pressable
                  key={fine.id}
                  style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                  onPress={() => router.push(fineDetailHref(fine.id) as Href)}
                  accessibilityRole="button"
                  accessibilityLabel={`Buka tagihan ${formatRupiah(fine.amount)}`}
                >
                  <View style={[styles.statusStrip, { backgroundColor: stripColor }]} />
                  <View style={styles.cardBody}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {session?.practicumName ?? 'Tagihan denda praktikum'}
                      </Text>
                      <View style={styles.cardBadgeWrap}>
                        {fine.status === 'paid' ? (
                          <FineStatusBadge status="paid" />
                        ) : latestPayment ? (
                          <PaymentStatusBadge status={latestPayment.status} />
                        ) : (
                          <FineStatusBadge status={fine.status} />
                        )}
                      </View>
                    </View>

                    <Text style={styles.cardMeta} numberOfLines={2}>
                      {session
                        ? `Kelas ${session.className} · ${formatDateLong(session.startsAt)}`
                        : 'Sesi terkait tidak ditemukan'}
                    </Text>

                    {helpfulReason ? (
                      <Text style={styles.cardReason} numberOfLines={2}>
                        {helpfulReason}
                      </Text>
                    ) : null}

                    <View style={styles.cardFooter}>
                      <Text style={styles.amountValue}>{formatRupiah(fine.amount)}</Text>
                      <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} />
                    </View>
                  </View>
                </Pressable>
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
    backgroundColor: colors.surface,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxxl,
  },
  heroBlock: {
    gap: spacing.xs,
  },
  crossLinkRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    paddingHorizontal: 4,
  },
  crossLinkText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 13.5,
  },
  pressed: {
    opacity: 0.78,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 16,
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
    borderRadius: 16,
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
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 2,
  },
  folderTab: {
    paddingTop: 10,
    paddingBottom: 9,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: '#F8EFF3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  folderTabPressed: {
    backgroundColor: colors.primarySofter,
  },
  folderTabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  folderTabText: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  folderTabTextActive: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
  },
  folderCountPill: {
    minWidth: 20,
    height: 19,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: {
    backgroundColor: colors.primarySofter,
  },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: {
    color: colors.primaryDark,
  },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    flexDirection: 'row',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    backgroundColor: colors.surface,
    overflow: 'hidden',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  cardPressed: {
    backgroundColor: colors.primarySofter,
  },
  statusStrip: {
    width: 4,
  },
  cardBody: {
    flex: 1,
    padding: spacing.lg,
    gap: 6,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15.5,
    lineHeight: 21,
  },
  cardBadgeWrap: {
    flexShrink: 0,
  },
  cardMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  cardReason: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: 4,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
  },
  amountValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 17,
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
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  stateIcon: {
    width: 50,
    height: 50,
    marginBottom: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  stateTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 16,
    textAlign: 'center',
  },
  stateCopy: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13.5,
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
    fontSize: 14,
  },
});
