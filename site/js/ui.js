// Small interface helpers.
export const $ = (s, r = document) => r.querySelector(s);
export const icon = n => `<svg class="i" aria-hidden="true"><use href="icons.svg#${n}"/></svg>`;
export function el(tag, props = {}, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') Object.assign(e.style, v); else if (k === 'html') e.innerHTML = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat().filter(k => k != null && k !== false)); return e;
}
export const btn = (ic, title, fn, cls = '') => el('button.ib' + cls, { type: 'button', title, 'aria-label': title, html: icon(ic), onclick: fn });
export const tbtn = (ic, label, fn, cls = '') => el('button.tb' + cls, { type: 'button', onclick: fn }, ic ? el('span', { html: icon(ic) }) : null, label);
let tt; export function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(() => { t.className = ''; }, err ? 6500 : 3200); }
export function busy(title, note = '') { const b = $('#busy'); b.hidden = !title; if (title) { $('b', b).textContent = title; $('span', b).textContent = note; } }
export function menu(anchor, items) {
  closeMenu(); const m = el('div.menu', { role: 'menu' }, items.map(i => i === '-' ? el('hr') : el('button', { role: 'menuitem', onclick: () => { closeMenu(); i.fn(); } }, el('span', { html: icon(i.icon) }), el('span', {}, i.label, i.note ? el('small', {}, i.note) : null))));
  popup(anchor, m); $('button', m)?.focus(); return m;
}
export function popup(anchor, m) {
  document.body.append(m); m.dataset.pop = 1; const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(r.left, innerWidth - w - 6)) + 'px'; m.style.top = (r.bottom + h + 8 > innerHeight && r.top > h ? r.top - h - 5 : Math.min(r.bottom + 5, Math.max(6, innerHeight - h - 6))) + 'px'; m._anchor = anchor;
}
export function closeMenu() { document.querySelectorAll('[data-pop]').forEach(m => m.remove()); }
addEventListener('pointerdown', e => { document.querySelectorAll('[data-pop]').forEach(m => { if (!m.contains(e.target) && !m._anchor?.contains(e.target)) m.remove(); }); }, true);

export function dialog(title, body, ok = 'OK', collect = () => true) { // resolves with collect(), or null when cancelled
  return new Promise(res => {
    const d = el('dialog'), err = el('p.danger', { role: 'alert', hidden: true });
    const f = el('form', { method: 'dialog', novalidate: true, onsubmit: async e => { e.preventDefault(); try { const v = await collect(d); d.close(); d.remove(); res(v); } catch (x) { err.textContent = x.message; err.hidden = false; } } }, el('h3', {}, title), body, err,
      el('div.btns', {}, el('button.tb', { type: 'button', onclick: () => d.close() }, ok ? 'Cancel' : 'Close'), ok ? el('button.tb.main', { type: 'submit' }, ok) : null));
    d.addEventListener('close', () => { d.remove(); res(null); }); d.append(f); document.body.append(d); d.showModal();
  });
}
export function form(title, fields, ok, check) { // fields: {k, label, type, value, options, hint, half}
  const inputs = {}, rows = []; let pair = null;
  for (const f of fields) {
    if (f.note) { rows.push(el('p', {}, f.note)); continue; } const id = 'f_' + f.k;
    const i = inputs[f.k] = f.type === 'select' ? el('select', { id }, f.options.map(o => el('option', { value: o[0], selected: String(o[0]) === String(f.value) }, o[1]))) : f.type === 'area' ? el('textarea', { id, rows: 3, value: f.value ?? '' }) : el('input', { id, type: f.type || 'text', ...(f.type === 'check' ? { type: 'checkbox', checked: !!f.value } : { value: f.value ?? '' }), min: f.min, max: f.max, step: f.step, placeholder: f.hint, autocomplete: f.type === 'password' ? 'new-password' : 'off' });
    const row = f.type === 'check' ? el('label.f.c', {}, i, f.label) : el('div.f', {}, el('label', { htmlFor: id }, f.label), i);
    if (f.half) { if (pair) { pair.append(row); pair = null; } else rows.push(pair = el('div.two', {}, row)); } else { pair = null; rows.push(row); }
  }
  return dialog(title, rows, ok, async () => { const v = {}; for (const f of fields) if (f.k) v[f.k] = f.type === 'check' ? inputs[f.k].checked : f.type === 'number' || f.type === 'range' ? +inputs[f.k].value : inputs[f.k].value; if (check) { const r = await check(v); if (r !== undefined) return r; } return v; });
}
export const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const rgb2hex = c => '#' + (c?.length === 1 ? [c[0], c[0], c[0]] : c?.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c?.length ? c : [0, 0, 0]).map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
export function download(bytes, name, type = 'application/octet-stream') { const u = URL.createObjectURL(new Blob([bytes], { type })), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
export const coarse = matchMedia('(pointer:coarse)').matches; // fingers: phones and tablets
const drags = new Set(); export const stopDrags = () => drags.forEach(f => f()); // a second finger landed
export const tap = (e, fn) => e.pointerType === 'touch' ? drag(e, null, (x, y, moved, v) => { if (!moved && v.type === 'pointerup') fn(null); }, 10) : fn(e); // a finger may be starting a scroll, so wait until it lifts; fn gets the press only if it can go on as a drag
export function drag(e, move, up, slop = e.pointerType === 'touch' ? 6 : 3) { // pointer drag with capture; up also runs when the drag is cancelled, with v.type 'pointercancel'
  const t = e.currentTarget || e.target, x0 = e.clientX, y0 = e.clientY; let moved = false; t.setPointerCapture?.(e.pointerId);
  const mv = v => { if (v.pointerId !== e.pointerId) return; if (!moved && Math.hypot(v.clientX - x0, v.clientY - y0) < slop) return; moved = true; move?.(v.clientX - x0, v.clientY - y0, v); };
  const end = v => { if (v.pointerId !== e.pointerId) return; t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', end); t.removeEventListener('pointercancel', end); drags.delete(stop); up?.(v.clientX - x0, v.clientY - y0, moved, v); };
  const stop = () => end({ type: 'pointercancel', pointerId: e.pointerId, clientX: x0, clientY: y0 }); drags.add(stop);
  t.addEventListener('pointermove', mv); t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
}
