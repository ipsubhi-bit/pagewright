// Fonts: finds a font that can really draw each character, shapes the text (ligatures, Indic, Arabic…) and orders mixed directions.
import * as hb from '../vendor/hb.js';

const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts/';
const BUNDLED = new Set(['arimo', 'tinos', 'cousine', 'carlito']);
// [from, to, subset name on the font service, Noto family used when the chosen font lacks the script]
const SCRIPTS = [
  [0x0900, 0x097F, 'devanagari', 'noto-sans-devanagari'], [0x0980, 0x09FF, 'bengali', 'noto-sans-bengali'], [0x0A00, 0x0A7F, 'gurmukhi', 'noto-sans-gurmukhi'],
  [0x0A80, 0x0AFF, 'gujarati', 'noto-sans-gujarati'], [0x0B00, 0x0B7F, 'oriya', 'noto-sans-oriya'], [0x0B80, 0x0BFF, 'tamil', 'noto-sans-tamil'],
  [0x0C00, 0x0C7F, 'telugu', 'noto-sans-telugu'], [0x0C80, 0x0CFF, 'kannada', 'noto-sans-kannada'], [0x0D00, 0x0D7F, 'malayalam', 'noto-sans-malayalam'],
  [0x0D80, 0x0DFF, 'sinhala', 'noto-sans-sinhala'], [0x0E00, 0x0E7F, 'thai', 'noto-sans-thai'], [0x0E80, 0x0EFF, 'lao', 'noto-sans-lao'], [0x0F00, 0x0FFF, 'tibetan', 'noto-serif-tibetan'],
  [0x1000, 0x109F, 'myanmar', 'noto-sans-myanmar'], [0x10A0, 0x10FF, 'georgian', 'noto-sans-georgian'], [0x1200, 0x139F, 'ethiopic', 'noto-sans-ethiopic'], [0x1780, 0x17FF, 'khmer', 'noto-sans-khmer'],
  [0x0530, 0x058F, 'armenian', 'noto-sans-armenian'], [0x0590, 0x05FF, 'hebrew', 'noto-sans-hebrew'], [0x0600, 0x077F, 'arabic', 'noto-sans-arabic'], [0x08A0, 0x08FF, 'arabic', 'noto-sans-arabic'], [0xFB50, 0xFDFF, 'arabic', 'noto-sans-arabic'], [0xFE70, 0xFEFC, 'arabic', 'noto-sans-arabic'],
  [0x0370, 0x03FF, 'greek', 'arimo'], [0x1F00, 0x1FFF, 'greek-ext', 'arimo'], [0x0400, 0x045F, 'cyrillic', 'arimo'], [0x0460, 0x052F, 'cyrillic-ext', 'arimo'],
  [0x3040, 0x30FF, 'japanese', 'noto-sans-jp'], [0x31F0, 0x31FF, 'japanese', 'noto-sans-jp'], [0x1100, 0x11FF, 'korean', 'noto-sans-kr'], [0x3130, 0x318F, 'korean', 'noto-sans-kr'], [0xAC00, 0xD7AF, 'korean', 'noto-sans-kr'],
  [0x2E80, 0x303F, 'chinese-simplified', 'noto-sans-sc'], [0x3400, 0x9FFF, 'chinese-simplified', 'noto-sans-sc'], [0xF900, 0xFAFF, 'chinese-traditional', 'noto-sans-tc'], [0xFF00, 0xFFEF, 'chinese-simplified', 'noto-sans-sc'],
  [0x1E00, 0x1EFF, 'vietnamese', 'arimo'], [0x0100, 0x02FF, 'latin-ext', 'arimo'], [0x20A0, 0x20CF, 'latin-ext', 'arimo'],
  [0x2100, 0x22FF, 'math', 'noto-sans-math'], [0x2300, 0x2BFF, 'symbols', 'noto-sans-symbols-2'], [0x1D400, 0x1D7FF, 'math', 'noto-sans-math'], [0x1F000, 0x1FAFF, 'emoji', 'noto-emoji'],
];
const scriptOf = cp => SCRIPTS.find(s => cp >= s[0] && cp <= s[1]) || [0, 0, 'latin', 'arimo'];
const isRTL = cp => (cp >= 0x590 && cp <= 0x8FF && !(cp >= 0x660 && cp <= 0x669) && !(cp >= 0x6F0 && cp <= 0x6F9)) || (cp >= 0xFB1D && cp <= 0xFDFF) || (cp >= 0xFE70 && cp <= 0xFEFC);
const strong = cp => isRTL(cp) ? 'R' : /[\p{L}\p{N}]/u.test(String.fromCodePoint(cp)) ? 'L' : null;
export const isComplex = cp => (cp >= 0x590 && cp <= 0x109F) || (cp >= 0x1780 && cp <= 0x17FF) || (cp >= 0xFB1D && cp <= 0xFDFF) || (cp >= 0xFE70 && cp <= 0xFEFC);
const mark = cp => /\p{M}/u.test(String.fromCodePoint(cp)) || cp === 0x200C || cp === 0x200D || (cp >= 0xFE00 && cp <= 0xFE0F);

