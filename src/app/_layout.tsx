import { NunitoSans_400Regular } from '@expo-google-fonts/nunito-sans/400Regular';
import { NunitoSans_600SemiBold } from '@expo-google-fonts/nunito-sans/600SemiBold';
import { NunitoSans_700Bold } from '@expo-google-fonts/nunito-sans/700Bold';
import { NunitoSans_800ExtraBold } from '@expo-google-fonts/nunito-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../features/auth/AuthSessionContext';
import AuthNavigationGate from '../features/auth/AuthNavigationGate';
import { useNotificationNavigation } from '../hooks/useNotificationNavigation';
import { useNotificationRegistration } from '../hooks/useNotificationRegistration';
import NotificationRegistrationBanner from '../features/notification/NotificationRegistrationBanner';
import { colors, fonts } from '../theme';

function NotificationRegistration() {
  const { status, reason, retry } = useNotificationRegistration();
  return <NotificationRegistrationBanner status={status} reason={reason} onRetry={retry} />;
}

function NotificationNavigation(): null {
  useNotificationNavigation();
  return null;
}

const TAB_SCREEN_OPTIONS = {
  headerShown: false,
  animation: 'fade' as const,
  animationDuration: 150,
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    NunitoSans_400Regular,
    NunitoSans_600SemiBold,
    NunitoSans_700Bold,
    NunitoSans_800ExtraBold,
  });

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <AuthProvider>
      <NotificationRegistration />
      <NotificationNavigation />
      <StatusBar style="dark" />
      <AuthNavigationGate>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.background },
              headerTintColor: colors.primary,
              headerTitleStyle: { fontFamily: fonts.bold, color: colors.primaryDeep },
              headerTitleAlign: 'center',
              headerShadowVisible: false,
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="home" options={{ headerShown: false }} />
            <Stack.Screen name="profile" options={{ ...TAB_SCREEN_OPTIONS, title: 'Profil' }} />
            <Stack.Screen name="assistant" options={{ ...TAB_SCREEN_OPTIONS, title: 'Asisten' }} />
            <Stack.Screen name="aslab" options={{ ...TAB_SCREEN_OPTIONS, title: 'Aslab' }} />
            <Stack.Screen name="aslab/schedules" options={{ ...TAB_SCREEN_OPTIONS, title: 'Jadwal' }} />
            <Stack.Screen name="aslab/history" options={{ ...TAB_SCREEN_OPTIONS, title: 'Riwayat' }} />
            <Stack.Screen name="praktikan" options={{ ...TAB_SCREEN_OPTIONS, title: 'Praktikan' }} />
            <Stack.Screen name="maps" options={{ headerShown: false }} />
            <Stack.Screen name="schedule" options={{ ...TAB_SCREEN_OPTIONS, title: 'Jadwal' }} />
            <Stack.Screen
              name="schedule/schedules"
              options={{ ...TAB_SCREEN_OPTIONS, title: 'Jadwal Mingguan' }}
            />
            <Stack.Screen
              name="schedule/schedule/[id]"
              options={{ title: 'Detail Jadwal', headerShown: false }}
            />
            <Stack.Screen name="schedule/[id]" options={{ title: 'Detail Sesi' }} />
            <Stack.Screen
              name="praktikan/attendance"
              options={TAB_SCREEN_OPTIONS}
            />
            <Stack.Screen
              name="assistant/riwayat"
              options={{ ...TAB_SCREEN_OPTIONS, title: 'Riwayat Presensi' }}
            />
            <Stack.Screen
              name="assistant/rekap"
              options={{ title: 'Rekap per Kelas', headerShown: false }}
            />
            <Stack.Screen
              name="assistant/rekap/[sessionId]"
              options={{ title: 'Rekap Presensi' }}
            />
            <Stack.Screen
              name="assistant/rekap/kelas/[classId]"
              options={{ title: 'Rekap Kelas', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/riwayat"
              options={{ ...TAB_SCREEN_OPTIONS, title: 'Riwayat Presensi' }}
            />
            <Stack.Screen
              name="praktikan/qr-scan"
              options={{ title: 'Scan QR Asprak', headerShown: false }}
            />
            <Stack.Screen
              name="assistant/permits"
              options={{ title: 'Review Izin', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/permit"
              options={{ title: 'Ajukan Izin', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/permit/[permitId]"
              options={{ title: 'Detail Izin', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/fines/index"
              options={{ title: 'Tagihan Denda', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/fines/[fineId]"
              options={{ title: 'Rincian Tagihan', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/payments/index"
              options={{ title: 'Riwayat Pembayaran', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/payments/[paymentId]"
              options={{ title: 'Rincian Pembayaran', headerShown: false }}
            />
            <Stack.Screen
              name="assistant/reviews"
              options={{ title: 'Ulasan Praktikan', headerShown: false }}
            />
            <Stack.Screen
              name="praktikan/review"
              options={{ title: 'Ulasan Praktikum', headerShown: false }}
            />
            <Stack.Screen name="auth/login" options={{ headerShown: false }} />
            <Stack.Screen name="auth/register" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
          </Stack>
      </AuthNavigationGate>
    </AuthProvider>
    </GestureHandlerRootView>
  );
}
