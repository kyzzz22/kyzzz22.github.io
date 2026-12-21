import { THREE, loadCharacter, engraveMaterial, computeLight, applyLight, U, rgb, hourNow } from '../lib/engrave.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ======================= 角色 ======================= */
const ROSTER = {
  naiwa:  { name: '奶蛙', w: '中', mass: 1.0, r: 0.62, dash: 1.0, skill: '比心：每 6 秒长出一颗心，挡下一次撞击，把对方弹回去。' },
  naishi: { name: '奶屎', w: '重', mass: 3.0, r: 0.74, dash: 0.62, fric: 2.6, skill: '几乎推不动，但自己也冲不快。' },
  sigma:  { name: '西格玛', w: '重/轻', mass: 2.6, r: 0.66, dash: 1.0, skill: '抱臂时推不动。冲出去那一下会松手，最脆。' },
  naifen: { name: '奶粉', w: '轻', mass: 0.8, r: 0.58, dash: 1.1, skill: '说反话：被它撞到的人，三秒内方向全反。' },
  naiji:  { name: '奶鸡', w: '中', mass: 1.0, r: 0.6, dash: 1.0, skill: '边跑边下蛋，蛋可以被撞来撞去。' },
  naidou: { name: '奶豆', w: '轻', mass: 0.75, r: 0.5, dash: 1.05, skill: '野心：每撞飞一个，就大一圈。' },
};
const KEYS = Object.keys(ROSTER);

