// Turns other file types into something the PDF engine can lay out.
import { unzipSync, strFromU8 } from '../vendor/fflate.js';
import { script } from './fonts.js';
import { pdf } from './rpc.js';
import { htmlPages, docxPages } from './layout.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DIRECT = /^(pdf|xps|oxps|epub|mobi|fb2|cbz|png|jpe?g|jfif|gif|bmp|tiff?|jp2|j2k|jpx|jxr|psd|jb2|jbig2|pnm|pgm|ppm|pam)$/;
export const ACCEPT = '.pdf,.docx,.docm,.dotx,.odt,.rtf,.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.pptx,.pptm,.ppsx,.txt,.md,.html,.htm,.epub,.mobi,.fb2,.xps,.oxps,.cbz,.svg,.png,.jpg,.jpeg,.jfif,.gif,.bmp,.tif,.tiff,.webp,.avif,.heic,.jp2,.psd,.json,.xml,.log,text/*,image/*';
const draw = async (parts, o) => ({ bytes: await pdf.build(await htmlPages(parts, o)), magic: 'file.pdf' });
const xml = s => new DOMParser().parseFromString(s, 'application/xml');
const kids = (n, name) => n ? [...n.children].filter(c => c.localName === name) : [];
const find = (n, name) => n ? [...n.getElementsByTagName('*')].filter(c => c.localName === name) : [];
const first = (n, name) => find(n, name)[0];

export async function prepare(file) { // → {bytes, magic}
  const buf = new Uint8Array(await file.arrayBuffer()); if (!buf.length) throw new Error(`${file.name} is empty.`);
  let ext = (/\.([^.]+)$/.exec(file.name)?.[1] || '').toLowerCase(); const head = String.fromCharCode(...buf.subarray(0, 1024));
  if (head.includes('%PDF-')) ext = 'pdf'; else if (head.startsWith('\x89PNG')) ext = 'png'; else if (head.startsWith('\xff\xd8\xff')) ext = 'jpg'; else if (head.startsWith('GIF8')) ext = 'gif'; else if (/^RIFF[\s\S]{4}WEBP/.test(head)) ext = 'webp';
  if (ext === 'pdf' && !head.includes('%PDF-')) throw new Error(`${file.name} is not a valid PDF.`);
  if (DIRECT.test(ext)) return { bytes: buf, magic: 'file.' + (ext === 'jfif' ? 'jpg' : ext) };
  switch (ext) {
    case 'webp': case 'avif': case 'heic': case 'heif': case 'ico': case 'jxl': return picture(file);
    case 'docx': case 'docm': case 'dotx': await script('vendor/jszip.min.js'); await script('vendor/docx-preview.min.js'); return { bytes: await pdf.build(await docxPages(buf)), magic: 'file.pdf' };
    case 'xlsx': case 'xlsm': case 'xlsb': case 'xls': case 'ods': case 'csv': case 'tsv': return draw(await sheet(buf, ext), { shrink: true, css: 'table{white-space:nowrap}td{max-width:340px;overflow:hidden;white-space:pre-wrap}' });
    case 'svg': return picture(file); case 'epub': return draw(epub(buf));
    case 'pptx': case 'pptm': case 'ppsx': return { bytes: await pdf.build(await slides(buf)), magic: 'file.pdf' };
    case 'odt': return draw(odt(buf)); case 'rtf': return draw(rtf(latin(buf)));
    case 'md': case 'markdown': { const { marked } = await import('../vendor/marked.js'); return draw(clean(marked.parse(strFromU8(buf)))); }
    case 'html': case 'htm': case 'xhtml': return draw(clean(strFromU8(buf), true));
    case 'doc': case 'ppt': throw new Error(`Old .${ext} files can't be read. Save it as .${ext}x first, then open that.`);
    case 'pages': case 'key': case 'numbers': throw new Error('Apple iWork files can\'t be read. Export it as PDF or Office format first.');
  }
  if (file.type.startsWith('image/')) return picture(file);
  let zero = 0; for (let i = 0; i < Math.min(buf.length, 4000); i++) if (buf[i] === 0) zero++;
  if (zero && !(buf[0] === 0xff || buf[0] === 0xfe)) throw new Error(`.${ext || 'unknown'} files aren't supported.`);
  const text = new TextDecoder(buf[0] === 0xff ? 'utf-16le' : buf[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(buf);
  return draw(`<div style="white-space:pre-wrap;font-size:10pt">${esc(text)}</div>`);
}
const latin = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
function clean(h, css) { const d = new DOMParser().parseFromString(h, 'text/html'); d.querySelectorAll('script,iframe,object,embed,link,meta,noscript,base').forEach(n => n.remove()); d.querySelectorAll('img').forEach(i => { if (!/^data:/.test(i.getAttribute('src') || '')) i.remove(); }); return (css ? [...d.querySelectorAll('head style')].map(s => s.outerHTML).join('') : '') + d.body.innerHTML; }

export async function picture(file) {
  let bmp; try { if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') { bmp = new Image(); bmp.src = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' })); await bmp.decode(); const k = Math.max(1, Math.min(4, 3000 / Math.max(bmp.width, bmp.height, 1))); bmp = { el: bmp, width: Math.round((bmp.width || 600) * k), height: Math.round((bmp.height || 400) * k) }; } else bmp = await createImageBitmap(file); } catch { throw new Error(`This browser can't read ${file.name}. Save it as JPG or PNG first.`); }
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp.el || bmp, 0, 0, bmp.width, bmp.height);
  return { bytes: new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()), magic: 'file.png' };
}

