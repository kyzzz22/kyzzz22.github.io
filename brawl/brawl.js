import { THREE, loadCharacter } from '../lib/engrave.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* 浏览器不支持 3D 就直接说 */
{
  const t = document.createElement('canvas');
  if (!(t.getContext('webgl2') || t.getContext('webgl'))) {
    $('.how').textContent = '这个游戏要用到 3D，你现在的浏览器打不开。换 Chrome、Safari 或者手机再试试。';
    $('#go').textContent = '暂时玩不了';
    throw new Error('no webgl');
  }
}

/* ======================= 角色 ======================= */
const ROSTER = {
  naiwa:  { name: '奶蛙', w: '中', mass: 1.0, r: 0.62, dash: 1.0, skill: '每 6 秒长出一颗心，挡下一次撞击，还把对方弹回去。' },
  naishi: { name: '奶屎', w: '重', mass: 3.0, r: 0.74, dash: 0.75, walk: 0.8, skill: '超重，几乎推不动。就是走得慢。' },
  sigma:  { name: '西格玛', w: '重', mass: 2.6, r: 0.66, dash: 1.0, skill: '抱着手臂时推不动。冲出去那一下最脆。' },
  naifen: { name: '奶粉', w: '轻', mass: 0.8, r: 0.58, dash: 1.1, walk: 1.1, skill: '撞到谁，谁就晕乎乎一秒半：走得慢，也冲不了。' },
  naiji:  { name: '奶鸡', w: '中', mass: 1.0, r: 0.6, dash: 1.0, skill: '边跑边下蛋，蛋可以拿来撞人。' },
  naidou: { name: '奶豆', w: '轻', mass: 0.75, r: 0.5, dash: 1.05, walk: 1.1, skill: '每撞飞一个，就变大一圈。' },
};
const KEYS = Object.keys(ROSTER);

/* ======================= 场景 ======================= */
const gl = $('#gl'), hud = $('#hud'), hg = hud.getContext('2d');
const R = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true });
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
const R0 = 4.6;
let W, H, DPR;
function resize() {
  W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
  R.setPixelRatio(DPR); R.setSize(W, H, false);
  hud.width = W * DPR; hud.height = H * DPR; hg.setTransform(DPR, 0, 0, DPR, 0, 0);
  cam.aspect = W / H;
  const vf = cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
  const port = W < H, el = (port ? 70 : 52) * Math.PI / 180;
  const D = Math.max((R0 + 0.7) / Math.tan(hf / 2), (R0 + 1.2) / Math.tan(vf / 2));
  cam.position.set(0, D * Math.sin(el), D * Math.cos(el)); cam.lookAt(0, -0.3, port ? 0.2 : 0.4);
  cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

scene.add(new THREE.HemisphereLight(0xffffff, 0xffd9c2, 1.6));
const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
sun.position.set(-4, 10, 6); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 }); sun.shadow.bias = -0.0008;
scene.add(sun);

// 擂台：奶油色台面 + 粉白条纹的边
function stripeTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d');
  for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#ffffff' : '#ff8fb3'; x.fillRect(i * 32, 0, 32, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 4; return t;
}
function topTex() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#fff6e3'; x.fillRect(0, 0, 1024, 1024);
  x.strokeStyle = '#ffe3b8'; x.lineWidth = 10;
  for (const r of [160, 330]) { x.beginPath(); x.arc(512, 512, r, 0, Math.PI * 2); x.stroke(); }
  x.fillStyle = '#ffe9c4'; x.font = '220px KuaiLe, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('奶', 512, 530);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const stage = new THREE.Group(); scene.add(stage);