/* ======================= 场景 ======================= */
{
  const t = document.createElement('canvas');
  if (!(t.getContext('webgl2') || t.getContext('webgl'))) {
    document.querySelector('.how').textContent = '这个游戏要用到 3D，你现在的浏览器打不开。换 Chrome、Safari 或者手机再试试。';
    document.querySelector('#go').textContent = '暂时玩不了';
    throw new Error('no webgl');
  }
}
const gl = $('#gl'), hud = $('#hud'), hg = hud.getContext('2d');
const R = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true });
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
let W, H, DPR;
const R0 = 4.6;
function resize() {
  W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
  R.setPixelRatio(DPR); R.setSize(W, H, false); U.uDPR.value = DPR;
  hud.width = W * DPR; hud.height = H * DPR; hg.setTransform(DPR, 0, 0, DPR, 0, 0);
  cam.aspect = W / H;
  const vf = cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
  const port = W < H, D = Math.max((R0 + 0.9) / Math.tan(hf / 2), (R0 + 1.4) / Math.tan(vf / 2)), el = (port ? 64 : 56) * Math.PI / 180;
  cam.position.set(0, D * Math.sin(el), D * Math.cos(el)); cam.lookAt(0, 0, 0.5);
  cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let light;
function relight() {
  light = computeLight(hourNow()); applyLight(light);
  document.body.style.setProperty('--bg', rgb(light.bg)); document.body.style.background = rgb(light.bg);
  $('meta[name=theme-color]').content = rgb(light.bg);
  document.documentElement.style.setProperty('--warm', rgb(light.warm.map((v) => Math.min(255, v))));
}
relight(); setInterval(relight, 60000);

// 擂台
const stage = new THREE.Group(); scene.add(stage);
const disk = new THREE.Mesh(new THREE.CylinderGeometry(R0, R0 * 0.97, 0.8, 120, 1), engraveMaterial({ color: new THREE.Color(0.82, 0.82, 0.82) }));
disk.position.y = -0.4; stage.add(disk);
const rimMat = new THREE.MeshBasicMaterial({ color: 0xf4f5ff, transparent: true, opacity: 0.9 });
const rim = new THREE.Mesh(new THREE.RingGeometry(R0 - 0.06, R0, 160), rimMat); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.01; stage.add(rim);
const inner = new THREE.Mesh(new THREE.RingGeometry(R0 * 0.32 - 0.02, R0 * 0.32, 120), new THREE.MeshBasicMaterial({ color: 0xf4f5ff, transparent: true, opacity: 0.35 }));
inner.rotation.x = -Math.PI / 2; inner.position.y = 0.012; scene.add(inner);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
const shadowGeo = new THREE.CircleGeometry(1, 40);

/* ======================= 声音 ======================= */
let ac;
function beep(f = 600, d = 0.05, v = 0.12, type = 'square') {
  try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch { /* 不支持 */ }
}

/* ======================= 斗士 ======================= */
let F = [], eggs = [], T = 0, arenaR = R0, state = 'pick', me = null, outOrder = [], endAt = 0, startAt = 0;
async function makeFighter(key, x, z, isMe) {
  const c = ROSTER[key];
  const m = await loadCharacter(key, '../m/');
  m.scale.setScalar(1.35);
  const sh = new THREE.Mesh(shadowGeo, shadowMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
  scene.add(m); scene.add(sh);
  const tag = document.createElement('div'); tag.className = 'tag'; $('#tags').append(tag);
  return { key, c, m, sh, tag, isMe, x, z, vx: 0, vz: 0, r: c.r, mass: c.mass, size: 1, alive: true, y: 0, vy: 0,
    cool: 0, dashT: -9, shieldAt: 0, shield: key === 'naiwa', rev: -9, eggT: 2 + Math.random() * 2, squash: -9, lastHit: null, lastHitT: -9, kos: 0,
    face: Math.atan2(-x, -z), think: rand(0.3, 1.2), fallT: 0 };
}
function clearFighters() {
  for (const f of F) { scene.remove(f.m); scene.remove(f.sh); f.tag.remove(); }
  for (const e of eggs) scene.remove(e.m);
  F = []; eggs = [];
}

/* 蛋 */
const eggGeo = new THREE.SphereGeometry(1, 28, 20);
function layEgg(f) {
  if (eggs.length >= 4) { const old = eggs.shift(); scene.remove(old.m); }
  const m = new THREE.Mesh(eggGeo, engraveMaterial({ color: new THREE.Color(1, 1, 1) }));
  m.scale.set(0.26, 0.34, 0.26); scene.add(m);
  const back = Math.hypot(f.vx, f.vz) > 0.1 ? [-f.vx, -f.vz].map((v) => v / Math.hypot(f.vx, f.vz)) : [Math.sin(f.face + Math.PI), Math.cos(f.face + Math.PI)];
  eggs.push({ egg: true, m, x: f.x + back[0] * (f.r + 0.3), z: f.z + back[1] * (f.r + 0.3), vx: 0, vz: 0, r: 0.28, mass: 0.35, alive: true, y: 0, vy: 0, life: 12 });
  beep(900, 0.04, 0.08, 'triangle');
}

/* ======================= 物理 ======================= */
function massOf(f) {
  if (f.egg) return f.mass;
  if (f.key === 'sigma') return T - f.dashT < 0.55 ? 0.8 : 2.6;
  return f.mass;
}
function dash(f, dx, dz, p) {
  if (f.cool > 0 || !f.alive) return;
  if (T < f.rev) { dx = -dx; dz = -dz; }
  const l = Math.hypot(dx, dz) || 1, sp = (3.2 + 10.5 * p) * f.c.dash;
  f.vx = dx / l * sp; f.vz = dz / l * sp; f.dashT = T; f.cool = f.isMe ? 0.85 : 1.1;
  if (f.isMe) beep(300 + p * 500, 0.08, 0.12);
}
function collide(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
  if (d >= m || d === 0) return;
  const nx = dx / d, nz = dz / d;
  let ma = massOf(a), mb = massOf(b), e = 1.15;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  // 比心盾：自己不动，把对方加倍弹回去
  const shieldA = a.shield && vn < -2.5, shieldB = b.shield && vn < -2.5;
  if (shieldA) { ma = 1e4; e = 1.7; a.shield = false; a.shieldAt = T; say(a, '比心！'); beep(1200, 0.12, 0.12, 'sine'); }
  else if (shieldB) { mb = 1e4; e = 1.7; b.shield = false; b.shieldAt = T; say(b, '比心！'); beep(1200, 0.12, 0.12, 'sine'); }
  const ia = 1 / ma, ib = 1 / mb, o = (m - d) / (ia + ib);
  a.x -= nx * o * ia; a.z -= nz * o * ia; b.x += nx * o * ib; b.z += nz * o * ib;
  if (vn >= 0) return;
  const j = -e * vn / (ia + ib);
  a.vx -= j * ia * nx; a.vz -= j * ia * nz; b.vx += j * ib * nx; b.vz += j * ib * nz;
  const hard = -vn;
  if (hard > 2) {
    a.squash = b.squash = T;
    if (!a.egg && !b.egg) { a.lastHit = b; a.lastHitT = T; b.lastHit = a; b.lastHitT = T; }
    else if (a.egg && !b.egg) a.lastHit = b; else if (b.egg && !a.egg) b.lastHit = a;
    if (a.key === 'naifen' && !b.egg && b.key !== 'naifen') { b.rev = T + 3; say(b, '反了！'); }
    if (b.key === 'naifen' && !a.egg && a.key !== 'naifen') { a.rev = T + 3; say(a, '反了！'); }
    beep(clamp(140 + hard * 22, 140, 520), 0.07, clamp(hard / 30, 0.05, 0.2), 'square');
    if (navigator.vibrate && (a.isMe || b.isMe)) try { navigator.vibrate(clamp(hard * 3, 10, 40)); } catch { /* */ }
  }
}
function step(dt) {
  T += dt;
  // 缩圈：15 秒后开始，60 秒缩到 2.6，之后继续缩
  const g = T - startAt;
  arenaR = g < 15 ? R0 : g < 60 ? lerp(R0, 2.1, (g - 15) / 45) : Math.max(1.15, 2.1 - (g - 60) * 0.04);
  const all = [...F, ...eggs];
  for (const f of all) {
    if (!f.alive) { f.vy -= 30 * dt; f.y += f.vy * dt; f.x += f.vx * dt; f.z += f.vz * dt; continue; }
    const k = f.egg ? 1.1 : f.c.fric || 1.7;
    const damp = Math.exp(-k * dt); f.vx *= damp; f.vz *= damp;
    f.x += f.vx * dt; f.z += f.vz * dt;
    if (!f.egg) {
      f.cool = Math.max(0, f.cool - dt);
      if (f.key === 'naiwa' && !f.shield && T - f.shieldAt > 6) { f.shield = true; }
      if (f.key === 'naiji' && state === 'play') { f.eggT -= dt * (Math.hypot(f.vx, f.vz) > 1 ? 1 : 0.35); if (f.eggT <= 0) { f.eggT = 4; layEgg(f); } }
    } else { f.life -= dt; }
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].alive && all[j].alive) collide(all[i], all[j]);
  for (const f of all) {
    if (!f.alive) continue;
    const d = Math.hypot(f.x, f.z);
    if (d > arenaR + 0.12 || (f.egg && f.life <= 0)) knockOut(f);
  }
}
function knockOut(f) {
  if (endAt && !f.egg) return; // 胜负已分，不再算
  f.alive = false; f.vy = f.egg ? 0 : 9; f.fallT = T;
  const d = Math.hypot(f.x, f.z) || 1; f.vx += f.x / d * 4; f.vz += f.z / d * 4;
  if (f.egg) return;
  const killer = f.lastHit && T - f.lastHitT < 3.5 && f.lastHit.alive ? f.lastHit : null;
  if (killer) { killer.kos++; if (killer.key === 'naidou') { killer.size *= 1.18; killer.r = killer.c.r * killer.size; killer.mass = killer.c.mass * killer.size ** 2; say(killer, '又大了'); } }
  outOrder.push({ f, by: killer });
  stamp(f, '被抬走'); beep(180, 0.35, 0.2, 'sawtooth');
  updateRoster();
}

/* ======================= 电脑 ======================= */
function think(f) {
  f.think -= 1 / 60;
  if (f.think > 0 || f.cool > 0 || !f.alive) return;
  f.think = rand(0.35, 1.1);
  const foes = [...F].filter((o) => o !== f && o.alive);
  if (!foes.length) return;
  const myEdge = arenaR - Math.hypot(f.x, f.z);
  let best = null, bs = -1e9;
  for (const o of foes) {
    const d = Math.hypot(o.x - f.x, o.z - f.z), edge = arenaR - Math.hypot(o.x, o.z);
    const s = -d * 0.6 - edge * 1.2 + (o.isMe ? 0.8 : 0) + rand(-1, 1);
    if (s > bs) { bs = s; best = o; }
  }
  let ax = best.x + best.vx * 0.15 - f.x, az = best.z + best.vz * 0.15 - f.z;
  const dist = Math.hypot(ax, az);
  // 自己快掉下去了，先往中间跑
  if (myEdge < 1.0) { const l = Math.hypot(f.x, f.z) || 1; ax = lerp(ax / dist, -f.x / l, 0.75); az = lerp(az / dist, -f.z / l, 0.75); }
  // 撞过去会不会把自己也带出去？距离太远就少用点力
  const ang = Math.atan2(az, ax) + rand(-0.28, 0.28);
  const p = clamp(dist / 5.5 + 0.35, 0.4, 1);
  if (T < f.rev) { dash(f, -Math.cos(ang), -Math.sin(ang), p); return; } // 电脑也会被说反话，但它知道
  dash(f, Math.cos(ang), Math.sin(ang), p);
}

/* ======================= 操作 ======================= */
let aim = null;
gl.addEventListener('pointerdown', (e) => {
  if (state !== 'play' || !me?.alive) return;
  gl.setPointerCapture(e.pointerId); aim = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
});
gl.addEventListener('pointermove', (e) => { if (aim) { aim.x = e.clientX; aim.y = e.clientY; } });
const release = () => {
  if (!aim) return;
  const dx = aim.x0 - aim.x, dy = aim.y0 - aim.y, l = Math.hypot(dx, dy), p = clamp(l / (Math.min(W, H) * 0.32), 0, 1);
  aim = null;
  if (p < 0.1 || !me?.alive) return;
  if (me.cool > 0) { toast('还在喘气'); return; }
  dash(me, dx, dy, p); // 屏幕往右 = 世界 +x，屏幕往下 ≈ 世界 +z
};
gl.addEventListener('pointerup', release); gl.addEventListener('pointercancel', () => { aim = null; });

/* ======================= 画面 ======================= */
const toScreen = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H, v.z]; };
let toastT;
function toast(s, ms = 1800) { const t = $('#toast'); t.textContent = s; t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, ms); }
function say(f, s) { f.sayT = T; f.sayS = s; }
function stamp(f, s) {
  const [x, y] = toScreen(f.x, 1, f.z), el = document.createElement('div');
  el.className = 'stamp'; el.textContent = s; el.style.left = clamp(x, 60, W - 60) + 'px'; el.style.top = clamp(y, 80, H - 60) + 'px';
  $('#tags').append(el); setTimeout(() => el.remove(), 1700);
}
function updateRoster() {
  $('#roster').innerHTML = F.map((f) => `<span class="${f.isMe ? 'me' : ''}${f.alive ? '' : ' out'}">${f.isMe ? '你·' : ''}${f.c.name}</span>`).join('');
}

