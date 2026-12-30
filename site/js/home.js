// The landing page: the working demo, the scroll motion (GSAP) and the paper at the end (WebGL). The editor does not depend on this file.
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], still = matchMedia('(prefers-reduced-motion:reduce)'), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const OLD = 'The reading room is open from nine to five, Monday to Friday.', NEW = $('.d-edit').dataset.full;

/* ---------- the demo window: one timeline, and each tab is a place in it ---------- */
function demo(gsap, ScrollTrigger) {
  const win = $('#demo'), edit = $('.d-edit'), text = edit.firstElementChild, cur = $('.w-cur'), tabs = $$('.w-tabs button'), play = $('#demo-play'), typed = { n: 0 };
  const at = (q, fx = .5, fy = .5) => { let e = $(q), x = e.offsetWidth * fx, y = e.offsetHeight * fy; for (; e && !e.classList.contains('w-body'); e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x, y }; }; // offsets, because the window itself is tilted
  const to = (q, fx, fy, o) => ({ x: () => at(q, fx, fy).x, y: () => at(q, fx, fy).y, duration: .8, ...o }), press = { scale: .8, duration: .1, repeat: 1, yoyo: true, ease: 'power2.out' };
  const show = () => { const n = Math.round(typed.n), t = tl.time(); text.textContent = n ? NEW.slice(0, n) : OLD; edit.classList.toggle('live', t > 1 && t < 5); edit.classList.toggle('all', !n && t > 1); const s = tl.currentLabel() || 'edit'; if (win.dataset.step !== s) { win.dataset.step = s; mark(); } };
  const mark = () => tabs.forEach(b => b.setAttribute('aria-pressed', b.dataset.go === win.dataset.step));
  const tl = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 2, repeatRefresh: true, defaults: { ease: 'power3.inOut' }, onUpdate: () => show() });
  tl.set(cur, { x: () => $('.w-body').offsetWidth * .72, y: () => $('.w-body').offsetHeight * .8, autoAlpha: 1 }, 0)
    .addLabel('edit', 0).to(cur, to('.d-edit', .42, .3), .15).to(cur, press, .95).to(typed, { n: NEW.length, duration: 3, ease: 'none' }, 1.7)
    .addLabel('comment', 5.2).to(cur, to('.w-page mark', .02, .3), 5.3).fromTo('.w-page mark', { backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%', duration: 1.3, ease: 'power1.inOut' }, 6.2).to(cur, to('.w-page mark', .95, .8, { duration: 1.3, ease: 'power1.inOut' }), 6.2)
    .addLabel('sign', 8.1).to(cur, to('.d-sign', .04, .4), 8.2).fromTo('.d-sign path', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.5, ease: 'power1.inOut' }, 9.1).to(cur, to('.d-sign', .98, .35, { duration: 1.5, ease: 'power1.inOut' }), 9.1)
    .addLabel('protect', 11.2).to(cur, to('.w-page s', 0, .5), 11.3).fromTo('.w-page s', { backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%', duration: .7, ease: 'power2.out' }, 12.2).to(cur, to('.w-page s', 1, .6, { duration: .7, ease: 'power2.out' }), 12.2).to(cur, { autoAlpha: 0, duration: .3 }, 14);
  const ENDS = { edit: 4.8, comment: 7.9, sign: 10.9, protect: 14.5 }; let held = still.matches, near = false;
  const run = () => { tl.paused(held || !near || document.hidden); play.innerHTML = `<svg class="i" aria-hidden="true"><use href="icons.svg#${held ? 'play' : 'pause'}"/></svg>`; play.title = held ? 'Play the demo' : 'Pause the demo'; play.setAttribute('aria-label', play.title); };
  tabs.forEach(b => { b.onclick = () => { if (still.matches) { win.dataset.step = b.dataset.go; mark(); return; } held = false; tl.seek(b.dataset.go, false); run(); }; });
  mark(); if (still.matches) return; // the page as written is the finished document
  play.hidden = false; play.onclick = () => { held = !held; run(); };
  const io = new IntersectionObserver(([e]) => { near = e.isIntersecting; run(); }, { threshold: .25 }); setTimeout(() => io.observe(win), 900); document.addEventListener('visibilitychange', run); tl.time(.01); tl.pause();
}

/* ---------- scroll motion ---------- */
function motion(gsap, ScrollTrigger, SplitText) {
  gsap.defaults({ ease: 'power3.out', duration: .8 }); const enter = (trigger, start = 'top 82%') => ({ trigger, start, once: true });
  gsap.fromTo('.win', { rotateX: 9, scale: .975 }, { rotateX: 0, scale: 1, ease: 'none', scrollTrigger: { trigger: '.stage', start: 'top 85%', end: 'top 15%', scrub: .6 } });
  for (const h of $$('#home>section:not(.hero,.private)>h2')) gsap.from(h, { y: 28, autoAlpha: 0, scrollTrigger: enter(h, 'top 88%') });
  // the panel arrives as one piece; after that only its pictures move, each doing what its caption says
  for (const q of ['.cells', '.all', '#formats dl']) gsap.from(q, { y: 36, autoAlpha: 0, duration: .9, scrollTrigger: enter(q, 'top 90%') });
  const scene = q => gsap.timeline({ scrollTrigger: enter(q, 'top 68%'), delay: .15 }), face = $('.i-edit p'), label = $('.i-edit b');
  const faces = [['Cousine', '"Courier New","Liberation Mono",monospace'], ['Arimo', 'Arial,"Liberation Sans",sans-serif'], ['Tinos', 'var(--serif)']], fonts = scene('.i-edit'); faces.forEach(([n, f], i) => fonts.call(() => { label.textContent = n; face.style.fontFamily = f; }, null, .3 + i * .7));
  scene('.i-note').from('.i-note .mk', { scaleX: 0, transformOrigin: '0 0', duration: .7, ease: 'power2.inOut' }).from('.bubble', { scale: .92, autoAlpha: 0, y: 8, transformOrigin: '0 100%', duration: .4 }, '-=.15');
  scene('.i-sign').from('.i-sign path', { strokeDashoffset: 1, duration: 1.5, ease: 'power1.inOut' });
  const [, b, c] = $$('.i-pages>div'), gap = () => c.offsetLeft - b.offsetLeft, swap = { duration: .9, ease: 'power3.inOut' }; // printed as 1 3 2 4, then put in order
  scene('.i-pages').to(b, { ...swap, x: gap }, .3).to(b, { y: -26, rotate: 4, duration: .45, ease: 'power2.out', repeat: 1, yoyo: true }, .3).to(c, { ...swap, x: () => -gap() }, .38);
  scene('.i-hide').from('.i-hide s', { scaleX: 0, transformOrigin: '0 0', duration: .5, stagger: .28 });
  const words = $$('.i-scan .sheet span'); scene('.i-scan').fromTo('.beam', { y: 60, opacity: 1 }, { y: 250, duration: 1.7, ease: 'none' }).to('.beam', { opacity: 0, duration: .3 }).from(words, { backgroundColor: '#1b49d600', boxShadow: '0 0 0 1.5px #1b49d600', duration: .25, stagger: { amount: 1.1 } }, .3);
  // the promise is read out word by word as it scrolls past
  const lit = SplitText.create('.private h2', { type: 'words' }); gsap.from(lit.words, { opacity: .16, stagger: .1, ease: 'none', scrollTrigger: { trigger: '.private h2', start: 'top 80%', end: 'top 32%', scrub: .4 } });
  gsap.from('.private>div>p', { y: 24, autoAlpha: 0, stagger: .09, scrollTrigger: enter('.private>div', 'top 88%') });
  gsap.from('.end .way', { y: 20, autoAlpha: 0, delay: .1, scrollTrigger: enter('.end .way', 'top 95%') });
  document.fonts.ready.then(() => ScrollTrigger.refresh());
}
const { gsap, ScrollTrigger, SplitText } = window;
if (gsap && ScrollTrigger && SplitText) {
  gsap.registerPlugin(ScrollTrigger, SplitText); demo(gsap, ScrollTrigger); if (!still.matches) (window.requestIdleCallback || setTimeout)(() => { if (!document.body.classList.contains('open')) motion(gsap, ScrollTrigger, SplitText); }); // the first screen does not need it, so it waits its turn
  new MutationObserver((_, o) => { if (document.body.classList.contains('open')) { o.disconnect(); ScrollTrigger.killAll(); gsap.globalTimeline.clear(); } }).observe(document.body, { attributeFilter: ['class'] }); // a file is open: leave the processor to the editor
} else $('.w-tabs').hidden = true; // the script did not load: the window stays as a finished picture

/* ---------- what is printed on the sheets ---------- */
const light = matchMedia('(pointer:coarse)').matches, FINE = light ? .5 : 1; // phones and tablets: smaller drawings and no typing, since every change sends the whole sheet to the GPU
const W = 1024, H = 1448, M = 112, PEN = '#1b49d6', INK = '#16171a';
const sheet = () => { const c = document.createElement('canvas'); c.width = W * FINE; c.height = H * FINE; const g = c.getContext('2d'); g.scale(FINE, FINE); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = INK; g.textBaseline = 'alphabetic'; return g; };
const serif = (px, b = '') => `${b} ${px}px tinos, serif`;
function para(g, text, y, size = 40, mark) { // word-wraps, returns the next baseline; mark = [from, to] characters to select
  g.font = serif(size); const lead = size * 1.42, words = text.match(/\S+\s*/g) || []; let x = M, at = 0;
  for (const w of words) {
    if (x > M && x + g.measureText(w.trimEnd()).width > W - M) { x = M; y += lead; }
    const wide = g.measureText(w).width; if (mark && at >= mark[0] && at < mark[1]) { g.fillStyle = PEN + '40'; g.fillRect(x, y - size * .95, wide, size * 1.25); g.fillStyle = INK; }
    g.fillText(w, x, y); x += wide; at += w.length;
  }
  return { x, y, next: y + lead };
}
const front = sheet();
function drawFront(n) { // n: null = as printed, -1 = sentence selected, 0… = characters typed so far
  const g = front; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = INK;
  g.font = serif(112, 'bold'); g.fillText('Opening hours', M, 260); g.fillRect(M, 312, W - 2 * M, 4);
  const text = n == null || n < 0 ? OLD : NEW.slice(0, n), top = 410, p = para(g, text, top, 52, n === -1 && [0, OLD.length]);
  if (n != null) {
    const x = M - 22, y = top - 66, w = W - 2 * M + 44, h = p.y - top + 94; g.strokeStyle = PEN; g.lineWidth = 4; g.strokeRect(x, y, w, h);
    for (const [a, b] of [[0, 0], [w / 2, 0], [w, 0], [0, h], [w / 2, h], [w, h]]) { g.fillStyle = '#fff'; g.fillRect(x + a - 9, y + b - 9, 18, 18); g.lineWidth = 3; g.strokeRect(x + a - 9, y + b - 9, 18, 18); }
    if (n >= 0) { g.fillStyle = PEN; g.fillRect(p.x + 3, p.y - 46, 5, 60); } g.fillStyle = INK;
  }
  let q = para(g, 'Bags and coats can be left at the front desk. Please keep hold of your ticket until you leave the building.', p.next + 44, 40);
  q = para(g, 'Tables by the window are for quiet work. Groups are welcome in the hall downstairs, where talking is fine.', q.next + 28, 40);
  q = para(g, 'Ask any member of staff if you need a lamp, a magnifier or a hand with the scanner.', q.next + 28, 40);
}
function drawForm() {
  const g = sheet(); g.font = serif(84, 'bold'); g.fillText('Reader’s card', M, 240); g.font = serif(34); g.strokeStyle = '#9aa8a4'; g.lineWidth = 3;
  ['Name', 'Address', 'Telephone', 'Card number'].forEach((t, i) => { const y = 360 + i * 150; g.fillText(t, M, y); g.strokeRect(M, y + 20, W - 2 * M, 72); });
  g.fillText('Signature', M, 1010); g.fillRect(M, 1200, 520, 3); g.strokeStyle = PEN; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(M + 20, 1170); g.bezierCurveTo(200, 990, 270, 1040, 220, 1160); g.bezierCurveTo(260, 1080, 330, 1080, 320, 1150); g.bezierCurveTo(380, 1060, 420, 1120, 410, 1160); g.bezierCurveTo(470, 1100, 540, 1130, 610, 1090); g.stroke(); return g;
}
function drawPlan() {
  const g = sheet(); g.font = serif(84, 'bold'); g.fillText('Finding your way', M, 240); g.strokeStyle = INK; g.lineWidth = 8; g.strokeRect(M, 320, W - 2 * M, 560); g.beginPath(); g.moveTo(520, 320); g.lineTo(520, 560); g.moveTo(520, 660); g.lineTo(520, 880); g.moveTo(520, 610); g.lineTo(W - M, 610); g.stroke();
  g.fillStyle = PEN + '30'; g.fillRect(M + 4, 324, 404, 552); g.fillStyle = INK; g.font = serif(38); g.fillText('Reading room', 200, 610); g.fillText('Front desk', 630, 475); g.fillText('Hall stairs', 630, 755);
  para(g, 'Come in by the main door and turn left. The lift is behind the front desk and stops at every floor.', 980, 40); return g;
}

/* ---------- WebGL ---------- */
const VS = `#version 300 es
in vec2 p;uniform vec3 rot,off;uniform float size,curl,asp,grow;out vec2 uv;out vec3 nrm;
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
void main(){uv=p;vec3 q=vec3((p.x-.5)*grow,(.5-p.y)*1.414*grow,0),n=vec3(0,0,1);
 // roll the bottom right corner around a cylinder
 vec2 d=normalize(vec2(1.,-.75));float R=.15,s=dot(q.xy,d)-(dot(vec2(.5,-.707),d)-curl);
 if(curl>0.&&s>0.){float a=min(s/R,3.1416),along=sin(a)*R-max(0.,s-3.1416*R);q.xy+=d*(along-s);q.z=(1.-cos(a))*R;n=vec3(-sin(a)*d,cos(a));}
 mat3 m=rz(rot.z)*rx(rot.x)*ry(rot.y);q=m*q*size+off;nrm=m*n;float w=4.-q.z;gl_Position=vec4(q.x*4./asp,q.y*4.,-q.z*.2*w,w);}`;
const FS = `#version 300 es
precision highp float;in vec2 uv;in vec3 nrm;uniform sampler2D tex;uniform float shade,grow;out vec4 o;
void main(){if(shade>0.){vec2 e=.5*grow-abs(uv-.5)*grow,f=smoothstep(vec2(0),vec2(grow-1.),e);o=vec4(.03,.08,.08,1)*shade*f.x*f.y;return;}
 vec3 n=normalize(nrm);bool face=n.z>0.;if(!face)n=-n;float l=.58+.44*max(0.,dot(n,normalize(vec3(-.35,.5,.9))));
 vec3 c=face?texture(tex,uv).rgb:vec3(.93,.95,.94);o=vec4(c*min(l,1.),1);}`;

function start(cv, gl, backs) {
  const pr = gl.createProgram(); for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(pr, s); }
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr)); gl.useProgram(pr);
  const u = Object.fromEntries(['rot', 'off', 'size', 'curl', 'asp', 'grow', 'shade'].map(n => [n, gl.getUniformLocation(pr, n)]));
  const NX = 48, NY = 64, pts = [], ix = []; for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { pts.push(x / NX, y / NY); if (x < NX && y < NY) { const a = y * (NX + 1) + x, b = a + NX + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const load = (t, g) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); gl.generateMipmap(gl.TEXTURE_2D); return t; };
  const tex = [front, ...backs].map(g => { const t = load(gl.createTexture(), g); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t; });

  // Eased values chase their targets; when all have arrived and the typing is done, the loop stops until something moves.
  const now = { mx: 0, my: 0, scroll: 0, over: 0 }, want = { ...now }; let raf = 0, last = 0, clock = still.matches ? 99 : 0, typed, visible = false;
  function frame(t) {
    raf = 0; const dt = last ? Math.min(.25, (t - last) / 1000) : 0; last = t; clock += dt; let busy = clock < 1.8;
    for (const k in now) { const gap = want[k] - now[k]; if (Math.abs(gap) < .001 || still.matches) now[k] = want[k]; else { now[k] += gap * (1 - Math.exp(-dt * 7)); busy = true; } }
    const n = clock < 1.5 ? null : light ? NEW.length : clock < 2.2 ? -1 : Math.min(NEW.length, Math.floor((clock - 2.2) * 26)); if (n !== NEW.length) busy = true;
    if (n !== typed) { typed = n; drawFront(n); load(tex[0], front); }
    const dpr = Math.min(light ? 1.5 : 2, devicePixelRatio), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const asp = w / h, fit = Math.min(1.06, asp * 1.3), s = now.scroll; gl.uniform1f(u.asp, asp);
    for (let i = 2; i >= 0; i--) { // back to front; each sheet arrives in turn, then scrolling fans the pile and turns the top page
      const a = 1 - (1 - clamp((clock - (2 - i) * .16) / 1.1)) ** 4, fan = i * (.35 + s);
      const rot = [-.28 + now.my * .1 + s * .12, -.3 + now.mx * .2, .1 - fan * .13 + (1 - a) * .5], off = [(.02 + fan * .13 - i * .02) * fit, (-.02 + fan * .05) * fit + (1 - a) * -1.9, -i * .09 + (i ? 0 : now.over * .22)];
      gl.uniform3f(u.rot, ...rot); gl.uniform1f(u.size, fit); gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
      gl.uniform1f(u.curl, 0); gl.uniform1f(u.grow, 1.22); gl.uniform1f(u.shade, .3 * a * (i ? 1 : 1 - s * .8)); gl.uniform3f(u.off, off[0] + .03 * fit, off[1] - .05 * fit, off[2] - .02); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.uniform1f(u.curl, i ? 0 : clamp(.24 + now.mx * .05 + s * .75 - now.over * .2 + (1 - a) * .7, 0, 1.3)); gl.uniform1f(u.grow, 1); gl.uniform1f(u.shade, 0); gl.uniform3f(u.off, ...off);
      gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
    }
    if (busy) wake(); else last = 0;
  }
  const wake = () => { if (visible && !raf) raf = requestAnimationFrame(frame); };
  const hero = $('.end'), scrolled = () => { want.scroll = still.matches ? .3 : clamp(1 - hero.getBoundingClientRect().top / innerHeight) * .6; wake(); };
  hero.addEventListener('pointermove', e => { if (still.matches || e.pointerType === 'touch') return; want.mx = e.clientX / innerWidth * 2 - 1; want.my = e.clientY / innerHeight * 2 - 1; wake(); });
  hero.addEventListener('pointerleave', () => { want.mx = want.my = 0; wake(); }); addEventListener('scroll', scrolled, { passive: true }); new ResizeObserver(wake).observe(cv);
  new MutationObserver(() => { want.over = +document.body.classList.contains('over'); wake(); }).observe(document.body, { attributeFilter: ['class'] });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = 0; wake(); }).observe(cv); scrolled();
}

const turn = () => new Promise(r => setTimeout(r, 30)); // lets a frame through between the heavy parts
const cv = $('#sheets'), flat = () => { drawFront(NEW.length); const i = new Image(); i.alt = ''; i.src = front.canvas.toDataURL(); i.style.objectFit = 'contain'; $('#sheets')?.replaceWith(i); }; // no WebGL: the finished page as a picture
new IntersectionObserver(async ([e], io) => { // its fonts and drawings are only fetched when the reader gets close
  if (!e.isIntersecting || document.body.classList.contains('open')) return; io.disconnect();
  await Promise.all([document.fonts.load('40px tinos'), document.fonts.load('bold 40px tinos')]).catch(() => {}); drawFront(null);
  try { const gl = cv.getContext('webgl2', { alpha: true, antialias: true }); if (!gl) throw new Error('WebGL 2 is not available'); await turn(); const form = drawForm(); await turn(); const plan = drawPlan(); await turn(); start(cv, gl, [form, plan]); cv.addEventListener('webglcontextlost', flat); } catch (e) { console.warn(e); flat(); }
}, { rootMargin: '900px 0px' }).observe(cv);
