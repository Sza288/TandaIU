import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { AuthError, AuthLink, AuthScreen, AuthSelectField, AuthSubmitButton, AuthTextField } from '../../features/auth/AuthScreen';
import { useRefreshAuthSession } from '../../features/auth/AuthSessionContext';
import OptionPicker from '../../features/crud/OptionPicker';
import PresensiScene from '../../features/landing/PresensiScene';
import { getAuthErrorMessage, registerWithEmailAndPassword, registerGoogleProfile, validateGoogleProfileInput, validateRegistrationInput } from '../../services/authService';
import { submitPraktikanEnrollment } from '../../services/praktikanEnrollmentService';
import type { AuthProfile, RegistrationRole } from '../../features/auth/authTypes';
import { colors, fonts } from '../../theme';

const SEMESTER_OPTIONS = Array.from({ length: 8 }, (_, index) => {
  const semester = index + 1;
  return {
    label: `Semester ${semester}`,
    description: semester % 2 === 1 ? 'Ganjil' : 'Genap',
    value: String(semester),
  };
});

export default function RegisterScreen() {
  const params = useLocalSearchParams<{ provider?: string; name?: string; email?: string }>();
  const isGoogleRegistration = params.provider === 'google';
  const [name, setName] = useState(params.name ?? '');
  const [email, setEmail] = useState(params.email ?? '');
  const role: RegistrationRole = 'praktikan';
  const [studentCode, setStudentCode] = useState('');
  const [semester, setSemester] = useState<number | null>(null);
  const [semesterPickerVisible, setSemesterPickerVisible] = useState(false);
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
    if (!semester) {
      setErrorMessage('Pilih semester praktikan terlebih dahulu.');
      return;
    }
    setLoading(true);
    let profile: AuthProfile | null = null;
    try {
      profile = isGoogleRegistration
        ? await registerGoogleProfile({ name, role, studentCode })
        : await registerWithEmailAndPassword(input);
      await submitPraktikanEnrollment({
        uid: profile.uid,
        name: profile.name,
        email: profile.email,
        studentCode: profile.studentCode ?? studentCode.trim(),
        semester,
      });
      await refreshSession?.();
    } catch (error) {
      setErrorMessage(
        profile
          ? `Akun berhasil dibuat, tetapi pendaftaran praktikan gagal disimpan. ${getAuthErrorMessage(error)}`
          : getAuthErrorMessage(error),
      );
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
      <View style={styles.roleNote}><Text style={styles.roleTitle}>Pendaftaran praktikan</Text><Text style={styles.roleDescription}>Pilih semester saat ini. Pendaftaran akan menunggu persetujuan aslab sebelum kamu bisa didistribusikan ke kelas. Akun asprak hanya dapat diaktifkan oleh admin.</Text></View>
      <AuthTextField accessibilityLabel="Nama lengkap" autoCapitalize="words" icon="person-outline" label="Nama lengkap" onChangeText={setName} placeholder="Nama sesuai identitas" textContentType="name" value={name} editable={!loading} />
      {!isGoogleRegistration ? (
        <AuthTextField accessibilityLabel="Email" icon="mail-outline" keyboardType="email-address" label="Email" onChangeText={setEmail} placeholder="nama@email.com" textContentType="emailAddress" value={email} editable={!loading} />
      ) : (
        <AuthTextField accessibilityLabel="Email Google" icon="mail-outline" label="Email Google" onChangeText={setEmail} placeholder="Email akun Google" value={email} editable={false} />
      )}
      <AuthTextField accessibilityLabel="Kode mahasiswa" icon="card-outline" keyboardType="default" label="Kode mahasiswa" onChangeText={setStudentCode} placeholder="Masukkan kode mahasiswa" textContentType="none" value={studentCode} editable={!loading} />
      <AuthSelectField
        accessibilityLabel="Pilih semester"
        editable={!loading}
        icon="school-outline"
        label="Semester"
        onPress={() => setSemesterPickerVisible(true)}
        placeholder="Pilih semester praktikan"
        value={semester ? `Semester ${semester}` : ''}
      />
      {!isGoogleRegistration ? <>
        <AuthTextField accessibilityLabel="Kata sandi" icon="lock-closed-outline" label="Kata sandi" onChangeText={setPassword} placeholder="Minimal 6 karakter" secureTextEntry textContentType="newPassword" value={password} editable={!loading} />
        <View accessibilityLabel="Kekuatan kata sandi" style={styles.strengthRow}>
          {strength.map((filled, index) => <View key={index} style={[styles.strengthSegment, filled && styles.strengthFilled]} />)}
        </View>
        <AuthTextField accessibilityLabel="Konfirmasi kata sandi" icon="shield-checkmark-outline" label="Konfirmasi kata sandi" onChangeText={setConfirmPassword} onSubmitEditing={handleRegister} placeholder="Ketik ulang kata sandi" returnKeyType="done" secureTextEntry textContentType="newPassword" value={confirmPassword} editable={!loading} />
      </> : null}
      <OptionPicker
        title="Pilih semester"
        options={SEMESTER_OPTIONS}
        selectedValue={semester ? String(semester) : undefined}
        onSelect={(value) => setSemester(Number(value))}
        onClose={() => setSemesterPickerVisible(false)}
        visible={semesterPickerVisible}
      />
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