function draw() {
  const ink = light.ink;
  // 擂台缩小
  const s = arenaR / R0; disk.scale.set(s, 1, s); rim.scale.set(s, s, 1);
  const warn = arenaR < R0 && state === 'play';
  rimMat.color.setRGB(...(warn ? light.warm : ink).map((v) => v / 255), THREE.SRGBColorSpace);
  rimMat.opacity = warn ? 0.6 + 0.4 * Math.sin(T * 8) : 0.9;
  inner.visible = arenaR > R0 * 0.4;
  const lx = light.side * 0.5;
  for (const f of [...F, ...eggs]) {
    const m = f.m;
    m.position.set(f.x, f.y, f.z);
    if (f.egg) { m.position.y = f.y + 0.34; m.visible = f.y > -20; continue; }
    const sp = Math.hypot(f.vx, f.vz);
    if (sp > 1.2) f.face = lerpAngle(f.face, Math.atan2(f.vx, f.vz), 0.25);
    m.rotation.y = f.alive ? f.face : f.face + (T - f.fallT) * 9;
    m.rotation.x = f.alive ? clamp(sp * 0.025, 0, 0.35) : (T - f.fallT) * 4;
    const k = (T - f.squash), sq = k >= 0 && k < 0.8 ? Math.exp(-k * 6) * Math.cos(k * 26) * 0.28 : 0;
    const br = reduce ? 0 : Math.sin(T * 3 + f.x) * 0.015, kk = m.userData.k;
    m.userData.inner.scale.set(kk * (1 + sq * 0.6 - br * 0.5), kk * (1 - sq + br), kk * (1 + sq * 0.6 - br * 0.5));
    m.scale.setScalar(1.35 * f.size);
    const fa = f.alive ? 0 : clamp((T - f.fallT) * 3, 0, 1);
    for (const mt of m.userData.mats) { mt.uniforms.uAlive.value = fa; mt.uniforms.uFlash.value = f.shield ? 0.06 + 0.04 * Math.sin(T * 6) : 0; }
    m.visible = f.y > -25;
    f.sh.visible = f.alive; f.sh.position.set(f.x - lx * 0.3, 0.02, f.z + 0.12); f.sh.scale.setScalar(f.r * 0.95);
  }
  R.render(scene, cam);
  // HUD：瞄准线、冷却圈
  hg.clearRect(0, 0, W, H);
  if (state === 'play' && me?.alive) {
    const [px, py] = toScreen(me.x, 0, me.z);
    hg.lineWidth = 2; hg.strokeStyle = rgb(ink, 0.9);
    if (me.cool > 0) { hg.beginPath(); hg.arc(px, py, 38 * me.size, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - me.cool / 0.85)); hg.stroke(); }
    if (aim) {
      let dx = aim.x0 - aim.x, dy = aim.y0 - aim.y; const l = Math.hypot(dx, dy), p = clamp(l / (Math.min(W, H) * 0.32), 0, 1);
      if (l > 4) {
        if (T < me.rev) { dx = -dx; dy = -dy; }
        const ux = dx / l, uy = dy / l, L = 40 + p * 150, col = p >= 1 ? light.warm : ink;
        hg.strokeStyle = rgb(col); hg.setLineDash([6, 6]); hg.beginPath(); hg.moveTo(px + ux * 30, py + uy * 30); hg.lineTo(px + ux * L, py + uy * L); hg.stroke(); hg.setLineDash([]);
        hg.beginPath(); hg.moveTo(px + ux * L + uy * 9 - ux * 12, py + uy * L - ux * 9 - uy * 12); hg.lineTo(px + ux * (L + 4), py + uy * (L + 4)); hg.lineTo(px + ux * L - uy * 9 - ux * 12, py + uy * L + ux * 9 - uy * 12); hg.stroke();
        hg.strokeStyle = rgb(ink, 0.35); hg.beginPath(); hg.arc(aim.x0, aim.y0, 6, 0, Math.PI * 2); hg.moveTo(aim.x0, aim.y0); hg.lineTo(aim.x, aim.y); hg.stroke();
      }
    }
  }
  // 头顶标签
  for (const f of F) {
    if (!f.alive || state === 'pick') { f.tag.style.display = 'none'; continue; }
    const [x, y] = toScreen(f.x, 1.45 * f.size + 0.25, f.z);
    const st = T - (f.sayT ?? -9) < 1.2 ? f.sayS : T < f.rev ? `反话 ${Math.ceil(f.rev - T)}` : f.shield ? '♥' : f.key === 'sigma' && T - f.dashT > 0.55 ? '抱臂' : '';
    f.tag.style.display = ''; f.tag.style.left = x + 'px'; f.tag.style.top = y + 'px';
    const html = `${f.isMe ? '<b>YOU</b>' : ''}${st ? `<i>${st}</i>` : ''}`;
    if (f.tag._h !== html) { f.tag.innerHTML = html; f.tag._h = html; }
  }
}
const lerpAngle = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

