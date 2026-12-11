import { useCallback, useEffect, useState } from 'react';
import { Text, View, StyleSheet, TouchableOpacity, AppState, Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { registerPushToken } from '@/lib/pushNotifications';
import { FontFamily, Palette as J } from '@/constants/theme';

/**
 * Whether push is allowed: true, false, or null while unknown. iOS shows its
 * permission prompt exactly once; after that the only way back is Settings,
 * so the answer is re-checked on focus and whenever the app returns to the
 * foreground, and the token is registered the moment it is granted.
 */
export function usePushPermission(): boolean | null {
  const [granted, setGranted] = useState<boolean | null>(null);

  const check = useCallback(async () => {
    try {
      const { status } = await Notifications.getPermissionsAsync();
      setGranted(status === 'granted');
      if (status === 'granted') registerPushToken().catch(() => {});
    } catch {
      // leave it unknown: never block a screen on this
    }
  }, []);

  useFocusEffect(useCallback(() => { check(); }, [check]));

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  return granted;
}

/** The amber "push is off" card: one tap to the phone's settings page. */
export function PushOffCard({ text, style }: { text: string; style?: object }) {
  return (
    <TouchableOpacity style={[s.card, style]} onPress={() => Linking.openSettings()} activeOpacity={0.85}>
      <Ionicons name="notifications-off-outline" size={17} color={J.amber} />
      <Text style={s.text}>{text}</Text>
      <View style={s.btn}>
        <Text style={s.btnText}>Turn on</Text>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: 'rgba(245,166,35,0.10)',
    borderWidth: 1, borderColor: 'rgba(245,166,35,0.35)',
    borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14,
  },
  text: { flex: 1, fontSize: 12, fontFamily: FontFamily.medium, color: J.ink, lineHeight: 17 },
  btn: { backgroundColor: J.amber, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  btnText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#fff' },
});
