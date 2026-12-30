// Saves the open document in other formats.
import { zipSync, strToU8 } from '../vendor/fflate.js';
import { script } from './fonts.js';
import { pdf } from './rpc.js';

const esc = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = c => c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');

export async function images(pages, fmt, dpi, step) {
  const files = {}; for (const [i, n] of pages.entries()) { step(i, pages.length); files[`page-${String(n + 1).padStart(3, '0')}.${fmt}`] = fmt === 'svg' ? await pdf.exportSVG(n) : await pdf.exportImage(n, dpi, fmt); }
  const k = Object.keys(files); return k.length === 1 ? { bytes: files[k[0]], ext: fmt } : { bytes: zipSync(files, { level: 0 }), ext: 'zip' };
}
export async function pictures(pages, step) { // every picture in the file once, however often it is used
  const all = []; for (const [i, n] of pages.entries()) { step(i, pages.length); for (const b of await pdf.pictures(n)) if (!all.some(a => a.length === b.length && a.every((v, j) => v === b[j]))) all.push(b); }
  if (!all.length) throw new Error('There are no pictures in this file.');
  return { count: all.length, bytes: zipSync(Object.fromEntries(all.map((b, i) => [`picture-${String(i + 1).padStart(3, '0')}.png`, b])), { level: 0 }) };
}
export async function text(pages, step) { const out = []; for (const [i, n] of pages.entries()) { step(i, pages.length); out.push(await pdf.exportText(n)); } return { bytes: strToU8(out.join('\n\n')), ext: 'txt' }; }
export async function html(pages, step) { const out = []; for (const [i, n] of pages.entries()) { step(i, pages.length); out.push(await pdf.exportHTML(n)); } return { bytes: strToU8(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{background:#ddd}div{background:#fff;margin:1em auto}</style></head><body>${out.join('\n')}</body></html>`), ext: 'html' }; }

export async function docx(pages, step) {
  const sizes = await pdf.sizes(), media = {}, rels = []; let body = '', pic = 0; const tw = v => Math.max(0, Math.round(v * 20));
  for (const [i, n] of pages.entries()) {
    step(i, pages.length); const t = await pdf.text(n), [W, H] = sizes[n], items = [...t.blocks.map(b => ({ y: b.bbox[1], b })), ...t.images.map(m => ({ y: m.bbox[1], m }))].sort((a, b) => a.y - b.y), left = Math.max(18, Math.min(72, ...t.blocks.map(b => b.bbox[0]))); let prev = 36;
    for (const { b, m } of items) {
      if (m) {
        const w = m.bbox[2] - m.bbox[0], h = m.bbox[3] - m.bbox[1]; if (w < 4 || h < 4) continue; pic++; media[`word/media/image${pic}.png`] = await pdf.imageBytes(n, m.id); rels.push(`<Relationship Id="rImg${pic}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${pic}.png"/>`);
        const k = Math.min(1, (W - left * 2) / w), cx = Math.round(w * k * 12700), cy = Math.round(h * k * 12700);
        body += `<w:p><w:pPr><w:ind w:left="${tw(m.bbox[0] - left)}"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pic}" name="Picture ${pic}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${pic}" name="image${pic}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${pic}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`; prev = m.bbox[3]; continue;
      }
      let runs = '', fresh = true; const gap = Math.max(0, Math.min(60, b.bbox[1] - prev)); prev = b.bbox[3];
      const flush = () => { body += `<w:p><w:pPr><w:spacing w:before="${fresh ? tw(gap) : 0}" w:after="0" w:line="${Math.round(Math.max(1, b.leading / b.lines[0].size) * 208)}" w:lineRule="auto"/><w:ind w:left="${b.align === 'center' || b.align === 'right' ? 0 : tw(b.bbox[0] - left)}"/><w:jc w:val="${b.align === 'justify' ? 'both' : b.align}"/></w:pPr>${runs}</w:p>`; runs = ''; fresh = false; };
      b.lines.forEach((l, li) => {
        l.runs.forEach((r, ri) => { const s = t.styles[r.s]; let x = r.t; if (ri === l.runs.length - 1 && !l.hard && !/[\s-]$/.test(x)) x += ' '; const f = esc(s.name); runs += `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>${s.bold ? '<w:b/>' : ''}${s.italic ? '<w:i/>' : ''}${s.strike ? '<w:strike/>' : ''}<w:color w:val="${hex(s.color)}"/><w:sz w:val="${Math.max(2, Math.round(s.size * 2))}"/>${s.underline ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`; });
        if (l.hard) flush();
      }); if (runs) flush();
    }
    const last = i === pages.length - 1, sect = `<w:sectPr><w:pgSz w:w="${tw(W)}" w:h="${tw(H)}"${W > H ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="720" w:bottom="500" w:left="${tw(left)}" w:right="${tw(Math.min(left, 54))}" w:header="300" w:footer="300" w:gutter="0"/></w:sectPr>`; body += last ? sect : `<w:p><w:pPr>${sect}</w:pPr></w:p>`;
  }
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return { ext: 'docx', bytes: zipSync({
    '[Content_Types].xml': strToU8(`${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': strToU8(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`),
    'word/document.xml': strToU8(`${X}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}</w:body></w:document>`), ...media }) };
}

export async function xlsx(pages, step) { // rows by height on the page, columns by left edge
  await script('vendor/xlsx.full.min.js'); const X = window.XLSX, wb = X.utils.book_new();
  for (const [i, n] of pages.entries()) {
    step(i, pages.length); const t = await pdf.text(n), cells = t.blocks.flatMap(b => b.lines.map(l => ({ x: l.a, x1: l.b, y: l.base, s: l.size, t: l.runs.map(r => r.t).join('') }))).sort((a, b) => a.y - b.y), rows = [];
    for (const c of cells) { const r = rows.at(-1); if (r && Math.abs(r.y - c.y) < c.s * .5) r.c.push(c); else rows.push({ y: c.y, c: [c] }); }
    const multi = rows.filter(r => r.c.length > 1), spans = []; for (const c of multi.flatMap(r => r.c).sort((a, b) => a.x - b.x)) { const s = spans.at(-1); if (s && c.x < s[1] - 1) s[1] = Math.max(s[1], c.x1); else spans.push([c.x, c.x1]); }
    const col = c => { let k = 0; spans.forEach((s, j) => { if (c.x >= s[0] - 2) k = j; }); return k; };
    const grid = rows.map(r => { const o = []; for (const c of r.c.sort((a, b) => a.x - b.x)) { const k = r.c.length > 1 ? col(c) : Math.min(col(c), spans.length); const v = c.t.trim(), num = /^-?[\d,]*\.?\d+$/.test(v) && !/^0\d/.test(v) ? +v.replace(/,/g, '') : v; o[k] = o[k] == null ? num : o[k] + ' ' + v; } return o; });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(grid.length ? grid : [['']]), 'Page ' + (n + 1));
  }
  return { bytes: new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' })), ext: 'xlsx' };
}
