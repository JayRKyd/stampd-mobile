import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';
import { FontFamily, Palette as J, Shadow } from '@/constants/theme';
import { PinCard } from '@/components/PinCard';

type PinProfile = {
  first_name?: string | null;
  last_name?: string | null;
  personal_pin?: string | null;
  created_at?: string | null;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The shop this was opened from, when there is one. */
  shopName?: string;
  /** What the next stamp will be at that shop: "Your next stamp is number 3 of 7." */
  nextStampLine?: string;
};

/**
 * The member's PIN, over whatever screen they are on. Same Member Pass card
 * as Home, so the PIN looks the same everywhere it appears.
 */
export function PinSheet({ visible, onClose, shopName, nextStampLine }: Props) {
  // Edge-to-edge on Android: pad past the system nav bar
  const insets = useSafeAreaInsets();

  // Its own cache key: sharing Home's would overwrite Home's data with a
  // different shape.
  const { data: profile } = useCachedData<PinProfile>('pin-profile', async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data } = await supabase
        .from('users')
        .select('first_name, last_name, personal_pin, created_at')
        .eq('id', user.id)
        .single();
      return (data as PinProfile) ?? null;
    } catch {
      return null;
    }
  });

  const rawPin = profile?.personal_pin ?? '';
  const pinDisplay = rawPin ? `${rawPin.slice(0, 3)} ${rawPin.slice(3)}` : '--- ---';
  const holderName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'Stampd Member';
  const memberSince = profile?.created_at
    ? (() => {
        const d = new Date(profile.created_at!);
        return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
      })()
    : '--/--';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 20 }]}>
          <View style={s.titleRow}>
            <Text style={s.title}>Your Stampd PIN</Text>
            <TouchableOpacity
              style={s.closeBtn}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={18} color={J.ink} />
            </TouchableOpacity>
          </View>

          <Text style={s.label}>SAY THIS WHEN YOU PAY</Text>
          <PinCard pinDisplay={pinDisplay} holderName={holderName} memberSince={memberSince} />

          <View style={s.noteRow}>
            <View style={s.noteIcon}>
              <Ionicons name={shopName ? 'storefront-outline' : 'information-circle-outline'} size={18} color={J.teal} />
            </View>
            <View style={s.noteBody}>
              {shopName ? <Text style={s.noteTitle} numberOfLines={1}>At {shopName}</Text> : null}
              <Text style={s.noteText}>
                {nextStampLine ? `${nextStampLine} ` : ''}Same PIN at every shop on Stampd.
              </Text>
            </View>
          </View>

          <TouchableOpacity style={s.doneBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={s.doneText}>Done</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(13,27,42,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: J.cream,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 20,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  title: { fontSize: 20, fontFamily: FontFamily.extrabold, color: J.ink, letterSpacing: -0.4 },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', ...Shadow.sm,
  },
  label: {
    fontSize: 11, fontFamily: FontFamily.bold, color: J.inkSoft,
    letterSpacing: 1, marginBottom: 10,
  },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 18 },
  noteIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(0,96,90,0.10)',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  noteBody: { flex: 1, minWidth: 0 },
  noteTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: J.ink, marginBottom: 1 },
  noteText: { fontSize: 13, fontFamily: FontFamily.regular, color: J.inkSoft, lineHeight: 19 },
  doneBtn: {
    height: 52, borderRadius: 26, backgroundColor: J.teal,
    alignItems: 'center', justifyContent: 'center', marginTop: 20,
  },
  doneText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#fff' },
});
