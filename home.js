import { THREE, engraveMaterial, loadCharacter, computeLight, applyLight, U, rgb, phaseName, hourNow } from './lib/engrave.js?v=2';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- 光 ---------------- */
const PREVIEW = [null, 6.2, 12, 17.7, 22.5];
let preview = 0, light, baseLight, inv = 0;
const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hour = () => PREVIEW[preview] ?? hourNow();
const fmt = (h) => String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');
function relight() {
  baseLight = computeLight(hour()); applyInv(inv, true);
  $('#clock-time').textContent = PREVIEW[preview] == null ? new Date().toTimeString().slice(0, 5) : fmt(PREVIEW[preview]);
  $('#clock-phase').textContent = (PREVIEW[preview] == null ? '' : '预览 · ') + phaseName(light.h) + '的光';
  const f = $('.glass iframe'); if (f) try { f.contentWindow.postMessage({ hour: PREVIEW[preview] }, '*'); } catch { /* 跨域时忽略 */ }
}
// “白天的我”那一幕永远是白天：蓝底翻成白纸
function applyInv(v, force) {
  if (!force && Math.abs(v - inv) < 0.004) return;
  inv = v;
  const L = baseLight;
  light = { ...L, night: L.night && v < 0.5, bg: mix3(L.bg, [246, 243, 233], v), ink: mix3(L.ink, [12, 30, 170], v), dark: mix3(L.dark, [205, 208, 226], v) };
  applyLight(v > 0.5 ? { ...L, side: -0.4, elev: 0.8, power: 1, warmth: 0.1, dark: [12, 30, 150] } : L);
  U.uInv.value = ss(0.4, 0.6, v);
  const st = document.documentElement.style, k = light.ink.map(Math.round).join(',');
  st.setProperty('--bg', rgb(light.bg)); st.setProperty('--ink', `rgb(${k})`); st.setProperty('--line', `rgba(${k},.5)`); st.setProperty('--dim', `rgba(${k},.74)`);
  $('meta[name=theme-color]').content = rgb(light.bg);
}
$('.clock').onclick = () => { preview = (preview + 1) % PREVIEW.length; relight(); };
setInterval(() => { if (PREVIEW[preview] == null) relight(); }, 60000);

/* ---------------- 画布 ---------------- */
const gl = $('#gl'), bg = $('#bg'), b2 = bg.getContext('2d');
let R = null;
try { R = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: true }); } catch { R = null; }
const NOGL = !R;
if (NOGL) document.documentElement.classList.add('no-gl');
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
cam.position.set(0, 0, 10);
let W = 0, H = 0, DPR = 1, K = 1;
function resize() {
  W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
  if (R) { R.setPixelRatio(DPR); R.setSize(W, H, false); } U.uDPR.value = DPR;
  cam.aspect = W / H; cam.updateProjectionMatrix();
  K = 2 * 10 * Math.tan(15 * Math.PI / 180) / H; // 每个像素多少世界单位
  bg.width = W * DPR; bg.height = H * DPR; b2.setTransform(DPR, 0, 0, DPR, 0, 0);
}
addEventListener('resize', resize); resize();

let px = W / 2, py = H * 0.4;
addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; }, { passive: true });

/* ---------------- 角色 ---------------- */
const actors = [];
function place(a, cx, bottom, hpx) {
  const m = a.m; if (!m) return;
  const w = m.userData.w * hpx;
  a.screen = { cx, bottom, hpx, w };
  m.position.set((cx - W / 2) * K, (H / 2 - bottom) * K, 0);
  m.scale.setScalar(hpx * K);
}
function fit(a, r, fill = 0.96) {
  let h = r.height * fill; const w = a.m.userData.w;
  if (w * h > r.width) h = r.width / w;
  return h;
}
async function addActor(name, opts = {}) {
  const a = { name, phase: Math.random() * 6, poke: -1e9, hop: -1e9, yaw: 0, ...opts };
  actors.push(a);
  a.m = await loadCharacter(name, 'm/');
  a.m.visible = false;
  scene.add(a.m);
  return a;
}
let qi = 0;
for (const el of $$('.slot[data-model]')) {
  if (NOGL) { const im = new Image(); im.src = 'naiwa/img/' + el.dataset.model.replace('-side', '') + '.webp'; im.alt = ''; el.append(im); continue; }
  addActor(el.dataset.model, { el, role: el.dataset.role, queue: el.hasAttribute('data-queue'), swim: el.hasAttribute('data-swim'), face: +(el.dataset.face || 0), qi: el.hasAttribute('data-queue') ? qi++ : 0, fight: el.dataset.fight != null ? +el.dataset.fight : null });
}

/* 标本标签 */
for (const el of $$('.slot[data-model]')) {
  const sp = window.SPECIES?.[el.dataset.model.replace('-side', '')]; if (!sp || el.dataset.label === 'none') continue;
  const lb = document.createElement('span'); lb.className = 'label';
  lb.innerHTML = el.dataset.role === 'hero' ? `图 1　<i>${sp.la}</i>　${sp.zh}，比心状态` : `<i>${sp.la}</i>${el.closest('.queue') ? '' : `<small>${sp.zh}</small>`}`;
  (el.dataset.role === 'hero' ? $('.hero') : el).append(lb);
}

/* 开场的奶蛙，往下滑会变成右下角的跟班 */
const hero = () => actors.find((a) => a.role === 'hero');
const comp = { tilt: 0, vt: 0, fall: -1e9, dir: 1, lagY: 0, vy: 0 };
let lastY = scrollY, vel = 0;

