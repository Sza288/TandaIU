import { Ionicons } from '@expo/vector-icons';
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, fonts, radius, spacing } from '../theme';

type IconName = keyof typeof Ionicons.glyphMap;

export type HeroStatItem = {
  label: string;
  value: string;
  icon?: IconName;
  onPress?: () => void;
};

type DashboardHeroCardProps = {
  eyebrow: string;
  primaryValue: string;
  unit?: string;
  icon: IconName;
  statusLabel?: string;
  stats: [HeroStatItem, HeroStatItem, HeroStatItem];
  children?: ReactNode;
};

export default function DashboardHeroCard({
  eyebrow,
  primaryValue,
  unit,
  icon,
  statusLabel,
  stats,
  children,
}: DashboardHeroCardProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (Math.round(width) !== size.width || Math.round(height) !== size.height) {
      setSize({ width: Math.round(width), height: Math.round(height) });
    }
  };

  return (
    <View style={styles.cardShadow}>
      <View style={styles.card} onLayout={handleLayout}>
        {size.width > 0 && size.height > 0 ? (
          <Svg
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="heroBerryGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#F04F88" />
                <Stop offset="52%" stopColor="#CC2B66" />
                <Stop offset="100%" stopColor="#8F1748" />
              </LinearGradient>
            </Defs>
            <Rect width={size.width} height={size.height} fill="url(#heroBerryGrad)" />
            <Circle
              cx={size.width - 14}
              cy={16}
              r={88}
              fill="rgba(255, 255, 255, 0.1)"
            />
            <Circle
              cx={size.width - 28}
              cy={24}
              r={54}
              fill="rgba(255, 255, 255, 0.08)"
            />
            <Path
              d={`M 0 ${size.height * 0.62} Q ${size.width * 0.35} ${size.height * 0.44}, ${size.width * 0.72} ${size.height * 0.68} T ${size.width} ${size.height * 0.56} L ${size.width} ${size.height} L 0 ${size.height} Z`}
              fill="rgba(255, 255, 255, 0.06)"
            />
          </Svg>
        ) : null}

        <View style={styles.content}>
          <View style={styles.topRow}>
            <View style={styles.primaryCopy}>
              <Text style={styles.eyebrow}>{eyebrow}</Text>
              <View style={styles.valueRow}>
                <Text style={styles.primaryValue}>{primaryValue}</Text>
                {unit ? <Text style={styles.primaryUnit}>{unit}</Text> : null}
              </View>
            </View>

            <View style={styles.topRight}>
              {statusLabel ? (
                <View style={styles.statusGlassPill}>
                  <Text style={styles.statusGlassText}>{statusLabel}</Text>
                </View>
              ) : (
                <View style={styles.emblemOuter}>
                  <View style={styles.emblemInner}>
                    <Ionicons name={icon} size={22} color={colors.textOnPrimary} />
                  </View>
                </View>
              )}
            </View>
          </View>

          {children}

          <View style={styles.statStrip}>
            {stats.map((item, index) => (
              <View key={item.label} style={styles.statGroup}>
                {index > 0 ? <View style={styles.statDivider} /> : null}
                {item.onPress ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Buka ${item.label}`}
                    onPress={item.onPress}
                    style={({ pressed }) => [
                      styles.statCell,
                      styles.statCellInteractive,
                      pressed && styles.statCellPressed,
                    ]}
                  >
                    <View style={styles.statValueRow}>
                      {item.icon ? (
                        <Ionicons name={item.icon} size={14} color="rgba(255, 255, 255, 0.85)" />
                      ) : null}
                      <Text style={styles.statValue}>{item.value}</Text>
                    </View>
                    <Text style={styles.statLabel} numberOfLines={1}>{item.label}</Text>
                  </Pressable>
                ) : (
                  <View style={styles.statCell}>
                    <View style={styles.statValueRow}>
                      {item.icon ? (
                        <Ionicons name={item.icon} size={14} color="rgba(255, 255, 255, 0.85)" />
                      ) : null}
                      <Text style={styles.statValue}>{item.value}</Text>
                    </View>
                    <Text style={styles.statLabel} numberOfLines={1}>{item.label}</Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardShadow: {
    borderRadius: 24,
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 6,
  },
  card: {
    borderRadius: 24,
    backgroundColor: colors.primary,
    overflow: 'hidden',
  },
  content: {
    padding: spacing.xl,
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  primaryCopy: {
    flex: 1,
    gap: 4,
  },
  eyebrow: {
    color: 'rgba(255, 255, 255, 0.88)',
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  primaryValue: {
    color: colors.textOnPrimary,
    fontFamily: fonts.heading,
    fontSize: 36,
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
  },
  primaryUnit: {
    color: 'rgba(255, 255, 255, 0.82)',
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  topRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  emblemOuter: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemInner: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusGlassPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
  },
  statusGlassText: {
    color: colors.textOnPrimary,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  statStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  statGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: 12,
    gap: 2,
  },
  statCellInteractive: {
    minHeight: 46,
    justifyContent: 'center',
  },
  statCellPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    transform: [{ scale: 0.96 }],
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    color: colors.textOnPrimary,
    fontFamily: fonts.heading,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    color: 'rgba(255, 255, 255, 0.86)',
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
});
