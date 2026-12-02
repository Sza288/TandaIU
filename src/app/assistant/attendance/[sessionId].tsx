import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthSession } from '../../../features/auth/AuthSessionContext';
import {
  createMockScheduleRosterSubscription,
  isAsprakAuthorizedForSession,
  resolveAttendanceRosterSubscription,
} from '../../../features/assistant/attendanceMonitoring';
import { selectSessionFineSummary } from '../../../features/assistant/fineDetail';
import FineDetailPanel from '../../../features/assistant/FineDetailPanel';
import SessionAttendanceMonitor from '../../../features/assistant/SessionAttendanceMonitor';
import AttendanceSummary from '../../../components/AttendanceSummary';
import ConfirmationModal from '../../../components/ConfirmationModal';
import ScreenHeader from '../../../components/ScreenHeader';
import StatusBadge from '../../../components/StatusBadge';
import { useAttendanceMonitoring } from '../../../hooks/useAttendanceMonitoring';
import {
  attendanceServiceMode,
  cancelAttendance,
  subscribeToSession,
  type AttendanceRecord,
} from '../../../services/attendanceService';
import { subscribeToScheduleRoster } from '../../../services/enrollmentService';
import { closeSession, openSession } from '../../../services/sessionControlService';
import { colors, fonts, radius, shadows, spacing } from '../../../theme';
import type { Fine } from '../../../features/payment/payment.types';
import type { PracticumSession } from '../../../types';
import { formatDateLong, formatTimeRange } from '../../../utils/format';

type PendingAction = 'open' | 'close';

const rosterSubscription = resolveAttendanceRosterSubscription(attendanceServiceMode, {
  firestoreSubscription: subscribeToScheduleRoster,
  mockSubscription: createMockScheduleRosterSubscription(),
});

type Feedback = {
  tone: 'success' | 'error';
  message: string;
};