const TWIN = [ // free fonts with the same letter widths, or the closest shape
  [/arial|helvet|liberationsans|nimbussans|^swiss/, 'arimo'], [/times|liberationserif|nimbusroman|termes/, 'tinos'], [/couriernew|courier|liberationmono|nimbusmono/, 'cousine'], [/calibri/, 'carlito'], [/cambria/, 'caladea'], [/georgia/, 'gelasio'],
  [/garamond/, 'eb-garamond'], [/bookantiqua|palatino/, 'domine'], [/segoeui/, 'open-sans'], [/verdana|tahoma/, 'noto-sans'], [/trebuchet/, 'fira-sans'], [/futura|centurygothic|avenir/, 'jost'], [/gillsans/, 'lato'], [/consolas/, 'inconsolata'], [/comicsans/, 'comic-neue'], [/impact/, 'anton'], [/franklingothic/, 'libre-franklin'], [/baskerville/, 'libre-baskerville'], [/bodoni/, 'bodoni-moda'], [/^cmr|^cmb|^cmti|latinmodern|^lmroman|^sfr/, 'stix-two-text'], [/myriad/, 'pt-sans'], [/minion/, 'crimson-pro'],
];
export function prettyName(raw) {
  let n = raw.replace(/^[A-Z]{6}\+/, '').replace(/[,\-_ ]?(Bold|Italic|Oblique|Regular|Roman|Medium|SemiBold|Light|Book|BoldMT|ItalicMT)+(MT)?$/gi, '').replace(/(PS)?MT$|PS$/, '').replace(/[-,_]+$/, '');
  return n.replace(/([a-z])([A-Z])/g, '$1 $2') || raw;
}
export function ownFamily(name, cat) { // fonts written here keep their file name, often cut short: lora-latin-700-normal, noto-sans-devanagari-dev
  let id = /^[a-z0-9]+(-[a-z0-9]+)+$/.test(name || '') ? name : ''; while (id && !cat[id]) id = id.slice(0, Math.max(0, id.lastIndexOf('-'))); return id;
}
const flat = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

class LoadedFont {
  constructor(mu, key, bytes, name, sub = 0) {
    this.key = key; this.bytes = bytes; this.sub = sub; this.mu = new mu.Font(name, bytes, sub);
    this.face = new hb.Face(new hb.Blob(bytes), sub); this.hb = new hb.Font(this.face); this.upem = this.face.upem; this.cov = new Map();
  }
  gid(cp) { let g = this.cov.get(cp); if (g === undefined) { g = this.hb.nominalGlyph(cp) || 0; this.cov.set(cp, g); } return g; }
  has(cp) { return this.gid(cp) > 0; }
  back() { if (!this.rev) { this.rev = new Map(); for (const cp of this.face.collectUnicodes()) { const g = this.gid(cp); if (g && !this.rev.has(g)) this.rev.set(g, cp); } } return this.rev; }
  shape(text, rtl) {
    const b = new hb.Buffer(); b.addText(text); b.guessSegmentProperties(); if (rtl != null) b.setDirection(rtl ? hb.Direction.RTL : hb.Direction.LTR);
    hb.shape(this.hb, b);
    const inf = b.getGlyphInfos(), pos = b.getGlyphPositions(), u = this.upem;
    const starts = [...new Set(inf.map(i => i.cluster))].sort((a, c) => a - c), end = new Map(starts.map((s, i) => [s, starts[i + 1] ?? text.length])), used = new Set();
    return inf.map((g, i) => {
      const ctext = text.slice(g.cluster, end.get(g.cluster)); let txt = ''; if (!used.has(g.cluster)) { used.add(g.cluster); txt = ctext; }
      if (isComplex(text.codePointAt(g.cluster) || 0)) { const cp = this.back().get(g.codepoint); if (cp) txt = String.fromCodePoint(cp); }
      return { gid: g.codepoint, adv: pos[i].xAdvance / u, def: this.hb.glyphHAdvance(g.codepoint) / u, dx: pos[i].xOffset / u, dy: pos[i].yOffset / u, text: txt, cluster: g.cluster, ctext, space: text[g.cluster] === ' ' };
    });
  }
}

