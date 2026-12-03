import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AttendanceLocationDetails from '../../components/AttendanceLocationDetails';
import BottomNav from '../../components/BottomNav';
import ConfirmationModal from '../../components/ConfirmationModal';
import StatusBadge from '../../components/StatusBadge';
import { useAuthSession } from '../../features/auth/AuthSessionContext';
import { usePraktikanAttendance } from '../../hooks/useAttendanceRecords';
import { useEnrollments } from '../../hooks/useEnrollments';
import { useLaboratories } from '../../hooks/useLaboratories';
import { useSessions } from '../../hooks/useSessions';
import type { CurrentUser } from '../../lib/currentSession';
import {
  attendanceServiceMode,
  buildAttendanceEnrollmentScope,
  checkEnrollmentEligibility,
  checkIn,
  submitQrAttendance,
  validateAttendanceQr,
  type AttendanceRecord,
} from '../../services/attendanceService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { PracticumSession } from '../../types';
import {
  buildAttendanceErrorModal,
  buildAttendanceSuccessModal,
  canStartAttendanceSubmit,
  type AttendanceResultModalState,
} from '../../utils/attendanceFeedback';
import { parseAttendanceLink } from '../../utils/attendanceLink';
import { parseAttendanceQrLink, parseAttendanceQrPayload } from '../../utils/attendanceQr';
import { formatDateLong, formatTime, formatTimeRange } from '../../utils/format';
import { acquireDeviceLocation } from '../../utils/location';
import { getEffectiveSessionStatus, isSessionEnded } from '../../utils/session';

const statusRank: Record<PracticumSession['status'], number> = {
  dibuka: 0,
  terjadwal: 1,
  ditutup: 2,
};

type Feedback = {
  tone: 'info' | 'success' | 'error';
  message: string;
};

const WINDOW_HEIGHT = Dimensions.get('window').height;
const SHEET_HIDDEN_HEIGHT = 54;
const SHEET_PEEK_HEIGHT = 186;
const SHEET_EXPANDED_HEIGHT = Math.max(340, Math.min(480, Math.round(WINDOW_HEIGHT * 0.58)));

type SheetSnap = 'hidden' | 'peek' | 'expanded';

function snapToHeight(snap: SheetSnap): number {
  if (snap === 'hidden') return SHEET_HIDDEN_HEIGHT;
  if (snap === 'expanded') return SHEET_EXPANDED_HEIGHT;
  return SHEET_PEEK_HEIGHT;
}