/* 串门的路人 */
const WALK = ['naiping', 'naicha', 'dounai', 'naifen', 'naiwa-side'];
let lastWalk = -1e9;
async function walker() {
  if (NOGL) return;
  const now = performance.now();
  if (reduce || now - lastWalk < 6500) return;
  lastWalk = now;
  const free = WALK.filter((n) => !actors.some((a) => a.walk && a.name === n));
  if (!free.length) return;
  const a = await addActor(free[Math.floor(Math.random() * free.length)], { walk: true, t0: performance.now(), dir: Math.random() < 0.5 ? 1 : -1, dur: 5200 + Math.random() * 1500 });
  a.t0 = performance.now();
}
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) walker(); }), { threshold: 0.45 });
['#gacha', '#vad'].forEach((s) => io.observe($(s)));

/* 戳一下 */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const bubble = $('.bubble'); let bubbleT, bubbleActor = null;
const SAY = ['慢点滑。', '你戳我干嘛。', '我只是路过的。', '往下还有东西。', '我是奶蛙，不是青蛙。', '今天也没有什么计划。', '比心。不是给你的。'];
function positionBubble() {
  if (bubble.hidden || !bubbleActor?.screen) return;
  const bw = bubble.offsetWidth || 120;
  bubble.style.left = clamp(bubbleActor.screen.cx + 16, bw + 12, W - 12) + 'px';
  bubble.style.top = clamp(bubbleActor.screen.bottom - bubbleActor.screen.hpx - 10, 64, H - 24) + 'px';
}
function say(text, a) {
  if (!a?.screen) return;
  bubbleActor = a;
  bubble.textContent = text; bubble.hidden = false;
  positionBubble();
  clearTimeout(bubbleT); bubbleT = setTimeout(() => { bubble.hidden = true; bubbleActor = null; }, 2200);
}
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.orb')) return;
  ndc.set(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1);
  ray.setFromCamera(ndc, cam);
  const vis = actors.filter((a) => a.m?.visible);
  const hit = ray.intersectObjects(vis.map((a) => a.m), true)[0];
  if (!hit) return;
  const a = vis.find((v) => { let o = hit.object; while (o) { if (o === v.m) return true; o = o.parent; } return false; });
  if (!a) return;
  const now = performance.now();
  a.poke = now;
  if (a.queue || a.walk || a.fight != null) a.hop = now;
  if (navigator.vibrate) try { navigator.vibrate(8); } catch { /* 不支持 */ }
  if (a.role === 'hero' && heroP > 0.95) say(SAY[Math.floor(Math.random() * SAY.length)], a);
}, true);

/* 排队的奶家人，轮流跳一下 */
setInterval(() => {
  if (reduce) return;
  const q = actors.filter((a) => a.queue && a.m?.visible); if (!q.length) return;
  q[Math.floor(Math.random() * q.length)].hop = performance.now();
}, 2300);

/* ---------------- 小动作：眨眼，还有每个人自己的毛病 ---------------- */
const sin = Math.sin, bell = (k) => sin(clamp(k, 0, 1) * Math.PI);
const ACTS = { // k：动作进度 0 到 1；o：tw 转头，nd 点头，bd 左右弯，wv 抖，sy 压扁，lift 离地
  naigou: [1.5, (k, o) => { o.bd = sin(k * 28) * 0.09 * bell(k); o.tw = sin(k * 28 + 1) * 0.5 * bell(k); }],               // 甩头
  naiji: [1.7, (k, o) => { const p = Math.abs(sin(k * Math.PI * 3)); o.nd = p * 0.5 * (k < 0.67); o.sy = k > 0.67 ? bell((k - 0.67) / 0.33) * 0.16 : 0; }], // 啄三下，再下个蛋
  naishu: [3.4, (k, o) => { o.nd = k < 0.8 ? k * 0.55 : 0.44 * (1 - (k - 0.8) * 5); o.lids = k < 0.8 ? ss(0.1, 0.5, k) : 0; }],   // 打瞌睡，惊醒
  xiaonaiwa: [1.4, (k, o) => { o.lift = Math.abs(sin(k * Math.PI * 3)) * 0.1; o.bd = sin(k * 19) * 0.1 * bell(k); }],            // 蹦跶
  naitu: [1.3, (k, o) => { o.bd = sin(k * 22) * 0.1 * bell(k); }],                                                             // 抖耳朵
  naimao: [2.8, (k, o) => { o.tw = 0.75 * bell(k); o.lids = 0.45 * bell(k); }],                                                // 扭头装没看见
  sigma: [2.2, (k, o) => { o.tw = sin(k * Math.PI * 4) * 0.42 * bell(k); o.lids = 0.4 * bell(k); }],                           // 缓缓摇头
  naishi: [1.6, (k, o) => { o.wv = 0.05 * bell(k); }],                                                                         // 果冻一样抖
  naidan: [2.2, (k, o) => { o.bd = sin(k * 12) * 0.14 * bell(k); }],                                                           // 不倒翁
  naidou: [1.4, (k, o) => { o.sy = -0.16 * bell(k); }],                                                                        // 鼓起来
  naifen: [1.8, (k, o) => { o.tw = -0.7 * bell(k); o.nd = -0.12 * bell(k); }],                                                 // 翻白眼
  naiwa: [1.8, (k, o) => { o.sy = Math.abs(sin(k * Math.PI * 2)) * 0.05; o.nd = 0.12 * bell(k); }],                             // 心跳一下
};
const eggsLaid = [];
function animate(a, m, t, hpx) {
  const D = m.userData.D, o = { tw: 0, nd: 0, bd: 0, wv: 0, sy: 0, lift: 0, lids: 0 };
  if (!reduce) {
    const A = ACTS[a.name];
    if (a.actAt == null) a.actAt = t + 1200 + Math.random() * 3500;
    if (A && t > a.actAt) {
      const k = (t - a.actAt) / 1000 / A[0];
      if (k < 1) A[1](k, o);
      if (a.name === 'naiji' && k > 0.84 && a.laid !== a.actAt) { a.laid = a.actAt; eggsLaid.push({ t, x: a.screen.cx, y: a.screen.bottom, r: hpx * 0.09, d: Math.random() < 0.5 ? -1 : 1 }); }
      if (k >= 1) a.actAt = t + 2600 + Math.random() * 4200;
    }
    if (a.blinkAt == null || t > a.blinkAt + 190) a.blinkAt = (a.blinkAt == null ? t + Math.random() * 3000 : t + (Math.random() < 0.18 ? 130 : 1800 + Math.random() * 3600));
    const b = t > a.blinkAt ? bell((t - a.blinkAt) / 190) : 0;
    D.uBlink.value = Math.max(b, o.lids);
  }
  D.uTw.value = o.tw + (a.look || 0); D.uNd.value = o.nd; D.uBd.value = o.bd; D.uWv.value.set(o.wv, t / 60);
  if (o.lift) m.position.y += o.lift * hpx * K;
  a.sy = o.sy;
}

