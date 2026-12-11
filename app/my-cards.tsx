import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  LinearTransition,
  withDelay,
  withSpring,
  withTiming,
  type EntryExitAnimationFunction,
} from 'react-native-reanimated';

// Entrance: spring ONLY the slide (that's the bounce) and plain-time the
// opacity — springing opacity makes it oscillate, which reads as a white
// flash on the card mid-bounce.
function cardEntrance(delay: number): EntryExitAnimationFunction {
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ translateY: 24 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: 220 })),
        transform: [
          { translateY: withDelay(delay, withSpring(0, { damping: 18, stiffness: 160 })) },
        ],
      },
    };
  };
}
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { cardGradient } from '@/lib/cardColor';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';
import { StampCard } from '@/components/StampCard';
import { PinSheet } from '@/components/PinSheet';

type Filter = 'all' | 'ready' | 'progress';

type Membership = {
  id: string;
  current_stamps: number;
  last_stamp_at: string | null;
  merchants: { id: string; business_name: string; category: string; logo_url: string | null };
  loyalty_cards: { stamp_count_required: number; reward_title: string; stamp_icon: string | null; card_color: string | null; visit_label: string | null } | null;
  // Rewards earned here and not yet used. Optional: data cached by an older
  // version of the app has no such field, and reads as none.
  ready_count?: number;
};

// How far along a card is, 0 to 1
function progressOf(m: Membership): number {
  const need = m.loyalty_cards?.stamp_count_required ?? 10;
  return need > 0 ? Math.min(m.current_stamps, need) / need : 0;
}

