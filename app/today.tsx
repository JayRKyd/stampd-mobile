import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Dimensions, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';
import { useSpecialsToday, postedWhen, initials } from '@/lib/specials';
import { useIsland } from '@/lib/island';
import { SpecialTile } from '@/components/SpecialTile';

// The island view: everything running today, your spots first.

const GAP = 12;
const TILE_W = Math.floor((Dimensions.get('window').width - 40 - GAP) / 2);
// The flyer beside the words on a wide card
const WIDE_TILE_W = 116;

// The person's card at a shop: for "Your card 1 of 10" on a post that earns a stamp
type MyCard = { id: string; stamps: number; required: number };

export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { specials, mine, others, isLoading } = useSpecialsToday();
  const { islandName } = useIsland();

  const { data: myCards } = useCachedData<Record<string, MyCard>>('today-cards', async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data } = await supabase
        .from('memberships')
        .select('id, merchant_id, current_stamps, loyalty_cards (stamp_count_required)')
        .eq('user_id', user.id);
      const map: Record<string, MyCard> = {};
      for (const m of ((data as any[]) ?? [])) {
        if (!m?.merchant_id || !m?.id) continue;
        map[m.merchant_id] = { id: m.id, stamps: m.current_stamps ?? 0, required: m.loyalty_cards?.stamp_count_required ?? 0 };
      }
      return map;
    } catch {
      return null;
    }
  });

  const dateLine = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity style={s.back} onPress={() => router.back()} activeOpacity={0.8} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="chevron-back" size={20} color={J.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>Today in {islandName}</Text>
          <Text style={s.sub}>{dateLine} · {specials.length} {specials.length === 1 ? 'POST' : 'POSTS'}</Text>
        </View>
      </View>

      <View style={s.sheet}>
        {isLoading && specials.length === 0 ? (
          <ActivityIndicator color={J.teal} style={{ marginTop: 40 }} />
        ) : specials.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}>
              <Ionicons name="megaphone-outline" size={28} color={J.teal} />
            </View>
            <Text style={s.emptyTitle}>Nothing on yet today</Text>
            <Text style={s.emptyBody}>Shops usually post before lunch. Check back, or browse every shop on Stampd.</Text>
            <TouchableOpacity style={s.emptyBtn} onPress={() => router.navigate('/(tabs)/discover')} activeOpacity={0.85}>
              <Text style={s.emptyBtnText}>Browse shops</Text>
              <Ionicons name="arrow-forward" size={15} color="#fff" />
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
            {mine.length > 0 && (
              <>
                <Text style={s.label}>YOUR SPOTS</Text>
                {/* A post from a shop you collect at gets a wide card: the
                    flyer, then who posted it and what it means for your card */}
                {mine.map(sp => {
                  const open = () => router.push(`/special/${sp.id}`);
                  const card = myCards?.[sp.merchant_id];
                  return (
                    <TouchableOpacity key={sp.id} style={s.wide} onPress={open} activeOpacity={0.9}>
                      <SpecialTile special={sp} width={WIDE_TILE_W} onPress={open} />
                      <View style={s.wideBody}>
                        <View style={s.wideShop}>
                          <View style={s.wideLogo}>
                            {sp.logo_url ? (
                              <Image source={{ uri: sp.logo_url }} style={s.wideLogoImg} contentFit="contain" cachePolicy="memory-disk" />
                            ) : (
                              <Text style={[s.wideLogoInitials, { color: sp.card_color }]}>{initials(sp.business_name)}</Text>
                            )}
                          </View>
                          <Text style={s.wideName} numberOfLines={1}>{sp.business_name}</Text>
                        </View>
                        {/* The line is already on a text-only flyer; say it here only beside a picture */}
                        {sp.image_url ? <Text style={s.wideText} numberOfLines={3}>{sp.text}</Text> : null}
                        <Text style={s.wideWhen}>{postedWhen(sp)}</Text>
                        {sp.earns_stamp && (
                          <View style={s.widePills}>
                            <View style={s.earnPill}><Text style={s.earnPillText}>Earns a stamp</Text></View>
                            {card && card.required > 0 && (
                              <View style={s.cardPill}>
                                <Text style={s.cardPillText}>Your card {Math.min(card.stamps, card.required)} of {card.required}</Text>
                              </View>
                            )}
                          </View>
                        )}
                        <View style={{ flex: 1 }} />
                        <View style={s.wideLink}>
                          <Text style={s.wideLinkText}>Open the post</Text>
                          <Ionicons name="chevron-forward" size={14} color={J.teal} />
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
            {others.length > 0 && (
              <>
                <Text style={[s.label, mine.length > 0 && { marginTop: 18 }]}>AROUND THE ISLAND</Text>
                <View style={s.grid}>
                  {others.map(sp => <SpecialTile key={sp.id} special={sp} width={TILE_W} onPress={() => router.push(`/special/${sp.id}`)} />)}
                </View>
              </>
            )}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 18 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: J.cream, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.4 },
  sub: { fontSize: 11, fontFamily: FontFamily.bold, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.8, marginTop: 2 },
  sheet: { flex: 1, backgroundColor: J.cream, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 18 },
  label: { fontSize: 11, fontFamily: FontFamily.semibold, color: J.inkSoft, letterSpacing: 0.8, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  wide: {
    flexDirection: 'row', gap: 14, backgroundColor: '#fff', borderRadius: 20, padding: 12, marginBottom: 12,
    borderWidth: 1.5, borderColor: 'rgba(0,96,90,0.28)', ...Shadow.sm,
  },
  wideBody: { flex: 1, minWidth: 0, gap: 6 },
  wideShop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wideLogo: {
    width: 26, height: 26, borderRadius: 7, backgroundColor: J.cream,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  wideLogoImg: { width: '100%', height: '100%' },
  wideLogoInitials: { fontSize: 10, fontFamily: FontFamily.extrabold },
  wideName: { flex: 1, fontSize: 14, fontFamily: FontFamily.extrabold, color: J.ink },
  wideText: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, lineHeight: 18 },
  wideWhen: { fontSize: 12, fontFamily: FontFamily.medium, color: J.inkSoft },
  widePills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  earnPill: { backgroundColor: 'rgba(0,96,90,0.08)', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  earnPillText: { fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: FontFamily.bold, color: J.teal },
  cardPill: { backgroundColor: Colors.goldMuted, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  cardPillText: { fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: FontFamily.bold, color: Colors.goldDark },
  wideLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  wideLinkText: { fontSize: 13, fontFamily: FontFamily.bold, color: J.teal },
  empty: { backgroundColor: '#fff', borderRadius: 20, padding: 28, alignItems: 'center', marginTop: 8 },
  emptyIcon: {
    width: 64, height: 64, borderRadius: 18, backgroundColor: 'rgba(0,96,90,0.08)',
    borderWidth: 1, borderColor: 'rgba(0,96,90,0.15)', alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  emptyTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: J.ink, marginBottom: 6 },
  emptyBody: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, textAlign: 'center', lineHeight: 19, maxWidth: 260, marginBottom: 18 },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: J.teal, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 22 },
  emptyBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
});
