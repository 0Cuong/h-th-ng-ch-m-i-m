export interface AppConfig {
  appName: string;
  appVersion: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  basePath: string;
  isSupabaseConfigured: boolean;
  configIssues: string[];
}

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
const rawBase = (import.meta.env.VITE_BASE_PATH ?? '/').trim();

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const issues: string[] = [];
if (!isValidHttpUrl(rawUrl)) {
  issues.push('Thiếu hoặc sai định dạng VITE_SUPABASE_URL.');
}
if (!rawKey) {
  issues.push('Thiếu VITE_SUPABASE_PUBLISHABLE_KEY.');
}

export const APP_CONFIG: AppConfig = {
  appName: 'CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12',
  appVersion: '2.0.0',
  supabaseUrl: rawUrl,
  supabasePublishableKey: rawKey,
  basePath: rawBase,
  isSupabaseConfigured: issues.length === 0,
  configIssues: issues,
};
