import { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Dimensions, ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { Colors, FontFamily, Palette as J, Radius, Spacing, Shadow } from '@/constants/theme';
import { getStampIcon } from '@/lib/stampIcons';
import { cardGradient, heroGradient } from '@/lib/cardColor';
import { StampCard } from '@/components/StampCard';
import { TodayAt } from '@/components/TodayAt';
import { PinSheet } from '@/components/PinSheet';
import { RedeemSheet, type RedeemReward } from '@/components/RedeemSheet';
import { earnRule, visitLabelWord } from '@/lib/visitLabel';
import { useMyGiftCards, money } from '@/lib/giftCards';
import { useSpecialsToday, specialForMerchant } from '@/lib/specials';

const { width } = Dimensions.get('window');

// Text and icons on gold
const CLAIM_INK = '#2A1F04';

type RewardTier = {
  id: string;
  stamp_threshold: number;
  reward_title: string;
  sort_order: number;
};

type Membership = {
  id: string;
  current_stamps: number;
  total_stamps_earned: number;
  total_rewards_earned: number;
  last_stamp_at: string | null;
  created_at: string;
  specials_muted?: boolean | null;
  merchants: { id: string; business_name: string; category: string; logo_url: string | null };
  loyalty_cards: {
    id: string;
    reward_description: string | null;
    stamp_count_required: number;
    reward_title: string;
    stamp_icon: string | null;
    card_color: string | null;
    visit_label: string | null;
    reward_tiers: RewardTier[];
  };
};

type StampEvent = {
  id: string;
  created_at: string;
  method: 'phone_number' | 'personal_pin' | 'generated_pin';
  stamp_number: number;
};

type Reward = {
  id: string;
  reward_title: string;
  status: 'pending' | 'redeemed' | 'expired';
  created_at: string;
  expires_at: string;
};

// ── Main Screen ──────────────────────────────────────────────────────────────

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // The rewards on show in the redeem sheet, as they were when it opened
  const [redeeming, setRedeeming] = useState<RedeemReward[] | null>(null);
  const [pinVisible, setPinVisible] = useState(false);

  // Cached like the tab screens: last-known card renders instantly (and
  // offline) while a fresh fetch runs. Fetcher returns null on failure so
  // stale data is kept rather than blanking the screen.
  const { data, isLoading, refresh } = useCachedData<{
    membership: Membership;
    events: StampEvent[];
    pendingReward: Reward | null;
    // Optional: data cached by an older version of the app has no count
    pendingCount?: number;
    pendingRewards?: Reward[];
  }>(`card-detail:${id}`, async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;

      const { data: m, error: mErr } = await supabase
        .from('memberships')
        .select(`id, current_stamps, total_stamps_earned, total_rewards_earned, last_stamp_at, created_at, specials_muted,
          merchants (id, business_name, category, logo_url),
          loyalty_cards (id, reward_description, stamp_count_required, reward_title, stamp_icon, card_color, visit_label)`)
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (mErr || !m) return null;

      const loyaltyCardId = (m as any).loyalty_cards?.id;
      let tiers: RewardTier[] = [];
      if (loyaltyCardId) {
        const { data: tierData } = await supabase
          .from('reward_tiers')
          .select('id, stamp_threshold, reward_title, sort_order')
          .eq('loyalty_card_id', loyaltyCardId)
          .order('sort_order');
        tiers = tierData ?? [];
      }

      const [evRes, rwRes] = await Promise.all([
        supabase.from('stamp_events').select('id, created_at, method, stamp_number')
          .eq('membership_id', id).order('created_at', { ascending: false }).limit(50),
        supabase.from('rewards').select('id, reward_title, status, created_at, expires_at')
          .eq('membership_id', id).eq('status', 'pending')
          // Soonest to expire first: that is the one the claim button opens
          .order('expires_at', { ascending: true }).limit(20),
      ]);
      const pending = (rwRes.data ?? []) as Reward[];

      return {
        membership: { ...m, loyalty_cards: { ...(m as any).loyalty_cards, reward_tiers: tiers } } as unknown as Membership,
        events: evRes.data ?? [],
        pendingReward: pending[0] ?? null,
        pendingCount: pending.length,
        pendingRewards: pending,
      };
    } catch {
      return null;
    }
  });

  const membership = data?.membership ?? null;

  // Today's post from this shop, and the per-shop mute for its pushes
  const { specials: todaySpecials } = useSpecialsToday();
  const todaySpecial = specialForMerchant(todaySpecials, membership?.merchants?.id);
  // An active gift card at this shop, if the customer holds one
  const { active: activeGiftCards } = useMyGiftCards();
  const giftCard = activeGiftCards.find(g => g.merchant_id === membership?.merchants?.id) ?? null;
  const [muted, setMuted] = useState<boolean | null>(null);
  const isMuted = muted ?? !!membership?.specials_muted;
  async function toggleMuted(next: boolean) {
    if (!membership) return;
    setMuted(next);
    const { data: res } = await supabase.rpc('set_specials_muted', { p_merchant_id: membership.merchants.id, p_muted: next });
    if (!(res as any)?.ok) setMuted(!next);
  }
  const events = data?.events ?? [];
  const pendingReward = data?.pendingReward ?? null;
  const pendingCount = data?.pendingCount ?? (pendingReward ? 1 : 0);
  // Soonest to expire first. Data cached by an older version has only the one.
  const pendingRewards = data?.pendingRewards ?? (pendingReward ? [pendingReward] : []);

  if (!membership || !membership.merchants) {
    return (
      <View style={s.loadingScreen}>
        {isLoading ? (
          <ActivityIndicator color="#fff" size="large" />
        ) : (
          <>
            <Text style={s.offlineText}>
              Can't load this card right now.{'\n'}Check your connection and try again.
            </Text>
            <TouchableOpacity style={s.offlineBtn} onPress={refresh} activeOpacity={0.8}>
              <Text style={s.offlineBtnText}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7}>
              <Text style={s.offlineBackText}>Go back</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    );
  }

  const { merchants, loyalty_cards, current_stamps } = membership;
  const totalRequired = loyalty_cards?.stamp_count_required ?? 10;
  const rewardTitle = loyalty_cards?.reward_title ?? '';
  const stampIcon = loyalty_cards?.stamp_icon ?? 'star';
  const memberSince = new Date(membership.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const gradientIndex = id ? id.charCodeAt(0) % Colors.cardGradients.length : 0;
  const gradient = cardGradient(loyalty_cards?.card_color, gradientIndex);
  const cardColor = gradient[0];
  const heroBg = heroGradient(cardColor);
  const EventStampIcon = getStampIcon(stampIcon);

  // History is grouped by the card each stamp went onto. Events arrive newest
  // first and stamp_number restarts on every new card, so a number that goes
  // UP as we walk back in time means we have crossed into the card before.
  const cardRuns: StampEvent[][] = [];
  events.forEach((ev, i) => {
    const newer = events[i - 1];
    if (!newer || ev.stamp_number > newer.stamp_number) cardRuns.push([ev]);
    else cardRuns[cardRuns.length - 1].push(ev);
  });
  // With stamps on the card, the newest run is the card in hand. With none, the
  // newest run is a card that has already been filled.
  const hasOpenCard = current_stamps > 0;
  const groupedEvents = cardRuns.map((items, i) => {
    const filled = !(hasOpenCard && i === 0);
    const label = !filled ? 'This card'
      : i === (hasOpenCard ? 1 : 0) ? (hasOpenCard ? 'Card before' : 'Last card')
      : 'Earlier card';
    return { label, items, filled };
  });

  function when(iso: string) {
    const d = new Date(iso);
    const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${date} · ${time}`;
  }
  function day(iso: string) {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  // What the card asks for, in words: "1 cut = 1 stamp", "Free Haircut after 7 stamps"
  const tiers = [...(loyalty_cards?.reward_tiers ?? [])].sort((a, b) => a.stamp_threshold - b.stamp_threshold);
  const getLines = tiers.length > 0
    ? tiers.map(t => `${t.reward_title} at ${t.stamp_threshold} ${t.stamp_threshold === 1 ? 'stamp' : 'stamps'}`)
    : rewardTitle ? [`${rewardTitle} after ${totalRequired} ${totalRequired === 1 ? 'stamp' : 'stamps'}`] : [];
  const shownStamps = Math.min(current_stamps, totalRequired);
  const unitWord = /^\s*[$\d]/.test(loyalty_cards?.visit_label ?? '') ? null : loyalty_cards?.visit_label;
  const nextStampLine = shownStamps < totalRequired
    ? `Your next stamp is number ${shownStamps + 1} of ${totalRequired}.`
    : undefined;
  const earnedWith = `with ${totalRequired} ${visitLabelWord(unitWord, totalRequired)}`;
  const progressLine = `${shownStamps} of ${totalRequired} ${visitLabelWord(unitWord, totalRequired)} so far.`;

  const claimSub = pendingReward
    ? `${pendingCount > 1 ? `${pendingCount} rewards ready · first expires` : 'Ready now · expires'} ${
        new Date(pendingReward.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    : '';

  return (
    <View style={[s.root, { backgroundColor: heroBg[1] }]}>

      {/* Nav row: stays put while the card and its history scroll under it */}
      <View style={[s.navBar, { paddingTop: insets.top + 14, backgroundColor: heroBg[0] }]}>
        <View style={s.nav}>
          <View style={{ width: 36 }} />
          <Text style={s.navTitle} numberOfLines={1}>{merchants.business_name}</Text>
          {/* X is a hard exit to the main tabs, not another back button */}
          <TouchableOpacity
            style={s.closeBtn}
            onPress={() => {
              if (router.canDismiss()) router.dismissAll();
              else router.replace('/(tabs)');
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="close" size={16} color="rgba(255,255,255,0.85)" />
          </TouchableOpacity>
        </View>
      </View>

      {/* One scroll for the whole screen: the hero holds enough buttons now
          that a fixed hero would leave the history a sliver on a small phone */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        contentContainerStyle={s.scroll}
      >
      {/* ── Hero gradient ──────────────────────────── */}
      <LinearGradient
        colors={heroBg}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={s.hero}
      >
        {/* Radial glow behind card — mimics the reference's center light */}
        <View style={[s.glowOrb, { backgroundColor: cardColor }]} />

        {/* Floating loyalty card — same shared card as the wallet */}
        <View style={s.floatingCardWrap}>
          <StampCard
            businessName={merchants.business_name}
            category={merchants.category}
            currentStamps={current_stamps}
            totalRequired={totalRequired}
            rewardTitle={rewardTitle}
            cardColor={loyalty_cards?.card_color}
            gradientIndex={gradientIndex}
            logoUrl={merchants.logo_url}
            stampIcon={stampIcon}
            visitLabel={loyalty_cards?.visit_label}
            readyCount={pendingCount}
            showCount
          />
        </View>

        {/* A reward that is ready is the main thing to do on this screen */}
        {pendingReward && (
          <TouchableOpacity style={s.claim} onPress={() => setRedeeming(pendingRewards)} activeOpacity={0.85}>
            <Ionicons name="gift" size={22} color={CLAIM_INK} />
            <View style={s.claimText}>
              <Text style={s.claimTitle} numberOfLines={1}>Claim your {pendingReward.reward_title}</Text>
              <Text style={s.claimSub} numberOfLines={1}>{claimSub}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={CLAIM_INK} />
          </TouchableOpacity>
        )}

        {/* The PIN, without leaving the card: it is how the next stamp is earned */}
        <TouchableOpacity style={s.pinBtn} onPress={() => setPinVisible(true)} activeOpacity={0.85}>
          <View style={s.pinBtnIcon}>
            <Ionicons name="key-outline" size={17} color={J.teal} />
          </View>
          <View style={s.claimText}>
            <Text style={s.pinBtnTitle}>Show my PIN</Text>
            <Text style={s.pinBtnSub} numberOfLines={1}>Say it when you pay to get your next stamp</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={J.inkSoft} />
        </TouchableOpacity>

        {/* Shop details, and the switch for this shop's posts */}
        <View style={s.chips}>
          <TouchableOpacity
            style={s.chip}
            // replace, not push: card <-> merchant details are siblings, and
            // stacking copies traps users in a long chain of back-presses
            onPress={() => router.replace(`/discover/${merchants.id}`)}
            activeOpacity={0.75}
          >
            <Ionicons name="storefront-outline" size={17} color="#fff" />
            <Text style={s.chipText}>Shop details</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.chip}
            onPress={() => toggleMuted(!isMuted)}
            activeOpacity={0.75}
            accessibilityRole="switch"
            accessibilityState={{ checked: !isMuted }}
            accessibilityLabel="Posts from this shop"
            accessibilityHint="Specials and updates, at most one a day. Other shops aren't affected."
          >
            <Ionicons name={isMuted ? 'notifications-off-outline' : 'notifications-outline'} size={17} color="#fff" />
            <Text style={s.chipText}>{isMuted ? 'Posts off' : 'Posts on'}</Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* ── White bottom sheet ─────────────────────── */}
      <View style={[s.sheet, s.sheetScroll, { paddingBottom: insets.bottom + 32 }]}>

          {/* A gift card at this shop: the balance, and the way to the code */}
          {giftCard && (
            <TouchableOpacity style={s.giftRow} onPress={() => router.push(`/gift/${giftCard.id}`)} activeOpacity={0.85}>
              <View style={s.giftIcon}>
                <Ionicons name="gift" size={18} color={Colors.goldDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.giftTitle}>{money(giftCard.balance_cents)} gift card balance</Text>
                <Text style={s.giftSub}>Tap to show your code at the counter</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={J.inkMuted} />
            </TouchableOpacity>
          )}

          {todaySpecial && (
            <View style={{ marginBottom: 16 }}>
              <TodayAt special={todaySpecial} />
            </View>
          )}

          {/* Stats, on one line */}
          <View style={s.statsRow}>
            <Text style={s.stat}>
              <Text style={s.statNum}>{membership.total_stamps_earned}</Text>
              {membership.total_stamps_earned === 1 ? ' stamp' : ' stamps'}
            </Text>
            <Text style={s.stat}>·</Text>
            <Text style={s.stat}>
              <Text style={s.statNum}>{membership.total_rewards_earned}</Text>
              {membership.total_rewards_earned === 1 ? ' reward' : ' rewards'}
            </Text>
            <Text style={s.stat}>·</Text>
            <Text style={s.stat}>since {memberSince}</Text>
          </View>

          {/* The rules of this card, as plain facts */}
          <Text style={[s.groupLabel, s.groupLabelFirst]}>How this card works</Text>
          <View style={s.facts}>
            <View style={s.factRow}>
              <Text style={s.factLabel}>You earn</Text>
              <Text style={s.factValue}>{earnRule(loyalty_cards?.visit_label)}</Text>
            </View>
            {getLines.length > 0 && (
              <View style={s.factRow}>
                <Text style={s.factLabel}>You get</Text>
                <View style={s.factValues}>
                  {getLines.map(line => <Text key={line} style={s.factLine}>{line}</Text>)}
                </View>
              </View>
            )}
            <View style={[s.factRow, !loyalty_cards?.reward_description && s.factRowLast]}>
              <Text style={s.factLabel}>Good at</Text>
              <Text style={s.factValue}>{merchants.business_name}</Text>
            </View>
            {loyalty_cards?.reward_description ? (
              <View style={[s.factRow, s.factRowLast]}>
                <Text style={s.factLabel}>Details</Text>
                <Text style={s.factValue}>{loyalty_cards.reward_description}</Text>
              </View>
            ) : null}
          </View>

          {/* Stamp history */}
          {events.length === 0 ? (
            <View style={s.emptyWrap}>
              <View style={s.emptyIconBox}>
                <Ionicons name="time-outline" size={28} color={Colors.textMuted} />
              </View>
              <Text style={s.emptyTitle}>No stamps yet</Text>
              <Text style={s.emptyBody}>Your stamp history will appear here after your first visit</Text>
            </View>
          ) : groupedEvents.map((group, g) => {
            // The stamp that filled a card is the newest one in its run
            const top = group.items[0];
            const showFilled = group.filled && top.stamp_number >= totalRequired;
            return (
              <View key={top.id} style={s.group}>
                {/* The gold line sits between two cards: above the card it closed */}
                {showFilled && (
                  <View style={s.filledRow}>
                    <Ionicons name="gift-outline" size={17} color={FILLED_INK} />
                    <Text style={s.filledText} numberOfLines={1}>Card filled{rewardTitle ? `: ${rewardTitle} earned` : ''}</Text>
                    <Text style={s.filledDate}>{day(top.created_at)}</Text>
                  </View>
                )}
                <Text style={s.groupLabel}>{group.label}</Text>
                <View style={s.eventCard}>
                  {group.items.map((ev, n) => (
                    <View key={ev.id} style={[s.eventRow, n === group.items.length - 1 && s.eventRowLast]}>
                      <View style={s.eventIcon}>
                        <EventStampIcon size={16} strokeWidth={2} color={J.teal} />
                      </View>
                      <Text style={s.eventTitle} numberOfLines={1}>
                        {ev.stamp_number <= totalRequired
                          ? `Stamp ${ev.stamp_number} of ${totalRequired}`
                          : `Stamp ${ev.stamp_number}`}
                      </Text>
                      <Text style={s.eventSub}>{when(ev.created_at)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
      </View>
      </ScrollView>

      <RedeemSheet
        rewards={redeeming}
        shopName={merchants.business_name}
        logoUrl={merchants.logo_url}
        earnedWith={earnedWith}
        pendingIds={pendingRewards.map(r => r.id)}
        progressLine={progressLine}
        onClose={() => setRedeeming(null)}
      />
      <PinSheet
        visible={pinVisible}
        onClose={() => setPinVisible(false)}
        shopName={merchants.business_name}
        nextStampLine={nextStampLine}
      />
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

// Text on the pale gold "card filled" line
const FILLED_INK = '#5A4310';
// The soft lift under a white card on the cream sheet
const WHITE_CARD_SHADOW = {
  shadowColor: '#1A2B2A', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1,
} as const;

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#060f14' },
  loadingScreen: { flex: 1, backgroundColor: '#060f14', alignItems: 'center', justifyContent: 'center' },
  offlineText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 20,
    paddingHorizontal: 40,
  },
  offlineBtn: {
    height: 46,
    paddingHorizontal: 28,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  offlineBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
  offlineBackText: { fontSize: 13, fontFamily: FontFamily.medium, color: 'rgba(255,255,255,0.55)' },

  // Hero
  navBar: { paddingHorizontal: 24 },
  scroll: { flexGrow: 1 },
  hero: { paddingHorizontal: 24, paddingTop: 4, paddingBottom: 36, overflow: 'hidden' },
  glowOrb: {
    position: 'absolute',
    alignSelf: 'center',
    top: '15%',
    width: 280,
    height: 280,
    borderRadius: 140,
    opacity: 0.18,
  },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  navTitle: { fontSize: 16, fontFamily: FontFamily.semibold, color: 'rgba(255,255,255,0.9)', flex: 1, textAlign: 'center' },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center', justifyContent: 'center',
  },

  // Floating card
  floatingCardWrap: {
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.55,
    shadowRadius: 32,
    elevation: 18,
  },

  // Claim button: gold, full width, only when a reward is waiting
  claim: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Colors.gold, borderRadius: 18,
    paddingHorizontal: 16, paddingVertical: 13, marginTop: 14,
  },
  claimText: { flex: 1, minWidth: 0 },
  claimTitle: { fontSize: 15, fontFamily: FontFamily.extrabold, color: CLAIM_INK, letterSpacing: -0.2 },
  claimSub: { fontSize: 12, fontFamily: FontFamily.semibold, color: CLAIM_INK, opacity: 0.8, marginTop: 1 },

  // Show my PIN: white, so it reads as the standing action under the gold one
  pinBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#fff', borderRadius: 18,
    paddingHorizontal: 16, paddingVertical: 13, marginTop: 12,
  },
  pinBtnIcon: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,96,90,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  pinBtnTitle: { fontSize: 15, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.2 },
  pinBtnSub: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft, marginTop: 1 },

  // Shop details and the posts switch, side by side
  chips: { flexDirection: 'row', gap: 10, marginTop: 12 },
  chip: {
    flex: 1, height: 44, borderRadius: 14,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  chipText: { fontSize: 13, lineHeight: 17, includeFontPadding: false, fontFamily: FontFamily.bold, color: '#fff' },

  // Bottom sheet
  sheet: {
    flexGrow: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    marginTop: -20,
  },
  sheetScroll: { paddingHorizontal: 16, paddingTop: 20 },

  // Stats: one centred line
  statsRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'baseline', gap: 8, marginBottom: 4 },
  stat: { fontSize: 13, fontFamily: FontFamily.medium, color: J.inkSoft },
  statNum: { fontSize: 13, fontFamily: FontFamily.extrabold, color: J.ink },

  // Success
  successBanner: {
    flexDirection: 'row', gap: 8, alignItems: 'center',
    backgroundColor: Colors.successMuted, borderRadius: 12,
    padding: 14, marginBottom: 20,
  },
  successText: { fontSize: 13, fontFamily: FontFamily.semibold, color: Colors.success },

  giftRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#fff', borderRadius: 18, padding: 14, marginBottom: 16,
    borderWidth: 1.5, borderColor: 'rgba(212,168,67,0.6)',
  },
  giftIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(212,168,67,0.18)', alignItems: 'center', justifyContent: 'center' },
  giftTitle: { fontSize: 14, fontFamily: FontFamily.extrabold, color: J.ink },
  giftSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 2 },
  // How this card works: label on the left, the fact on the right
  facts: {
    backgroundColor: '#fff', borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 4,
    ...WHITE_CARD_SHADOW,
  },
  factRow: {
    flexDirection: 'row', justifyContent: 'space-between', gap: 16,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EFE8D8',
  },
  factRowLast: { borderBottomWidth: 0 },
  factLabel: { fontSize: 14, fontFamily: FontFamily.regular, color: J.inkSoft },
  factValues: { flex: 1, alignItems: 'flex-end', gap: 4 },
  factLine: { fontSize: 14, fontFamily: FontFamily.bold, color: J.ink, textAlign: 'right' },
  factValue: { flex: 1, fontSize: 14, fontFamily: FontFamily.bold, color: J.ink, textAlign: 'right' },

  // History, grouped by card
  group: {},
  groupLabel: {
    fontSize: 11, fontFamily: FontFamily.bold,
    color: J.inkSoft, textTransform: 'uppercase', letterSpacing: 1,
    marginTop: 18, marginBottom: 8,
  },
  groupLabelFirst: { marginTop: 14 },
  eventCard: {
    backgroundColor: '#fff', borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 4,
    ...WHITE_CARD_SHADOW,
  },
  eventRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EFE8D8',
  },
  eventRowLast: { borderBottomWidth: 0 },
  eventIcon: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: '#E3EFED',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  eventTitle: { flex: 1, minWidth: 0, fontSize: 14, fontFamily: FontFamily.bold, color: J.ink },
  eventSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft },
  // The line where a card was filled and a reward earned
  filledRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#F6E9C6', borderRadius: 14,
    paddingVertical: 11, paddingHorizontal: 16, marginTop: 8,
  },
  filledText: { flex: 1, minWidth: 0, fontSize: 13, fontFamily: FontFamily.bold, color: FILLED_INK },
  filledDate: { fontSize: 12, fontFamily: FontFamily.regular, color: FILLED_INK },

  // Empty
  emptyWrap: { alignItems: 'center', paddingVertical: 48, gap: 10 },
  emptyIconBox: {
    width: 64, height: 64, borderRadius: 16,
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1.5, borderColor: Colors.border,
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontFamily: FontFamily.semibold, color: Colors.text },
  emptyBody: { fontSize: 13, fontFamily: FontFamily.regular, color: Colors.textMuted, textAlign: 'center', maxWidth: 240 },

  // Modals
  cellRow: { flexDirection: 'row', gap: Spacing.sm, marginVertical: Spacing.sm },
  cell: {
    width: 44, height: 54, borderRadius: Radius.lg,
    backgroundColor: Colors.surfaceSecondary, borderWidth: 1.5, borderColor: Colors.border,
    alignItems: 'center', justifyContent: 'center', ...Shadow.sm,
  },
  cellFilled: { borderColor: J.teal, backgroundColor: 'rgba(0,96,90,0.08)' },
  cellActive: { borderColor: J.teal, borderWidth: 2 },
  cellError: { borderColor: Colors.danger, backgroundColor: Colors.dangerMuted },
  cellText: { fontSize: 22, fontFamily: FontFamily.bold, color: Colors.text },
  pinError: { fontSize: 12, fontFamily: FontFamily.medium, color: Colors.danger, textAlign: 'center' },
  numpad: { display: 'flex', flexDirection: 'row', flexWrap: 'wrap', width: '100%', gap: Spacing.sm, justifyContent: 'center' },
  numKey: {
    width: (width - Spacing.xxl * 2 - Spacing.sm * 2) / 3, height: 52,
    borderRadius: Radius.lg, backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center',
  },
  numKeyEmpty: { width: (width - Spacing.xxl * 2 - Spacing.sm * 2) / 3, height: 52 },
  numKeyDel: { backgroundColor: Colors.background },
  numKeyText: { fontSize: 20, fontFamily: FontFamily.bold, color: Colors.text },
  numKeyDelText: { fontSize: 16, color: Colors.textSecondary },
  cancelBtn: { marginTop: Spacing.sm, padding: Spacing.md },
  cancelText: { fontSize: 14, fontFamily: FontFamily.semibold, color: Colors.textMuted },

});
