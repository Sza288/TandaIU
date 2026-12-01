import { Ionicons } from '@expo/vector-icons';
import { router, usePathname, type Href } from 'expo-router';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { getDashboardPath } from '../features/auth/authTypes';
import { colors, fonts } from '../theme';

type MainTab = 'beranda' | 'jadwal' | 'riwayat' | 'profil';
type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { key: MainTab; label: string; icon: IconName; activeIcon: IconName }[] = [
  { key: 'beranda', label: 'Beranda', icon: 'home-outline', activeIcon: 'home' },
  { key: 'jadwal', label: 'Jadwal', icon: 'calendar-outline', activeIcon: 'calendar' },
  { key: 'riwayat', label: 'Riwayat', icon: 'time-outline', activeIcon: 'time' },
  { key: 'profil', label: 'Profil', icon: 'person-outline', activeIcon: 'person' },
];

/**
 * `null` berarti layar ini bukan salah satu tab utama, sehingga tidak ada tab
 * yang ditandai aktif. Sebelumnya path tak dikenal jatuh ke 'beranda', membuat
 * Beranda tampak terpilih sekaligus tidak bisa ditekan.
 */
function getActiveTab(pathname: string): MainTab | null {
  if (
    pathname === '/profile'
    || pathname.startsWith('/profile/')
  ) {
    return 'profil';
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
  const active = getActiveTab(routerPath);
  const insets = useSafeAreaInsets();
  const session = useAuthSession();
  const role = session?.status === 'authenticated' ? session.profile.role : null;
  const visibleTabs = TABS;

  const handlePress = (tab: MainTab) => {
    if (tab === active) return;

    if (tab === 'beranda') {
      router.replace((role ? getDashboardPath(role) : '/') as Href);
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

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {visibleTabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.item}
            onPress={() => handlePress(tab.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
            activeOpacity={0.8}
          >
            <View style={[styles.iconWrap, isActive && styles.iconWrapActive]}>
              <Ionicons
                name={isActive ? tab.activeIcon : tab.icon}
                size={22}
                color={isActive ? colors.primaryDark : colors.textSecondary}
              />
            </View>
            <Text style={[styles.label, isActive && styles.labelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
    paddingTop: 9,
    paddingHorizontal: 8,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingBottom: 2,
  },
  iconWrap: {
    width: 52,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: colors.primarySofter,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  labelActive: {
    color: colors.primary,
    fontFamily: fonts.bold,
  },
});