/* ---------------- 一颗扭蛋，从第一幕滚到最后一幕 ---------------- */
const SECS = ['gacha', 'naiwa', 'vad', 'day', 'brawl'], secEl = SECS.map((s) => $('#' + s));
const Q = { gacha: 0, naiwa: 0, vad: 0, day: 0, brawl: 0 };
const HITS = [0.2, 0.42, 0.64];
const ball = { home: SECS.map(() => ({ x: 0, y: 0 })), chute: null, x: 0, y: 0, r: 20, turn: 0 };
addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.chute) ball.chute = e.data.chute; });
const orbState = { k: 1 };
if (R) {
  const g = ball.g = new THREE.Group(), half = (c) => new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), engraveMaterial({ color: new THREE.Color(c, c, c) }));
  ball.top = half(1); ball.bot = half(0.62); ball.bot.rotation.x = Math.PI;
  const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 64), engraveMaterial({ color: new THREE.Color(1, 1, 1) })); band.rotation.x = Math.PI / 2; ball.top.add(band);
  g.add(ball.top, ball.bot); g.visible = false; scene.add(g);
}
const rectOf = (s) => $(s).getBoundingClientRect();
const slotPos = (sel) => { const r = rectOf(sel), a = actors.find((x) => x.el === $(sel)); return { x: r.left + r.width / 2, y: r.bottom, h: a?.m ? fit(a, r) : r.height }; };
const arc = (a, b, k, h) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * h });
let sentTurn = -1;
function act(i, q) { // 第 i 幕、进度 q 时蛋在哪
  const rb = clamp(Math.min(W, H) * 0.045, 20, 38);
  if (i === 0) {
    const v = rectOf('.vitrine'), gl0 = rectOf('.glass'), c = ball.chute;
    const from = c ? { x: gl0.left + c.x / c.w * gl0.width, y: gl0.top + c.y / c.h * gl0.height } : { x: v.left + v.width / 2, y: v.bottom - v.height * 0.2 };
    const floor = { x: v.left + v.width * 0.72, y: v.bottom + rb * 0.2 }, out = W < 820 ? { x: W * 0.6, y: v.bottom - rb } : { x: v.right + rb * 2, y: v.bottom - rb };
    if (q < 0.55) return { ...from, r: rb, s: ss(0.46, 0.55, q) };
    if (q < 0.78) return { ...arc(from, floor, (q - 0.55) / 0.23, rb * 2.2), r: rb, s: 1 };
    return { ...arc(floor, out, (q - 0.78) / 0.22, 0), r: rb, s: 1 };
  }
  if (i === 1) {
    const r = rectOf('.queue'), b = { x: r.left + r.width / 2, y: r.bottom - rb * 1.5 };
    const open = ss(0.1, 0.2, q) * (1 - ss(0.72, 0.86, q)), sh = q > 0 && q < 0.13 ? Math.sin(q * 400) * 5 : 0;
    b.y = lerp(b.y, r.top - rb * 2.2, ss(0.55, 0.86, q)); // 放完人，合上，飘起来
    return { x: b.x + sh, y: b.y, r: rb * 1.5, s: 1, open, spin: 0 };
  }
  if (i === 2) {
    const r = rectOf('.orb'), k = ss(0, 0.3, q) * (1 - ss(0.8, 1, q)), full = Math.min(r.width, r.height) * 0.4;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: lerp(rb, full, k), s: k > 0.6 ? 0 : 1, k };
  }
  if (i === 3) {
    const r = rectOf('.ecg'), x = r.left + r.width * lerp(0.1, 0.9, q);
    return { x, y: r.top + r.height * 0.62 - (trace[trace.length - 1] || 0) * r.height * 0.5, r: rb * 0.62, s: 1, dot: true };
  }
  const p = ['.f1', '.f2', '.f3', '.f4'].map(slotPos), a = rectOf('.arena'), aim = (o) => ({ x: o.x, y: o.y - o.h * 0.6 });
  const pts = [{ x: a.left + a.width * 0.5, y: a.top - H * 0.16 }, aim(p[0]), aim(p[1]), aim(p[2]), { x: p[3].x, y: p[3].y - p[3].h - rb * 0.9 }], at = [0, ...HITS, 0.86];
  for (let n = 0; n < 4; n++) if (q < at[n + 1]) return { ...arc(pts[n], pts[n + 1], (q - at[n]) / (at[n + 1] - at[n]), n ? H * 0.16 : 0), r: rb, s: 1 };
  return { ...pts[4], r: rb, s: 1 };
}
function story(t) {
  const rs = secEl.map((e) => e.getBoundingClientRect());
  rs.forEach((r, i) => { Q[SECS[i]] = r.height - H < 40 ? (r.top <= 0 ? 1 : 0) : clamp(-r.top / (r.height - H), 0, 1); });
  // 白天
  // 过了线就自己翻过去，不会停在半蓝半白、字看不清的地方
  const want = rs[3].top < H * 0.45 && rs[3].bottom > H * 0.55 ? 1 : 0, dt = Math.min(60, t - (story.last || t)); story.last = t;
  if (!reduce && inv !== want) applyInv(clamp(inv + Math.sign(want - inv) * dt / 380, 0, 1), true);
  // 拧把手
  const turn = Math.round(ss(0.04, 0.46, Q.gacha) * 720), f = $('.glass iframe');
  if (f && !reduce && turn !== sentTurn && ball.chute) { sentTurn = turn; f.contentWindow.postMessage({ turn }, location.origin); }
  orbState.k = 1;
  ball.home[1] = act(1, 0.3);
  if (reduce || NOGL || !ball.g) return;
  // 现在在哪一幕，或者正在两幕之间
  let i = 0; while (i < 4 && rs[i + 1].top <= 0) i++;
  const between = i < 4 && rs[i].bottom < H ? clamp((H - rs[i].bottom) / H, 0, 1) : 0;
  let b = act(i, Q[SECS[i]]);
  if (between > 0) {
    const c = act(i + 1, 0), e = between;
    b = { x: lerp(b.x, c.x, ss(0, 1, e)) + Math.sin(e * Math.PI) * (i % 2 ? 1 : -1) * W * 0.06, y: lerp(b.y, c.y, e), r: lerp(b.r, c.r, e), s: 1 };
  }
  const before = i === 0 && rs[0].top > 0, a2 = act(2, Q.vad);
  orbState.k = i < 2 ? 0 : i === 2 ? a2.k : 0;
  const g = ball.g; g.visible = !before && b.s > 0.02 && b.y > -200 && b.y < H + 200;
  if (!g.visible) return;
  g.position.set((b.x - W / 2) * K, (H / 2 - b.y) * K, 0.6); g.scale.setScalar(b.r * b.s * K);
  g.rotation.set(0.35, 0, b.open ? 0 : b.spin === 0 ? 0 : -(b.x + b.y * 0.35) / Math.max(b.r, 24));
  const o = b.open || 0; ball.top.position.set(-o * 1.9, o * 0.5, 0); ball.top.rotation.z = o * 1.9; ball.bot.position.set(o * 1.9, -o * 0.1, 0); ball.bot.rotation.set(Math.PI, 0, o * 0.5);
  for (const h of [ball.top, ball.bot, ball.top.children[0]]) h.material.uniforms.uFine.value = 1 - ss(20, 90, b.r);
  ball.now = b;
}
/* 擂台、奶鸡下的蛋：画在角色后面 */
function drawProps(t) {
  const g = b2, ink = light.ink, r = rectOf('.arena');
  if (r.top < H && r.bottom > 0) {
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.66, rx = r.width / 2, ry = r.height * 0.34, th = r.height * 0.12;
    g.lineWidth = 1; g.fillStyle = rgb(light.dark, 0.6);
    g.beginPath(); g.ellipse(cx, cy + th, rx * 0.96, ry, 0, 0, Math.PI); g.lineTo(cx - rx, cy); g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true); g.closePath(); g.fill();
    g.strokeStyle = rgb(ink, 0.7);
    for (let k = 0; k <= 60; k++) { const a = k / 60 * Math.PI, x = Math.cos(a), y = Math.sin(a); g.beginPath(); g.moveTo(cx + x * rx, cy + y * ry); g.lineTo(cx + x * rx * 0.96, cy + y * ry + th); g.stroke(); }
    g.save(); g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = rgb(light.bg); g.fill(); g.clip();
    g.strokeStyle = rgb(ink, 0.32); for (let y = cy - ry; y < cy + ry; y += 5) { g.beginPath(); g.moveTo(cx - rx, y); g.lineTo(cx + rx, y); g.stroke(); }
    g.restore(); g.strokeStyle = rgb(ink, 0.95); g.lineWidth = 1.6;
    for (const k of [1, 0.55]) { g.beginPath(); g.ellipse(cx, cy, rx * k, ry * k, 0, 0, Math.PI * 2); g.stroke(); }
    if (!reduce) HITS.forEach((h, n) => { // 砸中那一下的放射线
      const k = (Q.brawl - h) / 0.09; if (k < 0 || k > 1 || Q.brawl <= 0) return;
      const p = slotPos(['.f1', '.f2', '.f3'][n]), y = p.y - p.h * 0.6; g.strokeStyle = rgb(ink, 1 - k);
      for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2, r0 = p.h * (0.4 + k * 0.7), r1 = r0 + p.h * (0.25 + (i % 3) * 0.15); g.beginPath(); g.moveTo(p.x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(p.x + Math.cos(a) * r1, y + Math.sin(a) * r1); g.stroke(); }
    });
  }
  for (let i = eggsLaid.length - 1; i >= 0; i--) {
    const e = eggsLaid[i], k = (t - e.t) / 2600; if (k > 1) { eggsLaid.splice(i, 1); continue; }
    const hen = actors.find((a) => a.name === 'naiji'); if (!hen?.screen || !hen.m.visible) continue;
    const x = hen.screen.cx + e.d * (hen.screen.w * 0.3 + k * hen.screen.w * 0.7), y = hen.screen.bottom - e.r;
    g.save(); g.globalAlpha = 1 - ss(0.75, 1, k); g.translate(x, y); g.rotate(e.d * k * 7); g.fillStyle = rgb(light.dark); g.strokeStyle = rgb(ink); g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 0, e.r * 0.8, e.r, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (let q = -0.6; q < 0.9; q += 0.24) { const w = Math.sqrt(1 - q * q) * e.r * 0.8; g.beginPath(); g.moveTo(-w, q * e.r); g.lineTo(w * 0.5, q * e.r); g.stroke(); }
    g.restore();
  }
}

