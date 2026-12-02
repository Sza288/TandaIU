import { Ionicons } from '@expo/vector-icons';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatRupiah } from '../payment/payment.utils';
import type { FinancialStatistics, GroupStatRow } from './reporting.types';

type TooltipState = {
  chart: 'period' | 'status' | 'class' | 'course';
  id: string;
  title: string;
  countLabel: string;
  amountLabel: string;
  extraLabel?: string;
} | null;

type PastelBarTone = {
  fill: string;
  opacity: number;
};

type TrendRangeMonths = 3 | 6 | 12;

type TrendMonthBucket = {
  key: string;
  year: number;
  monthIndex: number;
  shortLabel: string;
  monthYearLabel: string;
  fullMonthYearLabel: string;
  totalFineAmount: number;
  paidAmount: number;
  unpaidAmount: number;
  fineCount: number;
  paidCount: number;
};

const TREND_RANGES: { months: TrendRangeMonths; label: string }[] = [
  { months: 3, label: '3 Bulan' },
  { months: 6, label: '6 Bulan' },
  { months: 12, label: '1 Tahun' },
];

const SHORT_MONTHS_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
] as const;

const FULL_MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;

const CHART_MAX_HEIGHT = 120;
const YEAR_COL_WIDTH = 58;
const YEAR_CONTENT_WIDTH = YEAR_COL_WIDTH * 12;
const CHART_AREA_HEIGHT = 176;

function parseYearMonth(key: string): { year: number; monthIndex: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return null;
  return { year, monthIndex };
}

function buildTrendBuckets(
  byPeriod: FinancialStatistics['byPeriod'],
  months: TrendRangeMonths,
): TrendMonthBucket[] {
  const periodMap = new Map(byPeriod.map((item) => [item.key, item]));

  let anchorYear: number;
  let anchorMonthIndex: number;
  const parsedKeys = byPeriod
    .map((item) => parseYearMonth(item.key))
    .filter((v): v is { year: number; monthIndex: number } => v !== null);

  if (parsedKeys.length > 0) {
    const latest = parsedKeys[parsedKeys.length - 1];
    anchorYear = latest.year;
    anchorMonthIndex = latest.monthIndex;
  } else {
    const now = new Date();
    anchorYear = now.getFullYear();
    anchorMonthIndex = now.getMonth();
  }

  const buckets: TrendMonthBucket[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const d = new Date(anchorYear, anchorMonthIndex - offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const found = periodMap.get(key);
    const totalFineAmount = found?.totalFineAmount ?? 0;
    const paidAmount = found?.paidAmount ?? 0;
    buckets.push({
      key,
      year: y,
      monthIndex: m,
      shortLabel: SHORT_MONTHS_ID[m],
      monthYearLabel: `${SHORT_MONTHS_ID[m]} ${y}`,
      fullMonthYearLabel: `${FULL_MONTHS_ID[m]} ${y}`,
      totalFineAmount,
      paidAmount,
      unpaidAmount: Math.max(0, totalFineAmount - paidAmount),
      fineCount: found?.fineCount ?? 0,
      paidCount: found?.paidCount ?? 0,
    });
  }
  return buckets;
}

function formatTrendRangeSpan(buckets: TrendMonthBucket[]): string {
  if (buckets.length === 0) return '';
  const first = buckets[0];
  const last = buckets[buckets.length - 1];
  if (first.year === last.year) {
    return `${first.shortLabel} sampai ${last.shortLabel} ${last.year}`;
  }
  return `${first.monthYearLabel} sampai ${last.monthYearLabel}`;
}

const STATUS_ORDER = ['paid', 'unpaid', 'pending', 'failed', 'cancelled'] as const;

const STATUS_PASTEL_TONES: Record<string, PastelBarTone> = {
  paid: { fill: colors.success, opacity: 0.48 },
  unpaid: { fill: colors.amber, opacity: 0.65 },
  pending: { fill: colors.rose300, opacity: 1 },
  failed: { fill: colors.danger, opacity: 0.45 },
  cancelled: { fill: colors.neutralBorder, opacity: 1 },
};

function formatRupiahCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000)
      .toFixed(abs % 1_000_000 === 0 ? 0 : 1)
      .replace('.', ',');
    return `${sign}Rp${val}jt`;
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000)
      .toFixed(abs % 1_000 === 0 ? 0 : 1)
      .replace('.', ',');
    return `${sign}Rp${val}rb`;
  }
  return `${sign}Rp${abs}`;
}

