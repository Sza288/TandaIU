import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, fonts, radius, shadows, spacing } from '../../theme';
import type { ExportScopeOption } from './reporting.types';

export type ExportScopeChoice = {
  key: ExportScopeOption;
  label: string;
  description: string;
  count: number;
};

type Props = {
  visible: boolean;
  title: string;
  format: 'csv' | 'pdf';
  scopes?: ExportScopeChoice[];
  selectedScope?: ExportScopeOption;
  onSelectScope?: (scope: ExportScopeOption) => void;
  filenamePreview: string;
  recordCount: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ExportConfirmModal({
  visible,
  title,
  format,
  scopes,
  selectedScope,
  onSelectScope,
  filenamePreview,
  recordCount,
  busy,
  onCancel,
  onConfirm,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={busy ? undefined : onCancel}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <Ionicons
                name={format === 'pdf' ? 'document-text-outline' : 'grid-outline'}
                size={22}
                color={colors.primary}
              />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>
                Format {format.toUpperCase()} · {recordCount} data akan diekspor
              </Text>
            </View>
          </View>

          {scopes && scopes.length > 0 && onSelectScope ? (
            <View style={styles.scopeList}>
              <Text style={styles.sectionLabel}>Pilih cakupan ekspor</Text>
              {scopes.map((scope) => {
                const active = scope.key === selectedScope;
                return (
                  <Pressable
                    key={scope.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => onSelectScope(scope.key)}
                    style={[styles.scopeItem, active && styles.scopeItemActive]}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={active ? colors.primary : colors.textMuted}
                    />
                    <View style={styles.scopeCopy}>
                      <Text style={[styles.scopeLabel, active && styles.scopeLabelActive]}>
                        {scope.label} ({scope.count})
                      </Text>
                      <Text style={styles.scopeDesc}>{scope.description}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.fileBox}>
            <Text style={styles.fileLabel}>Nama file otomatis</Text>
            <Text style={styles.fileName} numberOfLines={2}>
              {filenamePreview}
            </Text>
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={onCancel}
              disabled={busy}
              style={[styles.cancelBtn, busy && styles.disabled]}
            >
              <Text style={styles.cancelText}>Batal</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onConfirm}
              disabled={busy}
              style={[styles.confirmBtn, busy && styles.disabled]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.textOnPrimary} />
              ) : (
                <Ionicons name="download-outline" size={17} color={colors.textOnPrimary} />
              )}
              <Text style={styles.confirmText}>
                {busy ? 'Membuat file...' : `Ekspor ${format.toUpperCase()}`}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 14, 21, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    ...shadows.floating,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, gap: 2 },
  title: { color: colors.primaryDeep, fontFamily: fonts.heading, fontSize: 17 },
  subtitle: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13 },
  scopeList: { gap: spacing.xs },
  sectionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  scopeItem: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  scopeItemActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  scopeCopy: { flex: 1, gap: 1 },
  scopeLabel: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  scopeLabelActive: { color: colors.primaryDark },
  scopeDesc: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 },
  fileBox: {
    gap: 2,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.backgroundAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fileLabel: { color: colors.textMuted, fontFamily: fonts.semiBold, fontSize: 12 },
  fileName: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  cancelText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 14 },
  confirmBtn: {
    flex: 1.4,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  confirmText: { color: colors.textOnPrimary, fontFamily: fonts.bold, fontSize: 14 },
  disabled: { opacity: 0.6 },
});