/* ======================= 流程 ======================= */
let pick = null;
function buildCards() {
  $('#cards').innerHTML = KEYS.map((k) => {
    const c = ROSTER[k], sp = window.SPECIES?.[k];
    return `<button class="card" type="button" data-k="${k}" aria-pressed="false"><span class="w">${c.w}</span><img src="../naiwa/img/${k}-s.webp" alt=""><b>${c.name}</b><span class="la">${sp?.la || ''}</span><p>${c.skill}</p></button>`;
  }).join('');
  $('#cards').onclick = (e) => {
    const b = e.target.closest('.card'); if (!b) return;
    pick = b.dataset.k; beep(700, 0.04, 0.08);
    document.querySelectorAll('.card').forEach((c) => c.setAttribute('aria-pressed', c === b));
    $('#go').disabled = false; $('#go').textContent = `用${ROSTER[pick].name}上台`;
  };
}
async function startMatch() {
  if (!pick) return;
  $('#pick').hidden = true; $('#end').hidden = true;
  clearFighters(); outOrder = []; state = 'load'; toast('上台中……', 4000);
  const others = KEYS.filter((k) => k !== pick).sort(() => Math.random() - 0.5).slice(0, 3);
  const keys = [pick, ...others], spots = [[0, 2.7], [-2.7, 0], [0, -2.7], [2.7, 0]];
  F = await Promise.all(keys.map((k, i) => makeFighter(k, spots[i][0], spots[i][1], i === 0)));
  me = F[0]; updateRoster();
  T = 0; startAt = 0; arenaR = R0; state = 'count';
  for (const [i, s] of ['3', '2', '1', '撞！'].entries()) setTimeout(() => { toast(s, 900); beep(i < 3 ? 500 : 900, 0.1, 0.12, 'sine'); }, i * 650);
  setTimeout(() => { state = 'play'; startAt = T; toast('按住往后拉，松手冲出去', 2400); }, 1950);
}
function finish() {
  state = 'end';
  const alive = F.filter((f) => f.alive), order = [...alive, ...outOrder.map((o) => o.f).reverse()];
  const myRank = order.indexOf(me) + 1;
  $('#end-title').textContent = myRank === 1 ? `你是最后站着的${me.c.name}。` : `你被抬走了，第 ${myRank} 名。`;
  $('#end-log').innerHTML = order.map((f, i) => {
    const o = outOrder.find((x) => x.f === f);
    const how = !o ? (alive.length > 1 ? '还在台上' : '站到了最后') : o.by ? `被${o.by.c.name}撞下台` : '自己掉下去了';
    return `<li class="${f.isMe ? 'me' : ''}"><span>${i + 1}</span><span>${f.isMe ? '你 · ' : ''}${f.c.name}　${how}${f.kos ? `，撞飞 ${f.kos} 个` : ''}</span></li>`;
  }).join('');
  $('#end').hidden = false; beep(myRank === 1 ? 880 : 220, 0.4, 0.15, 'triangle');
}
$('#go').onclick = startMatch;
$('#again').onclick = startMatch;
$('#repick').onclick = () => { $('#end').hidden = true; $('#pick').hidden = false; state = 'pick'; clearFighters(); idleShow(); };

