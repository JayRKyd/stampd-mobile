import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontFamily, Shadow } from '@/constants/theme';
import { getStampIcon } from '@/lib/stampIcons';
import { cardGradient, shadeColor } from '@/lib/cardColor';
import { visitLabelWord } from '@/lib/visitLabel';

// Text and icons on gold
const READY_INK = '#2A1F04';

type Props = {
  businessName: string;
  category: string;
  currentStamps: number;
  totalRequired: number;
  rewardTitle: string;
  cardColor?: string | null;
  gradientIndex?: number;
  logoUrl?: string | null;
  stampIcon?: string | null;
  visitLabel?: string | null;
  /** Wallet-stack mode: render only the header band with a stamp count. */
  collapsed?: boolean;
  /** Show the "2/7" count in the header of an open card too. */
  showCount?: boolean;
  /** Rewards earned here and not yet used: shows a gold tag on the card. */
  readyCount?: number;
  onPress?: () => void;
};

/**
 * Slots laid out in even rows, so the gift never sits alone on a line:
 * one row up to 7, two rows up to 14, three up to 21.
 */
function stampRows(total: number): number[][] {
  const rowCount = total <= 7 ? 1 : total <= 14 ? 2 : total <= 21 ? 3 : Math.ceil(total / 7);
  const perRow = Math.ceil(total / rowCount);
  const rows: number[][] = [];
  for (let start = 0; start < total; start += perRow) {
    rows.push(Array.from({ length: Math.min(perRow, total - start) }, (_, k) => start + k));
  }
  return rows;
}

