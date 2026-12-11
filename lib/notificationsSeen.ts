import { useEffect, useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useCachedData } from '@/lib/dataCache';

// What counts as "new" in notifications is kept on the phone: the time the
// person last looked. No read flags on the server. The key sits under the
// data-cache prefix so signing out clears it with everything else.
const KEY = 'stampd:cache:notifications-seen';

let lastSeen: number | null = null;
let loaded = false;
const listeners = new Set<(t: number) => void>();

function setSeen(t: number) {
  lastSeen = t;
  listeners.forEach(fn => fn(t));
  AsyncStorage.setItem(KEY, String(t)).catch(() => {});
}

async function loadSeen(): Promise<number> {
  if (loaded && lastSeen != null) return lastSeen;
  let stored: number | null = null;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n)) stored = n;
  } catch {
    // unreadable: fall through to "now"
  }
  loaded = true;
  // First run on this phone (or first sign-in): nothing is new yet
  if (stored == null) setSeen(Date.now());
  else lastSeen = stored;
  return lastSeen!;
}

/** The moment the person last looked at their notifications, once known. */
export function useLastSeen(): number | null {
  const [seen, setLocal] = useState<number | null>(lastSeen);
  useEffect(() => {
    let alive = true;
    loadSeen().then(t => { if (alive) setLocal(t); });
    const fn = (t: number) => setLocal(t);
    listeners.add(fn);
    return () => { alive = false; listeners.delete(fn); };
  }, []);
  return seen;
}

/** Everything up to now has been seen. */
export function markNotificationsSeen() {
  setSeen(Date.now());
}

/** How many notifications arrived since the person last looked (up to 20). */
export function useNewNotificationCount(): number {
  const seen = useLastSeen();
  const { data } = useCachedData<string[]>('notif-latest', async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data: rows } = await supabase
        .from('notifications')
        .select('sent_at')
        .eq('user_id', user.id)
        .order('sent_at', { ascending: false })
        .limit(20);
      return ((rows ?? []) as { sent_at: string | null }[])
        .map(r => r?.sent_at)
        .filter((t): t is string => !!t);
    } catch {
      return null;
    }
  });
  const count = useCallback(() => {
    if (seen == null || !Array.isArray(data)) return 0;
    return data.filter(t => new Date(t).getTime() > seen).length;
  }, [seen, data]);
  return count();
}