function collapseTopCategories(rows: GroupStatRow[]): GroupStatRow[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
    const courseCmp = (a.subLabel ?? '').localeCompare(b.subLabel ?? '', 'id');
    if (courseCmp !== 0) return courseCmp;
    return a.label.localeCompare(b.label, 'id');
  });
  if (sorted.length <= 5) return sorted;
  const topFour = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  const others: GroupStatRow = {
    id: '__others',
    label: 'Lainnya',
    subLabel: `${rest.length} kategori lainnya`,
    fineCount: rest.reduce((s, r) => s + r.fineCount, 0),
    paidCount: rest.reduce((s, r) => s + r.paidCount, 0),
    unpaidCount: rest.reduce((s, r) => s + r.unpaidCount, 0),
    totalAmount: rest.reduce((s, r) => s + r.totalAmount, 0),
    paidAmount: rest.reduce((s, r) => s + r.paidAmount, 0),
    outstandingAmount: rest.reduce((s, r) => s + r.outstandingAmount, 0),
  };
  return [...topFour, others];
}

export default function FinancialCharts({ stats }: { stats: FinancialStatistics }) {
  const [tooltip, setTooltip] = useState<TooltipState>(null);
  const [trendRange, setTrendRange] = useState<TrendRangeMonths>(6);
  const [showLeftFade, setShowLeftFade] = useState(false);

  const trendScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const pendingScrollEndRef = useRef(false);
  const isDraggingScrollRef = useRef(false);

  useEffect(() => {
    if (trendRange === 12) {
      pendingScrollEndRef.current = true;
      const timer = setTimeout(() => {
        trendScrollRef.current?.scrollToEnd({ animated: false });
      }, 40);
      return () => clearTimeout(timer);
    }
    pendingScrollEndRef.current = false;
    return undefined;
  }, [trendRange]);

  const handleTrendScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    setShowLeftFade(offsetX > 8);
  };

  const handleTrendContentSizeChange = () => {
    if (trendRange === 12 && pendingScrollEndRef.current) {
      pendingScrollEndRef.current = false;
      trendScrollRef.current?.scrollToEnd({ animated: false });
    }
  };

  const hasAnyData = stats.totalFineCount > 0 || stats.cancelledCount > 0;
  const unpaidTotalCount = stats.unpaidCount + stats.pendingCount + stats.failedCount;
  const unpaidTotalAmount = stats.unpaidAmount + stats.pendingAmount + stats.failedAmount;

  const orderedStatuses = useMemo(() => {
    const rank = new Map<string, number>(STATUS_ORDER.map((s, idx) => [s, idx]));
    return stats.byStatus
      .filter((item) => item.count > 0)
      .sort((a, b) => (rank.get(a.status) ?? 99) - (rank.get(b.status) ?? 99));
  }, [stats.byStatus]);

  const totalStatusCount = useMemo(
    () => Math.max(1, orderedStatuses.reduce((sum, item) => sum + item.count, 0)),
    [orderedStatuses],
  );

  const trendBuckets = useMemo(
    () => buildTrendBuckets(stats.byPeriod, trendRange),
    [stats.byPeriod, trendRange],
  );
  const maxTrendScale = useMemo(
    () =>
      Math.max(
        1,
        ...trendBuckets.map((item) => Math.max(item.totalFineAmount, item.paidAmount)),
      ),
    [trendBuckets],
  );
  const trendRangeTotal = useMemo(
    () => trendBuckets.reduce((sum, item) => sum + item.totalFineAmount, 0),
    [trendBuckets],
  );
  const trendRangePaid = useMemo(
    () => trendBuckets.reduce((sum, item) => sum + item.paidAmount, 0),
    [trendBuckets],
  );
  const trendRangePaidPct = trendRangeTotal > 0
    ? Math.round((trendRangePaid / trendRangeTotal) * 100)
    : 0;
  const trendSpanText = useMemo(() => formatTrendRangeSpan(trendBuckets), [trendBuckets]);

  const visibleClasses = useMemo(() => collapseTopCategories(stats.byClass), [stats.byClass]);
  const maxClassAmount = useMemo(
    () => Math.max(1, ...visibleClasses.map((item) => item.totalAmount)),
    [visibleClasses],
  );

  const visibleCourses = useMemo(() => collapseTopCategories(stats.byCourse), [stats.byCourse]);
  const maxCourseAmount = useMemo(
    () => Math.max(1, ...visibleCourses.map((item) => item.totalAmount)),
    [visibleCourses],
  );

  const toggleTooltip = (next: NonNullable<TooltipState>) => {
    setTooltip((current) =>
      current && current.chart === next.chart && current.id === next.id ? null : next,
    );
  };

  if (!hasAnyData) {
    return (
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.emptyBodyWrap}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="stats-chart-outline" size={24} color={colors.primaryDark} />
            </View>
            <Text style={styles.emptyTitle}>Belum ada data statistik</Text>
            <Text style={styles.emptyBody}>
              Statistik denda dan pembayaran akan tampil otomatis setelah data tercatat di Firestore.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  const paidPctOverall = Math.round((stats.paidCount / totalStatusCount) * 100);
  const topClass = visibleClasses[0];
  const topCourse = visibleCourses[0];

  return (
    <View style={styles.container}>
      {/* BARIS ANGKA RINGKASAN */}
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel} numberOfLines={1}>
                Total Denda
              </Text>
              <Text style={styles.summaryValue} numberOfLines={1}>
                {formatRupiahCompact(stats.totalFineAmount)}
              </Text>
              <Text style={styles.summarySub} numberOfLines={1}>
                {stats.totalFineCount} tagihan
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel} numberOfLines={1}>
                Lunas
              </Text>
              <Text style={styles.summaryValue} numberOfLines={1}>
                {formatRupiahCompact(stats.paidAmount)}
              </Text>
              <Text style={styles.summarySub} numberOfLines={1}>
                {stats.paidCount} lunas
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel} numberOfLines={1}>
                Belum Bayar
              </Text>
              <Text style={styles.summaryValue} numberOfLines={1}>
                {formatRupiahCompact(unpaidTotalAmount)}
              </Text>
              <Text style={styles.summarySub} numberOfLines={1}>
                {unpaidTotalCount} aktif
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* KARTU 1: TREN NOMINAL PER PERIODE (PILIHAN 3 BLN / 6 BLN / 1 THN) */}
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.cardBody}>
            <View style={styles.cardHeaderBlock}>
              <Text style={styles.cardTitle}>Tren Nominal per Periode</Text>
              <Text style={styles.cardSubtitle}>
                Total denda dan yang sudah lunas per bulan, {trendSpanText}.
              </Text>
            </View>

            {/* Segmented control 3 Bulan / 6 Bulan / 1 Tahun */}
            <View style={styles.rangeSegmentRow} accessibilityRole="tablist">
              {TREND_RANGES.map((opt) => {
                const active = trendRange === opt.months;
                return (
                  <Pressable
                    key={opt.months}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setTrendRange(opt.months);
                      setShowLeftFade(opt.months === 12);
                      setTooltip((curr) => (curr?.chart === 'period' ? null : curr));
                    }}
                    style={[
                      styles.rangeSegmentBtn,
                      active && styles.rangeSegmentBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.rangeSegmentText,
                        active && styles.rangeSegmentTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {trendRangeTotal === 0 ? (
              <View style={styles.rangeEmptyBox}>
                <Text style={styles.rangeEmptyTitle}>Belum ada denda pada rentang ini</Text>
                <Text style={styles.rangeEmptyBody}>
                  Tidak ada catatan denda untuk periode {trendSpanText}.
                </Text>
              </View>
            ) : (
              <View style={styles.chartCanvas}>
                <View style={styles.seriesLegendRow}>
                  <View style={styles.seriesLegendItem}>
                    <View style={[styles.legendSwatch, { backgroundColor: colors.rose300 }]} />
                    <Text style={styles.seriesLegendText}>Total denda</Text>
                  </View>
                  <View style={styles.seriesLegendItem}>
                    <View style={[styles.legendSwatch, { backgroundColor: colors.primary }]} />
                    <Text style={styles.seriesLegendText}>Lunas</Text>
                  </View>
                </View>

                {tooltip?.chart === 'period' ? (
                  <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
                ) : null}

                {trendRange === 12 ? (
                  <View style={styles.scrollableChartShell}>
                    <ScrollView
                      ref={trendScrollRef}
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      scrollEventThrottle={16}
                      onScroll={handleTrendScroll}
                      onContentSizeChange={handleTrendContentSizeChange}
                      onScrollBeginDrag={() => {
                        isDraggingScrollRef.current = true;
                      }}
                      onScrollEndDrag={() => {
                        setTimeout(() => {
                          isDraggingScrollRef.current = false;
                        }, 80);
                      }}
                      onMomentumScrollEnd={() => {
                        isDraggingScrollRef.current = false;
                      }}
                      contentContainerStyle={styles.yearScrollContent}
                    >
                      <View style={styles.yearChartInner}>
                        {/* Garis bantu horizontal ikut melebar selebar konten 12 bulan */}
                        <View style={styles.gridLinesLayer} pointerEvents="none">
                          <View style={styles.gridLine} />
                          <View style={styles.gridLine} />
                          <View style={styles.gridLine} />
                        </View>

                        <View style={styles.yearBarsRow}>
                          {trendBuckets.map((bucket, idx) => {
                            const hasValue = bucket.totalFineAmount > 0;
                            const totalH = hasValue
                              ? Math.max(
                                  8,
                                  Math.round(
                                    (bucket.totalFineAmount / maxTrendScale) * CHART_MAX_HEIGHT,
                                  ),
                                )
                              : 0;
                            const paidH =
                              bucket.paidAmount > 0
                                ? Math.min(
                                    totalH,
                                    Math.max(
                                      4,
                                      Math.round(
                                        (bucket.paidAmount / maxTrendScale) * CHART_MAX_HEIGHT,
                                      ),
                                    ),
                                  )
                                : 0;
                            const isSelected =
                              tooltip?.chart === 'period' && tooltip.id === bucket.key;
                            const xLabel =
                              idx === 0 || bucket.monthIndex === 0
                                ? `${bucket.shortLabel} ${String(bucket.year).slice(-2)}`
                                : bucket.shortLabel;

                            return (
                              <Pressable
                                key={bucket.key}
                                accessibilityRole="button"
                                accessibilityLabel={`${bucket.fullMonthYearLabel}, ${bucket.fineCount} denda, total ${formatRupiah(bucket.totalFineAmount)}, lunas ${formatRupiah(bucket.paidAmount)}`}
                                onPress={() => {
                                  if (isDraggingScrollRef.current) return;
                                  toggleTooltip({
                                    chart: 'period',
                                    id: bucket.key,
                                    title: bucket.fullMonthYearLabel,
                                    countLabel: `${bucket.fineCount} denda`,
                                    amountLabel: `Total ${formatRupiah(bucket.totalFineAmount)}`,
                                    extraLabel: `Lunas ${formatRupiah(bucket.paidAmount)} · Belum lunas ${formatRupiah(bucket.unpaidAmount)}`,
                                  });
                                }}
                                style={[
                                  styles.yearBarCol,
                                  isSelected && styles.verticalBarColSelected,
                                ]}
                              >
                                <View style={styles.barTopLabelSlot}>
                                  {hasValue ? (
                                    <Text style={styles.barTopValueYear} numberOfLines={1}>
                                      {formatRupiahCompact(bucket.totalFineAmount)}
                                    </Text>
                                  ) : null}
                                </View>

                                <View style={styles.singleBarTrackArea}>
                                  {hasValue ? (
                                    <View
                                      style={[
                                        styles.singleBarOuter,
                                        styles.barWidth12,
                                        { height: totalH },
                                      ]}
                                    >
                                      {paidH > 0 ? (
                                        <View
                                          style={[styles.singleBarPaidFill, { height: paidH }]}
                                        />
                                      ) : null}
                                    </View>
                                  ) : (
                                    <View style={[styles.emptyBarStub, styles.barWidth12]} />
                                  )}
                                </View>

                                <Text style={styles.xAxisLabel} numberOfLines={1}>
                                  {xLabel}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    </ScrollView>

                    {showLeftFade ? (
                      <View style={styles.leftEdgeFade} pointerEvents="none">
                        <Svg width={24} height={CHART_AREA_HEIGHT}>
                          <Defs>
                            <LinearGradient id="trendLeftFade" x1="0" y1="0" x2="1" y2="0">
                              <Stop offset="0%" stopColor={colors.surface} stopOpacity="0.95" />
                              <Stop offset="100%" stopColor={colors.surface} stopOpacity="0" />
                            </LinearGradient>
                          </Defs>
                          <Rect width={24} height={CHART_AREA_HEIGHT} fill="url(#trendLeftFade)" />
                        </Svg>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.verticalChartArea}>
                    {/* Garis bantu horizontal tipis */}
                    <View style={styles.gridLinesLayer} pointerEvents="none">
                      <View style={styles.gridLine} />
                      <View style={styles.gridLine} />
                      <View style={styles.gridLine} />
                    </View>

                    <View style={styles.verticalBarsRow}>
                      {trendBuckets.map((bucket) => {
                        const hasValue = bucket.totalFineAmount > 0;
                        const totalH = hasValue
                          ? Math.max(
                              8,
                              Math.round(
                                (bucket.totalFineAmount / maxTrendScale) * CHART_MAX_HEIGHT,
                              ),
                            )
                          : 0;
                        const paidH =
                          bucket.paidAmount > 0
                            ? Math.min(
                                totalH,
                                Math.max(
                                  4,
                                  Math.round(
                                    (bucket.paidAmount / maxTrendScale) * CHART_MAX_HEIGHT,
                                  ),
                                ),
                              )
                            : 0;
                        const isSelected =
                          tooltip?.chart === 'period' && tooltip.id === bucket.key;
                        const showTopLabel = trendRange === 3 ? true : hasValue;

                        return (
                          <Pressable
                            key={bucket.key}
                            accessibilityRole="button"
                            accessibilityLabel={`${bucket.fullMonthYearLabel}, ${bucket.fineCount} denda, total ${formatRupiah(bucket.totalFineAmount)}, lunas ${formatRupiah(bucket.paidAmount)}`}
                            onPress={() =>
                              toggleTooltip({
                                chart: 'period',
                                id: bucket.key,
                                title: bucket.fullMonthYearLabel,
                                countLabel: `${bucket.fineCount} denda`,
                                amountLabel: `Total ${formatRupiah(bucket.totalFineAmount)}`,
                                extraLabel: `Lunas ${formatRupiah(bucket.paidAmount)} · Belum lunas ${formatRupiah(bucket.unpaidAmount)}`,
                              })
                            }
                            style={[
                              styles.verticalBarCol,
                              trendRange === 3 && styles.verticalBarCol3,
                              trendRange === 6 && styles.verticalBarCol6,
                              isSelected && styles.verticalBarColSelected,
                            ]}
                          >
                            <View style={styles.barTopLabelSlot}>
                              {showTopLabel ? (
                                <Text style={styles.barTopValue} numberOfLines={1}>
                                  {formatRupiahCompact(bucket.totalFineAmount)}
                                </Text>
                              ) : null}
                            </View>

                            <View style={styles.singleBarTrackArea}>
                              {hasValue ? (
                                <View
                                  style={[
                                    styles.singleBarOuter,
                                    trendRange === 3 && styles.barWidth3,
                                    trendRange === 6 && styles.barWidth6,
                                    { height: totalH },
                                  ]}
                                >
                                  {paidH > 0 ? (
                                    <View style={[styles.singleBarPaidFill, { height: paidH }]} />
                                  ) : null}
                                </View>
                              ) : (
                                <View
                                  style={[
                                    styles.emptyBarStub,
                                    trendRange === 3 && styles.barWidth3,
                                    trendRange === 6 && styles.barWidth6,
                                  ]}
                                />
                              )}
                            </View>

                            <Text
                              style={[
                                styles.xAxisLabel,
                                trendRange === 6 && styles.xAxisLabel6,
                              ]}
                              numberOfLines={1}
                            >
                              {bucket.monthYearLabel}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {trendRange === 12 ? (
                  <Text style={styles.scrollHintText}>Geser untuk melihat bulan lain</Text>
                ) : null}

                <View style={styles.rangeSummaryRow}>
                  <Text style={styles.rangeSummaryText}>
                    Total {formatRupiah(trendRangeTotal)} · Lunas {formatRupiah(trendRangePaid)} (
                    {trendRangePaidPct}%)
                  </Text>
                </View>
              </View>
            )}
          </View>
        </View>
      </View>

      {/* KARTU 2: KOMPOSISI STATUS DENDA */}
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.cardBody}>
            <View style={styles.cardHeaderBlock}>
              <Text style={styles.cardTitle}>Komposisi Status Denda</Text>
              <Text style={styles.cardSubtitle}>
                {stats.paidCount} dari {totalStatusCount} tagihan ({paidPctOverall}%) berstatus lunas.
              </Text>
            </View>

            {orderedStatuses.length === 0 ? (
              <Text style={styles.emptyInline}>Belum ada status denda.</Text>
            ) : orderedStatuses.length === 1 ? (
              <View style={styles.conciseSingleRow}>
                <View style={styles.conciseLeft}>
                  <Text style={styles.conciseTitle}>{orderedStatuses[0].label}</Text>
                  <Text style={styles.conciseMeta}>
                    {orderedStatuses[0].count} tagihan (100%)
                  </Text>
                </View>
                <Text style={styles.conciseAmount}>
                  {formatRupiah(orderedStatuses[0].amount)}
                </Text>
              </View>
            ) : (
              <View style={styles.chartCanvas}>
                {tooltip?.chart === 'status' ? (
                  <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
                ) : null}

                <View style={styles.horizontalList}>
                  {orderedStatuses.map((item) => {
                    const pct = Math.max(4, Math.round((item.count / totalStatusCount) * 100));
                    const tone = STATUS_PASTEL_TONES[item.status] ?? {
                      fill: colors.rose300,
                      opacity: 1,
                    };
                    const isSelected = tooltip?.chart === 'status' && tooltip.id === item.status;

                    return (
                      <Pressable
                        key={item.status}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.label}, ${item.count} tagihan, ${formatRupiah(item.amount)}`}
                        onPress={() =>
                          toggleTooltip({
                            chart: 'status',
                            id: item.status,
                            title: item.label,
                            countLabel: `${item.count} tagihan (${pct}%)`,
                            amountLabel: formatRupiah(item.amount),
                          })
                        }
                        style={[
                          styles.horizontalRow,
                          isSelected && styles.horizontalRowSelected,
                        ]}
                      >
                        <View style={styles.horizontalTop}>
                          <Text style={styles.horizontalLabel} numberOfLines={1}>
                            {item.label} ({item.count})
                          </Text>
                          <Text style={styles.horizontalRightText} numberOfLines={1}>
                            {formatRupiah(item.amount)} · {pct}%
                          </Text>
                        </View>
                        <View style={styles.pinkBarTrack}>
                          <View
                            style={[
                              styles.horizontalBarFill,
                              {
                                width: `${pct}%`,
                                backgroundColor: tone.fill,
                                opacity: tone.opacity,
                              },
                            ]}
                          />
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        </View>
      </View>

      {/* KARTU 3: REKAP NOMINAL PER KELAS */}
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.cardBody}>
            <View style={styles.cardHeaderBlock}>
              <Text style={styles.cardTitle}>Rekap Nominal per Kelas</Text>
              <Text style={styles.cardSubtitle}>
                {topClass
                  ? `Tertinggi: ${topClass.label} (${formatRupiah(topClass.totalAmount)}).`
                  : 'Belum ada rekap per kelas.'}
              </Text>
            </View>

            {visibleClasses.length === 0 ? (
              <Text style={styles.emptyInline}>Belum ada data kelas.</Text>
            ) : visibleClasses.length === 1 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  toggleTooltip({
                    chart: 'class',
                    id: visibleClasses[0].id,
                    title: visibleClasses[0].label,
                    countLabel: `${visibleClasses[0].fineCount} denda (${visibleClasses[0].paidCount} lunas)`,
                    amountLabel: formatRupiah(visibleClasses[0].totalAmount),
                    extraLabel: `Sisa ${formatRupiah(visibleClasses[0].outstandingAmount)}`,
                  })
                }
                style={styles.conciseSingleRow}
              >
                <View style={styles.conciseLeft}>
                  <Text style={styles.conciseTitle} numberOfLines={2}>
                    {visibleClasses[0].label}
                  </Text>
                  <Text style={styles.conciseMeta} numberOfLines={1}>
                    {visibleClasses[0].fineCount} denda
                  </Text>
                </View>
                <Text style={styles.conciseAmount} numberOfLines={1}>
                  {formatRupiah(visibleClasses[0].totalAmount)}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.chartCanvas}>
                {tooltip?.chart === 'class' ? (
                  <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
                ) : null}

                <View style={styles.horizontalList}>
                  {visibleClasses.map((row) => {
                    const pct = Math.max(4, Math.round((row.totalAmount / maxClassAmount) * 100));
                    const isSelected = tooltip?.chart === 'class' && tooltip.id === row.id;

                    return (
                      <Pressable
                        key={row.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${row.label}, ${row.fineCount} denda, ${formatRupiah(row.totalAmount)}`}
                        onPress={() =>
                          toggleTooltip({
                            chart: 'class',
                            id: row.id,
                            title: row.label,
                            countLabel: `${row.fineCount} denda (${row.paidCount} lunas)`,
                            amountLabel: formatRupiah(row.totalAmount),
                            extraLabel: `Sisa ${formatRupiah(row.outstandingAmount)}`,
                          })
                        }
                        style={[
                          styles.horizontalRow,
                          isSelected && styles.horizontalRowSelected,
                        ]}
                      >
                        <View style={styles.horizontalTop}>
                          <Text style={styles.horizontalLabel} numberOfLines={2}>
                            {row.label} ({row.fineCount})
                          </Text>
                          <Text style={styles.horizontalRightText} numberOfLines={1}>
                            {formatRupiah(row.totalAmount)}
                          </Text>
                        </View>
                        <View style={styles.pinkBarTrack}>
                          <View
                            style={[
                              styles.horizontalBarFill,
                              { width: `${pct}%`, backgroundColor: colors.rose300 },
                            ]}
                          />
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
            {visibleClasses.length === 1 && tooltip?.chart === 'class' ? (
              <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
            ) : null}
          </View>
        </View>
      </View>

      {/* KARTU 4: REKAP NOMINAL PER MATA PRAKTIKUM */}
      <View style={styles.cardShell}>
        <View style={styles.cardInner}>
          <View style={styles.cardBody}>
            <View style={styles.cardHeaderBlock}>
              <Text style={styles.cardTitle}>Rekap Nominal per Mata Praktikum</Text>
              <Text style={styles.cardSubtitle}>
                {topCourse
                  ? `Tertinggi: ${topCourse.label} (${formatRupiah(topCourse.totalAmount)}).`
                  : 'Belum ada rekap per mata praktikum.'}
              </Text>
            </View>

            {visibleCourses.length === 0 ? (
              <Text style={styles.emptyInline}>Belum ada data mata praktikum.</Text>
            ) : visibleCourses.length === 1 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  toggleTooltip({
                    chart: 'course',
                    id: visibleCourses[0].id,
                    title: visibleCourses[0].label,
                    countLabel: `${visibleCourses[0].fineCount} denda (${visibleCourses[0].paidCount} lunas)`,
                    amountLabel: formatRupiah(visibleCourses[0].totalAmount),
                    extraLabel: `Belum lunas: ${visibleCourses[0].unpaidCount}`,
                  })
                }
                style={styles.conciseSingleRow}
              >
                <View style={styles.conciseLeft}>
                  <Text style={styles.conciseTitle} numberOfLines={2}>
                    {visibleCourses[0].label}
                  </Text>
                  <Text style={styles.conciseMeta} numberOfLines={1}>
                    {visibleCourses[0].fineCount} denda
                  </Text>
                </View>
                <Text style={styles.conciseAmount} numberOfLines={1}>
                  {formatRupiah(visibleCourses[0].totalAmount)}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.chartCanvas}>
                {tooltip?.chart === 'course' ? (
                  <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
                ) : null}

                <View style={styles.horizontalList}>
                  {visibleCourses.map((row) => {
                    const pct = Math.max(4, Math.round((row.totalAmount / maxCourseAmount) * 100));
                    const isSelected = tooltip?.chart === 'course' && tooltip.id === row.id;

                    return (
                      <Pressable
                        key={row.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${row.label}, ${row.fineCount} denda, ${formatRupiah(row.totalAmount)}`}
                        onPress={() =>
                          toggleTooltip({
                            chart: 'course',
                            id: row.id,
                            title: row.label,
                            countLabel: `${row.fineCount} denda (${row.paidCount} lunas)`,
                            amountLabel: formatRupiah(row.totalAmount),
                            extraLabel: `Belum lunas: ${row.unpaidCount}`,
                          })
                        }
                        style={[
                          styles.horizontalRow,
                          isSelected && styles.horizontalRowSelected,
                        ]}
                      >
                        <View style={styles.horizontalTop}>
                          <Text style={styles.horizontalLabel} numberOfLines={2}>
                            {row.label} ({row.fineCount})
                          </Text>
                          <Text style={styles.horizontalRightText} numberOfLines={1}>
                            {formatRupiah(row.totalAmount)}
                          </Text>
                        </View>
                        <View style={styles.pinkBarTrack}>
                          <View
                            style={[
                              styles.horizontalBarFill,
                              {
                                width: `${pct}%`,
                                backgroundColor: colors.primary,
                                opacity: 0.72,
                              },
                            ]}
                          />
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
            {visibleCourses.length === 1 && tooltip?.chart === 'course' ? (
              <TooltipBanner tooltip={tooltip} onClose={() => setTooltip(null)} />
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

function TooltipBanner({
  tooltip,
  onClose,
}: {
  tooltip: NonNullable<TooltipState>;
  onClose: () => void;
}) {
  return (
    <View style={styles.tooltipBox}>
      <View style={styles.tooltipCopy}>
        <Text style={styles.tooltipTitle} numberOfLines={2}>
          {tooltip.title}
        </Text>
        <Text style={styles.tooltipLine}>
          {tooltip.countLabel} · {tooltip.amountLabel}
          {tooltip.extraLabel ? ` · ${tooltip.extraLabel}` : ''}
        </Text>
      </View>
      <Pressable onPress={onClose} accessibilityLabel="Tutup tooltip" hitSlop={8}>
        <Ionicons name="close" size={16} color={colors.inkSoft} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
  },
  cardShell: {
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.rose300,
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  cardInner: {
    borderRadius: 21,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
  },
  summaryCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  summaryDivider: {
    width: 1,
    height: 36,
    backgroundColor: colors.border,
  },
  summaryLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  summaryValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  summarySub: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  cardBody: {
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.surface,
  },
  cardHeaderBlock: {
    gap: 4,
  },
  cardTitle: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 16,
  },
  cardSubtitle: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  chartCanvas: {
    gap: spacing.sm,
  },
  rangeSegmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  rangeSegmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  rangeSegmentBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rangeSegmentText: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  rangeSegmentTextActive: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
  },
  rangeEmptyBox: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    gap: 4,
  },
  rangeEmptyTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  rangeEmptyBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    textAlign: 'center',
  },
  seriesLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  seriesLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  seriesLegendText: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  verticalChartArea: {
    position: 'relative',
    height: CHART_AREA_HEIGHT,
    paddingTop: 4,
    backgroundColor: colors.surface,
  },
  scrollableChartShell: {
    position: 'relative',
    height: CHART_AREA_HEIGHT,
    backgroundColor: colors.surface,
  },
  yearScrollContent: {
    width: YEAR_CONTENT_WIDTH,
  },
  yearChartInner: {
    position: 'relative',
    width: YEAR_CONTENT_WIDTH,
    height: CHART_AREA_HEIGHT,
    paddingTop: 4,
    backgroundColor: colors.surface,
  },
  yearBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    width: YEAR_CONTENT_WIDTH,
  },
  yearBarCol: {
    width: YEAR_COL_WIDTH,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    borderRadius: radius.md,
  },
  leftEdgeFade: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 24,
  },
  scrollHintText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlign: 'center',
  },
  gridLinesLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 26,
    height: CHART_MAX_HEIGHT,
    justifyContent: 'space-between',
  },
  gridLine: {
    height: 1,
    backgroundColor: colors.primarySofter,
  },
  verticalBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-evenly',
    gap: 4,
  },
  verticalBarCol: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    borderRadius: radius.md,
  },
  verticalBarCol3: {
    flex: 1,
  },
  verticalBarCol6: {
    flex: 1,
  },
  verticalBarColSelected: {
    backgroundColor: colors.primarySofter,
  },
  barTopLabelSlot: {
    height: 18,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  barTopValue: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  barTopValueYear: {
    width: YEAR_COL_WIDTH,
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  singleBarTrackArea: {
    height: CHART_MAX_HEIGHT,
    justifyContent: 'flex-end',
    alignItems: 'center',
    width: '100%',
  },
  singleBarOuter: {
    borderRadius: 8,
    backgroundColor: colors.rose300,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  emptyBarStub: {
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.border,
  },
  barWidth3: {
    width: 48,
  },
  barWidth6: {
    width: 40,
  },
  barWidth12: {
    width: 34,
    borderRadius: 7,
  },
  singleBarPaidFill: {
    width: '100%',
    backgroundColor: colors.primary,
  },
  xAxisLabel: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  xAxisLabel6: {
    letterSpacing: -0.3,
  },
  rangeSummaryRow: {
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.primarySofter,
    alignItems: 'center',
  },
  rangeSummaryText: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  horizontalList: {
    gap: spacing.md,
  },
  horizontalRow: {
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
  },
  horizontalRowSelected: {
    backgroundColor: colors.primarySofter,
  },
  horizontalTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  horizontalLabel: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 19,
  },
  horizontalRightText: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  pinkBarTrack: {
    width: '100%',
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  horizontalBarFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  conciseSingleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: 2,
  },
  conciseLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  conciseTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 19,
  },
  conciseMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  conciseAmount: {
    color: colors.primaryDark,
    fontFamily: fonts.heading,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  tooltipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tooltipCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tooltipTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  tooltipLine: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  emptyInline: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  emptyBodyWrap: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  emptyBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
