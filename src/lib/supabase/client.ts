import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from '@/app/app-config';

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!APP_CONFIG.isSupabaseConfigured) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(
      APP_CONFIG.supabaseUrl,
      APP_CONFIG.supabasePublishableKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      },
    );
  }
  return clientInstance;
}

export function requireSupabaseClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'AUTH_ERROR: Supabase chưa được cấu hình (thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_PUBLISHABLE_KEY).',
    );
  }
  return client;
}