async function sheet(buf, ext) {
  await script('vendor/xlsx.full.min.js'); const X = window.XLSX;
  const wb = X.read(ext === 'csv' || ext === 'tsv' ? strFromU8(buf) : buf, { type: ext === 'csv' || ext === 'tsv' ? 'string' : 'array', cellDates: true });
  const parts = wb.SheetNames.map((n, i) => {
    const ws = wb.Sheets[n]; if (!ws['!ref']) return ''; const r = X.utils.decode_range(ws['!ref']);
    const covered = new Set(), spans = {}; for (const m of ws['!merges'] || []) { spans[m.s.r + ',' + m.s.c] = m; for (let a = m.s.r; a <= m.e.r; a++) for (let b = m.s.c; b <= m.e.c; b++) if (a !== m.s.r || b !== m.s.c) covered.add(a + ',' + b); }
    let rows = ''; for (let a = r.s.r; a <= Math.min(r.e.r, r.s.r + 5000); a++) { let tds = ''; for (let b = r.s.c; b <= r.e.c; b++) { const k = a + ',' + b; if (covered.has(k)) continue; const c = ws[X.utils.encode_cell({ r: a, c: b })], m = spans[k]; tds += `<td${m ? ` colspan="${m.e.c - m.s.c + 1}" rowspan="${m.e.r - m.s.r + 1}"` : ''}${c?.t === 'n' ? ' style="text-align:right"' : ''}>${c ? esc(X.utils.format_cell(c)) : ''}</td>`; } rows += `<tr>${tds}</tr>`; }
    return `${wb.SheetNames.length > 1 ? `<h2>${esc(n)}</h2>` : ''}<table>${rows}</table>`;
  });
  const full = parts.filter(Boolean); if (!full.length) throw new Error('This spreadsheet is empty.'); return full;
}

