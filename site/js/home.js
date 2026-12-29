// The landing page: sheets of paper in WebGL, and the staggered reveals. The editor does not depend on this file.
const $ = s => document.querySelector(s), still = matchMedia('(prefers-reduced-motion:reduce)'), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* ---------- reveals ---------- */
if (!still.matches) {
  const io = new IntersectionObserver(es => es.filter(e => e.isIntersecting).forEach((e, i) => { e.target.style.setProperty('--d', Math.min(i, 5) * .07 + 's'); e.target.classList.remove('wait'); io.unobserve(e.target); }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.rv').forEach(e => { if (e.getBoundingClientRect().top > innerHeight) { e.classList.add('wait'); io.observe(e); } });
}

/* ---------- what is printed on the sheets ---------- */
const W = 1024, H = 1448, M = 112, PEN = '#1b49d6', INK = '#16302f'; // paper is white in both themes, so these do not follow the tokens
const sheet = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = INK; g.textBaseline = 'alphabetic'; return g; };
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
const front = sheet(), OLD = 'The reading room is open from nine to five, Monday to Friday.', NEW = 'From March, the reading room is open from eight until eight, every day of the week, holidays included.';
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

function start(cv, gl) {
  const pr = gl.createProgram(); for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(pr, s); }
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr)); gl.useProgram(pr);
  const u = Object.fromEntries(['rot', 'off', 'size', 'curl', 'asp', 'grow', 'shade'].map(n => [n, gl.getUniformLocation(pr, n)]));
  const NX = 48, NY = 64, pts = [], ix = []; for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { pts.push(x / NX, y / NY); if (x < NX && y < NY) { const a = y * (NX + 1) + x, b = a + NX + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const load = (t, g) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); gl.generateMipmap(gl.TEXTURE_2D); return t; };
  const tex = [front, drawForm(), drawPlan()].map(g => { const t = load(gl.createTexture(), g); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t; });

  // Eased values chase their targets; when all have arrived and the typing is done, the loop stops until something moves.
  const now = { mx: 0, my: 0, scroll: 0, over: 0 }, want = { ...now }; let raf = 0, last = 0, clock = still.matches ? 99 : 0, typed, visible = false;
  function frame(t) {
    raf = 0; const dt = last ? Math.min(.25, (t - last) / 1000) : 0; last = t; clock += dt; let busy = clock < 1.8;
    for (const k in now) { const gap = want[k] - now[k]; if (Math.abs(gap) < .001 || still.matches) now[k] = want[k]; else { now[k] += gap * (1 - Math.exp(-dt * 7)); busy = true; } }
    const n = clock < 1.5 ? null : clock < 2.2 ? -1 : Math.min(NEW.length, Math.floor((clock - 2.2) * 26)); if (n !== NEW.length) busy = true;
    if (n !== typed) { typed = n; drawFront(n); load(tex[0], front); }
    const dpr = Math.min(2, devicePixelRatio), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
  const hero = $('.hero'), scrolled = () => { want.scroll = still.matches ? 0 : clamp(scrollY / hero.offsetHeight); wake(); };
  hero.addEventListener('pointermove', e => { if (still.matches || e.pointerType === 'touch') return; want.mx = e.clientX / innerWidth * 2 - 1; want.my = e.clientY / innerHeight * 2 - 1; wake(); });
  hero.addEventListener('pointerleave', () => { want.mx = want.my = 0; wake(); }); addEventListener('scroll', scrolled, { passive: true }); new ResizeObserver(wake).observe(cv);
  new MutationObserver(() => { want.over = +document.body.classList.contains('over'); wake(); }).observe(document.body, { attributeFilter: ['class'] });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = 0; wake(); }).observe(cv); scrolled();
}

const cv = $('#sheets'), flat = () => { drawFront(NEW.length); const i = new Image(); i.alt = ''; i.src = front.canvas.toDataURL(); i.style.objectFit = 'contain'; $('#sheets')?.replaceWith(i); }; // no WebGL: the finished page as a picture
await Promise.all([document.fonts.load('40px tinos'), document.fonts.load('bold 40px tinos')]).catch(() => {});
drawFront(null);
try { const gl = cv.getContext('webgl2', { alpha: true, antialias: true }); if (!gl) throw new Error('WebGL 2 is not available'); start(cv, gl); cv.addEventListener('webglcontextlost', flat); } catch (e) { console.warn(e); flat(); }
