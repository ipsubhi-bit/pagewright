// PDF engine: owns the document. Everything that reads or changes the PDF happens here, off the UI thread.
import * as mu from '../vendor/mupdf.js';
import { FontBook, isComplex } from './shaping.js';

const RGB = mu.ColorSpace.DeviceRGB;
let doc = null, userPw = null, ownerPw = null, perms = -4, encrypted = false, readOnly = false, dirty = false;
let cache = new Map();            // page index -> {page, text, glyphs}
let embeds = new Map();           // font key -> {ref, mode, uni, marker, fd}
let seq = 1; const run = Date.now().toString(36); // names in the PDF carry this, or they would replace fonts and pictures from an earlier session
const unis = new Map();           // marker -> {glyph: text} of a font written here, kept whole across edits

const send = (m, t) => self.postMessage(m, t || []);
const waiting = new Map();
const askMain = (fn, args) => new Promise((res, rej) => { const id = 'w' + seq++; waiting.set(id, { res, rej }); send({ ask: fn, id, args }); });
const book = new FontBook(mu, askMain);
mu.setLog({ error() {}, warning() {} });

// MuPDF asks for fonts while laying out converted documents or drawing non-embedded text.
mu.installLoadFontFunction((name, script, bold, italic) => {
  try { return book.syncFont(name === 'undefined' ? null : name, script === 'undefined' ? null : script, !!bold, !!italic); } catch { return null; }
});

// MuPDF shares one live page per page number, so pages are let go after each change to be read afresh.
const held = new Set();
function loadPage(n) { const p = doc.loadPage(n); held.add(p); return p; }
function release() { cache.clear(); for (const p of held) try { p.destroy(); } catch {} held.clear(); }
const bytesOf = b => (b.asUint8Array ? b.asUint8Array() : b).slice();
const P = n => {
  let c = cache.get(n);
  if (!c) { if (cache.size > 40) release(); c = { page: loadPage(n) }; cache.set(n, c); }
  return c;
};
const pageAt = n => P(n).page;
const num = v => (Math.round(v * 1000) / 1000).toString();
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function guard() { if (!doc) throw new Error('No document is open.'); if (readOnly) throw new Error('This PDF is protected against changes. Unlock it with the owner password from the Protect tab.'); }
function op(name, fn) {
  guard(); doc.beginOperation(name);
  try { const r = fn(); doc.endOperation(); dirty = true; const at = place(); groups = groups.filter(g => g[1] < at); return r; }
  catch (e) { try { doc.abandonOperation(); } catch {} throw e; }
  finally { release(); }
}
// Several operations that the person sees as one step, such as Replace all, undo and redo together.
let groups = [];
const place = () => doc.getJournal().position;
async function grouped(fn) {
  const from = place(); groups = groups.filter(g => g[1] <= from);
  try { const r = await fn(); if (place() - from > 1) groups.push([from, place()]); return r; }
  catch (e) { while (place() > from && doc.canUndo()) doc.undo(); release(); throw e; }
}
const state = () => ({ count: doc.countPages(), canUndo: doc.canUndo(), canRedo: doc.canRedo(), dirty, readOnly, encrypted });