function epub(buf) { // chapters in reading order, with their pictures
  const z = unzipSync(buf), txt = p => strFromU8(z[p] || new Uint8Array()), opf = first(xml(txt('META-INF/container.xml')), 'rootfile')?.getAttribute('full-path'); if (!opf || !z[opf]) throw new Error('This EPUB is damaged or protected.'); if (z['META-INF/encryption.xml'] && z['META-INF/rights.xml']) throw new Error('This EPUB is copy-protected.');
  const d = xml(txt(opf)), to = (b, h) => decodeURIComponent(new URL(h, 'http://x/' + b).pathname.slice(1)), man = {}; for (const i of find(d, 'item')) man[i.getAttribute('id')] = to(opf, i.getAttribute('href'));
  const parts = find(d, 'itemref').map(r => { const p = man[r.getAttribute('idref')]; if (!z[p]) return ''; const h = new DOMParser().parseFromString(txt(p), 'text/html'); h.querySelectorAll('img,image').forEach(i => { const k = to(p, (i.getAttribute('src') || i.getAttribute('href') || i.getAttribute('xlink:href') || '').split('#')[0]), f = z[k]; if (!f) return i.remove(); const n = h.createElement('img'); n.setAttribute('src', `data:image/${/png$/i.test(k) ? 'png' : /gif$/i.test(k) ? 'gif' : /svg$/i.test(k) ? 'svg+xml' : 'jpeg'};base64,${btoa(latin(f))}`); (i.closest('svg') || i).replaceWith(n); }); return clean(h.body.innerHTML); }).filter(x => x.replace(/<(?!img)[^>]*>/g, '').trim());
  if (!parts.length) throw new Error('This EPUB has no readable chapters.'); return parts;
}

