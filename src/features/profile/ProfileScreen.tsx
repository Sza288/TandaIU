import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import ConfirmationModal from '../../components/ConfirmationModal';
import AssistantIllustration from '../role/illustrations/AssistantIllustration';
import PraktikanIllustration from '../role/illustrations/PraktikanIllustration';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { getAuthErrorMessage, signOut } from '../../services/authService';
import { useAuthSession } from '../auth/AuthSessionContext';
import type { UserRole } from '../auth/authTypes';

type RoleMeta = {
  badge: string;
  label: string;
  isStaff: boolean;
};

const ROLE_META: Record<UserRole, RoleMeta> = {
  aslab: {
    badge: 'Aslab',
    label: 'Asisten Laboratorium',
    isStaff: true,
  },
  asprak: {
    badge: 'Asprak',
    label: 'Asisten Praktikum',
    isStaff: true,
  },
  asisten: {
    badge: 'Asisten',
    label: 'Asisten Praktikum',
    isStaff: true,
  },
  praktikan: {
    badge: 'Praktikan',
    label: 'Mahasiswa Praktikan',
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
    { icon: 'ribbon-outline', label: 'Peran', value: roleMeta?.label ?? 'Belum tersedia' },
  ];

  if (authProfile?.role === 'praktikan') {
    if (studentCode) {
      infoRows.splice(1, 0, { icon: 'card-outline', label: 'NIM', value: studentCode });
    }
  } else if (authProfile?.role === 'asprak' || authProfile?.role === 'asisten') {
    if (studentCode) {
      infoRows.splice(1, 0, { icon: 'card-outline', label: 'NIM Asisten', value: studentCode });
    }
    if (authProfile.uid) {
      infoRows.push({ icon: 'key-outline', label: 'UID Akun', value: authProfile.uid });
    }
  } else if (authProfile?.role === 'aslab') {
    infoRows.splice(1, 0, {
      icon: 'card-outline',
      label: 'NIM Aslab',
      value: studentCode || 'Belum diisi',
    });
    infoRows.push({ icon: 'business-outline', label: 'Cakupan akses', value: 'Manajemen Laboratorium' });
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
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>AKUN</Text>
          <Text style={styles.headerTitle}>Profil</Text>
        </View>

        <View style={styles.heroPanel}>
          <View style={styles.avatar}>
            {isStaff ? (
              <AssistantIllustration size={86} />
            ) : (
              <PraktikanIllustration size={86} />
            )}
          </View>
          <Text style={styles.heroName}>{name}</Text>
          <Text style={styles.heroEmail}>{email}</Text>
          {roleMeta ? (
            <View style={styles.roleBadge}>
              <Text style={styles.roleBadgeText}>{roleMeta.badge}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Detail Akun</Text>
          <View style={styles.listSurface}>
            {infoRows.map((row, index) => (
              <View
                key={row.label}
                style={[styles.listRow, index > 0 && styles.listRowBorder]}
              >
                <View style={styles.rowLeft}>
                  <View style={styles.rowIcon}>
                    <Ionicons name={row.icon} size={18} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.rowLabel}>{row.label}</Text>
                </View>
                <Text style={styles.rowValue} numberOfLines={2}>{row.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
          onPress={() => setConfirmLogout(true)}
          disabled={loggingOut}
          accessibilityRole="button"
          accessibilityLabel="Logout"
        >
          <Ionicons name="log-out-outline" size={20} color={colors.danger} />
          <Text style={styles.logoutText}>{loggingOut ? 'Keluar...' : 'Logout'}</Text>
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
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  header: {
    gap: 2,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  headerTitle: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 26,
  },
  heroPanel: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
    marginBottom: spacing.xs,
  },
  heroName: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 20,
    textAlign: 'center',
  },
  heroEmail: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlign: 'center',
  },
  roleBadge: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  roleBadgeText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  listSurface: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  listRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  listRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  rowValue: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  logoutButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dangerBg,
    backgroundColor: colors.dangerBg,
  },
  logoutText: {
    color: colors.danger,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  pressed: {
    opacity: 0.85,
  },
  brand: {
    color: colors.textMuted,
    fontFamily: fonts.brand,
    fontSize: 14,
    textAlign: 'center',
  },
});