export function StampCard({
  businessName,
  category,
  currentStamps,
  totalRequired,
  rewardTitle,
  cardColor,
  gradientIndex = 0,
  logoUrl,
  stampIcon = 'star',
  visitLabel,
  collapsed = false,
  showCount = false,
  readyCount = 0,
  onPress,
}: Props) {
  // The whole card wears the brand color. Text flips between a dark shade
  // of the brand and white based on the color's brightness, so any
  // merchant-picked color stays readable.
  const brand = cardGradient(cardColor, gradientIndex)[0];
  const dark = shadeColor(brand, 0.3);
  const num = parseInt(brand.replace('#', ''), 16);
  const brightness = (0.299 * ((num >> 16) & 0xff) + 0.587 * ((num >> 8) & 0xff) + 0.114 * (num & 0xff)) / 255;
  const isLightBrand = brightness > 0.45;
  const textOnBrand = isLightBrand ? dark : '#fff';
  const StampIcon = getStampIcon(stampIcon ?? 'star');

  const complete = currentStamps >= totalRequired;
  const stampsLeft = Math.max(0, totalRequired - currentStamps);
  const caption = complete
    ? `Reward ready: ${rewardTitle}!`
    : `${stampsLeft} more ${visitLabelWord(visitLabel, stampsLeft)} to get ${rewardTitle}`;

  const rows = stampRows(totalRequired);
  const perRow = rows[0]?.length ?? 0;
  const iconSize = perRow >= 7 ? 16 : 18;
  const shownStamps = Math.min(currentStamps, totalRequired);
  const progress = totalRequired > 0 ? shownStamps / totalRequired : 0;

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.94} style={[s.card, { backgroundColor: brand }]}>

      {readyCount > 0 && (
        <View style={s.readyRow}>
          <View style={s.readyTag}>
            <Ionicons name="gift" size={11} color={READY_INK} />
            <Text style={s.readyText}>
              {readyCount === 1 ? '1 reward ready' : `${readyCount} rewards ready`}
            </Text>
          </View>
        </View>
      )}

      {/* Identity header */}
      <View style={[s.header, readyCount > 0 && s.headerUnderTag, collapsed && s.headerCollapsed]}>
        <View style={s.logoBubble}>
          {logoUrl ? (
            <Image source={{ uri: logoUrl }} style={s.logoImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
          ) : (
            <Text style={[s.logoInitials, { color: dark }]}>
              {businessName.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
            </Text>
          )}
        </View>
        <View style={s.headerText}>
          <Text style={[s.name, { color: textOnBrand }]} numberOfLines={1}>{businessName}</Text>
          <Text style={[s.sub, { color: textOnBrand, opacity: 0.75 }]} numberOfLines={1}>{category}</Text>
          {/* In the stack, a thin bar lets you compare cards at a glance */}
          {collapsed && (
            <View style={[s.bar, { backgroundColor: isLightBrand ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.22)' }]}>
              <View style={[s.barFill, { width: `${Math.max(4, progress * 100)}%`, backgroundColor: textOnBrand }]} />
            </View>
          )}
        </View>
        {(collapsed || showCount) && (
          <Text style={[s.headerCount, { color: textOnBrand }]}>
            {shownStamps}/{totalRequired}
          </Text>
        )}
      </View>

      {collapsed ? null : (
      <>
      {/* Stamp field: even rows, the gift is the last slot of the last row */}
      <View style={s.stampField}>
        {rows.map((row, r) => (
          <View key={r} style={s.stampRow}>
            {row.map((i) => {
              const filled = i < currentStamps;
              const isReward = i === totalRequired - 1;
              if (isReward) {
                return (
                  <View key={i} style={[s.stamp, readyCount > 0 ? s.stampRewardReady : s.stampReward]}>
                    <Ionicons name="gift" size={iconSize} color={readyCount > 0 ? READY_INK : complete ? Colors.goldDark : dark} />
                  </View>
                );
              }
              return (
                <View
                  key={i}
                  style={[
                    s.stamp,
                    filled ? { backgroundColor: dark } : s.stampEmpty,
                  ]}
                >
                  <StampIcon
                    size={iconSize}
                    strokeWidth={2.2}
                    color={filled ? '#fff' : (isLightBrand ? 'rgba(0,0,0,0.30)' : 'rgba(255,255,255,0.40)')}
                  />
                </View>
              );
            })}
            {/* A shorter last row keeps its columns lined up with the row above */}
            {Array.from({ length: perRow - row.length }, (_, k) => (
              <View key={`pad-${k}`} style={s.stampPad} />
            ))}
          </View>
        ))}
      </View>

      {/* Caption */}
      <View style={s.caption}>
        <Text style={[s.captionText, { color: textOnBrand }]} numberOfLines={1}>{caption}</Text>
      </View>
      </>
      )}

    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 20,
    overflow: 'hidden',
    ...Shadow.md,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
  },
  headerCollapsed: { paddingBottom: 16 },
  headerCount: {
    fontSize: 15,
    fontFamily: FontFamily.extrabold,
    letterSpacing: -0.3,
  },
  logoBubble: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  logoImg: { width: '100%', height: '100%' },
  logoInitials: { fontSize: 16, fontFamily: FontFamily.extrabold },
  headerText: { flex: 1 },
  name: {
    fontSize: 16,
    fontFamily: FontFamily.extrabold,
    letterSpacing: -0.3,
  },
  sub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },

  headerUnderTag: { paddingTop: 8 },
  readyRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 12 },
  readyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.gold,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 11,
  },
  readyText: { fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: FontFamily.extrabold, color: READY_INK },
  bar: { height: 4, borderRadius: 2, marginTop: 7, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },

  stampField: {
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  stampRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  // Circles share the row and stop growing at 42, so seven fit on a narrow phone
  stamp: {
    flex: 1,
    maxWidth: 42,
    aspectRatio: 1,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stampPad: { flex: 1, maxWidth: 42 },
  stampEmpty: { backgroundColor: 'rgba(0,0,0,0.12)' },
  stampReward: { backgroundColor: 'rgba(255,255,255,0.92)' },
  stampRewardReady: { backgroundColor: Colors.gold },

  caption: {
    paddingBottom: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  captionText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
});
