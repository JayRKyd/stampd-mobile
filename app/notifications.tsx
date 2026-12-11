import { useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { timeAgo } from '@/lib/timeAgo';
import { useLastSeen, markNotificationsSeen } from '@/lib/notificationsSeen';
import { PushOffCard, usePushPermission } from '@/components/PushOffCard';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';

type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  sent_at: string;
  merchant_id?: string | null;
  merchants: { business_name: string; logo_url: string | null } | null;
};

type NotificationsData = {
  rows: NotificationRow[];
  // merchant id → the person's card at that shop, for opening it from a row
  cardByMerchant: Record<string, string>;
};

// Small type badge on the merchant avatar — the avatar carries identity,
// the badge carries what happened.
function badgeForType(type: string): { icon: React.ComponentProps<typeof Ionicons>['name']; bg: string; fg: string } {
  if (type === 'stamp_received') return { icon: 'checkmark', bg: J.teal, fg: '#fff' };
  if (type === 'reward_earned') return { icon: 'gift', bg: Colors.gold, fg: '#2A1F04' };
  if (type === 'reward_redeemed') return { icon: 'ribbon', bg: Colors.gold, fg: '#2A1F04' };
  if (type === 'lapsed_reminder') return { icon: 'heart', bg: J.giftRed, fg: '#fff' };
  return { icon: 'megaphone', bg: J.ink, fg: '#fff' };
}

function dateGroup(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 6);
  if (d >= today) return 'Today';
  if (d >= yesterday) return 'Yesterday';
  if (d >= weekAgo) return 'This week';
  return 'Earlier';
}

