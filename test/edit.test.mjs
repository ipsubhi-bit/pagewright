// Edits the sample, itself a PDF saved by Pagewright, and checks that nothing else on the page changes.  Run: node test/edit.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const waiting = new Map(); let id = 1;
globalThis.self = { postMessage: d => { if (d.ask) return self.onmessage({ data: { answer: d.id, result: null } }); const p = waiting.get(d.id); if (p) { waiting.delete(d.id); d.error ? p.rej(new Error(d.error)) : p.res(d.result); } } };
const web = globalThis.fetch; globalThis.fetch = async u => String(u).startsWith('file:') ? new Response(await readFile(fileURLToPath(u))) : web(u);
await import('../site/js/worker.js');
const call = (fn, ...args) => new Promise((res, rej) => { waiting.set(id, { res, rej }); self.onmessage({ data: { id: id++, fn, args } }); });

const text = b => b.lines.map(l => l.runs.map(r => r.t).join('')).join('\n'), START = 'Click this';
const page = async () => (await call('text', 0)).blocks, para = async () => (await page()).find(b => text(b).startsWith(START)), others = async () => (await page()).filter(b => !text(b).startsWith(START)).map(text).sort();
const open = async () => call('open', new Uint8Array(await readFile(new URL('../site/sample.pdf', import.meta.url))), 'sample.pdf');
const type = async more => { const b = await para(), lines = b.lines.map((l, i) => ({ src: i, hard: l.hard, runs: l.runs.map(r => ({ ...r })) })); lines.at(-1).runs.at(-1).t += more; await call('editBlocks', 0, [{ id: b.id, reflow: true, lines }]); };

// moving and typing leave the rest of the page alone, also in the saved file
await open(); const before = await others();
await call('editBlocks', 0, [{ id: (await para()).id, dx: 3, dy: 0 }]); await type(' And more.'); await type(' And more.');
assert.deepEqual(await others(), before);
await call('open', await call('save', { protect: false }), 'again.pdf'); assert.deepEqual(await others(), before);

// a paragraph stays one box whichever line is changed, also in the saved file and after undo
for (const [k, from, to] of [[0, 'typing', 'typinq'], [1, 'stay', 'stax'], [2, 'width', 'widlh']]) {
  await open(); const b = await para(), want = text(b).replace(from, to);
  const change = async () => { const b = await para(), lines = b.lines.map((l, i) => ({ src: i, hard: l.hard, runs: l.runs.map(r => ({ ...r })) })); for (const r of lines[k].runs) r.t = r.t.replace(from, to); await call('editBlocks', 0, [{ id: b.id, reflow: true, lines }]); };
  await change(); assert.equal(text(await para()), want);
  await call('undo'); assert.equal(text(await para()), text(b)); await call('redo'); assert.equal(text(await para()), want);
  await call('open', await call('save', { protect: false }), 'again.pdf'); assert.equal(text(await para()), want); assert.deepEqual(await others(), before);
  await call('pages', 'duplicate', [0]); assert.ok((await call('text', 1)).blocks.some(b => text(b) === want));
  await type(' ' + 'More words to wrap. '.repeat(8)); assert.ok((await para()).lines.length > 3); assert.deepEqual(await others(), before);
}

// line spacing moves the lines, keeps the words, stays one paragraph that re-wraps, and can be undone
await open(); const b0 = await para();
await call('editBlocks', 0, [{ id: b0.id, leading: 22 }]);
const b1 = await para(); assert.equal(text(b1), text(b0)); assert.ok(Math.abs(b1.leading - 22) < .1); assert.ok(Math.abs(b1.lines[0].base - b0.lines[0].base) < .1);
await type(' ' + 'More words to wrap. '.repeat(8)); const b2 = await para(); assert.ok(b2.lines.length > b1.lines.length); assert.ok(Math.abs(b2.leading - 22) < .1); assert.deepEqual(await others(), before);
await call('undo'); await call('undo'); assert.equal((await para()).leading.toFixed(2), b0.leading.toFixed(2));

// a bold version of a font written by Pagewright comes from the same family
await open(); { const d = await call('text', 0), b = d.blocks.find(b => text(b).startsWith(START)); await call('editBlocks', 0, [{ id: b.id, reflow: true, lines: b.lines.map((l, i) => ({ src: i, hard: l.hard, runs: l.runs.map(r => ({ t: r.t, s: { ...d.styles[r.s], font: undefined, bold: true } })) })) }]); }
{ const d = await call('text', 0), b = d.blocks.find(b => text(b).startsWith(START)); assert.deepEqual([...new Set(b.lines.flatMap(l => l.runs.map(r => d.styles[r.s].name)))], ['Carlito']); }
console.log('ok'); process.exit(0);
