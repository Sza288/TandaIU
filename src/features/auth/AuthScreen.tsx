import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import BrandWordmark from '../../components/BrandWordmark';
import { colors, fonts } from '../../theme';
import { GoogleLogo } from './GoogleLogo';

type AuthScreenProps = {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
  eyebrow?: string;
  hero?: ReactNode;
  stickyAction?: ReactNode;
};

export function AuthScreen({ title, subtitle, children, footer, eyebrow = 'DAFTAR', hero, stickyAction }: AuthScreenProps) {
  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler((event) => { scrollY.value = event.contentOffset.y; });
  const heroStyle = useAnimatedStyle(() => ({
    height: interpolate(scrollY.value, [0, 120], [112, 0], 'clamp'),
    opacity: interpolate(scrollY.value, [0, 90], [1, 0], 'clamp'),
    transform: [{ translateY: interpolate(scrollY.value, [0, 120], [0, -24], 'clamp') }],
  }));
  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.brandBar}>
          <BrandWordmark size={24} style={styles.wordmark} />
        </View>
        <Animated.ScrollView
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            {hero ? <Animated.View style={[styles.hero, heroStyle]}>{hero}</Animated.View> : null}
            <Text style={styles.pageEyebrow}>{eyebrow}</Text>
            <Text accessibilityRole="header" style={styles.headingTitle}>{title}</Text>
            <Text style={styles.headingSubtitle}>{subtitle}</Text>
            <View style={styles.form}>{children}</View>
            {!stickyAction ? <View style={styles.footer}>{footer}</View> : null}
          </View>
        </Animated.ScrollView>
        {stickyAction ? (
          <View style={styles.stickyFooter}>
            {stickyAction}
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type AuthTextFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  icon: keyof typeof Ionicons.glyphMap;
  keyboardType?: 'default' | 'email-address';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  secureTextEntry?: boolean;
  accessibilityLabel: string;
  textContentType?: 'name' | 'emailAddress' | 'password' | 'newPassword' | 'none';
  returnKeyType?: 'done' | 'next' | 'go';
  onSubmitEditing?: () => void;
  editable?: boolean;
  actionIcon?: keyof typeof Ionicons.glyphMap;
  actionLabel?: string;
  onPressAction?: () => void;
};

export function AuthTextField({
  label, value, onChangeText, placeholder, icon, keyboardType = 'default', autoCapitalize = 'none',
  secureTextEntry = false, accessibilityLabel, textContentType = 'none', returnKeyType = 'next',
  onSubmitEditing, editable = true, actionIcon, actionLabel, onPressAction,
}: AuthTextFieldProps) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputRow, focused && styles.inputRowFocused, !editable && styles.inputDisabled]}>
        <Ionicons name={icon} size={18} color={focused ? colors.primary : colors.inkMuted} />
        <TextInput
          accessibilityLabel={accessibilityLabel}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          editable={editable}
          keyboardType={keyboardType}
          onChangeText={onChangeText}
          onBlur={() => setFocused(false)}
          onFocus={() => setFocused(true)}
          onSubmitEditing={onSubmitEditing}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          returnKeyType={returnKeyType}
          secureTextEntry={secureTextEntry && !passwordVisible}
          style={styles.input}
          textContentType={textContentType}
          value={value}
        />
        {secureTextEntry ? (
          <Pressable accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} hitSlop={10} style={styles.iconButton} onPress={() => setPasswordVisible(!passwordVisible)}>
            <Ionicons name={passwordVisible ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.inkMuted} />
          </Pressable>
        ) : null}
        {actionIcon && onPressAction ? (
          <Pressable accessibilityRole="button" accessibilityLabel={actionLabel ?? 'Buka pilihan'} hitSlop={10} style={styles.iconButton} onPress={onPressAction}>
            <Ionicons name={actionIcon} size={18} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type AuthSelectFieldProps = {
  label: string;
  value: string;
  placeholder: string;
  icon: keyof typeof Ionicons.glyphMap;
  accessibilityLabel: string;
  onPress: () => void;
  editable?: boolean;
};

export function AuthSelectField({
  label, value, placeholder, icon, accessibilityLabel, onPress, editable = true,
}: AuthSelectFieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={!editable}
        onPress={onPress}
        style={({ pressed }) => [
          styles.inputRow,
          !editable && styles.inputDisabled,
          pressed && editable ? styles.pressed : null,
        ]}
      >
        <Ionicons name={icon} size={18} color={colors.inkMuted} />
        <Text style={[styles.input, !value && styles.placeholder]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.inkMuted} />
      </Pressable>
    </View>
  );
}

export function AuthNotice({ message }: { message: string }) {
  return <View accessibilityRole="alert" style={styles.notice}><Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} /><Text style={styles.noticeText}>{message}</Text></View>;
}

export function AuthError({ message }: { message: string }) {
  return <View accessibilityRole="alert" style={styles.error}><Ionicons name="alert-circle-outline" size={18} color={colors.danger} /><Text style={styles.errorText}>{message}</Text></View>;
}

