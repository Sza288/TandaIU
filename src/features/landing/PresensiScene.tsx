import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, fonts } from '../../theme';

type SceneProps = {
  progress: SharedValue<number>;
  compact?: boolean;
  status?: 'idle' | 'loading' | 'error' | 'success';
  size?: number;
};

const qrCells = [
  '1110011', '1011010', '1110111', '0001101', '1100101', '1011110', '1110101',
];

export default function PresensiScene({ progress, compact = false, status = 'idle', size = 320 }: SceneProps) {
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const scan = useSharedValue(0);
  const stamp = useSharedValue(status === 'success' || reducedMotion ? 1 : 0);
  const float = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || !focused) {
      scan.set(0);
      float.set(0);
      stamp.set(status === 'success' || reducedMotion ? 1 : 0);
      return;
    }
    scan.set(withRepeat(
      withSequence(
        withTiming(1, { duration: status === 'loading' ? 900 : 2400, easing: Easing.inOut(Easing.cubic) }),
        withTiming(0, { duration: 1 }),
      ),
      -1,
      false,
    ));
    float.set(withRepeat(withSequence(
      withTiming(-1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
      withTiming(0, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
    ), -1, false));
    stamp.set(status === 'success' ? withSpring(1, { damping: 11, stiffness: 220 }) : 0);
    return () => {
      cancelAnimation(scan);
      cancelAnimation(float);
      cancelAnimation(stamp);
    };
  }, [focused, reducedMotion, status, scan, stamp, float]);

  const sceneStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [0, -size * 0.12]) + float.value * (compact ? 0 : 4) },
      { scale: interpolate(progress.value, [0, 1], [compact ? 0.5 : 1, compact ? 0.5 : 0.68]) },
    ],
  }));
  const scanStyle = useAnimatedStyle(() => ({
    opacity: 0.9,
    backgroundColor: status === 'error' ? colors.danger : colors.primary,
    transform: [{ translateY: scan.value * size * 0.12 }],
  }));
  const stampStyle = useAnimatedStyle(() => ({
    opacity: status === 'loading' || status === 'error' ? 0 : status === 'idle' ? 0.84 : stamp.value,
    transform: [{ scale: 0.82 + stamp.value * 0.18 }, { rotate: '-12deg' }],
  }));
  return (
    <Animated.View style={[styles.scene, { width: size, height: size * 1.0625 }, sceneStyle]}>
      <Svg width="100%" height="100%" viewBox="0 0 320 340" fill="none">
        <Circle cx={160} cy={150} r={118} fill={colors.primarySoft} />
        <Line x1={22} y1={251} x2={298} y2={251} stroke={colors.borderStrong} strokeWidth={1} />
        <Path d="M68 81h13v-9h14v9h10l-11 18v23c0 6-4 10-10 10s-10-4-10-10V99L63 81h5Z" fill={colors.surface} stroke={colors.ink} strokeWidth={2} strokeLinejoin="round" />
        <Path d="M71 109h20v13c0 4-3 7-7 7h-6c-4 0-7-3-7-7v-13Z" fill={colors.rose300} />
        <Rect x={76} y={71} width={13} height={5} rx={2.5} fill={colors.amber} />
        <Circle cx={73} cy={104} r={2} fill={colors.primary} />
        <Circle cx={93} cy={111} r={2.5} fill={colors.primary} />

        <Circle cx={239} cy={258} r={34} stroke={colors.primary} strokeOpacity={0.4} strokeWidth={1.5} />
        <Circle cx={239} cy={258} r={58} stroke={colors.primary} strokeOpacity={0.24} strokeWidth={1.5} />
        <Circle cx={239} cy={258} r={82} stroke={colors.primary} strokeOpacity={0.12} strokeWidth={1.5} strokeDasharray="2 7" />
        <Path d="M239 229c-10 0-18 8-18 18 0 13 18 34 18 34s18-21 18-34c0-10-8-18-18-18Z" fill={colors.primaryDark} />
        <Circle cx={239} cy={247} r={5} fill={colors.surface} />

        <G rotation={-6} originX={158} originY={158}>
          <Rect x={82} y={58} width={158} height={207} rx={18} fill={colors.borderStrong} />
          <Rect x={78} y={54} width={158} height={207} rx={18} fill={colors.surface} stroke={colors.borderStrong} strokeWidth={1.5} />
          <Rect x={78} y={54} width={158} height={42} rx={18} fill={colors.primaryDark} />
          <Rect x={78} y={78} width={158} height={18} fill={colors.primaryDark} />
          <Rect x={144} y={61} width={26} height={7} rx={3.5} fill={colors.surface} fillOpacity={0.65} />
          <SvgText x={95} y={86} fill={colors.surface} fontFamily={fonts.heading} fontSize={9} letterSpacing={2}>PRAKTIKUM</SvgText>
          <SvgText x={95} y={111} fill={colors.inkMuted} fontFamily={fonts.bold} fontSize={7} letterSpacing={1}>KODE SESI  •  01</SvgText>
          {qrCells.map((row, y) => row.split('').map((cell, x) => cell === '1' ? (
            <Rect key={`${x}-${y}`} x={98 + x * 9} y={121 + y * 9} width={7} height={7} rx={1} fill={colors.ink} />
          ) : null))}
          <Path d="M93 119v12h4M159 119h4v12M93 193v-12h4M159 193h4v-12" stroke={colors.primary} strokeWidth={2.5} strokeLinecap="square" />
          <Line x1={82} y1={207} x2={232} y2={207} stroke={colors.borderStrong} strokeWidth={1.5} strokeDasharray="3 5" />
          <Circle cx={78} cy={207} r={5} fill={colors.primarySoft} />
          <Circle cx={236} cy={207} r={5} fill={colors.primarySoft} />
          <SvgText x={96} y={229} fill={colors.inkMuted} fontFamily={fonts.regular} fontSize={7}>KARTU KEHADIRAN</SvgText>
          <SvgText x={96} y={241} fill={colors.ink} fontFamily={fonts.heading} fontSize={9}>LAB  •  08.00</SvgText>
        </G>

        <Path d="M22 39v12m0-12h12M298 39v12m0-12h-12M22 300v-12m0 12h12M298 300v-12m0 12h-12" stroke={colors.rose300} strokeWidth={1.5} />
        <Path d="M40 284l4-4m-4 0 4 4M276 64l4-4m-4 0 4 4" stroke={colors.borderStrong} strokeWidth={1.5} />
      </Svg>
      {!compact ? <Animated.View pointerEvents="none" style={[styles.scan, { left: size * 0.28, top: size * 0.38, width: size * 0.26 }, scanStyle]} /> : null}
      <Animated.View pointerEvents="none" style={[styles.stamp, { left: size * 0.55, top: size * 0.65, width: size * 0.14, height: size * 0.14, borderRadius: size * 0.07 }, stampStyle]}>
        <Text style={[styles.stampText, { fontSize: size * 0.027 }]}>HADIR</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scene: { alignSelf: 'center', overflow: 'visible' },
  scan: {
    position: 'absolute',
    height: 2,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOpacity: 0.32,
    shadowRadius: 8,
  },
  stamp: { position: 'absolute', borderWidth: 2.5, borderColor: colors.primary, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  stampText: { color: colors.primaryDark, fontFamily: fonts.heading, letterSpacing: 0.5 },
});