const sideMat = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.7 });
const topMat = new THREE.MeshStandardMaterial({ map: topTex(), roughness: 0.85 });
const disk = new THREE.Mesh(new THREE.CylinderGeometry(R0, R0 * 0.94, 0.9, 96, 1), [sideMat, topMat, sideMat]);
disk.position.y = -0.45; disk.receiveShadow = true; stage.add(disk);
const warnMat = new THREE.MeshBasicMaterial({ color: 0xff5c8a, transparent: true, opacity: 0 });
const warn = new THREE.Mesh(new THREE.RingGeometry(R0 - 0.35, R0, 96), warnMat); warn.rotation.x = -Math.PI / 2; warn.position.y = 0.012; stage.add(warn);
// 手指指着的地方
const markMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
const mark = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 40), markMat); mark.rotation.x = -Math.PI / 2; mark.position.y = 0.02; mark.visible = false; scene.add(mark);
// 底下的云
const clouds = new THREE.Group(); scene.add(clouds);
const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
for (let i = 0; i < 9; i++) {
  const g = new THREE.Group(), a = i / 9 * Math.PI * 2 + rand(-0.2, 0.2), d = rand(9, 13);
  for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(new THREE.SphereGeometry(rand(0.6, 1.1), 16, 12), cloudMat); s.position.set(k * 0.9 - 1.3, rand(-0.2, 0.3), rand(-0.3, 0.3)); g.add(s); }
  g.position.set(Math.cos(a) * d, rand(-8.5, -6.5), Math.sin(a) * d); g.rotation.y = -a; clouds.add(g);
}

/* ======================= 声音 ======================= */
let ac;
function beep(f = 600, d = 0.05, v = 0.1, type = 'sine') {
  try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch { /* 不支持 */ }
}
const boing = (v = 0.12) => { beep(260, 0.12, v, 'triangle'); setTimeout(() => beep(420, 0.1, v * 0.7, 'triangle'), 40); };

/* ======================= 斗士 ======================= */
let F = [], eggs = [], T = 0, arenaR = R0, state = 'pick', me = null, outOrder = [], endAt = 0, startAt = 0;
async function makeFighter(key, x, z, isMe) {
  const c = ROSTER[key];
  const m = await loadCharacter(key, '../m/', { raw: true });
  m.scale.setScalar(1.35); scene.add(m);
  const tag = document.createElement('div'); tag.className = 'tag' + (isMe ? ' me-tag' : ''); $('#tags').append(tag);
  return { key, c, m, tag, isMe, x, z, vx: 0, vz: 0, r: c.r, mass: c.mass, size: 1, alive: true, y: 0, vy: 0,
    cool: 0, dashT: -9, shieldAt: 0, shield: key === 'naiwa', rev: -9, eggT: 2 + Math.random() * 2, squash: -9, lastHit: null, lastHitT: -9, kos: 0,
    face: Math.atan2(-x, -z), think: rand(1.2, 2.2), goal: null, wander: [0, 0], fallT: 0 };
}
function clearFighters() {
  for (const f of F) { scene.remove(f.m); f.tag.remove(); }
  for (const e of eggs) scene.remove(e.m);
  F = []; eggs = [];
}
const eggGeo = new THREE.SphereGeometry(1, 24, 18), eggMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.4 });
function layEgg(f) {
  if (eggs.length >= 4) { const old = eggs.shift(); scene.remove(old.m); }
  const m = new THREE.Mesh(eggGeo, eggMat); m.castShadow = true; m.scale.set(0.26, 0.34, 0.26); scene.add(m);
  const sp = Math.hypot(f.vx, f.vz), back = sp > 0.1 ? [-f.vx / sp, -f.vz / sp] : [Math.sin(f.face + Math.PI), Math.cos(f.face + Math.PI)];
  eggs.push({ egg: true, owner: f, lastHit: null, m, x: f.x + back[0] * (f.r + 0.3), z: f.z + back[1] * (f.r + 0.3), vx: 0, vz: 0, r: 0.28, mass: 0.35, alive: true, y: 0, vy: 0, life: 12 });
  beep(900, 0.05, 0.06);
}