/* ---------------- 每一帧 ---------------- */
let heroP = 0;
const ghosts = $$('.ghost');
const shadows = [];
function frame(t) {
  requestAnimationFrame(frame);
  const y = scrollY; vel = lerp(vel, y - lastY, 0.5); lastY = y;
  if (!reduce) {
    document.documentElement.style.setProperty('--hp', clamp(y / H, 0, 1.2).toFixed(3));
    for (const gh of ghosts) { const r = gh.parentElement.getBoundingClientRect(); gh.style.transform = `translate3d(0,${((r.top + r.height / 2 - H / 2) * -0.25).toFixed(1)}px,0)`; }
  }
  shadows.length = 0;
  story(t);
  for (let i = actors.length - 1; i >= 0; i--) {
    const a = actors[i];
    const m = a.m; if (!m) continue;
    let cx, bottom, hpx, extraY = 0, revealY = 1e6;
    if (a.walk) {
      const k = (t - a.t0) / a.dur;
      if (k > 1) { scene.remove(m); actors.splice(i, 1); continue; }
      hpx = W < 820 ? 50 : 92;
      cx = a.dir > 0 ? lerp(-80, W + 80, k) : lerp(W + 80, -80, k);
      bottom = H - 10; extraY = Math.abs(Math.sin(k * 40)) * 7;
      m.rotation.set(0, a.dir * Math.PI / 2, Math.sin(k * 40) * 0.08);
    } else if (a.role === 'hero') {
      const r = a.el.getBoundingClientRect(), hh = fit(a, r);
      const p = clamp(y / (innerHeight * 0.75), 0, 1); heroP = p;
      const e = p * p * (3 - 2 * p);
      const cs = W < 820 ? 62 : 116, ccx = W - 18 - cs * 0.45, cb = H - 14;
      cx = lerp(r.left + r.width / 2, ccx, e); bottom = lerp(r.bottom, cb, e); hpx = lerp(hh, cs, e);
      // 跟班：滑得快会被甩倒
      if (p >= 1 && !reduce) {
        if (Math.abs(vel) > 70 && t - comp.fall > 2200) { comp.fall = t; comp.dir = Math.sign(vel); say('慢点滑……', a); }
        const fallen = t - comp.fall < 1100;
        const target = fallen ? comp.dir * 1.45 : clamp(-vel * 0.012, -0.5, 0.5);
        comp.vt += (target - comp.tilt) * 0.12; comp.vt *= 0.78; comp.tilt += comp.vt;
        comp.vy += (vel * 0.6 - comp.lagY) * 0.08; comp.vy *= 0.8; comp.lagY += comp.vy;
        extraY = -comp.lagY * 0.4;
      } else { comp.tilt = lerp(comp.tilt, 0, 0.2); }
      m.rotation.z = comp.tilt;
    } else if (a.swim) {
      const o = $('.orb').getBoundingClientRect(), s = (t / 4200) % (Math.PI * 2), rr = Math.min(o.width, o.height) * 0.44;
      cx = o.left + o.width / 2 + Math.cos(s) * rr * 1.08; bottom = o.top + o.height * 0.5 + Math.sin(s) * rr * 0.55 + 30;
      hpx = Math.min(o.width, o.height) * (0.16 + 0.05 * Math.sin(s));
      a.swimDir = -Math.sin(s);
      m.rotation.z = Math.cos(s) * 0.25;
    } else {
      const r = a.el.getBoundingClientRect();
      if (r.bottom < -300 || r.top > H + 300) { m.visible = false; continue; }
      cx = r.left + r.width / 2; bottom = r.bottom; hpx = fit(a, r);
      if (a.queue) {
        // 从裂开的蛋里一个个蹦出来，进度跟着滚动走
        const k = reduce ? 1 : clamp((Q.naiwa - 0.16 - a.qi * 0.055) / 0.2, 0, 1), e = 1 - Math.pow(1 - k, 2.2);
        a.el.classList.toggle('here', k >= 1);
        if (k <= 0) { m.visible = false; continue; }
        cx = lerp(ball.home[1].x, cx, e); hpx *= lerp(0.12, 1, e); extraY = Math.sin(k * Math.PI) * H * 0.2;
        m.rotation.z = (1 - k) * (a.qi - 2) * 1.6;
      } else if (a.fight != null) {
        // 台上推来推去；轮到谁被蛋砸中，谁就飞出屏幕
        const s = t / 1000, j = a.fight, bump = reduce ? 0 : Math.pow(Math.max(0, Math.sin(s * 1.7 + j * 1.9)), 6);
        cx += (bump * (j % 2 ? -1 : 1) * 0.16 + Math.sin(s * 0.9 + j * 2) * 0.05) * hpx;
        m.rotation.z = bump * (j % 2 ? 0.16 : -0.16);
        const hitAt = HITS[j], k = hitAt == null || reduce ? 0 : clamp((Q.brawl - hitAt) / 0.22, 0, 1);
        if (k >= 1) { m.visible = false; continue; }
        a.fly = k;
        if (k > 0) { const d = [-1, 1, 1][j]; cx += d * k * W * 0.75; extraY = Math.sin(k * Math.PI * 0.62) * H * 0.55; m.rotation.z = -d * k * 9; }
      } else if (a.reveal == null && r.top < H * 0.9 && r.bottom > 0) a.reveal = t;
    }
    if (!a.walk && !a.swim && a.role !== 'hero' && (bottom < -300 || bottom - hpx > H + 300)) { m.visible = false; continue; }
    m.visible = true;
    // 跳
    const hk = (t - a.hop) / 650;
    if (hk >= 0 && hk < 1) extraY += Math.sin(hk * Math.PI) * hpx * 0.32;
    place(a, cx, bottom - extraY, hpx);
    if (a.reveal != null && !reduce) {
      const rk = clamp((t - a.reveal) / 1300, 0, 1), e = 1 - Math.pow(1 - rk, 2);
      revealY = rk >= 1 ? 1e6 : (H - (bottom - extraY - hpx * 1.08 * e)) * DPR;
    }
    if (!a.swim) shadows.push({ x: cx, y: bottom, w: a.screen.w, lift: extraY / hpx });
    // 看鼠标：头先转，身子跟着转一点
    if (!a.walk) {
      const look = clamp((px - cx) / 600, -0.8, 0.8);
      let ty = a.face + look * 0.45;
      a.look = lerp(a.look || 0, look * 0.55, 0.1);
      if (a.swim) ty = a.swimDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (hk >= 0 && hk < 1) ty += hk * Math.PI * 2;
      a.yaw = hk >= 0 && hk < 1 ? ty : lerp(a.yaw, ty, 0.08);
      m.rotation.y = a.yaw;
      if (!a.swim) m.rotation.x = clamp((py - (bottom - hpx * 0.7)) / 1600, -0.18, 0.18);
    }
    animate(a, m, t, hpx);
    // 呼吸、被戳
    const br = reduce ? 0 : Math.sin(t / 900 + a.phase) * 0.018;
    const pk = (t - a.poke) / 1000, sq = pk >= 0 && pk < 1 ? Math.exp(-pk * 5) * Math.cos(pk * 22) * 0.22 : 0;
    const kk = m.userData.k; m.userData.inner.scale.set(kk * (1 + (a.sy || 0) * 0.4 + sq * 0.6 - br * 0.5), kk * (1 - sq + br - (a.sy || 0)), kk * (1 + (a.sy || 0) * 0.4 + sq * 0.6 - br * 0.5));
    const fl = pk >= 0 && pk < 1 ? Math.exp(-pk * 6) * 0.5 : 0;
    const ak = (t - a.poke) / 1000, alive = a.fly > 0 ? 1 : ak < 0 ? 0 : ak < 0.7 ? 1 : clamp(1 - (ak - 0.7) / 2.2, 0, 1);
    for (const mt of m.userData.mats) { mt.uniforms.uFlash.value = fl * (1 - alive); mt.uniforms.uAlive.value = alive; mt.uniforms.uRevealY.value = revealY; mt.uniforms.uFine.value = 1 - ss(120, 400, hpx); }
  }
  positionBubble();
  drawBg(t);
  drawProps(t);
  if (R) R.render(scene, cam);
}

