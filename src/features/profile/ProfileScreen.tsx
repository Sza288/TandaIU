import { Ionicons } from '@expo/vector-icons';
import { router, Stack, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import ConfirmationModal from '../../components/ConfirmationModal';
import AssistantIllustration from '../role/illustrations/AssistantIllustration';
import PraktikanIllustration from '../role/illustrations/PraktikanIllustration';
import { PAYMENT_ROUTES } from '../payment/paymentRoutes';
import { colors, fonts, radius, spacing } from '../../theme';
import { getAuthErrorMessage, signOut } from '../../services/authService';
import { useAuthSession } from '../auth/AuthSessionContext';
import type { UserRole } from '../auth/authTypes';

type RoleMeta = {
  badge: string;
  label: string;
  subtitle: string;
  isStaff: boolean;
};

const ROLE_META: Record<UserRole, RoleMeta> = {
  aslab: {
    badge: 'Aslab',
    label: 'Asisten Laboratorium',
    subtitle: 'Akses penuh manajemen laboratorium',
    isStaff: true,
  },
  asprak: {
    badge: 'Asprak',
    label: 'Asisten Praktikum',
    subtitle: 'Pengelolaan sesi & presensi kelas',
    isStaff: true,
  },
  asisten: {
    badge: 'Asisten',
    label: 'Asisten Praktikum',
    subtitle: 'Pengelolaan sesi & presensi kelas',
    isStaff: true,
  },
  praktikan: {
    badge: 'Praktikan',
    label: 'Mahasiswa Praktikan',
    subtitle: 'Presensi & jadwal praktikum aktif',
    isStaff: false,
  },
};

export default function ProfileScreen() {
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const session = useAuthSession();
  const authProfile = session?.status === 'authenticated' ? session.profile : null;

  const roleMeta = authProfile?.role ? ROLE_META[authProfile.role] : null;
  const isStaff = roleMeta?.isStaff ?? false;
  const name = authProfile?.name?.trim() || 'Pengguna';
  const email = authProfile?.email?.trim() || '—';
  const studentCode = authProfile?.studentCode?.trim();

  const infoRows: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [
    { icon: 'person-outline', label: 'Nama lengkap', value: name },
    { icon: 'mail-outline', label: 'Email', value: email },
  ];

  if (authProfile?.role === 'praktikan') {
    if (studentCode) {
      infoRows.push({ icon: 'card-outline', label: 'NIM', value: studentCode });
    }
  } else if (authProfile?.role === 'asprak' || authProfile?.role === 'asisten') {
    if (studentCode) {
      infoRows.push({ icon: 'card-outline', label: 'NIM Asisten', value: studentCode });
    }
    if (authProfile.uid) {
      infoRows.push({ icon: 'key-outline', label: 'UID Akun', value: authProfile.uid });
    }
  } else if (authProfile?.role === 'aslab') {
    infoRows.push({
      icon: 'card-outline',
      label: 'NIM Aslab',
      value: studentCode || 'Belum diisi',
    });
    infoRows.push({
      icon: 'business-outline',
      label: 'Cakupan akses',
      value: 'Manajemen Laboratorium',
    });
  }

  const handleLogout = async () => {
    setConfirmLogout(false);
    setLoggingOut(true);
    try {
      await signOut();
    } catch (error) {
      Alert.alert('Logout gagal', getAuthErrorMessage(error));
      setLoggingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.profileHero}>
          <View style={styles.avatarRing}>
            <View style={styles.avatarInner}>
              {isStaff ? (
                <AssistantIllustration size={80} />
              ) : (
                <PraktikanIllustration size={80} />
              )}
            </View>
          </View>
          <Text style={styles.heroName}>{name}</Text>
          <Text style={styles.heroEmail}>{email}</Text>
        </View>

        {roleMeta ? (
          <View style={styles.roleBanner}>
            <View style={styles.roleIconWrap}>
              <Ionicons name="ribbon" size={20} color={colors.primary} />
            </View>
            <View style={styles.roleCopy}>
              <Text style={styles.roleTitle}>{roleMeta.label}</Text>
              <Text style={styles.roleSubtitle} numberOfLines={1}>
                {roleMeta.subtitle}
              </Text>
            </View>
            <View style={styles.activePill}>
              <Text style={styles.activePillText}>{roleMeta.badge}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Informasi akun</Text>
          <View style={styles.capsuleGroup}>
            {infoRows.map((row, index) => (
              <View
                key={row.label}
                style={[styles.capsuleRow, index > 0 && styles.capsuleRowBorder]}
              >
                <View style={styles.rowIconWrap}>
                  <Ionicons name={row.icon} size={16} color={colors.primaryDark} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  <Text style={styles.rowValue} numberOfLines={2}>{row.value}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {authProfile?.role === 'praktikan' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pembayaran</Text>
            <View style={styles.capsuleGroup}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Buka Riwayat Pembayaran"
                onPress={() => router.push(PAYMENT_ROUTES.paymentHistory as Href)}
                style={({ pressed }) => [
                  styles.capsuleRow,
                  pressed && styles.capsuleRowPressed,
                ]}
              >
                <View style={styles.rowIconWrap}>
                  <Ionicons name="card-outline" size={16} color={colors.primaryDark} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowValue}>Riwayat Pembayaran</Text>
                  <Text style={styles.rowLabel}>Pantau status transaksi dan bukti lunas</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
              </Pressable>
            </View>
          </View>
        ) : null}

        <Pressable
          style={({ pressed }) => [
            styles.logoutPill,
            pressed && styles.logoutPillPressed,
          ]}
          onPress={() => setConfirmLogout(true)}
          disabled={loggingOut}
          accessibilityRole="button"
          accessibilityLabel="Logout"
        >
          {({ pressed }) => (
            <>
              <Ionicons
                name="log-out-outline"
                size={18}
                color={pressed ? colors.textOnPrimary : colors.danger}
              />
              <Text style={[styles.logoutText, pressed && styles.logoutTextPressed]}>
                {loggingOut ? 'Keluar...' : 'Logout'}
              </Text>
            </>
          )}
        </Pressable>

        <Text style={styles.brand}>TandaIU</Text>
      </ScrollView>

      <BottomNav />
      <ConfirmationModal
        visible={confirmLogout}
        title="Keluar dari TandaIU?"
        message="Sesi akan diakhiri. Profil dan data Anda tetap tersimpan."
        confirmLabel="Logout"
        destructive
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => void handleLogout()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scrollContent: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.xl,
  },
  profileHero: {
    alignItems: 'center',
    gap: 4,
    paddingTop: spacing.xs,
  },
  avatarRing: {
    width: 102,
    height: 102,
    borderRadius: radius.pill,
    borderWidth: 3,
    borderColor: colors.primary,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  avatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: '#FAF2F6',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  heroName: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  heroEmail: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
  },
  roleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 15,
    borderRadius: 24,
    backgroundColor: '#FFF7FA',
    borderWidth: 1.5,
    borderColor: '#F4B8CE',
  },
  roleIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleCopy: {
    flex: 1,
    gap: 2,
  },
  roleTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  roleSubtitle: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  activePill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  activePillText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 16,
    letterSpacing: -0.2,
    paddingHorizontal: 4,
  },
  capsuleGroup: {
    borderRadius: 26,
    backgroundColor: '#FAF6F8',
    overflow: 'hidden',
  },
  capsuleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
  },
  capsuleRowBorder: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(43, 18, 32, 0.06)',
  },
  capsuleRowPressed: {
    backgroundColor: colors.primarySofter,
  },
  rowIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  rowValue: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  logoutPill: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
  },
  logoutPillPressed: {
    backgroundColor: colors.danger,
    transform: [{ scale: 0.97 }],
  },
  logoutText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  logoutTextPressed: {
    color: colors.textOnPrimary,
  },
  brand: {
    color: colors.inkMuted,
    fontFamily: fonts.brand,
    fontSize: 13,
    textAlign: 'center',
  },
});
