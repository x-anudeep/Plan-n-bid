/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/** True for Supabase keys that must never reach a browser: new-style secret keys and service_role JWTs. */
function isSecretKey(v: string): boolean {
  if (v.startsWith('sb_secret_')) return true;
  const parts = v.split('.');
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1]!, 'base64url').toString()).role === 'service_role';
  } catch {
    return false;
  }
}

export default defineConfig(({ mode }) => {
  // Everything named VITE_* is bundled into the browser JavaScript. Refuse secrets.
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  // (Tests use the dummy values below and never bundle anything.)
  for (const [k, v] of mode === 'test' ? [] : Object.entries(env)) {
    if (k.startsWith('VITE_') && typeof v === 'string' && isSecretKey(v)) {
      throw new Error(
        `${k} holds a Supabase SECRET/service_role key. Use the publishable (sb_publishable_…) or anon key; ` +
          'secret keys belong only in `supabase secrets set`.',
      );
    }
  }
  return {
    plugins: [react()],
    server: {
      port: 5173,
      // Legacy Fastify server (api/) until Phase 7.
      proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: true } },
      // Mock mode reads ../handoff/*/docs/sample-data.json.
      fs: { allow: ['..'] },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      // Tests never talk to the real project; lib/supabase.ts only needs values to exist.
      env: { VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: 'test-anon-key' },
    },
  };
});
