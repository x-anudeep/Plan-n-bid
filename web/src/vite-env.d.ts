/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" answers API calls from handoff sample data. */
  readonly VITE_MOCK?: string;
  /** Desktop build: show the in-app Mailbox. */
  readonly VITE_MAILBOX?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
