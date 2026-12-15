import { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Modal, TextInput, KeyboardAvoidingView, Platform, Linking,
} from 'react-native';
import { Image } from 'expo-image';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { nameProfanityError } from '@/lib/profanity';
import { requestTourReplay } from '@/lib/tour';
import { useCachedData } from '@/lib/dataCache';
import { Colors, FontFamily, Palette as J, Shadow } from '@/constants/theme';
import { cardGradient } from '@/lib/cardColor';
import { useIsland } from '@/lib/island';
import { IslandPicker } from '@/components/IslandPicker';
import { PinSheet } from '@/components/PinSheet';
import { PushOffCard, usePushPermission } from '@/components/PushOffCard';
import { useNewNotificationCount } from '@/lib/notificationsSeen';

// A shop the person collects at, for the Your spots row
type Spot = {
  id: string;
  name: string;
  logo_url: string | null;
  color: string;
  stamps: number;
  required: number;
  ready: number;
};

// App Store Connect > App Information > Apple ID (numeric).
const APP_STORE_ID = '6791025505';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [editVisible, setEditVisible] = useState(false);
  const [editFirst, setEditFirst] = useState('');
  const [editLast, setEditLast] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [pinVisible, setPinVisible] = useState(false);
  const [islandOpen, setIslandOpen] = useState(false);
  const { islandName } = useIsland();
  const pushGranted = usePushPermission();
  const newNotifications = useNewNotificationCount();

  const { data: profData, refresh } = useCachedData('profile', async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const [{ data }, { data: ms }, { data: rw }] = await Promise.all([
      supabase.from('users').select('*').eq('id', user.id).single(),
      supabase
        .from('memberships')
        .select('id, current_stamps, total_stamps_earned, total_rewards_earned, last_stamp_at, merchants (business_name, logo_url), loyalty_cards (stamp_count_required, card_color)')
        .eq('user_id', user.id)
        .order('last_stamp_at', { ascending: false }),
      supabase.from('rewards').select('membership_id').eq('user_id', user.id).eq('status', 'pending'),
    ]);

    // Rewards waiting at each shop. If either read fails the profile still
    // shows, with an empty Your spots row.
    const readyAt: Record<string, number> = {};
    for (const r of ((rw ?? []) as any[])) {
      if (r?.membership_id) readyAt[r.membership_id] = (readyAt[r.membership_id] ?? 0) + 1;
    }
    const cards = ((ms ?? []) as any[]).filter(m => m?.merchants);
    const spots: Spot[] = cards.map((m, i) => ({
      id: m.id,
      name: m.merchants?.business_name ?? 'A shop',
      logo_url: m.merchants?.logo_url ?? null,
      color: cardGradient(m.loyalty_cards?.card_color, i)[0],
      stamps: m.current_stamps ?? 0,
      required: m.loyalty_cards?.stamp_count_required ?? 0,
      ready: readyAt[m.id] ?? 0,
    }));
    return {
      profile: data,
      email: user.email ?? '',
      spots,
      totals: {
        stamps: cards.reduce((n, m) => n + (m.total_stamps_earned ?? 0), 0),
        cards: cards.length,
        rewards: cards.reduce((n, m) => n + (m.total_rewards_earned ?? 0), 0),
      },
    };
  });
  const profile = profData?.profile ?? null;
  const email = profData?.email ?? '';
  // Both are missing from data cached by an older version of the app
  const spots: Spot[] = (profData?.spots ?? []).filter(sp => sp?.id);
  const totals = profData?.totals ?? null;

  function openNameEdit() {
    setEditFirst(profile?.first_name ?? '');
    setEditLast(profile?.last_name ?? '');
    setEditError('');
    setEditVisible(true);
  }

  async function saveNameEdit() {
    if (!editFirst.trim() || !editLast.trim()) {
      setEditError('Both first and last name are required');
      return;
    }

    const profanityError = nameProfanityError(editFirst, editLast);
    if (profanityError) {
      setEditError(profanityError);
      return;
    }

    setEditLoading(true);
    setEditError('');

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setEditError('Session expired');
      setEditLoading(false);
      return;
    }

    const first = editFirst.trim();
    const last = editLast.trim();

    const [{ error: updateError }, { error: authError }] = await Promise.all([
      supabase.from('users').update({ first_name: first, last_name: last }).eq('id', user.id),
      supabase.auth.updateUser({ data: { first_name: first, last_name: last } }),
    ]);

    setEditLoading(false);

    if (updateError || authError) {
      setEditError('Could not save. Try again');
      return;
    }

    refresh();
    setEditVisible(false);
  }

  // No manual navigation here — the root layout's auth guard redirects to
  // welcome when the session ends. Navigating here too caused a double
  // welcome-screen transition.
  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  // Opens the user's email app with a prefilled report. The device/version
  // footer helps triage; keep it in sync with app.json's version.
  function reportProblem() {
    const subject = 'Stampd — Report a problem';
    const body =
      `Describe what happened:\n\n\n` +
      `------------------------------\n` +
      `Please leave the details below to help us fix it:\n` +
      `App: Stampd v${Constants.expoConfig?.version ?? '?'} (${Platform.OS} ${Platform.Version})\n` +
      (email ? `Account: ${email}\n` : '');
    const url = `mailto:infoteam@ryknotechsolutions.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    Linking.openURL(url).catch(() => {});
  }

  // Opens the platform's store listing on its review page; the https URL is
  // the fallback for devices without the store app (emulators, some tablets).
  async function rateApp() {
    const deep = Platform.OS === 'ios'
      ? `itms-apps://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`
      : 'market://details?id=com.stampdbahamas.app';
    const web = Platform.OS === 'ios'
      ? `https://apps.apple.com/app/id${APP_STORE_ID}`
      : 'https://play.google.com/store/apps/details?id=com.stampdbahamas.app';
    try {
      if (await Linking.canOpenURL(deep)) await Linking.openURL(deep);
      else await Linking.openURL(web);
    } catch {
      Linking.openURL(web).catch(() => {});
    }
  }

  async function handleDeleteAccount() {
    setDeleteLoading(true);
    setDeleteError('');
    const { error } = await supabase.rpc('delete_own_account');
    if (error) {
      setDeleteError('Could not delete your account. Try again or contact support.');
      setDeleteLoading(false);
      return;
    }
    await supabase.auth.signOut();
  }

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()
    : null;
  const fullName = [profile?.first_name?.trim(), profile?.last_name?.trim()].filter(Boolean).join(' ');
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

  return (
    <View style={s.root}>
      {/* Teal header */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        {/* The name gets the full width: sharing its line with the "since" pill cut it short on Android */}
        <Text style={s.headerEyebrow}>Your account</Text>
        <Text style={s.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{fullName || 'Profile'}</Text>
        <View style={s.headerRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {totals && (
              <Text style={s.headerTotals}>
                <Text style={s.headerTotalsNum}>{totals.stamps}</Text> {plural(totals.stamps, 'stamp', 'stamps')}
                {' · '}
                <Text style={s.headerTotalsNum}>{totals.cards}</Text> {plural(totals.cards, 'card', 'cards')}
                {' · '}
                <Text style={s.headerTotalsNum}>{totals.rewards}</Text> {plural(totals.rewards, 'reward', 'rewards')} earned
              </Text>
            )}
          </View>
          {memberSince && (
            <View style={s.sincePill}>
              <Text style={s.sincePillText}>SINCE {memberSince}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Cream sheet */}
      <View style={s.sheet}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]}
        >
          {/* The three things people come here for */}
          <View style={s.shortcuts}>
            <TouchableOpacity style={s.shortcut} onPress={() => setPinVisible(true)} activeOpacity={0.8}>
              <View style={[s.shortcutIcon, s.shortcutIconMain]}>
                <Ionicons name="key-outline" size={20} color="#fff" />
              </View>
              <Text style={s.shortcutText}>My PIN</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.shortcut} onPress={() => router.navigate('/history')} activeOpacity={0.8}>
              <View style={s.shortcutIcon}>
                <Ionicons name="time-outline" size={20} color={J.teal} />
              </View>
              <Text style={s.shortcutText}>History</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.shortcut}
              onPress={() => router.navigate('/notifications')}
              activeOpacity={0.8}
              accessibilityLabel={newNotifications > 0 ? `Notifications, ${newNotifications} new` : 'Notifications'}
            >
              <View style={s.shortcutIcon}>
                <Ionicons name="notifications-outline" size={20} color={J.teal} />
                {newNotifications > 0 && (
                  <View style={s.shortcutBadge}>
                    <Text style={s.shortcutBadgeText}>{newNotifications > 9 ? '9+' : newNotifications}</Text>
                  </View>
                )}
              </View>
              <Text style={s.shortcutText}>Notifications</Text>
            </TouchableOpacity>
          </View>

          {/* Push permission is off — one tap to the phone's settings page */}
          {pushGranted === false && (
            <PushOffCard text="Push is off. You'll miss reward alerts." style={{ marginTop: 14 }} />
          )}

          {/* Your spots: the shops you collect at, gold dot where a reward waits */}
          <View style={s.spotsHead}>
            <Text style={[s.sectionLabel, { marginTop: 0, marginBottom: 0 }]}>YOUR SPOTS</Text>
            {spots.length > 0 && (
              <TouchableOpacity onPress={() => router.navigate('/my-cards')} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={s.spotsLink}>{spots.length === 1 ? 'Your card' : `All ${spots.length} cards`}</Text>
              </TouchableOpacity>
            )}
          </View>
          {spots.length === 0 ? (
            <TouchableOpacity style={s.spotsEmpty} onPress={() => router.navigate('/(tabs)/discover')} activeOpacity={0.8}>
              <View style={s.notifIcon}>
                <Ionicons name="compass-outline" size={18} color={J.teal} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.notifLabel}>No spots yet</Text>
                <Text style={s.notifSub}>Your first stamp at a shop adds it here</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={J.inkSoft} />
            </TouchableOpacity>
          ) : (
            <View style={s.spotsCard}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.spotsRow}>
                {spots.map(sp => (
                  <TouchableOpacity key={sp.id} style={s.spot} onPress={() => router.navigate(`/card/${sp.id}`)} activeOpacity={0.8}>
                    <View>
                      <View style={[s.spotLogo, !sp.logo_url && { backgroundColor: sp.color, borderWidth: 0 }]}>
                        {sp.logo_url ? (
                          <Image source={{ uri: sp.logo_url }} style={s.spotLogoImg} contentFit="contain" cachePolicy="memory-disk" />
                        ) : (
                          <Text style={s.spotInitials}>
                            {sp.name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')}
                          </Text>
                        )}
                      </View>
                      {sp.ready > 0 && <View style={s.spotDot} />}
                    </View>
                    <Text style={s.spotName} numberOfLines={1}>{sp.name}</Text>
                    <Text style={s.spotCount}>
                      {sp.required > 0 ? `${Math.min(sp.stamps, sp.required)} of ${sp.required}` : `${sp.stamps}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Account */}
          <Text style={s.sectionLabel}>ACCOUNT</Text>
          <View style={s.accountCard}>
            <TouchableOpacity style={s.row} onPress={openNameEdit} activeOpacity={0.7}>
              <Text style={s.rowLabel}>Name</Text>
              <View style={s.rowRight}>
                <Text style={[s.rowValue, !fullName && s.rowValueMuted]} numberOfLines={1}>{fullName || 'Not set'}</Text>
                <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
              </View>
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity style={s.row} onPress={() => setIslandOpen(true)} activeOpacity={0.7}>
              <Text style={s.rowLabel}>Island</Text>
              <View style={s.rowRight}>
                <Text style={s.rowValue}>{islandName}</Text>
                <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
              </View>
            </TouchableOpacity>
            <View style={s.divider} />
            <View style={s.row}>
              <Text style={s.rowLabel}>Email</Text>
              <Text style={s.rowValue} numberOfLines={1}>{email || '—'}</Text>
            </View>
          </View>

          {/* About */}
          <Text style={s.sectionLabel}>ABOUT</Text>
          <View style={s.accountCard}>
            <TouchableOpacity style={s.row} onPress={rateApp} activeOpacity={0.7}>
              <Text style={s.rowLabel}>Rate Stampd</Text>
              <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity
              style={s.row}
              onPress={async () => {
                await requestTourReplay().catch(() => {});
                // '/' targets the Home tab explicitly; '/(tabs)' resolves to
                // the group we're already inside and never switches tabs.
                router.navigate('/');
              }}
              activeOpacity={0.7}
            >
              <Text style={s.rowLabel}>App tour</Text>
              <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity style={s.row} onPress={reportProblem} activeOpacity={0.7}>
              <Text style={s.rowLabel}>Report a problem</Text>
              <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity
              style={s.row}
              onPress={() => Linking.openURL('https://www.stampdbahamas.com/privacy')}
              activeOpacity={0.7}
            >
              <Text style={s.rowLabel}>Privacy Policy</Text>
              <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity
              style={s.row}
              onPress={() => Linking.openURL('https://www.stampdbahamas.com/terms')}
              activeOpacity={0.7}
            >
              <Text style={s.rowLabel}>Terms of Service</Text>
              <Ionicons name="chevron-forward" size={14} color={J.inkSoft} />
            </TouchableOpacity>
          </View>

          {/* Sign Out — no confirmation, by design */}
          <TouchableOpacity style={s.signOut} onPress={handleSignOut} activeOpacity={0.85}>
            <Ionicons name="log-out-outline" size={17} color={Colors.danger} />
            <Text style={s.signOutText}>Sign Out</Text>
          </TouchableOpacity>

          {/* Account deletion — confirmation required, it's irreversible */}
          <TouchableOpacity
            style={s.deleteLink}
            onPress={() => { setDeleteError(''); setDeleteVisible(true); }}
            activeOpacity={0.7}
          >
            <Text style={s.deleteLinkText}>Delete account</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      <PinSheet visible={pinVisible} onClose={() => setPinVisible(false)} />
      <IslandPicker visible={islandOpen} onClose={() => setIslandOpen(false)} />

      {/* Edit name sheet */}
      <Modal
        visible={editVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setEditVisible(false)}
      >
        {/* Android needs explicit keyboard avoidance here: with edge-to-edge
            enabled the window no longer resizes for the keyboard, so the
            bottom sheet was rendering underneath it. */}
        <KeyboardAvoidingView style={s.modalOverlay} behavior="padding">
          <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => setEditVisible(false)} />
          <View style={s.modalSheet}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Edit name</Text>
            <Text style={s.sheetSub}>Merchants see your full name when you show your PIN.</Text>

            <View style={s.inputGroup}>
              <TextInput
                style={s.inputRow}
                value={editFirst}
                onChangeText={(t) => { setEditFirst(t); setEditError(''); }}
                placeholder="First name"
                placeholderTextColor={J.inkMuted}
                autoComplete="given-name"
                autoCapitalize="words"
              />
              <View style={s.inputDivider} />
              <TextInput
                style={s.inputRow}
                value={editLast}
                onChangeText={(t) => { setEditLast(t); setEditError(''); }}
                placeholder="Last name"
                placeholderTextColor={J.inkMuted}
                autoComplete="family-name"
                autoCapitalize="words"
              />
            </View>

            {editError ? (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle" size={14} color={Colors.danger} />
                <Text style={s.errorText}>{editError}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[s.primaryBtn, editLoading && s.primaryBtnDisabled]}
              onPress={saveNameEdit}
              disabled={editLoading}
              activeOpacity={0.85}
            >
              <Text style={s.primaryBtnText}>{editLoading ? 'Saving…' : 'Save'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete account confirmation */}
      <Modal visible={deleteVisible} animationType="slide" transparent onRequestClose={() => setDeleteVisible(false)}>
        <View style={s.modalOverlay}>
          <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => !deleteLoading && setDeleteVisible(false)} />
          <View style={s.modalSheet}>
            <View style={s.sheetHandle} />
            <View style={s.deleteIconBox}>
              <Ionicons name="trash-outline" size={26} color={Colors.danger} />
            </View>
            <Text style={[s.sheetTitle, { textAlign: 'center' }]}>Delete your account?</Text>
            <Text style={[s.sheetSub, { textAlign: 'center' }]}>
              This is permanent. Your PIN, stamp cards, progress, and any unclaimed rewards will be gone for good.
            </Text>

            {deleteError ? (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle" size={14} color={Colors.danger} />
                <Text style={s.errorText}>{deleteError}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[s.deleteBtn, deleteLoading && s.primaryBtnDisabled]}
              onPress={handleDeleteAccount}
              disabled={deleteLoading}
              activeOpacity={0.85}
            >
              <Text style={s.deleteBtnText}>{deleteLoading ? 'Deleting…' : 'Delete my account'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.cancelBtn}
              onPress={() => setDeleteVisible(false)}
              disabled={deleteLoading}
              activeOpacity={0.7}
            >
              <Text style={s.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: J.teal },

  // Header
  header: { backgroundColor: J.teal, paddingHorizontal: 20, paddingBottom: 20 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 6 },
  headerTotals: { fontSize: 13, fontFamily: FontFamily.regular, color: 'rgba(255,255,255,0.8)' },
  headerTotalsNum: { fontFamily: FontFamily.extrabold, color: '#fff' },
  sincePill: {
    borderRadius: 13, paddingHorizontal: 11, paddingVertical: 5, marginBottom: 2,
    backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
  },
  sincePillText: { fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: FontFamily.bold, color: '#fff', letterSpacing: 0.6 },

  // Shortcuts: My PIN, History, Notifications
  shortcuts: {
    flexDirection: 'row', backgroundColor: '#fff', borderRadius: 20,
    paddingVertical: 16, paddingHorizontal: 8, ...Shadow.sm,
  },
  shortcut: { flex: 1, alignItems: 'center', gap: 8 },
  shortcutIcon: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,96,90,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  shortcutIconMain: { backgroundColor: J.teal },
  shortcutText: { fontSize: 12, fontFamily: FontFamily.bold, color: J.ink },
  shortcutBadge: {
    position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10,
    paddingHorizontal: 4, backgroundColor: Colors.gold, borderWidth: 2, borderColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  shortcutBadgeText: { fontSize: 10, lineHeight: 13, includeFontPadding: false, fontFamily: FontFamily.extrabold, color: '#0C2E29' },

  // Your spots
  spotsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 },
  spotsLink: { fontSize: 13, fontFamily: FontFamily.bold, color: J.teal },
  spotsCard: { backgroundColor: '#fff', borderRadius: 20, ...Shadow.sm, overflow: 'hidden', marginBottom: 24 },
  spotsRow: { paddingHorizontal: 14, paddingTop: 16, paddingBottom: 14, gap: 10 },
  spot: { width: 64, alignItems: 'center' },
  spotLogo: {
    width: 52, height: 52, borderRadius: 15, backgroundColor: '#fff',
    borderWidth: 1, borderColor: J.line,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  spotLogoImg: { width: '100%', height: '100%' },
  spotInitials: { fontSize: 14, fontFamily: FontFamily.extrabold, color: '#fff' },
  spotDot: {
    position: 'absolute', top: -3, right: -3, width: 14, height: 14, borderRadius: 7,
    backgroundColor: Colors.gold, borderWidth: 2, borderColor: '#fff',
  },
  spotName: { fontSize: 11, fontFamily: FontFamily.bold, color: J.ink, marginTop: 5, maxWidth: 64 },
  spotCount: { fontSize: 11, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 1 },
  spotsEmpty: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 24, ...Shadow.sm,
  },
  headerEyebrow: { fontSize: 12, fontFamily: FontFamily.medium, color: 'rgba(255,255,255,0.6)', marginBottom: 2 },
  headerTitle: { fontSize: 30, fontFamily: FontFamily.extrabold, color: '#fff', letterSpacing: -0.6, lineHeight: 34 },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center', marginTop: 2,
  },
  avatarText: { fontSize: 17, fontFamily: FontFamily.extrabold, color: '#fff' },

  // Sheet
  sheet: {
    flex: 1, backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  content: { paddingHorizontal: 20, paddingTop: 20 },

  // PIN hero
  pinCaption: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: J.inkSoft,
    lineHeight: 18,
    marginTop: 12,
    marginBottom: 16,
    paddingHorizontal: 4,
  },

  // Notifications row
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 24,
    ...Shadow.sm,
  },
  notifIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(0,96,90,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifLabel: { fontSize: 15, fontFamily: FontFamily.semibold, color: J.ink },
  notifSub: { fontSize: 12, fontFamily: FontFamily.regular, color: J.inkSoft, marginTop: 2 },

  pushOffCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(245,166,35,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(245,166,35,0.35)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: -14,
    marginBottom: 24,
  },
  pushOffText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: J.ink,
    lineHeight: 17,
  },
  pushOffBtn: {
    backgroundColor: J.amber,
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  pushOffBtnText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#fff' },

  // Account
  sectionLabel: {
    fontSize: 11, fontFamily: FontFamily.semibold, color: J.inkSoft,
    letterSpacing: 0.8, marginBottom: 10,
  },
  accountCard: {
    backgroundColor: '#fff', borderRadius: 16,
    paddingHorizontal: 16, marginBottom: 20, ...Shadow.sm,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 15 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, maxWidth: '55%' },
  rowLabel: { fontSize: 15, fontFamily: FontFamily.medium, color: J.ink },
  rowValue: { fontSize: 14, fontFamily: FontFamily.medium, color: J.inkSoft },
  rowValueMuted: { color: J.inkMuted },
  divider: { height: 1, backgroundColor: J.lineSoft },

  // Sign out
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingVertical: 15,
    ...Shadow.sm,
  },
  signOutText: { fontSize: 15, fontFamily: FontFamily.semibold, color: Colors.danger },

  deleteLink: { alignItems: 'center', paddingVertical: 18 },
  deleteLinkText: { fontSize: 13, fontFamily: FontFamily.medium, color: J.inkSoft, textDecorationLine: 'underline' },

  deleteIconBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.dangerMuted,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  deleteBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { fontSize: 16, fontFamily: FontFamily.bold, color: '#fff' },
  cancelBtn: { alignItems: 'center', paddingVertical: 16 },
  cancelBtnText: { fontSize: 14, fontFamily: FontFamily.semibold, color: J.inkSoft },

  // Edit sheet
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(13,27,42,0.6)' },
  modalSheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: J.line, alignSelf: 'center', marginBottom: 18 },
  sheetTitle: { fontSize: 20, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.3, marginBottom: 4 },
  sheetSub: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, marginBottom: 18 },

  inputGroup: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(0,0,0,0.10)',
    marginBottom: 14,
    overflow: 'hidden',
  },
  inputRow: {
    height: 54,
    paddingHorizontal: 16,
    fontSize: 15,
    fontFamily: FontFamily.medium,
    color: J.ink,
  },
  inputDivider: { height: 1, backgroundColor: 'rgba(0,0,0,0.07)', marginHorizontal: 16 },

  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 14, paddingHorizontal: 4 },
  errorText: { flex: 1, fontSize: 12, fontFamily: FontFamily.medium, color: Colors.danger },

  primaryBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: J.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryBtnText: { fontSize: 16, fontFamily: FontFamily.bold, color: '#fff' },
});
