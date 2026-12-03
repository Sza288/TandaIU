import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, shadows, spacing } from '../theme';

export type ConfirmationModalTone = 'default' | 'success' | 'error';

export type ConfirmationModalVisualConfig = {
  iconName: 'checkmark-circle-outline' | 'alert-circle-outline' | 'help-circle-outline';
  iconColor: string;
  iconVariant: 'default' | 'success' | 'danger';
  buttonVariant: 'confirm' | 'destructive';
  showCancel: boolean;
};

export function resolveConfirmationModalConfig({
  tone = 'default',
  destructive = false,
  hideCancel = false,
}: {
  tone?: ConfirmationModalTone;
  destructive?: boolean;
  hideCancel?: boolean;
}): ConfirmationModalVisualConfig {
  if (tone === 'success') {
    return {
      iconName: 'checkmark-circle-outline',
      iconColor: colors.success,
      iconVariant: 'success',
      buttonVariant: 'confirm',
      showCancel: !hideCancel,
    };
  }
  if (tone === 'error') {
    return {
      iconName: 'alert-circle-outline',
      iconColor: colors.danger,
      iconVariant: 'danger',
      buttonVariant: destructive ? 'destructive' : 'confirm',
      showCancel: !hideCancel,
    };
  }
  return {
    iconName: destructive ? 'alert-circle-outline' : 'help-circle-outline',
    iconColor: destructive ? colors.danger : colors.primary,
    iconVariant: destructive ? 'danger' : 'default',
    buttonVariant: destructive ? 'destructive' : 'confirm',
    showCancel: !hideCancel,
  };
}

type Props = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  tone?: ConfirmationModalTone;
  hideCancel?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmationModal({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Batal',
  destructive = false,
  tone = 'default',
  hideCancel = false,
  onCancel,
  onConfirm,
}: Props) {
  const visual = resolveConfirmationModalConfig({ tone, destructive, hideCancel });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View
            style={[
              styles.icon,
              visual.iconVariant === 'danger' && styles.iconDestructive,
              visual.iconVariant === 'success' && styles.iconSuccess,
            ]}
          >
            <Ionicons
              name={visual.iconName}
              size={24}
              color={visual.iconColor}
            />
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}>
            {visual.showCancel ? (
              <Pressable
                onPress={onCancel}
                accessibilityRole="button"
                accessibilityLabel={cancelLabel}
                style={({ pressed }) => [
                  styles.button,
                  styles.cancelButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.cancelText}>{cancelLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              style={({ pressed }) => [
                styles.button,
                visual.buttonVariant === 'destructive'
                  ? styles.destructiveButton
                  : styles.confirmButton,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    padding: spacing.xl,
    backgroundColor: 'rgba(60, 15, 35, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    padding: spacing.xl,
    gap: spacing.sm,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    ...shadows.floating,
  },
  icon: {
    width: 48,
    height: 48,
    marginBottom: spacing.xs,
    borderRadius: 24,
    backgroundColor: colors.primarySofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDestructive: {
    backgroundColor: colors.dangerBg,
  },
  iconSuccess: {
    backgroundColor: colors.successBg,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 19,
    color: colors.primaryDeep,
  },
  message: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  button: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: colors.neutralBg,
  },
  cancelText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: colors.textSecondary,
  },
  confirmButton: {
    backgroundColor: colors.primaryDark,
  },
  destructiveButton: {
    backgroundColor: colors.danger,
  },
  confirmText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.textOnPrimary,
  },
  buttonPressed: {
    opacity: 0.85,
  },
});
