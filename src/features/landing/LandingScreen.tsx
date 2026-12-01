import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurTargetView } from 'expo-blur';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import BrandWordmark from '../../components/BrandWordmark';
import LoginSheet from '../auth/LoginSheet';
import PresensiScene from './PresensiScene';
import { colors, fonts } from '../../theme';

type LandingScreenProps = { initialSheet?: 'open' | 'closed' };

export default function LandingScreen({ initialSheet = 'closed' }: LandingScreenProps) {
  const { width, height } = useWindowDimensions();
  const initiallyOpen = initialSheet === 'open';
  const [sheetOpen, setSheetOpen] = useState(initiallyOpen);
  const [sceneStatus, setSceneStatus] = useState<'idle' | 'loading' | 'error' | 'success'>('idle');
  const progress = useSharedValue(initiallyOpen ? 1 : 0);
  const hintPulse = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const sheetRoute = useRef(initiallyOpen);
  const illustrationSize = Math.min(320, width - 40, height * 0.41);

  useEffect(() => {
    if (reducedMotion) return;
    hintPulse.value = withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => { hintPulse.value = 0; };
  }, [hintPulse, reducedMotion]);

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    progress.set(reducedMotion ? withTiming(0, { duration: 200 }) : withSpring(0, { damping: 20, stiffness: 180, mass: 1 }));
    if (sheetRoute.current) {
      sheetRoute.current = false;
      router.replace('/');
    }
  }, [progress, reducedMotion]);

  useEffect(() => {
    if (!sheetOpen || !focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSheet();
      return true;
    });
    return () => subscription.remove();
  }, [closeSheet, focused, sheetOpen]);

  const openSheet = () => {
    if (sheetOpen) return;
    setSheetOpen(true);
    progress.set(reducedMotion ? withTiming(1, { duration: 200 }) : withSpring(1, { damping: 20, stiffness: 180, mass: 1 }));
  };

  const hintStyle = useAnimatedStyle(() => ({ opacity: 1 - hintPulse.value * 0.28, transform: [{ translateY: hintPulse.value * -2 }] }));
  const brandingStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value, transform: [{ translateY: progress.value * -12 }] }));

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.target}>
        <SafeAreaView style={styles.safeArea}>
          <Pressable accessibilityRole="button" accessibilityLabel="Ketuk untuk masuk ke TandaIU" onPress={openSheet} style={styles.landing}>
            <View style={styles.topSpace} />
            <View style={styles.hero}>
              <Pressable accessibilityRole="none" onPress={openSheet}>
                <PresensiScene progress={progress} size={illustrationSize} status={sceneStatus} />
              </Pressable>
            </View>
            <Animated.View style={[styles.intro, brandingStyle]}>
              <BrandWordmark size={48} withUnderline style={styles.wordmark} />
              <Text style={styles.tagline}>Presensi praktikum yang jelas: dipindai, divalidasi lokasi, tercatat.</Text>
            </Animated.View>
            <Animated.View style={[styles.hint, hintStyle]}>
              <Text style={styles.hintText}>Ketuk untuk melanjutkan</Text>
            </Animated.View>
          </Pressable>
        </SafeAreaView>
      </BlurTargetView>
      <LoginSheet open={sheetOpen} progress={progress} onClose={closeSheet} onSceneStatus={setSceneStatus} blurTarget={blurTarget} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: '100%', height: '100%', overflow: 'hidden', backgroundColor: '#FFFFFF' },
  target: { flex: 1, backgroundColor: '#FFFFFF' },
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  landing: { flex: 1, width: '100%', paddingHorizontal: 24, paddingBottom: 10, backgroundColor: '#FFFFFF' },
  topSpace: { height: 12 },
  hero: { flex: 1, minHeight: 270, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: 12 }] },
  intro: { alignItems: 'flex-start', paddingBottom: 10 },
  wordmark: { alignItems: 'flex-start' },
  tagline: { maxWidth: 330, marginTop: 6, color: colors.inkSoft, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
  hint: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  hintText: { color: colors.primaryDark, fontFamily: fonts.bold, fontSize: 13 },
});
