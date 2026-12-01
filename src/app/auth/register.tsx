import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { AuthError, AuthLink, AuthScreen, AuthSubmitButton, AuthTextField } from '../../features/auth/AuthScreen';
import { useRefreshAuthSession } from '../../features/auth/AuthSessionContext';
import PresensiScene from '../../features/landing/PresensiScene';
import { getAuthErrorMessage, registerWithEmailAndPassword, registerGoogleProfile, validateGoogleProfileInput, validateRegistrationInput } from '../../services/authService';
import type { RegistrationRole } from '../../features/auth/authTypes';
import { colors, fonts } from '../../theme';

export default function RegisterScreen() {
  const params = useLocalSearchParams<{ provider?: string; name?: string; email?: string }>();
  const isGoogleRegistration = params.provider === 'google';
  const [name, setName] = useState(params.name ?? '');
  const [email, setEmail] = useState(params.email ?? '');
  const role: RegistrationRole = 'praktikan';
  const [studentCode, setStudentCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const refreshSession = useRefreshAuthSession();
  const sceneProgress = useSharedValue(0);
  const strength = [password.length > 0, password.length >= 6, password.length >= 10, password.length >= 14];

  const handleRegister = async () => {
    setErrorMessage(null);
    const input = { name, email, password, confirmPassword, studentCode, role };
    const validationMessage = isGoogleRegistration
      ? validateGoogleProfileInput({ name, role, studentCode })
      : validateRegistrationInput(input);
    if (validationMessage) {
      setErrorMessage(validationMessage);
      return;
    }
    setLoading(true);
    try {
      if (isGoogleRegistration) {
        await registerGoogleProfile({ name, role, studentCode });
      } else {
        await registerWithEmailAndPassword(input);
      }
      await refreshSession?.();
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen
      eyebrow="DAFTAR"
      title={isGoogleRegistration ? 'Lengkapi profil' : 'Buat akun'}
      subtitle={isGoogleRegistration ? 'Tinggal beberapa data lagi untuk menyiapkan akunmu.' : 'Daftar sebagai praktikan. Akun asprak diaktifkan oleh admin.'}
      hero={<View style={styles.sceneCrop}><Animated.View style={styles.scenePosition}><PresensiScene progress={sceneProgress} compact size={320} /></Animated.View></View>}
      footer={<AuthLink label="Sudah punya akun?" linkText="Masuk" onPress={() => router.replace('/auth/login')} />}
      stickyAction={<AuthSubmitButton label={isGoogleRegistration ? 'Selesaikan pendaftaran' : 'Buat akun'} loading={loading} onPress={handleRegister} />}
    >
      {errorMessage ? <AuthError message={errorMessage} /> : null}
      <View style={styles.roleNote}><Text style={styles.roleTitle}>Pendaftaran praktikan</Text><Text style={styles.roleDescription}>Akun asprak hanya dapat diaktifkan oleh admin.</Text></View>
      <AuthTextField accessibilityLabel="Nama lengkap" autoCapitalize="words" icon="person-outline" label="Nama lengkap" onChangeText={setName} placeholder="Nama sesuai identitas" textContentType="name" value={name} editable={!loading} />
      {!isGoogleRegistration ? (
        <AuthTextField accessibilityLabel="Email" icon="mail-outline" keyboardType="email-address" label="Email" onChangeText={setEmail} placeholder="nama@email.com" textContentType="emailAddress" value={email} editable={!loading} />
      ) : (
        <AuthTextField accessibilityLabel="Email Google" icon="mail-outline" label="Email Google" onChangeText={setEmail} placeholder="Email akun Google" value={email} editable={false} />
      )}
      <AuthTextField accessibilityLabel="Kode mahasiswa" icon="card-outline" keyboardType="default" label="Kode mahasiswa" onChangeText={setStudentCode} placeholder="Masukkan kode mahasiswa" textContentType="none" value={studentCode} editable={!loading} />
      {!isGoogleRegistration ? <>
        <AuthTextField accessibilityLabel="Kata sandi" icon="lock-closed-outline" label="Kata sandi" onChangeText={setPassword} placeholder="Minimal 6 karakter" secureTextEntry textContentType="newPassword" value={password} editable={!loading} />
        <View accessibilityLabel="Kekuatan kata sandi" style={styles.strengthRow}>
          {strength.map((filled, index) => <View key={index} style={[styles.strengthSegment, filled && styles.strengthFilled]} />)}
        </View>
        <AuthTextField accessibilityLabel="Konfirmasi kata sandi" icon="shield-checkmark-outline" label="Konfirmasi kata sandi" onChangeText={setConfirmPassword} onSubmitEditing={handleRegister} placeholder="Ketik ulang kata sandi" returnKeyType="done" secureTextEntry textContentType="newPassword" value={confirmPassword} editable={!loading} />
      </> : null}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  sceneCrop: { height: 108, overflow: 'hidden', alignItems: 'flex-start', justifyContent: 'center' },
  scenePosition: { height: 340, transform: [{ translateX: -70 }, { translateY: 4 }] },
  roleNote: { paddingVertical: 10, paddingHorizontal: 12, marginBottom: 16, borderLeftWidth: 3, borderLeftColor: colors.primary, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: colors.primarySofter },
  roleTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13 },
  roleDescription: { marginTop: 2, color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  strengthRow: { flexDirection: 'row', gap: 5, marginTop: -8, marginBottom: 14 },
  strengthSegment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.borderStrong },
  strengthFilled: { backgroundColor: colors.primary },
});
