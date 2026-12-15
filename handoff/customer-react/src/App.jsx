import { useEffect, useRef, useState, Suspense } from 'react';
import { GROUPS, FLOW, ROUTE_BY_KEY, SHELL_TAG } from './routes.js';
import { SCREENS } from './screens/index.js';

const keyFromHash = () => { const h = window.location.hash.slice(1); return ROUTE_BY_KEY[h] ? h : FLOW[0].key; };

export default function App() {
  const [key, setKey] = useState(keyFromHash);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('pnb-theme') === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; } });
  const screenRef = useRef(null);
  const route = ROUTE_BY_KEY[key];
  const i = FLOW.findIndex((r) => r.key === key);
  const Screen = SCREENS[route.file];

  useEffect(() => {
    const onHash = () => { const h = window.location.hash.slice(1); if (ROUTE_BY_KEY[h]) setKey(h); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); document.title = route.label + ' · PLAN N BID'; }, [key]);
  useEffect(() => {
    document.body.style.background = theme === 'dark' ? '#1A1A18' : '#EAE8DC';
    try { localStorage.setItem('pnb-theme', theme); } catch (e) {}
  }, [theme]);

  const go = (k) => { if (window.location.hash.slice(1) === k) setKey(k); else window.location.hash = k; };

  // In-page anchors (#about on the website) scroll instead of changing screen; links to screens that don't exist do nothing.
  const onScreenClick = (e) => {
    const ext = e.target.closest && e.target.closest('a[href^="https://"]');
    if (ext) { e.preventDefault(); window.open(ext.getAttribute('href'), '_blank', 'noopener'); return; }
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    const h = a.getAttribute('href').slice(1);
    if (h === '__missing' || h === '') { e.preventDefault(); return; }
    if (!ROUTE_BY_KEY[h]) {
      e.preventDefault();
      const t = document.getElementById(h);
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <>
      <div className="shell" role="navigation" aria-label="Prototype">
        <span className="sp"><b>PLAN N BID</b><span className="tag">{SHELL_TAG}</span><span className="react">React</span></span>
        <button type="button" disabled={i === 0} onClick={() => go(FLOW[Math.max(0, i - 1)].key)}>‹ Prev</button>
        <label className="tag" htmlFor="jump" style={{ position: 'absolute', left: -9999 }}>Screen</label>
        <select id="jump" value={key} onChange={(e) => go(e.target.value)}>
          {GROUPS.map(([g, list]) => (
            <optgroup key={g} label={g}>{list.map(([k, , label]) => <option key={k} value={k}>{label}</option>)}</optgroup>
          ))}
        </select>
        <span className="pos">{i + 1} / {FLOW.length}</span>
        <button type="button" disabled={i === FLOW.length - 1} onClick={() => go(FLOW[Math.min(FLOW.length - 1, i + 1)].key)}>Next ›</button>
        <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
      </div>
      <div id="screen" ref={screenRef} onClick={onScreenClick}>
        <Suspense fallback={<div className="loading">Loading…</div>}>
          <Screen key={route.file} theme={theme} />
        </Suspense>
      </div>
    </>
  );
}