/* ======================= 物理 ======================= */
const WALK = 3.4, DASH = 10.5;
const massOf = (f) => f.egg ? f.mass : f.key === 'sigma' ? (T - f.dashT < 0.5 ? 0.8 : 2.6) : f.mass;
const dashing = (f) => !f.egg && T - f.dashT < 0.35;
function dash(f, dx, dz) {
  if (f.cool > 0 || !f.alive || T < f.rev) return false;
  const l = Math.hypot(dx, dz); if (l < 0.01) return false;
  f.vx = dx / l * DASH * f.c.dash; f.vz = dz / l * DASH * f.c.dash; f.dashT = T; f.cool = f.isMe ? 0.75 : 1.5;
  if (f.isMe) beep(520, 0.09, 0.1, 'triangle');
  return true;
}
function walk(f, dx, dz, dt, k = 1) {
  const l = Math.hypot(dx, dz); if (l < 0.05) return;
  const ux = dx / l, uz = dz / l, max = WALK * (f.c.walk || 1) * k * (T < f.rev ? 0.45 : 1), along = f.vx * ux + f.vz * uz;
  if (along < max) { const a = Math.min(22 * dt, max - along); f.vx += ux * a; f.vz += uz * a; }
  // 自己走不会走出圈：靠边时往外的速度会被刹住，只有被撞才会掉下去
  const d = Math.hypot(f.x, f.z);
  if (d > arenaR - 0.55 && d > 0) { const nx = f.x / d, nz = f.z / d, out = f.vx * nx + f.vz * nz; if (out > 0) { f.vx -= nx * out; f.vz -= nz * out; } }
}
function collide(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
  if (d >= m || d === 0) return;
  const nx = dx / d, nz = dz / d;
  let ma = massOf(a), mb = massOf(b), e = 1.0;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (dashing(a) || dashing(b)) e = 1.5;
  const shA = a.shield && vn < -3, shB = b.shield && vn < -3;
  if (shA) { ma = 1e4; e = 1.8; a.shield = false; a.shieldAt = T; say(a, '❤ 比心！'); beep(1100, 0.15, 0.1); }
  else if (shB) { mb = 1e4; e = 1.8; b.shield = false; b.shieldAt = T; say(b, '❤ 比心！'); beep(1100, 0.15, 0.1); }
  const ia = 1 / ma, ib = 1 / mb, o = (m - d) / (ia + ib);
  a.x -= nx * o * ia; a.z -= nz * o * ia; b.x += nx * o * ib; b.z += nz * o * ib;
  if (vn >= 0) return;
  const j = -(1 + e) * vn / (ia + ib) * 0.625;
  a.vx -= j * ia * nx; a.vz -= j * ia * nz; b.vx += j * ib * nx; b.vz += j * ib * nz;
  const hard = -vn;
  if (hard > 2.5) {
    a.squash = b.squash = T;
    if (!a.egg && !b.egg) { a.lastHit = b; a.lastHitT = T; b.lastHit = a; b.lastHitT = T; }
    else if (a.egg && !b.egg) { const src = a.lastHit || a.owner; if (src && src !== b) { b.lastHit = src; b.lastHitT = T; } a.lastHit = b; }
    else if (b.egg && !a.egg) { const src = b.lastHit || b.owner; if (src && src !== a) { a.lastHit = src; a.lastHitT = T; } b.lastHit = a; }
    if (a.key === 'naifen' && !b.egg && b.key !== 'naifen') { b.rev = T + 1.5; say(b, '😵 晕乎乎'); }
    if (b.key === 'naifen' && !a.egg && a.key !== 'naifen') { a.rev = T + 1.5; say(a, '😵 晕乎乎'); }
    boing(clamp(hard / 50, 0.04, 0.16));
    if (hard > 6) shake = 0.25;
    if (navigator.vibrate && (a.isMe || b.isMe)) try { navigator.vibrate(clamp(hard * 3, 10, 40)); } catch { /* */ }
  }
}
function step(dt) {
  T += dt;
  const g = T - startAt;
  arenaR = g < 20 ? R0 : g < 70 ? lerp(R0, 2.2, (g - 20) / 50) : Math.max(1.3, 2.2 - (g - 70) * 0.03);
  const all = [...F, ...eggs];
  for (const f of all) {
    if (!f.alive) { f.vy -= 30 * dt; f.y += f.vy * dt; f.x += f.vx * dt; f.z += f.vz * dt; continue; }
    const damp = Math.exp(-(f.egg ? 1.3 : dashing(f) ? 0.8 : 3.2) * dt); f.vx *= damp; f.vz *= damp;
    f.x += f.vx * dt; f.z += f.vz * dt;
    if (!f.egg) {
      f.cool = Math.max(0, f.cool - dt);
      if (f.key === 'naiwa' && !f.shield && T - f.shieldAt > 6) f.shield = true;
      if (f.key === 'naiji' && state === 'play') { f.eggT -= dt * (Math.hypot(f.vx, f.vz) > 1 ? 1 : 0.35); if (f.eggT <= 0) { f.eggT = 4; layEgg(f); } }
    } else f.life -= dt;
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].alive && all[j].alive) collide(all[i], all[j]);
  for (const f of all) if (f.alive && (Math.hypot(f.x, f.z) > arenaR + 0.1 || (f.egg && f.life <= 0))) knockOut(f);
}
function knockOut(f) {
  if (endAt && !f.egg) return;
  f.alive = false; f.vy = f.egg ? 0 : 8; f.fallT = T;
  const d = Math.hypot(f.x, f.z) || 1; f.vx += f.x / d * 3; f.vz += f.z / d * 3;
  if (f.egg) return;
  const killer = f.lastHit && T - f.lastHitT < 3.5 && f.lastHit.alive ? f.lastHit : null;
  if (killer) { killer.kos++; if (killer.key === 'naidou') { killer.size *= 1.18; killer.r = killer.c.r * killer.size; killer.mass = killer.c.mass * killer.size ** 2; say(killer, '变大了！'); } }
  outOrder.push({ f, by: killer });
  stamp(f, f.isMe ? '你掉下去了' : '出局！'); beep(700, 0.25, 0.1); setTimeout(() => beep(350, 0.3, 0.1), 120);
  updateRoster();
}