export default function AssistantAttendanceDetailScreen() {
  const params = useLocalSearchParams<{ sessionId?: string | string[] }>();
  const sessionId = Array.isArray(params.sessionId) ? params.sessionId[0] : params.sessionId;
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;

  const [session, setSession] = useState<PracticumSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [cancelRecord, setCancelRecord] = useState<AttendanceRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingAttendanceId, setCancellingAttendanceId] = useState<string | null>(null);
  const [sessionFines, setSessionFines] = useState<Fine[]>([]);
  const [finesLoading, setFinesLoading] = useState(false);
  const [finesError, setFinesError] = useState<string | null>(null);
  const canManageAttendance = isAsprakAuthorizedForSession(profile, session);
  const monitoring = useAttendanceMonitoring({
    sessionId: session?.id ?? sessionId ?? null,
    classId: session?.classId ?? '',
    scheduleId: session?.scheduleId ?? null,
    subscribeToRoster: rosterSubscription,
  });

  const finePreview = useMemo(
    () => selectSessionFineSummary(sessionFines),
    [sessionFines],
  );
  const fineParticipant = finePreview
    ? monitoring.items.find((item) => item.praktikanId === finePreview.uid)
    : undefined;

  useEffect(() => {
    if (!sessionId) return;

    let active = true;

    const unsubscribe = subscribeToSession(
      sessionId,
      (record) => {
        if (!active) return;
        setSession(record);
        setLoading(false);
      },
      (message) => {
        if (!active) return;
        setError(message);
        setLoading(false);
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [sessionId, reloadKey]);

  // S4-UI-18: baca dokumen `fines` sesi ini secara read-only (tanpa koleksi `payments`).
  useEffect(() => {
    if (attendanceServiceMode !== 'firestore' || !sessionId) return undefined;

    let active = true;
    let unsub: (() => void) | null = null;

    void import('../../../services/paymentService')
      .then(({ subscribeToSessionFines }) => {
        if (!active) return;
        setSessionFines([]);
        setFinesLoading(true);
        setFinesError(null);
        unsub = subscribeToSessionFines(
          sessionId,
          (fines) => {
            if (!active) return;
            setSessionFines(fines);
            setFinesLoading(false);
            setFinesError(null);
          },
          (message) => {
            if (!active) return;
            setSessionFines([]);
            setFinesLoading(false);
            setFinesError(message);
          },
        );
      })
      .catch((importError: unknown) => {
        if (!active) return;
        setSessionFines([]);
        setFinesLoading(false);
        setFinesError(
          importError instanceof Error
            ? importError.message
            : 'Detail tagihan tidak dapat dimuat.',
        );
      });

    return () => {
      active = false;
      unsub?.();
    };
  }, [sessionId, reloadKey]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/assistant/attendance' as Href);
  };

  const handleConfirm = async () => {
    if (!session || !pendingAction || submitting) return;
    const action = pendingAction;
    setPendingAction(null);
    setSubmitting(true);

    const result = action === 'open'
      ? await openSession(session.id)
      : await closeSession(session.id);

    setSubmitting(false);
    setFeedback({
      tone: result.ok ? 'success' : 'error',
      message: result.ok
        ? action === 'open'
          ? 'Sesi berhasil dibuka. Praktikan sekarang dapat melakukan presensi.'
          : 'Sesi berhasil ditutup. Presensi baru tidak dapat dilakukan.'
        : result.reason ?? 'Tindakan tidak berhasil. Silakan coba lagi.',
    });
  };

  const handleConfirmCancel = async () => {
    if (!session || !cancelRecord || submitting || cancellingAttendanceId || !canManageAttendance) {
      return;
    }
    const record = cancelRecord;
    setCancelRecord(null);
    setSubmitting(true);
    setCancellingAttendanceId(record.id);
    try {
      const result = await cancelAttendance(session.id, record.id, cancelReason);
      setCancelReason('');
      setFeedback({
        tone: result.ok ? 'success' : 'error',
        message: result.ok
          ? `Presensi ${record.praktikanName} dibatalkan.`
          : result.reason ?? 'Pembatalan presensi tidak berhasil.',
      });
    } finally {
      setCancellingAttendanceId(null);
      setSubmitting(false);
    }
  };

  const actionLabel = session?.status === 'terjadwal'
    ? 'Buka Sesi'
    : session?.status === 'dibuka'
      ? 'Tutup Sesi'
      : 'Sesi Ditutup';
  const actionDisabled = !session || session.status === 'ditutup' || submitting;
  const hints = session?.status === 'terjadwal'
    ? 'Sesi masih terjadwal. Buka sesi saat praktikum dimulai.'
    : session?.status === 'dibuka'
      ? 'Tutup sesi setelah praktikum selesai agar presensi tidak lagi diterima.'
      : 'Sesi sudah ditutup. Status ini tidak dapat dibuka kembali.';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader eyebrow="Asisten" title="Kelola Presensi" onBack={handleBack} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {attendanceServiceMode === 'mock' ? (
          <View style={styles.modeBanner}>
            <Ionicons name="flask-outline" size={16} color={colors.warning} />
            <Text style={styles.modeText}>
              Mode demo lokal aktif. Isi `.env` Firebase agar status sesi dan rekap tersinkron
              realtime.
            </Text>
          </View>
        ) : null}

        {!sessionId ? (
          <View style={styles.stateCard}>
            <Ionicons name="calendar-clear-outline" size={32} color={colors.textSecondary} />
            <Text style={styles.stateTitle}>Sesi belum dipilih</Text>
            <Text style={styles.stateText}>
              Buka halaman presensi dari daftar sesi untuk memilih sesi praktikum.
            </Text>
          </View>
        ) : loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>Memuat sesi...</Text>
          </View>
        ) : error ? (
          <View style={styles.stateCard}>
            <Ionicons name="cloud-offline-outline" size={32} color={colors.danger} />
            <Text style={styles.stateTitle}>Sesi tidak dapat dimuat</Text>
            <Text style={styles.stateText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang sesi"
              onPress={() => {
                setLoading(true);
                setError(null);
                setReloadKey((value) => value + 1);
              }}
              style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            >
              <Text style={styles.retryText}>Coba Lagi</Text>
            </Pressable>
          </View>
        ) : !session ? (
          <View style={styles.stateCard}>
            <Ionicons name="calendar-clear-outline" size={32} color={colors.textSecondary} />
            <Text style={styles.stateTitle}>Sesi tidak ditemukan</Text>
            <Text style={styles.stateText}>
              Sesi ini mungkin sudah dihapus. Kembali dan pilih sesi lain.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.sessionCard}>
              <View style={styles.sessionTop}>
                <View style={styles.sessionCopy}>
                  <Text style={styles.eyebrow}>SESI PRAKTIKUM</Text>
                  <Text style={styles.sessionTitle}>{session.practicumName}</Text>
                  <Text style={styles.sessionMeta}>
                    Kelas {session.className} · {formatDateLong(session.startsAt)}
                  </Text>
                  <Text style={styles.sessionMeta}>
                    {formatTimeRange(session.startsAt, session.endsAt)}
                  </Text>
                </View>
                <StatusBadge status={session.status} />
              </View>

              <View style={styles.divider} />

              {feedback ? (
                <View
                  style={[
                    styles.feedback,
                    feedback.tone === 'error' ? styles.feedbackError : styles.feedbackSuccess,
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <Ionicons
                    name={feedback.tone === 'success' ? 'checkmark-circle' : 'alert-circle'}
                    size={17}
                    color={feedback.tone === 'success' ? colors.success : colors.danger}
                  />
                  <Text
                    style={[
                      styles.feedbackText,
                      feedback.tone === 'error' ? styles.feedbackTextError : styles.feedbackTextSuccess,
                    ]}
                  >
                    {feedback.message}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.actionHint}>{hints}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={actionLabel}
                disabled={actionDisabled}
                onPress={() =>
                  setPendingAction(session.status === 'terjadwal' ? 'open' : 'close')
                }
                style={({ pressed }) => [
                  styles.actionButton,
                  session.status === 'dibuka' && styles.actionButtonDanger,
                  actionDisabled && styles.actionButtonDisabled,
                  pressed && !actionDisabled && styles.pressed,
                ]}
              >
                <Ionicons
                  name={
                    session.status === 'terjadwal'
                      ? 'lock-open-outline'
                      : session.status === 'dibuka'
                        ? 'lock-closed-outline'
                        : 'lock-closed'
                  }
                  size={20}
                  color={actionDisabled ? colors.textMuted : colors.textOnPrimary}
                />
                <Text
                  style={[
                    styles.actionButtonText,
                    actionDisabled && styles.actionButtonTextDisabled,
                  ]}
                >
                  {submitting ? 'Memproses...' : actionLabel}
                </Text>
              </Pressable>
            </View>

            <SessionAttendanceMonitor
              items={monitoring.items}
              stats={monitoring.stats}
              roster={monitoring.roster}
              loading={monitoring.loading}
              error={monitoring.error}
              canManageAttendance={canManageAttendance}
              cancellingAttendanceId={cancellingAttendanceId}
              onRetry={monitoring.retry}
              onRequestCancel={canManageAttendance
                ? (record) => {
                  setCancelRecord(record);
                  setCancelReason('');
                }
                : undefined}
            />

            <FineDetailPanel
              sessionId={session.id}
              sessionLabel={`Kelas ${session.className} · ${session.practicumName}`}
              participantName={fineParticipant?.praktikanName ?? finePreview?.uid ?? ''}
              fine={finePreview}
              lateStatus={fineParticipant?.attendance?.lateStatus}
              graceDeadlineAt={fineParticipant?.attendance?.graceDeadlineAt}
              loading={finesLoading}
              error={finesError}
            />

            <AttendanceSummary
              sessionId={session.id}
              sessionStartsAt={session.startsAt}
              title="Rekap Presensi Realtime"
              emptyMessage="Belum ada praktikan yang presensi. Rekap akan diperbarui otomatis saat presensi masuk."
              onCancelAttendance={canManageAttendance
                ? (record, reason) => {
                  setCancelRecord(record);
                  setCancelReason(reason);
                }
                : undefined}
            />
          </>
        )}
      </ScrollView>

      <ConfirmationModal
        visible={pendingAction !== null}
        title={pendingAction === 'open' ? 'Buka sesi praktikum?' : 'Tutup sesi praktikum?'}
        message={
          pendingAction === 'open'
            ? 'Praktikan dapat melakukan presensi setelah sesi dibuka.'
            : 'Praktikan tidak dapat melakukan presensi setelah sesi ditutup.'
        }
        confirmLabel={pendingAction === 'open' ? 'Buka Sesi' : 'Tutup Sesi'}
        destructive={pendingAction === 'close'}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirm()}
      />
      <ConfirmationModal
        visible={cancelRecord !== null}
        title="Batalkan presensi praktikan?"
        message={
          cancelRecord
            ? `Presensi ${cancelRecord.praktikanName} akan diubah menjadi dibatalkan dan tidak dihitung hadir (dampak pada tagihan denda menunggu keputusan K-01).`
            : 'Presensi akan dibatalkan.'
        }
        confirmLabel="Batalkan Presensi"
        destructive
        onCancel={() => {
          setCancelRecord(null);
          setCancelReason('');
        }}
        onConfirm={() => void handleConfirmCancel()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warningBg,
    backgroundColor: colors.warningBg,
  },
  modeText: {
    flex: 1,
    color: colors.warning,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 16,
  },
  sessionCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  sessionTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sessionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  eyebrow: {
    color: colors.primary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1,
  },
  sessionTitle: {
    color: colors.text,
    fontFamily: fonts.heading,
    fontSize: 18,
    lineHeight: 24,
  },
  sessionMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  feedback: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  feedbackSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },
  feedbackError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  feedbackText: {
    flex: 1,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  feedbackTextSuccess: {
    color: colors.success,
  },
  feedbackTextError: {
    color: colors.danger,
  },
  actionHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  actionButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.primaryDark,
  },
  actionButtonDanger: {
    backgroundColor: colors.danger,
  },
  actionButtonDisabled: {
    backgroundColor: colors.neutralBg,
    borderWidth: 1,
    borderColor: colors.neutralBorder,
  },
  actionButtonText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  actionButtonTextDisabled: {
    color: colors.neutral,
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  stateText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 36,
    marginTop: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  retryText: {
    color: colors.primaryDark,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.85,
  },
});