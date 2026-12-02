import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  type GestureResponderEvent,
  Platform,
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
import { formatDateTime } from '../../utils/format';
import { PaymentStatusBadge } from './PaymentBadges';
import {
  PAYMENT_STATUSES,
  type PaymentStatus,
} from './payment.types';
import { PAYMENT_ROUTES, paymentDetailHref } from './paymentRoutes';
import { formatRupiah } from './payment.utils';

type FilterKey = 'all' | PaymentStatus;

const SHORT_PAYMENT_FILTER_LABELS: Record<PaymentStatus, string> = {
  success: 'Berhasil',
  pending: 'Menunggu',
  failed: 'Gagal',
  expired: 'Kedaluwarsa',
  cancelled: 'Batal',
};

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'success', label: SHORT_PAYMENT_FILTER_LABELS.success },
  { key: 'pending', label: SHORT_PAYMENT_FILTER_LABELS.pending },
  { key: 'failed', label: SHORT_PAYMENT_FILTER_LABELS.failed },
  { key: 'expired', label: SHORT_PAYMENT_FILTER_LABELS.expired },
  { key: 'cancelled', label: SHORT_PAYMENT_FILTER_LABELS.cancelled },
];

function truncateOrderMiddle(value: string): string {
  if (value.length <= 22) return value;
  return `${value.slice(0, 11)}...${value.slice(-8)}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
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

export default function PaymentHistoryScreen() {
  const params = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const selectedPaymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0]
    : params.paymentId;
  const payments = usePayments();
  const fines = useFines();
  const sessionResult = useSessions();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { syncNow } = usePendingPaymentSync(payments.data);

  const sessionById = useMemo(
    () => new Map(sessionResult.data.map((session) => [session.id, session])),
    [sessionResult.data],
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
  const failedTotalCount = (counts.failed ?? 0) + (counts.expired ?? 0);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/praktikan');
  };

  const handleCopyOrder = async (
    event: GestureResponderEvent,
    paymentId: string,
    orderCode: string,
  ) => {
    event.stopPropagation();
    const ok = await copyTextToClipboard(orderCode);
    if (ok) {
      setCopiedId(paymentId);
      setTimeout(() => {
        setCopiedId((current) => (current === paymentId ? null : current));
      }, 1800);
    }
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
        <View style={styles.heroBlock}>
          <DashboardHeroCard
            eyebrow="Total pembayaran berhasil"
            primaryValue={formatRupiah(successTotal)}
            icon="card-outline"
            stats={[
              {
                label: 'Berhasil',
                value: String(counts.success ?? 0),
                icon: 'checkmark-circle-outline',
              },
              {
                label: 'Menunggu',
                value: String(counts.pending ?? 0),
                icon: 'time-outline',
              },
              {
                label: 'Gagal',
                value: String(failedTotalCount),
                icon: 'close-circle-outline',
              },
            ]}
          />

          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Buka daftar tagihan denda"
            onPress={() => router.replace(PAYMENT_ROUTES.fineList as Href)}
            style={({ pressed }) => [styles.crossLinkRow, pressed && styles.pressed]}
          >
            <Text style={styles.crossLinkText}>Lihat Daftar Tagihan</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.primaryDark} />
          </Pressable>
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
            <Pressable
              onPress={payments.retry}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang riwayat pembayaran"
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
          accessibilityLabel="Filter status pembayaran"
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
            <Pressable
              style={({ pressed }) => [styles.primaryAction, pressed && styles.pressed]}
              onPress={payments.retry}
              accessibilityRole="button"
            >
              <Text style={styles.primaryActionText}>Coba Lagi</Text>
            </Pressable>
          </View>
        ) : visiblePayments.length === 0 ? (
          <View style={styles.stateCard}>
            <View style={styles.stateIcon}>
              <Ionicons name="card-outline" size={26} color={colors.primary} />
            </View>
            <Text style={styles.stateTitle}>
              {filter === 'all'
                ? 'Belum ada transaksi pembayaran'
                : 'Tidak ada transaksi pada filter ini'}
            </Text>
            <Text style={styles.stateCopy}>
              Riwayat pembayaran tagihan denda akan tersimpan di sini setelah kamu memulai transaksi.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {visiblePayments.map((payment) => {
              const session = sessionById.get(payment.sessionId);
              const selected = payment.id === selectedPaymentId;
              const orderCode = payment.gatewayOrderId || payment.id;
              const isCopied = copiedId === payment.id;

              return (
                <Pressable
                  key={payment.id}
                  style={({ pressed }) => [
                    styles.card,
                    selected && styles.cardSelected,
                    pressed && styles.cardPressed,
                  ]}
                  onPress={() => router.push(paymentDetailHref(payment.id) as Href)}
                  accessibilityRole="button"
                  accessibilityLabel={`Buka transaksi ${orderCode}`}
                >
                  {selected ? (
                    <View style={styles.selectedTag}>
                      <Ionicons name="notifications-outline" size={12} color={colors.primaryDark} />
                      <Text style={styles.selectedTagText}>Transaksi dari notifikasi</Text>
                    </View>
                  ) : null}

                  <View style={styles.cardTopRow}>
                    <Text style={styles.amountValue}>{formatRupiah(payment.amount)}</Text>
                    <Text style={styles.dateText}>{formatDateTime(payment.createdAt)}</Text>
                  </View>

                  <View style={styles.supportBlock}>
                    <Text style={styles.courseTitle} numberOfLines={2}>
                      {session
                        ? `${session.practicumName} · Kelas ${session.className}`
                        : 'Pembayaran tagihan praktikum'}
                    </Text>

                    <View style={styles.orderRow}>
                      <Text style={styles.orderCode} numberOfLines={1}>
                        {truncateOrderMiddle(orderCode)}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Salin kode order ${orderCode}`}
                        onPress={(e) => void handleCopyOrder(e, payment.id, orderCode)}
                        style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
                        hitSlop={6}
                      >
                        <Ionicons
                          name={isCopied ? 'checkmark-outline' : 'copy-outline'}
                          size={14}
                          color={isCopied ? colors.success : colors.primaryDark}
                        />
                        <Text style={[styles.copyBtnText, isCopied && styles.copyBtnTextDone]}>
                          {isCopied ? 'Disalin' : 'Salin'}
                        </Text>
                      </Pressable>
                    </View>

                    {payment.paymentType ? (
                      <Text style={styles.methodText} numberOfLines={1}>
                        Metode: {payment.paymentType}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.cardFooter}>
                    <PaymentStatusBadge status={payment.status} />
                    <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} />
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
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    backgroundColor: colors.surface,
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  cardSelected: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  cardPressed: {
    backgroundColor: colors.primarySofter,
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
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  amountValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  dateText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  supportBlock: {
    gap: 5,
  },
  courseTitle: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  orderCode: {
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  copyBtn: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: '#F5D6E3',
  },
  copyBtnText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  copyBtnTextDone: {
    color: colors.success,
  },
  methodText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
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
