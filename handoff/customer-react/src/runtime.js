// Small runtime shared by every screen.
// Each screen keeps its logic in a plain class (state, setState, renderVals) and renders JSX from what renderVals() returns.
import { useEffect, useReducer } from 'react';

// ---------- screen logic base class ----------
export class DCLogic {
  constructor() { this.props = {}; this.state = {}; }
  setState(patch, cb) {
    const p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
    this.state = Object.assign({}, this.state, p || {});
    if (this.__rerender) this.__rerender();
    if (cb) setTimeout(cb, 0);
  }
  forceUpdate() { if (this.__rerender) this.__rerender(); }
}

// One instance per screen for the whole session, so each screen keeps its state while you move around the flow.
const instances = {};
export function useScreen(name, Comp, defaults, theme) {
  const [, force] = useReducer((x) => x + 1, 0);
  let inst = instances[name];
  if (!inst) { inst = new Comp(); inst.state = inst.state || {}; instances[name] = inst; }
  inst.__rerender = force;
  inst.props = Object.assign({}, defaults, { theme });
  useEffect(() => {
    inst.__rerender = force;
    if (inst.componentDidMount && !inst.__did) { inst.__did = 1; try { inst.componentDidMount(); } catch (e) { console.error(e); } }
    return () => { if (inst.__rerender === force) inst.__rerender = null; };
  }, [inst]);
  let v;
  try { v = inst.renderVals() || {}; } catch (e) { console.error(e); v = {}; }
  return v;
}

// ---------- template helpers ----------
// text: null/undefined render as nothing, everything else as text (true -> "true", like the HTML prototype)
export const s = (x) => (x == null ? '' : String(x));
// attribute value: false/null leave the attribute off, true sets it empty
export const nf = (x) => (x === false || x == null ? undefined : x === true ? '' : x);
// checked / disabled / selected
export const on = (x) => x === '' || x === true || x === 'true' || (!!x && x !== 'false');
export const fn = (x) => (typeof x === 'function' ? x : undefined);
export const arr = (x) => (Array.isArray(x) ? x : []);
export const noop = () => {};
// <option selected={...}> is set on the element so a bound select shows the right option
export const selRef = (val) => (el) => { if (el) el.selected = on(val); };

// "a: b; --z: 1" -> { a: 'b', '--z': '1' }
const cssCache = new Map();
export function css(str) {
  if (str == null || str === '') return undefined;
  if (cssCache.has(str)) return cssCache.get(str);
  const out = {};
  let depth = 0, q = null, cur = '';
  const parts = [];
  for (const ch of str) {
    if (q) { if (ch === q) q = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  for (const part of parts) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim(), val = part.slice(i + 1).trim();
    if (!k || val === '') continue;
    const key = k.startsWith('--') ? k : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    out[key] = val;
  }
  if (cssCache.size > 2000) cssCache.clear();
  cssCache.set(str, out);
  return out;
}

// ---------- links between screens ----------
import { ROUTE_BY_FILE, FILE_ALIAS, EXTERNAL } from './routes.js';
const BLOBS = { '/_blob/6204e5f9157baf08d3153f042644141c': 'img/house-light.png', '/_blob/6b730ad366d9b470a6ac0a584b2c8060': 'img/house-dark.png' };
export function hrefOf(h) {
  if (h == null || h === false) return undefined;
  h = String(h);
  const m = /^(?:\.\/)?([A-Za-z0-9_.-]+)\.dc\.html$/.exec(h);
  if (m) {
    let f = m[1];
    if (!ROUTE_BY_FILE[f] && FILE_ALIAS[f]) f = FILE_ALIAS[f];
    if (ROUTE_BY_FILE[f]) return '#' + ROUTE_BY_FILE[f].key;
    if (EXTERNAL && EXTERNAL[f]) return EXTERNAL[f];
    return '#__missing';
  }
  return h;
}
export const srcOf = (x) => { const v = nf(x); return BLOBS[v] || v; };
