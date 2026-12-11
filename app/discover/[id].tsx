import { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView,
  TouchableOpacity, ActivityIndicator, Linking, Platform, Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { useSpecialsToday, specialForMerchant } from '@/lib/specials';
import { TodayAt } from '@/components/TodayAt';
import { Colors, FontFamily, Palette as J, Spacing, Shadow } from '@/constants/theme';
import { cardGradient, shadeColor } from '@/lib/cardColor';
import { earnRule, visitLabelWord } from '@/lib/visitLabel';
import { RedeemSheet, type RedeemReward } from '@/components/RedeemSheet';
import { IconMessageDots, IconRubberStamp, IconTicket } from '@tabler/icons-react-native';
import { PinSheet } from '@/components/PinSheet';
import { StampCard } from '@/components/StampCard';

const SCREEN_W = Dimensions.get('window').width;
// Text and icons on gold
const CLAIM_INK = '#2A1F04';

type Merchant = {
  id: string;
  business_name: string;
  category: string;
  description: string | null;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  cover_image_url: string | null;
  merchant_type: 'business' | 'individual' | null;
  trade: string | null;
  workplace: string | null;
  latitude: number | null;
  longitude: number | null;
};

type LoyaltyCard = {
  id: string;
  stamp_count_required: number;
  reward_title: string;
  reward_description: string | null;
  card_color: string | null;
  stamp_icon: string | null;
  visit_label: string | null;
};

type Membership = {
  id: string;
  current_stamps: number;
  total_stamps_earned: number;
  total_rewards_earned: number;
  /** Missing on data cached by an older version. */
  created_at?: string | null;
};

export default function MerchantDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Cached like the tab screens: a previously-viewed merchant renders
  // instantly (and offline) while a fresh fetch runs in the background.
  // The fetcher returns null on any network failure so stale data is kept.
  // Gallery paging dot — declared before any early return so hook order is stable
  const [photoIndex, setPhotoIndex] = useState(0);
  const [pinVisible, setPinVisible] = useState(false);
  const [redeeming, setRedeeming] = useState<RedeemReward[] | null>(null);

  const { data, isLoading, refresh } = useCachedData<{
    unavailable: 'not_found' | 'inactive' | null;
    merchant: Merchant | null;
    card: LoyaltyCard | null;
    membership: Membership | null;
    photos: string[];
    /** Rewards waiting here. Missing on data cached by an older version. */
    pending?: RedeemReward[];
  }>(`merchant:${id}`, async () => {
    try {
      // getSession reads local storage — getUser() is a network call and
      // hanging on it offline is what stranded this screen on a spinner
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;

      // select('*') so cover_image_url is picked up automatically once the
      // column exists, without erroring while it doesn't
      const { data: m, error: mErr } = await supabase
        .from('merchants')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (mErr) return null;
      if (!m) return { unavailable: 'not_found' as const, merchant: null, card: null, membership: null, photos: [] };
      if (!m.is_active) return { unavailable: 'inactive' as const, merchant: null, card: null, membership: null, photos: [] };

      const merchant: Merchant = {
        id: m.id,
        business_name: m.business_name,
        category: m.category,
        description: m.description ?? null,
        phone: m.phone ?? null,
        address: m.address ?? null,
        logo_url: m.logo_url ?? null,
        cover_image_url: (m as any).cover_image_url ?? null,
        merchant_type: m.merchant_type ?? null,
        trade: m.trade ?? null,
        workplace: m.workplace ?? null,
        latitude: (m as any).latitude ?? null,
        longitude: (m as any).longitude ?? null,
      };

      const { data: lc, error: lcErr } = await supabase
        .from('loyalty_cards')
        .select('id, stamp_count_required, reward_title, reward_description, card_color, stamp_icon, visit_label')
        .eq('merchant_id', id)
        .eq('is_active', true)
        .maybeSingle();
      if (lcErr) return null;

      const { data: ms, error: msErr } = await supabase
        .from('memberships')
        .select('id, current_stamps, total_stamps_earned, total_rewards_earned, created_at')
        .eq('user_id', user.id)
        .eq('merchant_id', id)
        .maybeSingle();
      if (msErr) return null;

      // Gallery photos (up to 3, admin-managed). Errors fall back to the
      // single cover image rather than failing the whole screen.
      const { data: ph } = await supabase
        .from('merchant_photos')
        .select('url')
        .eq('merchant_id', id)
        .order('sort_order');

      // Rewards waiting at this business, soonest to expire first. A failed
      // read just hides the claim strip; the rest of the page still shows.
      let pending: RedeemReward[] = [];
      if (ms) {
        const { data: rw } = await supabase
          .from('rewards')
          .select('id, reward_title, created_at, expires_at')
          .eq('membership_id', ms.id)
          .eq('status', 'pending')
          .order('expires_at', { ascending: true })
          .limit(20);
        pending = ((rw ?? []) as RedeemReward[]).filter(r => r?.id);
      }

      return {
        unavailable: null, merchant, card: lc ?? null, membership: ms ?? null,
        photos: (ph ?? []).map(p => p.url),
        pending,
      };
    } catch {
      return null;
    }
  });

  const merchant = data?.merchant ?? null;
  const unavailableReason = data?.unavailable ?? null;
  const card = data?.card ?? null;
  const membership = data?.membership ?? null;
  const pending = (data?.pending ?? []).filter(r => r?.id);
  const { specials: todaySpecials } = useSpecialsToday();
  const todaySpecial = specialForMerchant(todaySpecials, id);

  if (!data) {
    return (
      <View style={s.loadingScreen}>
        {isLoading ? (
          <ActivityIndicator color={J.teal} size="large" />
        ) : (
          <>
            <Text style={s.errorText}>
              Can't load this business right now.{'\n'}Check your connection and try again.
            </Text>
            <TouchableOpacity style={s.backLinkBtn} onPress={refresh}>
              <Ionicons name="refresh" size={16} color={J.teal} />
              <Text style={s.backLink}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.backLinkBtn} onPress={() => router.back()}>
              <Ionicons name="chevron-back" size={16} color={J.teal} />
              <Text style={s.backLink}>Go back</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    );
  }

  if (unavailableReason || !merchant || !card) {
    return (
      <View style={s.loadingScreen}>
        <Text style={s.errorText}>
          {unavailableReason === 'inactive'
            ? 'This business is not available yet'
            : 'Business not found'}
        </Text>
        <TouchableOpacity style={s.backLinkBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={16} color={J.teal} />
          <Text style={s.backLink}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Hero images: admin gallery when present, else the single cover photo.
  // One image renders still; two or three page horizontally with dots.
  const galleryImages = (data?.photos?.length ?? 0) > 0
    ? data!.photos
    : merchant.cover_image_url ? [merchant.cover_image_url] : [];

  const isMember = !!membership;
  const brand = cardGradient(card.card_color, id ? id.charCodeAt(0) : 0)[0];
  const brandDark = shadeColor(brand, 0.42);

  const isIndividual = merchant.merchant_type === 'individual';
  const firstName = merchant.business_name.split(' ')[0];
  // Merchants sometimes type the "@" themselves — strip it before display/geocoding
  const workplace = merchant.workplace?.replace(/^@\s*/, '') ?? null;
  const categoryLabel = isIndividual && merchant.category === 'Other' ? 'Independent Pro' : merchant.category;
  // Prefer admin-set coordinates for a precise pin; fall back to the typed
  // address (pros often have no formal address, so their workplace name geocodes).
  const hasCoords = merchant.latitude != null && merchant.longitude != null;
  const mapsQuery = hasCoords
    ? `${merchant.latitude},${merchant.longitude}`
    : (merchant.address || (isIndividual ? workplace : null));
  const locationLine = isIndividual
    ? (workplace ? `Works at ${workplace}` : merchant.address)
    : merchant.address;

  function openCall() {
    if (merchant?.phone) Linking.openURL(`tel:${merchant.phone.replace(/[^+\d]/g, '')}`);
  }
  async function openDirections() {
    if (!mapsQuery) return;
    const q = encodeURIComponent(mapsQuery);
    // Some devices can't hand an https maps link to any app (no default
    // browser/maps set) and Linking.openURL throws. Catch it and fall back to
    // the native maps scheme so the button always does something — and a
    // failure never surfaces as an uncaught error in Sentry.
    try {
      await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`);
    } catch {
      const fallback = Platform.OS === 'ios' ? `http://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`;
      try { await Linking.openURL(fallback); } catch { /* no maps app available */ }
    }
  }

  // For a card the person holds: the claim strip, the sheets and the totals line
  const required = card.stamp_count_required;
  const shownStamps = Math.min(membership?.current_stamps ?? 0, required);
  const unitWord = /^\s*[$\d]/.test(card.visit_label ?? '') ? null : card.visit_label;
  const earnedWith = `with ${required} ${visitLabelWord(unitWord, required)}`;
  const progressLine = `${shownStamps} of ${required} ${visitLabelWord(unitWord, required)} so far.`;
  const nextStampLine = isMember && shownStamps < required
    ? `Your next stamp is number ${shownStamps + 1} of ${required}.`
    : undefined;
  const firstExpiry = pending[0]?.expires_at
    ? new Date(pending[0].expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;
  const claimSub = pending.length > 1
    ? `${pending.length} rewards ready${firstExpiry ? ` · first expires ${firstExpiry}` : ''}`
    : `Ready now${firstExpiry ? ` · expires ${firstExpiry}` : ''}`;
  const memberSince = membership?.created_at
    ? new Date(membership.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    : null;

  return (
    <View style={s.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>

        {/* ── Cover / gallery ───────────────────────── */}
        <View style={s.cover}>
          {/* Brand gradient always paints first — photos fade in over it,
              so a slow image shows brand color instead of a white void */}
          <LinearGradient
            colors={[brand, brandDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.coverImg}
          >
            {galleryImages.length === 0 && (
              <Ionicons name={isIndividual ? 'person' : 'storefront'} size={72} color="rgba(255,255,255,0.14)" style={s.coverWatermark} />
            )}
          </LinearGradient>
          {galleryImages.length === 1 ? (
            <Image
              source={{ uri: galleryImages[0] }}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
              transition={250}
              cachePolicy="memory-disk"
            />
          ) : galleryImages.length > 1 ? (
            <>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                style={StyleSheet.absoluteFillObject}
                onMomentumScrollEnd={e =>
                  setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_W))
                }
              >
                {galleryImages.map((uri, i) => (
                  <Image
                    key={i}
                    source={{ uri }}
                    style={{ width: SCREEN_W, height: 220 }}
                    contentFit="cover"
                    transition={250}
                    cachePolicy="memory-disk"
                  />
                ))}
              </ScrollView>
              <View style={s.galleryDots} pointerEvents="none">
                {galleryImages.map((_, i) => (
                  <View key={i} style={[s.galleryDot, i === photoIndex && s.galleryDotActive]} />
                ))}
              </View>
            </>
          ) : null}
          {/* Soft scrim so the back button always reads */}
          <LinearGradient
            colors={['rgba(0,0,0,0.28)', 'rgba(0,0,0,0)']}
            style={s.coverScrim}
            pointerEvents="none"
          />
          <TouchableOpacity
            onPress={() => router.back()}
            style={[s.coverBack, { top: insets.top + 8 }]}
            activeOpacity={0.8}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={20} color={J.teal} />
          </TouchableOpacity>
        </View>

        {/* ── Identity ──────────────────────────────── */}
        <View style={s.content}>
          <View style={[s.logoTile, isIndividual && s.logoTileRound]}>
            {merchant.logo_url ? (
              <Image source={{ uri: merchant.logo_url }} style={s.logoImg} contentFit={isIndividual ? 'cover' : 'contain'} transition={150} cachePolicy="memory-disk" />
            ) : (
              <Text style={[s.logoInitials, { color: brandDark }]}>
                {merchant.business_name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
              </Text>
            )}
          </View>

          <Text style={s.name}>{merchant.business_name}</Text>
          <View style={s.metaRow}>
            <Text style={s.metaCategory}>{categoryLabel}</Text>
            {locationLine ? (
              <>
                <View style={s.metaDot} />
                <Ionicons name="location-outline" size={12} color={J.inkSoft} />
                <Text style={s.metaAddress} numberOfLines={1}>{locationLine}</Text>
              </>
            ) : null}
          </View>

          {merchant.description ? (
            <Text style={s.description}>{merchant.description}</Text>
          ) : null}

          {/* Contact actions */}
          {(merchant.phone || mapsQuery) && (
            <View style={s.actionRow}>
              {merchant.phone ? (
                <TouchableOpacity style={s.callBtn} onPress={openCall} activeOpacity={0.85}>
                  <Ionicons name="call" size={16} color="#fff" />
                  <Text style={s.callBtnText}>Call</Text>
                </TouchableOpacity>
              ) : null}
              {mapsQuery ? (
                <TouchableOpacity style={s.directionsBtn} onPress={openDirections} activeOpacity={0.85}>
                  <Ionicons name="navigate-outline" size={16} color={J.ink} />
                  <Text style={s.directionsBtnText}>Directions</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          {/* Today's post from this shop, when there is one */}
          {todaySpecial && (
            <View style={{ marginTop: 16, marginBottom: 16 }}>
              <TodayAt special={todaySpecial} />
            </View>
          )}

          {/* ── Membership / Join ─────────────────────── */}
          {isMember ? (
            <>
              {/* Your card, the reward waiting here, and the two ways on */}
              <View style={s.stampCardWrap}>
                <Text style={s.previewLabel}>YOUR CARD</Text>
                <StampCard
                  businessName={merchant.business_name}
                  category={merchant.category}
                  currentStamps={membership!.current_stamps}
                  totalRequired={card.stamp_count_required}
                  rewardTitle={card.reward_title}
                  cardColor={card.card_color}
                  gradientIndex={id ? id.charCodeAt(0) : 0}
                  logoUrl={merchant.logo_url}
                  stampIcon={card.stamp_icon}
                  visitLabel={card.visit_label}
                  showCount
                  onPress={() => router.replace(`/card/${membership!.id}`)}
                />
                {pending.length > 0 && (
                  <TouchableOpacity style={s.claim} onPress={() => setRedeeming(pending)} activeOpacity={0.85}>
                    <Ionicons name="gift" size={22} color={CLAIM_INK} />
                    <View style={s.rowText}>
                      <Text style={s.claimTitle} numberOfLines={1}>Claim your {pending[0].reward_title}</Text>
                      <Text style={s.claimSub} numberOfLines={1}>{claimSub}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={CLAIM_INK} />
                  </TouchableOpacity>
                )}
                {card.reward_description ? (
                  <Text style={s.rewardFootnote}>{card.reward_description}</Text>
                ) : null}
              </View>

              <View style={s.rows}>
                <TouchableOpacity style={[s.row, s.rowDivider]} onPress={() => setPinVisible(true)} activeOpacity={0.75}>
                  <View style={s.rowIcon}>
                    <Ionicons name="key-outline" size={17} color={J.teal} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={s.rowTitle}>Show my PIN</Text>
                    <Text style={s.rowSub} numberOfLines={1}>Say it when you pay to get your next stamp</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={J.inkSoft} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.row}
                  // replace, not push: see the matching Details link on the
                  // card screen — bouncing between the pair must not stack
                  onPress={() => router.replace(`/card/${membership!.id}`)}
                  activeOpacity={0.75}
                >
                  <View style={s.rowIcon}>
                    <Ionicons name="card-outline" size={17} color={J.teal} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={s.rowTitle}>Open my card</Text>
                    <Text style={s.rowSub} numberOfLines={1}>Stamp history and how this card works</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={J.inkSoft} />
                </TouchableOpacity>
              </View>

              {/* Totals, on one quiet line */}
              <View style={s.totals}>
                <Text style={s.total}>
                  <Text style={s.totalNum}>{membership!.total_stamps_earned}</Text>
                  {membership!.total_stamps_earned === 1 ? ' stamp' : ' stamps'}
                </Text>
                <Text style={s.total}>·</Text>
                <Text style={s.total}>
                  <Text style={s.totalNum}>{membership!.total_rewards_earned}</Text>
                  {membership!.total_rewards_earned === 1 ? ' reward' : ' rewards'}
                </Text>
                {memberSince ? (
                  <>
                    <Text style={s.total}>·</Text>
                    <Text style={s.total}>since {memberSince}</Text>
                  </>
                ) : null}
              </View>
            </>
          ) : (
            <>
              <View style={s.card}>
                <Text style={s.joinTitle}>
                  Earn {card.reward_title} {isIndividual ? `with ${firstName}` : 'here'}
                </Text>
                {/* How it works here, as three steps */}
                <View style={s.steps}>
                  <View style={s.step}>
                    <View style={[s.stepIcon, { backgroundColor: '#E3EFED' }]}>
                      <IconMessageDots size={18} strokeWidth={2} color={J.teal} />
                    </View>
                    <Text style={s.stepText}>
                      Say your Stampd PIN when you pay
                    </Text>
                  </View>
                  <View style={s.step}>
                    <View style={[s.stepIcon, { backgroundColor: J.teal }]}>
                      <IconRubberStamp size={18} strokeWidth={2} color="#fff" />
                    </View>
                    <Text style={s.stepText}>Your first stamp adds this card for you</Text>
                  </View>
                  <View style={s.step}>
                    <View style={[s.stepIcon, { backgroundColor: '#F6E9C6' }]}>
                      <IconTicket size={18} strokeWidth={2} color="#7A5A12" />
                    </View>
                    <Text style={s.stepText}>Fill the card, then claim it in Rewards</Text>
                  </View>
                </View>

                {/* Deal pills, same language as Discover */}
                <View style={s.dealRow}>
                  <View style={s.earnPill}>
                    <Text style={s.earnPillText}>{earnRule(card.visit_label)}</Text>
                  </View>
                  <View style={s.rewardPill}>
                    <Text style={[s.rewardPillText, s.rewardPillCount]}>{card.stamp_count_required} = </Text>
                    <Ionicons name="gift" size={12} color={Colors.goldDark} />
                    <Text style={s.rewardPillText} numberOfLines={1}> {card.reward_title}</Text>
                  </View>
                </View>

                <TouchableOpacity onPress={() => setPinVisible(true)} activeOpacity={0.85} style={s.joinBtn}>
                  <Ionicons name="key-outline" size={18} color="#fff" />
                  <Text style={s.joinBtnText}>Show my PIN</Text>
                </TouchableOpacity>
              </View>

              {/* Preview of the card they'd be collecting on. Tapping it acts
                  like the Show-my-PIN CTA — a big card that ignores taps
                  reads as broken. */}
              <View style={s.stampCardWrap}>
                <Text style={s.previewLabel}>THE CARD</Text>
                <StampCard
                  businessName={merchant.business_name}
                  category={merchant.category}
                  currentStamps={0}
                  totalRequired={card.stamp_count_required}
                  rewardTitle={card.reward_title}
                  showCount
                  onPress={() => setPinVisible(true)}
                  cardColor={card.card_color}
                  gradientIndex={id ? id.charCodeAt(0) : 0}
                  logoUrl={merchant.logo_url}
                  stampIcon={card.stamp_icon}
                  visitLabel={card.visit_label}
                />
                {card.reward_description ? (
                  <Text style={s.rewardFootnote}>{card.reward_description}</Text>
                ) : null}
              </View>
            </>
          )}

          {/* PIN reminder for non-members */}
          {!isMember && (
            <View style={s.pinReminder}>
              <Ionicons name="bulb-outline" size={16} color={J.teal} style={{ flexShrink: 0, marginTop: 1 }} />
              <Text style={s.pinReminderText}>
                {'Your PIN is also on the '}
                <Text style={s.pinReminderLink} onPress={() => router.navigate('/(tabs)/')}>
                  Home tab
                </Text>
                {'. Say it when you pay to get your first stamp.'}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
      <PinSheet visible={pinVisible} onClose={() => setPinVisible(false)} shopName={merchant.business_name} nextStampLine={nextStampLine} />
      <RedeemSheet
        rewards={redeeming}
        shopName={merchant.business_name}
        logoUrl={merchant.logo_url}
        earnedWith={earnedWith}
        pendingIds={pending.map(r => r.id)}
        progressLine={progressLine}
        onClose={() => setRedeeming(null)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.cream },
  loadingScreen: { flex: 1, backgroundColor: J.cream, alignItems: 'center', justifyContent: 'center', gap: Spacing.lg },
  errorText: { fontSize: 16, fontFamily: FontFamily.semibold, color: J.inkSoft },
  backLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backLink: { fontSize: 14, fontFamily: FontFamily.semibold, color: J.teal },

  // Cover
  cover: { height: 220, backgroundColor: J.teal },
  galleryDots: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  galleryDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  galleryDotActive: { backgroundColor: '#fff', width: 18 },
  coverImg: { ...StyleSheet.absoluteFillObject, alignItems: 'flex-end', justifyContent: 'flex-end' },
  coverWatermark: { marginRight: 24, marginBottom: 20 },
  coverScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 90 },
  coverBack: {
    position: 'absolute',
    left: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.sm,
  },

  // Identity
  content: { paddingHorizontal: 20, gap: 0 },
  logoTile: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 3,
    borderColor: J.cream,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: -36,
    marginBottom: 12,
    ...Shadow.md,
  },
  logoTileRound: { borderRadius: 36 },
  logoImg: { width: '100%', height: '100%' },
  logoInitials: { fontSize: 26, fontFamily: FontFamily.extrabold },
  name: {
    fontSize: 24,
    fontFamily: FontFamily.extrabold,
    color: J.ink,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 10 },
  metaCategory: { fontSize: 13, fontFamily: FontFamily.semibold, color: J.teal },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: J.inkSoft, opacity: 0.6 },
  metaAddress: { fontSize: 13, fontFamily: FontFamily.medium, color: J.inkSoft, flexShrink: 1 },
  description: {
    fontSize: 14,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    lineHeight: 21,
    marginBottom: 16,
  },

  // Contact actions
  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  callBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 23,
    backgroundColor: J.teal,
  },
  callBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
  directionsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  directionsBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: J.ink },

  // Shared card container
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    ...Shadow.sm,
  },

  // A card you hold: claim strip, two rows, totals line
  claim: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Colors.gold, borderRadius: 16,
    paddingHorizontal: 16, paddingVertical: 12, marginTop: 10,
  },
  claimTitle: { fontSize: 15, fontFamily: FontFamily.extrabold, color: CLAIM_INK, letterSpacing: -0.2 },
  claimSub: { fontSize: 12, fontFamily: FontFamily.semibold, color: CLAIM_INK, marginTop: 1 },
  rows: {
    backgroundColor: '#fff', borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 4, marginBottom: 16,
    ...Shadow.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: '#EFE8D8' },
  rowIcon: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: '#E3EFED',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.2 },
  rowSub: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft, marginTop: 1 },
  totals: { flexDirection: 'row', justifyContent: 'center', alignItems: 'baseline', gap: 8, marginBottom: 8 },
  total: { fontSize: 13, fontFamily: FontFamily.medium, color: J.inkSoft },
  totalNum: { fontSize: 13, fontFamily: FontFamily.extrabold, color: J.ink },

  // Join section
  joinTitle: {
    fontSize: 19,
    fontFamily: FontFamily.extrabold,
    color: J.ink,
    marginBottom: 14,
    letterSpacing: -0.3,
  },
  joinDesc: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    lineHeight: 19,
    marginBottom: 14,
  },
  // Wraps: a long reward drops to its own line instead of being squeezed beside the earn rule
  steps: { gap: 10, marginBottom: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  stepText: { flex: 1, fontSize: 14, lineHeight: 20, fontFamily: FontFamily.regular, color: J.ink },
  dealRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16 },
  earnPill: {
    borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: 'rgba(0,96,90,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  earnPillText: {
    fontSize: 12, lineHeight: 16, includeFontPadding: false,
    fontFamily: FontFamily.semibold, color: J.teal,
  },
  rewardPill: {
    borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: Colors.goldMuted,
    flexDirection: 'row', alignItems: 'center',
    flexShrink: 1, maxWidth: '100%',
  },
  rewardPillText: {
    fontSize: 12, lineHeight: 16, includeFontPadding: false,
    fontFamily: FontFamily.bold, color: Colors.goldDark, flexShrink: 1,
  },
  // The "10 = " never gives up room; only the reward's name shortens
  rewardPillCount: { flexShrink: 0 },
  joinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 24,
    backgroundColor: J.teal,
  },
  joinBtnText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#fff' },

  // Stamp card block
  stampCardWrap: { marginBottom: 16 },
  previewLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: J.inkSoft,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  rewardFootnote: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    lineHeight: 18,
    marginTop: 10,
    paddingHorizontal: 4,
  },

  // PIN reminder
  pinReminder: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: 'rgba(0,96,90,0.07)',
    borderRadius: 16,
    padding: 16,
  },
  pinReminderText: { flex: 1, fontSize: 13, fontFamily: FontFamily.regular, color: J.teal, lineHeight: 19 },
  pinReminderLink: { fontFamily: FontFamily.bold, textDecorationLine: 'underline' },
});