/* 选角时，台上先站一圈 */
async function idleShow() {
  const list = await Promise.all(KEYS.map((k, i) => { const a = i / KEYS.length * Math.PI * 2; return makeFighter(k, Math.sin(a) * 2.7, Math.cos(a) * 2.7, false); }));
  if (state !== 'pick') { list.forEach((f) => { scene.remove(f.m); scene.remove(f.sh); f.tag.remove(); }); return; }
  F = list; F.forEach((f) => { f.face = 0; });
}

/* ======================= 主循环 ======================= */
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === 'play' || state === 'end') {
    const n = Math.ceil(dt / (1 / 120));
    for (let i = 0; i < n; i++) step(dt / n);
    if (state === 'play') {
      F.forEach((f) => { if (!f.isMe) think(f); });
      const alive = F.filter((f) => f.alive);
      if (!endAt && (alive.length <= 1 || !me.alive)) endAt = T + 1.4;
      if (endAt && T > endAt) { endAt = 0; finish(); }
      const left = Math.max(0, 60 - (T - startAt));
      $('#timer').textContent = left > 0 ? Math.ceil(left) : '缩';
    }
    eggs = eggs.filter((e) => { if (!e.alive && e.y < -20) { scene.remove(e.m); return false; } return true; });
  } else { T += dt; if (state === 'pick') F.forEach((f) => { f.face = lerpAngle(f.face, 0, 0.05); }); }
  draw();
}
buildCards(); idleShow(); requestAnimationFrame(loop);
window.__brawl = { scene, disk, inner, THREE, get state() { return state; }, get F() { return F; }, dash: (dx, dz, p) => dash(me, dx, dz, p) };