export class FontBook {
  constructor(mu, ask) { this.mu = mu; this.ask = ask; this.loaded = new Map(); this.sync = new Map(); this.local = new Map(); this.bad = new Set(); this.reset(); }
  reset() { this.orig = new Map(); this.bad.clear(); }
  fontsChanged() { this.local.clear(); }
  async catalog() { return this.cat ||= await fetch(new URL('../data/fonts.json', import.meta.url)).then(r => r.json()); }

  /* fonts already inside the PDF */
  keyOf(f) { return 'o:' + f.getName() + '#' + f.pointer; }
  noteOriginal(f, gid, u) {
    const k = this.keyOf(f); let o = this.orig.get(k);
    if (!o) this.orig.set(k, o = { key: k, mu: f, original: true, subset: /^[A-Z]{6}\+/.test(f.getName()), map: new Map(), name: f.getName() });
    if (u > 0 && !o.map.has(u)) o.map.set(u, gid);
  }
  origGid(o, cp) { const g = o.map.get(cp); if (g !== undefined) return g; return o.subset ? 0 : o.mu.encodeCharacter(cp); }
  describe(f) {
    const raw = f.getName(), key = this.keyOf(f);
    return { font: key, name: prettyName(raw), bold: f.isBold() || /bold|black|heavy|semibold/i.test(raw), italic: f.isItalic() || /italic|oblique/i.test(raw), serif: f.isSerif(), mono: f.isMono() };
  }

