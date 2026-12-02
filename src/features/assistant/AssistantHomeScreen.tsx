import { Ionicons } from '@expo/vector-icons';
import { router, Stack, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import { useAuthSession } from '../auth/AuthSessionContext';
import { useSessions } from '../../hooks/useSessions';
import { useSchedules } from '../../hooks/useSchedules';
import { colors, fonts, radius, spacing } from '../../theme';
import { formatDateLong, formatTimeRange } from '../../utils/format';

type OverviewTab = 'upcoming' | 'closed';

function getInitials(name: string) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'AP';
}

export default function AssistantHomeScreen() {
  const [overviewTab, setOverviewTab] = useState<OverviewTab>('upcoming');
  const sessionResult = useSessions();
  const sessions = sessionResult.data;
  const scheduleResult = useSchedules();
  const scheduleCount = scheduleResult.data.length;
  const session = useAuthSession();
  const profile = session?.status === 'authenticated' ? session.profile : null;
  const name = profile?.name?.trim() || 'Asisten';

  const activeSessions = useMemo(
    () => sessions.filter((s) => s.status === 'dibuka'),
    [sessions],
  );
  const closedSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.status === 'ditutup')
        .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)),
    [sessions],
  );
  const upcomingSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.status === 'terjadwal')
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
        .slice(0, 5),
    [sessions],
  );
  const recentClosedSessions = useMemo(() => closedSessions.slice(0, 5), [closedSessions]);

  const primaryActive = activeSessions[0];

  const goToSchedule = () => router.replace('/schedule/schedules' as Href);
  const goToSessions = () => router.push('/schedule');
  const goToActiveSesi = () => {
    if (primaryActive) {
      router.push({ pathname: '/schedule/[id]', params: { id: primaryActive.id } });
    } else {
      router.push('/schedule');
    }
  };
  const goToRekap = () => router.push('/assistant/rekap');
  const goToPermits = () => router.push('/assistant/permits');
  const goToReviews = () => router.push('/assistant/reviews');
  const goToKelola = () => router.push('/assistant/manage');
  const goToMaps = () => router.push('/maps');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka profil"
            onPress={() => router.replace('/profile' as Href)}
            style={({ pressed }) => [styles.avatar, pressed && styles.avatarPressed]}
          >
            {({ pressed }) => (
              <Text style={[styles.avatarText, pressed && styles.avatarTextPressed]}>
                {getInitials(name)}
              </Text>
            )}
          </Pressable>
          <View style={styles.topCopy}>
            <Text style={styles.greeting} numberOfLines={1}>Halo, {name}</Text>
            {profile?.studentCode ? (
              <Text style={styles.subGreeting}>{profile.studentCode}</Text>
            ) : null}
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.iconStrip}
        >
          <QuickIcon icon="layers-outline" label="Sesi" onPress={goToSessions} />
          <QuickIcon icon="document-text-outline" label="Izin" onPress={goToPermits} />
          <QuickIcon icon="stats-chart-outline" label="Rekap" onPress={goToRekap} />
          <QuickIcon icon="chatbubbles-outline" label="Ulasan" onPress={goToReviews} />
          <QuickIcon icon="settings-outline" label="Kelola" onPress={goToKelola} />
          <QuickIcon icon="map-outline" label="Maps" onPress={goToMaps} />
        </ScrollView>

        <DashboardHeroCard
          eyebrow="Sesi aktif saat ini"
          primaryValue={String(activeSessions.length)}
          unit="sesi"
          icon="calendar-outline"
          statusLabel={primaryActive ? 'Sedang dibuka' : 'Belum dibuka'}
          stats={[
            { label: 'Jadwal', value: String(scheduleCount), icon: 'calendar-outline' },
            { label: 'Mendatang', value: String(upcomingSessions.length), icon: 'time-outline' },
            { label: 'Selesai', value: String(closedSessions.length), icon: 'checkmark-done-outline' },
          ]}
        >
          {primaryActive ? (
            <View style={styles.activeSessionCopy}>
              <Text style={styles.activeSessionTitle} numberOfLines={1}>
                {primaryActive.practicumName} · Kelas {primaryActive.className}
              </Text>
              <Text style={styles.summarySubcopy} numberOfLines={1}>
                {formatDateLong(primaryActive.startsAt)} · {formatTimeRange(primaryActive.startsAt, primaryActive.endsAt)}
              </Text>
            </View>
          ) : (
            <Text style={styles.summarySubcopy}>
              Buka sesi dari jadwal untuk mulai menerima presensi praktikan.
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={goToActiveSesi}
            style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
          >
            <Text style={styles.primaryCtaText}>
              {primaryActive ? 'Pantau sesi & QR' : 'Buka daftar sesi'}
            </Text>
            <Ionicons name="arrow-forward" size={16} color={colors.primaryDark} />
          </Pressable>
        </DashboardHeroCard>

        <View style={styles.overviewSection}>
          <View style={styles.folderTabRow}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: overviewTab === 'upcoming' }}
              onPress={() => setOverviewTab('upcoming')}
              style={({ pressed }) => [
                styles.folderTab,
                overviewTab === 'upcoming' && styles.folderTabActive,
                pressed && overviewTab !== 'upcoming' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text
                  style={[
                    styles.folderTabText,
                    overviewTab === 'upcoming' && styles.folderTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  Sesi berikutnya
                </Text>
                <View style={[
                  styles.folderCountPill,
                  overviewTab === 'upcoming' && styles.folderCountPillActive,
                ]}>
                  <Text style={[
                    styles.folderCountText,
                    overviewTab === 'upcoming' && styles.folderCountTextActive,
                  ]}>
                    {upcomingSessions.length}
                  </Text>
                </View>
              </View>
              {overviewTab === 'upcoming' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>

            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: overviewTab === 'closed' }}
              onPress={() => setOverviewTab('closed')}
              style={({ pressed }) => [
                styles.folderTab,
                overviewTab === 'closed' && styles.folderTabActive,
                pressed && overviewTab !== 'closed' && styles.folderTabPressed,
              ]}
            >
              <View style={styles.folderTabLabelRow}>
                <Text
                  style={[
                    styles.folderTabText,
                    overviewTab === 'closed' && styles.folderTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  Sesi selesai
                </Text>
                <View style={[
                  styles.folderCountPill,
                  overviewTab === 'closed' && styles.folderCountPillActive,
                ]}>
                  <Text style={[
                    styles.folderCountText,
                    overviewTab === 'closed' && styles.folderCountTextActive,
                  ]}>
                    {closedSessions.length}
                  </Text>
                </View>
              </View>
              {overviewTab === 'closed' ? <View style={styles.folderIndicator} /> : null}
            </Pressable>
          </View>

          <View style={styles.groupedCard}>
            <View style={styles.groupedHeader}>
              <Text style={styles.groupedHeaderTitle}>
                {overviewTab === 'upcoming'
                  ? 'Jadwal praktikum terjadwal'
                  : 'Riwayat sesi terakhir'}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={overviewTab === 'upcoming' ? goToSchedule : goToRekap}
                style={({ pressed }) => [
                  styles.headerActionPill,
                  pressed && styles.headerActionPillPressed,
                ]}
              >
                {({ pressed }) => (
                  <>
                    <Text style={[
                      styles.headerActionText,
                      pressed && styles.headerActionTextPressed,
                    ]}>
                      {overviewTab === 'upcoming' ? 'Lihat jadwal' : 'Lihat rekap'}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={13}
                      color={pressed ? colors.textOnPrimary : colors.primaryDark}
                    />
                  </>
                )}
              </Pressable>
            </View>

            {overviewTab === 'upcoming' ? (
              upcomingSessions.length === 0 ? (
                <View style={styles.emptyCardBody}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="calendar-outline" size={20} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.emptyTitle}>Belum ada sesi terjadwal</Text>
                  <Text style={styles.emptyInline}>
                    Jadwal sesi mendatang akan muncul otomatis di sini.
                  </Text>
                </View>
              ) : (
                <View>
                  {upcomingSessions.map((item, index) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      onPress={() => router.push({ pathname: '/schedule/[id]', params: { id: item.id } })}
                      style={({ pressed }) => [
                        styles.listRow,
                        index > 0 && styles.listRowBorder,
                        pressed && styles.rowPressed,
                      ]}
                    >
                      <View style={styles.rowIconTile}>
                        <Ionicons name="time-outline" size={18} color={colors.primaryDark} />
                      </View>
                      <View style={styles.rowCopy}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {item.practicumName} · Kelas {item.className}
                        </Text>
                        <Text style={styles.rowMeta} numberOfLines={1}>
                          {formatDateLong(item.startsAt)} · {formatTimeRange(item.startsAt, item.endsAt)}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                    </Pressable>
                  ))}
                </View>
              )
            ) : recentClosedSessions.length === 0 ? (
              <View style={styles.emptyCardBody}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="checkmark-done-outline" size={20} color={colors.primaryDark} />
                </View>
                <Text style={styles.emptyTitle}>Belum ada sesi selesai</Text>
                <Text style={styles.emptyInline}>
                  Sesi yang telah ditutup akan tercatat di sini.
                </Text>
              </View>
            ) : (
              <View>
                {recentClosedSessions.map((item, index) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/schedule/[id]', params: { id: item.id } })}
                    style={({ pressed }) => [
                      styles.listRow,
                      index > 0 && styles.listRowBorder,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <View style={styles.rowIconTileMuted}>
                      <Ionicons name="checkmark-circle-outline" size={18} color={colors.inkSoft} />
                    </View>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.practicumName} · Kelas {item.className}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {formatDateLong(item.startsAt)} · {formatTimeRange(item.startsAt, item.endsAt)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
      <BottomNav />
    </SafeAreaView>
  );
}

function QuickIcon({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconAction, pressed && styles.pressedScale]}
    >
      {({ pressed }) => (
        <>
          <View style={[styles.iconCircle, pressed && styles.iconCirclePressed]}>
            <Ionicons
              name={icon}
              size={20}
              color={pressed ? colors.textOnPrimary : colors.ink}
            />
          </View>
          <Text
            style={[styles.iconLabel, pressed && styles.iconLabelPressed]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  content: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  topLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logo: { width: 32, height: 32, borderRadius: 8 },
  topCopy: { flex: 1, gap: 1 },
  greeting: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  subGreeting: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.94 }],
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  avatarTextPressed: { color: colors.textOnPrimary },
  iconStrip: { gap: spacing.lg, paddingVertical: 2 },
  iconAction: { alignItems: 'center', gap: spacing.xs, width: 60 },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCirclePressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconLabel: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  iconLabelPressed: { color: colors.primaryDark },
  summaryCard: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  summaryBanner: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: '#FAF2F6',
    gap: spacing.md,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  summaryPrimary: { gap: 2 },
  summaryLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  displayNumber: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  activeSessionCopy: { gap: 2 },
  activeSessionTitle: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  summarySubcopy: {
    color: 'rgba(255, 255, 255, 0.84)',
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  primaryCta: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  primaryCtaPressed: {
    backgroundColor: colors.primarySofter,
    transform: [{ scale: 0.97 }],
  },
  primaryCtaText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 14 },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
  },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  statLabel: { color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 12 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(43, 18, 32, 0.08)' },
  overviewSection: { gap: 0 },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 4,
  },
  folderTab: {
    flex: 1,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: '#F6F0F3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(43, 18, 32, 0.08)',
  },
  folderTabPressed: { backgroundColor: colors.primarySofter },
  folderTabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  folderTabText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 13 },
  folderTabTextActive: { color: colors.ink, fontFamily: fonts.bold },
  folderCountPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: { backgroundColor: colors.primarySofter },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: { color: colors.primaryDark },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  groupedCard: {
    borderRadius: radius.xl,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: '#FAF6F8',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(43, 18, 32, 0.06)',
  },
  groupedHeaderTitle: {
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  headerActionPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  headerActionText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  headerActionTextPressed: { color: colors.textOnPrimary },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  listRowBorder: { borderTopWidth: 1, borderTopColor: 'rgba(43, 18, 32, 0.06)' },
  rowPressed: { backgroundColor: colors.primarySofter },
  rowIconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconTileMuted: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F3EDF0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  rowMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  emptyCardBody: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: 6,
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
    fontSize: 14,
    textAlign: 'center',
  },
  emptyInline: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  pressedScale: { transform: [{ scale: 0.95 }] },
});
