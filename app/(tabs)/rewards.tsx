import { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, Dimensions, NativeSyntheticEvent, NativeScrollEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { IconMessageDots, IconRubberStamp, IconTicket } from '@tabler/icons-react-native';
import { RedeemSheet } from '@/components/RedeemSheet';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { maybeAskForReview } from '@/lib/review';
import { cardGradient, shadeColor } from '@/lib/cardColor';
import { visitLabelWord } from '@/lib/visitLabel';
import { useMyGiftCards, money, shareGiftCard } from '@/lib/giftCards';
import { Colors, FontFamily, Palette as J, Radius, Spacing, Shadow } from '@/constants/theme';

type Reward = {
  id: string;
  reward_title: string;
  status: 'pending' | 'redeemed' | 'expired';
  created_at: string;
  expires_at: string;
  merchants: {
    // Optional: data cached by an older version of the app has neither
    id?: string;
    logo_url?: string | null;
    business_name: string;
    category: string;
    loyalty_cards: { card_color: string | null }[];
  };
};

// A reward still being worked toward: the shop, what it is, how far off
type Upcoming = {
  membership_id: string;
  business_name: string;
  logo_url: string | null;
  card_color: string | null;
  reward_title: string;
  left: number;
  visit_label: string | null;
};

// How it works, for someone with no cards yet. One icon per idea, none of
// them the key or the gift that already appear all over this tab.
const STEPS = [
  { Icon: IconMessageDots, tint: 'rgba(0,96,90,0.10)', ink: J.teal, label: 'Say your PIN', desc: 'Give the cashier your Stampd PIN when you pay.' },
  { Icon: IconRubberStamp, tint: J.teal, ink: '#fff', label: 'Collect stamps', desc: 'Each visit puts a stamp on that shop\'s card.' },
  { Icon: IconTicket, tint: Colors.goldMuted, ink: Colors.goldDark, label: 'Claim your reward', desc: 'Card full? The reward shows up here, ready to use.' },
];

type NextUp = {
  business_name: string;
  reward_title: string;
  left: number;
  visit_label: string | null;
} | null;

const SCREEN_W = Dimensions.get('window').width;
// Narrower than the sheet so the next ticket peeks in — the visual cue that
// there's more to swipe
const TICKET_W = SCREEN_W - 64;
const TICKET_GAP = 12;

function brandOf(r: Reward): string {
  const color = r.merchants.loyalty_cards?.[0]?.card_color;
  return cardGradient(color, r.merchants.business_name.charCodeAt(0))[0];
}

// Two rewards from the same shop. Older cached data has no shop id, so the
// name stands in.
function sameShop(a: Reward, b: Reward): boolean {
  return a.merchants?.id && b.merchants?.id
    ? a.merchants.id === b.merchants.id
    : a.merchants?.business_name === b.merchants?.business_name;
}

function isLight(hex: string): boolean {
  const num = parseInt(hex.replace('#', ''), 16);
  const brightness = (0.299 * ((num >> 16) & 0xff) + 0.587 * ((num >> 8) & 0xff) + 0.114 * (num & 0xff)) / 255;
  return brightness > 0.45;
}

export default function RewardsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The rewards on show in the redeem sheet, as they were when it opened
  const [redeeming, setRedeeming] = useState<Reward[] | null>(null);
  const [ticketIndex, setTicketIndex] = useState(0);

  const onTicketScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / (TICKET_W + TICKET_GAP));
    if (idx !== ticketIndex) setTicketIndex(idx);
  };

  const { data: rwData, isLoading: loading } = useCachedData('rewards', async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const [{ data: rw }, { data: ms }] = await Promise.all([
      supabase
        .from('rewards')
        .select(`id, reward_title, status, created_at, expires_at, merchants (id, business_name, category, logo_url, loyalty_cards (card_color))`)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('memberships')
        .select(`id, current_stamps, merchants (business_name, logo_url), loyalty_cards (stamp_count_required, reward_title, visit_label, card_color)`)
        .eq('user_id', user.id),
    ]);

    // A reward whose shop did not resolve (hidden or deleted) is skipped
    const all = (((rw as any) ?? []) as Reward[]).filter(r => r?.merchants);

    // Closest incomplete card, for the empty-state nudge
    const candidates = ((ms as any) ?? [])
      .filter((m: any) => m?.merchants && m?.loyalty_cards)
      .map((m: any) => {
        const required = m.loyalty_cards?.stamp_count_required ?? 10;
        return {
          membership_id: m.id,
          logo_url: m.merchants?.logo_url ?? null,
          card_color: m.loyalty_cards?.card_color ?? null,
          business_name: m.merchants?.business_name ?? '',
          reward_title: m.loyalty_cards?.reward_title ?? 'a reward',
          left: required - m.current_stamps,
          visit_label: m.loyalty_cards?.visit_label ?? null,
        };
      })
      .filter((c: any) => c.left > 0)
      .sort((a: any, b: any) => a.left - b.left);

    return {
      rewards: all.filter(r => r.status === 'pending'),
      history: all.filter(r => r.status !== 'pending'),
      nextUp: (candidates[0] ?? null) as NextUp,
      // The two closest, for the Coming up list
      comingUp: candidates.slice(0, 2) as Upcoming[],
      cardCount: ((ms as any) ?? []).length as number,
    };
  });

  // Filtered here too: rewards cached by an older version were never filtered
  const rewards = (rwData?.rewards ?? []).filter(r => r?.merchants);
  const history = (rwData?.history ?? []).filter(r => r?.merchants);
  const nextUp = rwData?.nextUp ?? null;
  // Both are missing from data cached by an older version of the app
  const comingUp = (rwData?.comingUp ?? []).filter(c => c?.membership_id);
  const hasCards = (rwData?.cardCount ?? 0) > 0 || !!nextUp;
  // Gift cards live here too: the ones you hold, the ones you've sent, and
  // the way in for a code someone gave you
  const { held: giftHeld, sent: giftSent } = useMyGiftCards();
  const giftRows = [...giftHeld.filter(g => g.status === 'active'), ...giftSent];

  const pendingCount = rewards.length;

  // Ask for a rating after the full loop pays off: the user has actually
  // redeemed a reward. Fires at most once ever (Google throttles further).
  const hasRedeemed = history.some(r => r.status === 'redeemed');
  useEffect(() => {
    if (hasRedeemed) maybeAskForReview();
  }, [hasRedeemed]);

  return (
    <View style={s.root}>
      {/* Teal header */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <View style={s.headerRow}>
          <View>
            <Text style={s.headerEyebrow}>Your earned rewards</Text>
            <Text style={s.headerTitle}>Rewards</Text>
          </View>
          <View style={s.headerIcon}>
            <Ionicons name="trophy" size={20} color={Colors.gold} />
          </View>
        </View>

        {/* Two stat cards, matching the home header */}
        <View style={s.statsRow}>
          <View style={s.statCard}>
            <View style={s.statTop}>
              <Ionicons name="gift" size={21} color={J.giftRed} />
              <Text style={s.statNum}>{pendingCount}</Text>
            </View>
            <Text style={s.statLabel}>Ready to redeem</Text>
          </View>
          <View style={s.statCard}>
            <View style={s.statTop}>
              <Ionicons name="card" size={21} color={Colors.gold} />
              <Text style={s.statNum}>{giftHeld.filter(g => g.status === 'active').length}</Text>
            </View>
            <Text style={s.statLabel}>Gift cards</Text>
          </View>
        </View>
      </View>

      {/* Cream sheet */}
      <View style={s.sheet}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 100 }]}
        >
          {/* Gift cards: held ones open the card, sent ones can be shared again */}
          {giftRows.length > 0 && <Text style={s.sectionLabel}>GIFT CARDS</Text>}
          {giftRows.map(g => g.is_mine ? (
            <TouchableOpacity key={g.id} style={[s.giftTile, { backgroundColor: g.card_color }]} onPress={() => router.push(`/gift/${g.id}`)} activeOpacity={0.9}>
              <View style={s.giftLogo}>
                {g.logo_url ? (
                  <Image source={{ uri: g.logo_url }} style={s.giftLogoImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
                ) : (
                  <Text style={[s.giftLogoText, { color: g.card_color }]}>{g.business_name.slice(0, 2).toUpperCase()}</Text>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.giftName} numberOfLines={1}>{g.business_name}</Text>
                <Text style={s.giftSub} numberOfLines={1}>
                  {g.from_name ? `From ${g.from_name}` : 'Gift card'}
                  {g.expires_at ? ` · expires ${new Date(g.expires_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.giftAmt}>{money(g.balance_cents)}</Text>
                <Text style={s.giftLeft}>LEFT</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity key={g.id} style={s.giftSent} onPress={() => router.push(`/gift/${g.id}`)} activeOpacity={0.9}>
              <View style={s.giftSentIcon}>
                <Ionicons name="gift" size={18} color={Colors.goldDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.giftSentName} numberOfLines={1}>
                  {g.for_name ? `For ${g.for_name} · ` : ''}{money(g.amount_cents)} at {g.business_name}
                </Text>
                <Text style={s.giftSentSub} numberOfLines={1}>
                  {g.status === 'unclaimed' ? 'You sent this · not claimed yet' : g.status === 'used' ? 'Claimed and used up' : 'Claimed'}
                </Text>
              </View>
              {g.status === 'unclaimed' && (
                <TouchableOpacity style={s.giftShare} onPress={() => shareGiftCard(g)} activeOpacity={0.85} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <Ionicons name="share-outline" size={13} color="#fff" />
                  <Text style={s.giftShareText}>Share</Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={[s.cardsLinkRow, { marginBottom: Spacing.xl }]} onPress={() => router.push('/gift/claim')} activeOpacity={0.8}>
            <View style={s.cardsLinkIcon}>
              <Ionicons name="key-outline" size={17} color={J.teal} />
            </View>
            <Text style={s.cardsLinkText}>Have a gift card code?</Text>
            <Ionicons name="chevron-forward" size={15} color={J.inkSoft} />
          </TouchableOpacity>

          <Text style={s.sectionLabel}>READY TO REDEEM</Text>

          {loading ? (
            <View style={s.loadingWrap}>
              <ActivityIndicator color={J.teal} />
            </View>
          ) : rewards.length === 0 && !hasCards ? (
            // Brand new: no cards, so the way in is a shop
            <View style={s.emptyCard}>
              <View style={s.emptyIconWrap}>
                <Ionicons name="gift" size={28} color={Colors.goldDark} />
              </View>
              <Text style={s.emptyTitle}>Your first reward starts with a stamp</Text>
              <Text style={s.emptyBody}>
                Get stamped each time you pay at a shop on Stampd. When a card is full, its reward shows up here, ready to use.
              </Text>
              <TouchableOpacity
                style={s.emptyButton}
                onPress={() => router.navigate('/(tabs)/discover')}
                activeOpacity={0.85}
              >
                <Ionicons name="compass-outline" size={18} color="#fff" />
                <Text style={s.emptyButtonText}>Find shops near you</Text>
              </TouchableOpacity>
            </View>
          ) : rewards.length === 0 ? (
            // Cards, but none full yet: a quiet line, and Coming up does the talking
            <View style={s.noneRow}>
              <View style={s.noneIcon}>
                <Ionicons name="gift" size={22} color={Colors.goldDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.noneTitle}>Nothing ready yet</Text>
                <Text style={s.noneBody}>
                  {nextUp
                    ? `Your closest reward is ${nextUp.left} ${visitLabelWord(/^\s*[$\d]/.test(nextUp.visit_label ?? '') ? null : nextUp.visit_label, nextUp.left)} away. It lands here when the card is full.`
                    : 'A reward lands here when one of your cards is full.'}
                </Text>
              </View>
            </View>
          ) : (() => {
            const renderTicket = (r: Reward, extraStyle?: object) => {
              const expires = new Date(r.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
              const brand = brandOf(r);
              const light = isLight(brand);
              const textColor = light ? shadeColor(brand, 0.3) : '#fff';
              const dashColor = light ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.35)';
              return (
                <TouchableOpacity
                  key={r.id}
                  // Every reward waiting at this shop opens together, this one first
                  onPress={() => setRedeeming([r, ...rewards.filter(o => o.id !== r.id && sameShop(o, r))])}
                  activeOpacity={0.9}
                  style={[s.ticket, { backgroundColor: brand }, extraStyle]}
                >
                  {/* Main section */}
                  <View style={s.ticketMain}>
                    <Text style={[s.ticketFrom, { color: textColor, opacity: 0.75 }]} numberOfLines={1}>
                      {r.merchants.business_name.toUpperCase()}
                    </Text>
                    <Text style={[s.ticketTitle, { color: textColor }]} numberOfLines={2}>{r.reward_title}</Text>
                    <Text style={[s.ticketExpiry, { color: textColor, opacity: 0.65 }]}>Expires {expires}</Text>
                  </View>

                  {/* Perforation with side notches */}
                  <View style={s.perfRow}>
                    <View style={[s.notch, { left: -9 }]} />
                    <View style={[s.dash, { borderTopColor: dashColor }]} />
                    <View style={[s.notch, { right: -9 }]} />
                  </View>

                  {/* Redeem stub */}
                  <View style={s.ticketStub}>
                    <Ionicons name="gift" size={15} color={light ? Colors.goldDark : Colors.gold} />
                    <Text style={[s.ticketStubText, { color: textColor }]}>Tap to redeem</Text>
                    <Ionicons name="chevron-forward" size={14} color={textColor} style={{ opacity: 0.7 }} />
                  </View>
                </TouchableOpacity>
              );
            };

            if (rewards.length === 1) return renderTicket(rewards[0]);

            // Multiple tickets: swipe between them, next one peeking in
            return (
              <>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  decelerationRate="fast"
                  snapToInterval={TICKET_W + TICKET_GAP}
                  snapToAlignment="start"
                  onScroll={onTicketScroll}
                  scrollEventThrottle={16}
                  style={s.ticketScroll}
                  contentContainerStyle={s.ticketScrollContent}
                >
                  {rewards.map(r => renderTicket(r, { width: TICKET_W, marginBottom: 0 }))}
                </ScrollView>
                <View style={s.dotsRow}>
                  {rewards.map((_, i) => (
                    <View key={i} style={[s.dot, i === ticketIndex && s.dotActive]} />
                  ))}
                </View>
              </>
            );
          })()}

          {/* Cards stay reachable from here */}
          {!loading && hasCards && (
            <TouchableOpacity
              style={[s.cardsLinkRow, rewards.length === 0 && { marginTop: 14 }]}
              onPress={() => router.navigate('/my-cards')}
              activeOpacity={0.8}
            >
              <View style={s.cardsLinkIcon}>
                <Ionicons name="albums-outline" size={17} color={J.teal} />
              </View>
              <Text style={s.cardsLinkText}>View your cards</Text>
              <Ionicons name="chevron-forward" size={15} color={J.inkSoft} />
            </TouchableOpacity>
          )}

          {/* Coming up: the rewards still being worked toward, closest first */}
          {!loading && comingUp.length > 0 && (
            <>
              <Text style={[s.sectionLabel, { marginTop: Spacing.xxl }]}>COMING UP</Text>
              <View style={s.historyCard}>
                {comingUp.map((c, i) => {
                  const brand = cardGradient(c.card_color, (c.business_name || 'S').charCodeAt(0))[0];
                  const unit = /^\s*[$\d]/.test(c.visit_label ?? '') ? null : c.visit_label;
                  return (
                    <View key={c.membership_id}>
                      {i > 0 && <View style={s.historyDivider} />}
                      <TouchableOpacity
                        style={s.historyRow}
                        onPress={() => router.navigate(`/card/${c.membership_id}`)}
                        activeOpacity={0.8}
                      >
                        <View style={[s.upLogo, !c.logo_url && { backgroundColor: brand }]}>
                          {c.logo_url ? (
                            <Image source={{ uri: c.logo_url }} style={s.upLogoImg} contentFit="contain" cachePolicy="memory-disk" />
                          ) : (
                            <Text style={s.upInitials}>
                              {(c.business_name || '').split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
                            </Text>
                          )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.upTitle} numberOfLines={1}>{c.reward_title}</Text>
                          <Text style={s.historyBiz} numberOfLines={1}>{c.business_name}</Text>
                        </View>
                        <Text style={s.upLeft}>{c.left} more {visitLabelWord(unit, c.left)}</Text>
                        <Ionicons name="lock-closed" size={14} color={J.inkSoft} />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </>
          )}

          {/* How it works: only for someone with no cards yet. With a card in
              hand they know, and Coming up takes this spot. */}
          {!loading && rewards.length === 0 && history.length === 0 && !hasCards && (
            <>
              <Text style={[s.sectionLabel, { marginTop: Spacing.xxl }]}>HOW IT WORKS</Text>
              <View style={s.stepsCard}>
                {STEPS.map((step, i, arr) => (
                  <View key={step.label}>
                    <View style={s.step}>
                      <View style={[s.stepIcon, { backgroundColor: step.tint }]}>
                        <step.Icon size={19} strokeWidth={2} color={step.ink} />
                      </View>
                      <View style={s.stepBody}>
                        <Text style={s.stepLabel}>{step.label}</Text>
                        <Text style={s.stepDesc}>{step.desc}</Text>
                      </View>
                    </View>
                    {i < arr.length - 1 && <View style={s.stepDivider} />}
                  </View>
                ))}
              </View>
            </>
          )}

          {/* History, or one line saying where it will be */}
          {!loading && history.length === 0 && hasCards && (
            <>
              <Text style={[s.sectionLabel, { marginTop: Spacing.xxl }]}>HISTORY</Text>
              <Text style={s.historyNone}>Rewards you use will be listed here.</Text>
            </>
          )}

          {/* History */}
          {history.length > 0 && (
            <>
              <Text style={[s.sectionLabel, { marginTop: Spacing.xxl }]}>HISTORY</Text>
              <View style={s.historyCard}>
                {history.map((r, i) => {
                  const date = new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                  return (
                    <View key={r.id}>
                      {i > 0 && <View style={s.historyDivider} />}
                      <View style={s.historyRow}>
                        <View style={s.historyIcon}>
                          <Ionicons
                            name={r.status === 'redeemed' ? 'checkmark-circle-outline' : 'time-outline'}
                            size={20}
                            color={r.status === 'redeemed' ? Colors.success : J.inkMuted}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.historyName}>{r.reward_title}</Text>
                          <Text style={s.historyBiz}>{r.merchants.business_name}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[s.historyStatus, r.status === 'redeemed' ? s.statusRedeemed : s.statusExpired]}>
                            {r.status === 'redeemed' ? 'Redeemed' : 'Expired'}
                          </Text>
                          <Text style={s.historyDate}>{date}</Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          )}
        </ScrollView>
      </View>

      <RedeemSheet
        rewards={redeeming}
        shopName={redeeming?.[0]?.merchants?.business_name ?? ''}
        logoUrl={redeeming?.[0]?.merchants?.logo_url}
        pendingIds={rewards.map(r => r.id)}
        onClose={() => setRedeeming(null)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  // Header
  header: { backgroundColor: J.teal, paddingHorizontal: 20, paddingBottom: 20 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: Spacing.lg },
  headerEyebrow: { fontSize: 12, fontFamily: FontFamily.medium, color: 'rgba(255,255,255,0.6)', marginBottom: 2 },
  headerTitle: { fontSize: 30, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.6, lineHeight: 34 },
  headerIcon: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center', marginTop: 2,
  },
  statsRow: { flexDirection: 'row', gap: 12 },
  statCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  statTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  statNum: { fontSize: 22, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.3 },
  statLabel: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft },

  // Sheet
  sheet: {
    flex: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 18, overflow: 'hidden',
  },
  content: { paddingHorizontal: 20 },
  loadingWrap: { paddingVertical: Spacing.xxxl, alignItems: 'center' },
  sectionLabel: {
    fontSize: 11, fontFamily: FontFamily.semibold, color: J.inkSoft,
    letterSpacing: 0.8, marginBottom: Spacing.md, textTransform: 'uppercase',
  },

  // Empty state
  emptyCard: {
    backgroundColor: '#fff', borderRadius: 20,
    padding: 28, alignItems: 'center', ...Shadow.sm,
  },
  emptyIconWrap: {
    width: 64, height: 64, borderRadius: 18,
    backgroundColor: Colors.goldMuted,
    borderWidth: 1, borderColor: 'rgba(212,168,67,0.3)',
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.lg,
  },
  emptyTitle: {
    fontSize: 19, fontFamily: FontFamily.extrabold, color: J.ink,
    letterSpacing: -0.4, textAlign: 'center', marginBottom: Spacing.sm,
  },
  emptyBody: {
    fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft,
    textAlign: 'center', lineHeight: 20, maxWidth: 280, marginBottom: 18,
  },
  emptyButton: {
    alignSelf: 'stretch', height: 52, borderRadius: 26,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    backgroundColor: J.teal,
  },
  emptyButtonText: { fontSize: 16, fontFamily: FontFamily.bold, color: '#fff' },

  // Cards but no reward ready: a dashed row in the tickets' place
  noneRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(26,43,42,0.28)',
    borderRadius: 20, padding: 16,
  },
  noneIcon: {
    width: 48, height: 48, borderRadius: 16, backgroundColor: Colors.goldMuted,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  noneTitle: { fontSize: 16, fontFamily: FontFamily.extrabold, color: J.ink, marginBottom: 2 },
  noneBody: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, lineHeight: 19 },

  // Coming up
  upLogo: {
    width: 40, height: 40, borderRadius: 11, backgroundColor: '#fff',
    borderWidth: 1, borderColor: J.lineSoft,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
  },
  upLogoImg: { width: '100%', height: '100%' },
  upInitials: { fontSize: 13, fontFamily: FontFamily.extrabold, color: '#fff' },
  upTitle: { fontSize: 15, fontFamily: FontFamily.bold, color: J.ink, marginBottom: 2 },
  upLeft: { fontSize: 12, fontFamily: FontFamily.bold, color: J.inkSoft },
  historyNone: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft },

  // Ticket voucher
  ticket: {
    borderRadius: 20,
    overflow: 'hidden',
    marginBottom: 14,
    ...Shadow.md,
  },
  ticketMain: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
  ticketFrom: {
    fontSize: 11, fontFamily: FontFamily.bold,
    letterSpacing: 1, marginBottom: 4,
  },
  ticketTitle: {
    fontSize: 22, fontFamily: FontFamily.extrabold,
    letterSpacing: -0.4, lineHeight: 27, marginBottom: 4,
  },
  ticketExpiry: { fontSize: 12, fontFamily: FontFamily.medium },
  perfRow: {
    height: 18, justifyContent: 'center', flexDirection: 'row', alignItems: 'center',
  },
  notch: {
    position: 'absolute', top: 0,
    width: 18, height: 18, borderRadius: 9,
    backgroundColor: J.cream,
  },
  dash: {
    flex: 1, height: 1,
    borderTopWidth: 1.5, borderStyle: 'dashed',
    marginHorizontal: 18,
  },
  ticketStub: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14,
  },
  ticketStubText: { fontSize: 13, fontFamily: FontFamily.bold, flex: 1 },

  // Ticket carousel (2+ pending rewards)
  ticketScroll: { marginHorizontal: -20 },
  ticketScrollContent: { paddingHorizontal: 20, gap: TICKET_GAP },
  dotsRow: {
    flexDirection: 'row', justifyContent: 'center', gap: 6,
    marginTop: 12, marginBottom: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(26,43,42,0.18)' },
  dotActive: { backgroundColor: J.teal, width: 16 },

  // Gift cards
  giftTile: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 18, padding: 14, marginBottom: 10, ...Shadow.md,
  },
  giftLogo: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  giftLogoImg: { width: '100%', height: '100%' },
  giftLogoText: { fontSize: 14, fontFamily: FontFamily.extrabold },
  giftName: { fontSize: 15, fontFamily: FontFamily.extrabold, color: '#fff' },
  giftSub: { fontSize: 12, fontFamily: FontFamily.medium, color: 'rgba(255,255,255,0.7)', marginTop: 1 },
  giftAmt: { fontSize: 18, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.4 },
  giftLeft: { fontSize: 10, fontFamily: FontFamily.bold, color: Colors.gold, letterSpacing: 0.8 },
  giftSent: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#fff', borderRadius: 18, padding: 14, marginBottom: 10,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(0,96,90,0.3)',
  },
  giftSentIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(212,168,67,0.18)', alignItems: 'center', justifyContent: 'center' },
  giftSentName: { fontSize: 14, fontFamily: FontFamily.extrabold, color: J.ink },
  giftSentSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 1 },
  giftShare: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: J.teal },
  giftShareText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#fff' },

  // Quiet route back to the wallet when tickets fill the page
  cardsLinkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#fff', borderRadius: 16,
    paddingVertical: 13, paddingHorizontal: 16,
    marginTop: 2, ...Shadow.sm,
  },
  cardsLinkIcon: {
    width: 32, height: 32, borderRadius: 10,
    backgroundColor: 'rgba(0,96,90,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  cardsLinkText: { flex: 1, fontSize: 14, fontFamily: FontFamily.semibold, color: J.ink },

  // Steps: one icon tile per step
  stepsCard: { backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 16, ...Shadow.sm },
  step: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 14 },
  stepIcon: {
    width: 38, height: 38, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  stepBody: { flex: 1 },
  stepLabel: { fontSize: 15, fontFamily: FontFamily.semibold, color: J.ink, marginBottom: 3, letterSpacing: -0.2 },
  stepDesc: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, lineHeight: 19 },
  stepDivider: { height: 1, backgroundColor: J.lineSoft, marginLeft: 52 },

  // History
  historyCard: { backgroundColor: '#fff', borderRadius: 20, overflow: 'hidden', ...Shadow.sm },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.lg },
  historyDivider: { height: 1, backgroundColor: J.lineSoft, marginHorizontal: Spacing.lg },
  historyIcon: {
    width: 40, height: 40, borderRadius: Radius.md,
    backgroundColor: J.cream,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  historyName: { fontSize: 13, fontFamily: FontFamily.semibold, color: J.ink, marginBottom: 2 },
  historyBiz: { fontSize: 11, fontFamily: FontFamily.regular, color: J.inkSoft },
  historyStatus: { fontSize: 11, fontFamily: FontFamily.bold, marginBottom: 2 },
  statusRedeemed: { color: Colors.success },
  statusExpired: { color: J.inkMuted },
  historyDate: { fontSize: 11, fontFamily: FontFamily.regular, color: J.inkSoft },
});
