/**
 * EnejiStats dashboards — dark theme generator.
 *
 * Every dashboard keeps its own hand-written light styles. This script reads them and writes
 * the matching dark styles next to them:
 *
 *     frontend-src/dashboards/<name>/styles/theme-dark.css      (generated — do not edit by hand)
 *
 * The dark file only re-declares colours, under `html[data-theme="dark"]`, so the layout of a
 * dashboard can never differ between themes. It is imported by the dashboard's own index.tsx and
 * built into that dashboard's bundle; nothing is shared between dashboards.
 *
 *     node tools/build-dark-themes.mjs            all dashboards
 *     node tools/build-dark-themes.mjs club dco   only these
 *
 * `npm run build` runs it first, so the dark theme always follows the light styles.
 * Hand-written corrections live in frontend-src/dashboards/<name>/styles/theme-dark.extra.css and
 * are appended to the generated file.
 *
 * How a colour is translated
 *   background  light surfaces become dark surfaces (white → card, tints keep their hue);
 *               dark and saturated fills (headers, primary buttons, gold) stay as they are.
 *   text        dark text becomes light, unless the same rule keeps a dark or coloured fill
 *               behind it (white on blue, navy on gold stay untouched).
 *   borders     light hairlines become dark hairlines.
 *   variables   a custom property is translated by how the dashboard uses it most.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dashboardsDir = path.join(root, 'frontend-src', 'dashboards');
const DARK = 'html[data-theme="dark"]';
const OUT = 'theme-dark.css';
const EXTRA = 'theme-dark.extra.css';

/* ── colour maths ─────────────────────────────────────────── */
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function parseColor(token) {
  const t = token.trim().toLowerCase();
  if (NAMED[t]) return [...NAMED[t]];
  let m = /^#([0-9a-f]{3,8})$/.exec(t);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(t);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.some((p) => p.includes('var'))) return null;
    const ch = (p) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const rgb = parts.slice(0, 3).map(ch);
    return rgb.some(Number.isNaN) || Number.isNaN(a) ? null : [...rgb, a];
  }
  return null;
}

function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255));
}

const fmt = ([r, g, b], a) => (a >= 0.999
  ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
  : `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`);

/** Neutral greys take the brand's navy tint so dark surfaces feel like one family. */
const NEUTRAL_HUE = 222;

const MAP = {
  bg(rgba) {
    const [h, s, l] = toHsl(rgba), a = rgba[3];
    if (a < 0.5) return null;                                   // translucent overlays keep working as they are
    const neutral = s < 0.12;
    if (l >= 0.85) return fmt(fromHsl(neutral ? NEUTRAL_HUE : h, neutral ? 0.26 : Math.min(s, 0.36), clamp(0.118 + (1 - l) * 1.05, 0, 0.3)), a);
    if (l >= 0.7 && s >= 0.3) return fmt(fromHsl(h, Math.min(s, 0.5), 0.2 + (0.85 - l) * 0.6), a);   // pastel chips
    if (l >= 0.55 && s < 0.3) return fmt(fromHsl(neutral ? NEUTRAL_HUE : h, neutral ? 0.2 : s, 0.28 + (0.85 - l) * 0.4), a);
    return null;
  },
  text(rgba) {
    const [h, s, l] = toHsl(rgba), a = rgba[3];
    if (s < 0.25) return l < 0.5 ? fmt(fromHsl(s < 0.08 ? NEUTRAL_HUE : h, Math.min(s + 0.08, 0.3), clamp(0.93 - l * 0.75, 0.55, 0.95)), a) : null;
    if (l < 0.56) return fmt(fromHsl(h, Math.min(s, 0.9), clamp(0.7 + (0.5 - l) * 0.16, 0.66, 0.8)), a);
    return null;
  },
  border(rgba) {
    const [h, s, l] = toHsl(rgba), a = rgba[3];
    if (a < 0.35) return null;
    const neutral = s < 0.12;
    if (l >= 0.8) return fmt(fromHsl(neutral ? NEUTRAL_HUE : h, neutral ? 0.2 : Math.min(s, 0.32), clamp(0.2 + (1 - l) * 0.9, 0, 0.38)), a);
    if (l >= 0.5 && s < 0.3) return fmt(fromHsl(neutral ? NEUTRAL_HUE : h, neutral ? 0.16 : s, 0.36 + (0.8 - l) * 0.3), a);
    return null;
  },
};

/* ── declarations ─────────────────────────────────────────── */
const roleOf = (prop) => {
  const p = prop.toLowerCase();
  if (p === 'background' || p === 'background-color' || p === 'background-image') return 'bg';
  if (p === 'color' || p === 'fill' || p === 'stroke' || p === 'caret-color' || p === '-webkit-text-fill-color' || p === 'text-decoration-color') return 'text';
  if (/^(border|outline)(-(top|right|bottom|left|block|inline|start|end))*(-color)?$/.test(p) || p === 'column-rule' || p === 'column-rule-color') return 'border';
  return null;
};

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b|var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)/g;

