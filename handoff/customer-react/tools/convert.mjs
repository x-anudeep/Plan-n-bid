// Converts the HTML prototype screens (screens/*.dc.html) into React components (src/screens/*.jsx).
// Usage: node tools/convert.mjs <folder with the .dc.html screens>
// Template rules it follows (same as the HTML prototype's runtime):
//   {{a.b}}            value from renderVals() (or a loop item)
//   <sc-if value>      render when truthy
//   <sc-for list as>   repeat for each item; $index is the position
//   onClick / onChange call the function the value names
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'parse5';

const SRC = process.argv[2] || '../csrc/screens';
const OUT = new URL('../src/screens/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

import { NAMES, INJECT } from './names.mjs';

const SVGNS = 'http://www.w3.org/2000/svg';
const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
const ANY = /\{\{\s*([^}]+?)\s*\}\}/g;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const NO_TEXT = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup', 'select']);
const BOOL = new Set(['hidden', 'required', 'multiple', 'readonly', 'autofocus', 'open', 'novalidate', 'allowfullscreen', 'playsinline', 'muted', 'controls', 'loop', 'autoplay', 'default', 'reversed']);
const HTML_ATTR = {
  class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength', minlength: 'minLength',
  colspan: 'colSpan', rowspan: 'rowSpan', autocomplete: 'autoComplete', autofocus: 'autoFocus', inputmode: 'inputMode',
  contenteditable: 'contentEditable', spellcheck: 'spellCheck', crossorigin: 'crossOrigin', srcset: 'srcSet', 'http-equiv': 'httpEquiv',
  datetime: 'dateTime', novalidate: 'noValidate', playsinline: 'playsInline', cellpadding: 'cellPadding', cellspacing: 'cellSpacing',
  enctype: 'encType', accesskey: 'accessKey', enterkeyhint: 'enterKeyHint', allowfullscreen: 'allowFullScreen', formaction: 'formAction',
  frameborder: 'frameBorder', usemap: 'useMap', 'accept-charset': 'acceptCharset',
};
const EVENTS = { click: 'onClick', change: 'onChange', input: 'onInput', keydown: 'onKeyDown', keyup: 'onKeyUp', submit: 'onSubmit',
  focus: 'onFocus', blur: 'onBlur', mouseenter: 'onMouseEnter', mouseleave: 'onMouseLeave', mousedown: 'onMouseDown', dblclick: 'onDoubleClick' };
const IDENT = /^[A-Za-z_$][\w$]*$/;
const RESERVED = new Set(['new', 'class', 'default', 'function', 'var', 'let', 'const', 'in', 'do', 'if', 'for', 'case', 'this', 'delete', 'void', 'with', 'switch', 'return', 'v']);

function attr(n, name) { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; }

function makeCtx(inject) { return { loops: [], n: 0, inject, injected: false }; }

