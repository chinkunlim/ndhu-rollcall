import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isAllowedNdhuEmail } from '../lib/crypto';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project.supabase.co') &&
    !supabaseAnonKey.includes('your-anon-key')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;

/**
 * Trigger Google OAuth sign-in restricted to @gms.ndhu.edu.tw.
 * Note: `hd` is a UI hint; PostgreSQL RLS + `isAllowedNdhuEmail` enforce it on the backend/client.
 */
export async function signInWithNdhuGoogle(): Promise<void> {
  if (!supabase) throw new Error('Supabase 尚未設定，目前為本機離線模式。');
  // Preserve student QR query params (?view=student&s=...&k=...) across OAuth redirect
  if (typeof window !== 'undefined' && window.location.search) {
    window.sessionStorage.setItem('ndhu_pending_query', window.location.search);
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + window.location.pathname + window.location.search,
      queryParams: {
        hd: 'gms.ndhu.edu.tw',
        prompt: 'select_account',
      },
    },
  });
  if (error) throw error;
}

export async function signOutGoogle(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function getVerifiedNdhuUser(): Promise<{ id: string; email: string } | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email ?? '';
  if (!data.user || !isAllowedNdhuEmail(email)) {
    if (data.user) await supabase.auth.signOut();
    return null;
  }
  return { id: data.user.id, email };
}

export function onNdhuAuthChange(
  cb: (user: { id: string; email: string } | null) => void
): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const u = session?.user;
    if (u && isAllowedNdhuEmail(u.email)) {
      cb({ id: u.id, email: u.email! });
    } else {
      cb(null);
    }
  });
  return () => data.subscription.unsubscribe();
}
