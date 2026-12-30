// In-place rich text editor laid exactly over a paragraph on the page.
import { el, rgb2hex } from './ui.js';
import { cssFamily } from './fonts.js';

export class TextEditor {
  constructor({ layer, k, block, styles, bg, x, y, width, style, onSelect, onCancel }) {
    Object.assign(this, { k, block, onSelect, onCancel, dx: 0, dy: 0, align: block?.align || 'left', width: width || null, leading: null, x, y });
    this.styles = block ? styles.map(s => ({ ...s })) : [style]; this.origCount = block ? styles.length : 0;
    this.reflow = !!block && block.lines.length > 1; this.last = block ? block.lines[0].runs[0].s : 0;
    const dir = block?.dir || [1, 0]; this.dir = dir;
    this.wrap = el('div', { style: { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', zIndex: 4 } });
    this.ed = el('div.editor', { contentEditable: 'true', spellcheck: false, role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Edit text' });
    if (bg) this.ed.style.background = bg;
    const lead = block ? block.leading : style.size * 1.2, sz = block ? block.lines[0].size : style.size; this.size = sz; this.spacing = lead / sz;
    this.left = block ? block.a : x; this.top = block ? block.lines[0].base - lead / 2 - sz * .34 : y;
    this.lead = lead; this.wrap.append(this.ed); layer.append(this.wrap); this.place();
    this.render(block ? block.lines.map((l, i) => ({ src: i, hard: l.hard, pad: ['left', 'justify'].includes(this.align) ? l.a - block.a : 0, fit: l.b - l.a, ch: l.runs.flatMap(r => [...r.t].map(c => ({ c, s: r.s }))) })) : [{ src: null, hard: true, ch: [] }]);
    this.start = JSON.stringify(this.model().map(l => l.ch)); this.box(); this.fit(); document.fonts.ready.then(() => this.fit());
    this.ed.addEventListener('input', () => { this.tidy(); this.changed = true; this.flow(); this.onSelect?.(); });
    this.ed.addEventListener('keydown', e => this.key(e));
    this.ed.addEventListener('paste', e => { e.preventDefault(); this.insert(e.clipboardData.getData('text/plain')); });
    this.ed.addEventListener('drop', e => e.preventDefault());
    this.ed.addEventListener('pointerdown', e => e.stopPropagation());
    this.onSel = () => { const s = getSelection(); if (s.rangeCount && this.ed.contains(s.anchorNode)) { this.range = s.getRangeAt(0).cloneRange(); this.onSelect?.(); } };
    document.addEventListener('selectionchange', this.onSel);
  }
  place() { const [c, s] = this.dir, k = this.k; this.wrap.style.transform = `translate(${this.dx * k}px,${this.dy * k}px) matrix(${c},${s},${-s},${c},0,0)`; this.ed.style.left = this.left * k + 'px'; this.ed.style.top = this.top * k + 'px'; }
  box() {
    const st = this.ed.style, B = this.block, multi = this.width || (B && B.lines.length > 1) || (this.align !== 'left' && B);
    st.fontSize = this.size * this.k + 'px'; st.lineHeight = B ? this.lead * this.k + 'px' : this.spacing; st.textAlign = this.align === 'justify' ? 'left' : this.align;
    st.minWidth = (B ? (B.b - B.a) * this.k : 12) + 'px'; st.width = this.width ? this.width * this.k + 'px' : multi ? (B.b - B.a) * this.k + 'px' : ''; st.whiteSpace = this.width ? 'pre-wrap' : 'pre';
  }
  css(s) { return { fontFamily: cssFamily(s), fontSize: s.size * this.k + 'px', color: rgb2hex(s.color), fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal', textDecoration: [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ') || 'none' }; }
  span(t, i) { const e = el('span', { style: this.css(this.styles[i]) }, t); e.dataset.s = i; return e; }
  render(lines) {
    this.ed.replaceChildren(...lines.map(l => {
      const d = el('div'); d.dataset.src = l.src ?? ''; d.dataset.hard = l.hard ? 1 : 0; if (l.pad) { d.style.paddingLeft = l.pad * this.k + 'px'; d.dataset.pad = l.pad; } if (l.fit) d.dataset.fit = l.fit; if (l.ls) { d.style.letterSpacing = l.ls; }
      let i = 0; while (i < l.ch.length) { let j = i, t = ''; while (j < l.ch.length && l.ch[j].s === l.ch[i].s) t += l.ch[j++].c; d.append(this.span(t, l.ch[i].s)); i = j; }
      if (!l.ch.length) { const s = this.span('', l.s ?? this.last); s.append(el('br')); d.append(s); } return d;
    }));
  }
  fit() { // stretch the on-screen look-alike font to the true width of each original line
    if (this.changed) return;
    for (const d of this.ed.children) { if (!d.dataset.fit) continue; d.style.letterSpacing = '0'; const w = [...d.children].reduce((a, s) => a + s.offsetWidth, 0), n = d.textContent.length; if (w && n > 1) d.style.letterSpacing = Math.max(-2, Math.min(3, (d.dataset.fit * this.k - w) / n)) + 'px'; }
  }
  flow() { // show long lines wrapped while typing, as they will be when finished
    if (!this.reflow || this.width || !this.block) return; const w = (this.block.b - this.block.a) * this.k;
    for (const d of this.lines()) { const used = [...d.children].reduce((a, s) => a + s.getClientRects().length > 1 ? 1e9 : a + s.offsetWidth, 0); if (used > w + 5) { d.style.letterSpacing = ''; d.style.whiteSpace = 'pre-wrap'; } }
  }
  lines() { return [...this.ed.childNodes].filter(n => n.nodeType === 1 && n.tagName !== 'BR' && n.tagName !== 'SPAN'); }
  tidy() {
    const seen = new Map(); if (!this.lines().length) { const t = this.ed.textContent; this.render([{ src: null, hard: true, ch: [...t].map(c => ({ c, s: this.last })) }]); this.caretEnd(); return; }
    for (const d of this.lines()) { const s = d.dataset.src; if (s !== '' && s !== undefined && seen.has(s)) { const p = seen.get(s); d.dataset.hard = p.dataset.hard; p.dataset.hard = 1; d.dataset.src = ''; d.style.paddingLeft = ''; delete d.dataset.pad; } seen.set(s, d); if (s === '' && d.previousSibling?.dataset?.src === '') d.previousSibling.dataset.hard = 1; }
  }
  model() {
    return this.lines().map(d => { const ch = [], w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const s = +(n.parentElement.closest('[data-s]')?.dataset.s ?? this.last); for (const c of n.data.replace(/\u00a0/g, ' ').replace(/[\n\u200b]/g, '')) ch.push({ c, s }); }
      return { src: d.dataset.src ? +d.dataset.src : null, hard: d.dataset.hard === '1', pad: +d.dataset.pad || 0, fit: +d.dataset.fit || 0, ls: d.style.letterSpacing, s: +(d.querySelector('[data-s]')?.dataset.s ?? this.last), ch }; });
  }
  pos(node, off) { const L = this.lines(); let li = L.findIndex(d => d.contains(node)); if (li < 0) return node === this.ed ? [Math.min(off, L.length - 1), 0] : [0, 0]; const r = document.createRange(); r.setStart(L[li], 0); r.setEnd(node, off); return [li, [...r.toString()].length]; }
  sel() { const r = this.range; if (!r || !this.ed.contains(r.startContainer)) return null; return [this.pos(r.startContainer, r.startOffset), this.pos(r.endContainer, r.endOffset)]; }
  setSel(a, b) {
    const pt = ([li, o]) => { const d = this.lines()[li], w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let n, last = d; while ((n = w.nextNode())) { const c = [...n.data]; if (o <= c.length) return [n, c.slice(0, o).join('').length]; o -= c.length; last = n; } return [last, last.data?.length || 0]; };
    const r = document.createRange(); r.setStart(...pt(a)); r.setEnd(...pt(b)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); this.range = r.cloneRange();
  }
  derive(i, patch) {
    const s = { ...this.styles[i], ...patch };
    if ('family' in patch || 'device' in patch) { delete s.font; delete s.name; delete s[patch.family ? 'device' : 'family']; }
    if (('bold' in patch && patch.bold !== !!this.styles[i].bold) || ('italic' in patch && patch.italic !== !!this.styles[i].italic)) delete s.font;
    const j = JSON.stringify(s), at = this.styles.findIndex(x => JSON.stringify(x) === j); return at >= 0 ? at : this.styles.push(s) - 1;
  }
  apply(patch) { // to the selection, or to everything when nothing is selected
    const sel = this.sel(), m = this.model(), all = !sel || (sel[0][0] === sel[1][0] && sel[0][1] === sel[1][1]);
    m.forEach((l, li) => { l.ch.forEach((c, i) => { if (all || ((li > sel[0][0] || (li === sel[0][0] && i >= sel[0][1])) && (li < sel[1][0] || (li === sel[1][0] && i < sel[1][1])))) c.s = this.derive(c.s, patch); }); if (!l.ch.length && all) l.s = this.derive(l.s, patch); });
    if (all) this.last = this.derive(this.last, patch); this.render(m); this.changed = true; if (sel) this.setSel(...sel); this.onSelect?.();
  }
  current() { const r = this.range; let n = r?.startContainer; if (n && r.startContainer !== r.endContainer && r.startOffset === (n.data?.length ?? -1)) n = r.endContainer; const e = n && (n.nodeType === 3 ? n.parentElement : n), s = e?.closest?.('[data-s]') || e?.querySelector?.('[data-s]'); return this.styles[+(s?.dataset.s ?? this.last)]; }
  setAlign(a) { this.align = a; this.alignChanged = true; if (!this.block && !this.width) { /* grows from its left edge */ } this.box(); }
  setWidth(w) { this.width = Math.max(20, w); this.reflow = true; for (const d of this.ed.children) d.style.letterSpacing = ''; this.box(); }
  setSpacing(v) { // line spacing, as a multiple of the text size; the first line stays where it is
    this.spacing = v; this.spacingChanged = true; if (this.block) { this.lead = v * this.size; this.top = this.block.lines[0].base - this.lead / 2 - this.size * .34; } this.place(); this.box();
  }
  toggleList(kind) { // puts a bullet or number before every paragraph, or takes it away again
    const m = this.model(), mark = /^\s*(?:([•◦▪‣])|\d+[.)])\s+/, starts = m.filter((l, i) => (!i || m[i - 1].hard) && l.ch.some(c => c.c.trim())), text = l => l.ch.map(c => c.c).join('');
    const on = starts.length && starts.every(l => { const x = mark.exec(text(l)); return x && !!x[1] === (kind === 'bullet'); });
    starts.forEach((l, i) => { const old = mark.exec(text(l)); if (old) l.ch.splice(0, [...old[0]].length); if (!on) l.ch.unshift(...[...(kind === 'bullet' ? '• ' : `${i + 1}. `)].map(c => ({ c, s: l.ch[0]?.s ?? this.last }))); l.ls = ''; });
    this.render(m); this.changed = true; this.flow(); this.caretEnd(); this.onSelect?.();
  }
  insert(t) { const parts = t.replace(/\r/g, '').split('\n'); parts.forEach((p, i) => { if (i) document.execCommand('insertParagraph'); if (p) document.execCommand('insertText', false, p); }); }
  key(e) {
    e.stopPropagation(); const mod = e.ctrlKey || e.metaKey, c = this.current();
    if (e.key === 'Escape') { e.preventDefault(); this.onCancel?.(); }
    else if (mod && 'biu'.includes(e.key.toLowerCase())) { e.preventDefault(); const p = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]; this.apply({ [p]: !c[p] }); }
    else if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
    else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); document.execCommand('insertParagraph'); }
  }
  focus(cx, cy) {
    this.ed.focus({ preventScroll: true }); let r = null;
    if (cx != null) { if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(cx, cy); if (p && this.ed.contains(p.offsetNode)) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); } } else r = document.caretRangeFromPoint?.(cx, cy); }
    if (r && this.ed.contains(r.startContainer)) { r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); this.range = r.cloneRange(); } else this.caretEnd();
  }
  caretEnd() { const r = document.createRange(); r.selectNodeContents(this.ed.lastElementChild?.lastElementChild || this.ed); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); this.range = r.cloneRange(); }
  result() {
    const m = this.model(), out = i => i < this.origCount ? i : this.styles[i];
    const lines = m.map(l => ({ src: l.src, hard: l.hard, runs: l.ch.length ? l.ch.reduce((o, c) => { const p = o.at(-1); if (p && p.i === c.s) p.t += c.c; else o.push({ i: c.s, t: c.c }); return o; }, []).map(r => ({ t: r.t, s: out(r.i) })) : [{ t: '', s: out(l.s) }] }));
    return { lines, empty: !m.some(l => l.ch.some(c => c.c.trim())), edited: JSON.stringify(m.map(l => l.ch)) !== this.start };
  }
  remove() { document.removeEventListener('selectionchange', this.onSel); this.wrap.remove(); }
}
