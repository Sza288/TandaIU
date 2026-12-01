import { router } from 'expo-router';
import { useMemo, useState, type ComponentRef, type RefObject } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedStyle, withSpring, type SharedValue } from 'react-native-reanimated';
import { AuthDivider, AuthError, AuthGoogleButton, AuthLink, AuthNotice, AuthSubmitButton, AuthTextField } from './AuthScreen';
import { useRefreshAuthSession } from './AuthSessionContext';
import PraktikanAccountPicker from './PraktikanAccountPicker';
import { praktikanAccounts, type PraktikanAccount } from './praktikanAccounts';
import { getAuthErrorMessage, isGoogleSignInAvailable, isValidEmail, sendPasswordReset, signInWithEmailAndPasswordForProfile, signInWithGoogleForProfile } from '../../services/authService';
import { colors, fonts } from '../../theme';

type LoginSheetProps = {
  open: boolean;
  progress: SharedValue<number>;
  onClose: () => void;
  onSceneStatus: (status: 'idle' | 'loading' | 'error' | 'success') => void;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
};

export default function LoginSheet({ open, progress, onClose, onSceneStatus, blurTarget }: LoginSheetProps) {
  const { height } = useWindowDimensions();
  const sheetHeight = Math.max(420, Math.min(height * 0.76, 680));
  const refreshSession = useRefreshAuthSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<'email' | 'google' | 'reset' | null>(null);
  const [accountPickerVisible, setAccountPickerVisible] = useState(false);
  const googleSignInAvailable = isGoogleSignInAvailable();

  const handleSelectAccount = (account: PraktikanAccount) => {
    setEmail(account.email);
    setAccountPickerVisible(false);
    setErrorMessage(null);
    setNoticeMessage(null);
  };

  const handleLogin = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    if (!isValidEmail(email) || !password) {
      setErrorMessage('Masukkan email yang valid dan kata sandi.');
      onSceneStatus('error');
      return;
    }
    onSceneStatus('loading');
    setLoading('email');
    try {
      await signInWithEmailAndPasswordForProfile(email, password);
      onSceneStatus('success');
      await refreshSession?.();
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
      onSceneStatus('error');
    } finally {
      setLoading(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    setLoading('google');
    onSceneStatus('loading');
    try {
      const result = await signInWithGoogleForProfile();
      if (result?.status === 'registration-required') {
        onSceneStatus('idle');
        router.push({ pathname: '/auth/register', params: { provider: 'google', name: result.name, email: result.email } });
      } else if (result?.status === 'authenticated') {
        onSceneStatus('success');
        await refreshSession?.();
      }
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
      onSceneStatus('error');
    } finally {
      setLoading(null);
    }
  };

  const handlePasswordReset = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    if (!isValidEmail(email)) {
      setErrorMessage('Isi email di atas dulu, lalu minta tautan reset kata sandi.');
      return;
    }
    setLoading('reset');
    try {
      await sendPasswordReset(email);
      setNoticeMessage('Kalau email terdaftar, tautan reset kata sandi akan segera dikirim.');
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      setLoading(null);
    }
  };

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.value, [0, 1], [height + 24, 0]) }],
  }));
  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((event) => {
      progress.set(Math.max(0, Math.min(1, 1 - event.translationY / sheetHeight)));
    })
    .onEnd((event) => {
      if (event.translationY > sheetHeight * 0.25 || event.velocityY > 900) {
        runOnJS(onClose)();
      } else {
        progress.set(withSpring(1, { damping: 20, stiffness: 180 }));
      }
    }), [onClose, progress, sheetHeight]);

  return (
    <Animated.View pointerEvents={open ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
      {open ? <Pressable accessibilityRole="button" accessibilityLabel="Tutup masuk" onPress={onClose} style={[styles.outside, { height: Math.max(0, height - sheetHeight) }]} /> : null}
      <Animated.View style={[styles.sheet, { height: sheetHeight }, sheetStyle]}>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <BlurView blurTarget={blurTarget} blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} intensity={55} tint="light" style={StyleSheet.absoluteFill} />
          <View style={styles.glassWash} />
        </View>
        <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <GestureDetector gesture={pan}>
            <View style={styles.handleArea}>
              <View style={styles.handle} />
            </View>
          </GestureDetector>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.eyebrow}>MASUK</Text>
            <Text accessibilityRole="header" style={styles.title}>Masuk ke TandaIU</Text>
            <Text style={styles.subtitle}>Jadwal dan presensi praktikummu ada di dalam.</Text>
            {errorMessage ? <AuthError message={errorMessage} /> : null}
            {noticeMessage ? <AuthNotice message={noticeMessage} /> : null}
            <AuthTextField
              accessibilityLabel="Email"
              actionIcon="people-outline"
              actionLabel="Pilih akun praktikan"
              autoCapitalize="none"
              icon="mail-outline"
              keyboardType="email-address"
              label="Email"
              onChangeText={setEmail}
              onPressAction={() => setAccountPickerVisible(true)}
              placeholder="nama@email.com"
              returnKeyType="next"
              textContentType="emailAddress"
              value={email}
              editable={loading === null}
            />
            <AuthTextField
              accessibilityLabel="Kata sandi"
              icon="lock-closed-outline"
              label="Kata sandi"
              onChangeText={setPassword}
              onSubmitEditing={handleLogin}
              placeholder="Masukkan kata sandi"
              returnKeyType="go"
              secureTextEntry
              textContentType="password"
              value={password}
              editable={loading === null}
            />
            <Pressable accessibilityRole="button" disabled={loading !== null} onPress={handlePasswordReset} hitSlop={8} style={styles.forgotButton}>
              <Text style={styles.forgotText}>{loading === 'reset' ? 'Mengirim tautan…' : 'Lupa kata sandi?'}</Text>
            </Pressable>
            <AuthSubmitButton label="Masuk" loading={loading === 'email'} disabled={loading !== null && loading !== 'email'} onPress={handleLogin} />
            <AuthDivider label="atau" />
            <AuthGoogleButton label="Lanjutkan dengan Google" loading={loading === 'google'} disabled={!googleSignInAvailable || (loading !== null && loading !== 'google')} onPress={handleGoogleSignIn} />
            {!googleSignInAvailable ? <AuthNotice message="Google Sign-In perlu development build. Masuk dengan email tetap bisa digunakan." /> : null}
            <AuthLink label="Belum punya akun?" linkText="Daftar" onPress={() => router.push('/auth/register')} />
          </ScrollView>
          <PraktikanAccountPicker accounts={praktikanAccounts} onClose={() => setAccountPickerVisible(false)} onSelect={handleSelectAccount} visible={accountPickerVisible} />
        </KeyboardAvoidingView>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outside: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(43,18,32,0.08)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    backgroundColor: 'rgba(255,255,255,0.86)',
    shadowColor: colors.ink,
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 18,
  },
  glassWash: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255,255,255,0.62)', borderTopLeftRadius: 36, borderTopRightRadius: 36 },
  keyboard: { flex: 1 },
  handleArea: { height: 44, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(176,36,90,0.25)' },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 10, paddingBottom: 32 },
  eyebrow: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1.4 },
  title: { marginTop: 6, color: colors.ink, fontFamily: fonts.heading, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  subtitle: { marginTop: 3, marginBottom: 20, color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
  forgotButton: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', marginTop: -10, marginBottom: 2 },
  forgotText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13, textDecorationLine: 'underline' },
});