/* ---------------- 背景：日月、星、光芒、影子 ---------------- */
const STARS = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), p: Math.random() * 6, s: Math.random() * 1.2 + 0.4 }));
const RAYS = Array.from({ length: 160 }, (_, i) => ({ a: i / 160 * Math.PI * 2, k: Math.random(), w: Math.random() }));
function drawBg(t) {
  const L = light, ink = L.ink, g = b2;
  g.fillStyle = rgb(L.bg); g.fillRect(0, 0, W, H);
  if (L.night) for (const s of STARS) { g.fillStyle = rgb(ink, 0.2 + 0.5 * Math.abs(Math.sin(t / 900 + s.p))); g.fillRect(s.x * W, s.y * H, s.s, s.s); }
  // 太阳 / 月亮：挂在天上，跟着时间走
  let sx = W / 2 + L.side * W * 0.42, sy = H * 0.62 - Math.max(0.05, L.elev) * (H * 0.62 - 44) - scrollY * 0.15; const sr = W < 820 ? 18 : 26;
  const tr = $('.hero h1').getBoundingClientRect(), half = tr.width && W < 820 ? W : W * 0.27; // 躲开标题
  if (sy > tr.top - sr - 8 && sy < tr.bottom + sr && Math.abs(sx - W / 2) < half + sr) { if (W < 820) sy = tr.top - sr - 10; else sx = W / 2 + (L.side < 0 ? -1 : 1) * (half + sr + 14); }
  if (sy > -60 && inv < 0.5) {
    g.strokeStyle = rgb(L.night ? ink : L.warm, 0.9); g.lineWidth = 1;
    for (let k = 1; k <= 7; k++) { g.beginPath(); g.arc(sx, sy, sr * k / 7, 0, Math.PI * 2); g.stroke(); }
    if (L.night) { g.fillStyle = rgb(L.bg); g.beginPath(); g.arc(sx + sr * 0.45, sy - sr * 0.2, sr * 0.9, 0, Math.PI * 2); g.fill(); }
  }
  // 开场奶蛙背后的光芒
  let h = hero();
  if (NOGL) { const r = $('.hero-slot').getBoundingClientRect(); heroP = clamp(scrollY / (innerHeight * 0.75), 0, 1); h = { screen: { cx: r.left + r.width / 2, bottom: r.bottom, hpx: r.height } }; }
  if (h?.screen && heroP < 1) {
    const cx = h.screen.cx, cy = h.screen.bottom - h.screen.hpx * 0.55, r0 = h.screen.hpx * 0.42;
    const sunA = Math.atan2(sy - cy, sx - cx), rot = reduce ? 0 : t / 70000, fade = 1 - heroP;
    g.lineWidth = 1;
    for (const r of RAYS) {
      const a = r.a + rot, facing = Math.pow(0.5 + 0.5 * Math.cos(a - sunA), 2);
      const len = r0 * (1.4 + (0.5 + 2.2 * facing * L.power) * (0.4 + r.k * 0.8));
      g.strokeStyle = rgb(facing > 0.5 ? [ink[0] + (L.warm[0] - ink[0]) * L.warmth * 0.7, ink[1] + (L.warm[1] - ink[1]) * L.warmth * 0.7, ink[2] + (L.warm[2] - ink[2]) * L.warmth * 0.7] : ink,
        (0.08 + 0.32 * facing) * (0.6 + 0.4 * Math.sin(t / 1400 + r.w * 9)) * fade);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.stroke();
    }
  }
  // 影子：朝光的反方向拉长
  const len = 0.35 + 1.4 * (1 - Math.max(0.05, L.elev)), dir = -L.side;
  g.fillStyle = rgb(L.dark, L.night ? 0.45 : 0.7);
  for (const s of shadows) {
    const w = s.w * 0.5 * Math.max(0, 1 - s.lift * 0.6); if (w < 1) continue;
    g.beginPath(); g.ellipse(s.x + dir * w * len * 0.5, s.y, w * (1 + len * 0.45), w * 0.15, 0, 0, Math.PI * 2); g.fill();
  }
}

