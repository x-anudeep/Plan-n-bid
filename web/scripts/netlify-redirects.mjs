// Netlify build step: writes dist/_redirects so the site forwards /api/* to the backend
// (on Render) and serves index.html for app routes. The browser only ever sees the
// Netlify address, so session cookies are first-party.
//
// Needs the Netlify environment variable API_ORIGIN, e.g. https://plan-n-bid.onrender.com
import { writeFileSync } from 'node:fs';

const origin = (process.env.API_ORIGIN ?? '').trim().replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) {
  console.error(
    '\nAPI_ORIGIN is missing or not an https address.\n' +
      'Set it in Netlify → Site configuration → Environment variables, e.g. https://plan-n-bid.onrender.com\n',
  );
  process.exit(1);
}

writeFileSync(
  new URL('../dist/_redirects', import.meta.url),
  [
    `/api/*   ${origin}/api/:splat   200!`,
    `/health  ${origin}/health       200!`,
    '/*       /index.html            200',
    '',
  ].join('\n'),
);
console.log(`_redirects: /api/* → ${origin}`);