export default function PraktikanAttendanceScreen() {
  const insets = useSafeAreaInsets();
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('peek');
  const [sheetController] = useState(() => {
    const heightAnim = new Animated.Value(SHEET_PEEK_HEIGHT);
    let currentHeight = SHEET_PEEK_HEIGHT;
    let dragStartHeight = SHEET_PEEK_HEIGHT;

    const animateTo = (nextSnap: SheetSnap, onSnap: (snap: SheetSnap) => void) => {
      const target = snapToHeight(nextSnap);
      currentHeight = target;
      onSnap(nextSnap);
      Animated.spring(heightAnim, {
        toValue: target,
        useNativeDriver: false,
        tension: 70,
        friction: 11,
      }).start();
    };

    const panResponder = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gesture) => Math.abs(gesture.dy) > 6,
      onPanResponderGrant: () => {
        dragStartHeight = currentHeight;
      },
      onPanResponderMove: (_evt, gesture) => {
        const next = Math.max(
          SHEET_HIDDEN_HEIGHT,
          Math.min(SHEET_EXPANDED_HEIGHT, dragStartHeight - gesture.dy),
        );
        heightAnim.setValue(next);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const releasedHeight = Math.max(
          SHEET_HIDDEN_HEIGHT,
          Math.min(SHEET_EXPANDED_HEIGHT, dragStartHeight - gesture.dy),
        );
        if (gesture.vy < -0.45) {
          animateTo(releasedHeight > SHEET_PEEK_HEIGHT ? 'expanded' : 'peek', setSheetSnap);
          return;
        }
        if (gesture.vy > 0.45) {
          animateTo(releasedHeight < SHEET_PEEK_HEIGHT ? 'hidden' : 'peek', setSheetSnap);
          return;
        }
        const snaps: SheetSnap[] = ['hidden', 'peek', 'expanded'];
        const closest = snaps.reduce((best, candidate) =>
          Math.abs(snapToHeight(candidate) - releasedHeight)
            < Math.abs(snapToHeight(best) - releasedHeight)
            ? candidate
            : best,
        );
        animateTo(closest, setSheetSnap);
      },
    });

    return { heightAnim, panResponder, animateTo };
  });

  const cycleSheet = () => {
    if (sheetSnap === 'hidden') {
      sheetController.animateTo('peek', setSheetSnap);
    } else if (sheetSnap === 'peek') {
      sheetController.animateTo('expanded', setSheetSnap);
    } else {
      sheetController.animateTo('hidden', setSheetSnap);
    }
  };
  const params = useLocalSearchParams<{ sessionId?: string | string[] }>();
  const linkedSessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const currentUser = useMemo<CurrentUser | null>(() => {
    if (profile?.role === 'praktikan') {
      return {
        uid: profile.uid,
        name: profile.name,
        email: profile.email,
        role: 'praktikan',
        ...(profile.studentCode ? { studentCode: profile.studentCode } : {}),
      };
    }
    return null;
  }, [profile]);

  const sessionResult = useSessions();
  const laboratoryResult = useLaboratories();
  const enrollmentResult = useEnrollments(
    currentUser ? { praktikanId: currentUser.uid } : undefined,
  );
  const attendanceResult = usePraktikanAttendance(currentUser?.uid);
  const sessions = sessionResult.data;
  const attendances = attendanceResult.data;

  const [permission, requestPermission] = useCameraPermissions();
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [cameraZoom, setCameraZoom] = useState(0);
  const [autofocusMode, setAutofocusMode] = useState<'on' | 'off'>('on');
  const [focusPulse, setFocusPulse] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [qrStatus, setQrStatus] = useState<string>('Arahkan kamera ke QR presensi Asisten');
  const [qrLocked, setQrLocked] = useState(false);
  const scanLockedRef = useRef(false);
  const permissionRequestedRef = useRef(false);

  const [selectedSession, setSelectedSession] = useState<PracticumSession | null>(null);
  const [submittingSessionId, setSubmittingSessionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [resultModal, setResultModal] = useState<AttendanceResultModalState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [scanLineAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!permission?.granted || cameraError || qrLocked || qrBusy) {
      scanLineAnim.stopAnimation();
      return;
    }
    scanLineAnim.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, {
          toValue: 1,
          duration: 1900,
          useNativeDriver: true,
        }),
        Animated.timing(scanLineAnim, {
          toValue: 0,
          duration: 1900,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [cameraError, permission?.granted, qrBusy, qrLocked, scanLineAnim]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const requestCameraAccess = useCallback(async () => {
    setRequestingPermission(true);
    try {
      await requestPermission();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Izin kamera tidak dapat diminta. Periksa pengaturan perangkat lalu coba lagi.',
      });
    } finally {
      setRequestingPermission(false);
    }
  }, [requestPermission]);

  useEffect(() => {
    if (!permission || permission.granted || permissionRequestedRef.current || !permission.canAskAgain) {
      return;
    }
    permissionRequestedRef.current = true;
    void requestCameraAccess();
  }, [permission, requestCameraAccess]);

  const attendanceBySession = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    attendances.forEach((record) => map.set(record.sessionId, record));
    return map;
  }, [attendances]);

  const enrolledClassIds = useMemo(
    () => new Set(enrollmentResult.data.map((enrollment) => enrollment.classId)),
    [enrollmentResult.data],
  );

  const enrolledSessions = useMemo(
    () => sessions.filter((session) => session.classId && enrolledClassIds.has(session.classId)),
    [enrolledClassIds, sessions],
  );

  const enrollmentScope = useMemo(
    () => buildAttendanceEnrollmentScope(enrolledSessions.map((session) => session.id)),
    [enrolledSessions],
  );
  const laboratoriesById = useMemo(
    () => new Map(laboratoryResult.data.map((laboratory) => [laboratory.id, laboratory])),
    [laboratoryResult.data],
  );

  const hasEnrollment = enrollmentResult.data.length > 0;
  const visibleSessions = useMemo(
    () => {
      const openOnly = enrolledSessions.filter(
        (session) =>
          session.status === 'dibuka'
          && !isSessionEnded(session, now)
          && getEffectiveSessionStatus(session, now) === 'dibuka',
      );
      return [...openOnly].sort((a, b) => {
        if (a.id === linkedSessionId) return -1;
        if (b.id === linkedSessionId) return 1;
        const byStatus = statusRank[a.status] - statusRank[b.status];
        if (byStatus !== 0) return byStatus;
        return Date.parse(a.startsAt) - Date.parse(b.startsAt);
      });
    },
    [enrolledSessions, linkedSessionId, now],
  );

  const openUnattendedSessions = useMemo(
    () => visibleSessions.filter((session) => {
      const attendance = attendanceBySession.get(session.id);
      const alreadyCheckedIn = attendance !== undefined && attendance.status !== 'dibatalkan';
      const isCancelled = attendance?.status === 'dibatalkan';
      return (
        getEffectiveSessionStatus(session, now) === 'dibuka'
        && !alreadyCheckedIn
        && !isCancelled
        && Boolean(session.laboratoryId)
      );
    }),
    [attendanceBySession, now, visibleSessions],
  );

  const loading = sessionResult.loading
    || laboratoryResult.loading
    || enrollmentResult.loading
    || attendanceResult.loading;
  const error = sessionResult.error ?? enrollmentResult.error ?? attendanceResult.error;
  const linkedSession = linkedSessionId
    ? enrolledSessions.find((session) => session.id === linkedSessionId)
    : undefined;
  const linkedSessionUnavailable = Boolean(
    linkedSessionId && !loading && !error && !linkedSession,
  );
  const displayedFeedback = feedback ?? (linkedSessionUnavailable
    ? {
      tone: 'error' as const,
      message: 'Sesi pada link tidak ditemukan di enrollment akun praktikan ini.',
    }
    : null);

  const retryData = () => {
    sessionResult.retry();
    enrollmentResult.retry();
    attendanceResult.retry();
  };

  const resetScanner = () => {
    scanLockedRef.current = false;
    setQrLocked(false);
    setCameraError(false);
    setQrStatus('Arahkan kamera ke QR presensi Asisten');
  };

  const handleBarcodeScanned = useCallback(async ({ data }: BarcodeScanningResult) => {
    if (scanLockedRef.current || qrBusy) return;
    scanLockedRef.current = true;
    setQrLocked(true);

    const parsedLinkSessionId = parseAttendanceLink(data);
    if (parsedLinkSessionId) {
      router.replace({
        pathname: '/praktikan/attendance',
        params: { sessionId: parsedLinkSessionId },
      });
      return;
    }

    const parsedQrLink = parseAttendanceQrLink(data);
    const resolvedQrPayload = parsedQrLink
      ? parsedQrLink.qrPayload
      : parseAttendanceQrPayload(data)
        ? data.trim()
        : null;

    if (!resolvedQrPayload) {
      const errorText = 'Format QR tidak valid. Pindai QR presensi yang ditampilkan asisten.';
      setQrStatus('Format QR tidak dikenali');
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
      return;
    }

    if (!parsedQrLink && openUnattendedSessions.length === 0) {
      const errorText = 'Saat ini belum ada sesi terbuka untuk kelasmu yang menunggu presensi.';
      setQrStatus('Tidak ada sesi terbuka');
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
      return;
    }

    setQrBusy(true);
    setQrStatus('Memvalidasi QR dengan server...');

    let matchedSessionId: string | null = null;
    let matchedPracticumName = 'Praktikum';
    let matchedClassName: string | undefined;
    let lastValidationReason = 'QR tidak cocok dengan sesi terbuka.';

    if (parsedQrLink) {
      try {
        const validation = await validateAttendanceQr(parsedQrLink.sessionId, resolvedQrPayload);
        if (validation.ok) {
          const enrolledMatch = enrolledSessions.find((s) => s.id === parsedQrLink.sessionId);
          matchedSessionId = parsedQrLink.sessionId;
          matchedPracticumName = validation.practicumName || enrolledMatch?.practicumName || 'Praktikum';
          matchedClassName = validation.className || enrolledMatch?.className;
        } else {
          lastValidationReason = validation.reason;
        }
      } catch {
        const errorText = 'Layanan validasi QR tidak merespons. Periksa koneksi lalu pindai ulang.';
        setQrBusy(false);
        setQrStatus('Gagal menghubungi server');
        setFeedback({ tone: 'error', message: errorText });
        setResultModal(buildAttendanceErrorModal(errorText));
        return;
      }
    } else {
      for (const candidate of openUnattendedSessions) {
        try {
          const validation = await validateAttendanceQr(candidate.id, resolvedQrPayload);
          if (validation.ok) {
            matchedSessionId = candidate.id;
            matchedPracticumName = validation.practicumName || candidate.practicumName;
            matchedClassName = validation.className || candidate.className;
            break;
          }
          lastValidationReason = validation.reason;
        } catch {
          const errorText = 'Layanan validasi QR tidak merespons. Periksa koneksi lalu pindai ulang.';
          setQrBusy(false);
          setQrStatus('Gagal menghubungi server');
          setFeedback({ tone: 'error', message: errorText });
          setResultModal(buildAttendanceErrorModal(errorText));
          return;
        }
      }
    }

    if (!matchedSessionId) {
      setQrBusy(false);
      setQrStatus('QR tidak valid');
      setFeedback({ tone: 'error', message: lastValidationReason });
      setResultModal(buildAttendanceErrorModal(lastValidationReason));
      return;
    }

    setQrStatus('QR valid. Mengambil lokasi GPS...');
    const location = await acquireDeviceLocation();
    if (!location.ok) {
      setQrBusy(false);
      setQrStatus('Lokasi belum tersedia');
      setFeedback({ tone: 'error', message: location.reason });
      setResultModal(buildAttendanceErrorModal(location.reason));
      return;
    }

    setQrStatus('Menyimpan presensi...');
    try {
      const qrResult = await submitQrAttendance(matchedSessionId, resolvedQrPayload, {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracyMeters: location.accuracyMeters,
      });
      setQrBusy(false);
      if (qrResult.ok) {
        const locationSummary = [
          typeof qrResult.distanceMeters === 'number'
            ? `jarak ${Math.round(qrResult.distanceMeters)} m`
            : null,
          typeof qrResult.accuracyMeters === 'number'
            ? `akurasi ${Math.round(qrResult.accuracyMeters)} m`
            : null,
        ].filter((v): v is string => v !== null).join('; ');
        setQrStatus('Presensi QR berhasil dicatat');
        setFeedback({
          tone: 'success',
          message: `Presensi QR ${matchedPracticumName} berhasil.${locationSummary ? ` ${locationSummary}.` : ''}`,
        });
        setResultModal(
          buildAttendanceSuccessModal({
            practicumName: matchedPracticumName,
            className: matchedClassName,
            attendedAtIso: new Date().toISOString(),
            detail: locationSummary ? `Lokasi terverifikasi (${locationSummary}).` : null,
          }),
        );
      } else {
        const errorText = qrResult.reason ?? 'Presensi QR ditolak. Silakan coba lagi.';
        setQrStatus('Presensi ditolak');
        setFeedback({ tone: 'error', message: errorText });
        setResultModal(buildAttendanceErrorModal(errorText));
      }
    } catch {
      const errorText = 'Layanan presensi tidak merespons. Periksa koneksi lalu pindai ulang QR.';
      setQrBusy(false);
      setQrStatus('Gagal menyimpan presensi');
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
    }
  }, [enrolledSessions, openUnattendedSessions, qrBusy]);

  const handleConfirmCheckIn = async () => {
    if (
      !selectedSession
      || !canStartAttendanceSubmit({
        busy: submittingSessionId !== null,
        modalVisible: resultModal !== null,
      })
    ) return;
    if (!currentUser) {
      const errorText = 'Identitas tidak valid. Masuk kembali dengan akun praktikan yang terdaftar.';
      setSelectedSession(null);
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
      return;
    }
    const eligibility = checkEnrollmentEligibility(enrollmentScope, selectedSession.id);
    if (!eligibility.ok) {
      const errorText = eligibility.reason ?? 'Enrollment sesi ini belum terverifikasi, presensi tidak dapat dilakukan.';
      setSelectedSession(null);
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
      return;
    }
    const session = selectedSession;
    if (isSessionEnded(session, Date.now())) {
      const errorText = 'Sudah melewati jam presensi.';
      setSelectedSession(null);
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
      return;
    }
    setSelectedSession(null);
    setSubmittingSessionId(session.id);

    try {
      const location = await acquireDeviceLocation();
      if (!location.ok) {
        setSubmittingSessionId(null);
        setFeedback({ tone: 'error', message: location.reason });
        setResultModal(buildAttendanceErrorModal(location.reason));
        return;
      }
      const result = await checkIn(session.id, currentUser, {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracyMeters: location.accuracyMeters,
      });
      setSubmittingSessionId(null);
      const locationDetails = [
        typeof result.distanceMeters === 'number'
          ? `Jarak ${Math.round(result.distanceMeters)} meter dari laboratorium`
          : '',
        typeof result.radiusMeters === 'number'
          ? `radius ${Math.round(result.radiusMeters)} meter`
          : '',
        typeof result.accuracyMeters === 'number'
          ? `akurasi ${Math.round(result.accuracyMeters)} meter`
          : '',
      ].filter(Boolean).join(', ');
      setFeedback({
        tone: result.ok ? 'success' : 'error',
        message: result.ok
          ? `Presensi ${session.practicumName} berhasil dicatat.${locationDetails ? ` ${locationDetails}.` : ''}`
          : result.reason ?? 'Presensi tidak berhasil. Silakan coba lagi.',
      });
      setResultModal(
        result.ok
          ? buildAttendanceSuccessModal({
              practicumName: session.practicumName,
              className: session.className,
              attendedAtIso: new Date().toISOString(),
              detail: locationDetails ? `${locationDetails}.` : null,
            })
          : buildAttendanceErrorModal(result.reason),
      );
    } catch {
      const errorText = 'Presensi tidak berhasil diproses. Silakan coba lagi.';
      setSubmittingSessionId(null);
      setFeedback({ tone: 'error', message: errorText });
      setResultModal(buildAttendanceErrorModal(errorText));
    }
  };

  const handleBack = () => {
    router.replace('/praktikan');
  };

  const triggerRefocus = () => {
    setFocusPulse(true);
    setAutofocusMode('off');
    setTimeout(() => {
      setAutofocusMode('on');
    }, 120);
    setTimeout(() => {
      setFocusPulse(false);
    }, 650);
  };

  const adjustZoom = (delta: number) => {
    setCameraZoom((prev) => {
      const next = Math.round((prev + delta) * 1000) / 1000;
      return Math.max(0, Math.min(0.5, next));
    });
  };

  const zoomPercent = Math.round((cameraZoom / 0.5) * 100);

  if (Platform.OS === 'web') {
    const appSchemeUrl = linkedSessionId
      ? `presensipraktikum://praktikan/attendance?sessionId=${encodeURIComponent(linkedSessionId)}`
      : 'presensipraktikum://praktikan/attendance';
    return (
      <SafeAreaView style={styles.webFallbackPage} edges={['top', 'left', 'right']}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.webFallbackCard}>
          <Ionicons name="phone-portrait-outline" size={34} color={colors.primary} />
          <Text style={styles.webFallbackTitle}>Buka di aplikasi TandaIU</Text>
          <Text style={styles.webFallbackCopy}>
            Presensi praktikum hanya dapat dilakukan di aplikasi Android TandaIU agar lokasi dan perangkat terverifikasi.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void Linking.openURL(appSchemeUrl)}
            style={styles.webFallbackButton}
          >
            <Text style={styles.webFallbackButtonText}>Buka Aplikasi TandaIU</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.mainArea}>
        <View style={styles.scannerStage}>
          {permission?.granted && !cameraError ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              zoom={cameraZoom}
              autofocus={autofocusMode}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={qrLocked || qrBusy ? undefined : (event) => void handleBarcodeScanned(event)}
              onMountError={() => setCameraError(true)}
            />
          ) : null}

          <View
            style={[
              styles.scannerOverlay,
              {
                paddingTop: insets.top + spacing.md,
                paddingBottom: SHEET_PEEK_HEIGHT + 16,
              },
            ]}
          >
            <View style={styles.scannerTopBar}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Kembali ke beranda"
                onPress={handleBack}
                style={({ pressed }) => [
                  styles.scannerBackBtn,
                  pressed && styles.scannerBackBtnPressed,
                ]}
              >
                <Ionicons name="chevron-back" size={20} color={colors.textOnPrimary} />
              </Pressable>
              <View style={styles.scannerTitlePill}>
                <Ionicons name="qr-code" size={14} color={colors.textOnPrimary} />
                <Text style={styles.scannerTitleText}>Scan QR Presensi</Text>
              </View>
              <View style={styles.scannerTopSpacer} />
            </View>

            {permission === null || requestingPermission ? (
              <View style={styles.scannerPrompt}>
                <ActivityIndicator color={colors.textOnPrimary} />
                <Text style={styles.scannerPromptText}>
                  {requestingPermission ? 'Meminta izin kamera...' : 'Menyiapkan kamera...'}
                </Text>
              </View>
            ) : !permission.granted || cameraError ? (
              <View style={styles.scannerPrompt}>
                <View style={styles.cameraIconCircle}>
                  <Ionicons name="camera-outline" size={26} color={colors.textOnPrimary} />
                </View>
                <Text style={styles.scannerPromptTitle}>
                  {cameraError ? 'Kamera tidak tersedia di perangkat ini' : 'Aktifkan kamera untuk scan QR'}
                </Text>
                <Text style={styles.scannerPromptText}>
                  {cameraError
                    ? 'Kamu tetap bisa melakukan presensi manual berbasis lokasi di bawah.'
                    : 'Pindai QR yang ditampilkan asisten seperti QRIS, atau gunakan presensi lokasi di bawah.'}
                </Text>
                {!cameraError ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      if (permission.canAskAgain) {
                        void requestCameraAccess();
                      } else {
                        void Linking.openSettings();
                      }
                    }}
                    style={({ pressed }) => [
                      styles.cameraBtn,
                      pressed && styles.cameraBtnPressed,
                    ]}
                  >
                    <Text style={styles.cameraBtnText}>
                      {permission.canAskAgain ? 'Aktifkan Kamera' : 'Buka Pengaturan'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.reticleWrap}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fokuskan kamera QR"
                  onPress={triggerRefocus}
                  style={styles.reticleBox}
                >
                  <View style={[styles.corner, styles.cornerTL, focusPulse && styles.cornerFocus]} />
                  <View style={[styles.corner, styles.cornerTR, focusPulse && styles.cornerFocus]} />
                  <View style={[styles.corner, styles.cornerBL, focusPulse && styles.cornerFocus]} />
                  <View style={[styles.corner, styles.cornerBR, focusPulse && styles.cornerFocus]} />
                  {focusPulse ? (
                    <View pointerEvents="none" style={styles.focusRing}>
                      <Ionicons name="scan-outline" size={24} color={colors.textOnPrimary} />
                    </View>
                  ) : null}
                  {!qrLocked && !qrBusy ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.scanLine,
                        {
                          transform: [
                            {
                              translateY: scanLineAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [-94, 94],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  ) : null}
                  {qrBusy ? <ActivityIndicator color={colors.textOnPrimary} size="large" /> : null}
                </Pressable>
              </View>
            )}

            <View style={styles.scannerBottomWrap}>
              {permission?.granted && !cameraError ? (
                <View style={styles.zoomBar}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Perkecil zoom"
                    onPress={() => adjustZoom(-0.05)}
                    style={({ pressed }) => [styles.zoomStepBtn, pressed && styles.zoomBtnPressed]}
                  >
                    <Ionicons name="remove" size={14} color={colors.textOnPrimary} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Reset zoom ke 0 persen"
                    onPress={() => setCameraZoom(0)}
                    style={({ pressed }) => [
                      styles.zoomPercentPill,
                      cameraZoom > 0 && styles.zoomPresetBtnActive,
                      pressed && styles.zoomBtnPressed,
                    ]}
                  >
                    <Text style={styles.zoomPresetTextActive}>{zoomPercent}%</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Perbesar zoom"
                    onPress={() => adjustZoom(0.05)}
                    style={({ pressed }) => [styles.zoomStepBtn, pressed && styles.zoomBtnPressed]}
                  >
                    <Ionicons name="add" size={14} color={colors.textOnPrimary} />
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.scannerBottomBar}>
                <View style={styles.scannerStatusPill}>
                  <Text style={styles.scannerStatusText} numberOfLines={1}>
                    {qrStatus}
                  </Text>
                </View>
                {qrLocked && !qrBusy ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={resetScanner}
                    style={({ pressed }) => [
                      styles.rescanPill,
                      pressed && styles.rescanPillPressed,
                    ]}
                  >
                    <Ionicons name="refresh" size={14} color={colors.textOnPrimary} />
                    <Text style={styles.rescanText}>Pindai ulang</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        </View>

        <Animated.View style={[styles.manualSheet, { height: sheetController.heightAnim }]}>
          <View
            style={styles.sheetDragArea}
            {...sheetController.panResponder.panHandlers}
          >
            <View style={styles.sheetGrabber} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sheetSnap === 'hidden'
                  ? 'Tampilkan presensi manual'
                  : sheetSnap === 'peek'
                    ? 'Perluas presensi manual'
                    : 'Sembunyikan presensi manual'
              }
              onPress={cycleSheet}
              style={styles.sheetHeader}
            >
              <Text style={styles.sectionTitle}>Presensi Manual</Text>
              <View style={styles.sheetToggleBtn}>
                <Ionicons
                  name={sheetSnap === 'expanded' ? 'chevron-down' : 'chevron-up'}
                  size={16}
                  color={colors.primaryDark}
                />
              </View>
            </Pressable>
          </View>

          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetScrollContent}
            showsVerticalScrollIndicator={false}
          >

          {attendanceServiceMode === 'mock' ? (
            <View style={styles.modeBanner}>
              <Ionicons name="flask-outline" size={16} color={colors.warning} />
              <Text style={styles.modeText}>
                Mode demo lokal aktif. Isi `.env` Firebase agar presensi tersimpan realtime.
              </Text>
            </View>
          ) : null}

          {displayedFeedback ? (
            <View
              style={[
                styles.feedback,
                displayedFeedback.tone === 'error'
                  ? styles.feedbackError
                  : styles.feedbackSuccess,
              ]}
              accessibilityLiveRegion="polite"
            >
              <Ionicons
                name={displayedFeedback.tone === 'success' ? 'checkmark-circle' : 'alert-circle'}
                size={17}
                color={displayedFeedback.tone === 'success' ? colors.success : colors.danger}
              />
              <Text
                style={[
                  styles.feedbackText,
                  displayedFeedback.tone === 'error'
                    ? styles.feedbackTextError
                    : styles.feedbackTextSuccess,
                ]}
              >
                {displayedFeedback.message}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup pesan"
                hitSlop={8}
                onPress={() => setFeedback(null)}
              >
                <Ionicons name="close" size={15} color={colors.inkSoft} />
              </Pressable>
            </View>
          ) : null}

          {!currentUser ? (
            <View style={styles.stateCard}>
              <Ionicons name="person-outline" size={28} color={colors.inkSoft} />
              <Text style={styles.stateTitle}>Identitas praktikan belum siap</Text>
              <Text style={styles.stateText}>
                Masuk kembali dengan akun praktikan agar presensi bisa dicatat.
              </Text>
            </View>
          ) : loading ? (
            <View style={styles.stateCard}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.stateText}>Memuat sesi, laboratorium, dan data pendaftaran...</Text>
            </View>
          ) : error ? (
            <View style={styles.stateCard}>
              <Ionicons name="cloud-offline-outline" size={28} color={colors.danger} />
              <Text style={styles.stateTitle}>Data presensi tidak dapat dimuat</Text>
              <Text style={styles.stateText}>{error}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Coba muat ulang data presensi"
                onPress={retryData}
                style={({ pressed }) => [
                  styles.retryButton,
                  pressed && styles.retryButtonPressed,
                ]}
              >
                {({ pressed }) => (
                  <Text style={[styles.retryText, pressed && styles.retryTextPressed]}>
                    Coba Lagi
                  </Text>
                )}
              </Pressable>
            </View>
          ) : !hasEnrollment ? (
            <View style={styles.stateCard}>
              <Ionicons name="link-outline" size={28} color={colors.inkSoft} />
              <Text style={styles.stateTitle}>Enrollment belum tersedia</Text>
              <Text style={styles.stateText}>
                Akunmu belum terhubung ke kelas praktikum mana pun. Hubungi asisten untuk menyiapkan enrollment.
              </Text>
            </View>
          ) : visibleSessions.length === 0 ? (
            <View style={styles.stateCard}>
              <Ionicons name="calendar-clear-outline" size={28} color={colors.inkSoft} />
              <Text style={styles.stateTitle}>Belum ada sesi yang sedang dibuka</Text>
              <Text style={styles.stateText}>
                Sesi yang sedang dibuka oleh asisten akan otomatis tampil di sini untuk presensi manual berbasis lokasi.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visibleSessions.map((session) => {
                const laboratory = session.laboratoryId
                  ? laboratoriesById.get(session.laboratoryId)
                  : undefined;
                const laboratoryUnavailable = !session.laboratoryId
                  ? 'Sesi ini belum terhubung ke laboratorium; presensi tidak dapat dilakukan.'
                  : laboratoryResult.error
                    ? 'Informasi laboratorium tidak dapat dimuat; lokasi tetap akan divalidasi oleh server.'
                    : !laboratory
                      ? 'Data laboratorium sesi ini tidak ditemukan; presensi tidak dapat dilakukan.'
                      : null;
                const missingLaboratory = !session.laboratoryId
                  || (!laboratoryResult.error && !laboratory);
                const attendance = attendanceBySession.get(session.id);
                const alreadyCheckedIn =
                  attendance !== undefined && attendance.status !== 'dibatalkan';
                const isCancelled = attendance?.status === 'dibatalkan';
                const ended = isSessionEnded(session, now);
                const effectiveStatus = getEffectiveSessionStatus(session, now);
                const isOpen = effectiveStatus === 'dibuka';
                const disabled =
                  alreadyCheckedIn
                  || isCancelled
                  || !isOpen
                  || submittingSessionId !== null
                  || resultModal !== null
                  || missingLaboratory;

                const buttonLabel = alreadyCheckedIn
                  ? 'Sudah Presensi'
                  : isCancelled
                    ? 'Presensi Dibatalkan'
                    : isOpen
                      ? 'Presensi Lokasi'
                      : session.status === 'dibuka' && ended
                        ? 'Sudah melewati jam presensi'
                        : effectiveStatus === 'terjadwal'
                          ? 'Belum Dibuka'
                          : 'Sesi Ditutup';

                return (
                  <View key={session.id} style={styles.sessionCard}>
                    <View style={styles.sessionTop}>
                      <View style={styles.sessionIcon}>
                        <Ionicons name="location-outline" size={19} color={colors.primaryDark} />
                      </View>
                      <View style={styles.sessionCopy}>
                        <Text style={styles.sessionTitle} numberOfLines={2}>
                          {session.practicumName}
                        </Text>
                        <Text style={styles.sessionMeta}>
                          Kelas {session.className} · {laboratory?.name ?? 'Lab belum tersedia'}
                        </Text>
                      </View>
                      <StatusBadge status={effectiveStatus} />
                    </View>

                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>
                        {formatDateLong(session.startsAt)} · {formatTimeRange(session.startsAt, session.endsAt)}
                      </Text>
                      <Text style={styles.metaText}>
                        Radius {laboratory ? `${laboratory.radius} m` : '—'}
                      </Text>
                    </View>

                    {laboratoryUnavailable ? (
                      <Text style={styles.actionHint}>{laboratoryUnavailable}</Text>
                    ) : null}

                    {attendance ? (
                      <View style={[styles.checkedInBanner, isCancelled && styles.cancelledBanner]}>
                        <Ionicons
                          name={isCancelled ? 'close-circle' : 'checkmark-circle'}
                          size={15}
                          color={isCancelled ? colors.warning : colors.success}
                        />
                        <Text style={[styles.checkedInText, isCancelled && styles.cancelledText]}>
                          {isCancelled
                            ? 'Presensi sebelumnya dibatalkan oleh asisten.'
                            : `Presensi tercatat${attendance.attendedAt
                              ? ` pukul ${formatTime(attendance.attendedAt)} WIB`
                              : ''}`}
                        </Text>
                      </View>
                    ) : null}
                    {attendance ? <AttendanceLocationDetails attendance={attendance} /> : null}

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${buttonLabel} untuk ${session.practicumName}`}
                      disabled={disabled}
                      onPress={() => setSelectedSession(session)}
                      style={({ pressed }) => [
                        styles.actionButton,
                        disabled && styles.actionButtonDisabled,
                        pressed && !disabled && styles.actionButtonPressed,
                      ]}
                    >
                      <Ionicons
                        name={isCancelled
                          ? 'close-circle'
                          : alreadyCheckedIn
                            ? 'checkmark-circle'
                            : 'navigate'}
                        size={16}
                        color={disabled ? colors.inkMuted : colors.textOnPrimary}
                      />
                      <Text
                        style={[
                          styles.actionButtonText,
                          disabled && styles.actionButtonTextDisabled,
                        ]}
                      >
                        {submittingSessionId === session.id ? 'Memproses lokasi...' : buttonLabel}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
          </ScrollView>
        </Animated.View>
      </View>

      <BottomNav />

      <ConfirmationModal
        visible={selectedSession !== null}
        title="Konfirmasi presensi lokasi"
        message={`Presensi manual berbasis GPS untuk ${selectedSession?.practicumName ?? 'praktikum'} sebagai ${currentUser?.name ?? 'akun ini'}?`}
        confirmLabel="Presensi"
        onCancel={() => setSelectedSession(null)}
        onConfirm={() => void handleConfirmCheckIn()}
      />
      <ConfirmationModal
        visible={resultModal !== null}
        tone={resultModal?.tone ?? 'default'}
        title={resultModal?.title ?? ''}
        message={resultModal?.message ?? ''}
        confirmLabel={resultModal?.tone === 'success' ? 'OK' : 'Tutup'}
        hideCancel
        onCancel={() => setResultModal(null)}
        onConfirm={() => setResultModal(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  webFallbackPage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  webFallbackCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  webFallbackTitle: {
    color: colors.primaryDeep,
    fontFamily: fonts.heading,
    fontSize: 20,
    textAlign: 'center',
  },
  webFallbackCopy: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  webFallbackButton: {
    minHeight: 46,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webFallbackButtonText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  mainArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#191015',
  },
  scannerStage: {
    flex: 1,
    backgroundColor: '#191015',
    overflow: 'hidden',
    position: 'relative',
  },
  scannerOverlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: 'rgba(25, 16, 21, 0.36)',
  },
  scannerTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  scannerBackBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(25, 16, 21, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerBackBtnPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.94 }],
  },
  scannerTopSpacer: {
    width: 38,
  },
  scannerTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(25, 16, 21, 0.65)',
  },
  scannerTitleText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  reticleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  reticleBox: {
    width: 232,
    height: 232,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cornerFocus: {
    borderColor: colors.textOnPrimary,
  },
  focusRing: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    backgroundColor: 'rgba(232, 64, 122, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(25, 16, 21, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  zoomStepBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPercentPill: {
    minWidth: 52,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPresetBtnActive: {
    backgroundColor: colors.primary,
  },
  zoomBtnPressed: {
    opacity: 0.75,
  },
  zoomPresetTextActive: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  scanLine: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: 2.5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
    elevation: 4,
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: colors.primary,
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 14,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 14,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 14,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 14,
  },
  scannerPrompt: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  cameraIconCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerPromptTitle: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  scannerPromptText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  cameraBtn: {
    marginTop: 4,
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  cameraBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.96 }],
  },
  cameraBtnText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  scannerBottomWrap: {
    alignItems: 'center',
    gap: 8,
  },
  scannerBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  scrollCue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scrollCueText: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  scannerStatusPill: {
    flexShrink: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(25, 16, 21, 0.7)',
  },
  scannerStatusText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  rescanPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  rescanPillPressed: {
    backgroundColor: colors.primaryDark,
  },
  rescanText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  manualSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    shadowColor: '#191015',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 12,
  },
  sheetDragArea: {
    paddingHorizontal: spacing.xxl,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
    backgroundColor: colors.surface,
  },
  sheetGrabber: {
    width: 38,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.16)',
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetToggleBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    flex: 1,
  },
  sheetScrollContent: {
    paddingHorizontal: spacing.xxl,
    paddingTop: 4,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  sheetHeaderCopy: { flex: 1, gap: 2 },
  sectionTitle: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 17,
    letterSpacing: -0.2,
  },
  sectionSubtitle: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningBg,
  },
  modeText: {
    flex: 1,
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 16,
  },
  feedback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
  },
  feedbackSuccess: { backgroundColor: colors.successBg },
  feedbackError: { backgroundColor: colors.dangerBg },
  feedbackText: { flex: 1, fontFamily: fonts.semiBold, fontSize: 12.5, lineHeight: 18 },
  feedbackTextSuccess: { color: colors.success },
  feedbackTextError: { color: colors.danger },
  list: { gap: spacing.md },
  sessionCard: {
    padding: spacing.lg,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
    gap: spacing.sm,
  },
  sessionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  sessionIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionCopy: { flex: 1, gap: 2 },
  sessionTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  sessionMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  metaText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  checkedInBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.successBg,
  },
  cancelledBanner: { backgroundColor: colors.warningBg },
  checkedInText: { flex: 1, color: colors.success, fontFamily: fonts.semiBold, fontSize: 12 },
  cancelledText: { color: colors.warning },
  actionButton: {
    marginTop: 4,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  actionButtonPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.97 }],
  },
  actionButtonDisabled: {
    backgroundColor: 'rgba(43, 18, 32, 0.08)',
  },
  actionButtonText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  actionButtonTextDisabled: { color: colors.inkMuted },
  actionHint: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  stateCard: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    borderRadius: 22,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stateTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  stateText: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  retryText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  retryTextPressed: { color: colors.textOnPrimary },
});
