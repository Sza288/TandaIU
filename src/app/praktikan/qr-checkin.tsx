import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSessions } from '../../hooks/useSessions';
import { submitQrAttendance, validateAttendanceQr } from '../../services/attendanceService';
import { useAuthSession } from '../../features/auth/AuthSessionContext';
import { colors, fonts, spacing } from '../../theme';
import { acquireDeviceLocation } from '../../utils/location';
import { parseAttendanceQrPayload } from '../../utils/attendanceQr';

export default function PractikanQrCheckinScreen() {
  const params = useLocalSearchParams<{ sessionId?: string | string[]; token?: string | string[] }>();
  const sessionId = Array.isArray(params.sessionId) ? params.sessionId[0] : params.sessionId;
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const qrPayload = token ? `TANDAIU-ATTENDANCE:1:${token}` : '';
  const auth = useAuthSession();
  const sessions = useSessions();
  const session = sessions.data.find((item) => item.id === sessionId);
  const lock = useRef(false);
  const [message, setMessage] = useState('Memproses presensi...');
  const [done, setDone] = useState(false);
  const [success, setSuccess] = useState(false);
  const [alreadyRecorded, setAlreadyRecorded] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (auth?.status !== 'authenticated' || auth.profile.role !== 'praktikan' || done || lock.current) return;
    lock.current = true;
    let active = true;
    const process = async () => {
      if (!sessionId || !parseAttendanceQrPayload(qrPayload)) {
        setMessage('Link QR tidak valid atau tidak lengkap.'); setDone(true); return;
      }
      try {
        const validation = await validateAttendanceQr(sessionId, qrPayload);
        if (!validation.ok) {
          setAlreadyRecorded(validation.reason.toLowerCase().includes('sudah melakukan presensi'));
          setMessage(validation.reason); setDone(true); return;
        }
        setMessage('QR valid. Mengambil lokasi perangkat...');
        const location = await acquireDeviceLocation();
        if (!location.ok) { setMessage(location.reason); setDone(true); return; }
        const result = await submitQrAttendance(sessionId, qrPayload, {
          latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters,
        });
        if (!result.ok) {
          setAlreadyRecorded((result.reason ?? '').toLowerCase().includes('sudah melakukan presensi'));
          setMessage(result.reason ?? 'Presensi QR ditolak.'); setDone(true); return;
        }
        if (!active) return;
        const distance = typeof result.distanceMeters === 'number' ? ` (jarak ${Math.round(result.distanceMeters)} m)` : '';
        setMessage(`Presensi ${session?.practicumName ?? 'praktikum'} berhasil dicatat${distance}.`);
        setSuccess(true); setDone(true);
        setTimeout(() => router.replace({ pathname: '/praktikan', params: { attendanceFeedback: `Presensi ${session?.practicumName ?? 'praktikum'} berhasil dicatat${distance}.` } } as Href), 1300);
      } catch (error) {
        console.warn('[qr-checkin] Gagal memproses presensi QR', {
          sessionId,
          code: typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code)
            : null,
          message: error instanceof Error ? error.message : String(error),
        });
        setMessage('Layanan presensi tidak merespons. Periksa koneksi lalu coba lagi.'); setDone(true);
      }
    };
    void process();
    return () => { active = false; };
  }, [auth, done, qrPayload, session?.practicumName, sessionId]);

  const retry = () => { lock.current = false; setDone(false); setMessage('Memproses presensi...'); };

  if (Platform.OS === 'web') {
    const queryParts = [
      sessionId ? `sessionId=${encodeURIComponent(sessionId)}` : '',
      token ? `token=${encodeURIComponent(token)}` : '',
    ].filter(Boolean).join('&');
    const appSchemeUrl = `presensipraktikum://praktikan/qr-checkin${queryParts ? `?${queryParts}` : ''}`;
    return (
      <SafeAreaView style={styles.page}>
        <View style={styles.card}>
          <Text style={styles.title}>Buka di aplikasi TandaIU</Text>
          <Text style={styles.copy}>
            Presensi QR hanya dapat diproses melalui aplikasi Android TandaIU agar lokasi dan kamera terverifikasi.
          </Text>
          <Pressable
            style={styles.button}
            onPress={() => void Linking.openURL(appSchemeUrl)}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Buka Aplikasi TandaIU</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return <SafeAreaView style={styles.page}><View style={styles.card}>
    {!done ? <ActivityIndicator color={colors.primary} /> : null}
    <Text style={styles.title}>{success ? 'Presensi berhasil' : alreadyRecorded ? 'Presensi sudah tercatat' : done ? 'Presensi belum tercatat' : 'Memproses presensi...'}</Text>
    <Text style={styles.copy}>{message}</Text>
    {done && !success && !alreadyRecorded ? <Pressable style={styles.button} onPress={retry}><Text style={styles.buttonText}>Coba Lagi</Text></Pressable> : null}
    {done ? <Pressable style={styles.link} onPress={() => router.replace('/praktikan')}><Text style={styles.linkText}>Ke Dashboard</Text></Pressable> : null}
  </View></SafeAreaView>;
}

const styles = StyleSheet.create({ page: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.background }, card: { alignItems: 'center', gap: spacing.md, padding: spacing.xl, backgroundColor: colors.surface, borderRadius: 20 }, title: { color: colors.primaryDeep, fontFamily: fonts.bold, fontSize: 20, textAlign: 'center' }, copy: { color: colors.textSecondary, fontFamily: fonts.regular, textAlign: 'center', lineHeight: 21 }, button: { padding: spacing.md, backgroundColor: colors.primary, borderRadius: 12 }, buttonText: { color: colors.textOnPrimary, fontFamily: fonts.bold }, link: { padding: spacing.sm }, linkText: { color: colors.primaryDark, fontFamily: fonts.semiBold } });
