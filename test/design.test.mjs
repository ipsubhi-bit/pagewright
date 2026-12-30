// Checks that the colours in DESIGN.md are the ones the landing page uses.  Run: node test/design.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = f => readFile(new URL('../' + f, import.meta.url), 'utf8');
const colors = (await read('DESIGN.md')).match(/^colors:\r?\n((?: {2}.*\r?\n)+)/m)[1], css = (await read('site/css/home.css')).match(/body:not\(\.open\)\{([^}]*)\}/)[1];
const NAMES = { canvas: 'desk', cell: 'cell', panel: 'panel', card: 'card', raise: 'raise', 'raise-hover': 'raise-2', text: 'text', 'text-secondary': 'ink-2', 'text-muted': 'soft', accent: 'pen', 'accent-soft': 'pen-soft', 'on-accent': 'on-pen', cta: 'cta', 'cta-hover': 'cta-hover', 'on-cta': 'cta-ink', paper: 'paper', hairline: 'hair', 'edge-lit': 'edge-lit' };
const full = h => h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h, listed = [...colors.matchAll(/([\w-]+): "(#\w+)"/g)];
assert.equal(listed.length, Object.keys(NAMES).length);
for (const [, name, hex] of listed) assert.equal(full(css.match(new RegExp(`--${NAMES[name]}:(#\\w+)`))?.[1] || ''), hex, name);
console.log('ok');