export function AuthSuccess({ message }: { message: string }) {
  return <View accessibilityRole="alert" style={styles.success}><Ionicons name="checkmark-circle-outline" size={18} color={colors.success} /><Text style={styles.successText}>{message}</Text></View>;
}

type AuthSubmitButtonProps = { label: string; loading: boolean; onPress: () => void; disabled?: boolean };

export function AuthSubmitButton({ label, loading, onPress, disabled = false }: AuthSubmitButtonProps) {
  const unavailable = loading || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: unavailable, busy: loading }} disabled={unavailable} onPress={onPress} style={({ pressed }) => [styles.submitButton, pressed && styles.pressed, unavailable && styles.loading]}>
      {loading ? <ActivityIndicator color={colors.textOnPrimary} size="small" /> : <Text style={styles.submitLabel}>{label}</Text>}
    </Pressable>
  );
}

type AuthGoogleButtonProps = { label: string; loading: boolean; onPress: () => void; disabled?: boolean };

export function AuthGoogleButton({ label, loading, onPress, disabled = false }: AuthGoogleButtonProps) {
  const unavailable = loading || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: unavailable, busy: loading }} disabled={unavailable} onPress={onPress} style={({ pressed }) => [styles.googleButton, pressed && styles.pressed, unavailable && styles.loading]}>
      {loading ? <ActivityIndicator color={colors.ink} size="small" /> : <><GoogleLogo size={18} /><Text style={styles.googleLabel}>{label}</Text></>}
    </Pressable>
  );
}

export function AuthDivider({ label }: { label: string }) {
  return <View style={styles.divider}><View style={styles.dividerLine} /><Text style={styles.dividerLabel}>{label}</Text><View style={styles.dividerLine} /></View>;
}

type AuthLinkProps = { label: string; linkText: string; onPress: () => void };

export function AuthLink({ label, linkText, onPress }: AuthLinkProps) {
  return <View style={styles.linkRow}><Text style={styles.linkLabel}>{label}</Text><Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} style={styles.linkHit}><Text style={styles.linkText}>{linkText}</Text></Pressable></View>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  keyboard: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24 },
  brandBar: { width: '100%', maxWidth: 520, alignSelf: 'center', minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: 24 },
  wordmark: { alignItems: 'flex-start' },
  eyebrow: { color: colors.primaryDark, opacity: 0.8, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1.4 },
  hero: { height: 112, overflow: 'hidden', justifyContent: 'center', alignItems: 'flex-start', marginTop: 4 },
  pageEyebrow: { marginTop: 8, color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1.5 },
  headingTitle: { marginTop: 5, color: colors.ink, fontFamily: fonts.heading, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  headingSubtitle: { marginTop: 3, marginBottom: 22, color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
  form: { width: '100%' },
  footer: { alignItems: 'center', paddingTop: 16, marginTop: 16 },
  stickyFooter: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 8, paddingBottom: 4, backgroundColor: '#FFFFFF' },
  field: { gap: 7, marginBottom: 14 },
  label: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  inputRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, borderWidth: 1.5, borderColor: colors.borderStrong, borderRadius: 999, backgroundColor: '#FFFFFF' },
  inputRowFocused: { borderColor: colors.primary, backgroundColor: '#FFFFFF' },
  inputDisabled: { backgroundColor: colors.surfaceMuted },
  input: { flex: 1, minWidth: 0, paddingVertical: 12, color: colors.ink, fontFamily: fonts.semiBold, fontSize: 15, lineHeight: 20 },
  placeholder: { color: colors.inkMuted, fontFamily: fonts.regular },
  iconButton: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 12, marginBottom: 14, borderTopRightRadius: 12, borderBottomRightRadius: 12, borderLeftWidth: 3, borderLeftColor: colors.primary, backgroundColor: colors.primarySofter },
  noticeText: { flex: 1, color: colors.primaryDeep, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 17 },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 12, marginBottom: 14, borderTopRightRadius: 12, borderBottomRightRadius: 12, borderLeftWidth: 3, borderLeftColor: colors.danger, backgroundColor: colors.dangerBg },
  errorText: { flex: 1, color: colors.danger, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 17 },
  success: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 12, marginBottom: 14, borderRadius: 12, backgroundColor: colors.successBg },
  successText: { flex: 1, color: colors.success, fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 17 },
  submitButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: colors.ink, marginTop: 8 },
  submitLabel: { color: '#FFFFFF', fontFamily: fonts.heading, fontSize: 16, lineHeight: 20, letterSpacing: 0.2 },
  googleButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 999, borderWidth: 1, borderColor: '#747775', backgroundColor: '#FFFFFF' },
  googleLabel: { color: '#1F1F1F', fontFamily: fonts.semiBold, fontSize: 14 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 14 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.borderStrong },
  dividerLabel: { color: colors.inkMuted, fontFamily: fonts.regular, fontSize: 12 },
  loading: { opacity: 0.78 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 44, paddingHorizontal: 4 },
  linkLabel: { color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 13 },
  linkHit: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13, textDecorationLine: 'underline', textDecorationColor: colors.primary, textDecorationStyle: 'solid' },
});