function odt(buf) {
  const z = unzipSync(buf); if (!z['content.xml']) throw new Error('This ODT file is damaged.');
  const d = xml(strFromU8(z['content.xml'])), css = {};
  for (const s of find(d, 'style')) { const t = kids(s, 'text-properties')[0]; if (!t) continue; const g = n => [...t.attributes].find(a => a.localName === n)?.value, c = []; if (g('font-weight') === 'bold') c.push('font-weight:bold'); if (g('font-style') === 'italic') c.push('font-style:italic'); if (g('font-size')) c.push('font-size:' + g('font-size')); if (/^#/.test(g('color'))) c.push('color:' + g('color')); css[[...s.attributes].find(a => a.localName === 'name')?.value] = c.join(';'); }
  const at = (n, k) => [...n.attributes].find(a => a.localName === k)?.value;
  const w = n => [...n.childNodes].map(c => {
    if (c.nodeType === 3) return esc(c.data); if (c.nodeType !== 1) return ''; const st = css[at(c, 'style-name')], a = st ? ` style="${esc(st)}"` : '';
    switch (c.localName) {
      case 'p': return `<p${a}>${w(c) || '&#160;'}</p>`; case 'h': { const l = Math.min(3, +at(c, 'outline-level') || 1); return `<h${l}>${w(c)}</h${l}>`; } case 'span': return `<span${a}>${w(c)}</span>`; case 'list': return `<ul>${w(c)}</ul>`; case 'list-item': return `<li>${w(c)}</li>`;
      case 'table': return `<table>${w(c)}</table>`; case 'table-row': return `<tr>${w(c)}</tr>`; case 'table-cell': return `<td>${w(c)}</td>`; case 's': return '&#160;'.repeat(+at(c, 'c') || 1); case 'tab': return '&#160;&#160;&#160;&#160;'; case 'line-break': return '<br/>';
      case 'image': { const h = at(c, 'href'), f = z[h]; return f ? `<img src="data:image/${/png$/i.test(h) ? 'png' : 'jpeg'};base64,${btoa(latin(f))}"/>` : ''; } case 'tracked-changes': case 'annotation': return ''; default: return w(c);
    }
  }).join('');
  return w(first(d, 'text'));
}

function rtf(s) {
  let out = '', st = { b: 0, i: 0, u: 0, skip: 0, uc: 1 }, open = false, eat = 0; const stack = [];
  const put = t => { if (st.skip || !t) return; if (!open) { out += '<p>'; open = true; } out += (st.b ? '<b>' : '') + (st.i ? '<i>' : '') + (st.u ? '<u>' : '') + esc(t) + (st.u ? '</u>' : '') + (st.i ? '</i>' : '') + (st.b ? '</b>' : ''); };
  const cp = new TextDecoder('windows-1252'), re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi; let m;
  while ((m = re.exec(s))) {
    if (m[5] === '{') stack.push({ ...st }); else if (m[5] === '}') st = stack.pop() || st;
    else if (m[1]) { const k = m[1], v = m[2] == null ? 1 : +m[2];
      if (/^(fonttbl|colortbl|stylesheet|info|pict|header|footer|object|themedata|colorschememapping|latentstyles|datastore|listtable|listoverridetable|generator)$/.test(k)) st.skip = 1;
      else if (k === 'par' || k === 'sect') { if (!st.skip) { out += open ? '</p>' : '<p>&#160;</p>'; open = false; } } else if (k === 'line') { if (!st.skip) out += '<br/>'; } else if (k === 'page') { if (!st.skip) { out += (open ? '</p>' : '') + '<div data-break="1"></div>'; open = false; } } else if (k === 'tab' || k === 'cell') put('\u00a0\u00a0\u00a0'); else if (k === 'row') { out += open ? '</p>' : ''; open = false; }
      else if (k === 'b') st.b = v; else if (k === 'i') st.i = v; else if (k === 'ul') st.u = v; else if (k === 'ulnone') st.u = 0; else if (k === 'plain') st.b = st.i = st.u = 0; else if (k === 'uc') st.uc = v; else if (k === 'u') { put(String.fromCharCode(v < 0 ? v + 65536 : v)); eat = st.uc; }
      else { const ch = { emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•' }[k]; if (ch) put(ch); } }
    else if (m[3]) { if (eat) eat--; else put(cp.decode(new Uint8Array([parseInt(m[3], 16)]))); }
    else if (m[4]) { if (m[4] === '*') st.skip = 1; else if (m[4] === '~') put('\u00a0'); else if ('\\{}'.includes(m[4])) put(m[4]); }
    else if (m[6]) { let t = m[6]; if (eat) { const n = Math.min(eat, t.length); t = t.slice(n); eat -= n; } put(t); }
  }
  return out + (open ? '</p>' : '');
}

async function slides(buf) { // text, pictures and solid shapes, at their real positions
  const z = unzipSync(buf), get = p => z[p] ? xml(strFromU8(z[p])) : null, pres = get('ppt/presentation.xml'); if (!pres) throw new Error('This presentation is damaged.');
  const sz = first(pres, 'sldSz'), E = 12700, W = +sz.getAttribute('cx') / E, H = +sz.getAttribute('cy') / E;
  const rels = p => { const q = p.replace(/([^/]+)$/, '_rels/$1.rels'), o = {}; for (const r of find(get(q) || xml('<a/>'), 'Relationship')) { const t = r.getAttribute('Target'); o[r.getAttribute('Id')] = { type: r.getAttribute('Type'), to: t.startsWith('/') ? t.slice(1) : new URL(t, 'http://x/' + p).pathname.slice(1) }; } return o; };
  const theme = get(Object.keys(z).find(k => /theme\/theme1\.xml$/.test(k)) || ''), scheme = {}; for (const c of first(theme, 'clrScheme')?.children || []) scheme[c.localName] = c.firstElementChild?.getAttribute('lastClr') || c.firstElementChild?.getAttribute('val');
  Object.assign(scheme, { tx1: scheme.dk1, bg1: scheme.lt1, tx2: scheme.dk2, bg2: scheme.lt2 });
  const hex = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const color = f => { const s = f && kids(f, 'solidFill')[0]; if (!s) return null; const c = s.firstElementChild, h = c?.localName === 'srgbClr' ? c.getAttribute('val') : scheme[c?.getAttribute('val')]; if (!h) return null; let v = hex(h); const mod = +kids(c, 'lumMod')[0]?.getAttribute('val') / 1e5 || 1, off = +kids(c, 'lumOff')[0]?.getAttribute('val') / 1e5 || 0; return v.map(x => Math.min(1, x * mod + off)); };
  const major = first(first(theme, 'majorFont'), 'latin')?.getAttribute('typeface'), minor = first(first(theme, 'minorFont'), 'latin')?.getAttribute('typeface');
  const pages = [], R = rels('ppt/presentation.xml');
  for (const id of find(pres, 'sldId')) {
    const path = R[[...id.attributes].find(a => a.localName === 'id' && a.prefix)?.value]?.to, d = get(path); if (!d) continue;
    const rel = rels(path), lay = Object.values(rel).find(r => /slideLayout$/.test(r.type))?.to, layout = lay && get(lay), mast = lay && Object.values(rels(lay)).find(r => /slideMaster$/.test(r.type))?.to, master = mast && get(mast);
    const items = [], bg = [d, layout, master].map(x => color(first(x, 'bgPr'))).find(Boolean); if (bg) items.push({ rect: [0, 0, W, H], fill: bg });
    const ph = sp => { const p = first(sp, 'ph'); return p && { type: p.getAttribute('type') || 'body', idx: p.getAttribute('idx') }; };
    const like = (doc2, p) => p && doc2 && find(doc2, 'sp').find(s => { const q = ph(s); return q && (p.idx ? q.idx === p.idx : q.type.replace('ctrT', 't') === p.type.replace('ctrT', 't')) }) || (p && doc2 && find(doc2, 'sp').find(s => ph(s)?.type.replace('ctrT', 't') === p.type.replace('ctrT', 't')));
    const box = n => { const x = first(n, 'xfrm'), o = kids(x, 'off')[0], e = kids(x, 'ext')[0]; return o && e && [+o.getAttribute('x') / E, +o.getAttribute('y') / E, +e.getAttribute('cx') / E, +e.getAttribute('cy') / E]; };
    const walk = async (node, T) => {
      for (const n of node.children) {
        const at = b => [T[0] + b[0] * T[2], T[1] + b[1] * T[3], b[2] * T[2], b[3] * T[3]];
        if (n.localName === 'grpSp') { const x = first(kids(n, 'grpSpPr')[0], 'xfrm'), g = k => { const q = kids(x, k)[0]; return q && [+(q.getAttribute('x') ?? q.getAttribute('cx')) / E, +(q.getAttribute('y') ?? q.getAttribute('cy')) / E]; }, o = g('off'), e = g('ext'), co = g('chOff'), ce = g('chExt'); if (o && ce?.[0] && ce[1]) { const sx = e[0] / ce[0], sy = e[1] / ce[1]; await walk(n, [T[0] + (o[0] - co[0] * sx) * T[2], T[1] + (o[1] - co[1] * sy) * T[3], T[2] * sx, T[3] * sy]); } else await walk(n, T); continue; }
        if (n.localName === 'pic') { const b = box(kids(n, 'spPr')[0]), r = first(n, 'blip')?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed'), f = z[rel[r]?.to]; if (b && f && /\.(png|jpe?g|gif|bmp|tiff?)$/i.test(rel[r].to)) { const q = at(b); items.push({ image: f, box: [q[0], q[1], q[0] + q[2], q[1] + q[3]] }); } continue; }
        if (n.localName === 'graphicFrame') { const b = box(n), rows = find(n, 'tr'); if (!b || !rows.length) continue; const q = at(b), cw = find(n, 'gridCol').map(c => +c.getAttribute('w') / E); let y = q[1]; for (const r of rows) { let x = q[0]; const h = Math.max(+r.getAttribute('h') / E, ...kids(r, 'tc').map(c => find(c, 'p').length * 22 + 6)); kids(r, 'tc').forEach((c, i) => { const f = color(kids(c, 'tcPr')[0]); if (f) items.push({ rect: [x, y, cw[i], h], fill: f }); text(c, [x + 5, y + 3, cw[i] - 10, h - 6], { size: 14, anchor: 't' }); x += cw[i]; }); y += h; } continue; }
        if (n.localName !== 'sp') continue;
        const p = ph(n), a = like(layout, p), m = like(master, p), b = box(kids(n, 'spPr')[0]) || (a && box(kids(a, 'spPr')[0])) || (m && box(kids(m, 'spPr')[0])); if (!b) continue; const q = at(b), f = color(kids(n, 'spPr')[0]); if (f) items.push({ rect: q, fill: f });
        const title = p && /itle$/i.test(p.type), lst = [a, m].map(x => first(first(x, 'lstStyle'), 'defRPr')).filter(Boolean), ms = first(first(master, title ? 'titleStyle' : 'bodyStyle'), 'defRPr'), anchor = [n, a, m].map(x => first(x, 'bodyPr')?.getAttribute('anchor')).find(Boolean) || 't';
        const size = +[...lst, p ? ms : null].map(x => x?.getAttribute('sz')).find(Boolean) / 100 || 18, align = [a, m].map(x => first(first(x, 'lstStyle'), 'lvl1pPr')?.getAttribute('algn')).find(Boolean);
        text(n, [q[0] + 7.2, q[1] + 3.6, q[2] - 14.4, q[3] - 7.2], { size, anchor, align, font: title ? major : minor, color: color(lst[0]) || (p && color(ms)) || null, bullets: p && !title && /^(body|obj)$/.test(p.type) });
      }
    };
    const text = (n, b, o) => {
      const tb = kids(n, 'txBody')[0]; if (!tb) return; const base = o.color || (scheme.dk1 ? hex(scheme.dk1) : [0, 0, 0]), scale = +first(tb, 'normAutofit')?.getAttribute('fontScale') / 1e5 || 1;
      const paras = kids(tb, 'p').map(p => { const pr = kids(p, 'pPr')[0], runs = []; for (const r of p.children) { if (r.localName === 'br') runs.push({ t: ' ', s: null }); if (r.localName !== 'r' && r.localName !== 'fld') continue; const rp = kids(r, 'rPr')[0], tf = first(rp, 'latin')?.getAttribute('typeface'); runs.push({ t: first(r, 't')?.textContent || '', s: { name: (tf && !tf.startsWith('+') ? tf : o.font) || 'Arial', size: (+rp?.getAttribute('sz') / 100 || o.size) * scale, bold: rp?.getAttribute('b') === '1', italic: rp?.getAttribute('i') === '1', underline: rp?.getAttribute('u') === 'sng', color: color(rp) || base } }); }
        const lvl = +pr?.getAttribute('lvl') || 0; runs.forEach((r, i) => r.s ||= runs.find(x => x.s)?.s || { name: 'Arial', size: o.size, color: base }); if (runs.length && (o.bullets && !first(pr, 'buNone') || first(pr, 'buChar') || first(pr, 'buAutoNum')) && runs.some(r => r.t.trim())) runs.unshift({ t: '• ', s: { ...runs[0].s, underline: false } }); return { runs, lvl, align: { ctr: 'center', r: 'right', just: 'justify' }[pr?.getAttribute('algn') || o.align] || 'left' }; });
      if (!paras.some(p => p.runs.some(r => r.t.trim()))) return;
      const guess = p => { const s = Math.max(...p.runs.map(r => r.s.size), 0) || o.size, len = p.runs.reduce((a, r) => a + r.t.length * r.s.size * .5, 0); return Math.max(1, Math.ceil(len / Math.max(20, b[2] - p.lvl * 18))) * s * 1.2; };
      const total = paras.reduce((a, p) => a + guess(p), 0); let y = b[1] + (o.anchor === 'ctr' ? Math.max(0, (b[3] - total) / 2) : o.anchor === 'b' ? Math.max(0, b[3] - total) : 0);
      for (const p of paras) { if (p.runs.some(r => r.t.trim())) items.push({ text: { x: b[0] + p.lvl * 18, y, width: Math.max(20, b[2] - p.lvl * 18), align: p.align, lines: [{ runs: p.runs }] } }); y += guess(p); }
    };
    await walk(first(d, 'spTree'), [0, 0, 1, 1]); pages.push({ w: W, h: H, items });
  }
  if (!pages.length) throw new Error('This presentation has no slides.');
  return { pages };
}