  /* fonts from the site, the font service, this computer or an upload */
  async fetchFont(key, url) {
    if (!this.loaded.has(key)) this.loaded.set(key, (async () => {
      const r = await fetch(url).catch(() => null); if (!r || !r.ok) return null;
      return new LoadedFont(this.mu, key, new Uint8Array(await r.arrayBuffer()), key.replace(/[^\w-]/g, '_'));
    })().then(f => { if (!f) this.loaded.delete(key); return f; }, () => null));
    return this.loaded.get(key);
  }
  async family(id, st, cp) {
    if (BUNDLED.has(id)) { const w = st.bold ? 700 : 400, s = st.italic ? 'italic' : 'normal'; const f = await this.fetchFont(`${id}-${w}-${s}`, new URL(`../fonts/${id}-${w}-${s}.ttf`, import.meta.url)); return f?.has(cp) ? f : null; }
    const c = (await this.catalog())[id]; if (!c) return null;
    const subs = c[1].split(' '), ws = c[2].split(' ').map(Number), want = st.weight || (st.bold ? 700 : 400), w = ws.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a), s = st.italic && c[3] ? 'italic' : 'normal';
    const name = scriptOf(cp)[2], pick = [name, 'latin', 'latin-ext', ...(name === 'symbols' ? ['symbols2'] : []), ...(name === 'chinese-simplified' ? ['chinese-traditional', 'chinese-hongkong', 'japanese', 'korean'] : [])].filter((x, i, a) => subs.includes(x) && a.indexOf(x) === i);
    if (!pick.length) pick.push(subs[0]);
    for (const sub of pick) { const f = await this.fetchFont(`${id}-${sub}-${w}-${s}`, `${CDN}${id}@latest/${sub}-${w}-${s}.ttf`); if (f?.has(cp)) return f; }
    return null;
  }
  async device(name, st) { // installed or uploaded font, by name
    const k = `${flat(name)}|${+!!st.bold}|${+!!st.italic}`;
    if (!this.local.has(k)) this.local.set(k, (async () => { const r = await this.ask('localFont', [name, !!st.bold, !!st.italic]); if (!r) return null; try { return new LoadedFont(this.mu, 'd:' + r.key, new Uint8Array(r.bytes), r.key.replace(/[^\w-]/g, '_'), r.index || 0); } catch { return null; } })());
    return this.local.get(k);
  }
  async twin(st) {
    const n = flat(st.name || ''), hit = TWIN.find(t => t[0].test(n)); if (hit) return hit[1];
    const cat = await this.catalog(); this.byName ||= new Map(Object.entries(cat).map(([id, c]) => [flat(c[0]), id]));
    return ownFamily(st.name, cat) || this.byName.get(n) || (st.mono ? 'cousine' : st.serif ? 'tinos' : 'arimo');
  }

  // fonts to try for a style, best first; each is a function so nothing loads before it is needed
  tries(st) {
    const out = [];
    if (st.font && this.orig.has(st.font) && !this.bad.has(st.font)) out.push(async cp => { const o = this.orig.get(st.font); return isComplex(cp) ? null : this.origGid(o, cp) ? o : null; });
    const dev = st.device || st.name;
    if (dev) out.push(async cp => { const f = await this.device(dev, st); return f && !this.bad.has(f.key) && f.has(cp) ? f : null; });
    if (st.family) out.push(cp => this.family(st.family, st, cp));
    if (!st.family) out.push(async cp => this.family(await this.twin(st), st, cp));
    out.push(cp => scriptOf(cp)[2] === 'arabic' ? this.family('ibm-plex-sans-arabic', st, cp) : null, // whole letters, so copied text has no stray gaps
      cp => this.family(scriptOf(cp)[3], st, cp), cp => this.family('arimo', st, cp), cp => this.family('noto-sans-symbols-2', st, cp), cp => this.family('noto-sans-symbols', st, cp), cp => this.family('noto-emoji', st, cp));
    return out;
  }
  async assign(st, cps) { // one font for a whole word where possible, so a word never mixes shapes
    const tries = this.tries(st), need = cps.filter(c => c > 32 && c !== 0xA0 && !mark(c)), base = need.length ? need : [];
    const canDraw = async (t, cp) => { try { const f = await t(cp); return f && !this.bad.has(f.key) ? f : null; } catch { return null; } };
    if (!base.length) { for (const t of tries) { const f = await canDraw(t, 32); if (f) return cps.map(() => f); } return cps.map(() => null); }
    for (const t of tries) { const got = []; for (const c of base) { const f = await canDraw(t, c); if (!f) break; got.push(f); } if (got.length === base.length && got.every(f => f === got[0])) return cps.map(() => got[0]); }
    const out = []; let last = null;
    for (const c of cps) { if ((c <= 32 || mark(c)) && last) { out.push(last); continue; } let f = null; for (const t of tries) if ((f = await canDraw(t, c))) break; out.push(last = f || last); }
    return out;
  }

  async shapeLine(runs) {
    const ch = []; // {cp, st, k, font, dir}
    for (const r of runs) {
      const cps = [...r.t].map(c => c.codePointAt(0)); let i = 0;
      while (i < cps.length) { let j = i + 1; while (j < cps.length && !(cps[j - 1] <= 32 && cps[j] > 32)) j++; const w = cps.slice(i, j), f = await this.assign(r.st, w); w.forEach((cp, q) => ch.push({ cp, st: r.st, k: r.k, font: f[q] })); i = j; }
    }
    const base = ch.map(c => strong(c.cp)).find(Boolean) || 'L'; let prev = base;
    ch.forEach((c, i) => { let d = strong(c.cp); if (mark(c.cp)) d = prev; if (!d) { let nx = base; for (let j = i + 1; j < ch.length; j++) { const e = strong(ch[j].cp); if (e) { nx = e; break; } } d = prev === nx ? prev : base; } c.dir = prev = d; });
    let segs = [];
    for (const c of ch) { const l = segs.at(-1), cx = isComplex(c.cp) || (l?.cx && (c.cp <= 32 || mark(c.cp))); if (l && l.font === c.font && l.k === c.k && l.dir === c.dir) { l.t += String.fromCodePoint(c.cp); l.cx ||= cx; } else segs.push({ ...c, t: String.fromCodePoint(c.cp), cx }); }
    if (base === 'R') segs.reverse();
    const other = base === 'R' ? 'L' : 'R'; for (let i = 0; i < segs.length; i++) if (segs[i].dir === other) { let j = i; while (j < segs.length && segs[j].dir === other) j++; segs = [...segs.slice(0, i), ...segs.slice(i, j).reverse(), ...segs.slice(j)]; i = j; }
    return segs.map(s => {
      const f = s.font; let glyphs;
      if (!f) glyphs = [...s.t].map(() => ({ gid: -1, adv: .25, def: 0, dx: 0, dy: 0, text: '', space: true }));
      else if (f.original) glyphs = [...s.t].map(c => { const g = this.origGid(f, c.codePointAt(0)); if (!g) return { gid: -1, adv: .25, def: 0, dx: 0, dy: 0, text: '', space: c === ' ' }; const a = f.mu.advanceGlyph(g); return { gid: g, adv: a, def: a, dx: 0, dy: 0, text: c, space: c === ' ' }; });
      else glyphs = f.shape(s.t, s.dir === 'R');
      return { font: f, size: s.st.size, color: s.st.color || [0], underline: s.st.underline, strike: s.st.strike, glyphs, actual: s.cx, rtl: s.dir === 'R', get width() { return this.glyphs.reduce((a, g) => a + g.adv, 0) * this.size; } };
    });
  }
  async measure(runs) { return (await this.shapeLine(runs)).reduce((a, r) => a + r.width, 0); }
  async forGlyph(g) { // re-draw one existing glyph
    const k = this.keyOf(g.f), o = this.orig.get(k); if (o && !this.bad.has(k)) return { font: o, g: {} };
    if (!(g.u > 32)) return null;
    const [f] = await this.assign(this.describe(g.f), [g.u]); return f ? { font: f, g: { gid: f.original ? this.origGid(f, g.u) : f.gid(g.u) } } : null;
  }

  /* synchronous lookup for MuPDF's own layout engine */
  syncFont(name, script, bold, italic) {
    let url, key; const w = bold ? 700 : 400, s = italic ? 'italic' : 'normal';
    if (script) {
      const alias = { TC: ['noto-sans-tc', 'chinese-traditional'], SC: ['noto-sans-sc', 'chinese-simplified'], JP: ['noto-sans-jp', 'japanese'], KR: ['noto-sans-kr', 'korean'], Han: ['noto-sans-sc', 'chinese-simplified'], Hiragana: ['noto-sans-jp', 'japanese'], Katakana: ['noto-sans-jp', 'japanese'], Hangul: ['noto-sans-kr', 'korean'] }[script];
      const id = alias?.[0] || SCRIPTS.find(x => x[2] === script.toLowerCase() && x[3].startsWith('noto'))?.[3]; if (!id) return null;
      key = `${id}-${w}`; url = `${CDN}${id}@latest/${alias?.[1] || script.toLowerCase()}-${w}-normal.ttf`;
    } else {
      const n = flat(name || ''), id = { serif: 'tinos', sansserif: 'arimo', monospace: 'cousine' }[n] || (BUNDLED.has(n) ? n : TWIN.find(t => t[0].test(n))?.[1]); if (!BUNDLED.has(id)) return null;
      key = `${id}-${w}-${s}`; url = new URL(`../fonts/${key}.ttf`, import.meta.url);
    }
    if (!this.sync.has(key)) { const x = new XMLHttpRequest(); x.open('GET', url, false); x.responseType = 'arraybuffer'; try { x.send(); } catch {} this.sync.set(key, x.status === 200 ? new this.mu.Font(key, new Uint8Array(x.response)) : null); }
    return this.sync.get(key);
  }
}
