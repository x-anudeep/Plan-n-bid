// Builds the web app (desktop flavour) and the API, then assembles desktop/build-app:
//   build-app/package.json   Electron entry + the API's runtime dependencies
//   build-app/main.mjs       Electron main process
//   build-app/api/dist       compiled API
//   build-app/db             migrations and seed
//   build-app/web/dist       built web app
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(desktop, '..');
const out = join(desktop, 'build-app');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });

run('npm ci --no-audit --no-fund', join(root, 'web'));
run('npm run build:desktop', join(root, 'web'));
run('npm ci --no-audit --no-fund', join(root, 'api'));
run('npm run build', join(root, 'api'));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'api', 'dist'), join(out, 'api', 'dist'), { recursive: true });
cpSync(join(root, 'db'), join(out, 'db'), { recursive: true });
cpSync(join(root, 'web', 'dist'), join(out, 'web', 'dist'), { recursive: true });
cpSync(join(desktop, 'main.mjs'), join(out, 'main.mjs'));

const api = JSON.parse(readFileSync(join(root, 'api', 'package.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'));
writeFileSync(
  join(out, 'package.json'),
  JSON.stringify(
    {
      name: 'plan-n-bid',
      productName: 'PLAN N BID',
      version: pkg.version,
      description: 'PLAN N BID desktop app',
      author: 'qBotica',
      private: true,
      type: 'module',
      main: 'main.mjs',
      dependencies: api.dependencies,
    },
    null,
    2,
  ),
);
run('npm install --omit=dev --no-audit --no-fund', out);
console.log(`\nstaged: ${out}`);
