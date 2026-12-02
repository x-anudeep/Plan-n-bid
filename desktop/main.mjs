// PLAN N BID desktop app (Electron). Starts the API inside the app with its own
// database (PGlite, in this Mac's app-data folder), serves the web app from it, and
// opens a window. No Docker, no internet, no mail server needed: emails appear in the
// in-app Mailbox. Data stays on this computer.
import { app, BrowserWindow, dialog, shell } from 'electron';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PREFERRED_PORT = 47820;

function portFree(port) {
  return new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}
async function pickPort() {
  for (let p = PREFERRED_PORT; p < PREFERRED_PORT + 20; p++) if (await portFree(p)) return p;
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let origin = '';

async function start() {
  const port = await pickPort();
  origin = `http://127.0.0.1:${port}`;
  const data = app.getPath('userData');
  Object.assign(process.env, {
    NODE_ENV: 'development', // local single-user app: emails go to the Mailbox
    DEV_AUTH: '0', // real sign-in only
    MAILBOX: '1',
    COOKIE_SECURE: '0', // plain http on 127.0.0.1
    HOST: '127.0.0.1', // never reachable from the network
    PORT: String(port),
    APP_URL: origin,
    DATABASE_URL: `pglite:${join(data, 'database')}`,
    UPLOAD_DIR: join(data, 'uploads'),
    WEB_DIST: join(here, 'web', 'dist'),
    SEED_IF_EMPTY: '1', // first launch: demo companies and test logins
  });
  await import('./api/dist/index.js');

  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    title: 'PLAN N BID',
    backgroundColor: '#1a1a18',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Links to other sites open in the browser; the app stays on its own server.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(origin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin)) {
      e.preventDefault();
      void shell.openExternal(url);
    }
  });
  await win.loadURL(`${origin}/`);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());
app.whenReady().then(start).catch((e) => {
  dialog.showErrorBox('PLAN N BID could not start', String(e?.stack ?? e));
  app.quit();
});
