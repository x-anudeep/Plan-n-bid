/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" answers API calls from handoff sample data. */
  readonly VITE_MOCK?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
