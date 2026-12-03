import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ScreenHeader from '../../components/ScreenHeader';
import { usePraktikanEnrollments } from '../../hooks/usePraktikanEnrollment';
import {
  decidePraktikanEnrollment,
  describePraktikanEnrollmentError,
} from '../../services/praktikanEnrollmentService';
import { colors, fonts, radius, spacing } from '../../theme';
import type { PraktikanEnrollmentDoc, PraktikanEnrollmentStatus } from '../../types/praktikum';
import { getInitials } from '../../utils/format';
import { goBackOr } from '../crud/crud.utils';

type TabKey = PraktikanEnrollmentStatus;

const TABS: { key: TabKey; label: string }[] = [
  { key: 'pending', label: 'Menunggu' },
  { key: 'accepted', label: 'Disetujui' },
  { key: 'rejected', label: 'Ditolak' },
];

const TAB_EMPTY: Record<TabKey, string> = {
  pending: 'Tidak ada pendaftaran yang menunggu persetujuan.',
  accepted: 'Belum ada pendaftaran yang disetujui.',
  rejected: 'Belum ada pendaftaran yang ditolak.',
};

export default function EnrollmentManagementScreen() {
  const router = useRouter();
  const enrollments = usePraktikanEnrollments();
  const [tab, setTab] = useState<TabKey>('pending');
  const [search, setSearch] = useState('');
  const [processingUid, setProcessingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PraktikanEnrollmentDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const counts = useMemo(() => {
    const result: Record<TabKey, number> = { pending: 0, accepted: 0, rejected: 0 };
    for (const record of enrollments.data) {
      result[record.status] += 1;
    }
    return result;
  }, [enrollments.data]);

  const visibleRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id-ID');
    return enrollments.data.filter((record) => {
      if (record.status !== tab) return false;
      if (!query) return true;
      return record.name.toLocaleLowerCase('id-ID').includes(query)
        || record.studentCode.toLocaleLowerCase('id-ID').includes(query)
        || record.email.toLocaleLowerCase('id-ID').includes(query);
    });
  }, [enrollments.data, search, tab]);

  const approve = async (record: PraktikanEnrollmentDoc) => {
    setProcessingUid(record.uid);
    setFeedback(null);
    try {
      await decidePraktikanEnrollment({ enrollment: record, decision: 'accepted' });
      setFeedback(`Pendaftaran ${record.name} disetujui. Praktikan kini dapat didistribusikan ke kelas.`);
    } catch (error) {
      setFeedback(describePraktikanEnrollmentError(error));
    } finally {
      setProcessingUid(null);
    }
  };

  const openReject = (record: PraktikanEnrollmentDoc) => {
    setRejectTarget(record);
    setRejectReason('');
    setFeedback(null);
  };

  const closeReject = () => {
    if (rejecting) return;
    setRejectTarget(null);
    setRejectReason('');
  };

  const confirmReject = async () => {
    if (!rejectTarget) return;
    setRejecting(true);
    setFeedback(null);
    try {
      await decidePraktikanEnrollment({
        enrollment: rejectTarget,
        decision: 'rejected',
        rejectionReason: rejectReason,
      });
      setFeedback(`Pendaftaran ${rejectTarget.name} ditolak.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (error) {
      setFeedback(describePraktikanEnrollmentError(error));
    } finally {
      setRejecting(false);
    }
  };

  const retry = () => {
    setFeedback(null);
    enrollments.retry();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Peran Aslab"
        title="Pendaftaran Manual Praktikan"
        onBack={() => goBackOr(router, '/assistant/manage')}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.assignment}>
          <Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.assignmentText}>
            Setujui pendaftaran manual praktikan sebelum mereka dapat didistribusikan ke kelas.
            Mahasiswa yang sudah ada di direktori tidak perlu didaftarkan ulang.
          </Text>
        </View>

        <View style={styles.tabRow}>
          {TABS.map((item) => {
            const selected = item.key === tab;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => {
                  setTab(item.key);
                  setFeedback(null);
                }}
                style={[styles.tab, selected && styles.tabActive]}
              >
                <Text style={[styles.tabText, selected && styles.tabTextActive]}>
                  {item.label}
                </Text>
                <View style={[styles.tabCount, selected && styles.tabCountActive]}>
                  <Text style={[styles.tabCountText, selected && styles.tabCountTextActive]}>
                    {counts[item.key]}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={19} color={colors.primary} />
          <TextInput
            accessibilityLabel="Cari pendaftaran praktikan"
            value={search}
            onChangeText={setSearch}
            placeholder="Cari nama, NIM, atau email"
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
              <Ionicons name="close-circle" size={19} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {enrollments.loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.muted}>Memuat pendaftaran praktikan…</Text>
          </View>
        ) : null}

        {!enrollments.loading && enrollments.error ? (
          <View style={styles.stateBox}>
            <Text style={styles.error}>{enrollments.error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={retry}
              style={({ pressed }) => [styles.retryButton, pressed && styles.retryPressed]}
            >
              <Text style={styles.retryText}>Muat ulang</Text>
            </Pressable>
          </View>
        ) : null}

        {!enrollments.loading && !enrollments.error && visibleRecords.length === 0 ? (
          <Text style={styles.muted}>
            {search.trim() ? 'Tidak ada pendaftaran yang cocok dengan pencarian.' : TAB_EMPTY[tab]}
          </Text>
        ) : null}

        {visibleRecords.map((record) => {
          const busy = processingUid === record.uid;
          return (
            <View key={record.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{getInitials(record.name) || 'PR'}</Text>
                </View>
                <View style={styles.cardCopy}>
                  <Text style={styles.name}>{record.name}</Text>
                  <Text style={styles.meta}>
                    NIM {record.studentCode} · Semester {record.semester}
                    {record.semesterParity === 'ganjil' ? ' (Ganjil)' : ' (Genap)'}
                  </Text>
                  <Text style={styles.meta}>{record.email}</Text>
                </View>
                <View style={[
                  styles.badge,
                  record.status === 'accepted' && styles.badgeAccepted,
                  record.status === 'rejected' && styles.badgeRejected,
                ]}>
                  <Text style={[
                    styles.badgeText,
                    record.status === 'accepted' && styles.badgeTextAccepted,
                    record.status === 'rejected' && styles.badgeTextRejected,
                  ]}>
                    {record.status === 'accepted'
                      ? 'Disetujui'
                      : record.status === 'rejected'
                        ? 'Ditolak'
                        : 'Menunggu'}
                  </Text>
                </View>
              </View>

              {record.status === 'rejected' && record.rejectionReason ? (
                <Text style={styles.reason}>Alasan: {record.rejectionReason}</Text>
              ) : null}

              {record.status === 'pending' ? (
                <View style={styles.actionRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Tolak pendaftaran ${record.name}`}
                    disabled={busy}
                    onPress={() => openReject(record)}
                    style={({ pressed }) => [
                      styles.rejectButton,
                      pressed && styles.buttonPressed,
                      busy && styles.buttonDisabled,
                    ]}
                  >
                    <Text style={styles.rejectText}>Tolak</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Setujui pendaftaran ${record.name}`}
                    disabled={busy}
                    onPress={() => void approve(record)}
                    style={({ pressed }) => [
                      styles.approveButton,
                      pressed && styles.buttonPressed,
                      busy && styles.buttonDisabled,
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator color={colors.textOnPrimary} size="small" />
                    ) : (
                      <Text style={styles.approveText}>Setujui</Text>
                    )}
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })}

        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}
      </ScrollView>

      <Modal
        visible={Boolean(rejectTarget)}
        transparent
        animationType="fade"
        onRequestClose={closeReject}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={closeReject} accessibilityLabel="Tutup" />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Tolak pendaftaran</Text>
            <Text style={styles.muted}>
              {rejectTarget ? `Tolak pendaftaran ${rejectTarget.name}?` : ''}
            </Text>
            <TextInput
              accessibilityLabel="Alasan penolakan"
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="Alasan penolakan (opsional)"
              placeholderTextColor={colors.textMuted}
              multiline
              style={styles.reasonInput}
            />
            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                disabled={rejecting}
                onPress={closeReject}
                style={({ pressed }) => [
                  styles.rejectButton,
                  pressed && styles.buttonPressed,
                  rejecting && styles.buttonDisabled,
                ]}
              >
                <Text style={styles.rejectText}>Batal</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={rejecting}
                onPress={() => void confirmReject()}
                style={({ pressed }) => [
                  styles.approveButton,
                  pressed && styles.buttonPressed,
                  rejecting && styles.buttonDisabled,
                ]}
              >
                {rejecting ? (
                  <ActivityIndicator color={colors.textOnPrimary} size="small" />
                ) : (
                  <Text style={styles.approveText}>Tolak pendaftaran</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  assignment: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.md, backgroundColor: colors.primarySofter, borderRadius: radius.md,
  },
  assignmentText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  tabRow: { flexDirection: 'row', gap: spacing.xs },
  tab: {
    flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingHorizontal: spacing.sm, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  tabActive: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  tabText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 12 },
  tabTextActive: { color: colors.primaryDark, fontFamily: fonts.bold },
  tabCount: {
    minWidth: 20, paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill,
    backgroundColor: colors.border, alignItems: 'center',
  },
  tabCountActive: { backgroundColor: colors.primary },
  tabCountText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 10 },
  tabCountTextActive: { color: colors.textOnPrimary },
  searchBox: {
    minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md,
  },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  stateBox: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  card: {
    gap: spacing.sm, padding: spacing.md, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 42, height: 42, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 14 },
  cardCopy: { flex: 1, gap: 2 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  meta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.warningBg },
  badgeAccepted: { backgroundColor: colors.successBg },
  badgeRejected: { backgroundColor: colors.dangerBg },
  badgeText: { color: colors.warning, fontFamily: fonts.bold, fontSize: 10 },
  badgeTextAccepted: { color: colors.success },
  badgeTextRejected: { color: colors.danger },
  reason: {
    color: colors.danger, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18,
    paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border,
  },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  approveButton: {
    flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.primary,
  },
  approveText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13 },
  rejectButton: {
    flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.md, borderRadius: radius.pill,
    borderWidth: 1, borderColor: colors.dangerBg, backgroundColor: colors.dangerBg,
  },
  rejectText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 13 },
  buttonPressed: { opacity: 0.82 },
  buttonDisabled: { opacity: 0.6 },
  feedback: { color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  retryButton: {
    minHeight: 40, paddingHorizontal: spacing.xl, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySofter,
  },
  retryPressed: { backgroundColor: colors.primary },
  retryText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  modalOverlay: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(43, 18, 32, 0.32)' },
  modalBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  modalCard: {
    gap: spacing.sm, padding: spacing.xl, borderRadius: radius.xl,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  modalTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  reasonInput: {
    minHeight: 84, padding: spacing.md, borderRadius: radius.md, borderWidth: 1,
    borderColor: colors.borderStrong, backgroundColor: colors.background,
    color: colors.text, fontFamily: fonts.regular, fontSize: 14, textAlignVertical: 'top',
  },
});