function initialsOf(name: string) {
  return name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
}

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pushGranted = usePushPermission();

  // What was new when this screen opened stays marked while the person reads.
  // The "seen" time moves forward only when they leave, or tap Mark all read.
  const seen = useLastSeen();
  const seenAtOpen = useRef<number | null>(null);
  if (seenAtOpen.current == null && seen != null) seenAtOpen.current = seen;
  useFocusEffect(useCallback(() => () => { markNotificationsSeen(); }, []));

  // Older versions of the app cached a bare array under this key
  const { data, isLoading } = useCachedData<NotificationsData | NotificationRow[]>('notifications', async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;

      const [{ data: rows }, { data: ms }] = await Promise.all([
        supabase
          .from('notifications')
          .select('id, type, title, body, sent_at, merchant_id, merchants (business_name, logo_url)')
          .eq('user_id', user.id)
          .order('sent_at', { ascending: false })
          .limit(50),
        supabase.from('memberships').select('id, merchant_id').eq('user_id', user.id),
      ]);

      const cardByMerchant: Record<string, string> = {};
      for (const m of ((ms as any[]) ?? [])) {
        if (m?.merchant_id && m?.id) cardByMerchant[m.merchant_id] = m.id;
      }
      return {
        rows: (((rows as unknown) as NotificationRow[]) ?? []).map(r => ({
          ...r,
          merchants: Array.isArray(r.merchants) ? r.merchants[0] ?? null : r.merchants,
        })),
        cardByMerchant,
      };
    } catch {
      return null;
    }
  });

  const items: NotificationRow[] = Array.isArray(data) ? data : (data?.rows ?? []);
  const cardByMerchant = Array.isArray(data) ? {} : (data?.cardByMerchant ?? {});

  const cutoff = seenAtOpen.current;
  const isNew = (row: NotificationRow) =>
    cutoff != null && seen != null && seen <= cutoff && new Date(row.sent_at).getTime() > cutoff;
  const newCount = items.filter(isNew).length;

  // Where a row leads: a reward goes to Rewards, anything else from a shop
  // goes to the person's card there, or the shop page if they hold no card
  function targetFor(row: NotificationRow): string | null {
    if (row.type === 'reward_earned') return '/(tabs)/rewards';
    const cardId = row.merchant_id ? cardByMerchant[row.merchant_id] : undefined;
    if (cardId) return `/card/${cardId}`;
    if (row.merchant_id) return `/discover/${row.merchant_id}`;
    return null;
  }

  // Ordered date groups (rows arrive newest-first)
  const groups: { label: string; items: NotificationRow[] }[] = [];
  for (const row of items) {
    const label = dateGroup(row.sent_at);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(row);
    else groups.push({ label, items: [row] });
  }

  return (
    <View style={s.root}>
      {/* Teal header, like the other screens */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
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
          <Text style={s.headerTitle}>Notifications</Text>
          <Text style={s.headerEyebrow}>{newCount > 0 ? `${newCount} NEW` : 'ALL CAUGHT UP'}</Text>
        </View>
        {newCount > 0 && (
          <TouchableOpacity style={s.markBtn} onPress={() => markNotificationsSeen()} activeOpacity={0.8}>
            <Text style={s.markBtnText}>Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.sheet}>
        <ScrollView
          contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          {/* With push off, these only arrive when the app is opened */}
          {pushGranted === false && (
            <PushOffCard text="Push is off, so these only show when you open the app." style={{ marginBottom: 16 }} />
          )}

          {isLoading && items.length === 0 ? (
            <ActivityIndicator color={J.teal} style={{ marginTop: 48 }} />
          ) : items.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIcon}>
                <Ionicons name="notifications-outline" size={28} color={J.teal} />
              </View>
              <Text style={s.emptyTitle}>No notifications yet</Text>
              <Text style={s.emptyBody}>
                You'll hear from us when a shop stamps you or a reward unlocks.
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
            groups.map(group => (
              <View key={group.label} style={s.group}>
                <Text style={s.groupLabel}>{group.label.toUpperCase()}</Text>
                <View style={s.groupCard}>
                  {group.items.map((row, i) => {
                    const badge = badgeForType(row.type);
                    const merchant = row.merchants;
                    const fresh = isNew(row);
                    const target = targetFor(row);
                    const Row: any = target ? TouchableOpacity : View;
                    return (
                      <Row
                        key={row.id}
                        style={[s.row, fresh && s.rowNew, i !== group.items.length - 1 && s.rowBorder]}
                        {...(target ? { onPress: () => router.navigate(target as any), activeOpacity: 0.75 } : {})}
                      >
                        {/* Merchant avatar + type badge */}
                        <View style={s.avatarWrap}>
                          <View style={s.avatar}>
                            {merchant?.logo_url ? (
                              <Image source={{ uri: merchant.logo_url }} style={s.avatarImg} contentFit="contain" transition={150} cachePolicy="memory-disk" />
                            ) : merchant?.business_name ? (
                              <Text style={s.avatarInitials}>{initialsOf(merchant.business_name)}</Text>
                            ) : (
                              <Ionicons name="sparkles" size={16} color={J.teal} />
                            )}
                          </View>
                          <View style={[s.badge, { backgroundColor: badge.bg }]}>
                            <Ionicons name={badge.icon} size={9} color={badge.fg} />
                          </View>
                        </View>

                        {/* Text */}
                        <View style={s.body}>
                          <View style={s.titleRow}>
                            <Text style={[s.rowTitle, fresh && s.rowTitleNew]} numberOfLines={1}>{row.title}</Text>
                            <Text style={s.rowTime}>{timeAgo(row.sent_at)}</Text>
                          </View>
                          <Text style={s.rowBody} numberOfLines={2}>{row.body}</Text>
                        </View>
                        {fresh && <View style={s.newDot} />}
                      </Row>
                    );
                  })}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: J.teal, paddingHorizontal: 20, paddingBottom: 20,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: J.cream,
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.3 },
  headerEyebrow: { fontSize: 11, fontFamily: FontFamily.bold, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.8, marginTop: 1 },
  markBtn: {
    height: 30, borderRadius: 15, paddingHorizontal: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  markBtnText: { fontSize: 12, lineHeight: 16, includeFontPadding: false, fontFamily: FontFamily.bold, color: '#fff' },

  sheet: {
    flex: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden',
  },
  content: { paddingHorizontal: 20, paddingTop: 18 },

  group: { marginBottom: 20 },
  groupLabel: {
    fontSize: 11,
    fontFamily: FontFamily.semibold,
    color: J.inkSoft,
    letterSpacing: 0.8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  groupCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    ...Shadow.sm,
  },

  row: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    alignItems: 'center',
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: J.lineSoft },
  // New since the last look: a warm tint and a dot
  rowNew: { backgroundColor: '#FBF4DF' },
  newDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: J.teal, flexShrink: 0 },

  avatarWrap: { position: 'relative', flexShrink: 0 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitials: { fontSize: 14, fontFamily: FontFamily.extrabold, color: J.teal },
  badge: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },

  body: { flex: 1, minWidth: 0 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: 2,
  },
  rowTitle: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.semibold,
    color: J.ink,
  },
  rowTitleNew: { fontFamily: FontFamily.extrabold },
  rowTime: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: J.inkSoft,
    flexShrink: 0,
  },
  rowBody: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    lineHeight: 19,
  },

  empty: { alignItems: 'center', paddingVertical: 56, paddingHorizontal: 24, gap: 8 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: 'rgba(0,96,90,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0,96,90,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  emptyTitle: { fontSize: 16, fontFamily: FontFamily.extrabold, color: J.ink },
  emptyBody: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 260,
  },
  emptyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10,
    backgroundColor: J.teal, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 22,
  },
  emptyBtnText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#fff' },
});
