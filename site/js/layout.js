// Lays HTML out with the browser itself, then describes every line, box and picture so the engine can draw it as real PDF text.
const PT = .75, rgb = c => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c); return m && m[4] !== '0' ? [m[1] / 255, m[2] / 255, m[3] / 255] : null; };
const cv = document.createElement('canvas').getContext('2d'), asc = new Map();
function ascent(cs) { const f = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`; if (!asc.has(f)) { cv.font = f; const m = cv.measureText('x'); asc.set(f, m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)); } return asc.get(f); }
const roman = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, t]) => { while (n >= v) { s += t; n -= v; } return s; }, '');

export async function frame(width) { // an isolated page with scripts switched off
  const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-same-origin'); Object.assign(f.style, { position: 'fixed', left: '-20000px', top: 0, width: width + 'px', height: '1200px', border: 0, visibility: 'hidden' }); f.srcdoc = '<!DOCTYPE html><html><head></head><body></body></html>'; const up = new Promise(r => { f.onload = r; }); document.body.append(f); await up;
  for (const x of document.fonts) if (x.status === 'loaded') try { f.contentDocument.fonts.add(x); } catch {}
  const base = document.createElement('style'); base.textContent = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].filter(r => r instanceof CSSFontFaceRule).map(r => r.cssText.replace(/url\("?([^")]+)"?\)/g, (_, u) => `url("${new URL(u, s.href)}")`)); } catch { return []; } }).join('\n'); f.contentDocument.head.append(base); return f;
}
const soon = (p, ms = 3000) => Promise.race([p, new Promise(r => setTimeout(r, ms))]); // a background tab must not stall the conversion
async function settle(doc) { await Promise.all([...doc.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 4000); }))); await soon(doc.fonts.ready); }

async function collect(root, win) { // everything visible under root, relative to its top-left corner, in points
  const O = root.getBoundingClientRect(), out = [], R = r => [(r.left - O.left) * PT, (r.top - O.top) * PT, (r.right - O.left) * PT, (r.bottom - O.top) * PT], pics = [];
  const box = (x0, y0, x1, y1, fill) => { if (x1 - x0 > .05 && y1 - y0 > .05) out.push({ y0, y1, soft: true, rect: [x0, y0, x1 - x0, y1 - y0], fill }); };
  const style = (cs, deco) => ({ name: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size: Math.max(1, parseFloat(cs.fontSize) * PT), bold: +cs.fontWeight >= 600, italic: cs.fontStyle !== 'normal', color: rgb(cs.color) || [0, 0, 0], underline: deco.u, strike: deco.s, serif: /serif/.test(cs.fontFamily) && !/sans/.test(cs.fontFamily), mono: /mono|courier|consol/i.test(cs.fontFamily) });
  const line = (text, r, cs, deco, last) => { const h = r[3] - r[1]; if (!text.trim() || h <= 0) return; out.push({ y0: r[1], y1: r[3], line: { runs: [{ t: text, s: style(cs, deco) }], x: r[0], base: r[1] + h * ascent(cs), width: r[2] - r[0], justify: cs.textAlign === 'justify' && !last } }); };
  const range = win.document.createRange();
  const text = (n, cs, deco) => {
    const pre = /pre|break-spaces/.test(cs.whiteSpace), up = s => cs.textTransform === 'uppercase' ? s.toUpperCase() : cs.textTransform === 'lowercase' ? s.toLowerCase() : s; let cur = null; const flush = last => { if (cur) line(up(cur.t.replace(/\s+$/, '')), cur.r, cs, deco, last); cur = null; };
    const add = (t, rc) => { const r = R(rc); if (cur && Math.abs(cur.r[1] - r[1]) < 2) { cur.t += cur.gap + t; cur.r[0] = Math.min(cur.r[0], r[0]); cur.r[2] = Math.max(cur.r[2], r[2]); cur.r[3] = Math.max(cur.r[3], r[3]); } else { flush(false); cur = { t, r }; } cur.gap = ''; };
    for (const m of n.data.matchAll(/[ \t\r\n\f]+|[^ \t\r\n\f]+/g)) {
      if (/^[ \t\r\n\f]/.test(m[0])) { if (pre && m[0].includes('\n')) flush(true); else if (cur) cur.gap = pre ? m[0].replace(/\t/g, '    ') : ' '; else if (pre) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); } continue; }
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const rs = [...range.getClientRects()].filter(r => r.width > 0); if (!rs.length) continue;
      if (rs.every(r => Math.abs(r.top - rs[0].top) < 2)) add(m[0], range.getBoundingClientRect());
      else { let i = m.index; for (const g of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(m[0])) { range.setStart(n, i); range.setEnd(n, i += g.segment.length); const r = range.getClientRects()[0]; if (r) add(g.segment, r); } }
    } flush(true);
  };
  const walk = (el, deco) => {
    const cs = win.getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' && el !== root && el.style.visibility === 'hidden') return; const b = el.getBoundingClientRect(), r = R(b), tag = el.localName;
    if (/always|page/.test(cs.breakBefore) || el.dataset?.break) out.push({ y0: r[1], y1: r[1], force: true });
    const bg = rgb(cs.backgroundColor); if (bg && b.width && el !== root) box(...r, bg);
    if (b.width && cs.display !== 'inline') for (const [s, x] of [['Top', w => [r[0], r[1], r[2], r[1] + w]], ['Bottom', w => [r[0], r[3] - w, r[2], r[3]]], ['Left', w => [r[0], r[1], r[0] + w, r[3]]], ['Right', w => [r[2] - w, r[1], r[2], r[3]]]]) { const w = parseFloat(cs[`border${s}Width`]) * PT, c = rgb(cs[`border${s}Color`]); if (w > 0 && c && !/none|hidden/.test(cs[`border${s}Style`])) box(...x(w), c); }
    if (tag === 'img' && b.width > 1) { const it = { y0: r[1], y1: r[3], box: r }; out.push(it); pics.push([el, it]); return; }
    const d = { u: deco.u || /underline/.test(cs.textDecorationLine), s: deco.s || /line-through/.test(cs.textDecorationLine) };
    if (tag === 'a' && /^(https?|mailto):/.test(el.getAttribute('href') || '')) for (const q of el.getClientRects()) { const k = R(q); out.push({ y0: k[1], y1: k[3], soft: true, link: el.href, box: k }); }
    if (cs.display === 'list-item' && cs.listStyleType !== 'none') { const i = [...el.parentElement.children].filter(x => x.localName === 'li').indexOf(el) + (el.parentElement.start || 1), k = cs.listStyleType, mk = k === 'disc' ? '•' : k === 'circle' ? '◦' : k === 'square' ? '▪' : (/alpha|latin/.test(k) ? String.fromCharCode((/upper/.test(k) ? 65 : 97) + (i - 1) % 26) : /roman/.test(k) ? (/upper/.test(k) ? roman(i).toUpperCase() : roman(i)) : i) + '.'; range.selectNodeContents(el); const f = [...range.getClientRects()].find(q => q.width && q.height), fz = parseFloat(cs.fontSize); if (f) { cv.font = `${cs.fontWeight} ${fz}px ${cs.fontFamily}`; const w = cv.measureText(mk).width; line(mk, [(b.left - O.left + parseFloat(cs.paddingLeft) - w - fz * .45) * PT, (f.top - O.top) * PT, (b.left - O.left + parseFloat(cs.paddingLeft) - fz * .45) * PT, (f.top - O.top) * PT + Math.min(f.height, fz * 1.4) * PT], cs, {}, true); } }
    const before = win.getComputedStyle(el, '::before').content; if (before && !/^(none|normal|"")$/.test(before)) { let t = null; const m = /^"(.*)"$/.exec(before); if (m && !/counter/.test(before)) t = m[1]; else if (/counter/.test(before)) t = before.replace(/counters?\(([^,)]+)(?:, ?([\w-]+))?\)/g, (_, c, k) => { const v = counters.get(c.trim()) || 1; return /alpha|latin/.test(k || '') ? String.fromCharCode((/upper/.test(k) ? 65 : 97) + (v - 1) % 26) : /roman/.test(k || '') ? (/upper/.test(k) ? roman(v).toUpperCase() : roman(v)) : v; }).replace(/" ?"|"/g, ''); t = t?.replace(/\\([0-9a-f]{1,6}) ?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/[\uf0b7\uf0a7]/g, '•').replace(/\uf0d8/g, '➢').replace(/\uf0fc/g, '✓').replace(/\\t|\t/g, '').trim(); if (t) { range.selectNodeContents(el); const f = [...range.getClientRects()].find(q => q.width && q.height), fz = parseFloat(cs.fontSize), ind = parseFloat(cs.textIndent) || 0; if (f) { cv.font = `${cs.fontWeight} ${fz}px ${cs.fontFamily}`; const x = ind < 0 ? b.left + parseFloat(cs.paddingLeft) + ind : f.left - cv.measureText(t).width - fz * .4; line(t, [(x - O.left) * PT, (f.top - O.top) * PT, (x - O.left + cv.measureText(t).width) * PT, (f.bottom - O.top) * PT], cs, {}, true); } } }
    for (const c of el.childNodes) c.nodeType === 3 ? text(c, cs, d) : c.nodeType === 1 && !/^(script|style|head|title|template)$/.test(c.localName) && walk(c, d);
  };
  const counters = new Map(), incr = new Map(); // docx numbering uses CSS counters: resolve them in document order
  for (const e of root.querySelectorAll('*')) { const cs = win.getComputedStyle(e); if (cs.counterReset !== 'none') for (const m of cs.counterReset.matchAll(/([\w-]+) (-?\d+)/g)) counters.set(m[1], +m[2]); if (cs.counterIncrement !== 'none') { const o = {}; for (const m of cs.counterIncrement.matchAll(/([\w-]+) (-?\d+)/g)) { counters.set(m[1], (counters.get(m[1]) || 0) + +m[2]); } counters.forEach((v, k) => { o[k] = v; }); incr.set(e, o); } }
  const get = counters.get.bind(counters); let here = null; counters.get = k => here?.[k] ?? get(k); const seen = win.getComputedStyle; win.getComputedStyle = (e, p) => { if (p === '::before') here = incr.get(e) || null; return seen.call(win, e, p); };
  try { walk(root, {}); } finally { win.getComputedStyle = seen; }
  for (const [img, it] of pics) try { const src = img.currentSrc || img.src; if (/^(data|blob):/.test(src)) { const bl = await (await fetch(src)).blob(); if (/png|jpe?g/.test(bl.type)) { it.image = new Uint8Array(await bl.arrayBuffer()); continue; } } const c = document.createElement('canvas'); c.width = Math.min(4000, img.naturalWidth || img.width); c.height = Math.min(4000, img.naturalHeight || img.height); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); it.image = new Uint8Array(await (await new Promise(r => c.toBlob(r))).arrayBuffer()); } catch {}
  return { items: out, h: O.height * PT };
}

function paginate(items, W, H, m, scale = 1) { // break between lines, never through one
  const usable = (H - m.t - m.b) / scale, end = Math.max(0, ...items.map(i => i.y1)), solid = items.filter(i => !i.soft && !i.force), force = items.filter(i => i.force).map(i => i.y0).sort((a, b) => a - b), pages = []; let start = 0;
  while (start < end - .5 || !pages.length) {
    let stop = start + usable; const f = force.find(y => y > start + 1 && y < stop); if (f) stop = f; else if (stop < end) for (let k = 0; k < 40; k++) { const cross = solid.filter(i => i.y0 < stop - .3 && i.y1 > stop + .3 && i.y0 > start + 1 && i.y1 - i.y0 < usable); if (!cross.length) break; stop = Math.min(...cross.map(i => i.y0)); }
    const here = [], X = x => m.l + x * scale, Y = y => m.t + (y - start) * scale;
    for (const i of items) {
      if (i.rect) { const a = Math.max(i.y0, start), b = Math.min(i.y1, stop); if (b > a) here.push({ rect: [X(i.rect[0]), Y(a), i.rect[2] * scale, (b - a) * scale], fill: i.fill }); continue; }
      const mid = i.y1 - i.y0 > usable ? i.y0 + 1 : (i.y0 + i.y1) / 2; if (mid < start || mid >= stop && stop < end) continue;
      if (i.line) here.push({ line: { ...i.line, runs: i.line.runs.map(r => ({ t: r.t, s: { ...r.s, size: r.s.size * scale } })), x: X(i.line.x), base: Y(i.line.base), width: i.line.width * scale } }); else if (i.box) { let q = [X(i.box[0]), Y(i.box[1]), X(i.box[2]), Y(i.box[3])]; if (i.image && q[3] - q[1] > H - m.t) { const k = (H - m.t - m.b) / (q[3] - q[1]); q = [q[0], q[1], q[0] + (q[2] - q[0]) * k, q[1] + (q[3] - q[1]) * k]; } if (i.image) here.push({ image: i.image, box: q }); else if (i.link) here.push({ link: i.link, box: q }); }
    }
    pages.push({ w: W, h: H, items: here }); if (stop >= end) break; start = stop; if (pages.length > 3000) break;
  } return pages;
}

const CSS = `body{margin:0;font:11pt/1.42 arimo;color:#000;overflow-wrap:break-word}h1{font-size:20pt;line-height:1.2;margin:0 0 9pt}h2{font-size:15pt;line-height:1.25;margin:14pt 0 5pt}h3{font-size:12.5pt;margin:12pt 0 4pt}p{margin:0 0 7pt}ul,ol{margin:0 0 8pt;padding-left:22pt}table{border-collapse:collapse;margin:0 0 10pt}td,th{border:.75pt solid #9aa5a8;padding:3pt 6pt;vertical-align:top;text-align:left}pre,code{font-family:cousine;font-size:9pt}pre{white-space:pre-wrap;margin:0 0 8pt}img{max-width:100%;height:auto}blockquote{margin:0 0 8pt;padding-left:10pt;border-left:2pt solid #9aa5a8}hr{border:0;border-top:.75pt solid #9aa5a8}a{color:#1769aa}`;
export async function htmlPages(parts, { css = '', shrink = false, w = 595.28, h = 841.89, m = 50 } = {}) { // each part starts a new page
  const pages = [];
  for (const html of [].concat(parts)) {
    let W = w, H = h; const f = await frame((W - 2 * m) / PT); try {
      const d = f.contentDocument, s = d.createElement('style'); s.textContent = CSS + css; d.head.append(s); d.body.innerHTML = html; await settle(d); let need = d.body.scrollWidth * PT, scale = 1;
      if (shrink && need > W - 2 * m + 1) { [W, H] = [h, w]; f.style.width = Math.max((W - 2 * m) / PT, need / PT) + 'px'; need = d.body.scrollWidth * PT; scale = Math.min(1, (W - 2 * m) / need); }
      pages.push(...paginate((await collect(d.body, f.contentWindow)).items, W, H, { t: m, b: m, l: m }, scale));
    } finally { f.remove(); }
  } return { pages };
}
export async function docxPages(buf) {
  const f = await frame(1600); try {
    const d = f.contentDocument, box = d.createElement('div'), st = d.createElement('div'); d.head.append(st); d.body.style.margin = 0; d.body.append(st, box);
    await window.docx.renderAsync(buf, box, st, { inWrapper: false, useBase64URL: true, ignoreLastRenderedPageBreak: false, breakPages: true, experimental: false, renderChanges: false, renderComments: false }); await settle(d); const pages = [];
    for (const s of box.querySelectorAll('section')) {
      const cs = f.contentWindow.getComputedStyle(s), W = parseFloat(cs.width) * PT, H = (parseFloat(cs.minHeight) || 1122) * PT, tall = s.getBoundingClientRect().height * PT > H + 2, got = await collect(s, f.contentWindow);
      if (!tall) { pages.push(...paginate(got.items.filter(i => !i.force), W, Math.max(H, got.h), { t: 0, b: 0, l: 0 })); continue; }
      const pt = parseFloat(cs.paddingTop) * PT, pb = parseFloat(cs.paddingBottom) * PT, foot = s.querySelector('footer'), fb = foot && foot.getBoundingClientRect(), so = s.getBoundingClientRect(), fy = fb ? (fb.top - so.top) * PT : 1e9, headY = s.querySelector('header') ? (s.querySelector('header').getBoundingClientRect().bottom - so.top) * PT : 0;
      const head = got.items.filter(i => i.y1 <= headY + .5), tail = got.items.filter(i => i.y0 >= fy - .5), shift = Math.max(pt, headY), body = got.items.filter(i => !head.includes(i) && !tail.includes(i)).map(i => { const q = { ...i, y0: i.y0 - shift, y1: i.y1 - shift }; if (i.rect) q.rect = [i.rect[0], i.rect[1] - shift, i.rect[2], i.rect[3]]; if (i.box) q.box = [i.box[0], i.box[1] - shift, i.box[2], i.box[3] - shift]; if (i.line) q.line = { ...i.line, base: i.line.base - shift }; return q; });
      const ps = paginate(body, W, H, { t: shift, b: Math.max(pb, 28), l: 0 }); const put = (list, dy) => paginate(list.map(i => ({ ...i })), W, 1e5, { t: 0, b: 0, l: 0 })[0].items.map(i => i.rect ? { ...i, rect: [i.rect[0], i.rect[1] + dy, i.rect[2], i.rect[3]] } : i.line ? { line: { ...i.line, base: i.line.base + dy } } : { ...i, box: [i.box[0], i.box[1] + dy, i.box[2], i.box[3] + dy] });
      for (const p of ps) { if (head.length) p.items.push(...put(head, 0)); if (tail.length) p.items.push(...put(tail, H - Math.max(pb, 28) - fy)); } pages.push(...ps);
    } if (!pages.length) throw new Error('This Word file has no pages.'); return { pages };
  } finally { f.remove(); }
}