/* ======================= 电脑：慢一点、笨一点 ======================= */
function think(f, dt) {
  if (!f.alive) return;
  const edge = arenaR - Math.hypot(f.x, f.z);
  f.think -= dt;
  if (f.think <= 0) {
    f.think = rand(0.8, 1.8);
    const foes = F.filter((o) => o !== f && o.alive);
    f.goal = foes.length && Math.random() < 0.75 ? foes[Math.floor(Math.random() * foes.length)] : null;
    f.wander = [rand(-1, 1) * arenaR * 0.5, rand(-1, 1) * arenaR * 0.5];
    // 靠近目标、方向差不多对的时候才冲，而且经常犹豫
    const o = f.goal;
    if (o && f.cool <= 0 && T - startAt > 3) {
      const dx = o.x - f.x, dz = o.z - f.z, dd = Math.hypot(dx, dz);
      if (dd < 2.6 && Math.random() < 0.55) { const ang = Math.atan2(dz, dx) + rand(-0.45, 0.45); dash(f, Math.cos(ang), Math.sin(ang)); }
    }
  }
  let tx, tz;
  if (edge < 1.1) { tx = -f.x; tz = -f.z; }
  else if (f.goal?.alive) { tx = f.goal.x - f.x; tz = f.goal.z - f.z; }
  else { tx = f.wander[0] - f.x; tz = f.wander[1] - f.z; }
  if (!dashing(f)) walk(f, tx, tz, dt, 0.7);
}