/* ---------------- 情绪词球 ---------------- */
// 粗略位置：愉悦度 V、唤醒度 A、掌控感 D，取值 -1 到 1，只是示意
const WORDS = [['喜悦', .84, .52, .58], ['兴奋', .74, .86, .52], ['敬畏', .46, .64, -.34], ['自豪', .66, .2, .82], ['宽慰', .56, -.28, .32], ['满足', .76, -.48, .46],
  ['平静', .42, -.76, .3], ['无聊', -.44, -.76, -.24], ['悲伤', -.78, -.46, -.6], ['焦虑', -.54, .52, -.54], ['恐惧', -.84, .72, -.74], ['愤怒', -.72, .84, .52],
  ['爱', .88, .3, .4], ['惊讶', .2, .82, -.1], ['羞耻', -.62, .3, -.7], ['孤独', -.7, -.4, -.5], ['厌恶', -.7, .4, .2], ['困', -.1, -.9, -.4], ['期待', .6, .5, .2],
  ['感激', .8, .1, .1], ['嫉妒', -.6, .5, -.2], ['委屈', -.6, .1, -.6], ['得意', .6, .4, .7], ['紧张', -.4, .7, -.4], ['放空', .1, -.7, 0], ['想家', -.3, -.2, -.4]];
const orb = $('.orb'), og = orb.getContext('2d');
const bodyFont = getComputedStyle(document.body).fontFamily;
let rotY = 0.6, rotX = -0.35, drag = null, spin = 0.0025;
orb.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; orb.setPointerCapture(e.pointerId); });
orb.addEventListener('pointermove', (e) => { if (!drag) return; rotY += (e.clientX - drag[0]) * 0.008; rotX = clamp(rotX + (e.clientY - drag[1]) * 0.006, -1.3, 1.3); drag = [e.clientX, e.clientY]; });
orb.addEventListener('pointerup', () => { drag = null; });
function drawOrb(t) {
  const r = orb.getBoundingClientRect();
  if (r.bottom < 0 || r.top > H) return;
  if (orb.width !== Math.round(r.width * DPR)) { orb.width = r.width * DPR; orb.height = r.height * DPR; }
  const g = og, w = r.width, h = r.height, cx = w / 2, cy = h / 2, rad = Math.min(w, h) * 0.4, ink = light.ink, grow = orbState.k;
  orb.style.opacity = NOGL || reduce ? 1 : ss(0.5, 0.75, grow); orb.style.transform = NOGL || reduce ? '' : `scale(${lerp(0.4, 1, grow).toFixed(3)})`;
  if (!NOGL && !reduce && grow < 0.4) return;
  g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, h);
  if (!drag && !reduce) rotY += spin;
  const cy0 = Math.cos(rotY), sy0 = Math.sin(rotY), cx0 = Math.cos(rotX), sx0 = Math.sin(rotX);
  const P = (x, y, z) => { const X = x * cy0 + z * sy0, Z1 = -x * sy0 + z * cy0, Y = y * cx0 - Z1 * sx0, Z = y * sx0 + Z1 * cx0; return [cx + X * rad, cy - Y * rad, Z]; };
  g.lineWidth = 1;
  // 经纬线
  for (let k = -3; k <= 3; k++) {
    const lat = k / 4 * Math.PI / 2; g.beginPath();
    for (let i = 0; i <= 64; i++) { const lo = i / 64 * Math.PI * 2, [x, y, z] = P(Math.cos(lat) * Math.cos(lo), Math.sin(lat), Math.cos(lat) * Math.sin(lo)); g.strokeStyle = rgb(ink, 0.18); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 6; k++) {
    const lo = k / 6 * Math.PI; g.beginPath();
    for (let i = 0; i <= 64; i++) { const la = i / 64 * Math.PI * 2, [x, y] = P(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.strokeStyle = rgb(ink, 0.12); g.stroke();
  }
  g.strokeStyle = rgb(ink, 0.9); g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
  // 坐标轴
  g.font = `13px ${bodyFont}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [v, a, d, n, p] of [[1, 0, 0, '不愉快', '愉快'], [0, 1, 0, '松弛', '激动'], [0, 0, 1, '无力', '掌控']]) {
    const A = P(-v * 1.12, -a * 1.12, -d * 1.12), B = P(v * 1.12, a * 1.12, d * 1.12);
    g.strokeStyle = rgb(ink, 0.35); g.setLineDash([3, 4]); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke(); g.setLineDash([]);
    g.fillStyle = rgb(ink, 0.55 + 0.3 * (A[2] > 0)); g.fillText(n, A[0], A[1]);
    g.fillStyle = rgb(ink, 0.55 + 0.3 * (B[2] > 0)); g.fillText(p, B[0], B[1]);
  }
  const axisBoxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap(([v, a, d]) => [-1.12, 1.12].map((k) => { const q = P(v * k, a * k, d * k); return [q[0], q[1], 22, 9]; }));
  // 词
  const pts = WORDS.map(([s, v, a, d]) => [s, ...P(v * 0.92, a * 0.92, d * 0.92)]).sort((p, q) => q[3] - p[3]);
  const boxes = axisBoxes; // 前面的词先写，后面的挤到了就只留一个点
  for (const [s, x, y, z] of pts) {
    const k = (z + 1) / 2;
    g.font = `${Math.round(12 + k * 10)}px ${bodyFont}`;
    g.fillStyle = rgb(ink, 0.3 + k * 0.7);
    const fs = 12 + k * 10, hw = s.length * fs / 2 + 2, hh = fs / 2 + 3;
    g.beginPath(); g.arc(x, y - 12 - k * 4, 1.6, 0, Math.PI * 2); g.fill();
    if (boxes.some((b) => Math.abs(b[0] - x) < b[2] + hw && Math.abs(b[1] - y) < b[3] + hh)) continue;
    boxes.push([x, y, hw, hh]); g.fillText(s, x, y);
  }
}

/* ---------------- 心跳线 ---------------- */
const ecg = $('.ecg'), eg = ecg.getContext('2d'), dayArt = $('#day .pin');
let bpm = 72, nervous = false, beatPhase = 0, lastT = 0, trace = [];
dayArt.addEventListener('pointerenter', () => { nervous = true; });
dayArt.addEventListener('pointerleave', () => { nervous = false; });
dayArt.addEventListener('pointerdown', () => { nervous = true; setTimeout(() => { nervous = false; }, 4000); });
const beat = (p) => { // 一次心跳的形状
  if (p < 0.08) return Math.sin(p / 0.08 * Math.PI) * 0.12;
  if (p < 0.16) return 0;
  if (p < 0.19) return -(p - 0.16) / 0.03 * 0.15;
  if (p < 0.22) return lerp(-0.15, 1, (p - 0.19) / 0.03);
  if (p < 0.26) return lerp(1, -0.3, (p - 0.22) / 0.04);
  if (p < 0.29) return lerp(-0.3, 0, (p - 0.26) / 0.03);
  if (p < 0.4) return 0;
  if (p < 0.55) return Math.sin((p - 0.4) / 0.15 * Math.PI) * 0.22;
  return 0;
};
function drawEcg(t) {
  const dt = Math.min(50, t - lastT); lastT = t;
  bpm = lerp(bpm, nervous ? 124 : 72, 0.01);
  beatPhase = (beatPhase + dt / 60000 * bpm) % 1;
  trace.push(beat(beatPhase) + (Math.random() - 0.5) * 0.02);
  const r = ecg.getBoundingClientRect();
  if (trace.length > r.width / 2) trace.splice(0, trace.length - Math.floor(r.width / 2));
  if (r.bottom < 0 || r.top > H) return;
  if (ecg.width !== Math.round(r.width * DPR)) { ecg.width = r.width * DPR; ecg.height = r.height * DPR; }
  const g = eg, w = r.width, h = r.height, ink = light.ink;
  g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, h);
  g.strokeStyle = rgb(ink, 0.15); g.lineWidth = 1;
  for (let x = 0; x < w; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.strokeStyle = rgb(nervous ? light.warm : ink); g.lineWidth = 1.6; g.beginPath();
  const head = NOGL || reduce ? w : w * lerp(0.1, 0.9, Q.day);
  trace.forEach((v, i) => { const x = head - (trace.length - i) * 2, y = h * 0.62 - v * h * 0.5; i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
  const lastV = trace[trace.length - 1] || 0;
  g.fillStyle = rgb(ink); g.beginPath(); g.arc(head - 2, h * 0.62 - lastV * h * 0.5, 3, 0, Math.PI * 2); g.fill();
  $('#bpm').textContent = Math.round(bpm);
}

/* ---------------- 扭蛋机橱窗：看得见才加载 ---------------- */
const glass = $('.glass');
new IntersectionObserver(([e]) => {
  if (e.isIntersecting && !glass.firstChild) {
    const f = document.createElement('iframe');
    f.src = glass.dataset.src + (PREVIEW[preview] != null ? '&t=' + PREVIEW[preview] : '');
    f.title = '命运扭蛋机预览'; f.loading = 'lazy'; f.tabIndex = -1; glass.append(f);
  } else if (!e.isIntersecting && glass.firstChild) glass.replaceChildren();
}, { rootMargin: '300px' }).observe(glass);

/* ---------------- 开始 ---------------- */
relight();
function loop2(t) { requestAnimationFrame(loop2); drawOrb(t); drawEcg(t); }
requestAnimationFrame(frame); requestAnimationFrame(loop2);
window.__ready = () => actors.filter((a) => !a.walk).every((a) => a.m);

/* ---------------- 转场：线条加粗盖住屏幕，再跳过去 ---------------- */
const wipe = document.createElement('div'); wipe.className = 'wipe'; document.body.append(wipe);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]'); if (!a || reduce || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  const u = new URL(a.href, location.href); if (u.origin !== location.origin || u.pathname === location.pathname) return;
  e.preventDefault(); wipe.classList.add('on'); setTimeout(() => { location.href = a.href; }, 520);
});
addEventListener('pageshow', () => wipe.classList.remove('on'));
/* 展位进入视口：分隔线刻出来、标题刻进去 */
const io2 = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io2.unobserve(e.target); } }), { threshold: 0.2 });
$$('.hall').forEach((s) => io2.observe(s));
