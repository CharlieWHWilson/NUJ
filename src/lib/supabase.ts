import { createClient } from "@supabase/supabase-js";
import { createNativeAwareAuthStorage } from "./nativeSession";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? "https://example.supabase.co";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "placeholder-key";

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: createNativeAwareAuthStorage({ supabaseUrl, anonKey: supabaseAnonKey }),
  },
});
