// Loads api/.env when present (Node >= 20.12). Real environments set variables directly.
try {
  process.loadEnvFile?.('.env');
} catch {
  /* no .env file: use the environment as is */
}
