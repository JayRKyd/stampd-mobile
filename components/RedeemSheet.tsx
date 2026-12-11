import { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, ScrollView, Dimensions,
  NativeSyntheticEvent, NativeScrollEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { IconRubberStamp } from '@tabler/icons-react-native';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';

// Text and icons on gold
const GOLD_INK = '#2A1F04';
const SHEET_PAD = 20;
const TICKET_W = Dimensions.get('window').width - SHEET_PAD * 2;

export type RedeemReward = {
  id: string;
  reward_title: string;
  created_at?: string | null;
  expires_at?: string | null;
};

type Props = {
  /** The rewards to show, the one to open on first. Empty or null closes the sheet. */
  rewards: RedeemReward[] | null;
  shopName: string;
  logoUrl?: string | null;
  /** How the reward was earned, after the date: "with 7 cuts". */
  earnedWith?: string;
  /**
   * Ids still waiting to be used, kept live by the screen. A reward on show
   * that drops out of this list has just been marked used at the counter.
   */
  pendingIds: string[];
  /** A line for after a reward is used: "2 of 7 cuts so far." */
  progressLine?: string;
  onClose: () => void;
};

function shortDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * The one sheet for using a reward, from the Rewards tab and from a card.
 * A golden ticket to show at the counter; once staff mark it used, the
 * ticket is stamped Redeemed.
 */
export function RedeemSheet({ rewards, shopName, logoUrl, earnedWith, pendingIds, progressLine, onClose }: Props) {
  // Edge-to-edge on Android: pad past the system nav bar
  const insets = useSafeAreaInsets();
  const visible = !!rewards && rewards.length > 0;

  // The rewards as they were when the sheet opened. The live list shrinks the
  // moment one is used, and the ticket on show must not vanish with it.
  const [shown, setShown] = useState<RedeemReward[]>([]);
  const [index, setIndex] = useState(0);
  const [usedAt, setUsedAt] = useState<Record<string, number>>({});

  const openKey = visible ? rewards!.map(r => r.id).join(',') : '';
  useEffect(() => {
    if (visible) {
      setShown(rewards!);
      setIndex(0);
      setUsedAt({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  // Note the moment each ticket on show stops being pending
  const pendingKey = pendingIds.join(',');
  useEffect(() => {
    if (!visible || shown.length === 0) return;
    const gone = shown.filter(r => !pendingIds.includes(r.id) && usedAt[r.id] == null);
    if (gone.length === 0) return;
    setUsedAt(prev => {
      const next = { ...prev };
      for (const r of gone) next[r.id] = Date.now();
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey, shown, visible]);

  if (!visible || shown.length === 0) return null;

  const current = shown[Math.max(0, Math.min(index, shown.length - 1))];
  const currentUsed = usedAt[current.id] != null;
  const stillReady = shown.filter(r => usedAt[r.id] == null).length;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.max(0, Math.round(e.nativeEvent.contentOffset.x / TICKET_W));
    if (i !== index) setIndex(i);
  };

  const renderTicket = (r: RedeemReward, i: number) => {
    const used = usedAt[r.id];
    const earned = shortDate(r.created_at);
    const expires = shortDate(r.expires_at);
    const earnedLine = earned ? `Earned ${earned}${earnedWith ? ` ${earnedWith}` : ''}` : null;

    if (used != null) {
      const at = new Date(used);
      const stampDate = `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${
        at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`.toUpperCase();
      return (
        <View key={r.id} style={s.page}>
          <View style={[s.ticket, s.ticketUsed]}>
            <View style={s.ticketMain}>
              <View style={s.ticketTop}>
                <View style={[s.logo, { opacity: 0.7 }]}>
                  {logoUrl
                    ? <Image source={{ uri: logoUrl }} style={s.logoImg} contentFit="contain" cachePolicy="memory-disk" />
                    : <Ionicons name="storefront" size={18} color={J.inkSoft} />}
                </View>
                <Text style={[s.shop, s.usedInk]} numberOfLines={1}>{shopName.toUpperCase()}</Text>
              </View>
              <Text style={[s.rewardTitle, s.usedInk]} numberOfLines={2}>{r.reward_title}</Text>
              {earnedLine ? <Text style={[s.earned, s.usedInk]}>{earnedLine}</Text> : null}
            </View>
            <View style={s.usedStamp}>
              <Text style={s.usedStampTitle}>REDEEMED</Text>
              <Text style={s.usedStampDate}>{stampDate}</Text>
            </View>
            <View style={s.perfRow}>
              <View style={[s.notch, s.notchUsed, { left: -10 }]} />
              <View style={[s.dash, { borderTopColor: '#BFAF85' }]} />
              <View style={[s.notch, s.notchUsed, { right: -10 }]} />
            </View>
            <View style={s.stub}>
              <Ionicons name="checkmark-circle-outline" size={19} color={Colors.success} />
              <Text style={[s.stubText, s.usedInk]}>Used. Nothing more to do.</Text>
            </View>
          </View>
        </View>
      );
    }

    return (
      <View key={r.id} style={s.page}>
        <View style={[s.ticket, s.ticketShadow]}>
          <LinearGradient
            colors={['#E6C265', Colors.gold, '#BC922F']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={s.ticketMain}>
            <View style={s.ticketTop}>
              <View style={s.logo}>
                {logoUrl
                  ? <Image source={{ uri: logoUrl }} style={s.logoImg} contentFit="contain" cachePolicy="memory-disk" />
                  : <Ionicons name="storefront" size={18} color={Colors.goldDark} />}
              </View>
              <Text style={s.shop} numberOfLines={1}>{shopName.toUpperCase()}</Text>
              {expires ? (
                <View style={s.expiryPill}>
                  <Text style={s.expiryText}>Expires {expires}</Text>
                </View>
              ) : null}
            </View>
            <Text style={s.rewardTitle} numberOfLines={2}>{r.reward_title}</Text>
            {earnedLine ? <Text style={s.earned}>{earnedLine}</Text> : null}
          </View>
          <View style={s.perfRow}>
            <View style={[s.notch, { left: -9 }]} />
            <View style={[s.dash, { borderTopColor: 'rgba(42,31,4,0.45)' }]} />
            <View style={[s.notch, { right: -9 }]} />
          </View>
          <View style={s.stub}>
            <IconRubberStamp size={19} strokeWidth={2} color={GOLD_INK} />
            <Text style={s.stubText}>Staff mark it used</Text>
            {shown.length > 1 ? <Text style={s.stubCount}>{i + 1} of {shown.length}</Text> : null}
          </View>
        </View>
      </View>
    );
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 20 }]}>
          <View style={s.titleRow}>
            <View style={s.titleText}>
              <Text style={s.title} numberOfLines={2}>
                {currentUsed ? `Enjoy your ${current.reward_title}` : 'Show this at the counter'}
              </Text>
              <Text style={s.sub} numberOfLines={2}>
                {currentUsed ? `${shopName} marked it used just now.` : `${shopName} will mark it used.`}
              </Text>
            </View>
            <TouchableOpacity
              style={s.closeBtn}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={18} color={J.ink} />
            </TouchableOpacity>
          </View>

          {shown.length === 1 ? renderTicket(shown[0], 0) : (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              scrollEventThrottle={16}
              style={s.pager}
            >
              {shown.map(renderTicket)}
            </ScrollView>
          )}

          {shown.length > 1 && (
            <View style={s.pagerFoot}>
              <View style={s.dots}>
                {shown.map((r, i) => <View key={r.id} style={[s.dot, i === index && s.dotActive]} />)}
              </View>
              <Text style={s.pagerHint}>
                {stillReady > 1
                  ? `${stillReady} rewards ready here. Swipe for the next one.`
                  : stillReady === 1
                    ? '1 more reward is still ready here. Swipe to see it.'
                    : 'All used.'}
              </Text>
            </View>
          )}

          {currentUsed && progressLine ? (
            <View style={s.afterRow}>
              <View style={s.afterIcon}>
                <Ionicons name="refresh" size={17} color="#fff" />
              </View>
              <View style={s.afterBody}>
                <Text style={s.afterTitle}>Your next card is under way</Text>
                <Text style={s.afterText}>{progressLine}</Text>
              </View>
            </View>
          ) : null}

          <TouchableOpacity style={s.doneBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={s.doneText}>Done</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(13,27,42,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: SHEET_PAD, paddingTop: 20,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 18 },
  titleText: { flex: 1, minWidth: 0 },
  title: { fontSize: 22, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.5 },
  sub: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 2 },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', ...Shadow.sm,
  },

  pager: { width: TICKET_W, flexGrow: 0 },
  page: { width: TICKET_W },

  ticket: { borderRadius: 22, overflow: 'hidden', backgroundColor: Colors.gold },
  ticketShadow: { ...Shadow.md },
  ticketUsed: { backgroundColor: '#EFE6D0', borderWidth: 1.5, borderColor: '#D9C48C' },
  ticketMain: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  ticketTop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  logo: {
    width: 38, height: 38, borderRadius: 10, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
  },
  logoImg: { width: '100%', height: '100%' },
  shop: { flex: 1, minWidth: 0, fontSize: 11, fontFamily: FontFamily.extrabold, color: GOLD_INK, letterSpacing: 1 },
  expiryPill: { backgroundColor: '#fff', borderRadius: 13, paddingHorizontal: 10, paddingVertical: 5, flexShrink: 0 },
  expiryText: { fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: FontFamily.extrabold, color: GOLD_INK },
  rewardTitle: { fontSize: 32, lineHeight: 36, fontFamily: FontFamily.extrabold, color: GOLD_INK, letterSpacing: -0.8 },
  earned: { fontSize: 13, fontFamily: FontFamily.semibold, color: GOLD_INK, marginTop: 6 },

  perfRow: { height: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  notch: { position: 'absolute', top: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: J.cream },
  notchUsed: { borderWidth: 1.5, borderColor: '#D9C48C' },
  dash: { flex: 1, height: 1, borderTopWidth: 1.5, borderStyle: 'dashed', marginHorizontal: 20 },
  stub: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  stubText: { flex: 1, fontSize: 13, fontFamily: FontFamily.bold, color: GOLD_INK },
  stubCount: { fontSize: 13, fontFamily: FontFamily.bold, color: GOLD_INK },

  // After staff mark it used
  usedInk: { color: '#5C5340' },
  usedStamp: {
    position: 'absolute', right: 16, top: 50,
    borderWidth: 3, borderColor: Colors.success, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center',
    backgroundColor: 'rgba(239,230,208,0.9)',
    transform: [{ rotate: '-12deg' }],
  },
  usedStampTitle: { fontSize: 18, fontFamily: FontFamily.extrabold, color: Colors.success, letterSpacing: 2 },
  usedStampDate: { fontSize: 11, fontFamily: FontFamily.bold, color: Colors.success, letterSpacing: 0.5 },

  pagerFoot: { alignItems: 'center', gap: 8, marginTop: 14 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(26,43,42,0.18)' },
  dotActive: { backgroundColor: J.teal, width: 16 },
  pagerHint: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, textAlign: 'center' },

  afterRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#fff', borderRadius: 16, padding: 14, marginTop: 16, ...Shadow.sm,
  },
  afterIcon: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: J.teal,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  afterBody: { flex: 1, minWidth: 0 },
  afterTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: J.ink, marginBottom: 1 },
  afterText: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft },

  doneBtn: {
    height: 52, borderRadius: 26, backgroundColor: J.teal,
    alignItems: 'center', justifyContent: 'center', marginTop: 20,
  },
  doneText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#fff' },
});
