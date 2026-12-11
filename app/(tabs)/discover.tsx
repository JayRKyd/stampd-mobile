import { useState, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { useSpecialsToday } from '@/lib/specials';
import { useIsland } from '@/lib/island';
import { IslandPicker } from '@/components/IslandPicker';
import { cardGradient, shadeColor } from '@/lib/cardColor';
import { earnRule } from '@/lib/visitLabel';
import { LinearGradient } from 'expo-linear-gradient';
import { SpecialTile } from '@/components/SpecialTile';
import { useNewNotificationCount } from '@/lib/notificationsSeen';
import { Colors, FontFamily, Palette as J, Spacing, Shadow } from '@/constants/theme';

type Merchant = {
  id: string;
  business_name: string;
  category: string;
  address: string | null;
  logo_url: string | null;
  // Optional: data cached by an older version of the app has none
  cover_image_url?: string | null;
  merchant_type: 'business' | 'individual' | null;
  trade: string | null;
  workplace: string | null;
  loyalty_cards: { reward_title: string; card_color: string | null; stamp_count_required: number; visit_label: string | null }[];
};

// "Your spots" is added after All, ahead of Pros, once the person holds a card
const YOUR_SPOTS = 'Your spots';
const CATEGORIES = ['All', 'Pros', 'Food & Dining', 'Coffee & Drinks', 'Health & Wellness', 'Retail', 'Beauty & Salon', 'Entertainment'];

const CATEGORY_ICONS: Record<string, string> = {
  'Pros': 'person-outline',
  'Food & Dining': 'restaurant-outline',
  'Coffee & Drinks': 'cafe-outline',
  'Health & Wellness': 'fitness-outline',
  'Retail': 'bag-handle-outline',
  'Beauty & Salon': 'cut-outline',
  'Entertainment': 'musical-notes-outline',
};

export default function DiscoverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  // The directory is one island at a time; the label in the header switches it
  const { island, islandName } = useIsland();
  const [islandOpen, setIslandOpen] = useState(false);

  const { data: dirData, isLoading: loading } = useCachedData(`discover:${island}`, async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const [{ data: ms }, { data }, { data: rw }] = await Promise.all([
      supabase
        .from('memberships')
        .select('current_stamps, merchants(id)')
        .eq('user_id', user.id),
      supabase
        .from('merchants')
        .select('id, business_name, category, address, logo_url, cover_image_url, merchant_type, trade, workplace, loyalty_cards(reward_title, card_color, stamp_count_required, visit_label)')
        .eq('is_active', true)
        .eq('island', island)
        .order('business_name'),
      // Rewards waiting to be used, to flag the shops they are at
      supabase.from('rewards').select('merchant_id').eq('user_id', user.id).eq('status', 'pending'),
    ]);

    // Stamps on the person's card at each shop, and rewards ready there
    const stampsAt: Record<string, number> = {};
    for (const m of ((ms ?? []) as any[])) {
      if (m?.merchants?.id) stampsAt[m.merchants.id] = m.current_stamps ?? 0;
    }
    const readyAt: Record<string, number> = {};
    for (const r of ((rw ?? []) as any[])) {
      if (r?.merchant_id) readyAt[r.merchant_id] = (readyAt[r.merchant_id] ?? 0) + 1;
    }

    return {
      stampsAt,
      readyAt,
      joinedIds: ((ms ?? []) as any[]).map(m => m.merchants?.id).filter(Boolean) as string[],
      merchants: ((data as any) ?? []) as Merchant[],
    };
  });

  const merchants = dirData?.merchants ?? [];
  const joinedIds = dirData?.joinedIds ?? [];
  // Both are missing from data cached by an older version of the app
  const stampsAt: Record<string, number> = dirData?.stampsAt ?? {};
  const readyAt: Record<string, number> = dirData?.readyAt ?? {};
  const newNotifications = useNewNotificationCount();
  const hasSpots = joinedIds.length > 0;
  const categories = hasSpots ? ['All', YOUR_SPOTS, ...CATEGORIES.slice(1)] : CATEGORIES;
  const { specials } = useSpecialsToday();
  const specialMerchantIds = new Set(specials.map(sp => sp.merchant_id));

  const filtered = useMemo(() => {
    let results = merchants;
    if (activeCategory === YOUR_SPOTS) {
      results = results.filter(m => joinedIds.includes(m.id));
    } else if (activeCategory === 'Pros') {
      results = results.filter(m => m.merchant_type === 'individual');
    } else if (activeCategory !== 'All') {
      results = results.filter(m => m.category === activeCategory);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      // Match name OR category/trade, so "barber" finds barbers
      results = results.filter(m =>
        m.business_name.toLowerCase().includes(q) ||
        (m.category ?? '').toLowerCase().includes(q)
      );
    }
    // The places you already go lead the list; the rest keep their A to Z order
    return [...results]
      .map((m, order) => ({ m, order }))
      .sort((a, b) =>
        (joinedIds.includes(b.m.id) ? 1 : 0) - (joinedIds.includes(a.m.id) ? 1 : 0) || a.order - b.order)
      .map(x => x.m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, activeCategory, merchants, joinedIds.join(',')]);

  function initials(name: string) {
    return name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
  }

  return (
    <View style={s.root}>
      {/* Teal header */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <View style={s.headerRow}>
          {/* Same island pill as Home */}
          <TouchableOpacity
            style={s.islandBtn}
            onPress={() => setIslandOpen(true)}
            activeOpacity={0.75}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityLabel={`Island: ${islandName}. Change island`}
          >
            <Ionicons name="location" size={12} color="rgba(255,255,255,0.8)" />
            <Text style={s.headerEyebrow}>{islandName}</Text>
            <Ionicons name="chevron-down" size={12} color="rgba(255,255,255,0.8)" />
          </TouchableOpacity>
          <TouchableOpacity
            style={s.headerBell}
            onPress={() => router.navigate('/notifications')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={newNotifications > 0 ? `Notifications, ${newNotifications} new` : 'Notifications'}
          >
            <Ionicons name="notifications-outline" size={20} color="#fff" />
            {newNotifications > 0 && <View style={s.bellDot} />}
          </TouchableOpacity>
        </View>
        <Text style={s.headerTitle}>Discover</Text>

        {/* Search inside header */}
        <View style={s.searchBar}>
          <Ionicons name="search" size={17} color="#9AA5A3" />
          <TextInput
            style={s.searchInput}
            placeholder="Search businesses"
            maxFontSizeMultiplier={1.2}
            placeholderTextColor="#9AA5A3"
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} activeOpacity={0.7}>
              <Ionicons name="close-circle" size={16} color="#9AA5A3" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Cream sheet */}
      <View style={s.sheet}>
        {/* Category chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.chipsScroll}
          contentContainerStyle={s.chipsContent}
        >
          {categories.map(cat => {
            const icon = CATEGORY_ICONS[cat];
            const active = activeCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                onPress={() => setActiveCategory(cat)}
                style={[s.chip, active && s.chipActive]}
                activeOpacity={0.7}
              >
                {icon && (
                  <Ionicons
                    name={icon as any}
                    size={13}
                    color={active ? '#fff' : J.inkSoft}
                  />
                )}
                <Text style={[s.chipText, active && s.chipTextActive]}>
                  {cat === YOUR_SPOTS ? `${cat} ${joinedIds.length}` : cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* List */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 100 }]}
        >
          {/* What's on today: a row of posts to swipe, and the way to all of them */}
          {specials.length > 0 && !search.trim() && activeCategory === 'All' && (
            <View style={s.todayBlock}>
              <View style={s.todayHead}>
                <Text style={s.todayTitle}>On today</Text>
                <TouchableOpacity onPress={() => router.push('/today')} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={s.todayLink}>See all {specials.length}</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={s.todayScroll}
                contentContainerStyle={s.todayScrollContent}
              >
                {specials.slice(0, 8).map(sp => (
                  <SpecialTile key={sp.id} special={sp} width={122} onPress={() => router.push(`/special/${sp.id}`)} />
                ))}
              </ScrollView>
            </View>
          )}

          {!loading && filtered.length > 0 && (
            <Text style={s.resultsLabel}>
              {filtered.length} {filtered.length === 1 ? 'business' : 'businesses'}
              {activeCategory === 'All' ? ` in ${islandName}` : activeCategory === YOUR_SPOTS ? ` you collect at in ${islandName}` : ` in ${activeCategory} · ${islandName}`}
            </Text>
          )}

          {loading ? (
            <View style={s.loader}>
              <ActivityIndicator color={J.teal} size="large" />
            </View>
          ) : filtered.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIconBox}>
                <Ionicons name="search-outline" size={28} color={J.inkSoft} />
              </View>
              <Text style={s.emptyTitle}>
                {search.trim() || activeCategory !== 'All' ? 'No businesses found' : `Nothing in ${islandName} yet`}
              </Text>
              <Text style={s.emptyBody}>
                {search.trim()
                  ? `No results for "${search}". Try a different name`
                  : activeCategory === YOUR_SPOTS
                  ? `None of your spots are in ${islandName}. Switch islands to see them.`
                  : activeCategory !== 'All'
                  ? `No ${activeCategory === 'Pros' ? 'pros' : activeCategory.toLowerCase()} in ${islandName} yet`
                  : 'Businesses here are joining soon. Switch islands to browse elsewhere.'}
              </Text>
              {(search.trim() || activeCategory !== 'All') && (
                <TouchableOpacity
                  onPress={() => { setSearch(''); setActiveCategory('All'); }}
                  style={s.emptyAction}
                  activeOpacity={0.7}
                >
                  <Text style={s.emptyActionText}>Clear filters</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : filtered.map((m, idx) => {
            const card = m.loyalty_cards?.[0];
            const isJoined = joinedIds.includes(m.id);
            // People render as circles, places as rounded squares
            const isIndividual = m.merchant_type === 'individual';
            // Merchants sometimes type the "@" themselves (the onboarding
            // placeholder shows one) — strip it so we never render "@ @"
            const workplace = m.workplace?.replace(/^@\s*/, '') ?? null;
            const tradeLabel = isIndividual && m.category === 'Other' ? 'Independent Pro' : m.category;
            const subLine = isIndividual
              ? `${tradeLabel}${workplace ? ` · @ ${workplace}` : ''}`
              : m.category;
            // Same brand-color language as StampCard: merchant color (or a
            // stable fallback) drives the accents and the reward strip.
            const brand = cardGradient(card?.card_color, m.id.charCodeAt(0))[0];
            const dark = shadeColor(brand, 0.3);
            const postedToday = specialMerchantIds.has(m.id);
            const ready = readyAt[m.id] ?? 0;

            return (
              <TouchableOpacity
                key={m.id}
                style={s.card}
                onPress={() => router.navigate(`/discover/${m.id}`)}
                activeOpacity={0.92}
              >
                {/* The shop's own photo leads the card when it has one, under a
                    light tint so every photo sits in the same set */}
                {m.cover_image_url ? (
                  <View style={s.cover}>
                    <Image source={{ uri: m.cover_image_url }} style={StyleSheet.absoluteFillObject} contentFit="cover" transition={150} cachePolicy="memory-disk" />
                    <LinearGradient
                      colors={['rgba(6,37,31,0.28)', 'rgba(6,37,31,0.05)', 'rgba(6,37,31,0.45)']}
                      locations={[0, 0.45, 1]}
                      style={StyleSheet.absoluteFillObject}
                    />
                  </View>
                ) : null}
                {postedToday && m.cover_image_url && (
                  <View style={[s.postedTag, s.postedTagOnCover]}>
                    <Text style={s.postedTagText}>POSTED TODAY</Text>
                  </View>
                )}
                <View style={[s.cardInner, m.cover_image_url ? s.cardInnerUnderCover : null]}>
                  {/* Logo */}
                  <View style={[s.logoWrap, m.cover_image_url ? s.logoWrapOnCover : null]}>
                    {m.logo_url ? (
                      <View style={[s.logoBox, isIndividual && s.logoBoxRound]}>
                        <Image source={{ uri: m.logo_url }} style={s.logoImg} contentFit={isIndividual ? 'cover' : 'contain'} transition={150} cachePolicy="memory-disk" />
                      </View>
                    ) : (
                      <View style={[s.logoBox, isIndividual && s.logoBoxRound, { backgroundColor: `${brand}1A` }]}>
                        <Text style={[s.logoInitials, { color: dark }]}>{initials(m.business_name)}</Text>
                      </View>
                    )}
                    {isJoined && (
                      <View style={s.memberDot}>
                        <Ionicons name="checkmark" size={9} color="#fff" />
                      </View>
                    )}
                  </View>

                  {/* Info */}
                  <View style={s.cardInfo}>
                    {/* With no photo to sit on, the tag goes above the name */}
                    {postedToday && !m.cover_image_url && (
                      <View style={[s.postedTag, s.postedTagInline]}>
                        <Text style={s.postedTagText}>POSTED TODAY</Text>
                      </View>
                    )}
                    <Text style={s.cardName} numberOfLines={1}>{m.business_name}</Text>
                    <Text style={s.cardCategory} numberOfLines={1}>{subLine}</Text>
                    {m.address ? (
                      <View style={s.cardAddress}>
                        <Ionicons name="location-outline" size={11} color={J.inkMuted} />
                        <Text style={s.cardAddressText} numberOfLines={1}>{m.address}</Text>
                      </View>
                    ) : null}
                  </View>

                  <Ionicons name="chevron-forward" size={16} color={J.inkMuted} />
                </View>

                {/* Deal-math pills (Joyn style): earn rule + payoff */}
                {card && isJoined ? (
                  // A shop you collect at shows your own card, not the pitch
                  <View style={s.cardFooter}>
                    <View style={s.minePill}>
                      <Text style={s.minePillText}>
                        Your card · {Math.min(stampsAt[m.id] ?? 0, card.stamp_count_required)} of {card.stamp_count_required}
                      </Text>
                    </View>
                    {ready > 0 && (
                      <View style={s.readyPill}>
                        <Text style={s.readyPillText}>{ready === 1 ? '1 reward ready' : `${ready} rewards ready`}</Text>
                      </View>
                    )}
                  </View>
                ) : card && (
                  <View style={s.cardFooter}>
                    <View style={s.earnPill}>
                      <Text style={s.earnPillText}>{earnRule(card.visit_label)}</Text>
                    </View>
                    <View style={s.rewardPill}>
                      <Text style={[s.rewardPillText, s.rewardPillCount]} numberOfLines={1}>
                        {card.stamp_count_required} ={' '}
                      </Text>
                      <Ionicons name="gift" size={12} color={Colors.goldDark} />
                      <Text style={s.rewardPillText} numberOfLines={1}> {card.reward_title}</Text>
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <IslandPicker visible={islandOpen} onClose={() => setIslandOpen(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  // Header
  header: { backgroundColor: J.teal, paddingHorizontal: 20, paddingBottom: 20 },
  headerRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 12,
  },
  islandBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    height: 30, borderRadius: 15, paddingHorizontal: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)',
  },
  headerEyebrow: {
    fontSize: 13, lineHeight: 17, includeFontPadding: false,
    fontFamily: FontFamily.semibold, color: '#fff',
  },
  bellDot: {
    position: 'absolute', top: 7, right: 8,
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: Colors.gold, borderWidth: 2, borderColor: J.teal,
  },
  headerTitle: {
    fontSize: 30, fontFamily: FontFamily.extrabold,
    color: '#fff', letterSpacing: -0.6, lineHeight: 34, marginBottom: Spacing.lg,
  },
  headerBell: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },

  // Search (inside header)
  searchBar: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 24,
    paddingHorizontal: 14, height: 48,
    gap: Spacing.sm,
  },
  searchInput: {
    flex: 1, fontSize: 15,
    fontFamily: FontFamily.medium, color: J.ink,
  },

  // Sheet
  sheet: {
    flex: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 18, overflow: 'hidden',
  },

  // Chips — explicit height so the flex layout can never squeeze
  // the row and clip the 34px chips
  chipsScroll: { height: 38, flexGrow: 0, flexShrink: 0, marginBottom: Spacing.xs },
  chipsContent: { paddingHorizontal: 20, gap: Spacing.sm, alignItems: 'center' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 14, height: 34, borderRadius: 17,
    backgroundColor: '#fff',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
  },
  chipActive: { backgroundColor: J.teal, borderColor: J.teal },
  chipText: { fontSize: 13, fontFamily: FontFamily.semibold, color: J.inkSoft },
  chipTextActive: { color: '#fff', fontFamily: FontFamily.bold },

  // Results label
  resultsLabel: {
    fontSize: 12, fontFamily: FontFamily.medium,
    color: J.inkSoft, marginBottom: Spacing.md,
  },

  // List
  list: { paddingHorizontal: 20, paddingTop: Spacing.sm },
  loader: { alignItems: 'center', paddingVertical: 80 },

  // Card
  card: {
    backgroundColor: '#fff',
    borderRadius: 20, marginBottom: 14,
    ...Shadow.md, overflow: 'hidden',
  },
  cardInner: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 14,
    gap: 12,
  },

  // Logo
  logoWrap: { position: 'relative' },
  // Cover photo, and the pieces that sit on or under it
  cover: { height: 96, backgroundColor: J.lineSoft },
  cardInnerUnderCover: { paddingTop: 0 },
  logoWrapOnCover: { marginTop: -18 },
  postedTag: {
    backgroundColor: Colors.gold, borderRadius: 10,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  postedTagOnCover: { position: 'absolute', top: 10, left: 10, zIndex: 2 },
  postedTagInline: { alignSelf: 'flex-start', marginBottom: 4 },
  postedTagText: { fontSize: 10, lineHeight: 13, includeFontPadding: false, fontFamily: FontFamily.extrabold, color: '#0C2E29', letterSpacing: 0.4 },
  // Your own card and a waiting reward wear the same soft pills as every other card
  minePill: { height: 26, borderRadius: 13, paddingHorizontal: 10, backgroundColor: 'rgba(0,96,90,0.08)', alignItems: 'center', justifyContent: 'center' },
  minePillText: { fontSize: 12, fontFamily: FontFamily.semibold, color: J.teal },
  readyPill: { height: 26, borderRadius: 13, paddingHorizontal: 10, backgroundColor: Colors.goldMuted, alignItems: 'center', justifyContent: 'center' },
  readyPillText: { fontSize: 12, fontFamily: FontFamily.bold, color: Colors.goldDark },

  // On today: a row of posts above the list
  todayBlock: { marginBottom: 16 },
  todayHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
  todayTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.3 },
  todayLink: { fontSize: 13, fontFamily: FontFamily.bold, color: J.teal },
  todayScroll: { marginHorizontal: -20, flexGrow: 0 },
  todayScrollContent: { paddingHorizontal: 20, gap: 10 },
  logoBox: {
    width: 56, height: 56, borderRadius: 14, overflow: 'hidden',
    backgroundColor: '#fff', borderWidth: 1, borderColor: J.line,
    alignItems: 'center', justifyContent: 'center',
  },
  logoBoxRound: { borderRadius: 28 },
  logoImg: { width: '100%', height: '100%' },
  logoInitials: { fontSize: 20, fontFamily: FontFamily.extrabold },
  memberDot: {
    position: 'absolute', bottom: -3, right: -3,
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: Colors.success,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: '#fff',
  },
  todayStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: J.teal,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginHorizontal: 20, // line up with the business cards below
    marginBottom: 12,
  },
  todayStripIcon: {
    width: 28, height: 28, borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  todayStripText: { flex: 1, fontSize: 13, fontFamily: FontFamily.semibold, color: '#fff' },
  todayStripCount: { fontFamily: FontFamily.extrabold, color: Colors.gold },
  todayStripLink: { fontSize: 12, fontFamily: FontFamily.bold, color: 'rgba(255,255,255,0.85)' },
  todayDot: {
    position: 'absolute', top: -3, right: -3,
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: Colors.gold,
    borderWidth: 2, borderColor: '#fff',
  },

  // Card info
  cardInfo: { flex: 1 },
  cardName: {
    fontSize: 16, fontFamily: FontFamily.extrabold,
    color: J.ink, letterSpacing: -0.3,
  },
  cardCategory: {
    fontSize: 12, fontFamily: FontFamily.medium,
    color: J.inkSoft, marginTop: 2,
  },
  cardAddress: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 },
  cardAddressText: {
    fontSize: 12, fontFamily: FontFamily.regular,
    color: J.inkMuted, flex: 1,
  },

  // Card footer (deal-math pills)
  cardFooter: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingBottom: 12, paddingTop: 10,
    borderTopWidth: 1, borderTopColor: J.lineSoft,
  },
  earnPill: {
    height: 26, borderRadius: 13, paddingHorizontal: 10,
    backgroundColor: 'rgba(0,96,90,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  earnPillText: { fontSize: 12, fontFamily: FontFamily.semibold, color: J.teal },
  rewardPill: {
    height: 26, borderRadius: 13, paddingHorizontal: 10,
    backgroundColor: Colors.goldMuted,
    flexDirection: 'row', alignItems: 'center',
    flexShrink: 1,
  },
  rewardPillText: { fontSize: 12, fontFamily: FontFamily.bold, color: Colors.goldDark, flexShrink: 1 },
  // The "10 = " never gives up room; only the reward's name shortens
  rewardPillCount: { flexShrink: 0 },

  // Empty state
  empty: { alignItems: 'center', paddingVertical: 60, gap: Spacing.sm },
  emptyIconBox: {
    width: 64, height: 64, borderRadius: 16,
    backgroundColor: '#fff', borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.06)',
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm,
  },
  emptyTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: J.ink },
  emptyBody: {
    fontSize: 13, fontFamily: FontFamily.regular,
    color: J.inkSoft, textAlign: 'center', maxWidth: 260,
  },
  emptyAction: {
    marginTop: Spacing.sm, paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md, borderRadius: 22,
    backgroundColor: J.teal,
  },
  emptyActionText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
});
