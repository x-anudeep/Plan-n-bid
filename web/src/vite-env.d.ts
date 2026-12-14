/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  /** The public anon key. Never the service_role key. */
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** "1" swaps lib/api.ts for the in-memory lib/api.mock.ts (no Supabase needed). */
  readonly VITE_MOCK?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
