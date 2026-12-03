import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ScreenHeader from '../../components/ScreenHeader';
import { useClasses } from '../../hooks/useClasses';
import { useAsprakAssignments, useEligibleAspraks } from '../../hooks/useDistribution';
import { useEnrollments } from '../../hooks/useEnrollments';
import {
  describeClassMembershipError,
  transferMultipleAspraksBetweenClasses,
  transferMultiplePraktikansBetweenClasses,
} from '../../services/distributionService';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import { MAX_ASPRAK_PER_CLASS } from '../../types/praktikum';
import { getCourseById } from '../../utils/academic';
import { goBackOr } from '../crud/crud.utils';

type RoleView = 'praktikan' | 'asprak';

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function TransferScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    role?: string | string[];
    fromClassId?: string | string[];
  }>();
  const initialRole = Array.isArray(params.role) ? params.role[0] : params.role;
  const initialFromClassId =
    (Array.isArray(params.fromClassId) ? params.fromClassId[0] : params.fromClassId) ?? '';

  const [roleView, setRoleView] = useState<RoleView>(
    initialRole === 'asprak' ? 'asprak' : 'praktikan',
  );
  const [fromClassId, setFromClassId] = useState(initialFromClassId);
  const [toClassId, setToClassId] = useState('');
  const [search, setSearch] = useState('');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );

  const classes = useClasses();
  const sortedClasses = useMemo(
    () =>
      [...classes.data].sort(
        (a, b) =>
          a.courseId.localeCompare(b.courseId) || a.className.localeCompare(b.className, 'id'),
      ),
    [classes.data],
  );

  const fromClass =
    sortedClasses.find((item) => item.id === fromClassId) ?? sortedClasses[0] ?? null;

  const targetClasses = useMemo(
    () =>
      fromClass
        ? sortedClasses.filter(
            (item) => item.id !== fromClass.id && item.courseId === fromClass.courseId,
          )
        : [],
    [fromClass, sortedClasses],
  );

  const toClass =
    targetClasses.find((item) => item.id === toClassId) ?? targetClasses[0] ?? null;

  const fromEnrollments = useEnrollments(fromClass ? { classId: fromClass.id } : undefined);
  const fromAsprakAssignments = useAsprakAssignments(
    fromClass ? { classId: fromClass.id } : undefined,
  );
  const toAsprakAssignments = useAsprakAssignments(toClass ? { classId: toClass.id } : undefined);
  const asprakDir = useEligibleAspraks();

  const asprakByUid = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const item of asprakDir.data) {
      map.set(item.uid, { name: item.name, email: item.email });
    }
    return map;
  }, [asprakDir.data]);

  const activeFromAspraks = useMemo(
    () => fromAsprakAssignments.data.filter((item) => item.active !== false),
    [fromAsprakAssignments.data],
  );
  const activeToAspraks = useMemo(
    () => toAsprakAssignments.data.filter((item) => item.active !== false),
    [toAsprakAssignments.data],
  );
  const remainingTargetAsprakSlots = Math.max(0, MAX_ASPRAK_PER_CLASS - activeToAspraks.length);

  const isPraktikan = roleView === 'praktikan';
  const queryText = search.trim().toLocaleLowerCase('id-ID');

  const visibleStudents = useMemo(
    () =>
      fromEnrollments.data.filter(
        (item) =>
          !queryText
          || item.praktikanName.toLocaleLowerCase('id-ID').includes(queryText)
          || item.studentCode.toLocaleLowerCase('id-ID').includes(queryText),
      ),
    [fromEnrollments.data, queryText],
  );

  const visibleAspraks = useMemo(
    () =>
      activeFromAspraks.filter((assignment) => {
        if (!queryText) return true;
        const identity = asprakByUid.get(assignment.uid);
        const haystack = `${identity?.name ?? ''} ${identity?.email ?? ''} ${assignment.uid}`
          .toLocaleLowerCase('id-ID');
        return haystack.includes(queryText);
      }),
    [activeFromAspraks, asprakByUid, queryText],
  );

  const visibleUids = useMemo(
    () =>
      isPraktikan
        ? visibleStudents.map((item) => item.praktikanId)
        : visibleAspraks.map((item) => item.uid),
    [isPraktikan, visibleAspraks, visibleStudents],
  );

  const allVisibleSelected =
    visibleUids.length > 0 && visibleUids.every((uid) => selectedUids.has(uid));

  const toggleUid = (uid: string) => {
    setFeedback(null);
    setSelectedUids((current) => {
      const next = new Set(current);
      if (next.has(uid)) {
        next.delete(uid);
        return next;
      }
      if (!isPraktikan && next.size >= remainingTargetAsprakSlots) {
        setFeedback({
          tone: 'error',
          message: `Kelas tujuan hanya memiliki sisa ${remainingTargetAsprakSlots} slot Asprak (maksimal ${MAX_ASPRAK_PER_CLASS} per kelas).`,
        });
        return current;
      }
      next.add(uid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setFeedback(null);
    setSelectedUids((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const uid of visibleUids) next.delete(uid);
        return next;
      }
      const allowed = isPraktikan
        ? visibleUids
        : visibleUids.slice(0, remainingTargetAsprakSlots);
      next.clear();
      for (const uid of allowed) next.add(uid);
      return next;
    });
  };

  const selectedCount = selectedUids.size;
  const exceedsTargetQuota = !isPraktikan && selectedCount > remainingTargetAsprakSlots;
  const canSubmit =
    Boolean(fromClass && toClass && selectedCount > 0 && !exceedsTargetQuota) && !submitting;

  const handleSubmit = async () => {
    if (!fromClass || !toClass || selectedCount === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const uids = Array.from(selectedUids);
      const summary = isPraktikan
        ? await transferMultiplePraktikansBetweenClasses({
            praktikanUids: uids,
            fromClassId: fromClass.id,
            toClassId: toClass.id,
          })
        : await transferMultipleAspraksBetweenClasses({
            uids,
            fromClassId: fromClass.id,
            toClassId: toClass.id,
          });
      setSelectedUids(new Set());
      const roleLabel = isPraktikan ? 'praktikan' : 'Asprak';
      if (summary.failed.length === 0) {
        setFeedback({
          tone: 'success',
          message: `${summary.succeeded} ${roleLabel} berhasil dipindahkan dari Kelas ${fromClass.className} ke Kelas ${toClass.className}.`,
        });
      } else {
        setFeedback({
          tone: 'error',
          message:
            summary.succeeded > 0
              ? `${summary.succeeded} dipindahkan, ${summary.failed.length} gagal (${summary.failed[0].reason}).`
              : summary.failed[0].reason,
        });
      }
    } catch (error) {
      setFeedback({ tone: 'error', message: describeClassMembershipError(error) });
    } finally {
      setSubmitting(false);
    }
  };

  const loadingList = isPraktikan
    ? fromEnrollments.loading
    : fromAsprakAssignments.loading || asprakDir.loading;
  const listError = isPraktikan ? fromEnrollments.error : fromAsprakAssignments.error;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        eyebrow="Distribusi Anggota Per Kelas"
        title="Transfer Anggota Kelas"
        onBack={() => goBackOr(router, '/aslab/distributions' as Href)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topPanel}>
          <View style={styles.segmented}>
            {([
              { key: 'praktikan', label: `Praktikan (${fromEnrollments.data.length})` },
              {
                key: 'asprak',
                label: `Asprak (${activeFromAspraks.length}/${MAX_ASPRAK_PER_CLASS})`,
              },
            ] as const).map((item) => {
              const active = item.key === roleView;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setRoleView(item.key);
                    setSelectedUids(new Set());
                    setFeedback(null);
                  }}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.routeBlock}>
            <View style={styles.routeRow}>
              <Text style={styles.routeTag}>Dari</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.classStrip}
                keyboardShouldPersistTaps="handled"
              >
                {sortedClasses.map((item) => {
                  const selected = item.id === fromClass?.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setFromClassId(item.id);
                        setSelectedUids(new Set());
                        setFeedback(null);
                      }}
                      style={[styles.classChip, selected && styles.classChipSelected]}
                    >
                      <Text
                        style={[styles.classChipText, selected && styles.classChipTextSelected]}
                        numberOfLines={1}
                      >
                        Kelas {item.className} · {getCourseById(item.courseId)?.name ?? item.courseId}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.routeRow}>
              <Text style={styles.routeTag}>Ke</Text>
              {targetClasses.length === 0 ? (
                <Text style={styles.muted}>
                  Tidak ada kelas lain pada mata kuliah yang sama.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.classStrip}
                  keyboardShouldPersistTaps="handled"
                >
                  {targetClasses.map((item) => {
                    const selected = item.id === toClass?.id;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setToClassId(item.id);
                          setSelectedUids(new Set());
                          setFeedback(null);
                        }}
                        style={[styles.classChip, selected && styles.classChipTargetSelected]}
                      >
                        <Text
                          style={[styles.classChipText, selected && styles.classChipTextSelected]}
                          numberOfLines={1}
                        >
                          Kelas {item.className}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={19} color={colors.primary} />
            <TextInput
              accessibilityLabel="Cari anggota untuk transfer"
              value={search}
              onChangeText={setSearch}
              placeholder={
                isPraktikan
                  ? 'Cari nama atau NIM praktikan...'
                  : 'Cari nama atau email Asprak...'
              }
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} accessibilityLabel="Hapus pencarian">
                <Ionicons name="close-circle" size={19} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.filterActionRow}>
            <Text style={styles.muted}>
              {!isPraktikan && toClass
                ? `Kuota Kelas ${toClass.className}: ${activeToAspraks.length}/${MAX_ASPRAK_PER_CLASS} Asprak`
                : 'Transfer dilakukan antar-kelas pada mata kuliah yang sama'}
            </Text>
            {visibleUids.length > 0 && (isPraktikan || remainingTargetAsprakSlots > 0) ? (
              <Pressable
                accessibilityRole="button"
                onPress={toggleSelectAll}
                style={styles.selectAllBtn}
              >
                <Ionicons
                  name={allVisibleSelected ? 'checkbox' : 'square-outline'}
                  size={16}
                  color={colors.primaryDark}
                />
                <Text style={styles.selectAllText}>
                  {allVisibleSelected ? 'Batal semua' : 'Pilih semua'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {feedback ? (
            <View
              style={[
                styles.feedbackBanner,
                feedback.tone === 'error' ? styles.feedbackError : styles.feedbackSuccess,
              ]}
            >
              <Ionicons
                name={feedback.tone === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                size={18}
                color={feedback.tone === 'error' ? colors.danger : colors.primaryDark}
              />
              <Text
                style={[
                  styles.feedbackText,
                  feedback.tone === 'error' ? styles.feedbackErrorText : null,
                ]}
              >
                {feedback.message}
              </Text>
            </View>
          ) : null}

          {loadingList ? <ActivityIndicator color={colors.primary} /> : null}
          {listError ? <Text style={styles.error}>{listError}</Text> : null}

          {isPraktikan ? (
            <>
              {!fromEnrollments.loading
              && !fromEnrollments.error
              && visibleStudents.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="people-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>
                    Tidak ada praktikan di Kelas {fromClass?.className ?? 'asal'}
                  </Text>
                  <Text style={styles.muted}>
                    Pilih kelas asal lain yang memiliki peserta terdaftar.
                  </Text>
                </View>
              ) : null}

              {visibleStudents.map((record) => {
                const selected = selectedUids.has(record.praktikanId);
                return (
                  <Pressable
                    key={record.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleUid(record.praktikanId)}
                    style={[styles.memberCard, selected && styles.memberCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(record.praktikanName)}</Text>
                    </View>
                    <View style={styles.memberCopy}>
                      <Text style={styles.memberName} numberOfLines={1}>
                        {record.praktikanName}
                      </Text>
                      <Text style={styles.muted}>
                        NIM {record.studentCode} · Semester {record.semester}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={selected ? colors.primary : colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </>
          ) : (
            <>
              {!fromAsprakAssignments.loading
              && !fromAsprakAssignments.error
              && visibleAspraks.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="school-outline" size={28} color={colors.primary} />
                  <Text style={styles.emptyTitle}>
                    Tidak ada Asprak aktif di Kelas {fromClass?.className ?? 'asal'}
                  </Text>
                  <Text style={styles.muted}>
                    Pilih kelas asal lain yang memiliki Asprak aktif.
                  </Text>
                </View>
              ) : null}

              {visibleAspraks.map((assignment) => {
                const identity = asprakByUid.get(assignment.uid);
                const displayName = identity?.name ?? assignment.uid;
                const selected = selectedUids.has(assignment.uid);
                return (
                  <Pressable
                    key={assignment.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleUid(assignment.uid)}
                    style={[styles.memberCard, selected && styles.memberCardSelected]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
                    </View>
                    <View style={styles.memberCopy}>
                      <Text style={styles.memberName} numberOfLines={1}>
                        {displayName}
                      </Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {identity ? identity.email : `UID ${assignment.uid}`}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={selected ? colors.primary : colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </>
          )}
        </ScrollView>

        <View style={styles.footerBar}>
          {selectedCount > 0 && fromClass && toClass ? (
            <View style={styles.summaryRow}>
              <Ionicons name="swap-horizontal" size={16} color={colors.primaryDark} />
              <Text style={styles.summaryText} numberOfLines={1}>
                {selectedCount} {isPraktikan ? 'praktikan' : 'Asprak'} · Kelas {fromClass.className}{' '}
                → Kelas {toClass.className}
              </Text>
            </View>
          ) : (
            <Text style={styles.footerHint}>
              Pilih kelas tujuan pada mata kuliah yang sama untuk memindahkan anggota.
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
            style={({ pressed }) => [
              styles.submitButton,
              !canSubmit && styles.disabled,
              pressed && canSubmit && styles.pressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.textOnPrimary} />
            ) : (
              <>
                <Ionicons name="swap-horizontal-outline" size={18} color={colors.textOnPrimary} />
                <Text style={styles.submitText}>
                  {selectedCount > 0 && toClass
                    ? `Pindahkan ${selectedCount} ${isPraktikan ? 'Praktikan' : 'Asprak'} ke Kelas ${toClass.className}`
                    : `Pilih ${isPraktikan ? 'Praktikan' : 'Asprak'} & Kelas Tujuan`}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  topPanel: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.primarySofter,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  segmentTextActive: { color: colors.textOnPrimary },
  routeBlock: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  routeTag: {
    width: 34,
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  classStrip: { gap: spacing.xs, paddingVertical: 2 },
  classChip: {
    maxWidth: 230,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  classChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  classChipTargetSelected: { borderColor: colors.primaryDark, backgroundColor: colors.primaryDark },
  classChipText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 12 },
  classChipTextSelected: { color: colors.textOnPrimary, fontFamily: fonts.bold },
  searchBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  filterActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  selectAllText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 12 },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  feedbackSuccess: { backgroundColor: colors.primarySofter },
  feedbackError: { backgroundColor: colors.dangerBg },
  feedbackText: { flex: 1, color: colors.primaryDark, fontFamily: fonts.semiBold, fontSize: 12.5 },
  feedbackErrorText: { color: colors.danger },
  memberCard: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  memberCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySofter },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySofter,
  },
  avatarText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
  memberCopy: { flex: 1, gap: 2 },
  memberName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  muted: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  footerBar: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  summaryText: { flex: 1, color: colors.primaryDeep, fontFamily: fonts.bold, fontSize: 13 },
  footerHint: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  submitButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    ...shadows.floating,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  submitText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 13.5 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
  error: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 19 },
});
