// Configuration from the environment. Read once at startup; tests pass overrides.

export type Config = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  /** postgres://… or pglite:<dir> */
  databaseUrl: string;
  /** The web app's origin; sign-in and invite links point here. */
  appUrl: string;
  /** Accept `X-Dev-User-Id` (development only, and only with DEV_AUTH=1). */
  devAuth: boolean;
  /** Secure flag on cookies. On unless explicitly turned off for plain-http local dev. */
  cookieSecure: boolean;
  /** Customer portal tenant when a request doesn't name one. */
  defaultTenantSlug: string;
  uploadDir: string;
};

function nodeEnv(v: string | undefined): Config['nodeEnv'] {
  return v === 'production' || v === 'test' ? v : 'development';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const ne = nodeEnv(env.NODE_ENV);
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`PORT must be a positive integer, got "${env.PORT}"`);
  return {
    nodeEnv: ne,
    port,
    databaseUrl: env.DATABASE_URL ?? 'pglite:.data/pglite',
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
    devAuth: ne !== 'production' && env.DEV_AUTH === '1',
    cookieSecure: env.COOKIE_SECURE !== '0',
    defaultTenantSlug: env.DEFAULT_TENANT_SLUG ?? 'us-stair',
    uploadDir: env.UPLOAD_DIR ?? '.data/uploads',
  };
}