export default function MyCardsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [pinVisible, setPinVisible] = useState(false);

  const { data: cardsData, isLoading } = useCachedData('my-cards', async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: ms } = await supabase
      .from('memberships')
      .select(`id, current_stamps, last_stamp_at, merchants (id, business_name, category, logo_url), loyalty_cards (stamp_count_required, reward_title, stamp_icon, card_color, visit_label)`)
      .eq('user_id', user.id)
      .order('last_stamp_at', { ascending: false });

    const list = ((ms as any) ?? []) as Membership[];
    if (list.length === 0) return list;

    // Rewards waiting at each shop. If this read fails the cards still show,
    // just without their gold tags.
    const { data: pending } = await supabase
      .from('rewards')
      .select('membership_id')
      .eq('status', 'pending')
      .in('membership_id', list.map(m => m.id));
    const ready: Record<string, number> = {};
    for (const r of (pending ?? []) as { membership_id: string | null }[]) {
      if (r?.membership_id) ready[r.membership_id] = (ready[r.membership_id] ?? 0) + 1;
    }
    return list.map(m => ({ ...m, ready_count: ready[m.id] ?? 0 }));
  });

  // A card with a reward waiting comes first, then the cards closest to their
  // reward. Ties keep the server's order: most recently stamped first.
  const allCards = [...(cardsData ?? [])]
    // A card whose shop did not resolve (hidden, deleted, stale cache) is skipped
    .filter(m => m?.merchants)
    .map((m, order) => ({ m, order }))
    .sort((a, b) =>
      ((b.m.ready_count ?? 0) > 0 ? 1 : 0) - ((a.m.ready_count ?? 0) > 0 ? 1 : 0)
      || progressOf(b.m) - progressOf(a.m)
      || a.order - b.order)
    .map(x => x.m);
  const readyTotal = allCards.reduce((n, m) => n + (m.ready_count ?? 0), 0);
  const loaded = !isLoading;

  // Pills narrow the stack. A pill with nothing behind it is not shown, and
  // with only "All" left the row goes away.
  const isReady = (m: Membership) => (m.ready_count ?? 0) > 0;
  const isProgress = (m: Membership) => !isReady(m) && m.current_stamps > 0;
  const readyCards = allCards.filter(isReady).length;
  const progressCards = allCards.filter(isProgress).length;
  const pills = ([
    { key: 'all', label: 'All', count: allCards.length },
    { key: 'ready', label: 'Reward ready', count: readyCards },
    { key: 'progress', label: 'In progress', count: progressCards },
  ] as { key: Filter; label: string; count: number }[]).filter(p => p.key === 'all' || p.count > 0);
  // A filter whose cards have all gone falls back to All
  const activeFilter: Filter = pills.some(p => p.key === filter) ? filter : 'all';
  const memberships = activeFilter === 'ready' ? allCards.filter(isReady)
    : activeFilter === 'progress' ? allCards.filter(isProgress)
    : allCards;

  // Derived, not set-in-an-effect: the first card must be expanded on its
  // very first render, or the layout spring animates the late expansion
  // (visible as the card's bottom stretching during the entrance bounce).
  const activeId = (expandedId && memberships.some(m => m.id === expandedId))
    ? expandedId
    : memberships[0]?.id ?? null;

  return (
    <View style={s.root}>
      {/* Top bar */}
      <View style={[s.topBar, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={s.backBtn}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={20} color={J.teal} />
        </TouchableOpacity>
        <View style={s.titleWrap}>
          <Text style={s.title}>My Cards</Text>
          {loaded && allCards.length === 0 && <Text style={s.subtitle}>No cards yet</Text>}
          {allCards.length > 0 && (
            <Text style={s.subtitle}>
              {allCards.length === 1 ? '1 card' : `${allCards.length} cards`}
              {readyTotal > 0 && (
                <Text style={s.subtitleReady}>
                  {' · '}{readyTotal === 1 ? '1 reward ready' : `${readyTotal} rewards ready`}
                </Text>
              )}
            </Text>
          )}
        </View>
      </View>

      {/* Filter pills: explicit height and no shrink, or Android clips them */}
      {pills.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.pillScroll}
          contentContainerStyle={s.pillRow}
        >
          {pills.map(p => {
            const on = p.key === activeFilter;
            return (
              <TouchableOpacity
                key={p.key}
                style={[s.pill, on && s.pillOn]}
                onPress={() => setFilter(p.key)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[s.pillText, on && s.pillTextOn]}>{p.label} {p.count}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        // Room at the bottom for the PIN pill that floats over the list
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]}
      >
        {loaded && allCards.length === 0 ? (
          <View>
            {/* The outline of the card they are about to get */}
            <View style={s.ghostCard}>
              <View style={s.ghostHeader}>
                <View style={s.ghostLogo}>
                  <Ionicons name="storefront-outline" size={19} color={J.inkSoft} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.ghostName}>Your first card</Text>
                  <Text style={s.ghostSub}>It lands here after your first stamp</Text>
                </View>
              </View>
              <View style={s.ghostRow}>
                {[0, 1, 2, 3, 4, 5].map(i => <View key={i} style={s.ghostStamp} />)}
                <View style={[s.ghostStamp, s.ghostGift]}>
                  <Ionicons name="gift" size={16} color={Colors.goldDark} />
                </View>
              </View>
            </View>

            <Text style={s.emptyTitle}>Get your first stamp</Text>
            <Text style={s.emptyBody}>
              Say your Stampd PIN when you pay at any shop on Stampd. The shop's card is added here for you, with your first stamp on it.
            </Text>
            <TouchableOpacity
              style={s.emptyButton}
              onPress={() => router.navigate('/(tabs)/discover')}
              activeOpacity={0.85}
            >
              <Ionicons name="compass-outline" size={18} color="#fff" />
              <Text style={s.emptyButtonText}>Find shops near you</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.emptyButtonAlt} onPress={() => setPinVisible(true)} activeOpacity={0.85}>
              <Ionicons name="key-outline" size={18} color={J.ink} />
              <Text style={s.emptyButtonAltText}>Show my PIN</Text>
            </TouchableOpacity>
          </View>
        ) : (
          memberships.map((m, i) => {
            const expanded = activeId === m.id;
            const isLast = i === memberships.length - 1;
            // Wrapper wears the card's own color: the spring overshoot briefly
            // exceeds the painted content, and an unpainted strip flashes
            // white — brand-colored wrapper makes it invisible.
            const brand = cardGradient(m.loyalty_cards?.card_color, i)[0];
            return (
              <Animated.View
                key={m.id}
                layout={LinearTransition.springify().damping(18)}
                entering={cardEntrance(i * 60)}
                style={{
                  // Expanded card rides ABOVE its neighbors — otherwise the
                  // next card's white logo tile slides over it mid-bounce
                  zIndex: expanded ? memberships.length + 1 : i + 1,
                  backgroundColor: brand,
                  borderRadius: 20,
                  overflow: 'hidden',
                  // Collapsed cards tuck under the next one, wallet-style
                  marginBottom: expanded ? 16 : isLast ? 0 : -10,
                }}
              >
                <StampCard
                  businessName={m.merchants.business_name}
                  category={m.merchants.category}
                  currentStamps={m.current_stamps}
                  totalRequired={m.loyalty_cards?.stamp_count_required ?? 10}
                  rewardTitle={m.loyalty_cards?.reward_title ?? ''}
                  cardColor={m.loyalty_cards?.card_color}
                  gradientIndex={i}
                  logoUrl={m.merchants.logo_url}
                  stampIcon={m.loyalty_cards?.stamp_icon}
                  visitLabel={m.loyalty_cards?.visit_label}
                  readyCount={m.ready_count ?? 0}
                  showCount
                  collapsed={!expanded}
                  onPress={() => (expanded ? router.navigate(`/card/${m.id}`) : setExpandedId(m.id))}
                />
              </Animated.View>
            );
          })
        )}

        {/* The stack ends with the way to more cards */}
        {allCards.length > 0 && (
          <TouchableOpacity
            style={s.moreTile}
            onPress={() => router.navigate('/(tabs)/discover')}
            activeOpacity={0.8}
          >
            <View style={s.moreIcon}>
              <Ionicons name="add" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.moreTitle}>Find more shops</Text>
              <Text style={s.moreSub}>Your first stamp at a shop adds its card here</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={J.inkSoft} />
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* The PIN stays one tap away while you look through your cards */}
      {allCards.length > 0 && (
        <View style={[s.pinDock, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
          <TouchableOpacity style={s.pinPill} onPress={() => setPinVisible(true)} activeOpacity={0.9}>
            <Ionicons name="key-outline" size={18} color="#fff" />
            <Text style={s.pinPillText}>Show my PIN</Text>
          </TouchableOpacity>
        </View>
      )}

      <PinSheet visible={pinVisible} onClose={() => setPinVisible(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.cream },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.sm,
  },
  titleWrap: { flex: 1, minWidth: 0 },
  title: {
    fontSize: 22,
    fontFamily: FontFamily.extrabold,
    color: J.ink,
    letterSpacing: -0.5,
  },
  subtitle: { fontSize: 13, fontFamily: FontFamily.semibold, color: J.inkSoft, marginTop: 1 },
  subtitleReady: { fontFamily: FontFamily.bold, color: Colors.goldDark },

  content: { paddingHorizontal: 20, paddingTop: 8 },

  pillScroll: { height: 34, flexGrow: 0, flexShrink: 0, marginBottom: 14 },
  pillRow: { paddingHorizontal: 20, gap: 8, alignItems: 'center' },
  pill: {
    height: 34, borderRadius: 17, paddingHorizontal: 14,
    backgroundColor: '#fff', borderWidth: 1, borderColor: J.line,
    alignItems: 'center', justifyContent: 'center',
  },
  pillOn: { backgroundColor: J.teal, borderColor: J.teal },
  pillText: { fontSize: 13, lineHeight: 17, includeFontPadding: false, fontFamily: FontFamily.semibold, color: J.ink },
  pillTextOn: { fontFamily: FontFamily.bold, color: '#fff' },

  moreTile: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(26,43,42,0.28)',
    borderRadius: 20, paddingVertical: 14, paddingHorizontal: 16, marginTop: 14,
  },
  moreIcon: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: J.teal,
    alignItems: 'center', justifyContent: 'center',
  },
  moreTitle: { fontSize: 15, fontFamily: FontFamily.extrabold, color: J.ink },
  moreSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 1 },

  pinDock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pinPill: {
    height: 52, borderRadius: 26, paddingHorizontal: 26,
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: J.ink,
    shadowColor: '#0f1c20', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.28, shadowRadius: 14, elevation: 8,
  },
  pinPillText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#fff' },

  // No cards yet: the outline of a card, then how to get one
  ghostCard: {
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(26,43,42,0.28)',
    borderRadius: 20, padding: 16, marginTop: 4, marginBottom: 24,
  },
  ghostHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  ghostLogo: {
    width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(26,43,42,0.07)',
    alignItems: 'center', justifyContent: 'center',
  },
  ghostName: { fontSize: 16, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.3 },
  ghostSub: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft, marginTop: 2 },
  ghostRow: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  ghostStamp: {
    flex: 1, maxWidth: 42, aspectRatio: 1, borderRadius: 21,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(26,43,42,0.28)',
    alignItems: 'center', justifyContent: 'center',
  },
  ghostGift: { borderWidth: 0, backgroundColor: Colors.goldMuted },
  emptyTitle: {
    fontSize: 22, fontFamily: FontFamily.extrabold, color: J.ink,
    letterSpacing: -0.5, textAlign: 'center', marginBottom: 8,
  },
  emptyBody: {
    fontSize: 15, fontFamily: FontFamily.regular, color: J.inkSoft,
    textAlign: 'center', lineHeight: 22, paddingHorizontal: 12, marginBottom: 24,
  },
  emptyButton: {
    height: 52, borderRadius: 26, backgroundColor: J.teal,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  emptyButtonText: { fontSize: 16, fontFamily: FontFamily.bold, color: '#fff' },
  emptyButtonAlt: {
    height: 52, borderRadius: 26, backgroundColor: '#fff', marginTop: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    ...Shadow.sm,
  },
  emptyButtonAltText: { fontSize: 16, fontFamily: FontFamily.bold, color: J.ink },
});
