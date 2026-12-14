/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  /** The public anon key. Never the service_role key. */
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** "1" answers API calls from handoff sample data. */
  readonly VITE_MOCK?: string;
  /** Desktop build: show the in-app Mailbox. */
  readonly VITE_MAILBOX?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
