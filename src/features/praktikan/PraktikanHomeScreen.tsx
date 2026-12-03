import { Ionicons } from '@expo/vector-icons';
import { router, Stack, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomNav from '../../components/BottomNav';
import DashboardHeroCard from '../../components/DashboardHeroCard';
import { usePraktikanAttendance } from '../../hooks/useAttendanceRecords';
import { useEnrollments } from '../../hooks/useEnrollments';
import { useFines } from '../../hooks/useFines';
import {
  useMyPraktikanEnrollment,
  useMyStudentDirectory,
} from '../../hooks/usePraktikanEnrollment';
import { useSessions } from '../../hooks/useSessions';
import { submitPraktikanEnrollment } from '../../services/praktikanEnrollmentService';
import { useAuthSession } from '../auth/AuthSessionContext';
import OptionPicker from '../crud/OptionPicker';
import { PAYMENT_ROUTES } from '../payment/paymentRoutes';
import { colors, fonts, radius, spacing } from '../../theme';
import { PracticumSession } from '../../types';
import { formatDateLong, formatTimeRange, getInitials } from '../../utils/format';
import { isSessionEnded } from '../../utils/session';
import { getAuthenticatedPraktikanIdentity } from './authenticatedIdentity';
import { deriveOpenSessions } from './praktikan.utils';
import NotificationStatusBanner from '../notification/NotificationStatusBanner';

type OverviewTab = 'open' | 'upcoming';

export default function PraktikanHomeScreen() {
  const [overviewTab, setOverviewTab] = useState<OverviewTab>('open');
  const [notifSheetOpen, setNotifSheetOpen] = useState(false);
  const [notifSheet] = useState(() => {
    const translateY = new Animated.Value(0);
    const close = () => {
      setNotifSheetOpen(false);
      translateY.setValue(0);
    };
    const open = () => {
      translateY.setValue(0);
      setNotifSheetOpen(true);
    };
    const panResponder = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_evt, gesture) => {
        if (gesture.dy > 0) {
          translateY.setValue(gesture.dy);
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dy > 64 || gesture.vy > 0.35) {
          Animated.timing(translateY, {
            toValue: 420,
            duration: 180,
            useNativeDriver: true,
          }).start(() => {
            close();
          });
          return;
        }
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          tension: 80,
          friction: 11,
        }).start();
      },
    });
    return { translateY, panResponder, open, close };
  });
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const activePraktikan = getAuthenticatedPraktikanIdentity(profile);
  const activePraktikanId = profile?.role === 'praktikan' ? profile.uid : null;
  const sessionResult = useSessions();
  const enrollmentResult = useEnrollments(
    activePraktikanId ? { praktikanId: activePraktikanId } : undefined,
  );
  const attendanceResult = usePraktikanAttendance(activePraktikanId);
  const myEnrollmentResult = useMyPraktikanEnrollment(activePraktikanId);
  const myDirectoryResult = useMyStudentDirectory(activePraktikanId);
  const finesResult = useFines();
  const [enrollmentSemester, setEnrollmentSemester] = useState<number | null>(null);
  const [semesterPickerVisible, setSemesterPickerVisible] = useState(false);
  const [enrollmentSubmitting, setEnrollmentSubmitting] = useState(false);
  const [enrollmentSubmitError, setEnrollmentSubmitError] = useState<string | null>(null);
  const activeFinesCount = useMemo(
    () =>
      finesResult.data.filter(
        (fine) => fine.status === 'unpaid' || fine.status === 'pending' || fine.status === 'failed',
      ).length,
    [finesResult.data],
  );
  const enrolledClassIds = useMemo(
    () => new Set(enrollmentResult.data.map((enrollment) => enrollment.classId)),
    [enrollmentResult.data],
  );
  const enrolledSessions = useMemo(
    () => sessionResult.data.filter(
      (session) => session.classId && enrolledClassIds.has(session.classId),
    ),
    [enrolledClassIds, sessionResult.data],
  );
  const enrolledSessionIds = useMemo(
    () => new Set(enrolledSessions.map((session) => session.id)),
    [enrolledSessions],
  );
  const now = useNow(1_000);
  const openSessions = deriveOpenSessions(
    enrolledSessions,
    attendanceResult.data,
    activePraktikanId,
    enrolledSessionIds,
  ).filter((session) => !isSessionEnded(session, now));
  const upcomingSessions = useMemo(
    () => enrolledSessions
      .filter((session) => session.status === 'terjadwal' && !isSessionEnded(session, now))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
      .slice(0, 5),
    [enrolledSessions, now],
  );
  const enrollmentLoading = enrollmentResult.loading || sessionResult.loading;
  const enrollmentError = enrollmentResult.error ?? sessionResult.error ?? attendanceResult.error;
  const hasEnrollment = enrollmentResult.data.length > 0;

  const recentAttendances = useMemo(() => {
    const sessionById = new Map(sessionResult.data.map((item) => [item.id, item]));
    return [...attendanceResult.data]
      .filter((item) => item.status !== 'dibatalkan')
      .sort((a, b) => Date.parse(b.attendedAt) - Date.parse(a.attendedAt))
      .slice(0, 5)
      .map((item) => ({
        attendance: item,
        session: sessionById.get(item.sessionId),
      }));
  }, [attendanceResult.data, sessionResult.data]);

  useEffect(() => {
    console.log('[DBG-PRESENSI] PraktikanHomeScreen MOUNT');
    return () => console.log('[DBG-PRESENSI] PraktikanHomeScreen UNMOUNT');
  }, []);

  const handleOpenSchedule = () => router.replace('/schedule/schedules' as Href);
  const handleOpenSessions = () => router.push('/schedule');
  const handleOpenPermit = () => router.push('/praktikan/permit');
  const handleOpenReview = () => router.push('/praktikan/review');
  const handleOpenMaps = () => router.push('/maps');
  const handleOpenFines = () => router.push(PAYMENT_ROUTES.fineList as Href);
  const handleOpenSession = (sessionId: string) => {
    router.push({ pathname: '/schedule/[id]', params: { id: sessionId } });
  };
  const handleOpenPresensi = (sessionId: string) => {
    console.log('[DBG-PRESENSI] PraktikanHomeScreen handleOpenPresensi -> /schedule/[id]', { sessionId });
    handleOpenSession(sessionId);
  };

  const retryEnrollmentStatus = () => {
    myEnrollmentResult.retry();
    myDirectoryResult.retry();
  };

  const myEnrollment = myEnrollmentResult.data;
  const directoryStudent = myDirectoryResult.data;
  const enrollmentStatusLoading = myEnrollmentResult.loading || myDirectoryResult.loading;
  const enrollmentStatusError = myEnrollmentResult.error ?? myDirectoryResult.error;
  const enrollmentStatusResolved = !enrollmentStatusLoading && !enrollmentStatusError;
  const directoryVerified = Boolean(directoryStudent);
  const manualEnrollmentAccepted = myEnrollment?.status === 'accepted';
  const needsEnrollment = Boolean(activePraktikanId)
    && enrollmentStatusResolved
    && !directoryVerified
    && !myEnrollment;
  const canResubmitEnrollment = !directoryVerified && myEnrollment?.status === 'rejected';
  const showEnrollmentForm = needsEnrollment || canResubmitEnrollment;
  const showEnrollmentCard = Boolean(activePraktikanId)
    && !myDirectoryResult.loading
    && !directoryVerified
    && (needsEnrollment || canResubmitEnrollment || Boolean(enrollmentStatusError));
  const enrollmentSemesterValue = enrollmentSemester ?? (canResubmitEnrollment ? myEnrollment?.semester ?? null : null);
  const enrollmentBadgeStatus = myEnrollment?.status ?? null;
  const enrollmentIcon = enrollmentBadgeStatus === 'accepted'
    ? 'checkmark-circle-outline'
    : enrollmentBadgeStatus === 'rejected'
      ? 'close-circle-outline'
      : 'hourglass-outline';
  const enrollmentStatusLabel = !enrollmentBadgeStatus
    ? 'Belum terdaftar'
    : enrollmentBadgeStatus === 'accepted'
      ? 'Disetujui'
      : enrollmentBadgeStatus === 'rejected'
        ? 'Ditolak'
        : 'Menunggu';
  const enrollmentDescription = enrollmentStatusLoading
    ? 'Memeriksa status pendaftaran praktikan...'
    : enrollmentStatusError
      ? `Gagal memuat status pendaftaran. ${enrollmentStatusError}`
      : !myEnrollment
        ? 'Kamu belum terdaftar. Pilih semester lalu kirim pendaftaran untuk disetujui aslab.'
        : myEnrollment.status === 'accepted'
          ? `Pendaftaran semester ${myEnrollment.semester} disetujui. Menunggu distribusi kelas oleh aslab.`
          : myEnrollment.status === 'rejected'
            ? `Pendaftaran semester ${myEnrollment.semester} ditolak.${myEnrollment.rejectionReason ? ` ${myEnrollment.rejectionReason}` : ' Silakan kirim ulang.'}`
            : `Pendaftaran semester ${myEnrollment.semester} menunggu persetujuan aslab.`;
  const notificationCount = openSessions.length + (myEnrollment ? 1 : 0);
  const semesterOptions = Array.from({ length: 8 }, (_, index) => {
    const value = index + 1;
    return {
      label: `Semester ${value}`,
      description: value % 2 === 1 ? 'Ganjil' : 'Genap',
      value: String(value),
    };
  });

  const handleSubmitEnrollment = async () => {
    if (!profile || profile.role !== 'praktikan') {
      return;
    }
    if (!enrollmentSemesterValue) {
      setEnrollmentSubmitError('Pilih semester praktikan terlebih dahulu.');
      return;
    }
    setEnrollmentSubmitting(true);
    setEnrollmentSubmitError(null);
    try {
      await submitPraktikanEnrollment({
        uid: profile.uid,
        name: profile.name,
        email: profile.email,
        studentCode: profile.studentCode ?? activePraktikan?.studentCode ?? '',
        semester: enrollmentSemesterValue,
      });
    } catch (error) {
      setEnrollmentSubmitError(
        error instanceof Error ? error.message : 'Pendaftaran gagal dikirim. Coba lagi.',
      );
    } finally {
      setEnrollmentSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka profil"
            onPress={() => router.replace('/profile' as Href)}
            style={({ pressed }) => [styles.avatar, pressed && styles.avatarPressed]}
          >
            {({ pressed }) => (
              <Text style={[styles.avatarText, pressed && styles.avatarTextPressed]}>
                {activePraktikan ? getInitials(activePraktikan.name) : 'PR'}
              </Text>
            )}
          </Pressable>
          <View style={styles.topCopy}>
            <Text style={styles.greeting} numberOfLines={1}>
              Halo, {activePraktikan?.name ?? 'Praktikan'}
            </Text>
            {activePraktikan?.studentCode ? (
              <Text style={styles.subGreeting}>{activePraktikan.studentCode}</Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka riwayat notifikasi"
            onPress={notifSheet.open}
            style={({ pressed }) => [styles.bellButton, pressed && styles.bellButtonPressed]}
          >
            {({ pressed }) => (
              <>
                <Ionicons
                  name="notifications-outline"
                  size={20}
                  color={pressed ? colors.textOnPrimary : colors.primaryDark}
                />
                {notificationCount > 0 ? (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>
                      {notificationCount > 9 ? '9+' : String(notificationCount)}
                    </Text>
                  </View>
                ) : null}
              </>
            )}
          </Pressable>
        </View>

        <NotificationStatusBanner />

        {!activePraktikan ? (
          <View style={styles.groupedCard}>
            <View style={styles.emptyCardBody}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="person-outline" size={22} color={colors.primaryDark} />
              </View>
              <Text style={styles.emptyTitle}>Profil praktikan belum tersedia</Text>
              <Text style={styles.emptyDescription}>
                Data profil akun belum tersedia. Coba muat ulang sesi atau masuk kembali.
              </Text>
            </View>
          </View>
        ) : null}

        {activePraktikan ? (
          <>
            {showEnrollmentCard ? (
              <View style={styles.enrollmentCard}>
                <View style={styles.enrollmentHeader}>
                  <View style={styles.enrollmentIconCircle}>
                    <Ionicons
                      name={enrollmentIcon}
                      size={20}
                      color={enrollmentBadgeStatus === 'rejected' ? colors.danger : colors.primaryDark}
                    />
                  </View>
                  <View style={styles.enrollmentCopy}>
                    <Text style={styles.enrollmentTitle}>Pendaftaran praktikan</Text>
                    <Text style={styles.enrollmentDescription}>{enrollmentDescription}</Text>
                  </View>
                  {enrollmentBadgeStatus ? (
                    <View style={[
                      styles.enrollmentBadge,
                      enrollmentBadgeStatus === 'accepted' && styles.enrollmentBadgeAccepted,
                      enrollmentBadgeStatus === 'rejected' && styles.enrollmentBadgeRejected,
                    ]}>
                      <Text style={[
                        styles.enrollmentBadgeText,
                        enrollmentBadgeStatus === 'accepted' && styles.enrollmentBadgeTextAccepted,
                        enrollmentBadgeStatus === 'rejected' && styles.enrollmentBadgeTextRejected,
                      ]}>
                        {enrollmentStatusLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {enrollmentStatusError ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Muat ulang status pendaftaran"
                    onPress={retryEnrollmentStatus}
                    style={({ pressed }) => [
                      styles.enrollmentSelect,
                      pressed && styles.enrollmentSelectPressed,
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={18} color={colors.primaryDark} />
                    <Text style={styles.enrollmentSelectText}>Muat ulang status</Text>
                  </Pressable>
                ) : null}

                {showEnrollmentForm ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Pilih semester pendaftaran"
                      disabled={enrollmentSubmitting}
                      onPress={() => setSemesterPickerVisible(true)}
                      style={({ pressed }) => [
                        styles.enrollmentSelect,
                        pressed && styles.enrollmentSelectPressed,
                      ]}
                    >
                      <Ionicons name="school-outline" size={18} color={colors.inkMuted} />
                      <Text style={[
                        styles.enrollmentSelectText,
                        !enrollmentSemesterValue && styles.enrollmentSelectPlaceholder,
                      ]}>
                        {enrollmentSemesterValue
                          ? `Semester ${enrollmentSemesterValue}`
                          : 'Pilih semester praktikan'}
                      </Text>
                      <Ionicons name="chevron-down" size={18} color={colors.inkMuted} />
                    </Pressable>
                    {enrollmentSubmitError ? (
                      <Text style={styles.enrollmentError}>{enrollmentSubmitError}</Text>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Kirim pendaftaran praktikan"
                      disabled={enrollmentSubmitting}
                      onPress={handleSubmitEnrollment}
                      style={({ pressed }) => [
                        styles.enrollmentSubmit,
                        pressed && styles.enrollmentSubmitPressed,
                        enrollmentSubmitting && styles.enrollmentSubmitDisabled,
                      ]}
                    >
                      {enrollmentSubmitting ? (
                        <ActivityIndicator color={colors.textOnPrimary} size="small" />
                      ) : (
                        <Text style={styles.enrollmentSubmitText}>Kirim pendaftaran</Text>
                      )}
                    </Pressable>
                  </>
                ) : null}
              </View>
            ) : null}

            <View style={styles.iconStripRow}>
              <QuickIcon icon="layers-outline" label="Sesi" onPress={handleOpenSessions} />
              <QuickIcon icon="document-text-outline" label="Izin" onPress={handleOpenPermit} />
              <QuickIcon icon="chatbubble-ellipses-outline" label="Ulasan" onPress={handleOpenReview} />
              <QuickIcon icon="map-outline" label="Maps" onPress={handleOpenMaps} />
              <QuickIcon
                icon="receipt-outline"
                label="Tagihan"
                badgeCount={activeFinesCount}
                onPress={handleOpenFines}
              />
            </View>

            <DashboardHeroCard
              eyebrow="Kehadiran tercatat"
              primaryValue={String(attendanceResult.data.length)}
              unit="hadir"
              icon="checkmark-done-outline"
              stats={[
                { label: 'Kelas', value: String(enrollmentResult.data.length), icon: 'school-outline' },
                { label: 'Total sesi', value: String(enrolledSessions.length), icon: 'layers-outline' },
                { label: 'Terbuka', value: String(openSessions.length), icon: 'time-outline' },
              ]}
            />

            <View style={styles.overviewSection}>
              <View style={styles.folderTabRow}>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: overviewTab === 'open' }}
                  onPress={() => setOverviewTab('open')}
                  style={({ pressed }) => [
                    styles.folderTab,
                    overviewTab === 'open' && styles.folderTabActive,
                    pressed && overviewTab !== 'open' && styles.folderTabPressed,
                  ]}
                >
                  <View style={styles.folderTabLabelRow}>
                    <Text
                      style={[
                        styles.folderTabText,
                        overviewTab === 'open' && styles.folderTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Perlu presensi
                    </Text>
                    <View style={[
                      styles.folderCountPill,
                      overviewTab === 'open' && styles.folderCountPillActive,
                    ]}>
                      <Text style={[
                        styles.folderCountText,
                        overviewTab === 'open' && styles.folderCountTextActive,
                      ]}>
                        {openSessions.length}
                      </Text>
                    </View>
                  </View>
                  {overviewTab === 'open' ? <View style={styles.folderIndicator} /> : null}
                </Pressable>

                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: overviewTab === 'upcoming' }}
                  onPress={() => setOverviewTab('upcoming')}
                  style={({ pressed }) => [
                    styles.folderTab,
                    overviewTab === 'upcoming' && styles.folderTabActive,
                    pressed && overviewTab !== 'upcoming' && styles.folderTabPressed,
                  ]}
                >
                  <View style={styles.folderTabLabelRow}>
                    <Text
                      style={[
                        styles.folderTabText,
                        overviewTab === 'upcoming' && styles.folderTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Mendatang
                    </Text>
                    <View style={[
                      styles.folderCountPill,
                      overviewTab === 'upcoming' && styles.folderCountPillActive,
                    ]}>
                      <Text style={[
                        styles.folderCountText,
                        overviewTab === 'upcoming' && styles.folderCountTextActive,
                      ]}>
                        {upcomingSessions.length}
                      </Text>
                    </View>
                  </View>
                  {overviewTab === 'upcoming' ? <View style={styles.folderIndicator} /> : null}
                </Pressable>
              </View>

              <View style={styles.groupedCard}>
                <View style={styles.groupedHeader}>
                  <Text style={styles.groupedHeaderTitle}>
                    {overviewTab === 'open'
                      ? 'Sesi menunggu presensi'
                      : 'Jadwal praktikum berikutnya'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={handleOpenSchedule}
                    style={({ pressed }) => [
                      styles.headerActionPill,
                      pressed && styles.headerActionPillPressed,
                    ]}
                  >
                    {({ pressed }) => (
                      <>
                        <Text style={[
                          styles.headerActionText,
                          pressed && styles.headerActionTextPressed,
                        ]}>
                          Lihat jadwal
                        </Text>
                        <Ionicons
                          name="chevron-forward"
                          size={13}
                          color={pressed ? colors.textOnPrimary : colors.primaryDark}
                        />
                      </>
                    )}
                  </Pressable>
                </View>

                {enrollmentLoading ? (
                  <View style={styles.emptyCardBody}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.emptyDescription}>
                      Memuat sesi dan data pendaftaran dari Firestore...
                    </Text>
                  </View>
                ) : enrollmentError ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircleDanger}>
                      <Ionicons name="cloud-offline-outline" size={22} color={colors.danger} />
                    </View>
                    <Text style={styles.emptyTitle}>Jadwal tidak dapat dimuat</Text>
                    <Text style={styles.emptyDescription}>{enrollmentError}</Text>
                    <Pressable
                      style={({ pressed }) => [
                        styles.secondaryPill,
                        pressed && styles.secondaryPillPressed,
                      ]}
                      onPress={() => {
                        sessionResult.retry();
                        enrollmentResult.retry();
                        attendanceResult.retry();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Coba muat ulang jadwal"
                    >
                      {({ pressed }) => (
                        <Text style={[
                          styles.secondaryPillText,
                          pressed && styles.secondaryPillTextPressed,
                        ]}>
                          Coba lagi
                        </Text>
                      )}
                    </Pressable>
                  </View>
                ) : overviewTab === 'open' ? (
                  openSessions.length === 0 ? (
                    <View style={styles.emptyCardBody}>
                      <View style={styles.emptyIconCircle}>
                        <Ionicons name="checkmark-done-outline" size={22} color={colors.primaryDark} />
                      </View>
                      <Text style={styles.emptyTitle}>Tidak ada sesi menunggu presensi</Text>
                      <Text style={styles.emptyDescription}>
                        {hasEnrollment
                          ? 'Saat ini tidak ada sesi terbuka yang belum kamu ikuti.'
                          : 'Data enrollment akun belum tersedia. Hubungi asisten untuk menghubungkan akun ke kelas praktikum.'}
                      </Text>
                    </View>
                  ) : (
                    <View>
                      {openSessions.map((session, index) => (
                        <OpenSessionRow
                          key={session.id}
                          session={session}
                          now={now}
                          bordered={index > 0}
                          onPress={() => handleOpenPresensi(session.id)}
                        />
                      ))}
                    </View>
                  )
                ) : upcomingSessions.length === 0 ? (
                  <View style={styles.emptyCardBody}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="calendar-outline" size={22} color={colors.primaryDark} />
                    </View>
                    <Text style={styles.emptyTitle}>Belum ada jadwal mendatang</Text>
                    <Text style={styles.emptyDescription}>
                      Sesi terjadwal dari kelas yang kamu ikuti akan tampil di sini.
                    </Text>
                  </View>
                ) : (
                  <View>
                    {upcomingSessions.map((session, index) => (
                      <Pressable
                        key={session.id}
                        accessibilityRole="button"
                        onPress={() => handleOpenSession(session.id)}
                        style={({ pressed }) => [
                          styles.upcomingRow,
                          index > 0 && styles.sessionRowBorder,
                          pressed && styles.rowPressed,
                        ]}
                      >
                        <View style={styles.sessionIcon}>
                          <Ionicons name="time-outline" size={18} color={colors.primaryDark} />
                        </View>
                        <View style={styles.sessionCopy}>
                          <Text style={styles.sessionTitle} numberOfLines={1}>
                            {session.practicumName}
                          </Text>
                          <Text style={styles.sessionMeta} numberOfLines={1}>
                            Kelas {session.className} · {formatDateLong(session.startsAt)}
                          </Text>
                          <Text style={styles.sessionMeta} numberOfLines={1}>
                            {formatTimeRange(session.startsAt, session.endsAt)}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </View>
          </>
        ) : null}
      </ScrollView>

      <BottomNav />

      <OptionPicker
        title="Pilih semester"
        options={semesterOptions}
        selectedValue={enrollmentSemesterValue ? String(enrollmentSemesterValue) : undefined}
        onSelect={(value) => {
          setEnrollmentSemester(Number(value));
          setEnrollmentSubmitError(null);
        }}
        onClose={() => setSemesterPickerVisible(false)}
        visible={semesterPickerVisible}
      />

      <Modal
        visible={notifSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={notifSheet.close}
      >
        <View style={styles.sheetRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup notifikasi"
            onPress={notifSheet.close}
            style={styles.sheetBackdrop}
          />
          <Animated.View
            style={[styles.sheet, { transform: [{ translateY: notifSheet.translateY }] }]}
            {...notifSheet.panResponder.panHandlers}
          >
            <View style={styles.sheetDragHandle}>
              <View style={styles.sheetGrabber} />
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Notifikasi</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup"
                  onPress={notifSheet.close}
                  style={({ pressed }) => [styles.sheetClose, pressed && styles.sheetClosePressed]}
                >
                  {({ pressed }) => (
                    <Ionicons
                      name="close"
                      size={20}
                      color={pressed ? colors.textOnPrimary : colors.inkSoft}
                    />
                  )}
                </Pressable>
              </View>
            </View>

            <ScrollView
              style={styles.sheetList}
              contentContainerStyle={styles.sheetListContent}
              onScrollEndDrag={(event) => {
                if (event.nativeEvent.contentOffset.y < -36) {
                  notifSheet.close();
                }
              }}
            >
              {notificationCount === 0 && recentAttendances.length === 0 ? (
                <View style={styles.emptyCardBody}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="notifications-off-outline" size={22} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.emptyTitle}>Belum ada notifikasi</Text>
                  <Text style={styles.emptyDescription}>
                    Info pendaftaran, pengingat sesi presensi dibuka, dan riwayat aktivitas terbaru
                    akan tampil di sini.
                  </Text>
                </View>
              ) : (
                <>
                  {myEnrollment ? (
                    <View style={styles.notifRow}>
                      <View style={manualEnrollmentAccepted ? styles.notifIconDone : styles.notifIconActive}>
                        <Ionicons
                          name={enrollmentIcon}
                          size={18}
                          color={enrollmentBadgeStatus === 'rejected' ? colors.danger : colors.primaryDark}
                        />
                      </View>
                      <View style={styles.notifCopy}>
                        <Text style={styles.notifTitle} numberOfLines={1}>
                          {myEnrollment.status === 'accepted'
                            ? 'Sudah terdaftar'
                            : myEnrollment.status === 'rejected'
                              ? 'Pendaftaran ditolak'
                              : 'Menunggu persetujuan'}
                        </Text>
                        <Text style={styles.notifBody} numberOfLines={2}>
                          {myEnrollment.status === 'accepted'
                            ? `Pendaftaran praktikan semester ${myEnrollment.semester} telah disetujui aslab.`
                            : myEnrollment.status === 'rejected'
                              ? `Pendaftaran praktikan semester ${myEnrollment.semester} ditolak.${myEnrollment.rejectionReason ? ` ${myEnrollment.rejectionReason}` : ''} Silakan kirim ulang.`
                              : `Pendaftaran praktikan semester ${myEnrollment.semester} sedang menunggu persetujuan aslab.`}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {openSessions.map((session) => (
                    <Pressable
                      key={`open-${session.id}`}
                      accessibilityRole="button"
                      onPress={() => {
                        setNotifSheetOpen(false);
                        handleOpenPresensi(session.id);
                      }}
                      style={({ pressed }) => [styles.notifRow, pressed && styles.rowPressed]}
                    >
                      <View style={styles.notifIconActive}>
                        <Ionicons name="qr-code-outline" size={18} color={colors.primary} />
                      </View>
                      <View style={styles.notifCopy}>
                        <Text style={styles.notifTitle} numberOfLines={1}>
                          Sesi presensi dibuka
                        </Text>
                        <Text style={styles.notifBody} numberOfLines={2}>
                          {session.practicumName} · Kelas {session.className} ({formatTimeRange(session.startsAt, session.endsAt)})
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
                    </Pressable>
                  ))}

                  {recentAttendances.map(({ attendance, session }) => (
                    <View key={`att-${attendance.sessionId}`} style={styles.notifRow}>
                      <View style={styles.notifIconDone}>
                        <Ionicons name="checkmark-done-outline" size={17} color={colors.primaryDark} />
                      </View>
                      <View style={styles.notifCopy}>
                        <Text style={styles.notifTitle} numberOfLines={1}>
                          {attendance.status === 'izin' ? 'Izin tercatat' : 'Presensi tercatat'}
                        </Text>
                        <Text style={styles.notifBody} numberOfLines={2}>
                          {session ? `${session.practicumName} · Kelas ${session.className}` : 'Sesi praktikum'}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function getRemainingSessionMs(endsAt: string, now: number) {
  return new Date(endsAt).getTime() - now;
}

function formatSessionCountdown(remainingMs: number) {
  if (Number.isNaN(remainingMs)) return 'Batas waktu tidak tersedia';
  if (remainingMs <= 0) return 'Sudah melewati jam presensi';

  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `Sisa ${hours}j ${minutes}m ${seconds}d`;
  if (minutes > 0) return `Sisa ${minutes}m ${seconds}d`;
  return `Sisa ${seconds}d`;
}

function QuickIcon({
  icon,
  label,
  badgeCount,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  badgeCount?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badgeCount && badgeCount > 0 ? `${label}, ${badgeCount} aktif` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconAction, pressed && styles.pressedScale]}
    >
      {({ pressed }) => (
        <>
          <View style={[styles.iconCircle, pressed && styles.iconCirclePressed]}>
            <Ionicons
              name={icon}
              size={20}
              color={pressed ? colors.textOnPrimary : colors.ink}
            />
            {badgeCount && badgeCount > 0 ? (
              <View style={styles.iconBadge}>
                <Text style={styles.iconBadgeText}>
                  {badgeCount > 9 ? '9+' : String(badgeCount)}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[styles.iconLabel, pressed && styles.iconLabelPressed]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function OpenSessionRow({
  session,
  now,
  bordered,
  onPress,
}: {
  session: PracticumSession;
  now: number;
  bordered: boolean;
  onPress: () => void;
}) {
  const remainingMs = getRemainingSessionMs(session.endsAt, now);
  const countdown = formatSessionCountdown(remainingMs);
  const isUrgent = remainingMs <= 10 * 60 * 1000;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.sessionRow,
        bordered && styles.sessionRowBorder,
        pressed && styles.rowPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Lihat sesi ${session.practicumName}, kelas ${session.className}, ${countdown}`}
    >
      {({ pressed }) => (
        <>
          <View style={styles.sessionTop}>
            <View style={styles.sessionIcon}>
              <Ionicons name="book-outline" size={19} color={colors.primary} />
            </View>
            <View style={styles.sessionCopy}>
              <Text style={styles.sessionTitle} numberOfLines={2}>
                {session.practicumName}
              </Text>
              <Text style={styles.sessionMeta}>
                Kelas {session.className} · {formatDateLong(session.startsAt)}
              </Text>
              <Text style={styles.sessionMeta}>
                {formatTimeRange(session.startsAt, session.endsAt)}
              </Text>
            </View>
          </View>

          <View style={styles.sessionFooter}>
            <View style={[styles.countdownPill, isUrgent && styles.countdownPillUrgent]}>
              <Ionicons
                name="time-outline"
                size={13}
                color={isUrgent ? colors.danger : colors.warning}
              />
              <Text style={[styles.countdownText, isUrgent && styles.countdownUrgent]}>
                {countdown}
              </Text>
            </View>
            <View style={[styles.checkInBtn, pressed && styles.checkInBtnPressed]}>
              <Text style={styles.checkInText}>Presensi</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.textOnPrimary} />
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  topLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logo: { width: 32, height: 32, borderRadius: 8 },
  topCopy: { flex: 1, gap: 1 },
  greeting: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  subGreeting: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.94 }],
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  avatarTextPressed: { color: colors.textOnPrimary },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: '#FDF2F6',
    borderWidth: 1,
    borderColor: '#F5D6E3',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellButtonPressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    transform: [{ scale: 0.94 }],
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
  iconStripRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingVertical: 2,
  },
  iconAction: { flex: 1, alignItems: 'center', gap: spacing.xs, minWidth: 0 },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadgeText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
  iconCirclePressed: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconLabel: {
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    textAlign: 'center',
  },
  iconLabelPressed: { color: colors.primaryDark },
  summaryCard: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: '#FAF2F6',
  },
  summaryPrimary: { gap: 2 },
  summaryLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  displayNumber: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  statusPillLive: { backgroundColor: colors.successBg },
  statusPillIdle: { backgroundColor: colors.surface },
  statusDot: { width: 7, height: 7, borderRadius: radius.pill },
  statusDotLive: { backgroundColor: colors.success },
  statusDotIdle: { backgroundColor: colors.inkMuted },
  statusPillText: { fontFamily: fonts.bold, fontSize: 12 },
  statusTextLive: { color: colors.success },
  statusTextIdle: { color: colors.inkSoft },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
  },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: {
    color: colors.ink,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  statLabel: { color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 12 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(43, 18, 32, 0.08)' },
  overviewSection: { gap: 0 },
  folderTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 4,
  },
  folderTab: {
    flex: 1,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: '#F6F0F3',
    alignItems: 'center',
    gap: 6,
  },
  folderTabActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(43, 18, 32, 0.08)',
  },
  folderTabPressed: { backgroundColor: colors.primarySofter },
  folderTabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  folderTabText: { color: colors.inkSoft, fontFamily: fonts.semiBold, fontSize: 13 },
  folderTabTextActive: { color: colors.ink, fontFamily: fonts.bold },
  folderCountPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(43, 18, 32, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCountPillActive: { backgroundColor: colors.primarySofter },
  folderCountText: {
    color: colors.inkSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  folderCountTextActive: { color: colors.primaryDark },
  folderIndicator: {
    width: 24,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  groupedCard: {
    borderRadius: radius.xl,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    overflow: 'hidden',
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: '#FAF6F8',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(43, 18, 32, 0.06)',
  },
  groupedHeaderTitle: {
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
  },
  headerActionPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  headerActionText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  headerActionTextPressed: { color: colors.textOnPrimary },
  sessionRow: {
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.surface,
  },
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    backgroundColor: colors.surface,
  },
  sessionRowBorder: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(43, 18, 32, 0.06)',
  },
  rowPressed: { backgroundColor: colors.primarySofter },
  sessionTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  sessionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionIconLive: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionCopy: { flex: 1, gap: 2 },
  sessionTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 20,
  },
  sessionMeta: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  sessionFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  countdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.warningBg,
  },
  countdownPillUrgent: { backgroundColor: colors.dangerBg },
  countdownText: {
    color: colors.warning,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  countdownUrgent: { color: colors.danger },
  checkInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  checkInBtnPressed: {
    backgroundColor: colors.primaryDark,
  },
  checkInText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 12 },
  emptyCardBody: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconCircleDanger: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  emptyDescription: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  secondaryPill: {
    marginTop: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryPillPressed: {
    backgroundColor: colors.primary,
    transform: [{ scale: 0.96 }],
  },
  secondaryPillText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  secondaryPillTextPressed: { color: colors.textOnPrimary },
  pressedScale: { transform: [{ scale: 0.95 }] },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(43, 18, 32, 0.24)',
  },
  sheet: {
    maxHeight: '72%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  sheetDragHandle: {
    gap: spacing.md,
  },
  sheetGrabber: {
    width: 36,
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
  sheetTitle: { color: colors.ink, fontFamily: fonts.heading, fontSize: 18 },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: '#FAF6F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetClosePressed: { backgroundColor: colors.primary },
  sheetList: { maxHeight: 360 },
  sheetListContent: { gap: spacing.xs, paddingVertical: 4 },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#FAF6F8',
  },
  notifIconActive: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifIconDone: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifCopy: { flex: 1, gap: 2 },
  notifTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13.5 },
  notifBody: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  enrollmentCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(43, 18, 32, 0.08)',
    backgroundColor: '#FAF6F8',
  },
  enrollmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  enrollmentIconCircle: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  enrollmentCopy: { flex: 1, gap: 2 },
  enrollmentTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  enrollmentDescription: {
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  enrollmentBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.warningBg,
  },
  enrollmentBadgeAccepted: { backgroundColor: colors.successBg },
  enrollmentBadgeRejected: { backgroundColor: colors.dangerBg },
  enrollmentBadgeText: { color: colors.warning, fontFamily: fonts.bold, fontSize: 10 },
  enrollmentBadgeTextAccepted: { color: colors.success },
  enrollmentBadgeTextRejected: { color: colors.danger },
  enrollmentSelect: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutralBorder,
    backgroundColor: colors.surface,
  },
  enrollmentSelectPressed: { opacity: 0.8 },
  enrollmentSelectText: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  enrollmentSelectPlaceholder: {
    color: colors.inkMuted,
    fontFamily: fonts.regular,
  },
  enrollmentError: {
    color: colors.danger,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  enrollmentSubmit: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  enrollmentSubmitPressed: { backgroundColor: colors.primaryDark },
  enrollmentSubmitDisabled: { opacity: 0.7 },
  enrollmentSubmitText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
});
