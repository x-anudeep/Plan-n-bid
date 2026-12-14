import { createClient } from "@supabase/supabase-js";

// Vite: put these in .env.local (never put the service_role / secret key in the frontend)
const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anonKey) throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY");
if (anonKey.startsWith("sb_secret_")) {
  throw new Error("VITE_SUPABASE_ANON_KEY is a secret key. Use the publishable (sb_publishable_…) or anon key.");
}

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});