function lookup(p, ctx) {
  p = p.trim();
  if (p === 'true' || p === 'false' || p === 'null' || p === 'undefined') return p;
  if (/^-?\d+(\.\d+)?$/.test(p)) return p;
  const q = /^(['"])(.*)\1$/.exec(p); if (q) return JSON.stringify(q[2]);
  const parts = p.split('.');
  let base = 'v', rest = parts;
  for (let i = ctx.loops.length - 1; i >= 0; i--) {
    const L = ctx.loops[i];
    if (parts[0] === L.as) { base = L.id; rest = parts.slice(1); break; }
    if (parts[0] === '$index') { base = L.idx; rest = parts.slice(1); break; }
  }
  return base + rest.map((k) => (IDENT.test(k) ? '?.' + k : '?.[' + JSON.stringify(k) + ']')).join('');
}

// "a {{x}} b" -> template literal; returns JS expression
function interpExpr(str, ctx) {
  if (!ANY.test(str)) { ANY.lastIndex = 0; return JSON.stringify(str); }
  ANY.lastIndex = 0;
  let out = '`', last = 0, m;
  const esc = (t) => t.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
  while ((m = ANY.exec(str))) { out += esc(str.slice(last, m.index)) + '${s(' + lookup(m[1], ctx) + ')}'; last = m.index + m[0].length; }
  return out + esc(str.slice(last)) + '`';
}

function textJSX(str, ctx) {
  const out = []; let last = 0, m;
  ANY.lastIndex = 0;
  while ((m = ANY.exec(str))) {
    if (m.index > last) out.push('{' + JSON.stringify(str.slice(last, m.index)) + '}');
    out.push('{s(' + lookup(m[1], ctx) + ')}');
    last = m.index + m[0].length;
  }
  if (last < str.length) out.push('{' + JSON.stringify(str.slice(last)) + '}');
  return out.join('');
}

function camel(name) { return name.replace(/[-:]([a-z])/g, (_, c) => c.toUpperCase()); }

function attrsJSX(n, ctx) {
  const tag = n.nodeName, svg = n.namespaceURI === SVGNS;
  const out = [];
  const hasChange = (n.attrs || []).some((a) => /^on(change|input)$/i.test(a.name));
  for (const { name, value: raw } of n.attrs || []) {
    if (name.startsWith('hint-')) continue;
    const w = WHOLE.exec(raw);
    if (name.length > 2 && name.startsWith('on')) {
      if (!w) continue;
      const ev = name.slice(2).toLowerCase();
      const rn = EVENTS[ev] || ('on' + ev[0].toUpperCase() + ev.slice(1));
      out.push(`${rn}={fn(${lookup(w[1], ctx)})}`);
      continue;
    }
    const valExpr = w ? lookup(w[1], ctx) : (raw.includes('{{') ? interpExpr(raw, ctx) : null);
    if (!svg && (name === 'value' || name === 'checked' || name === 'disabled' || name === 'selected')) {
      if (name === 'value') {
        const e = valExpr ?? JSON.stringify(raw);
        if (tag === 'option') out.push(`value={s(${e})}`);
        else if (valExpr && hasChange) out.push(`value={s(${e})}`);
        else out.push(`defaultValue={s(${e})}`);
      } else if (name === 'selected') {
        out.push(`ref={selRef(${valExpr ?? 'true'})}`);
      } else if (name === 'checked') {
        if (valExpr) { out.push(`checked={on(${valExpr})}`); if (!hasChange) out.push('onChange={noop}'); }
        else out.push('defaultChecked={true}');
      } else {
        out.push(`disabled={${valExpr ? `on(${valExpr})` : 'true'}}`);
      }
      continue;
    }
    let rn;
    if (name.startsWith('data-') || name.startsWith('aria-')) rn = name;
    else if (svg) rn = name === 'class' ? 'className' : camel(name);
    else rn = HTML_ATTR[name] || name;
    if (name === 'style') { out.push(`style={css(${valExpr ?? JSON.stringify(raw)})}`); continue; }
    if (name === 'href' && tag === 'a') { out.push(`href={hrefOf(${valExpr ?? JSON.stringify(raw)})}`); continue; }
    if (name === 'src') { out.push(`src={srcOf(${valExpr ?? JSON.stringify(raw)})}`); continue; }
    if (valExpr) {
      out.push(w ? `${rn}={nf(${valExpr})}` : `${rn}={${valExpr}}`);
    } else if (raw === '' && BOOL.has(name)) {
      out.push(`${rn}={true}`);
    } else {
      out.push(`${rn}={${JSON.stringify(raw)}}`);
    }
  }
  return out.length ? ' ' + out.join(' ') : '';
}

function kids(nodes, ctx, parentTag) { return nodes.map((c) => gen(c, ctx, parentTag)).join(''); }

function gen(n, ctx, parentTag) {
  if (n.nodeName === '#text') {
    if (NO_TEXT.has(parentTag) && !n.value.trim()) return '';
    return textJSX(n.value, ctx);
  }
  if (n.nodeName === '#comment') return '';
  const tag = n.nodeName;
  if (tag === 'helmet' || tag === 'script') return '';
  if (tag === 'template' && attr(n, 'data-sc-for') !== null) {
    const lm = WHOLE.exec(attr(n, 'list') || '');
    const list = lm ? lookup(lm[1], ctx) : 'null';
    const as = attr(n, 'as') || 'item';
    const k = ++ctx.n;
    // loop items are named _<as> so they never clash with the helpers (s, on, fn, css…)
    const id = '_' + (IDENT.test(as) ? as : 'it') + (ctx.loops.some((l) => l.as === as) ? k : '');
    const idx = 'i' + k;
    ctx.loops.push({ as, id, idx });
    const body = kids(n.content.childNodes, ctx, parentTag);
    ctx.loops.pop();
    return `{arr(${list}).map((${id}, ${idx}) => <Fragment key={${idx}}>${body}</Fragment>)}`;
  }
  if (tag === 'template' && attr(n, 'data-sc-if') !== null) {
    const raw = attr(n, 'value') || '';
    const vm = WHOLE.exec(raw);
    const cond = vm ? lookup(vm[1], ctx) : JSON.stringify(raw);
    return `{${cond} ? <>${kids(n.content.childNodes, ctx, parentTag)}</> : null}`;
  }
  if (tag === 'x-dc') return kids(n.childNodes, ctx, parentTag);
  const a = attrsJSX(n, ctx);
  if (tag === 'style') return `<style${a}>{${JSON.stringify((n.childNodes || []).map((c) => c.value || '').join(''))}}</style>`;
  const ch = tag === 'template' ? kids(n.content.childNodes, ctx, tag) : kids(n.childNodes || [], ctx, tag);
  let extra = '';
  if (ctx.inject && !ctx.injected && (attr(n, 'class') || '').split(/\s+/).includes('bar')) {
    ctx.injected = true;
    extra = `<a className="btn" href={${JSON.stringify('#' + ctx.inject[1])}} data-inj="1" style={css("color:var(--ink);text-decoration:none;display:inline-flex;align-items:center;box-sizing:border-box")}>{${JSON.stringify(ctx.inject[0])}}</a>`;
  }
  if (VOID.has(tag) || !(ch + extra)) return `<${tag}${a} />`;
  return `<${tag}${a}>${ch}${extra}</${tag}>`;
}

function find(n, pred) { if (pred(n)) return n; for (const c of n.childNodes || []) { const r = find(c, pred); if (r) return r; } if (n.content) return find(n.content, pred); return null; }
function findAll(n, pred, out = []) { if (pred(n)) out.push(n); for (const c of n.childNodes || []) findAll(c, pred, out); if (n.content) findAll(n.content, pred, out); return out; }

const report = [];
for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.dc.html')).sort()) {
  const base = f.replace(/\.dc\.html$/, '');
  const name = NAMES[base];
  if (!name) { console.warn('skip', f); continue; }
  const txt = fs.readFileSync(path.join(SRC, f), 'utf8')
    .replace(/<sc-for\b/g, '<template data-sc-for').replace(/<\/sc-for>/g, '</template>')
    .replace(/<sc-if\b/g, '<template data-sc-if').replace(/<\/sc-if>/g, '</template>');
  const doc = parse(txt);
  const x = find(doc, (n) => n.nodeName === 'x-dc');
  const helm = find(x, (n) => n.nodeName === 'helmet');
  const css = helm ? findAll(helm, (n) => n.nodeName === 'style').map((st) => st.childNodes.map((c) => c.value).join('')).join('\n') : '';
  const sc = find(doc, (n) => n.nodeName === 'script' && attr(n, 'data-dc-script') !== null);
  const code = sc.childNodes.map((c) => c.value).join('');
  const props = {};
  try { const dp = JSON.parse(attr(sc, 'data-props') || '{}'); for (const k of Object.keys(dp)) if (k[0] !== '$' && dp[k] && 'default' in dp[k]) props[k] = dp[k].default; } catch (e) {}
  const title = (find(doc, (n) => n.nodeName === 'title')?.childNodes?.[0]?.value) || name;
  const ctx = makeCtx((INJECT || {})[base]);
  const jsx = kids(x.childNodes, ctx, 'div');
  const outSrc = `// ${title} — converted from screens/${f}
// Logic: the Component class below (state, handlers, renderVals). Markup: the JSX returned by ${name}().
import { Fragment } from 'react';
import { DCLogic, useScreen, s, nf, on, fn, arr, noop, css, hrefOf, srcOf, selRef } from '../runtime.js';

const CSS = ${JSON.stringify(css)};

${code.trim()}

const DEFAULTS = ${JSON.stringify(props)};

export default function ${name}({ theme }) {
  const v = useScreen(${JSON.stringify(name)}, Component, DEFAULTS, theme);
  return (
    <>
      <style>{CSS}</style>
      ${jsx}
    </>
  );
}
`;
  fs.writeFileSync(path.join(OUT, name + '.jsx'), outSrc);
  report.push([base, name, Math.round(outSrc.length / 1024) + ' KB']);
}
console.table(report);