/* ======================= 操作：按住走，点一下冲 ======================= */
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
let hold = null, tapFx = null, shake = 0;
function worldAt(x, y) { ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, -(y / H) * 2 + 1), cam); return ray.ray.intersectPlane(plane, hit) ? [hit.x, hit.z] : null; }
gl.addEventListener('pointerdown', (e) => {
  if (state !== 'play' || !me?.alive) return;
  gl.setPointerCapture(e.pointerId);
  hold = { t0: performance.now(), x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
});
gl.addEventListener('pointermove', (e) => { if (hold) { hold.x = e.clientX; hold.y = e.clientY; } });
gl.addEventListener('pointerup', () => {
  if (!hold) return;
  const quick = performance.now() - hold.t0 < 260 && Math.hypot(hold.x - hold.x0, hold.y - hold.y0) < 24;
  if (quick && me?.alive) {
    const p = worldAt(hold.x, hold.y);
    if (p) {
      const dx = p[0] - me.x, dz = p[1] - me.z;
      if (dash(me, dx, dz)) tapFx = { x: p[0], z: p[1], t: T }; else toast(T < me.rev ? '晕着呢，等一下' : '喘口气……', 700, true);
    }
  }
  hold = null;
});
gl.addEventListener('pointercancel', () => { hold = null; });
// 电脑键盘：WASD / 方向键走，空格冲
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key === ' ' && state === 'play' && me?.alive) { e.preventDefault(); const sp = Math.hypot(me.vx, me.vz); dash(me, sp > 0.3 ? me.vx : Math.sin(me.face), sp > 0.3 ? me.vz : Math.cos(me.face)); }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
function control(dt) {
  if (!me?.alive) return;
  let dx = 0, dz = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx--; if (keys.has('d') || keys.has('arrowright')) dx++;
  if (keys.has('w') || keys.has('arrowup')) dz--; if (keys.has('s') || keys.has('arrowdown')) dz++;
  if (hold && performance.now() - hold.t0 > 120) {
    const p = worldAt(hold.x, hold.y);
    if (p) { dx = p[0] - me.x; dz = p[1] - me.z; if (Math.hypot(dx, dz) < 0.25) dx = dz = 0; mark.position.set(p[0], 0.02, p[1]); mark.visible = true; }
  } else mark.visible = false;
  if ((dx || dz) && !dashing(me)) walk(me, dx, dz, dt);
}

/* ======================= 画面 ======================= */
const toScreen = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
let toastT;
function toast(s, ms = 1500, small = false) { const t = $('#toast'); t.textContent = s; t.classList.toggle('small', small); t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, ms); }
function say(f, s) { f.sayT = T; f.sayS = s; }
function stamp(f, s) {
  const [x, y] = toScreen(f.x, 1, f.z), el = document.createElement('div');
  el.className = 'stamp'; el.textContent = s; el.style.left = clamp(x, 80, W - 80) + 'px'; el.style.top = clamp(y, 90, H - 80) + 'px';
  $('#tags').append(el); setTimeout(() => el.remove(), 1700);
}
function updateRoster() { $('#roster').innerHTML = F.map((f) => `<span class="${f.isMe ? 'me' : ''}${f.alive ? '' : ' out'}">${f.isMe ? '你 ' : ''}${f.c.name}</span>`).join(''); }
const lerpAngle = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