/* ---------- opening and converting ---------- */
function toPDF(bytes, magic) {
  const src = mu.Document.openDocument(bytes, magic);
  if (src.isPDF()) return bytes;
  if (/^image\/|\.(png|jpe?g|gif|bmp|tiff?|jp2|j2k|jpx|jxr|psd|pn[gm]|pgm|ppm|pam|jb2|jbig2)$/i.test(magic)) {
    const out = new mu.PDFDocument(), n = src.countPages();
    for (let i = 0; i < n; i++) {
      const [x0, y0, x1, y1] = src.loadPage(i).getBounds(); let w = x1 - x0, h = y1 - y0;
      if (n === 1) {
        const img = new mu.Image(bytes); const k = Math.min(1, 1190 / Math.max(w, h)); w *= k; h *= k;
        const ref = out.addImage(img);
        out.insertPage(-1, out.addPage([0, 0, w, h], 0, { XObject: { Im0: ref } }, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
      } else {
        const pix = src.loadPage(i).toPixmap(mu.Matrix.identity, RGB, false);
        out.insertPage(-1, out.addPage([0, 0, w, h], 0, { XObject: { Im0: out.addImage(new mu.Image(pix)) } }, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
      }
    }
    return bytesOf(out.saveToBuffer('compress=yes'));
  }
  src.layout(595, 842, 11);
  const buf = new mu.Buffer(), w = new mu.DocumentWriter(buf, 'pdf', 'compress');
  for (let i = 0, n = src.countPages(); i < n; i++) {
    const pg = src.loadPage(i), b = pg.getBounds(), dev = w.beginPage(b);
    pg.run(dev, mu.Matrix.identity); w.endPage();
  }
  w.close();
  const d = new mu.PDFDocument(bytesOf(buf));
  try { d.subsetFonts(); } catch {}
  return bytesOf(d.saveToBuffer('garbage=3,compress=yes,compress-fonts=yes'));
}

function openPDF(bytes, pw) {
  const d = new mu.PDFDocument(bytes);
  let level = 0; const needed = d.needsPassword(), enc = needed || !/^None$/i.test(d.getMetaData('encryption') || 'None');
  if (needed) { level = pw ? d.authenticatePassword(pw) : 0; if (!level) return { needPassword: true, wrong: !!pw }; }
  else if (pw) level = d.authenticatePassword(pw);
  return { d, enc, level, needed, ro: enc && !(level & 4) && !d.hasPermission('edit') };
}

/* ---------- reading page text and glyphs ---------- */
function glyphsOf(n) {
  const c = P(n); if (c.glyphs) return c.glyphs;
  const out = [];
  const grab = (t, ctm, cs, color, alpha) => t.walk({ showGlyph(f, trm, gid, u) {
    if (gid < 0) return; book.noteOriginal(f, gid, u);
    const m = mu.Matrix.concat(trm, ctm);
    out.push({ f, gid, u, m, color: color ? Array.from(color) : [0], alpha });
  } });
  const dev = new mu.Device({ fillText: (t, m, cs, c2, a) => grab(t, m, cs, c2, a), strokeText: (t, s, m, cs, c2, a) => grab(t, m, cs, c2, a), clipText: (t, m) => grab(t, m, null, [0], 1), ignoreText: (t, m) => grab(t, m, null, [0], 0) });
  c.page.runPageContents(dev, mu.Matrix.identity); dev.close();
  return c.glyphs = out;
}

const toRGB = c => !c || !c.length ? [0, 0, 0] : c.length === 1 ? [c[0], c[0], c[0]] : c.length === 3 ? [...c] : [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3]));

// Where the lines of each paragraph written here are, as [a, b, ...bases]. Changed lines go to the end of the page, so
// MuPDF reads them as separate blocks. Kept on the page itself, so it follows saving, undo and moving pages.
// shortcut: positions are as displayed, so rotating or cropping the page loses the link; store PDF coordinates if that matters
const LAID = 'PagewrightLines';
const laidOn = page => { const out = [], v = page.get(LAID); if (v.isArray()) v.forEach(g => { const q = []; if (g.isArray()) g.forEach(x => q.push(x.asNumber())); if (q.length > 3) out.push(q); }); return out; };
const graft = (to, from, i) => { const l = laidOn(from.findPage(i)); doc.graftPage(to, from, i); if (l.length) doc.findPage(to).put(LAID, l); }; // graftPage leaves out keys it doesn't know
const isIn = ([a, b, ...bases], l) => l.a > a - 2 && l.a < b && bases.some(y => Math.abs(y - l.base) < .1);

function textOf(n) {
  const c = P(n); if (c.text) return c.text;
  glyphsOf(n);
  const st = c.page.toStructuredText('preserve-whitespace,preserve-images,vectors');
  const raw = [], images = [], rules = []; let bid = -1, L = null;
  st.walk({
    onImageBlock(bbox, m, image) { images.push({ bbox: Array.from(bbox), m: Array.from(m), image }); },
    onVector(b, f) { if (b[3] - b[1] < 4 && b[2] - b[0] > 3) rules.push(b); },
    beginTextBlock() { bid++; },
    beginLine(b, wmode, d) { L = { bid, wmode, dir: [d[0], d[1]], ch: [] }; raw.push(L); },
    onChar(ch, o, f, size, q, color) {
      if (L.ch.at(-1)?.c === ch && /\p{M}/u.test(ch)) return; // some writers list a combining mark twice
      const [ux, uy] = L.dir, adv = Math.max((q[2] - q[0]) * ux + (q[3] - q[1]) * uy, (q[6] - q[4]) * ux + (q[7] - q[5]) * uy);
      L.ch.push({ c: ch, x: o[0], y: o[1], w: Math.abs(adv), qx: q[0] * ux + q[1] * uy, f, size, color: toRGB(color), q: Array.from(q) });
    }
  });
  // split lines at wide gaps, so that table cells and columns are separate boxes
  const segs = [];
  for (const l of raw) {
    let cur = [], parts = [cur];
    for (const ch of l.ch) {
      if (ch.c === ' ' && ch.w > ch.size * 1.15) { cur = []; parts.push(cur); continue; }
      cur.push(ch);
    }
    parts = parts.map(p => { while (p.length && p[0].c.trim() === '') p.shift(); while (p.length && p.at(-1).c.trim() === '') p.pop(); return p; }).filter(p => p.length);
    for (const p of parts) segs.push({ bid: l.bid, dir: l.dir, wmode: l.wmode, split: parts.length > 1, ch: p });
  }
  const styles = [], sidx = new Map();
  const styleOf = (ch, u, s) => {
    const key = book.keyOf(ch.f), k = [key, num(ch.size), ch.color.map(num), u, s].join('|');
    if (!sidx.has(k)) { sidx.set(k, styles.length); styles.push({ ...book.describe(ch.f), size: +ch.size.toFixed(2), color: ch.color, underline: u, strike: s }); }
    return sidx.get(k);
  };
  const lines = segs.map(s => {
    const [ux, uy] = s.dir, f = s.ch[0], along = p => p.x * ux + p.y * uy;
    let a = Infinity, b = -Infinity, sz = 0;
    for (const ch of s.ch) { const p = Math.min(along(ch), ch.qx); a = Math.min(a, p); b = Math.max(b, p + ch.w); sz = Math.max(sz, ch.size); }
    const base = -f.x * uy + f.y * ux;       // distance across the writing direction
    const horizontal = ux > 0.999;
    const under = (ch, lo, hi) => horizontal && rules.some(r => { const y = (r[1] + r[3]) / 2 - ch.y; return y > lo * ch.size && y < hi * ch.size && r[0] <= ch.x + ch.w * .6 && r[2] >= ch.x + ch.w * .4 && r[0] > a - 2 && r[2] < b + 2; });
    const runs = [];
    for (const ch of s.ch) {
      const st2 = styleOf(ch, under(ch, 0.02, 0.28), under(ch, -0.42, -0.15));
      if (runs.length && runs.at(-1).s === st2) runs.at(-1).t += ch.c; else runs.push({ t: ch.c, s: st2 });
    }
    return { ...s, a, b, base, size: sz, runs };
  });
  const laid = laidOn(doc.findPage(n)), together = (p, l) => laid.some(g => isIn(g, p) && isIn(g, l));
  for (const g of laid) { // back into reading order
    const own = lines.filter(l => !l.split && !l.wmode && isIn(g, l)); if (own.length < 2) continue;
    const at = lines.indexOf(own[0]), rest = lines.filter(l => !own.includes(l));
    lines.splice(0, lines.length, ...rest.slice(0, at), ...own.sort((p, q) => p.base - q.base), ...rest.slice(at));
  }
  const blocks = [];
  for (const l of lines) {
    let host = null;
    if (!l.split && !l.wmode) for (let i = blocks.length - 1; i >= 0; i--) {
      const B = blocks[i], p = B.lines.at(-1);
      if (p.split || ((p.bid !== l.bid || i <= blocks.length - 6) && !together(p, l)) || Math.abs(p.dir[0] - l.dir[0]) + Math.abs(p.dir[1] - l.dir[1]) > .01) continue;
      const gap = l.base - p.base, big = Math.max(l.size, p.size);
      if (gap < .6 * big || gap > 2.1 * big || Math.abs(l.size - p.size) > .2 * big) continue;
      if (B.lines.length > 1 && gap > 1.35 * (p.base - B.lines.at(-2).base)) continue;
      if (Math.min(l.b, p.b) - Math.max(l.a, p.a) <= 0) continue;
      host = B; break;
    }
    if (host) host.lines.push(l); else blocks.push({ dir: l.dir, vertical: !!l.wmode, lines: [l] });
  }
  blocks.forEach((B, id) => {
    B.id = id; B.a = Math.min(...B.lines.map(l => l.a)); B.b = Math.max(...B.lines.map(l => l.b));
    const n2 = B.lines.length, w = B.b - B.a, tol = Math.max(1.5, w * .012);
    B.leading = n2 > 1 ? (B.lines[n2 - 1].base - B.lines[0].base) / (n2 - 1) : B.lines[0].size * 1.2;
    const rest = B.lines.slice(1), full = B.lines.slice(0, -1);
    const L0 = rest.every(l => l.a - B.a < tol), R0 = full.every(l => B.b - l.b < tol), Rall = B.lines.every(l => B.b - l.b < tol);
    const ctr = B.lines.every(l => Math.abs((l.a + l.b) / 2 - (B.a + B.b) / 2) < tol);
    B.align = n2 < 2 ? 'left' : L0 && R0 && n2 > 2 ? 'justify' : L0 ? 'left' : ctr ? 'center' : Rall ? 'right' : 'left';
    B.lines.forEach((l, i) => { // does this line end its paragraph?
      const nx = B.lines[i + 1]; if (!nx) { l.hard = true; return; }
      const sp = nx.ch.findIndex(c2 => c2.c === ' '), e = sp < 0 ? nx.b : nx.ch[sp - 1 < 0 ? 0 : sp - 1].qx + nx.ch[Math.max(0, sp - 1)].w;
      l.hard = B.align === 'center' || l.b + l.size * .25 + (e - nx.a) < B.b - .5;
    });
  });
  return c.text = { blocks, images, styles };
}

const plainText = t => ({
  styles: t.styles,
  images: t.images.map((im, i) => ({ id: i, bbox: im.bbox, m: im.m, w: im.image.getWidth(), h: im.image.getHeight() })),
  blocks: t.blocks.map(B => {
    const ys = B.lines.flatMap(l => l.ch.flatMap(c => [c.q[1], c.q[3], c.q[5], c.q[7]])), xs = B.lines.flatMap(l => l.ch.flatMap(c => [c.q[0], c.q[2], c.q[4], c.q[6]]));
    return { id: B.id, dir: B.dir, vertical: B.vertical, a: B.a, b: B.b, leading: B.leading, align: B.align, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      lines: B.lines.map(l => ({ a: l.a, b: l.b, base: l.base, size: l.size, hard: l.hard, runs: l.runs })) };
  })
});

/* ---------- writing page content ---------- */
function resources(page) {
  const o = page.getObject(); let r = o.getInheritable('Resources');
  if (!r || r.isNull() || !r.isDictionary()) { r = doc.newDictionary(); o.put('Resources', r); r = o.get('Resources'); }
  return r;
}
function subdict(r, k) { let d = r.get(k); if (d.isNull() || !d.isDictionary()) { r.put(k, doc.newDictionary()); d = r.get(k); } return d; }

function addContent(page, str, behind) {
  const o = page.getObject(); let c = o.get('Contents'); const arr = doc.newArray();
  const mk = s => doc.addStream(s, {});
  const old = []; if (c.isArray()) c.forEach(v => old.push(v)); else if (!c.isNull()) old.push(c);
  const [sx, , , sy] = [1, 0, 0, 1], inv = mu.Matrix.invert(page.getTransform());
  const mine = mk(`q ${inv.map(num).join(' ')} cm\n${str}\nQ\n`);
  if (behind) arr.push(mine);
  arr.push(mk('q\n')); old.forEach(v => arr.push(v)); arr.push(mk('\nQ\n'));
  if (!behind) arr.push(mine);
  o.put('Contents', arr);
}

/* After an undo MuPDF still remembers fonts whose objects are gone. A few extra bytes at the
   end of the font file make it a new font to MuPDF without changing how it draws. */
function renewed(font) {
  if (!font.bytes) { const tmp = new mu.PDFDocument(), d = tmp.addFont(font.mu).get('DescendantFonts', 0, 'FontDescriptor'), f = ['FontFile2', 'FontFile3', 'FontFile'].map(k => d.get(k)).find(x => x.isStream()); font.bytes = bytesOf(f.readStream()); }
  const n = 4 + 4 * (seq++ % 4000), b = new Uint8Array(font.bytes.length + n); b.set(font.bytes); b[b.length - 1] = seq & 255; b[b.length - 2] = seq >> 8 & 255;
  return font.mu = new mu.Font(font.mu.getName(), b, font.sub || 0);
}
function embed(font) {
  let e = embeds.get(font.key);
  if (e) { try { if (e.ref.isDictionary() && e.ref.get('PWFont').asString() === e.marker) return e; } catch {} }
  let ref, mode = 'cid';
  try { ref = doc.addFont(font.mu); if (!ref.isDictionary()) ref = doc.addFont(renewed(font)); } catch { throw new FontMismatch(font.key); }
  if (!ref.isDictionary()) throw new FontMismatch(font.key);
  const old = ref.get('PWFont'), known = old.isString() && unis.has(old.asString()), marker = known ? old.asString() : 'f' + run + '_' + seq++; // MuPDF hands back the same object when a font is added twice
  if (!known) { ref.put('PWFont', doc.newString(marker)); unis.set(marker, e?.uni || new Map()); }
  e = { ref, mode, marker, uni: unis.get(marker), name: 'PW' + marker, mu: font.mu };
  embeds.set(font.key, e); return e;
}
function writeToUnicode(e) {
  if (e.mode !== 'cid' || !e.uni.size) return;
  const hex = s => [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  const list = [...e.uni].filter(([, s]) => s).map(([g, s]) => `<${g.toString(16).padStart(4, '0')}> <${hex(s)}>`), parts = [];
  for (let i = 0; i < list.length; i += 100) { const p = list.slice(i, i + 100); parts.push(`${p.length} beginbfchar\n${p.join('\n')}\nendbfchar`); }
  e.ref.put('ToUnicode', doc.addStream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${parts.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`, {}));
}

const actual = s => `/Span <</ActualText <FEFF${[...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>>> BDC`;

// Collects drawing commands for a page in page space (y down), then writes them in one go.
class Painter {
  constructor(page) { this.page = page; this.res = resources(page); this.s = []; this.used = new Set(); this.expect = []; this.gs = 0; }
  fontName(font) { const e = embed(font); subdict(this.res, 'Font').put(e.name, e.ref); this.used.add(e); return e; }
  color(c, op2 = '') { const k = c.length === 1 ? 'g' : c.length === 4 ? 'k' : 'rg'; return c.map(num).join(' ') + ' ' + (op2 ? k.toUpperCase() : k); }
  opacity(a) { if (a >= 1) return ''; const nm = 'PWgs' + Math.round(a * 100); subdict(this.res, 'ExtGState').put(nm, { Type: 'ExtGState', ca: a, CA: a }); return `/${nm} gs `; }
  code(e, g) { return e.mode === 'simple' ? (g.code ?? 32).toString(16).padStart(2, '0') : g.gid.toString(16).padStart(4, '0'); }
  // run: {font,size,color,glyphs:[{gid,adv,def,dx,dy,text}], underline, strike}; x,y = baseline start; dir = writing direction
  run(r, x, y, dir = [1, 0], extra = '') {
    const [c, s] = dir, sz = r.size, tz = /([\d.]+) Tz/.exec(extra), hz = tz ? tz[1] / 100 : 1; let w = 0;
    if (r.glyphs.length && r.font) {
      const e = this.fontName(r.font); let tj = '', rise = 0, out = '';
      let open = null; const flush = () => { if (tj) out += `[${tj}] TJ `; tj = ''; };
      for (const [gi, g] of r.glyphs.entries()) {
        if (r.actual && g.cluster !== open) { // keep the typed characters behind re-ordered or joined shapes
          flush(); if (open !== null) out += 'EMC '; open = null;
          if (g.ctext && isComplex(g.ctext.codePointAt(0)) && (!r.rtl || r.glyphs[gi + 1]?.cluster === g.cluster)) { out += actual(g.ctext) + ' '; open = g.cluster; }
        }
        if (g.gid < 0) { w += g.adv; tj += `${num(-g.adv * 1000)} `; continue; }
        if (g.dy !== rise) { flush(); out += `${num(g.dy * sz)} Ts `; rise = g.dy; }
        if (g.dx) tj += `${num(-g.dx * 1000)} `;
        tj += `<${this.code(e, g)}> `;
        const fix = g.def + g.dx - g.adv; if (Math.abs(fix) > 1e-4) tj += `${num(fix * 1000)} `;
        if (e.mode === 'cid' && !(e.uni.has(g.gid) && !g.text)) { if (!e.uni.get(g.gid)) e.uni.set(g.gid, g.text || ''); }
        this.expect.push({ key: r.font.key, gid: g.gid, x: x + c * (w + g.dx) * sz * hz, y: y + s * (w + g.dx) * sz * hz });
        w += g.adv;
      }
      flush(); if (open !== null) out += 'EMC ';
      this.s.push(`q ${extra}BT /${e.name} ${num(sz)} Tf ${this.color(r.color)} ${[c, s, s, -c, x, y].map(num).join(' ')} Tm ${out} ET Q`);
    } else for (const g of r.glyphs) w += g.adv;
    const W = w * sz, wide = W * hz;
    for (const [on, off] of [[r.underline, .11], [r.strike, -.29]]) if (on && W > 0)
      this.s.push(`q ${extra}${this.color(r.color)} ${[c, s, -s, c, x, y].map(num).join(' ')} cm 0 ${num((off - .025) * sz)} ${num(wide)} ${num(.055 * sz)} re f Q`);
    return W;
  }
  // re-emit an existing glyph exactly, moved and optionally scaled
  glyph(font, g, m, color) {
    const e = this.fontName(font), size = Math.hypot(m[2], m[3]) || 1;
    if (e.mode === 'cid' && g.u > 0 && !e.uni.get(g.gid)) e.uni.set(g.gid, String.fromCodePoint(g.u));
    this.expect.push({ key: font.key, gid: g.gid, x: m[4], y: m[5] });
    this.s.push(`BT /${e.name} 1 Tf ${this.color(color)} ${[m[0], m[1], m[2], m[3], m[4], m[5]].map(v => (Math.round(v * 1e5) / 1e5)).join(' ')} Tm <${this.code(e, g)}> Tj ET`);
  }
  span(text) { this.s.push(text ? actual(text) : 'EMC'); }
  image(image, m) { const nm = 'PWim' + run + '_' + seq++; subdict(this.res, 'XObject').put(nm, image instanceof mu.PDFObject ? image : doc.addImage(image)); const f = mu.Matrix.concat([1, 0, 0, -1, 0, 1], m); this.s.push(`q ${f.map(num).join(' ')} cm /${nm} Do Q`); }
  finish(behind) { if (!this.s.length) return; for (const e of this.used) writeToUnicode(e); addContent(this.page, this.s.join('\n'), behind); }
}

/* Make sure re-used embedded fonts still draw the glyphs we asked for. Some subset
   fonts number glyphs in a way that cannot be re-embedded; those fall back to a look-alike. */
class FontMismatch extends Error { constructor(key) { super('A font could not be re-used.'); this.key = key; } }
function verify(n, expect) {
  if (!expect.length) return; release();
  const seen = new Map(); for (const g of glyphsOf(n)) { const k = Math.round(g.m[4]) + ',' + Math.round(g.m[5]); (seen.get(k) || seen.set(k, new Set()).get(k)).add(g.gid); }
  for (const e of expect) {
    let ok = false; for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) if (seen.get((Math.round(e.x) + dx) + ',' + (Math.round(e.y) + dy))?.has(e.gid)) ok = true;
    if (!ok) throw new FontMismatch(e.key);
  }
}
async function withFonts(work) { // retry without any font that turned out not to be re-usable
  for (let i = 0; ; i++) try { return await work(true); }
  catch (e) { if (!(e instanceof FontMismatch) || i > 8 || book.bad.has(e.key)) throw e; book.bad.add(e.key); embeds.delete(e.key); }
}

function eraseText(page, lines) {
  for (const l of lines) {
    const horizontal = l.dir[0] > .999 && !l.wmode;
    const kill = (r, art) => { const a = page.createAnnotation('Redact'); a.setRect(r); a.applyRedaction(0, 0, art, 0); };
    if (horizontal) {
      const y = l.ch[0].y, deco = l.ch.some(c => l.runs.some(r => l.styles?.[r.s]?.underline || l.styles?.[r.s]?.strike));
      kill([l.a + .15, y - l.size * .34, l.b - .15, y - l.size * .12], 0);
      if (deco) { const a = page.createAnnotation('Redact'); a.setRect([l.a - 2, y - l.size * .45, l.b + 2, y + l.size * .3]); a.applyRedaction(0, 0, 1, 1); }
    } else {
      const a = page.createAnnotation('Redact');
      a.setQuadPoints(l.ch.filter(c => c.c.trim()).map(c => { const cx = (c.q[0] + c.q[6]) / 2, cy = (c.q[1] + c.q[7]) / 2, e = c.size * .06; return [cx - e, cy - e, cx + e, cy - e, cx - e, cy + e, cx + e, cy + e]; }));
      a.applyRedaction(0, 0, 0, 0);
    }
  }
}

/* ---------- paragraph layout ---------- */
const sameRuns = (a, b) => a.length === b.length && a.every((r, i) => r.t === b[i].t && r.k === b[i].k);
const textOfRuns = rs => rs.map(r => r.t).join('');
const cjk = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
const mergeRuns = rs => rs.reduce((o, r) => { if (!r.t) return o; const l = o.at(-1); if (l && l.k === r.k) l.t += r.t; else o.push({ ...r }); return o; }, []);

function tokens(runs) { // words with their trailing spaces, keeping styles
  const out = []; let cur = [], ended = false;
  for (const r of runs) for (const ch of r.t) {
    const sp = ch === ' ' || ch === '\t';
    if ((ended && !sp) || (cur.length && cjk.test(ch) && !sp)) { out.push(cur); cur = []; ended = false; }
    if (cur.length && cur.at(-1).k === r.k) cur.at(-1).t += ch; else cur.push({ ...r, t: ch });
    if (sp) ended = true;
  }
  if (cur.length) out.push(cur); return out;
}
const trimEnd = rs => { const o = rs.map(r => ({ ...r })); while (o.length) { o.at(-1).t = o.at(-1).t.replace(/[ \t]+$/, ''); if (o.at(-1).t) break; o.pop(); } return o; };
async function wrap(runs, width, firstWidth, useOrig) {
  const lines = []; let cur = [], w = 0, lim = firstWidth;
  for (const tk of tokens(runs)) {
    const full = await book.measure(tk, useOrig), bare = await book.measure(trimEnd(tk), useOrig);
    if (cur.length && w + bare > lim + .6) { lines.push(trimEnd(mergeRuns(cur))); cur = []; w = 0; lim = width; }
    cur.push(...tk); w += full;
  }
  lines.push(trimEnd(mergeRuns(cur))); return lines;
}

async function paintLine(p, runs, a, base, dir, opts, useOrig) { // a = start along the direction, base = across
  const vis = await book.shapeLine(runs, useOrig);
  let W = vis.reduce((t, r) => t + r.width, 0), x = a;
  if (opts.width != null) {
    if (opts.align === 'center') x += (opts.width - W) / 2; else if (opts.align === 'right') x += opts.width - W;
    else if (opts.align === 'justify' && !opts.last) {
      const sp = vis.flatMap(r => r.glyphs.filter(g => g.space).map(g => [g, r.size])), extra = opts.width - W;
      if (sp.length && extra > -2 && extra < opts.width * .3) for (const [g, sz] of sp) g.adv += extra / sp.length / sz;
    }
  }
  return { draw() { for (const r of vis) x += p.run(r, x * dir[0] - base * dir[1], x * dir[1] + base * dir[0], dir, opts.extra || ''); } };
}

const cleanRuns = (runs, styles) => mergeRuns(runs.map(r => { const st = typeof r.s === 'number' ? styles[r.s] : r.s; return { t: r.t.replace(/[\u00a0]/g, ' ').replace(/[\r\n\u200b\ufeff]/g, ''), st, k: JSON.stringify(st) }; }));

// ties each glyph of a complex-script line to the characters it stands for
function clusterSpans(ch, gs, ux, uy) {
  const at = p => p.x * ux + p.y * uy, words = []; let w = null;
  for (const c of ch) { if (!c.c.trim()) { w = null; continue; } if (!w) words.push(w = { t: '', a: at(c) }); w.t += c.c; w.a = Math.min(w.a, at(c)); }
  return gs.map(g => { const x = g.m[4] * ux + g.m[5] * uy; let hit = null; for (const q of words) if (x >= q.a - .5) hit = q; return g.u === 32 ? null : hit; });
}

async function boxLines(box) { const out = []; let prev = 14; for (const l of box.lines) { const runs = cleanRuns(l.runs, []), sz = Math.max(0, ...runs.map(r => r.st.size)) || prev; prev = sz; for (const [i, r, a] of (box.width ? await wrap(runs, box.width, box.width, true) : [runs]).map((r, i, a) => [i, r, a])) out.push({ runs: r, last: i === a.length - 1, sz, L: sz * 1.2 }); } return out; }

async function planBlock(n, id, edit, useOrig) {
  const T = textOf(n), B = T.blocks[id]; if (!B) throw new Error('That text is no longer on the page.');
  const orig = B.lines.map(l => cleanRuns(l.runs, T.styles)); B.lines.forEach(l => l.styles = T.styles);
  let lines = edit.lines ? edit.lines.map(l => ({ src: l.src, runs: cleanRuns(l.runs, T.styles), hard: l.hard })) : B.lines.map((l, i) => ({ src: i, runs: orig[i], hard: l.hard }));
  while (lines.length > 1 && !textOfRuns(lines.at(-1).runs).trim()) lines.pop();
  const width = edit.width || Math.max(B.b - B.a, 0), dx = edit.dx || 0, dy = edit.dy || 0, align = edit.align || B.align, leading = edit.leading || B.leading;
  const force = !!edit.width || (edit.align && edit.align !== B.align);
  const moved = dx || dy;
  if (edit.reflow && edit.lines || edit.width) {
    const first = edit.width ? 0 : lines.findIndex((l, i) => l.src !== i || !sameRuns(l.runs, orig[i] || []));
    if (first >= 0) {
      const out = lines.slice(0, first); let i = first;
      while (i < lines.length) {
        let runs = [], start = i;
        for (; i < lines.length; i++) {
          const l = lines[i]; const prev = textOfRuns(runs);
          if (prev && !/[\s\-\u00ad]$/.test(prev) && !cjk.test(prev.at(-1))) runs.push({ ...runs.at(-1), t: ' ' });
          runs.push(...l.runs); if (l.hard ?? true) { i++; break; }
        }
        const indent = start === 0 || start === first ? Math.max(0, (B.lines[out.length]?.a ?? B.a) - B.a) : 0;
        const wr = await wrap(mergeRuns(runs), width, align === 'left' || align === 'justify' ? width - indent : width, useOrig);
        wr.forEach((r, j) => out.push({ runs: r, hard: j === wr.length - 1, src: null, indent: j === 0 ? indent : 0 }));
      }
      lines = out;
    }
  }
  const slots = lines.map((l, k) => ({ base: edit.leading ? B.lines[0].base + k * leading : k < B.lines.length ? B.lines[k].base : B.lines.at(-1).base + (k - B.lines.length + 1) * leading }));
  const keep = new Set(), jobs = [];
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k], same = orig.findIndex((o, j) => (j === k || j === l.src) && sameRuns(o, l.runs));
    if (!force && same === k && !moved && !(edit.leading && k)) { // new line spacing moves every line but the first
      keep.add(k); continue; }
    jobs.push({ k, l, exact: !force && same >= 0 ? same : -1 });
  }
  return { B, T, lines, slots, keep, jobs, width, align, dx, dy };
}

async function paintBlock(p, plan, n, glyphs, useOrig) {
  const { B, lines, slots, jobs, width, align, dx, dy } = plan, [ux, uy] = B.dir, later = [];
  for (const j of jobs) {
    const base = slots[j.k].base;
    if (j.exact >= 0) {
      const o = B.lines[j.exact], db = base - o.base, mx = dx - db * uy, my = dy + db * ux;
      const gs = glyphs.filter(g => { const al = g.m[4] * ux + g.m[5] * uy, ac = -g.m[4] * uy + g.m[5] * ux; return Math.abs(ac - o.base) < o.size * .45 && al > o.a - o.size * .3 && al < o.b + .05; });
      const fonts = await Promise.all(gs.map(g => book.forGlyph(g, useOrig)));
      const deco = []; let pos = o.a; // underlines travel with the text
      o.ch.forEach(() => {}); let ci = 0;
      for (const r of o.runs) { const st = plan.T.styles[r.s], cs = o.ch.slice(ci, ci + [...r.t].length); ci += cs.length; if (cs.length && (st.underline || st.strike)) deco.push({ st, x: cs[0].x, y: cs[0].y, w: cs.at(-1).x + cs.at(-1).w - cs[0].x }); }
      const cx = o.ch.some(c => c.c.codePointAt(0) >= 0x900 && isComplex(c.c.codePointAt(0))), groups = cx ? clusterSpans(o.ch, gs, ux, uy) : null;
      if (groups) { const ord = gs.map((g, i) => i).sort((a, b) => (groups[a]?.a ?? gs[a].m[4]) - (groups[b]?.a ?? gs[b].m[4]) || a - b); [gs, fonts, groups].forEach(x => { const c = x.slice(); ord.forEach((q, i) => x[i] = c[q]); }); }
      later.push(() => {
        gs.forEach((g, i) => { if (groups) { if (i && groups[i] !== groups[i - 1] && groups[i - 1]?.t) p.span(); if (groups[i]?.t && groups[i] !== groups[i - 1]) p.span(groups[i].t); } if (fonts[i]) p.glyph(fonts[i].font, { ...g, ...fonts[i].g }, [g.m[0], g.m[1], g.m[2], g.m[3], g.m[4] + mx, g.m[5] + my], g.color); });
        if (groups?.at(-1)?.t) p.span();
        for (const d of deco) p.run({ size: d.st.size, color: d.st.color, underline: d.st.underline, strike: d.st.strike, font: null, glyphs: [{ gid: -1, adv: d.w / d.st.size }] }, d.x + mx, d.y + my);
      });
    } else {
      const sized = plan.lines.length > 1 || align !== 'left' ? width : null;
      const left = align === 'left' || align === 'justify' ? (j.l.indent != null ? B.a + j.l.indent : (B.lines[j.k]?.a ?? B.a)) : B.a;
      const L = await paintLine(p, j.l.runs, left + dx * ux + dy * uy, base - dx * uy + dy * ux, B.dir, { align, width: sized == null ? null : width - (left - B.a), last: j.l.hard ?? j.k === lines.length - 1 }, useOrig);
      later.push(() => L.draw());
    }
  }
  return () => later.forEach(f => f());
}

async function editBlocks(n, edits, name) { // edits: [{id, ...}] on one page, as one undo step
  guard();
  return withFonts(async useOrig => {
    const plans = [], glyphs = glyphsOf(n), pg = pageAt(n);
    for (const e of edits) plans.push(e.remove ? { B: Object.assign(textOf(n).blocks[e.id], {}), T: textOf(n), keep: new Set(), jobs: [] } : await planBlock(n, e.id, e, useOrig));
    const painter = { p: null }, proxy = { run: (...a) => painter.p.run(...a), glyph: (...a) => painter.p.glyph(...a), span: x => painter.p.span(x) };
    const draws = []; for (const pl of plans) draws.push(await paintBlock(proxy, pl, n, glyphs, useOrig));
    return op(name, () => {
      const page = loadPage(n);
      for (const pl of plans) { pl.B.lines.forEach(l => l.styles = pl.T.styles); eraseText(page, pl.B.lines.filter((_, k) => !pl.keep.has(k))); }
      const pt = painter.p = new Painter(page); draws.forEach(d => d()); pt.finish(); verify(n, pt.expect);
      const at = doc.findPage(n), laid = laidOn(at).filter(g => !plans.some(pl => pl.B.lines.every(l => isIn(g, l))));
      for (const pl of plans) if (pl.slots?.length > 1) { const [ux, uy] = pl.B.dir, a = pl.B.a + pl.dx * ux + pl.dy * uy; laid.push([a, a + pl.width, ...pl.slots.map(s => s.base - pl.dx * uy + pl.dy * ux)]); }
      at.put(LAID, laid);
    });
  });
}

/* ---------- annotations ---------- */
const idOf = a => a.getObject().asIndirect();
const findAnnot = (page, id) => { const a = page.getAnnotations().find(x => idOf(x) === id) || page.getWidgets().find(x => idOf(x) === id); if (!a) throw new Error('That item no longer exists.'); return a; };
function annotInfo(a) {
  const t = a.getType(), o = { id: idOf(a), type: t, rect: Array.from(a.getRect ? (a.hasRect() ? a.getRect() : a.getBounds()) : a.getBounds()), bounds: Array.from(a.getBounds()), contents: a.getContents() || '', color: a.getColor(), opacity: a.getOpacity(), author: a.hasAuthor() ? a.getAuthor() : '' };
  try { o.date = a.getModificationDate()?.getTime(); } catch {}
  if (a.hasBorder()) o.width = a.getBorderWidth();
  if (a.hasInteriorColor()) o.fill = a.getInteriorColor();
  if (a.hasLine()) o.line = a.getLine();
  if (a.hasQuadPoints()) o.quads = a.getQuadPoints();
  return o;
}
function styleAnnot(a, s) {
  if (s.color && t(a) !== 'Redact') a.setColor(s.color); if ('fill' in s && a.hasInteriorColor()) a.setInteriorColor(s.fill || []);
  if (s.opacity != null) a.setOpacity(s.opacity); if (s.width != null && a.hasBorder()) a.setBorderWidth(s.width);
  if (s.contents != null) a.setContents(s.contents); if (s.author != null && a.hasAuthor()) a.setAuthor(s.author);
  if (s.ends && a.hasLineEndingStyles()) a.setLineEndingStyles(...s.ends);
}
const t = a => a.getType();

/* ---------- widgets ---------- */
function widgetInfo(w) {
  const o = w.getObject(), as = o.get('AS');
  return { id: idOf(w), type: w.getFieldType(), rect: Array.from(w.getRect()), name: w.getName(), label: w.getLabel(), value: w.getValue(), checked: as.isName() && as.asName() !== 'Off', multiline: w.isText() && w.isMultiline(), max: w.isText() ? w.getMaxLen() : 0, readOnly: w.isReadOnly(), options: w.isChoice() ? w.getOptions() : null, size: w.isText() || w.isChoice() ? (() => { try { return w.getDefaultAppearance().size; } catch { return 0; } })() : 0 };
}
function acroForm() {
  const root = doc.getTrailer().get('Root'); let f = root.get('AcroForm');
  if (f.isNull()) { root.put('AcroForm', doc.addObject({ Fields: [], DA: doc.newString('/Helv 0 Tf 0 g') })); f = root.get('AcroForm'); }
  if (!f.get('Fields').isArray()) f.put('Fields', doc.newArray());
  if (f.get('DA').isNull()) f.put('DA', doc.newString('/Helv 0 Tf 0 g'));
  const fonts = subdict(subdict(f, 'DR'), 'Font');
  if (fonts.get('Helv').isNull()) fonts.put('Helv', doc.addObject({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  if (fonts.get('ZaDb').isNull()) fonts.put('ZaDb', doc.addObject({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ZapfDingbats' }));
  return f;
}

const parsePages = (list, count) => list == null ? [...Array(count).keys()] : list;

/* ---------- API ---------- */
const api = {
  async open(bytes, magic, pw) {
    const pdf = /\.pdf$/i.test(magic) ? bytes : toPDF(bytes, magic);
    const r = openPDF(pdf, pw); if (r.needPassword) return r;
    release(); doc = r.d; encrypted = r.enc; userPw = !r.enc ? null : r.level & 2 ? pw : r.needed ? null : ''; ownerPw = r.level & 4 ? pw : null; perms = r.enc ? doc.getTrailer().get('Encrypt', 'P').asNumber() | 0 : -4; readOnly = r.ro; embeds.clear(); unis.clear(); book.reset(); dirty = !/\.pdf$/i.test(magic);
    if (!doc.countPages()) throw new Error('This file has no pages.');
    doc.enableJournal(); groups = [];
    let signed = false; try { signed = !!(doc.getTrailer().get('Root', 'AcroForm', 'SigFlags').asNumber() & 1); } catch {}
    return { ...state(), signed, repaired: doc.wasRepaired() };
  },
  blank(w = 595, h = 842) { const d = new mu.PDFDocument(); d.insertPage(-1, d.addPage([0, 0, w, h], 0, {}, '')); return api.open(bytesOf(d.saveToBuffer('')), 'new.pdf'); },
  unlock(pw) { if (!(doc.authenticatePassword(pw) & 4)) throw new Error('That is not the owner password.'); readOnly = false; ownerPw = pw; return state(); },
  fontsChanged() { book.fontsChanged(); },
  state, sizes() { return [...Array(doc.countPages()).keys()].map(i => { const b = (cache.get(i)?.page || loadPage(i)).getBounds(); return [b[2] - b[0], b[3] - b[1]]; }); },
  render(n, scale) {
    const page = pageAt(n), b = page.getBounds(), m = mu.Matrix.concat([1, 0, 0, 1, -b[0], -b[1]], mu.Matrix.scale(scale, scale));
    const w = Math.max(1, Math.round((b[2] - b[0]) * scale)), h = Math.max(1, Math.round((b[3] - b[1]) * scale));
    const pix = new mu.Pixmap(RGB, [0, 0, w, h], true); pix.clear(255);
    const dev = new mu.DrawDevice(mu.Matrix.identity, pix); page.run(dev, m); dev.close();
    const data = new Uint8ClampedArray(pix.getPixels()).slice(); dev.destroy?.(); pix.destroy?.();
    return { w, h, data, [Symbol.for('transfer')]: 1 };
  },
  text: n => plainText(textOf(n)),
  select(n, a, b, mode) {
    const st = pageAt(n).toStructuredText('preserve-whitespace');
    if (mode) { const q = st.snap(a, b, mode); a = [q[0] + .1, (q[1] + q[5]) / 2]; b = [q[6] - .1, (q[3] + q[7]) / 2]; }
    return { quads: st.highlight(a, b, 2000).map(q => Array.from(q)), text: st.copy(a, b), a, b };
  },
  undo() { guard(); const g = groups.find(x => x[1] === place()); do { if (doc.canUndo()) doc.undo(); } while (g && place() > g[0] && doc.canUndo()); release(); dirty = true; return state(); },
  redo() { guard(); const g = groups.find(x => x[0] === place()); do { if (doc.canRedo()) doc.redo(); } while (g && place() < g[1] && doc.canRedo()); release(); dirty = true; return state(); },

  editBlocks: (n, edits) => editBlocks(n, edits, 'Edit text'),
  async addText(n, box) { // {x, y (top), width|null, align, leading, lines:[{runs}], dir}
    guard();
    return withFonts(async useOrig => {
      const prox = { p: null }, draws = [], lines = [];
      for (const l of box.lines) { const runs = cleanRuns(l.runs, []); if (box.width) (await wrap(runs, box.width, box.width, useOrig)).forEach((r, i, a) => lines.push({ runs: r, last: i === a.length - 1 })); else lines.push({ runs, last: true }); }
      const pr = { run: (...a) => prox.p.run(...a) }; let y = box.y, wide = box.width;
      if (!wide && box.align !== 'left') for (const l of lines) wide = Math.max(wide || 0, await book.measure(l.runs, useOrig));
      let prev = 14;
      for (const l of lines) { const sz = Math.max(0, ...l.runs.map(r => r.st.size)) || prev, L = sz * (box.leading || 1.2); prev = sz; draws.push(await paintLine(pr, l.runs, box.x, y + L / 2 + sz * .34, [1, 0], { align: box.align, width: wide, last: l.last }, useOrig)); y += L; }
      return op('Add text', () => { const pt = prox.p = new Painter(loadPage(n)); draws.forEach(d => d.draw()); pt.finish(); verify(n, pt.expect); });
    });
  },
  // same text on many pages: watermarks, headers, footers, page numbers
  async stampText(pages, o) {
    guard(); const total = doc.countPages(), list = parsePages(pages, total), plans = [];
    for (const [i, n] of list.entries()) {
      const b = pageAt(n).getBounds(), W = b[2] - b[0], H = b[3] - b[1], m = o.margin ?? 28;
      const txt = o.text.replace(/\{n\}/g, String((o.start ?? 1) + i).padStart(o.digits || 0, '0')).replace(/\{total\}/g, total).replace(/\{date\}/g, new Date().toLocaleDateString());
      const st = { family: o.family || 'arimo', bold: !!o.bold, size: o.size, color: o.color }, runs = cleanRuns([{ t: txt, s: st }], []);
      const w = await book.measure(runs, false), ang = (o.angle || 0) * Math.PI / 180, dir = [Math.cos(ang), -Math.sin(ang)];
      let x, y;
      if (o.pos === 'center') { x = W / 2 - dir[0] * w / 2 - dir[1] * o.size * .33; y = H / 2 - dir[1] * w / 2 + dir[0] * o.size * .33; }
      else { y = o.pos[0] === 't' ? m + o.size * .7 : H - m; x = o.pos[1] === 'l' ? m : o.pos[1] === 'r' ? W - m - w : (W - w) / 2; }
      plans.push({ n, x, y, dir, vis: await book.shapeLine(runs, false) });
    }
    op(o.name || 'Add text to pages', () => { for (const p of plans) { const pt = new Painter(loadPage(p.n)), ex = pt.opacity(o.opacity ?? 1); let d = 0; for (const r of p.vis) d += pt.run(r, p.x + d * p.dir[0], p.y + d * p.dir[1], p.dir, ex); pt.finish(o.behind); } });
  },
  async ocrLayer(n, words) {
    guard(); const plans = [];
    for (const w of words) { const h = (w.y1 - w.y0), size = Math.max(4, h * .95), runs = cleanRuns([{ t: w.t, s: { family: 'arimo', size, color: [0] } }], []), vis = await book.shapeLine(runs, false), W = vis.reduce((a, r) => a + r.width, 0); if (W > 0) plans.push({ vis, x: w.x0, y: w.y1 - h * .2, k: (w.x1 - w.x0) / W }); }
    op('Recognize text', () => { const pt = new Painter(loadPage(n)); for (const p of plans) { let x = p.x; for (const r of p.vis) x += pt.run({ ...r }, x, p.y, [1, 0], `3 Tr ${num(p.k * 100)} Tz `) * p.k; } pt.finish(); });
  },

  imageBytes(n, i) { return bytesOf(textOf(n).images[i].image.toPixmap().asPNG()); },
  addImage(n, bytes, rect) { op('Add image', () => { const p = new Painter(loadPage(n)); p.image(new mu.Image(bytes), [rect[2] - rect[0], 0, 0, rect[3] - rect[1], rect[0], rect[1]]); p.finish(); }); },
  editImage(n, i, ed) { // {m} new placement, {remove}, {bytes} replacement, {back} behind everything else
    const ims = textOf(n).images, im = ims[i]; if (!im) throw new Error('That image is no longer on the page.');
    const hit = (r, x, y) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3], [x0, y0, x1, y1] = im.bbox;
    let best = null; // a spot covered by this image and as few others as possible
    for (let a = 1; a < 16; a++) for (let b = 1; b < 16; b++) { const x = x0 + (x1 - x0) * a / 16, y = y0 + (y1 - y0) * b / 16, o = ims.filter((q, j) => j !== i && hit(q.bbox, x, y)); if (!best || o.length < best.o.length) best = { x, y, o }; }
    op(ed.remove ? 'Delete image' : ed.bytes ? 'Replace image' : 'Move image', () => {
      const page = loadPage(n), under = best.o.map(q => ({ m: q.m, ref: doc.addImage(q.image) })), mine = ed.remove ? null : ed.bytes ? new mu.Image(ed.bytes) : im.image, ref = mine && doc.addImage(mine);
      const a = page.createAnnotation('Redact'); a.setRect([best.x - .05, best.y - .05, best.x + .05, best.y + .05]); a.applyRedaction(0, 1, 0, 1);
      if (under.length) { const p = new Painter(page); under.forEach(u => p.image(u.ref, u.m)); p.finish(true); }
      if (ref) { const p = new Painter(page); p.image(ref, ed.m || im.m); p.finish(ed.back); }
    });
  },

  annots(n) { const p = pageAt(n); return { annots: p.getAnnotations().filter(a => t(a) !== 'Popup' && t(a) !== 'Link').map(annotInfo), widgets: p.getWidgets().map(widgetInfo), links: p.getLinks().map(l => ({ rect: Array.from(l.getBounds()), uri: l.getURI(), page: l.isExternal() ? -1 : doc.resolveLink(l) })) }; },
  allAnnots() { const out = []; for (let i = 0; i < doc.countPages(); i++) for (const a of loadPage(i).getAnnotations()) if (!/^(Popup|Link)$/.test(t(a))) out.push({ page: i, ...annotInfo(a) }); return out; },
  addAnnot(n, type, s) {
    return op('Add ' + type.toLowerCase(), () => {
      const a = loadPage(n).createAnnotation(type);
      if (s.quads) a.setQuadPoints(s.quads); if (s.line) a.setLine(...s.line); if (s.ink) a.setInkList(s.ink); if (s.vertices) a.setVertices(s.vertices);
      if (s.rect) a.setRect(s.rect); if (s.icon && a.hasIcon()) a.setIcon(s.icon);
      if (s.image) { a.setStampImage(new mu.Image(s.image)); a.setRect(s.rect); }
      if (type === 'Redact') a.setColor([0]);
      styleAnnot(a, s); a.setCreationDate(new Date()); a.setModificationDate(new Date()); a.setFlags(4); a.update(); return idOf(a);
    });
  },
  setAnnot(n, id, s) { op('Change comment', () => { const a = findAnnot(loadPage(n), id); styleAnnot(a, s); a.setModificationDate(new Date()); a.update(); }); },
  moveAnnot(n, id, from, to) {
    op('Move', () => {
      const a = findAnnot(loadPage(n), id), sx = (to[2] - to[0]) / ((from[2] - from[0]) || 1), sy = (to[3] - to[1]) / ((from[3] - from[1]) || 1), f = p => [to[0] + (p[0] - from[0]) * sx, to[1] + (p[1] - from[1]) * sy];
      if (a.hasLine()) a.setLine(...a.getLine().map(f)); else if (a.hasInkList()) a.setInkList(a.getInkList().map(s => s.map(f))); else if (a.hasVertices()) a.setVertices(a.getVertices().map(f)); else if (a.hasQuadPoints() && a.getQuadPoints().length) a.setQuadPoints(a.getQuadPoints().map(q => [0, 2, 4, 6].flatMap(i => f([q[i], q[i + 1]]))));
      else { const r = a.getRect(), p = f([r[0], r[1]]), q = f([r[2], r[3]]); a.setRect([p[0], p[1], q[0], q[1]]); }
      a.update();
    });
  },
  delAnnot(n, id) { op('Delete', () => { const p = loadPage(n), a = findAnnot(p, id); if (t(a) === 'Widget') { const o = a.getObject(), f = doc.getTrailer().get('Root', 'AcroForm', 'Fields'); if (f.isArray()) for (let i = f.length - 1; i >= 0; i--) if (f.get(i).asIndirect() === o.asIndirect()) f.delete(i); const an = p.getObject().get('Annots'); for (let i = an.length - 1; i >= 0; i--) if (an.get(i).asIndirect() === id) an.delete(i); } else p.deleteAnnotation(a); }); },
  addLink(n, rect, uri) { op('Add link', () => { loadPage(n).createLink(rect, uri); }); },
  delLink(n, i) { op('Delete link', () => { const p = loadPage(n); p.deleteLink(p.getLinks()[i]); }); },
  redact() { let c = 0; op('Apply redactions', () => { for (let i = 0; i < doc.countPages(); i++) { const p = loadPage(i), k = p.getAnnotations().filter(a => t(a) === 'Redact').length; if (k) { c += k; p.applyRedactions(true, 2, 2, 0); } } }); return c; },

  setWidget(n, id, v) { op('Fill form', () => { const w = findAnnot(loadPage(n), id); if (w.isText()) w.setTextValue(v); else if (w.isChoice()) w.setChoiceValue(v); else w.toggle(); w.update(); }); },
  addField(n, type, rect, o) {
    op('Add form field', () => {
      const page = loadPage(n), form = acroForm(), inv = mu.Matrix.invert(page.getTransform()), r = mu.Rect.transform(rect, inv), w = rect[2] - rect[0], h = rect[3] - rect[1];
      const d = { Type: 'Annot', Subtype: 'Widget', T: doc.newString(o.name), Rect: Array.from(r), F: 4, P: page.getObject(), MK: { BC: [.45, .5, .55], BG: [1, 1, 1] }, BS: { W: 1, S: 'S' }, DA: doc.newString(`/Helv ${o.size || 0} Tf 0 g`) };
      if (type === 'text') { d.FT = 'Tx'; d.Ff = o.multiline ? 4096 : 0; d.V = doc.newString(''); }
      if (type === 'dropdown') { d.FT = 'Ch'; d.Ff = 1 << 17; d.Opt = o.options.map(x => doc.newString(x)); d.V = doc.newString(o.options[0] || ''); }
      if (type === 'checkbox') {
        const box = `1 g 0 0 ${num(w)} ${num(h)} re f .45 .5 .55 RG 1 w .5 .5 ${num(w - 1)} ${num(h - 1)} re S`, f = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h], Resources: {} };
        const on = doc.addStream(`${box} 0 G ${num(Math.min(w, h) * .12)} w 1 J 1 j ${num(w * .22)} ${num(h * .5)} m ${num(w * .42)} ${num(h * .27)} l ${num(w * .78)} ${num(h * .74)} l S`, f), off = doc.addStream(box, f);
        d.FT = 'Btn'; d.Ff = 0; d.V = 'Off'; d.AS = 'Off'; d.AP = { N: { Yes: on, Off: off } }; d.MK.CA = doc.newString('4');
      }
      const ref = doc.addObject(d); let an = page.getObject().get('Annots'); if (!an.isArray()) { page.getObject().put('Annots', doc.newArray()); an = page.getObject().get('Annots'); }
      an.push(ref); form.get('Fields').push(ref);
      release(); const p2 = loadPage(n); if (type !== 'checkbox') for (const x of p2.getWidgets()) if (idOf(x) === ref.asIndirect()) { if (type === 'text') x.setTextValue(''); else x.setChoiceValue(o.options[0] || ''); x.update(); }
    });
  },

  pages(kind, list, arg) {
    const all = [...Array(doc.countPages()).keys()], has = new Set(list);
    op({ delete: 'Delete pages', rotate: 'Rotate pages', order: 'Reorder pages', duplicate: 'Duplicate pages', blank: 'Insert page', crop: 'Crop pages' }[kind], () => {
      if (kind === 'delete') { if (has.size >= all.length) throw new Error('A PDF needs at least one page.'); [...has].sort((a, b) => b - a).forEach(i => doc.deletePage(i)); }
      if (kind === 'rotate') for (const i of list) { const o = doc.findPage(i), r = o.getInheritable('Rotate'); o.put('Rotate', ((((r && !r.isNull() ? r.asNumber() : 0) + arg) % 360) + 360) % 360); }
      if (kind === 'order') doc.rearrangePages(list);
      if (kind === 'duplicate') [...list].sort((a, b) => b - a).forEach(i => graft(i + 1, doc, i));
      if (kind === 'blank') { const b = arg.size || (() => { const r = loadPage(Math.min(all.length - 1, Math.max(0, arg.at - 1))).getBounds(); return [r[2] - r[0], r[3] - r[1]]; })(); doc.insertPage(arg.at, doc.addPage([0, 0, b[0], b[1]], 0, {}, '')); }
      if (kind === 'crop') for (const i of list) { const p = loadPage(i), b = p.getBounds(); p.setPageBox('CropBox', arg ? [Math.max(b[0], arg[0]), Math.max(b[1], arg[1]), Math.min(b[2], arg[2]), Math.min(b[3], arg[3])] : (p.getObject().delete('CropBox'), p.getBounds('MediaBox'))); }
    });
  },
  // draws a described document (used for slides): {pages:[{w,h,items:[{rect,fill}|{image,box}|{text}]}]}
  async build(spec) {
    const keep = [doc, readOnly, dirty, embeds]; release();
    try {
      doc = new mu.PDFDocument(); readOnly = false; embeds = new Map();
      for (const p of spec.pages) doc.insertPage(-1, doc.addPage([0, 0, p.w, p.h], 0, {}, ''));
      doc.enableJournal(); groups = [];
      const pics = new Map();
      for (const [n, p] of spec.pages.entries()) await withFonts(async () => {
        const prox = { p: null }, pr = { run: (...a) => prox.p.run(...a) }, jobs = [];
        for (const it of p.items) {
          if (it.fill) jobs.push(pt => pt.s.push(`q ${pt.color(it.fill)} ${it.rect.map(num).join(' ')} re f Q`));
          else if (it.image) jobs.push(pt => { try { const b = it.box, key = it.image; if (!pics.has(key)) pics.set(key, doc.addImage(new mu.Image(key))); pt.image(pics.get(key), [b[2] - b[0], 0, 0, b[3] - b[1], b[0], b[1]]); } catch {} });
          else if (it.link) jobs.push(() => loadPage(n).createLink(it.box, it.link));
          else if (it.line) { // one laid-out line: keep the browser's width exactly
            const l = it.line, vis = await book.shapeLine(cleanRuns(l.runs, []), true), W = vis.reduce((a, q) => a + q.width, 0), sp = vis.flatMap(q => q.glyphs.filter(g => g.space).map(g => [g, q.size])); let k = 1;
            if (l.justify && sp.length && W < l.width) for (const [g, sz] of sp) g.adv += (l.width - W) / sp.length / sz; else if (W > 0 && Math.abs(W - l.width) > .4) k = Math.min(1.35, Math.max(.6, l.width / W));
            jobs.push(pt => { let x = l.x; for (const q of vis) x += pt.run(q, x, l.base, [1, 0], k === 1 ? '' : `${num(k * 100)} Tz `) * k; });
          } else if (it.text) { const lines = await boxLines(it.text), ds = []; let y = it.text.y; for (const l of lines) { ds.push(await paintLine(pr, l.runs, it.text.x, y + l.L / 2 + l.sz * .34, [1, 0], { align: it.text.align, width: it.text.width, last: l.last }, true)); y += l.L; } jobs.push(() => ds.forEach(d => d.draw())); }
        }
        op('Build', () => { const pt = prox.p = new Painter(loadPage(n)); jobs.forEach(j => j(pt)); pt.finish(); verify(n, pt.expect.slice(0, 400)); });
      });
      try { doc.subsetFonts(); } catch {}
      return bytesOf(doc.saveToBuffer('garbage=3,compress=yes,compress-fonts=yes'));
    } finally { release(); [doc, readOnly, dirty, embeds] = keep; }
  },
  insertFile(bytes, magic, at, pw) {
    const r = openPDF(/\.pdf$/i.test(magic) ? bytes : toPDF(bytes, magic), pw); if (r.needPassword) return r;
    if (r.ro) throw new Error('That file is protected and does not allow copying its pages.');
    const k = r.d.countPages(); op('Insert file', () => { for (let i = 0; i < k; i++) graft(at + i, r.d, i); }); return { added: k };
  },

  async search(q, o = {}) {
    const hits = [], fold = s => o.case ? s : s.toLowerCase(), needle = fold(q); if (!q) return hits;
    for (let n = 0; n < doc.countPages() && hits.length < 5000; n++) for (const B of textOf(n).blocks) {
      const map = [], raw = []; let s = '';
      B.lines.forEach((l, li) => { if (li && !/-$/.test(s)) { s += ' '; map.push(null); raw.push(' '); } l.ch.forEach((c, ci) => { const f = fold(c.c); for (let z = 0; z < f.length; z++) { map.push([li, ci]); raw.push(z ? '' : c.c); } s += f; }); });
      for (let i = s.indexOf(needle); i >= 0; i = s.indexOf(needle, i + needle.length)) {
        if (o.whole && (/[\p{L}\p{N}]/u.test(s[i - 1] || '') || /[\p{L}\p{N}]/u.test(s[i + needle.length] || ''))) continue;
        const pos = map.slice(i, i + needle.length).filter(Boolean), quads = [], ends = {};
        for (const [li, ci] of pos) (ends[li] ||= [ci, ci])[1] = ci;
        for (const li in ends) { const a = B.lines[li].ch[ends[li][0]].q, b = B.lines[li].ch[ends[li][1]].q; quads.push([a[0], a[1], b[2], b[3], a[4], a[5], b[6], b[7]]); }
        hits.push({ page: n, block: B.id, ends, quads, ctx: raw.slice(Math.max(0, i - 24), i).join(''), hit: raw.slice(i, i + needle.length).join(''), after: raw.slice(i + needle.length, i + needle.length + 30).join('') });
      }
    }
    return hits;
  },
  async replace(hits, to) {
    const by = new Map(); hits.forEach(h => { const k = h.page; (by.get(k) || by.set(k, new Map()).get(k)); const m = by.get(k); (m.get(h.block) || m.set(h.block, []).get(h.block)).push(h); });
    await grouped(async () => { for (const [n, m] of by) {
      const T = textOf(n), edits = [];
      for (const [id, hs] of m) {
        const B = T.blocks[id], lines = B.lines.map((l, i) => { let k = 0; const cs = []; for (const r of l.runs) for (const ch of [...r.t]) cs.push({ t: ch, s: r.s, i: k++ }); return { src: i, hard: l.hard, cs }; });
        for (const h of hs) { let first = true; for (const li in h.ends) { const [a, b] = h.ends[li]; for (const c of lines[li].cs) if (c.i >= a && c.i <= b) { c.t = first ? to : ''; first = false; } } }
        edits.push({ id, reflow: B.lines.length > 1, lines: lines.map(l => ({ src: l.src, hard: l.hard, runs: l.cs.map(c => ({ t: c.t, s: c.s })) })) });
      }
      await editBlocks(n, edits, 'Replace text');
    } });
    return hits.length;
  },

  markHits: hits => grouped(() => { for (const h of hits) api.addAnnot(h.page, 'Redact', { quads: h.quads }); }),

  outline() { const f = l => (l || []).map(o => ({ title: o.title || '', page: o.page ?? 0, kids: f(o.down) })); try { return f(doc.loadOutline()); } catch { return []; } },
  addBookmark(title, n) { op('Add bookmark', () => { const it = doc.outlineIterator(); while (it.item() && it.next() === 0); it.insert({ title, uri: doc.formatLinkURI({ type: 'Fit', page: n, chapter: 0 }), open: false }); }); },
  delBookmark(i) { op('Delete bookmark', () => { const it = doc.outlineIterator(); for (let k = 0; k < i; k++) it.next(); it.delete(); }); },
  meta() { const g = k => doc.getMetaData('info:' + k) || ''; return { Title: g('Title'), Author: g('Author'), Subject: g('Subject'), Keywords: g('Keywords'), format: doc.getMetaData('format'), encryption: doc.getMetaData('encryption') }; },
  setMeta(m) { op('Document properties', () => { for (const k in m) doc.setMetaData('info:' + k, m[k]); }); },
  usedFonts() { const s = new Map(); for (let i = 0; i < Math.min(doc.countPages(), 60); i++) textOf(i).styles.forEach(x => s.set(x.name, x)); return [...s.values()]; },

  save(o = {}) {
    if (readOnly) throw new Error('This PDF is protected. Unlock it with the owner password first.');
    // Work on a copy, so that subsetting and flattening never touch the open document or its undo history.
    const d = copyDoc();
    if (o.pages) d.rearrangePages(o.pages);
    if (o.flatten) d.bake(true, true);
    if (o.clean) { try { d.getTrailer().delete('Info'); d.getTrailer().get('Root').delete('Metadata'); } catch {} }
    if (o.quality) shrinkImages(d, o.quality);
    try { d.subsetFonts(); } catch {}
    let opt = 'garbage=3,compress=yes,compress-images=yes,compress-fonts=yes,objstms=yes';
    // o.protect: undefined keeps the current protection, false removes it, an object sets it
    const pr = o.protect === false ? null : o.protect || (encrypted ? { user: userPw ?? ownerPw, owner: ownerPw ?? userPw, perms } : null);
    if (pr) { const esc = x => { if (/[,=]/.test(x)) throw new Error('Passwords cannot contain a comma or an equals sign.'); return x || ''; }; opt += `,encrypt=aes-256,user-password=${esc(pr.user)},owner-password=${esc(pr.owner || pr.user)},permissions=${pr.perms}`; }
    return bytesOf(d.saveToBuffer(opt));
  },
  markSaved() { dirty = false; return state(); },
  blankPages() { // pages that would print as plain white; a page with a form field is never one
    return [...Array(doc.countPages()).keys()].filter(i => { if (loadPage(i).getWidgets().length) return false; const { data } = api.render(i, .5); return !data.some(v => v < 245); });
  },
  pictures(n) { return textOf(n).images.map(({ image }) => { const p = image.toPixmap(), k = p.getColorSpace()?.getNumberOfComponents(); return bytesOf((k === 1 || k === 3 ? p : p.convertToColorSpace(RGB, true)).asPNG()); }); },
  exportImage(n, dpi, fmt, q) { const pix = pageAt(n).toPixmap(mu.Matrix.scale(dpi / 72, dpi / 72), RGB, false, true); return bytesOf(fmt === 'jpg' ? pix.asJPEG(q || 88, false) : pix.asPNG()); },
  exportSVG(n) { const b = pageAt(n).getBounds(), buf = new mu.Buffer(), w = new mu.DocumentWriter(buf, 'svg', 'text=path'); const dev = w.beginPage(b); pageAt(n).run(dev, mu.Matrix.identity); w.endPage(); w.close(); return bytesOf(buf); },
  exportText(n) { return pageAt(n).toStructuredText('preserve-whitespace').asText(); },
  exportHTML(n) { return pageAt(n).toStructuredText('preserve-images').asHTML(n + 1); },
};

// Saving the live document would break its undo history, so every object is copied into a new one first.
function copyDoc() {
  const n = new mu.PDFDocument(), g = n.newGraftMap(), to = n.getTrailer(), from = doc.getTrailer();
  to.put('Root', g.graftObject(from.get('Root'))); if (!from.get('Info').isNull()) to.put('Info', g.graftObject(from.get('Info')));
  return new mu.PDFDocument(n.saveToBuffer('').asUint8Array().slice());
}

function shrinkImages(d, { dpi, q }) { // recompress large pictures; keep the smaller result
  const seen = new Map(); for (let i = 0; i < d.countPages(); i++) d.loadPage(i).toStructuredText('preserve-images').walk({ onImageBlock(b, m, im) { const k = im.getWidth() + 'x' + im.getHeight(), w = Math.hypot(m[0], m[1]) / 72; seen.set(k, Math.max(seen.get(k) || 0, w)); } });
  for (let i = 1, n = d.countObjects(); i < n; i++) {
    try {
      const o = d.newIndirect(i); if (!o.isStream() || o.get('Subtype').asName() !== 'Image' || !o.get('ImageMask').isNull() && o.get('ImageMask').asBoolean()) continue;
      const w = o.get('Width').asNumber(), h = o.get('Height').asNumber(), inches = seen.get(w + 'x' + h); if (!inches || w * h < 20000 || o.get('BitsPerComponent').asNumber() === 1 || !o.get('Mask').isNull()) continue;
      const k = Math.min(1, dpi / (w / inches)), old = o.readRawStream().getLength(), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
      const bare = d.loadImage(o), pix = new mu.Pixmap(RGB, [0, 0, W, H], false); pix.clear(255);
      const dev = new mu.DrawDevice(mu.Matrix.identity, pix), full = bare.toPixmap(), rgb = full.getColorSpace()?.getNumberOfComponents() === 3 ? full : full.convertToColorSpace(RGB); dev.fillImage(new mu.Image(rgb), [W, 0, 0, H, 0, 0], 1); dev.close();
      const jpg = pix.asJPEG(q, false); if (jpg.length >= old * .95) continue;
      o.writeRawStream(jpg); o.put('Width', W); o.put('Height', H); o.put('ColorSpace', d.newName('DeviceRGB')); o.put('BitsPerComponent', 8); o.put('Filter', d.newName('DCTDecode')); o.delete('DecodeParms'); o.delete('Decode');
    } catch {}
  }
}

let chain = Promise.resolve(); // one request at a time, so edits can never interleave
self.onmessage = ({ data }) => {
  if (data.answer) { const w = waiting.get(data.answer); waiting.delete(data.answer); data.error ? w.rej(new Error(data.error)) : w.res(data.result); return; }
  chain = chain.then(async () => {
    try {
      const f = api[data.fn]; if (!f) throw new Error('Unknown request ' + data.fn);
      let r = await f(...data.args), tr = [];
      if (r instanceof Uint8Array) tr = [r.buffer]; else if (r?.data instanceof Uint8ClampedArray) { tr = [r.data.buffer]; r = { w: r.w, h: r.h, data: r.data }; }
      send({ id: data.id, result: r, state: doc ? state() : null }, tr);
    } catch (e) { send({ id: data.id, error: e.message || String(e), stack: e.stack }); }
  });
};
send({ ready: true });
