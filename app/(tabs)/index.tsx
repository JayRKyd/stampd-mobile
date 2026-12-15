import { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Clipboard,
  Dimensions,
  Platform,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { firstName as displayFirstName } from '@/lib/displayName';
import { Colors, FontFamily, Palette, Radius, Shadow } from '@/constants/theme';
import { StampCard } from '@/components/StampCard';
import { PinCard } from '@/components/PinCard';
import { CoachMarks, CoachStep } from '@/components/CoachMarks';
import { SpecialTile } from '@/components/SpecialTile';
import { consumeTourRequest, markTourDone } from '@/lib/tour';
import { useSpecialsToday, tagLabel } from '@/lib/specials';
import { useIsland, syncIslandFromServer } from '@/lib/island';
import { IslandPicker } from '@/components/IslandPicker';
import { useNewNotificationCount } from '@/lib/notificationsSeen';

const SCREEN_W = Dimensions.get('window').width;
const SCREEN_H = Dimensions.get('window').height;
const HERO_W = SCREEN_W - 40;
const HERO_GAP = 12;
const TILE_GAP = 12;
const TILE_W = Math.floor((SCREEN_W - 40 - TILE_GAP) / 2);

const J = Palette;

type Membership = {
  id: string;
  current_stamps: number;
  total_stamps_earned?: number;
  total_rewards_earned?: number;
  last_stamp_at: string | null;
  merchants: { id: string; business_name: string; category: string; logo_url: string | null };
  loyalty_cards: { stamp_count_required: number; reward_title: string; stamp_icon: string | null; card_color: string | null; visit_label: string | null } | null;
};

// A reward earned and not yet used
type ReadyReward = {
  id: string;
  reward_title: string;
  membership_id: string | null;
  merchants: { business_name: string; logo_url: string | null } | null;
};

type Profile = {
  first_name: string | null;
  last_name: string | null;
  personal_pin: string | null;
  created_at: string | null;
};

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [isPinMasked, setIsPinMasked] = useState(true);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [heroIndex, setHeroIndex] = useState(0);
  const [view, setView] = useState<'shops' | 'cards' | 'today'>('shops');
  // Everything running today; your own shops lead the carousel and the Today view
  const { specials: allSpecials, mine: mySpecials, others: otherSpecials } = useSpecialsToday();
  const specialSlides = mySpecials.slice(0, 2);
  // The island badge opens the picker; Discover and Today follow the choice
  const { islandName } = useIsland();
  const [islandOpen, setIslandOpen] = useState(false);
  const heroScrollRef = useRef<ScrollView>(null);
  const heroIndexRef = useRef(0);
  // Auto-advance holds off until this timestamp; touching the carousel
  // pushes it out so people can stop and read a slide.
  const heroPausedUntilRef = useRef(0);
  const isFocused = useIsFocused();
  const [tour, setTour] = useState<CoachStep[] | null>(null);
  const pinWrapRef = useRef<View>(null);
  const toggleRef = useRef<View>(null);
  const rootRef = useRef<View>(null);

  const copyPinToClipboard = (pin: string) => {
    if (!pin) return;
    Clipboard.setString(pin);
    setToastMsg('PIN copied to clipboard');
    setToastVisible(true);
    setTimeout(() => {
      setToastVisible(false);
    }, 2000);
  };

  const { data: homeData } = useCachedData('home', async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const [{ data: prof }, { data: ms }, { data: rw }] = await Promise.all([
      supabase.from('users').select('first_name, last_name, personal_pin, created_at, island').eq('id', user.id).single(),
      supabase
        .from('memberships')
        .select(`id, current_stamps, total_stamps_earned, total_rewards_earned, last_stamp_at, merchants (id, business_name, category, logo_url), loyalty_cards (stamp_count_required, reward_title, stamp_icon, card_color, visit_label)`)
        .eq('user_id', user.id)
        .order('last_stamp_at', { ascending: false }),
      // Rewards waiting to be used, soonest to expire first. If this read
      // fails Home still shows, with the two counters in the gold card's place.
      supabase
        .from('rewards')
        .select('id, reward_title, membership_id, merchants (business_name, logo_url)')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('expires_at', { ascending: true })
        .limit(20),
    ]);

    // The profile is the source of truth for the island; mirror it locally
    syncIslandFromServer((prof as any)?.island);

    return {
      profile: prof as Profile,
      memberships: ((ms as any) ?? []) as Membership[],
      ready: (((rw as any) ?? []) as ReadyReward[]).map(r => ({
        ...r,
        merchants: Array.isArray(r?.merchants) ? r.merchants[0] ?? null : r?.merchants ?? null,
      })),
    };
  });

  const profile = homeData?.profile ?? null;
  // Never render a card whose merchant didn't resolve (a shop that's hidden,
  // deleted, or a stale pre-fix cache) — a null merchant here crashed Home.
  const memberships = (homeData?.memberships ?? []).filter(m => m.merchants);
  // Missing from data cached by an older version of the app: reads as none
  const readyRewards = (homeData?.ready ?? []).filter(r => r?.id);
  const firstReady = readyRewards[0] ?? null;
  const newNotifications = useNewNotificationCount();

  // First-run walkthrough: every time Home gains focus, check whether a tour
  // is queued (first run, or a "App tour" replay from Profile). useFocusEffect
  // fires reliably on focus — a plain isFocused effect missed the replay
  // because the flag flips before the screen re-renders. Measure the real
  // on-screen targets so the spotlight lines up on any device.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      (async () => {
        if (!(await consumeTourRequest()) || cancelled) return;
        // Step 1 spotlights the PIN card, so make sure that view is showing.
        setView('shops');
        timer = setTimeout(() => {
          if (cancelled) return;
          const measure = (ref: React.RefObject<View | null>) =>
            new Promise<CoachStep['rect'] | null>((resolve) => {
              if (!ref.current) return resolve(null);
              ref.current.measureInWindow((x, y, width, height) =>
                resolve(width > 0 && height > 0 ? { x, y, width, height } : null),
              );
            });
          Promise.all([measure(pinWrapRef), measure(toggleRef), measure(rootRef)]).then(([pinRaw, toggleRaw, rootRect]) => {
            if (cancelled) return;
            // The spotlight modal spans the real screen, but on Android
            // measureInWindow leaves out the status bar area. This screen's
            // root starts at the very top of the screen, so however far above
            // zero it measures is exactly how much every rect has to move
            // down. (StatusBar.currentHeight is not that amount on phones
            // with a camera cut-out, which put the spotlight too high.)
            const yOffset = rootRect ? -rootRect.y : (Platform.OS === 'android' ? insets.top : 0);
            const shift = (r: CoachStep['rect'] | null) =>
              r ? { ...r, y: r.y + yOffset } : null;
            const isIOS = Platform.OS === 'ios';
            const tabBarHeight = isIOS
              ? (insets.bottom > 0 ? 66 + insets.bottom : 88)
              : (insets.bottom > 0 ? 70 + insets.bottom : 86);
            // The tab bar starts where the screen's root view ends — derive it
            // from the same measurement pass instead of screen-height math so
            // step 3 shares the coordinate system of steps 1 and 2.
            const rootShifted = shift(rootRect);
            const tabTop = rootShifted
              ? rootShifted.y + rootShifted.height
              : SCREEN_H + yOffset - tabBarHeight;
            // Elements can extend behind the tab bar (e.g. the PIN card on
            // short screens); clip their spotlight so it stops above the bar.
            const maxY = tabTop - 14;
            const clamp = (r: CoachStep['rect'] | null) => {
              if (!r) return null;
              if (r.y >= maxY) return null;
              return r.y + r.height > maxY ? { ...r, height: maxY - r.y } : r;
            };
            const pinRect = clamp(shift(pinRaw));
            const toggleRect = clamp(shift(toggleRaw));
            const steps: CoachStep[] = [];
            if (pinRect) {
              steps.push({
                title: 'Your PIN is your loyalty card',
                body: 'Show this six-digit number when you pay. The merchant types it in and your stamp lands right away.',
                rect: pinRect,
              });
            }
            if (toggleRect) {
              steps.push({
                title: 'Flip between PIN and Cards',
                body: 'Cards shows every shop you have visited and how close each reward is. Your first stamp adds a card automatically.',
                rect: toggleRect,
              });
            }
            steps.push({
              title: 'Discover shops, claim rewards',
              body: 'Discover lists every place on Stampd, with directions to their door. Rewards is where everything you earn appears.',
              rect: { x: 6, y: tabTop, width: SCREEN_W - 12, height: tabBarHeight - 4 },
            });
            if (steps.length > 0) setTour(steps);
          });
        }, 550);
      })();
      return () => { cancelled = true; if (timer) clearTimeout(timer); };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [insets.bottom]),
  );

  const greeting = displayFirstName(profile);
  const rawPin = profile?.personal_pin ?? '';
  const pinDisplay = rawPin
    ? isPinMasked
      ? '••• •••'
      : `${rawPin.slice(0, 3)} ${rawPin.slice(3)}`
    : '--- ---';
  const holderName = [profile?.first_name, profile?.last_name]
    .filter(Boolean).join(' ') || 'Stampd Member';
  const memberSinceShort = profile?.created_at
    ? (() => {
        const d = new Date(profile.created_at!);
        return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
      })()
    : '—';

  const totalStamps = memberships.reduce((sum, m) => sum + (m.total_stamps_earned ?? 0), 0);
  const rewardsEarned = memberships.reduce((sum, m) => sum + (m.total_rewards_earned ?? 0), 0);

  // Hero carousel: incomplete cards sorted by progress; falls back to
  // complete cards ("claim it") so the carousel is never empty when cards exist.
  const incomplete = [...memberships]
    .filter(m => m.current_stamps < (m.loyalty_cards?.stamp_count_required ?? 10))
    .sort((a, b) => {
      const aReq = a.loyalty_cards?.stamp_count_required ?? 10;
      const bReq = b.loyalty_cards?.stamp_count_required ?? 10;
      return (b.current_stamps / bReq) - (a.current_stamps / aReq);
    });
  const heroCards = incomplete.length > 0 ? incomplete : memberships;

  // Get Started steps (Joyn-style onboarding ladder). Completed steps drop
  // out of the carousel; every card shows overall progress as n/4.
  const anyCardComplete = rewardsEarned > 0 ||
    memberships.some(m => m.current_stamps >= (m.loyalty_cards?.stamp_count_required ?? 10));
  const steps: {
    key: string;
    overline: string;
    title: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    iconColor: string;
    done: boolean;
    onPress: () => void;
  }[] = [
    {
      key: 'first-stamp',
      overline: 'Unlock Rewards',
      title: 'Earn your first stamp',
      icon: 'gift',
      iconColor: J.giftRed,
      done: totalStamps > 0,
      onPress: () => router.navigate('/(tabs)/discover'),
    },
    {
      key: 'collect-five',
      overline: 'Keep Collecting',
      title: 'Collect 5 stamps',
      icon: 'star',
      iconColor: Colors.gold,
      done: totalStamps >= 5,
      onPress: () => setView('cards'),
    },
    {
      key: 'fill-card',
      overline: 'Almost There',
      title: 'Fill a full stamp card',
      icon: 'card',
      iconColor: J.teal,
      done: anyCardComplete,
      onPress: () => setView('cards'),
    },
    {
      key: 'redeem',
      overline: 'Sweet Rewards',
      title: 'Redeem your free reward',
      icon: 'trophy',
      iconColor: J.amber,
      done: rewardsEarned > 0,
      onPress: () => router.navigate('/(tabs)/rewards'),
    },
  ];
  const completedSteps = steps.filter(st => st.done).length;
  const pendingSteps = steps.filter(st => !st.done);
  const stepPct = Math.max(6, Math.round((completedSteps / steps.length) * 100));
  const heroCount = specialSlides.length + heroCards.length + pendingSteps.length;

  const onHeroScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / (HERO_W + HERO_GAP));
    heroIndexRef.current = idx;
    if (idx !== heroIndex) setHeroIndex(idx);
  };

  const pauseHeroAutoplay = () => {
    heroPausedUntilRef.current = Date.now() + 10000;
  };

  // Auto-advance the hero carousel every 4s, wrapping back to the first
  // slide. Only runs while this tab is focused and there is more than one
  // slide; a user touch pauses it (see pauseHeroAutoplay).
  useEffect(() => {
    if (!isFocused || heroCount <= 1) return;
    const id = setInterval(() => {
      if (Date.now() < heroPausedUntilRef.current) return;
      const next = (heroIndexRef.current + 1) % heroCount;
      heroScrollRef.current?.scrollTo({ x: next * (HERO_W + HERO_GAP), animated: true });
    }, 4000);
    return () => clearInterval(id);
  }, [isFocused, heroCount]);

  return (
    <View style={s.root} ref={rootRef} collapsable={false}>
        {/* ===== Teal header ===== */}
        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          {/* Island badge and the bell share the top row */}
          <View style={s.topRow}>
          <TouchableOpacity
            style={s.locationChip}
            onPress={() => setIslandOpen(true)}
            activeOpacity={0.75}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityLabel={`Island: ${islandName}. Change island`}
          >
            <Ionicons name="location" size={12} color="rgba(255,255,255,0.8)" />
            <Text style={s.locationText}>{islandName}</Text>
            <Ionicons name="chevron-down" size={12} color="rgba(255,255,255,0.8)" style={{ marginLeft: 2 }} />
          </TouchableOpacity>
            <TouchableOpacity
              style={s.bellBtn}
              onPress={() => router.navigate('/notifications')}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={newNotifications > 0 ? `Notifications, ${newNotifications} new` : 'Notifications'}
            >
              <Ionicons name="notifications-outline" size={20} color="#fff" />
              {newNotifications > 0 && <View style={s.bellDot} />}
            </TouchableOpacity>
          </View>

          {/* Greeting */}
          <View style={s.heyRow}>
            <Text style={s.hey} numberOfLines={1}>Hey {greeting}</Text>
          </View>

          {/* A reward that is ready takes the counters' place until it is used */}
          {firstReady ? (
            <TouchableOpacity
              style={s.readyCard}
              activeOpacity={0.88}
              onPress={() => (firstReady.membership_id
                ? router.navigate(`/card/${firstReady.membership_id}`)
                : router.navigate('/(tabs)/rewards'))}
            >
              <View style={s.readyLogo}>
                {firstReady.merchants?.logo_url ? (
                  <Image source={{ uri: firstReady.merchants.logo_url }} style={s.heroTileImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
                ) : (
                  <Ionicons name="gift" size={20} color={Colors.goldDark} />
                )}
              </View>
              <View style={s.readyBody}>
                <Text style={s.readyEyebrow}>READY TO USE</Text>
                <Text style={s.readyTitle} numberOfLines={1}>Claim your {firstReady.reward_title}</Text>
                <Text style={s.readySub} numberOfLines={1}>
                  {firstReady.merchants?.business_name ?? 'Your reward'}
                  {readyRewards.length > 1 ? ` · ${readyRewards.length - 1} more ready` : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#2A1F04" />
            </TouchableOpacity>
          ) : (
          <View style={s.statsRow}>
            <View style={s.statCard}>
              <View style={s.statTop}>
                <Ionicons name="gift" size={21} color={J.giftRed} />
                <Text style={s.statNum}>{rewardsEarned}</Text>
              </View>
              <Text style={s.statLabel}>Rewards</Text>
            </View>
            <View style={s.statCard}>
              <View style={s.statTop}>
                <View style={s.amberDot} />
                <Text style={s.statNum}>{totalStamps}</Text>
              </View>
              <Text style={s.statLabel}>Stamps</Text>
            </View>
          </View>
          )}

          {/* Section header */}
          <View style={s.gsRow}>
            <Text style={s.gsTitle}>{pendingSteps.length > 0 ? 'Get Started' : 'Keep Going'}</Text>
            <TouchableOpacity
              style={s.gsLink}
              activeOpacity={0.7}
              onPress={() => {
                if (pendingSteps.length > 0) {
                  pauseHeroAutoplay();
                  heroScrollRef.current?.scrollTo({ x: (specialSlides.length + heroCards.length) * (HERO_W + HERO_GAP), animated: true });
                } else {
                  router.navigate('/my-cards');
                }
              }}
            >
              <Text style={s.gsLinkText}>{pendingSteps.length > 0 ? 'View all steps' : 'View all cards'}</Text>
              <Ionicons name="chevron-forward" size={13} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Hero carousel: card progress slides, then Get Started steps */}
          <ScrollView
            ref={heroScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={HERO_W + HERO_GAP}
            snapToAlignment="start"
            bounces={false}
            overScrollMode="never"
            onTouchStart={pauseHeroAutoplay}
            onScrollBeginDrag={pauseHeroAutoplay}
            onScrollEndDrag={pauseHeroAutoplay}
            onScroll={onHeroScroll}
            scrollEventThrottle={16}
            style={s.heroScroll}
            contentContainerStyle={s.heroScrollContent}
          >
            {/* A post from one of your shops goes first: same slide, gold tag */}
            {specialSlides.map((sp) => (
              <TouchableOpacity
                key={`special-${sp.id}`}
                activeOpacity={0.9}
                onPress={() => router.push(`/special/${sp.id}`)}
                style={[s.heroCard, { width: HERO_W }]}
              >
                <View style={s.heroLeft}>
                  <View style={s.specialTag}><Text style={s.specialTagText}>{tagLabel(sp)}</Text></View>
                  <Text style={s.heroOverline} numberOfLines={1}>{sp.business_name}</Text>
                  <View style={s.heroTitleRow}>
                    <Text style={s.heroTitle} numberOfLines={2}>{sp.text}</Text>
                    <Ionicons name="chevron-forward" size={15} color="#fff" />
                  </View>
                  {sp.earns_stamp && <Text style={s.specialEarns}>Earns a stamp</Text>}
                </View>
                <View style={s.heroTileWrap}>
                  <View style={s.heroTile}>
                    {sp.logo_url ? (
                      <Image source={{ uri: sp.logo_url }} style={s.heroTileImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
                    ) : (
                      <Text style={s.heroTileInitials}>
                        {sp.business_name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
                      </Text>
                    )}
                  </View>
                  <Ionicons name="megaphone" size={15} color={J.creamBar} style={s.heroSparkle} />
                </View>
              </TouchableOpacity>
            ))}

            {heroCards.map((m) => {
                const required = m.loyalty_cards?.stamp_count_required ?? 10;
                const collected = Math.min(m.current_stamps, required);
                const complete = collected >= required;
                const pct = Math.max(6, Math.round((collected / required) * 100));
                return (
                  <TouchableOpacity
                    key={m.id}
                    activeOpacity={0.9}
                    onPress={() => router.navigate(`/card/${m.id}`)}
                    style={[s.heroCard, { width: HERO_W }]}
                  >
                    <View style={s.heroLeft}>
                      <Text style={s.heroOverline} numberOfLines={1}>{m.merchants.business_name}</Text>
                      <View style={s.heroTitleRow}>
                        <Text style={s.heroTitle} numberOfLines={2}>
                          {complete ? `Claim your ${m.loyalty_cards?.reward_title ?? 'reward'}` : (m.loyalty_cards?.reward_title ?? 'Free reward')}
                        </Text>
                        <Ionicons name="chevron-forward" size={15} color="#fff" />
                      </View>
                      <View style={s.heroBarRow}>
                        <View style={s.heroBarTrack}>
                          <View style={[s.heroBarFill, { width: `${pct}%` }]} />
                        </View>
                        <Text style={s.heroFraction}>{collected}/{required}</Text>
                      </View>
                    </View>
                    <View style={s.heroTileWrap}>
                      <View style={s.heroTile}>
                        {m.merchants.logo_url ? (
                          <Image source={{ uri: m.merchants.logo_url }} style={s.heroTileImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
                        ) : (
                          <Text style={s.heroTileInitials}>
                            {m.merchants.business_name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
                          </Text>
                        )}
                      </View>
                      <Ionicons name="sparkles" size={15} color={J.creamBar} style={s.heroSparkle} />
                    </View>
                  </TouchableOpacity>
                );
              })}

            {pendingSteps.map((st) => (
              <TouchableOpacity
                key={st.key}
                activeOpacity={0.9}
                onPress={st.onPress}
                style={[s.heroCard, { width: HERO_W }]}
              >
                <View style={s.heroLeft}>
                  <Text style={s.heroOverline} numberOfLines={1}>{st.overline}</Text>
                  <View style={s.heroTitleRow}>
                    <Text style={s.heroTitle} numberOfLines={2}>{st.title}</Text>
                    <Ionicons name="chevron-forward" size={15} color="#fff" />
                  </View>
                  <View style={s.heroBarRow}>
                    <View style={s.heroBarTrack}>
                      <View style={[s.heroBarFill, { width: `${stepPct}%` }]} />
                    </View>
                    <Text style={s.heroFraction}>{completedSteps}/{steps.length}</Text>
                  </View>
                </View>
                <View style={s.heroTileWrap}>
                  <View style={s.heroTile}>
                    <Ionicons name={st.icon} size={30} color={st.iconColor} />
                  </View>
                  <Ionicons name="sparkles" size={15} color={J.creamBar} style={s.heroSparkle} />
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Pagination dots */}
          <View style={s.dotsRow}>
            {Array.from({ length: Math.max(1, Math.min(heroCount, 5)) }).map((_, i) => (
              <View key={i} style={[s.dot, i === Math.min(heroIndex, 4) && s.dotActive]} />
            ))}
          </View>
        </View>

        {/* ===== Cream sheet ===== */}
        <View style={s.sheet}>
          {/* PIN / Cards toggle */}
          <View style={s.toggleRow} ref={toggleRef} collapsable={false}>
            <TouchableOpacity
              style={[s.togglePill, view === 'shops' && s.togglePillActive]}
              onPress={() => setView('shops')}
              activeOpacity={0.8}
            >
              <Text style={[s.toggleText, view === 'shops' && s.toggleTextActive]}>PIN</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.togglePill, view === 'cards' && s.togglePillActive]}
              onPress={() => setView('cards')}
              activeOpacity={0.8}
            >
              <Text style={[s.toggleText, view === 'cards' && s.toggleTextActive]}>Cards</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.togglePill, view === 'today' && s.togglePillActive]}
              onPress={() => setView('today')}
              activeOpacity={0.8}
            >
              <Text style={[s.toggleText, view === 'today' && s.toggleTextActive]}>Today</Text>
              {allSpecials.length > 0 && (
                <View style={s.todayBadge}>
                  <Text style={s.todayBadgeText}>{allSpecials.length}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
          >
          {view === 'shops' ? (
            <>
              {/* Promo banner — photo bleeds to the right edge, green panel
                  meets it with a convex curve (Joyn silhouette) */}
              <View style={s.bannerShadow}>
                <TouchableOpacity
                  style={s.banner}
                  activeOpacity={0.9}
                  onPress={() => router.navigate('/(tabs)/discover')}
                >
                  <View style={s.bannerTextWrap}>
                    <Text style={s.bannerText}>Shop and earn rewards and treats from your favorite local spots!</Text>
                  </View>
                  <View style={s.bannerImageWrap}>
                    <Image
                      source={require('../../assets/banner.jpg')}
                      style={StyleSheet.absoluteFillObject}
                      contentFit="cover"
                    />
                    {/* Curved seam: photo bows outward into the green, apex sits low */}
                    <Svg
                      width={26}
                      height="100%"
                      viewBox="0 0 26 100"
                      preserveAspectRatio="none"
                      style={s.bannerCurve}
                      pointerEvents="none"
                    >
                      <Path d="M0 0 L 26 0 C 8 30, 2 80, 26 100 L 0 100 Z" fill={J.bannerGreen} />
                    </Svg>
                  </View>
                </TouchableOpacity>
              </View>

              {/* Banner dot */}
              <View style={s.bannerDotRow}>
                <View style={s.bannerDot} />
              </View>

              {/* Member PIN — the card */}
              <View ref={pinWrapRef} collapsable={false}>
                <PinCard
                  pinDisplay={pinDisplay}
                  holderName={holderName}
                  memberSince={memberSinceShort}
                  masked={isPinMasked}
                  onToggleMask={() => setIsPinMasked(!isPinMasked)}
                  onPress={() => copyPinToClipboard(rawPin)}
                />
              </View>
              <View style={s.pinFooterRow}>
                <Text style={s.pinFooterHint}>Tap card to copy · Show when you pay</Text>
                <TouchableOpacity
                  style={s.historyLink}
                  onPress={() => router.navigate('/history')}
                  activeOpacity={0.7}
                >
                  <Ionicons name="time-outline" size={13} color={J.teal} />
                  <Text style={s.historyLinkText}>History</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : view === 'today' ? (
            <>
              {allSpecials.length === 0 ? (
                <View style={s.emptyCards}>
                  <View style={s.emptyIconBox}>
                    <Ionicons name="megaphone-outline" size={28} color={J.teal} />
                  </View>
                  <Text style={s.emptyTitle}>Nothing on yet today</Text>
                  <Text style={s.emptyBody}>
                    Shops usually post before lunch. Check back, or browse every shop on Stampd.
                  </Text>
                  <TouchableOpacity
                    style={s.emptyButton}
                    onPress={() => router.navigate('/(tabs)/discover')}
                    activeOpacity={0.8}
                  >
                    <Text style={s.emptyButtonText}>Browse shops</Text>
                    <Ionicons name="arrow-forward" size={15} color="#fff" />
                  </TouchableOpacity>
                </View>
              ) : (
                <View>
                  {/* Your shops first, then everyone else, so the view is never personal-but-empty */}
                  <View style={s.cardsHeadRow}>
                    <Text style={s.cardsHeadLabel}>{mySpecials.length > 0 ? 'YOUR SPOTS TODAY' : 'ON TODAY'}</Text>
                    <TouchableOpacity
                      onPress={() => router.push('/today')}
                      activeOpacity={0.7}
                      style={s.walletLink}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={s.walletLinkText}>See all</Text>
                      <Ionicons name="chevron-forward" size={13} color={J.teal} />
                    </TouchableOpacity>
                  </View>
                  {mySpecials.length > 0 && (
                    <View style={s.tileGrid}>
                      {mySpecials.map(sp => (
                        <SpecialTile key={sp.id} special={sp} width={TILE_W} onPress={() => router.push(`/special/${sp.id}`)} />
                      ))}
                    </View>
                  )}
                  {otherSpecials.length > 0 && (
                    <>
                      {mySpecials.length > 0 && (
                        <Text style={[s.cardsHeadLabel, { marginTop: 20 }]}>AROUND THE ISLAND</Text>
                      )}
                      <View style={s.tileGrid}>
                        {otherSpecials.map(sp => (
                          <SpecialTile key={sp.id} special={sp} width={TILE_W} onPress={() => router.push(`/special/${sp.id}`)} />
                        ))}
                      </View>
                    </>
                  )}
                </View>
              )}
            </>
          ) : (
            <>
              {memberships.length === 0 ? (
                <View style={s.emptyCards}>
                  <View style={s.emptyIconBox}>
                    <Ionicons name="card-outline" size={28} color={J.teal} />
                  </View>
                  <Text style={s.emptyTitle}>No cards yet</Text>
                  <Text style={s.emptyBody}>
                    Show your PIN to the cashier when you pay. Your first stamp adds their card here automatically.
                  </Text>
                  <TouchableOpacity
                    style={s.emptyButton}
                    onPress={() => router.navigate('/(tabs)/discover')}
                    activeOpacity={0.8}
                  >
                    <Text style={s.emptyButtonText}>Browse places on Stampd</Text>
                    <Ionicons name="arrow-forward" size={15} color="#fff" />
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={s.cardsList}>
                  {/* Route to the full wallet stays visible with rewards or not */}
                  <View style={s.cardsHeadRow}>
                    <Text style={s.cardsHeadLabel}>YOUR CARDS</Text>
                    <TouchableOpacity
                      onPress={() => router.navigate('/my-cards')}
                      activeOpacity={0.7}
                      style={s.walletLink}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={s.walletLinkText}>Open wallet</Text>
                      <Ionicons name="chevron-forward" size={13} color={J.teal} />
                    </TouchableOpacity>
                  </View>
                  {memberships.map((m, i) => (
                    <StampCard
                      key={m.id}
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
                      onPress={() => router.navigate(`/card/${m.id}`)}
                    />
                  ))}
                </View>
              )}
            </>
          )}
          </ScrollView>
        </View>

      {toastVisible && (
        <View style={s.toastContainer}>
          <Ionicons name="checkmark-circle" size={15} color="#fff" />
          <Text style={s.toastText}>{toastMsg}</Text>
        </View>
      )}

      {tour && (
        <CoachMarks
          steps={tour}
          onDone={() => {
            setTour(null);
            markTourDone().catch(() => {});
          }}
        />
      )}

      <IslandPicker visible={islandOpen} onClose={() => setIslandOpen(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  // ===== Header =====
  header: { paddingHorizontal: 20, paddingBottom: 22 },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  locationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  locationText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#fff' },

  heyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  hey: { fontSize: 26, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.5 },

  // Bell: the way to notifications, with a gold dot when something is new
  bellBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute', top: 7, right: 8,
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: Colors.gold, borderWidth: 2, borderColor: J.teal,
  },

  // Gold card: a reward is waiting
  readyCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Colors.gold, borderRadius: 16,
    paddingVertical: 14, paddingHorizontal: 16, marginBottom: 22,
  },
  readyLogo: {
    width: 44, height: 44, borderRadius: 12, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
  },
  readyBody: { flex: 1, minWidth: 0 },
  readyEyebrow: { fontSize: 11, fontFamily: FontFamily.extrabold, color: '#2A1F04', letterSpacing: 1 },
  readyTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: '#2A1F04', letterSpacing: -0.3, marginTop: 1 },
  readySub: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#2A1F04', marginTop: 1 },

  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 22 },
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
  amberDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: J.amber },

  gsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  gsTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#fff', letterSpacing: -0.2 },
  gsLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  gsLinkText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#fff' },

  heroScroll: { marginHorizontal: -20 },
  heroScrollContent: { paddingHorizontal: 20, gap: HERO_GAP },
  heroCard: {
    flexDirection: 'row',
    backgroundColor: J.tealDeep,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
  },
  heroLeft: { flex: 1, paddingRight: 12 },
  heroOverline: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: 'rgba(255,255,255,0.65)',
    marginBottom: 4,
  },
  heroTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroTitle: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    color: '#fff',
    lineHeight: 22,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  heroBarRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  heroBarTrack: {
    width: 120,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
  },
  heroBarFill: { height: 5, borderRadius: 3, backgroundColor: J.creamBar },
  heroFraction: { fontSize: 11, fontFamily: FontFamily.semibold, color: 'rgba(255,255,255,0.8)' },
  heroTileWrap: { position: 'relative' },
  heroTile: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  heroTileImg: { width: '100%', height: '100%' },
  heroTileInitials: { fontSize: 20, fontFamily: FontFamily.extrabold, color: J.tealDeep },
  heroSparkle: { position: 'absolute', top: -8, right: -6 },

  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotActive: { backgroundColor: '#fff' },

  // ===== Sheet =====
  sheet: {
    flex: 1,
    backgroundColor: J.cream,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    overflow: 'hidden',
  },

  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  togglePill: {
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  togglePillActive: { backgroundColor: J.teal },
  toggleText: { fontSize: 13, fontFamily: FontFamily.semibold, color: J.ink },
  toggleTextActive: { color: '#fff', fontFamily: FontFamily.bold },
  todayBadge: {
    marginLeft: 6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: Colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBadgeText: { fontSize: 10, fontFamily: FontFamily.extrabold, color: '#0C2E29' },
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: TILE_GAP, marginTop: 12 },

  specialTag: {
    alignSelf: 'flex-start',
    height: 18,
    paddingHorizontal: 7,
    borderRadius: 9,
    backgroundColor: Colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  specialTagText: { fontSize: 9, fontFamily: FontFamily.extrabold, color: '#0C2E29', letterSpacing: 0.6 },
  specialEarns: { fontSize: 11, fontFamily: FontFamily.semibold, color: 'rgba(255,255,255,0.8)', marginTop: 8 },

  bannerShadow: {
    borderRadius: 16,
    marginBottom: 10,
    ...Shadow.md,
  },
  banner: {
    flexDirection: 'row',
    height: 88,
    backgroundColor: J.bannerGreen,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#fff',
    overflow: 'hidden',
  },
  bannerTextWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 10,
  },
  bannerText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#fff',
    lineHeight: 18,
  },
  bannerImageWrap: {
    width: '42%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bannerCurve: {
    position: 'absolute',
    left: -1,
    top: 0,
    bottom: 0,
  },

  bannerDotRow: { height: 24, justifyContent: 'center', marginBottom: 18 },
  bannerDot: {
    alignSelf: 'center',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: J.ink,
    opacity: 0.85,
  },
  pinFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingHorizontal: 4,
  },
  pinFooterHint: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  historyLinkText: { fontSize: 12, fontFamily: FontFamily.bold, color: J.teal },

  cardsList: { gap: 14 },
  cardsHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -2 },
  cardsHeadLabel: { fontSize: 11, fontFamily: FontFamily.semibold, color: J.inkSoft, letterSpacing: 0.8 },
  walletLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  walletLinkText: { fontSize: 13, fontFamily: FontFamily.bold, color: J.teal },

  emptyCards: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    ...Shadow.sm,
  },
  emptyIconBox: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: 'rgba(0,96,90,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0,96,90,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: J.ink, marginBottom: 6 },
  emptyBody: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: Palette.inkSoft,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 260,
    marginBottom: 18,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: J.teal,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 22,
  },
  emptyButtonText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },

  toastContainer: {
    position: 'absolute',
    bottom: 50,
    alignSelf: 'center',
    backgroundColor: 'rgba(22, 36, 40, 0.95)',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 9999,
    ...Shadow.md,
  },
  toastText: { color: '#fff', fontSize: 12, fontFamily: FontFamily.semibold },
});
