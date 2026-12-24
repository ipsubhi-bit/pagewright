// Talks to the PDF engine worker.
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const wait = new Map(), handlers = {}; let id = 1, onState = () => {};
let up; export const ready = new Promise((res, rej) => { up = res; worker.addEventListener('error', e => rej(new Error(e.message || 'The PDF engine could not start.'))); });
worker.onmessage = async ({ data: d }) => {
  if (d.ready) return up();
  if (d.ask) { try { worker.postMessage({ answer: d.id, result: await handlers[d.ask](...d.args) }); } catch (e) { worker.postMessage({ answer: d.id, error: e.message }); } return; }
  const p = wait.get(d.id); wait.delete(d.id); if (d.state) onState(d.state);
  d.error ? p.rej(Object.assign(new Error(d.error), { detail: d.stack })) : p.res(d.result);
};
export const answer = (name, fn) => { handlers[name] = fn; };
export const watchState = fn => { onState = fn; };
export const pdf = new Proxy({}, { get: (_, fn) => (...args) => new Promise((res, rej) => { wait.set(id, { res, rej }); worker.postMessage({ id: id++, fn, args }); }) });
