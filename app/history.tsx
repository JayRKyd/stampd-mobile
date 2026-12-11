import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { IconTicket } from '@tabler/icons-react-native';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { cardGradient } from '@/lib/cardColor';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';

// One line of history: a stamp, a reward earned, or a reward used
type Entry = {
  key: string;
  kind: 'stamp' | 'earned' | 'used';
  at: string;
  membership_id: string | null;
  shop: string;
  logo_url: string | null;
  color: string;
  title: string;
  sub: string;
};

type HistoryData = {
  entries: Entry[];
  stamps: number;
  cards: number;
  rewards: number;
  // True when the stamp list was cut off at the fetch limit
  capped: boolean;
};

type Filter = 'all' | 'stamps' | 'rewards';
const STAMP_LIMIT = 50;

function initialsOf(name: string) {
  return name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
}

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>('all');

  const { data, isLoading } = useCachedData<HistoryData>('history', async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;

      const [{ data: memberships }, { data: stampEvents }, { data: rewards }] = await Promise.all([
        supabase
          .from('memberships')
          .select('id, total_stamps_earned, merchants (business_name, logo_url), loyalty_cards (card_color, stamp_count_required)')
          .eq('user_id', user.id),
        supabase
          .from('stamp_events')
          .select('id, created_at, stamp_number, membership_id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(STAMP_LIMIT),
        supabase
          .from('rewards')
          .select('id, reward_title, status, created_at, redeemed_at, membership_id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(STAMP_LIMIT),
      ]);

      // A card whose shop did not resolve (hidden or deleted) is skipped
      const ms = ((memberships as any[]) ?? []).filter(m => m?.merchants);
      const byId: Record<string, { name: string; logo: string | null; color: string; required: number }> = {};
      ms.forEach((m, i) => {
        byId[m.id] = {
          name: m.merchants?.business_name ?? 'A shop',
          logo: m.merchants?.logo_url ?? null,
          color: cardGradient(m.loyalty_cards?.card_color, i)[0],
          required: m.loyalty_cards?.stamp_count_required ?? 0,
        };
      });

      const entries: Entry[] = [];
      for (const e of ((stampEvents as any[]) ?? [])) {
        const m = byId[e?.membership_id];
        if (!m || !e?.created_at) continue;
        const n = e.stamp_number ?? 0;
        entries.push({
          key: `s-${e.id}`, kind: 'stamp', at: e.created_at, membership_id: e.membership_id,
          shop: m.name, logo_url: m.logo, color: m.color,
          title: m.name,
          sub: m.required > 0 && n <= m.required ? `Stamp ${n} of ${m.required}` : `Stamp ${n}`,
        });
      }
      const rw = (rewards as any[]) ?? [];
      for (const r of rw) {
        const m = byId[r?.membership_id];
        const shop = m?.name ?? 'A shop';
        const base = {
          membership_id: m ? r.membership_id : null,
          shop, logo_url: m?.logo ?? null, color: m?.color ?? J.teal, sub: shop,
        };
        if (r?.created_at) {
          entries.push({ ...base, key: `e-${r.id}`, kind: 'earned', at: r.created_at, title: `Card filled: ${r.reward_title} earned` });
        }
        if (r?.status === 'redeemed' && r?.redeemed_at) {
          entries.push({ ...base, key: `u-${r.id}`, kind: 'used', at: r.redeemed_at, title: `Reward used: ${r.reward_title}` });
        }
      }
      entries.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

      return {
        entries,
        stamps: ms.reduce((sum, m) => sum + (m.total_stamps_earned ?? 0), 0),
        cards: ms.length,
        rewards: rw.length,
        capped: ((stampEvents as any[]) ?? []).length >= STAMP_LIMIT,
      };
    } catch {
      return null;
    }
  });

  const all = data?.entries ?? [];
  const shown = filter === 'stamps' ? all.filter(e => e.kind === 'stamp')
    : filter === 'rewards' ? all.filter(e => e.kind !== 'stamp')
    : all;

  // Entries arrive newest first; a new month opens a new group
  const thisYear = new Date().getFullYear();
  const groups: { label: string; items: Entry[] }[] = [];
  for (const e of shown) {
    const d = new Date(e.at);
    const label = d.toLocaleDateString('en-US', d.getFullYear() === thisYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(e);
    else groups.push({ label, items: [e] });
  }

  const pills: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'stamps', label: 'Stamps' },
    { key: 'rewards', label: 'Rewards' },
  ];

  return (
    <View style={s.root}>
      {/* Teal header, like the other screens */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <View style={s.headerRow}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={s.backBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={20} color={J.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.headerTitle}>Stamp history</Text>
            <Text style={s.headerEyebrow}>EVERY STAMP AND REWARD</Text>
          </View>
        </View>

        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={s.statNum}>{data ? data.stamps : '–'}</Text>
            <Text style={s.statLabel}>Stamps so far</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statNum}>{data ? data.cards : '–'}</Text>
            <Text style={s.statLabel}>Cards</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statNum}>{data ? data.rewards : '–'}</Text>
            <Text style={s.statLabel}>Rewards earned</Text>
          </View>
        </View>
      </View>

      <View style={s.sheet}>
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          {isLoading && all.length === 0 ? (
            <View style={s.loadingWrap}>
              <ActivityIndicator color={J.teal} />
            </View>
          ) : all.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIcon}>
                <Ionicons name="time-outline" size={28} color={J.teal} />
              </View>
              <Text style={s.emptyTitle}>No activity yet</Text>
              <Text style={s.emptyText}>
                Say your PIN when you pay at a local spot. Every stamp lands here.
              </Text>
              <TouchableOpacity
                style={s.emptyBtn}
                onPress={() => router.navigate('/(tabs)/discover')}
                activeOpacity={0.85}
              >
                <Text style={s.emptyBtnText}>Find shops near you</Text>
                <Ionicons name="arrow-forward" size={15} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={s.pillRow}>
                {pills.map(p => {
                  const on = p.key === filter;
                  return (
                    <TouchableOpacity
                      key={p.key}
                      style={[s.pill, on && s.pillOn]}
                      onPress={() => setFilter(p.key)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[s.pillText, on && s.pillTextOn]}>{p.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {shown.length === 0 && (
                <Text style={s.noneText}>
                  {filter === 'rewards' ? 'No rewards yet. Fill a card and it shows here.' : 'No stamps yet.'}
                </Text>
              )}

              {groups.map(group => (
                <View key={group.label} style={s.group}>
                  <Text style={s.groupLabel}>{group.label.toUpperCase()}</Text>
                  <View style={s.groupCard}>
                    {group.items.map((e, i) => {
                      const d = new Date(e.at);
                      const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                      const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
                      const Row: any = e.membership_id ? TouchableOpacity : View;
                      return (
                        <Row
                          key={e.key}
                          style={[s.row, i !== group.items.length - 1 && s.rowBorder]}
                          {...(e.membership_id
                            ? { onPress: () => router.navigate(`/card/${e.membership_id}`), activeOpacity: 0.75 }
                            : {})}
                        >
                          {e.kind === 'stamp' ? (
                            <View style={[s.logo, !e.logo_url && { backgroundColor: e.color, borderWidth: 0 }]}>
                              {e.logo_url ? (
                                <Image source={{ uri: e.logo_url }} style={s.logoImg} contentFit="contain" cachePolicy="memory-disk" />
                              ) : (
                                <Text style={s.logoInitials}>{initialsOf(e.shop)}</Text>
                              )}
                            </View>
                          ) : (
                            <View style={[s.logo, e.kind === 'used' ? s.logoUsed : s.logoEarned]}>
                              {e.kind === 'used'
                                ? <IconTicket size={18} strokeWidth={2} color="#2A1F04" />
                                : <Ionicons name="gift" size={17} color={Colors.goldDark} />}
                            </View>
                          )}
                          <View style={s.rowBody}>
                            <Text style={s.rowTitle} numberOfLines={1}>{e.title}</Text>
                            <Text style={s.rowSub} numberOfLines={1}>{e.sub}</Text>
                          </View>
                          <View style={s.rowWhen}>
                            <Text style={s.rowDate}>{date}</Text>
                            <Text style={s.rowDate}>{time}</Text>
                          </View>
                        </Row>
                      );
                    })}
                  </View>
                </View>
              ))}

              {shown.length > 0 && (
                <Text style={s.endText}>
                  {data?.capped
                    ? `Showing your last ${STAMP_LIMIT} stamps. Open a card for its full history.`
                    : "That's everything so far."}
                </Text>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  header: { backgroundColor: J.teal, paddingHorizontal: 20, paddingBottom: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  backBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: J.cream,
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.3 },
  headerEyebrow: { fontSize: 11, fontFamily: FontFamily.bold, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.8, marginTop: 1 },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 },
  statNum: { fontSize: 20, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.3 },
  statLabel: { fontSize: 11, fontFamily: FontFamily.medium, color: J.inkSoft, marginTop: 1 },

  sheet: {
    flex: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden',
  },
  scroll: { paddingHorizontal: 20, paddingTop: 18 },

  pillRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  pill: {
    height: 34, borderRadius: 17, paddingHorizontal: 14,
    backgroundColor: '#fff', borderWidth: 1, borderColor: J.line,
    alignItems: 'center', justifyContent: 'center',
  },
  pillOn: { backgroundColor: J.teal, borderColor: J.teal },
  pillText: { fontSize: 13, lineHeight: 17, includeFontPadding: false, fontFamily: FontFamily.semibold, color: J.ink },
  pillTextOn: { fontFamily: FontFamily.bold, color: '#fff' },
  noneText: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, paddingVertical: 12 },

  group: { marginBottom: 16 },
  groupLabel: {
    fontSize: 11, fontFamily: FontFamily.semibold, color: J.inkSoft,
    letterSpacing: 0.8, marginBottom: 8, paddingHorizontal: 2,
  },
  groupCard: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14, ...Shadow.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: J.lineSoft },
  logo: {
    width: 38, height: 38, borderRadius: 10, backgroundColor: '#fff',
    borderWidth: 1, borderColor: J.lineSoft,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
  },
  logoImg: { width: '100%', height: '100%' },
  logoInitials: { fontSize: 12, fontFamily: FontFamily.extrabold, color: '#fff' },
  logoEarned: { backgroundColor: Colors.goldMuted, borderWidth: 0 },
  logoUsed: { backgroundColor: Colors.gold, borderWidth: 0 },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontFamily: FontFamily.bold, color: J.ink, marginBottom: 1 },
  rowSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft },
  rowWhen: { alignItems: 'flex-end', flexShrink: 0 },
  rowDate: { fontSize: 11, fontFamily: FontFamily.regular, color: J.inkSoft, lineHeight: 15 },

  loadingWrap: { paddingVertical: 60, alignItems: 'center' },
  empty: { alignItems: 'center', paddingVertical: 48, gap: 8, paddingHorizontal: 24 },
  emptyIcon: {
    width: 64, height: 64, borderRadius: 18,
    backgroundColor: 'rgba(0,96,90,0.08)',
    borderWidth: 1, borderColor: 'rgba(0,96,90,0.15)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 6,
  },
  emptyTitle: { fontSize: 16, fontFamily: FontFamily.extrabold, color: J.ink },
  emptyText: {
    fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft,
    textAlign: 'center', lineHeight: 19, maxWidth: 260,
  },
  emptyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10,
    backgroundColor: J.teal, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 22,
  },
  emptyBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
  endText: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, textAlign: 'center', paddingVertical: 12 },
});
