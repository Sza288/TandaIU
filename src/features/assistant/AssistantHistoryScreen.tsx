import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import { useSessions } from '../../hooks/useSessions';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatDateLong, formatTimeRange } from '../../utils/format';
import { getCourseById } from '../../utils/academic';
import { getMeetingNumber } from '../../utils/session';

type PeriodFilter = 'semua' | '7d' | '30d';

const PERIODS: { key: PeriodFilter; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: '7d', label: '7 Hari' },
  { key: '30d', label: '30 Hari' },
];

export default function AssistantHistoryScreen() {
  const { data: sessions } = useSessions();
  const [period, setPeriod] = useState<PeriodFilter>('semua');
  const [selectedPracticum, setSelectedPracticum] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [now] = useState(() => Date.now());

  const allClosedSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.status === 'ditutup')
        .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)),
    [sessions],
  );

  const practicumOptions = useMemo(
    () => [...new Set(allClosedSessions.map((s) => s.practicumName).filter(Boolean))].sort(),
    [allClosedSessions],
  );

  const closedSessions = useMemo(() => {
    const maxAgeMs = period === '7d'
      ? 7 * 24 * 60 * 60 * 1000
      : period === '30d'
        ? 30 * 24 * 60 * 60 * 1000
        : null;
    return allClosedSessions.filter((session) => {
      if (selectedPracticum && session.practicumName !== selectedPracticum) return false;
      if (maxAgeMs !== null) {
        const startsAtMs = Date.parse(session.startsAt);
        if (!Number.isFinite(startsAtMs) || now - startsAtMs > maxAgeMs) return false;
      }
      return true;
    });
  }, [allClosedSessions, now, period, selectedPracticum]);

  const goToDetail = (sessionId: string) => {
    router.push({ pathname: '/schedule/[id]', params: { id: sessionId } });
  };

  const goToRekap = (sessionId: string) => {
    router.push({ pathname: '/assistant/rekap/[sessionId]', params: { sessionId } });
  };

  const selectPracticum = (name: string) => {
    setSelectedPracticum(name);
    setFilterSheetOpen(false);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Riwayat</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{closedSessions.length} sesi</Text>
          </View>
        </View>

        <View style={styles.filterBlock}>
          {practicumOptions.length > 0 ? (
            <View style={styles.filterBar}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Filter praktikum"
                onPress={() => setFilterSheetOpen(true)}
                style={({ pressed }) => [
                  styles.filterTrigger,
                  selectedPracticum ? styles.filterTriggerActive : null,
                  pressed && styles.filterTriggerPressed,
                ]}
              >
                {({ pressed }) => (
                  <>
                    <Ionicons
                      name="options-outline"
                      size={15}
                      color={pressed ? colors.textOnPrimary : selectedPracticum ? colors.primaryDark : colors.inkSoft}
                    />
                    <Text
                      style={[
                        styles.filterTriggerText,
                        selectedPracticum ? styles.filterTriggerTextActive : null,
                        pressed && styles.filterTriggerTextPressed,
                      ]}
                      numberOfLines={1}
                    >
                      {selectedPracticum || 'Semua praktikum'}
                    </Text>
                    <Ionicons
                      name="chevron-down"
                      size={14}
                      color={pressed ? colors.textOnPrimary : selectedPracticum ? colors.primaryDark : colors.inkSoft}
                    />
                  </>
                )}
              </Pressable>

              {selectedPracticum ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reset filter praktikum"
                  onPress={() => setSelectedPracticum('')}
                  style={({ pressed }) => [styles.resetPill, pressed && styles.resetPillPressed]}
                >
                  {({ pressed }) => (
                    <Text style={[styles.resetPillText, pressed && styles.resetPillTextPressed]}>
                      Reset
                    </Text>
                  )}
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.periodStrip}
          >
            {PERIODS.map((item) => {
              const selected = period === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setPeriod(item.key)}
                  style={({ pressed }) => [
                    styles.periodPill,
                    selected && styles.periodPillSelected,
                    pressed && !selected && styles.periodPillPressed,
                  ]}
                >
                  <Text style={[styles.periodPillText, selected && styles.periodPillTextSelected]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {closedSessions.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="time-outline" size={22} color={colors.primaryDark} />
            </View>
            <Text style={styles.emptyTitle}>Belum ada riwayat sesi</Text>
            <Text style={styles.emptyBody}>
              {selectedPracticum || period !== 'semua'
                ? 'Tidak ada sesi selesai yang cocok dengan filter yang dipilih.'
                : 'Sesi yang sudah ditutup akan tampil di sini beserta rekap kehadirannya.'}
            </Text>
          </View>
        ) : (
          <View style={styles.groupedCard}>
            <View style={styles.groupedHeader}>
              <View style={styles.groupedHeaderLeft}>
                <Ionicons name="time" size={14} color={colors.primary} />
                <Text style={styles.groupedHeaderTitle}>Sesi praktikum selesai</Text>
              </View>
              <View style={styles.headerCountPill}>
                <Text style={styles.headerCountText}>{closedSessions.length}</Text>
              </View>
            </View>

            {closedSessions.map((session, index) => {
              const course = getCourseById(session.courseId);
              return (
                <View key={session.id} style={[styles.sessionItem, index > 0 && styles.rowBorder]}>
                  <View style={styles.cardTop}>
                    <View style={styles.rowIcon}>
                      <Ionicons name="book-outline" size={18} color={colors.primary} />
                    </View>
                    <View style={styles.cardCopy}>
                      <Text style={styles.cardMetaTop}>
                        {course ? `Semester ${course.semester} · ` : ''}Pertemuan {getMeetingNumber(session, sessions)}
                      </Text>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {session.practicumName}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>
                        Kelas {session.className} · {formatDateLong(session.startsAt)}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>
                        {formatTimeRange(session.startsAt, session.endsAt)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.actionBar}>
                    <Pressable
                      style={({ pressed }) => [styles.btnSoft, pressed && styles.btnSoftPressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Detail ${session.practicumName}`}
                      onPress={() => goToDetail(session.id)}
                    >
                      {({ pressed }) => (
                        <>
                          <Ionicons
                            name="eye-outline"
                            size={14}
                            color={pressed ? colors.textOnPrimary : colors.primaryDark}
                          />
                          <Text style={[styles.btnSoftText, pressed && styles.btnSoftTextPressed]}>
                            Detail
                          </Text>
                        </>
                      )}
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [styles.btnPrimary, pressed && styles.btnPrimaryPressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Rekap ${session.practicumName}`}
                      onPress={() => goToRekap(session.id)}
                    >
                      <Ionicons name="stats-chart-outline" size={14} color={colors.textOnPrimary} />
                      <Text style={styles.btnPrimaryText}>Lihat Rekap</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomNav />

      <Modal
        visible={filterSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterSheetOpen(false)}
      >
        <View style={styles.sheetRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup filter"
            onPress={() => setFilterSheetOpen(false)}
            style={styles.sheetBackdrop}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetGrabber} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter praktikum</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={() => setFilterSheetOpen(false)}
                style={({ pressed }) => [styles.sheetClose, pressed && styles.sheetClosePressed]}
              >
                {({ pressed }) => (
                  <Ionicons
                    name="close"
                    size={20}
                    color={pressed ? colors.textOnPrimary : colors.inkSoft}
                  />
                )}
              </Pressable>
            </View>

            <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
              <FilterOptionRow
                label="Semua praktikum"
                selected={selectedPracticum === ''}
                onPress={() => selectPracticum('')}
              />
              {practicumOptions.map((item) => (
                <FilterOptionRow
                  key={item}
                  label={item}
                  selected={selectedPracticum === item}
                  onPress={() => selectPracticum(item)}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function FilterOptionRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.sheetOption,
        selected && styles.sheetOptionSelected,
        pressed && styles.rowPressed,
      ]}
    >
      <Text style={[styles.sheetOptionText, selected && styles.sheetOptionTextSelected]}>
        {label}
      </Text>
      <Ionicons
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={20}
        color={selected ? colors.primary : colors.inkMuted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    gap: spacing.lg,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    color: colors.primary,
    fontFamily: fonts.heading,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  countBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  countBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  filterBlock: { gap: spacing.sm },
  filterBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  filterTrigger: {
    flexShrink: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
  },
  filterTriggerActive: {
    backgroundColor: colors.primarySofter,
    borderColor: colors.borderStrong,
  },
  filterTriggerPressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    transform: [{ scale: 0.97 }],
  },
  filterTriggerText: {
    flexShrink: 1,
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  filterTriggerTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  filterTriggerTextPressed: { color: colors.textOnPrimary },
  resetPill: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPillPressed: { backgroundColor: colors.primary, transform: [{ scale: 0.96 }] },
  resetPillText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  resetPillTextPressed: { color: colors.textOnPrimary },
  periodStrip: { gap: spacing.xs, paddingVertical: 2 },
  periodPill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  periodPillPressed: { backgroundColor: colors.primarySofter },
  periodPillText: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12.5 },
  periodPillTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  groupedCard: {
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#F6D5E2',
    overflow: 'hidden',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    backgroundColor: '#FDF0F5',
    borderBottomWidth: 1,
    borderBottomColor: '#F6DCE7',
  },
  groupedHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  groupedHeaderTitle: {
    color: colors.primaryDark,
    fontFamily: fonts.heading,
    fontSize: 14,
  },
  headerCountPill: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCountText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  sessionItem: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 15,
    gap: spacing.md,
    backgroundColor: colors.surface,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F7E6EE',
  },
  rowPressed: { backgroundColor: colors.primarySofter },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardCopy: {
    flex: 1,
    gap: 2,
  },
  cardMetaTop: {
    color: colors.primaryDark,
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  cardTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
  },
  cardMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  actionBar: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  btnSoft: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  btnSoftPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.97 }],
  },
  btnSoftText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  btnSoftTextPressed: {
    color: colors.textOnPrimary,
  },
  btnPrimary: {
    flex: 1.3,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  btnPrimaryPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.97 }],
  },
  btnPrimaryText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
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
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(43, 18, 32, 0.24)',
  },
  sheet: {
    maxHeight: '72%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  sheetGrabber: {
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.16)',
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { color: colors.ink, fontFamily: fonts.heading, fontSize: 18 },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetClosePressed: { backgroundColor: colors.primary },
  sheetList: { maxHeight: 320 },
  sheetListContent: { gap: 4, paddingVertical: 4 },
  sheetOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  sheetOptionSelected: { backgroundColor: colors.primarySofter },
  sheetOptionText: { flex: 1, color: colors.ink, fontFamily: fonts.semiBold, fontSize: 14 },
  sheetOptionTextSelected: { color: colors.primaryDark, fontFamily: fonts.bold },
});
