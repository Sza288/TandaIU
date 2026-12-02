import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { formatRupiah } from '../payment/payment.utils';
import type { FinancialStatistics } from './reporting.types';

const STATUS_COLORS: Record<string, string> = {
  paid: colors.success,
  unpaid: colors.warning,
  pending: '#F59E0B',
  failed: colors.danger,
  cancelled: colors.neutral,
};

export default function FinancialCharts({ stats }: { stats: FinancialStatistics }) {
  const hasAnyData = stats.totalFineCount > 0 || stats.cancelledCount > 0;

  if (!hasAnyData) {
    return (
      <View style={styles.emptyCard}>
        <Ionicons name="stats-chart-outline" size={32} color={colors.primary} />
        <Text style={styles.emptyTitle}>Belum ada statistik keuangan</Text>
        <Text style={styles.emptyBody}>
          Statistik denda dan pembayaran akan muncul otomatis berdasarkan data aktual Firestore.
        </Text>
      </View>
    );
  }

  const maxPeriodAmount = Math.max(
    1,
    ...stats.byPeriod.map((item) => Math.max(item.totalFineAmount, item.paidAmount)),
  );
  const totalStatusCount = Math.max(
    1,
    stats.byStatus.reduce((sum, item) => sum + item.count, 0),
  );
  const maxClassAmount = Math.max(1, ...stats.byClass.map((item) => item.totalAmount));
  const maxCourseAmount = Math.max(1, ...stats.byCourse.map((item) => item.totalAmount));

  return (
    <View style={styles.container}>
      {/* 7 KPI Statistik Utama */}
      <View style={styles.kpiGrid}>
        <KpiCard
          label="Total Nominal Denda"
          value={formatRupiah(stats.totalFineAmount)}
          meta={`${stats.totalFineCount} tagihan aktif`}
          tone="primary"
        />
        <KpiCard
          label="Denda Lunas"
          value={formatRupiah(stats.paidAmount)}
          meta={`${stats.paidCount} terverifikasi`}
          tone="success"
        />
        <KpiCard
          label="Belum Dibayar"
          value={formatRupiah(stats.unpaidAmount)}
          meta={`${stats.unpaidCount} tagihan`}
          tone="warning"
        />
        <KpiCard
          label="Pembayaran Pending"
          value={formatRupiah(stats.pendingAmount)}
          meta={`${stats.pendingCount} menunggu`}
          tone="warning"
        />
        <KpiCard
          label="Pembayaran Gagal"
          value={formatRupiah(stats.failedAmount)}
          meta={`${stats.failedCount} gagal/kedaluwarsa`}
          tone="danger"
        />
        <KpiCard
          label="Praktikan & Transaksi"
          value={`${stats.uniqueFinedStudentsCount} orang`}
          meta={`${stats.successfulTransactionsCount} transaksi berhasil`}
          tone="neutral"
        />
      </View>

      {/* Grafik Status Denda */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Distribusi Status Denda</Text>
        <Text style={styles.cardSub}>
          Status dihitung unik per tagihan dari verifikasi backend (tanpa hitung ganda).
        </Text>
        <View style={styles.stackedBar}>
          {stats.byStatus
            .filter((item) => item.count > 0)
            .map((item) => (
              <View
                key={item.status}
                style={[
                  styles.stackedSegment,
                  {
                    flex: item.count / totalStatusCount,
                    backgroundColor: STATUS_COLORS[item.status] ?? colors.primary,
                  },
                ]}
              />
            ))}
        </View>
        <View style={styles.legendList}>
          {stats.byStatus.map((item) => {
            const pct = Math.round((item.count / totalStatusCount) * 100);
            return (
              <View key={item.status} style={styles.legendRow}>
                <View style={styles.legendLeft}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: STATUS_COLORS[item.status] ?? colors.primary },
                    ]}
                  />
                  <Text style={styles.legendLabel}>{item.label}</Text>
                </View>
                <Text style={styles.legendValue}>
                  {item.count} ({pct}%) · {formatRupiah(item.amount)}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Grafik Pembayaran per Periode */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Grafik Pembayaran per Periode</Text>
        <Text style={styles.cardSub}>Perbandingan total tagihan aktif (pink) vs lunas (hijau).</Text>
        {stats.byPeriod.length === 0 ? (
          <Text style={styles.muted}>Belum ada data periode.</Text>
        ) : (
          <View style={styles.barGroupList}>
            {stats.byPeriod.map((point) => {
              const totalPct = Math.max(4, Math.round((point.totalFineAmount / maxPeriodAmount) * 100));
              const paidPct = point.paidAmount > 0
                ? Math.max(4, Math.round((point.paidAmount / maxPeriodAmount) * 100))
                : 0;
              return (
                <View key={point.key} style={styles.periodItem}>
                  <View style={styles.periodHeader}>
                    <Text style={styles.periodLabel}>{point.label}</Text>
                    <Text style={styles.periodMeta}>
                      Lunas {formatRupiah(point.paidAmount)} / {formatRupiah(point.totalFineAmount)}
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barTotal, { width: `${totalPct}%` }]} />
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barPaid, { width: `${paidPct}%` }]} />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Rekap Nominal Denda per Kelas */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Rekap Nominal Denda per Kelas</Text>
        {stats.byClass.length === 0 ? (
          <Text style={styles.muted}>Belum ada data kelas.</Text>
        ) : (
          <View style={styles.groupList}>
            {stats.byClass.map((row) => {
              const pct = Math.max(4, Math.round((row.totalAmount / maxClassAmount) * 100));
              return (
                <View key={row.id} style={styles.groupRow}>
                  <View style={styles.groupTop}>
                    <View style={styles.groupTitleWrap}>
                      <Text style={styles.groupTitle} numberOfLines={1}>{row.label}</Text>
                      {row.subLabel ? (
                        <Text style={styles.groupSub} numberOfLines={1}>{row.subLabel}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.groupAmount}>{formatRupiah(row.totalAmount)}</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barTotal, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.groupMeta}>
                    {row.fineCount} denda · Lunas {formatRupiah(row.paidAmount)} · Sisa {formatRupiah(row.outstandingAmount)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Rekap Denda per Mata Praktikum */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Rekap Denda per Mata Praktikum</Text>
        {stats.byCourse.length === 0 ? (
          <Text style={styles.muted}>Belum ada data mata praktikum.</Text>
        ) : (
          <View style={styles.groupList}>
            {stats.byCourse.map((row) => {
              const pct = Math.max(4, Math.round((row.totalAmount / maxCourseAmount) * 100));
              return (
                <View key={row.id} style={styles.groupRow}>
                  <View style={styles.groupTop}>
                    <Text style={styles.groupTitle} numberOfLines={1}>{row.label}</Text>
                    <Text style={styles.groupAmount}>{formatRupiah(row.totalAmount)}</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barCourse, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.groupMeta}>
                    {row.fineCount} denda · {row.paidCount} lunas · {row.unpaidCount} belum lunas
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

function KpiCard({
  label,
  value,
  meta,
  tone,
}: {
  label: string;
  value: string;
  meta: string;
  tone: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
}) {
  const accent =
    tone === 'primary'
      ? colors.primary
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.warning
          : tone === 'danger'
            ? colors.danger
            : colors.primaryDeep;

  return (
    <View style={styles.kpiCard}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, { color: accent }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.kpiMeta} numberOfLines={1}>
        {meta}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.md },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    gap: 3,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  kpiLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  kpiValue: {
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  kpiMeta: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardTitle: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 16,
  },
  cardSub: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  stackedBar: {
    height: 14,
    flexDirection: 'row',
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.neutralBg,
    marginTop: 4,
  },
  stackedSegment: { height: '100%' },
  legendList: { gap: 6, marginTop: 4 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  legendLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 13 },
  legendValue: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  barGroupList: { gap: spacing.sm, marginTop: 4 },
  periodItem: { gap: 4 },
  periodHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  periodLabel: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  periodMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    overflow: 'hidden',
  },
  barTotal: { height: '100%', backgroundColor: colors.primary, borderRadius: radius.pill },
  barPaid: { height: '100%', backgroundColor: colors.success, borderRadius: radius.pill },
  barCourse: { height: '100%', backgroundColor: colors.primaryDark, borderRadius: radius.pill },
  groupList: { gap: spacing.md, marginTop: 4 },
  groupRow: { gap: 4 },
  groupTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  groupTitleWrap: { flex: 1, minWidth: 0 },
  groupTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  groupSub: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 12 },
  groupAmount: {
    color: colors.primaryDeep,
    fontFamily: fonts.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  groupMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13 },
  emptyCard: {
    padding: spacing.xl,
    gap: spacing.xs,
    alignItems: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
