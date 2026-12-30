// Fonts on the page side: the catalogue, installed fonts, uploads and on-screen previews.
import { pdf, answer } from './rpc.js';
import { unzlibSync } from '../vendor/fflate.js';

const flat = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts/';
export let catalog = {};
export const loadCatalog = () => fetch('data/fonts.json').then(r => r.json()).then(c => { catalog = c; });
export const uploads = []; // {family, style, bold, italic, key, bytes, index}
let installed = null;

export const canListInstalled = () => 'queryLocalFonts' in window;
export async function listInstalled() {
  const all = await window.queryLocalFonts(); if (!all.length) throw new Error('The browser did not share any fonts. Allow font access in the site settings and try again.');
  installed = all; await pdf.fontsChanged(); return families();
}
export const families = () => [...new Set((installed || []).map(f => f.family))].sort((a, b) => a.localeCompare(b));

const isB = s => /bold|black|heavy/i.test(s) && !/semi|demi/i.test(s), isI = s => /italic|oblique/i.test(s);
answer('localFont', async (name, bold, italic) => {
  const n = flat(name), score = f => (f.b === bold ? 2 : 0) + (f.i === italic ? 1 : 0);
  const ups = uploads.filter(u => flat(u.family) === n || flat(u.family + u.style) === n).map(u => ({ u, b: u.bold, i: u.italic })).sort((a, b) => score(b) - score(a));
  if (ups.length) return { key: ups[0].u.key, bytes: ups[0].u.bytes, index: ups[0].u.index };
  const loc = (installed || []).filter(f => flat(f.family) === n || flat(f.fullName) === n || flat(f.postscriptName) === n).map(f => ({ f, b: isB(f.style), i: isI(f.style) })).sort((a, b) => score(b) - score(a) || a.f.style.length - b.f.style.length);
  if (!loc.length) return null;
  const bytes = new Uint8Array(await (await loc[0].f.blob()).arrayBuffer()), faces = readFaces(bytes);
  return { key: loc[0].f.postscriptName, bytes, index: Math.max(0, faces.findIndex(x => x.ps === loc[0].f.postscriptName)) };
});

