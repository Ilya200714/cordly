import { createClient } from "@supabase/supabase-js";

// Fallbacks keep the build/server alive even if env vars are missing in
// Vercel (Production scope) — auth requests then fail gracefully instead of
// crashing page generation with "supabaseUrl is required".
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