function draw() {
  const s = arenaR / R0; disk.scale.set(s, 1, s); warn.scale.set(s, s, 1);
  warnMat.opacity = arenaR < R0 && state === 'play' ? 0.35 + 0.3 * Math.sin(T * 7) : 0;
  clouds.rotation.y = T * 0.03;
  for (const f of [...F, ...eggs]) {
    const m = f.m;
    if (f.egg) { m.position.set(f.x, f.y + 0.34, f.z); m.visible = f.y > -20; continue; }
    m.position.set(f.x, f.y, f.z);
    const sp = Math.hypot(f.vx, f.vz), moving = state === 'play' && f.alive && sp > 0.6 && !dashing(f);
    if (sp > 0.6) f.face = lerpAngle(f.face, Math.atan2(f.vx, f.vz), 0.2);
    m.rotation.set(f.alive ? clamp(sp * 0.02, 0, 0.3) : (T - f.fallT) * 4, f.alive ? f.face : f.face + (T - f.fallT) * 9, moving ? Math.sin(T * 18) * 0.12 : 0);
    const k = T - f.squash, sq = k >= 0 && k < 0.8 ? Math.exp(-k * 6) * Math.cos(k * 26) * 0.3 : 0;
    const br = reduce ? 0 : Math.sin(T * 3 + f.x) * 0.02, kk = m.userData.k;
    if (moving) m.position.y += Math.abs(Math.sin(T * 9)) * 0.08;
    m.userData.inner.scale.set(kk * (1 + sq * 0.6 - br * 0.5), kk * (1 - sq + br), kk * (1 + sq * 0.6 - br * 0.5));
    m.scale.setScalar(1.35 * f.size);
    const pulse = 0.5 + 0.5 * Math.sin(T * 6), dizzy = T < f.rev;
    for (const mt of m.userData.mats) if (mt.emissive) mt.emissive.setRGB(f.shield ? 0.22 * pulse : 0, dizzy ? 0.2 : f.shield ? 0.05 * pulse : 0, f.shield ? 0.1 * pulse : dizzy ? 0.12 : 0);
    m.visible = f.y > -25;
  }
  cam.position.x = shake > 0 ? rand(-shake, shake) * 0.3 : 0; shake = Math.max(0, shake - 0.016);
  R.render(scene, cam);
  hg.clearRect(0, 0, W, H);
  if (state === 'play' && me?.alive) {
    const [px, py] = toScreen(me.x, 0, me.z);
    hg.lineWidth = 5; hg.lineCap = 'round';
    hg.strokeStyle = 'rgba(255,255,255,.6)'; hg.beginPath(); hg.ellipse(px, py, 34 * me.size, 15 * me.size, 0, 0, Math.PI * 2); hg.stroke();
    hg.strokeStyle = me.cool > 0 ? '#ff7fa8' : '#ffd65c'; hg.beginPath();
    hg.ellipse(px, py, 34 * me.size, 15 * me.size, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - me.cool / 0.75)); hg.stroke();
  }
  if (tapFx && T - tapFx.t < 0.4) {
    const [x, y] = toScreen(tapFx.x, 0, tapFx.z), k = (T - tapFx.t) / 0.4;
    hg.strokeStyle = `rgba(255,127,168,${1 - k})`; hg.lineWidth = 4; hg.beginPath(); hg.ellipse(x, y, 10 + k * 40, 5 + k * 18, 0, 0, Math.PI * 2); hg.stroke();
  }
  for (const f of F) {
    if (!f.alive || state === 'pick' || state === 'load') { f.tag.style.display = 'none'; continue; }
    const [x, y] = toScreen(f.x, 1.5 * f.size + 0.2, f.z);
    const st = T - (f.sayT ?? -9) < 1.2 ? f.sayS : T < f.rev ? '😵 晕乎乎' : f.shield ? '❤' : '';
    f.tag.style.display = ''; f.tag.style.left = x + 'px'; f.tag.style.top = y + 'px';
    const html = `${f.isMe ? '<b>你</b>' : ''}${st ? `<i>${st}</i>` : ''}`;
    if (f.tag._h !== html) { f.tag.innerHTML = html; f.tag._h = html; }
  }
}

