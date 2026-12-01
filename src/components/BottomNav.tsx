import { Ionicons } from '@expo/vector-icons';
import { router, usePathname, type Href } from 'expo-router';
import { useState } from 'react';
import {
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { getDashboardPath } from '../features/auth/authTypes';
import { colors, fonts } from '../theme';

type MainTab = 'beranda' | 'jadwal' | 'presensi' | 'riwayat' | 'profil';
type IconName = keyof typeof Ionicons.glyphMap;
type TabDef = { key: MainTab; label: string; icon: IconName; activeIcon: IconName };

const STAFF_TABS: TabDef[] = [
  { key: 'beranda', label: 'Beranda', icon: 'home-outline', activeIcon: 'home' },
  { key: 'jadwal', label: 'Jadwal', icon: 'calendar-outline', activeIcon: 'calendar' },
  { key: 'riwayat', label: 'Riwayat', icon: 'time-outline', activeIcon: 'time' },
  { key: 'profil', label: 'Profil', icon: 'person-outline', activeIcon: 'person' },
];

const PRAKTIKAN_TABS: TabDef[] = [
  { key: 'beranda', label: 'Beranda', icon: 'home-outline', activeIcon: 'home' },
  { key: 'jadwal', label: 'Jadwal', icon: 'calendar-outline', activeIcon: 'calendar' },
  { key: 'presensi', label: 'Presensi', icon: 'qr-code-outline', activeIcon: 'qr-code' },
  { key: 'riwayat', label: 'Riwayat', icon: 'time-outline', activeIcon: 'time' },
  { key: 'profil', label: 'Profil', icon: 'person-outline', activeIcon: 'person' },
];

const BAR_HEIGHT = 64;
const BAR_RADIUS = 14;
const SIDE_PAD = 14;
const NOTCH_HALF_WIDTH = 30;
const NOTCH_DEPTH = 28;
const BUBBLE_SIZE = 46;

function buildNotchPath(width: number, height: number, cx: number | null): string {
  const r = BAR_RADIUS;
  if (cx === null || width < 160) {
    return [
      `M ${r} 0`,
      `L ${width - r} 0`,
      `Q ${width} 0 ${width} ${r}`,
      `L ${width} ${height - r}`,
      `Q ${width} ${height} ${width - r} ${height}`,
      `L ${r} ${height}`,
      `Q 0 ${height} 0 ${height - r}`,
      `L 0 ${r}`,
      `Q 0 0 ${r} 0`,
      'Z',
    ].join(' ');
  }

  const safeCx = Math.max(r + NOTCH_HALF_WIDTH, Math.min(width - r - NOTCH_HALF_WIDTH, cx));
  const left = safeCx - NOTCH_HALF_WIDTH;
  const right = safeCx + NOTCH_HALF_WIDTH;

  return [
    `M ${r} 0`,
    `L ${left} 0`,
    `C ${left + 12} 0, ${safeCx - 20} ${NOTCH_DEPTH}, ${safeCx} ${NOTCH_DEPTH}`,
    `C ${safeCx + 20} ${NOTCH_DEPTH}, ${right - 12} 0, ${right} 0`,
    `L ${width - r} 0`,
    `Q ${width} 0 ${width} ${r}`,
    `L ${width} ${height - r}`,
    `Q ${width} ${height} ${width - r} ${height}`,
    `L ${r} ${height}`,
    `Q 0 ${height} 0 ${height - r}`,
    `L 0 ${r}`,
    `Q 0 0 ${r} 0`,
    'Z',
  ].join(' ');
}

function getActiveTab(pathname: string, isPraktikan: boolean): MainTab | null {
  if (pathname === '/profile' || pathname.startsWith('/profile/')) {
    return 'profil';
  }
  if (
    isPraktikan
    && (pathname === '/praktikan/attendance' || pathname === '/praktikan/qr-scan')
  ) {
    return 'presensi';
  }
  if (
    pathname === '/praktikan/riwayat'
    || pathname === '/aslab/history'
    || pathname.startsWith('/aslab/history/')
    || pathname.startsWith('/assistant/riwayat')
    || pathname.startsWith('/assistant/rekap')
  ) {
    return 'riwayat';
  }
  if (
    pathname === '/schedule'
    || pathname.startsWith('/schedule/')
    || pathname === '/aslab/schedules'
    || pathname.startsWith('/aslab/schedules/')
  ) {
    return 'jadwal';
  }
  if (
    pathname === '/aslab'
    || pathname === '/assistant'
    || pathname === '/praktikan'
    || pathname === '/home'
    || pathname === '/'
  ) {
    return 'beranda';
  }
  return null;
}

export default function BottomNav() {
  const routerPath = usePathname();
  const insets = useSafeAreaInsets();
  const session = useAuthSession();
  const role = session?.status === 'authenticated' ? session.profile.role : null;
  const isPraktikan = role === 'praktikan';
  const tabs = isPraktikan ? PRAKTIKAN_TABS : STAFF_TABS;
  const active = getActiveTab(routerPath, isPraktikan);
  const [barWidth, setBarWidth] = useState(
    () => Math.max(280, Dimensions.get('window').width - 32),
  );

  const activeIndex = tabs.findIndex((t) => t.key === active);
  const innerWidth = Math.max(160, barWidth - SIDE_PAD * 2);
  const tabWidth = innerWidth / tabs.length;
  const notchCenter = activeIndex >= 0 ? SIDE_PAD + (activeIndex + 0.5) * tabWidth : null;
  const safeNotchCenter = notchCenter !== null
    ? Math.max(BAR_RADIUS + NOTCH_HALF_WIDTH, Math.min(barWidth - BAR_RADIUS - NOTCH_HALF_WIDTH, notchCenter))
    : null;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== barWidth) {
      setBarWidth(nextWidth);
    }
  };

  const handlePress = (tab: MainTab) => {
    if (tab === active) return;

    if (tab === 'beranda') {
      router.replace((role ? getDashboardPath(role) : '/') as Href);
      return;
    }

    if (tab === 'presensi') {
      router.replace('/praktikan/attendance' as Href);
      return;
    }

    if (tab === 'jadwal') {
      if (!role) {
        router.replace('/');
        return;
      }
      if (role === 'aslab') {
        router.replace('/aslab/schedules' as Href);
        return;
      }
      router.replace('/schedule/schedules');
      return;
    }

    if (tab === 'riwayat') {
      if (role === 'aslab') {
        router.replace('/aslab/history' as Href);
      } else if (role === 'asisten' || role === 'asprak') {
        router.replace('/assistant/riwayat');
      } else if (role === 'praktikan') {
        router.replace('/praktikan/riwayat');
      } else {
        router.replace('/');
      }
      return;
    }

    if (!role) {
      router.replace('/');
      return;
    }
    router.replace('/profile');
  };

  const activeTabDef = activeIndex >= 0 ? tabs[activeIndex] : null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 12) }]}
    >
      <View style={styles.barShell} onLayout={handleLayout}>
        <Svg
          width={barWidth}
          height={BAR_HEIGHT}
          viewBox={`0 0 ${barWidth} ${BAR_HEIGHT}`}
          style={styles.svgBg}
        >
          <Path
            d={buildNotchPath(barWidth, BAR_HEIGHT, safeNotchCenter)}
            fill={colors.surface}
            stroke="rgba(43, 18, 32, 0.08)"
            strokeWidth={1}
          />
        </Svg>

        {activeTabDef && safeNotchCenter !== null ? (
          <View
            pointerEvents="none"
            style={[
              styles.floatingBubble,
              { left: safeNotchCenter - BUBBLE_SIZE / 2 },
            ]}
          >
            <View style={styles.floatingBubbleInner}>
              <Ionicons name={activeTabDef.activeIcon} size={22} color={colors.primary} />
            </View>
          </View>
        ) : null}

        <View style={styles.tabRow}>
          {tabs.map((tab) => {
            const isActive = tab.key === active;
            return (
              <Pressable
                key={tab.key}
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
                onPress={() => handlePress(tab.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={tab.label}
              >
                {isActive ? (
                  <View style={styles.activeSpacer} />
                ) : (
                  <Ionicons name={tab.icon} size={21} color={colors.inkMuted} />
                )}
                <Text
                  style={[styles.label, isActive && styles.labelActive]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 16,
    paddingTop: 22,
    backgroundColor: 'transparent',
  },
  barShell: {
    height: BAR_HEIGHT,
    position: 'relative',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.11,
    shadowRadius: 18,
    elevation: 10,
  },
  svgBg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  floatingBubble: {
    position: 'absolute',
    top: -22,
    width: BUBBLE_SIZE,
    height: BUBBLE_SIZE,
    borderRadius: BUBBLE_SIZE / 2,
    backgroundColor: colors.surface,
    borderWidth: 3,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 8,
  },
  floatingBubbleInner: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SIDE_PAD,
  },
  item: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingTop: 6,
    paddingBottom: 6,
  },
  itemPressed: {
    opacity: 0.75,
  },
  activeSpacer: {
    height: 22,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    color: colors.inkMuted,
  },
  labelActive: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
});
