import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const SUPABASE_PUBLISHABLE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

/** Returns browser localStorage when available, or undefined to fall back to in-memory storage. */
function safeLocalStorage(): Storage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const storage = window.localStorage;
    storage.getItem('__supabase_storage_probe__');
    return storage;
  } catch {
    return undefined;
  }
}

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const supabaseProjectRef = (() => {
  try {
    return SUPABASE_URL ? new URL(SUPABASE_URL).hostname.split('.')[0] : 'unconfigured';
  } catch {
    return 'invalid-url';
  }
})();

export const supabaseConfigError = !SUPABASE_URL
  ? 'Missing VITE_SUPABASE_URL environment variable.'
  : !SUPABASE_PUBLISHABLE_KEY
    ? 'Missing VITE_SUPABASE_PUBLISHABLE_KEY environment variable.'
    : null;

export const supabase: SupabaseClient<Database> = isSupabaseConfigured
  ? createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        storage: safeLocalStorage(),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : (null as unknown as SupabaseClient<Database>);