/* ======================= 流程 ======================= */
let pick = null;
function buildCards() {
  $('#cards').innerHTML = KEYS.map((k) => {
    const c = ROSTER[k];
    return `<button class="card" type="button" data-k="${k}" aria-pressed="false"><span class="w">${c.w}</span><img src="../naiwa/img/${k}-s.webp" alt=""><b>${c.name}</b><p>${c.skill}</p></button>`;
  }).join('');
  $('#cards').onclick = (e) => {
    const b = e.target.closest('.card'); if (!b) return;
    pick = b.dataset.k; beep(700, 0.05, 0.07);
    document.querySelectorAll('.card').forEach((c) => c.setAttribute('aria-pressed', c === b));
    $('#go').disabled = false; $('#go').textContent = `用${ROSTER[pick].name}开打`;
  };
}
let seenTut = false;
try { seenTut = !!localStorage.getItem('brawl-tut'); } catch { /* */ }
function go() {
  if (!pick) return;
  if (!seenTut) { $('#pick').hidden = true; $('#tut').hidden = false; return; }
  startMatch();
}
async function startMatch() {
  $('#pick').hidden = true; $('#end').hidden = true; $('#tut').hidden = true;
  clearFighters(); outOrder = []; endAt = 0; warned = false; state = 'load'; $('#timer').textContent = ''; toast('准备……', 4000, true);
  const others = KEYS.filter((k) => k !== pick).sort(() => Math.random() - 0.5).slice(0, 3);
  const keys = [pick, ...others], spots = [[0, 2.6], [-2.6, 0], [0, -2.6], [2.6, 0]];
  F = await Promise.all(keys.map((k, i) => makeFighter(k, spots[i][0], spots[i][1], i === 0)));
  me = F[0]; updateRoster(); $('#skill').textContent = `${me.c.name}：${me.c.skill}`;
  T = 0; startAt = 0; arenaR = R0; state = 'count';
  for (const [i, s] of ['3', '2', '1', '开打！'].entries()) setTimeout(() => { toast(s, 700); beep(i < 3 ? 520 : 880, 0.12, 0.1); }, i * 650);
  setTimeout(() => { state = 'play'; startAt = T; toast('按住走，点一下冲', 2600, true); }, 1950);
}
function finish() {
  state = 'end'; mark.visible = false;
  const alive = F.filter((f) => f.alive), order = [...alive, ...outOrder.map((o) => o.f).reverse()];
  const rank = order.indexOf(me) + 1;
  $('#end-title').textContent = rank === 1 ? `🎉 ${me.c.name}赢了！` : `第 ${rank} 名，再来一把？`;
  $('#end-log').innerHTML = order.map((f, i) => {
    const o = outOrder.find((x) => x.f === f);
    const how = !o ? (alive.length > 1 ? '还在台上' : '站到了最后') : o.by ? `被${o.by.c.name}撞下去` : '自己掉下去了';
    return `<li class="${f.isMe ? 'me' : ''}"><span>${i + 1}</span><span>${f.isMe ? '你 · ' : ''}${f.c.name}　${how}${f.kos ? `，撞飞 ${f.kos} 个` : ''}</span></li>`;
  }).join('');
  $('#end').hidden = false; $('#skill').textContent = '';
  if (rank === 1) [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.18, 0.1), i * 120)); else beep(300, 0.3, 0.08);
}
$('#go').onclick = go;
$('#help').onclick = () => { $('#pick').hidden = true; $('#tut').hidden = false; };
$('#tut-ok').onclick = () => { seenTut = true; try { localStorage.setItem('brawl-tut', '1'); } catch { /* */ } $('#tut').hidden = true; if (pick) startMatch(); else $('#pick').hidden = false; };
$('#again').onclick = startMatch;
$('#repick').onclick = () => { $('#end').hidden = true; $('#pick').hidden = false; state = 'pick'; clearFighters(); $('#timer').textContent = ''; $('#roster').innerHTML = ''; $('#skill').textContent = ''; idleShow(); };

async function idleShow() {
  const list = await Promise.all(KEYS.map((k, i) => { const a = i / KEYS.length * Math.PI * 2; return makeFighter(k, Math.sin(a) * 2.6, Math.cos(a) * 2.6, false); }));
  if (state !== 'pick') { list.forEach((f) => { scene.remove(f.m); f.tag.remove(); }); return; }
  F = list; F.forEach((f) => { f.face = 0; });
}

/* ======================= 主循环 ======================= */
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === 'play' || state === 'end') {
    const n = Math.ceil(dt / (1 / 120));
    for (let i = 0; i < n; i++) {
      const h = dt / n;
      if (state === 'play') { control(h); F.forEach((f) => { if (!f.isMe) think(f, h); }); }
      step(h);
    }
    if (state === 'play') {
      const alive = F.filter((f) => f.alive);
      if (!endAt && (alive.length <= 1 || !me.alive)) endAt = T + 1.4;
      if (endAt && T > endAt) { endAt = 0; finish(); }
      const g = T - startAt;
      $('#timer').textContent = g < 20 ? '' : '⭕';
      if (g > 20 && !warned) { warned = true; toast('圈要变小了！', 1400, true); }
    }
    eggs = eggs.filter((e) => { if (!e.alive && e.y < -20) { scene.remove(e.m); return false; } return true; });
  } else { T += dt; if (state === 'pick') F.forEach((f) => { f.face = lerpAngle(f.face, Math.sin(T + f.x) * 0.5, 0.05); }); }
  draw();
}
let warned = false;
buildCards(); idleShow(); requestAnimationFrame(loop);
window.__brawl = { get state() { return state; }, get F() { return F; }, dash: (dx, dz) => dash(me, dx, dz), resetWarn: () => { warned = false; } };
