import { createClient, processLock } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const configurationError = !url || !/^https?:\/\//.test(url) || !key
  ? 'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in frontend/.env.local, then restart Expo.' : null;

// a placeholder allows app to show setup instructions instead of crashing at import
export const supabase = createClient(configurationError ? 'https://unconfigured.supabase.co' : url,
  configurationError ? 'unconfigured' : key, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true,
      detectSessionInUrl: false, lock: processLock },
  });