/** Runs `fn` over every colour token of a value, skipping url(...) contents. */
function mapValue(value, fn) {
  let out = '', changed = false, index = 0;
  const urls = [...value.matchAll(/url\([^)]*\)/g)].map((m) => [m.index, m.index + m[0].length]);
  for (const m of value.matchAll(COLOR_RE)) {
    if (urls.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const next = fn(m[0], m[1]);
    out += value.slice(index, m.index) + (next ?? m[0]);
    index = m.index + m[0].length;
    if (next != null && next !== m[0]) changed = true;
  }
  return changed ? out + value.slice(index) : null;
}

function buildDashboard(name) {
  const dir = path.join(dashboardsDir, name);
  const files = [];
  (function walk(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.css') && entry.name !== OUT && entry.name !== EXTRA) files.push(full);
    }
  })(dir);
  files.sort();
  const roots = files.map((file) => postcss.parse(fs.readFileSync(file, 'utf8'), { from: file }));

  /* 1. How is each custom property defined and used? */
  const defs = new Map();          // --name → first literal colour it is given
  const usage = new Map();         // --name → { bg, text, border }
  for (const ast of roots) {
    ast.walkDecls((decl) => {
      if (decl.prop.startsWith('--')) {
        const color = parseColor(decl.value);
        if (color && !defs.has(decl.prop)) defs.set(decl.prop, color);
        return;
      }
      const role = roleOf(decl.prop);
      if (!role) return;
      for (const m of decl.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
        const count = usage.get(m[1]) ?? { bg: 0, text: 0, border: 0 };
        count[role] += 1;
        usage.set(m[1], count);
      }
    });
  }
  const varRole = (prop) => {
    const count = usage.get(prop);
    if (count && count.bg + count.text + count.border > 0) {
      return Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
    }
    if (/(bg|surface|card|soft|tint|fill|panel)/.test(prop)) return 'bg';
    if (/(line|border|divider|rule)/.test(prop)) return 'border';
    if (/(text|ink|muted|fg|heading|label)/.test(prop)) return 'text';
    return null;
  };
  /** The colour a custom property has in the dark theme. */
  const darkVar = (prop) => {
    const light = defs.get(prop);
    if (!light) return null;
    const role = varRole(prop);
    const mapped = role ? MAP[role](light) : null;
    return mapped ? parseColor(mapped) : light;
  };

  const translate = (role) => (token, variable) => {
    if (variable) {
      const dark = darkVar(variable);
      if (!dark) return null;
      const again = MAP[role](dark);          // e.g. a brand blue used as text on a surface that is now dark
      return again ?? null;
    }
    const color = parseColor(token);
    return color ? MAP[role](color) : null;
  };

  /** Does this rule keep a dark or coloured fill behind its text? */
  const keepsFill = (rule) => {
    let kept = false;
    rule.each((node) => {
      if (node.type !== 'decl' || roleOf(node.prop) !== 'bg') return;
      if (/url\(/.test(node.value)) { kept = true; return; }
      let any = false, solid = false;
      for (const m of node.value.matchAll(COLOR_RE)) {
        const color = m[1] ? darkVar(m[1]) : parseColor(m[0]);
        if (!color || color[3] < 0.5) continue;
        any = true;
        const mapped = m[1] ? null : MAP.bg(color);
        const final = mapped ? parseColor(mapped) : color;
        if (toHsl(final)[2] < 0.75 && !mapped) solid = true;
        if (m[1] && toHsl(color)[2] < 0.75) solid = true;
      }
      kept = any && solid;
    });
    return kept;
  };

  const prefix = (selector) => selector.split(/,(?![^()]*\))/).map((part) => {
    const s = part.trim();
    if (!s) return s;
    if (s === ':root' || s === 'html') return DARK;
    if (s.startsWith(':root')) return DARK + s.slice(5);
    if (/^html(?![\w-])/.test(s)) return DARK + s.slice(4);
    return `${DARK} ${s}`;
  }).join(', ');

  /* 2. Re-declare every colour that changes. */
  const output = postcss.root();
  /** `border: 1px solid #e2e8f0` → `border-color`; a shorthand in the dark rule would reset widths and other sides. */
  const colorProp = (prop) => {
    const p = prop.toLowerCase();
    if (p.endsWith('-color')) return p;
    if (/^(border|outline)(-(top|right|bottom|left|block|inline|start|end))*$/.test(p) || p === 'column-rule') return `${p}-color`;
    return p;
  };
  const firstColor = (value) => {
    for (const m of value.matchAll(COLOR_RE)) return m[0];
    return null;
  };

  const emit = (rule, container) => {
    const decls = [];
    const fill = keepsFill(rule);
    let borderChanged = false;
    rule.each((node) => {
      if (node.type !== 'decl') return;
      if (node.prop.startsWith('--')) {
        const role = varRole(node.prop);
        const color = parseColor(node.value);
        const value = role && color ? MAP[role](color) : null;
        if (value) decls.push({ prop: node.prop, value, important: node.important });
        return;
      }
      const role = roleOf(node.prop);
      if (!role || (role === 'text' && fill)) return;
      if (role === 'border') {
        // Every border colour of the rule is repeated in order, so a changed side never hides an unchanged one.
        const original = firstColor(node.value);
        if (!original) return;
        const mapped = translate('border')(original, /^var\(\s*(--[\w-]+)/.exec(original)?.[1]);
        if (mapped) borderChanged = true;
        decls.push({ prop: colorProp(node.prop), value: mapped ?? original, important: node.important, border: true });
        return;
      }
      const value = mapValue(node.value, translate(role));
      if (value) decls.push({ prop: node.prop, value, important: node.important });
    });
    const kept = decls.filter((decl) => !decl.border || borderChanged);
    if (!kept.length) return;
    const dark = postcss.rule({ selector: prefix(rule.selector) });
    kept.forEach((decl) => dark.append(postcss.decl({ prop: decl.prop, value: decl.value, important: decl.important })));
    container.append(dark);
  };
  const walk = (node, container) => {
    node.each((child) => {
      if (child.type === 'rule') emit(child, container);
      else if (child.type === 'atrule') {
        if (/^(keyframes|-webkit-keyframes|font-face|import|charset)$/.test(child.name)) return;
        if (child.name === 'media' && /\bprint\b/.test(child.params)) return;
        const copy = postcss.atRule({ name: child.name, params: child.params });
        walk(child, copy);
        if (copy.nodes && copy.nodes.length) container.append(copy);
      }
    });
  };
  roots.forEach((ast) => walk(ast, output));

  /* 3. Colours written inline in the components (style="color:#374151"). Browsers store them as rgb(). */
  const inline = new Map();
  (function scan(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (/\.tsx?$/.test(entry.name)) {
        for (const m of fs.readFileSync(full, 'utf8').matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) {
          const color = parseColor(m[0]);
          if (color) inline.set(`rgb(${color[0]}, ${color[1]}, ${color[2]})`, color);
        }
      }
    }
  })(dir);
  const inlineRules = [];
  for (const [rgb, color] of [...inline].sort()) {
    const text = MAP.text(color), bg = MAP.bg(color), border = MAP.border(color);
    if (bg) inlineRules.push(`${DARK} [style*="background: ${rgb}"], ${DARK} [style*="background-color: ${rgb}"] { background-color: ${bg} !important; }`);
    if (text) inlineRules.push(`${DARK} [style*="color: ${rgb}"]:not([style*="background-color: ${rgb}"]):not([style*="border-color: ${rgb}"]):not([style*="background: rgb"]):not([style*="background-color: rgb"]) { color: ${text} !important; }`);
    if (border) inlineRules.push(`${DARK} [style*="solid ${rgb}"], ${DARK} [style*="dashed ${rgb}"], ${DARK} [style*="border-color: ${rgb}"] { border-color: ${border} !important; }`);
  }

  const extraFile = path.join(dir, 'styles', EXTRA);
  const extra = fs.existsSync(extraFile) ? fs.readFileSync(extraFile, 'utf8').trim() : '';
  const banner = `/* GENERATED by tools/build-dark-themes.mjs from this dashboard's own styles — do not edit by hand.\n   Corrections belong in styles/${EXTRA}. Run: node tools/build-dark-themes.mjs ${name} */\n`;
  const base = `${DARK} { color-scheme: dark; }\n${DARK} body { background: #0b1220; color: #e2e8f0; }\n`;
  const css = [banner, base, output.toString(), inlineRules.length ? `\n/* Colours written inline in components */\n${inlineRules.join('\n')}` : '',
    extra ? `\n/* ── styles/${EXTRA} ── */\n${extra}` : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  fs.mkdirSync(path.join(dir, 'styles'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'styles', OUT), css);
  return { rules: output.nodes.length, inline: inlineRules.length, bytes: css.length };
}

const all = fs.readdirSync(dashboardsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`Unknown dashboard: ${unknown.join(', ')}. Found: ${all.join(', ')}.`);
for (const name of wanted.length ? wanted : all) {
  const result = buildDashboard(name);
  console.log(`✓ ${name}: dark theme written (${result.rules} rules, ${result.inline} inline colours, ${(result.bytes / 1024).toFixed(1)} KB)`);
}