function readFaces(b) { // names stored inside a TTF / OTF / TTC file
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = o => String.fromCharCode(...b.subarray(o, o + 4));
  const starts = tag(0) === 'ttcf' ? [...Array(v.getUint32(8))].map((_, i) => v.getUint32(12 + 4 * i)) : [0];
  return starts.map(s => {
    const out = {}; for (let i = 0; i < v.getUint16(s + 4); i++) { const r = s + 12 + i * 16; if (tag(r) !== 'name') continue;
      const t = v.getUint32(r + 8), n = v.getUint16(t + 2), so = t + v.getUint16(t + 4);
      for (let k = 0; k < n; k++) { const e = t + 6 + k * 12, pid = v.getUint16(e), lang = v.getUint16(e + 4), nid = v.getUint16(e + 6), len = v.getUint16(e + 8), o = so + v.getUint16(e + 10); if (![1, 2, 6, 16, 17].includes(nid) || (pid === 3 && lang !== 0x409 && out[nid])) continue; let str = ''; if (pid === 3 || pid === 0) for (let q = 0; q < len; q += 2) str += String.fromCharCode(v.getUint16(o + q)); else if (!out[nid]) str = String.fromCharCode(...b.subarray(o, o + len)); if (str) out[nid] = str; } }
    return { family: out[16] || out[1] || 'Uploaded font', style: out[17] || out[2] || 'Regular', ps: out[6] };
  });
}
function woffToSfnt(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(12), t = []; let size = 12 + n * 16;
  for (let i = 0; i < n; i++) { const e = 44 + i * 20, o = v.getUint32(e + 4), c = v.getUint32(e + 8), l = v.getUint32(e + 12); const raw = b.subarray(o, o + c), d = c < l ? unzlibSync(raw) : raw; t.push({ tag: v.getUint32(e), sum: v.getUint32(e + 16), d, at: size }); size += (l + 3) & ~3; }
  const out = new Uint8Array(size), w = new DataView(out.buffer), p = Math.floor(Math.log2(n)); w.setUint32(0, v.getUint32(4)); w.setUint16(4, n); w.setUint16(6, 16 << p); w.setUint16(8, p); w.setUint16(10, n * 16 - (16 << p));
  t.forEach((x, i) => { const e = 12 + i * 16; w.setUint32(e, x.tag); w.setUint32(e + 4, x.sum); w.setUint32(e + 8, x.at); w.setUint32(e + 12, x.d.length); out.set(x.d, x.at); }); return out;
}
export const script = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)?.dataset.ok) return res(); const s = document.createElement('script'); s.src = src; s.onload = () => { s.dataset.ok = 1; res(); }; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s); });
async function woff2(b) {
  if (!window.__woff2) { window.Module = {}; const go = new Promise(r => { window.Module.onRuntimeInitialized = r; }); await script('vendor/woff2.js'); await go; window.__woff2 = window.Module; }
  const r = window.__woff2.decompress(b); if (!r) throw new Error('This WOFF2 file could not be read.'); return new Uint8Array(r);
}
export async function addFontFile(file) {
  let b = new Uint8Array(await file.arrayBuffer()); const sig = String.fromCharCode(...b.subarray(0, 4));
  if (sig === 'wOF2') b = await woff2(b); else if (sig === 'wOFF') b = woffToSfnt(b); else if (!['\0\x01\0\0', 'OTTO', 'ttcf', 'true'].includes(sig)) throw new Error(`${file.name} is not a TTF, OTF, TTC, WOFF or WOFF2 font.`);
  const names = readFaces(b); names.forEach((f, i) => uploads.push({ ...f, bold: isB(f.style), italic: isI(f.style), index: i, bytes: b, key: 'up_' + flat(f.family + f.style) + '_' + uploads.length }));
  if (names.length === 1) { const f = names[0]; await new FontFace('up-' + f.family, b, { weight: isB(f.style) ? '700' : '400', style: isI(f.style) ? 'italic' : 'normal' }).load().then(x => document.fonts.add(x)).catch(() => {}); }
  await pdf.fontsChanged(); return names[0].family;
}

const previews = new Set(), LOCAL = ['arimo', 'tinos', 'cousine', 'carlito'];
export function preview(id, bold = false, italic = false) { // CSS family for a catalogue font, loading it on demand
  if (LOCAL.includes(id)) return id;
  const c = catalog[id]; if (!c) return 'arimo';
  const ws = c[2].split(' ').map(Number), w = ws.reduce((a, b) => Math.abs(b - (bold ? 700 : 400)) < Math.abs(a - (bold ? 700 : 400)) ? b : a), st = italic && c[3] ? 'italic' : 'normal', subs = c[1].split(' '), k = id + w + st;
  if (!previews.has(k)) { previews.add(k); for (const s of subs.includes('latin') ? ['latin'] : [subs[0]]) new FontFace('fs-' + id, `url(${CDN}${id}@latest/${s}-${w}-${st}.woff2)`, { weight: bold ? '700' : '400', style: st }).load().then(f => document.fonts.add(f)).catch(() => {}); }
  return 'fs-' + id;
}
const LOOKS = [[/carlito|calibri/, 'carlito'], [/arimo|arial|helvetica|liberationsans/, 'arimo'], [/tinos|times|liberationserif/, 'tinos'], [/cousine|courier|liberationmono/, 'cousine']]; // PDFs often mislabel fonts as serif, so the name decides first
export function cssFamily(s) {
  const end = s.mono ? 'cousine, monospace' : s.serif ? 'tinos, serif' : 'arimo, sans-serif';
  if (s.family) return `"${preview(s.family, s.bold, s.italic)}", ${end}`;
  const n = (s.device || s.name || '').replace(/["\\]/g, ''); const look = LOOKS.find(l => l[0].test(flat(n))); return `"up-${n}", "${n}", ${look ? look[1] + ', ' : ''}${end}`;
}
export const fontLabel = s => { const id = s.family || (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(s.name || '') && Object.keys(catalog).filter(k => s.name.startsWith(k + '-')).sort((a, b) => b.length - a.length)[0]); return id ? catalog[id]?.[0] || id : s.device || s.name || 'Font'; };
