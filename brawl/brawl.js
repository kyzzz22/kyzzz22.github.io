import { THREE, loadCharacter } from '../lib/engrave.js?v=2';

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

/* ======================= 跨站联动 & 存档 ======================= */
const CODE_TO_IMG = {
  AXLB: 'naiwa', AXLS: 'naigou', AXCB: 'sigma', AXCS: 'naishu',
  AMLB: 'naiji', AMLS: 'xiaonaiwa', AMCB: 'naifen', AMCS: 'dounai',
  WXLB: 'naishi', WXLS: 'naicha', WXCB: 'naiping', WXCS: 'naiyu',
  WMLB: 'naidou', WMLS: 'naidan', WMCB: 'naimao', WMCS: 'naitu',
};
function getDestinyKey() {
  try {
    const a = JSON.parse(localStorage.getItem('naiwa-last'));
    if (!Array.isArray(a) || a.length !== 16) return null;
    const W = [2, 1, -1, -2], L = [['A', 'W'], ['X', 'M'], ['L', 'C'], ['S', 'B']], s = [0, 0, 0, 0];
    a.forEach((v, i) => { s[i % 4] += W[v] || 0; });
    const code = s.map((v, d) => L[d][(v || W[a[d]]) > 0 ? 0 : 1]).join('');
    return CODE_TO_IMG[code] || null;
  } catch { return null; }
}
function getShinySet() {
  const out = new Set();
  try {
    const g = JSON.parse(localStorage.getItem('ky-gacha'));
    if (!g?.got) return out;
    if (g.got['g-naiwa']) out.add('naiwa');
    for (const [id, rec] of Object.entries(g.got)) {
      if (id.startsWith('s-') && rec?.n >= 3) out.add(id.slice(2));
    }
  } catch { /* 忽略 */ }
  return out;
}
const DESTINY = getDestinyKey();
const SHINY = getShinySet();

const DEFAULT_SAVE = { games: 0, wins: 0, kos: 0, streak: 0, bestStreak: 0, bestEndless: 0, bestMatchKos: 0, eggKos: 0, lossRun: 0, unlocked: [] };
function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem('ky-brawl'));
    return raw ? { ...DEFAULT_SAVE, ...raw, unlocked: Array.isArray(raw.unlocked) ? raw.unlocked : [] } : { ...DEFAULT_SAVE, unlocked: [] };
  } catch { return { ...DEFAULT_SAVE, unlocked: [] }; }
}
function persistSave() {
  try { localStorage.setItem('ky-brawl', JSON.stringify(save)); } catch { /* 无痕模式 */ }
}
let save = loadSave();

/* ======================= 10 位角色 ======================= */
const ROSTER = {
  naiwa:  { name: '奶蛙', short: '站一会儿长出爱心，挡一次', w: '中', mass: 1.05, r: 0.62, dash: 1.02, walk: 1.0, skill: '站着不动 1 秒会长出爱心，挡下一次撞击，还把对方弹回去。', lines: ['比心！', '不是青蛙！', '别挤我！'] },
  naishi: { name: '奶屎', short: '最重，但刹不住', w: '重', mass: 1.65, r: 0.72, dash: 0.92, walk: 0.86, slide: 0.55, skill: '全场最重，很难被推动。但冲出去刹不住，小心自己滑下台。', lines: ['推不动吧', '别过来', '我就站这'] },
  sigma:  { name: '西格玛', short: '站着不动就推不动', w: '重', mass: 1.05, r: 0.66, dash: 1.02, walk: 1.0, skill: '站着不动就会抱起手臂，谁也推不动。一走一冲就松开了。', lines: ['还行', '无所谓', '……'] },
  naifen: { name: '奶粉', short: '撞到谁谁晕', w: '轻', mass: 0.88, r: 0.58, dash: 1.12, walk: 1.12, skill: '撞到谁，谁就晕一会儿：走得慢，也冲不了。', lines: ['烦死了', '离我远点', '谁在乎'] },
  naiji:  { name: '奶鸡', short: '边跑边下蛋，蛋能踢', w: '中', mass: 1.05, r: 0.60, dash: 1.0, walk: 1.0, skill: '边跑边下蛋。朝蛋冲过去，能把蛋踢出去砸人。', lines: ['又加班！', '吃我一蛋！', '累死了'] },
  naidou: { name: '奶豆', short: '撞一次胖一圈', w: '轻', mass: 0.85, r: 0.50, dash: 1.08, walk: 1.12, skill: '每次撞到人就胖一圈，最多胖五圈，越胖越能撞。', lines: ['名单加一', '别小看我', '变大了！'] },
  naigou: { name: '奶狗', short: '冲得最勤', w: '中', mass: 1.05, r: 0.62, dash: 1.16, walk: 1.1, dashCd: 0.56, lock: () => save.kos >= 5, lockText: () => `累计撞飞 ${Math.min(save.kos, 5)}/5 人解锁`, skill: '歇得最短，可以一直冲。朝着人冲还会更快。', lines: ['奶屎别跑！', '哈哈哈！', '找你玩！'] },
  naidan: { name: '奶蛋', short: '走得慢，冲得远', w: '重', mass: 1.55, r: 0.64, dash: 1.38, walk: 0.56, lock: () => save.wins >= 1, lockText: () => '经典模式拿 1 次第一名解锁', skill: '平时走得很慢，但冲起来像坐了轮椅炮弹，又远又猛。', lines: ['让一让', '轮椅加速', '躺赢'] },
  naicha: { name: '奶茶', short: '冲过的地方黏脚', w: '中', mass: 1.0, r: 0.60, dash: 1.05, walk: 1.06, lock: () => save.bestMatchKos >= 2, lockText: () => `单局撞飞 ${Math.min(save.bestMatchKos, 2)}/2 人解锁`, skill: '冲过的地方会留下糖浆，别人踩到走不动，还更容易被撞飞。', lines: ['好滴～', '加冰全糖', '下班啦'] },
  naimao: { name: '奶猫', short: '躲一会儿再偷袭', w: '轻', mass: 0.88, r: 0.58, dash: 1.24, walk: 1.12, lock: () => save.bestEndless >= 5 || save.kos >= 12, lockText: () => `车轮战 5 击飞或累计 ${Math.min(save.kos, 12)}/12 解锁`, skill: '两秒不冲就会变透明，这时候撞第一下特别疼。', lines: ['盯……', '哼', '偷袭'] },
};
const KEYS = Object.keys(ROSTER);
const isUnlocked = (k) => !ROSTER[k].lock || save.unlocked.includes(k) || ROSTER[k].lock();
function syncUnlocks() {
  const newly = [];
  for (const k of KEYS) {
    if (ROSTER[k].lock && !save.unlocked.includes(k) && ROSTER[k].lock()) {
      save.unlocked.push(k);
      newly.push(k);
    }
  }
  if (newly.length) persistSave();
  return newly;
}
syncUnlocks();

/* ======================= 规则分批出现，电脑慢慢变强 ======================= */
// 0：只有走、冲、撞；1：加击飞值、背刺、道具；2：加拼刀和场地事件
const LV_AT = [0, 2, 4];
const levelOf = (games) => (games >= LV_AT[2] ? 2 : games >= LV_AT[1] ? 1 : 0);
const LV_NEWS = {
  1: ['⚠️ <b>小心冲过头</b>：之后自己冲太猛也会掉下台', '💢 <b>击飞值</b>：挨撞会涨，越高飞得越远', '💥 <b>背刺</b>：从背后撞更疼', '🍼 <b>道具</b>：台边会冒出来，碰到就吃'],
  2: ['⚡ <b>拼刀</b>：两个人同时冲，谁也不吃亏', '🌀 <b>场地事件</b>：牛奶打滑、下蛋雨、台面倾斜'],
};
let lv = levelOf(save.games), ai = null;
function setDifficulty() {
  lv = levelOf(save.games);
  // 0 最弱，1 最强：打得多、赢得多就变强，连输就放水
  const k = clamp(save.games * 0.03 + save.wins * 0.12 - save.lossRun * 0.12, 0, 1);
  ai = { k, think: [lerp(1.1, 0.55, k), lerp(2.2, 1.3, k)], p: lerp(0.24, 0.52, k), aim: lerp(0.6, 0.32, k), cd: lerp(2.0, 1.1, k), walk: lerp(0.58, 0.76, k), guard: lerp(6, 2.5, k), meBias: lerp(0.35, 1, k) };
}
setDifficulty();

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

// 擂台：奶油色台面 + 粉白条纹边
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
const topMat = new THREE.MeshStandardMaterial({ map: topTex(), roughness: 0.85, color: 0xffffff });
const disk = new THREE.Mesh(new THREE.CylinderGeometry(R0, R0 * 0.94, 0.9, 96, 1), [sideMat, topMat, sideMat]);
disk.position.y = -0.45; disk.receiveShadow = true; stage.add(disk);
const warnMat = new THREE.MeshBasicMaterial({ color: 0xff5c8a, transparent: true, opacity: 0 });
const warn = new THREE.Mesh(new THREE.RingGeometry(R0 - 0.35, R0, 96), warnMat); warn.rotation.x = -Math.PI / 2; warn.position.y = 0.012; stage.add(warn);
const markMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
const mark = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 40), markMat); mark.rotation.x = -Math.PI / 2; mark.position.y = 0.02; mark.visible = false; scene.add(mark);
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

/* ======================= 全局局内状态 ======================= */
let mode = 'classic'; // 'classic' | 'endless'
let F = [], eggs = [], puddles = [], pickups = [], ringFxs = [];
let T = 0, arenaR = R0, state = 'pick', me = null, outOrder = [], endAt = 0, startAt = 0;
let matchId = 0, pending = 0, downs = 0;
let hitStop = 0, warned = false, timers = [], nextPickupAt = 8, nextEventAt = 15, activeEvent = null;
let matchStats = { clashes: 0, backstabs: 0, eggKos: 0, pickups: 0, endlessKos: 0, wave: 1 };
let spawnQueue = [];

function addTimer(fn, ms) { const id = setTimeout(fn, ms); timers.push(id); return id; }
function clearTimers() { timers.forEach(clearTimeout); timers = []; }

const eggGeo = new THREE.SphereGeometry(1, 22, 16);
const eggMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.35 });
const bigEggMat = new THREE.MeshStandardMaterial({ color: 0xffdf7a, roughness: 0.3, emissive: 0x331c00 });
const puddleGeo = new THREE.CircleGeometry(0.72, 24);
const puddleMat = new THREE.MeshBasicMaterial({ color: 0xffa8c8, transparent: true, opacity: 0.52, depthWrite: false });
const pickupGeo = new THREE.CapsuleGeometry(0.22, 0.28, 8, 16);
const PICKUP_KINDS = [
  { type: 'giant', label: '🍼 巨化牛奶', color: 0xfff8e6, emissive: 0x443311 },
  { type: 'turbo', label: '⚡ 无限连冲', color: 0xffe066, emissive: 0x553300 },
  { type: 'wave',  label: '🧲 磁力震波', color: 0x7ae7ff, emissive: 0x114466 },
];

async function makeFighter(key, x, z, isMe, opts = {}) {
  const c = ROSTER[key];
  const m = await loadCharacter(key, '../m/', { raw: true });
  const isBoss = !!opts.isBoss;
  const baseSize = isBoss ? 1.24 : 1;
  m.scale.setScalar(1.35 * baseSize);
  scene.add(m);
  const tag = document.createElement('div');
  tag.className = 'tag' + (isMe ? ' me-tag' : '') + (isBoss ? ' boss-tag' : '');
  $('#tags').append(tag);
  const aiTypes = ['chaser', 'greedy', 'opportunist'];
  return {
    key, c, m, tag, isMe, isBoss, shiny: isMe && SHINY.has(key),
    x, z, vx: 0, vz: 0, y: opts.dropY || 0, vy: 0,
    r: c.r * baseSize, mass: c.mass * (isBoss ? 1.25 : 1), size: baseSize, baseSize,
    alive: true, dmg: 0, cool: 0, dashT: -9, knockT: -9,
    standT: 0, shieldAt: -9, shield: key === 'naiwa', braced: false,
    rev: -9, stunImm: -9, eggT: 2.2 + Math.random() * 1.5, stacks: 0,
    stealth: false, lastDashEnd: 0, puddleCd: 0,
    buff: null, buffEnd: -9,
    squash: -9, lastHit: null, lastHitT: -9, lastHitViaEgg: false, kos: 0,
    face: Math.atan2(-x, -z),
    aiType: aiTypes[Math.floor(Math.random() * aiTypes.length)],
    think: rand(0.7, 1.5), goal: null, wander: [0, 0], fallT: 0, banterT: T + rand(4, 10),
  };
}

function clearFighters() {
  clearTimers();
  for (const f of F) { scene.remove(f.m); f.tag.remove(); }
  for (const e of eggs) scene.remove(e.m);
  for (const p of puddles) scene.remove(p.m);
  for (const pk of pickups) { scene.remove(pk.m); pk.tag.remove(); }
  F = []; eggs = []; puddles = []; pickups = []; ringFxs = []; spawnQueue = [];
  activeEvent = null; stage.rotation.set(0, 0, 0); topMat.color.setHex(0xffffff);
  $('#event-bar').textContent = '';
}

function layEgg(f, opts = {}) {
  const big = !!opts.big;
  if (!big && eggs.filter((e) => !e.big).length >= 5) {
    const idx = eggs.findIndex((e) => !e.big);
    if (idx >= 0) { scene.remove(eggs[idx].m); eggs.splice(idx, 1); }
  }
  const m = new THREE.Mesh(eggGeo, big ? bigEggMat : eggMat);
  m.castShadow = true;
  m.scale.set(big ? 0.44 : 0.28, big ? 0.54 : 0.36, big ? 0.44 : 0.28);
  scene.add(m);
  let x, z, y = 0, vx = 0, vz = 0;
  if (big) {
    const a = rand(0, Math.PI * 2), d = rand(0.4, Math.max(1, arenaR - 0.9));
    x = Math.cos(a) * d; z = Math.sin(a) * d; y = 5.5;
    vx = rand(-2.2, 2.2); vz = rand(-2.2, 2.2);
  } else {
    const sp = Math.hypot(f.vx, f.vz), back = sp > 0.1 ? [-f.vx / sp, -f.vz / sp] : [Math.sin(f.face + Math.PI), Math.cos(f.face + Math.PI)];
    x = f.x + back[0] * (f.r + 0.32); z = f.z + back[1] * (f.r + 0.32);
  }
  eggs.push({ egg: true, big, owner: f || null, lastHit: null, m, x, z, vx, vz, r: big ? 0.45 : 0.3, mass: big ? 0.9 : 0.45, alive: true, y, vy: 0, life: big ? 8 : 11 });
  if (!big) beep(900, 0.05, 0.06);
}

function dropPuddle(f) {
  if (puddles.length >= 7) { const old = puddles.shift(); scene.remove(old.m); }
  const m = new THREE.Mesh(puddleGeo, puddleMat);
  m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.015, f.z);
  scene.add(m);
  puddles.push({ owner: f, m, x: f.x, z: f.z, r: 0.72, life: 3.6 });
}

function spawnPickup() {
  if (pickups.length >= 1) return;
  const spec = PICKUP_KINDS[Math.floor(Math.random() * PICKUP_KINDS.length)];
  const a = rand(0, Math.PI * 2), d = arenaR * rand(0.54, 0.8);
  const mat = new THREE.MeshStandardMaterial({ color: spec.color, emissive: spec.emissive, roughness: 0.25 });
  const m = new THREE.Mesh(pickupGeo, mat);
  m.castShadow = true; m.position.set(Math.cos(a) * d, 0.55, Math.sin(a) * d);
  scene.add(m);
  const tag = document.createElement('div'); tag.className = 'tag'; tag.innerHTML = `<i>${spec.label}</i>`;
  $('#tags').append(tag);
  pickups.push({ ...spec, m, tag, x: m.position.x, z: m.position.z, life: 12 });
  beep(780, 0.08, 0.07);
}

function triggerEvent() {
  const list = [
    { type: 'milk', dur: 8, text: '🥛 牛奶洒了！台面打滑' },
    { type: 'eggRain', dur: 7, text: '🥚 巨蛋雨！小心天上！' },
    { type: 'tilt', dur: 7, text: '🌀 重力倾斜！站稳了！', gx: 0, gz: 0 },
  ];
  const ev = list[Math.floor(Math.random() * list.length)];
  if (ev.type === 'tilt') { const a = rand(0, Math.PI * 2); ev.gx = Math.cos(a) * 3.4; ev.gz = Math.sin(a) * 3.4; }
  activeEvent = { ...ev, endAt: T + ev.dur };
  toast(ev.text, 1800, true);
  $('#event-bar').textContent = ev.text;
  beep(640, 0.14, 0.09, 'triangle');
  if (ev.type === 'milk') topMat.color.setHex(0xebf7ff);
  if (ev.type === 'eggRain') for (let i = 0; i < 3; i++) addTimer(() => { if (state === 'play') layEgg(null, { big: true }); }, i * 650);
}

/* ======================= 物理与平衡核心 ======================= */
const WALK = 3.5, DASH = 10.6;
const dashing = (f) => !f.egg && T - f.dashT < 0.34;
const inSyrup = (f) => !f.egg && puddles.some((p) => p.owner !== f && Math.hypot(f.x - p.x, f.z - p.z) < p.r + f.r * 0.5);

function massOf(f) {
  if (f.egg) return f.mass;
  let m = f.key === 'sigma' ? (f.braced ? 1.75 : 1.05) : f.mass;
  if (f.buff === 'giant') m *= 1.48;
  if (dashing(f)) m *= 1.55;
  return m;
}
const hurt = (f, n) => { if (lv >= 1) f.dmg = Math.min(300, f.dmg + n); };
// 新手期没有击飞值，用固定倍数代替：对手好撞一点，自己稳一点
const kbScale = (f) => f.egg ? 1.35 : lv === 0 ? (f.isMe ? 0.68 : 1.4) : (1 + Math.min(f.dmg, 240) / 115) * (inSyrup(f) ? 1.25 : 1) * (f.isMe ? lerp(0.72, 0.92, ai.k) : 0.92);

function dash(f, dx, dz) {
  if (f.cool > 0 || !f.alive || T < f.rev) return false;
  const l = Math.hypot(dx, dz); if (l < 0.01) return false;
  let ux = dx / l, uz = dz / l, mult = f.c.dash;
  // 奶狗朝最近敌人冲刺额外提速
  if (f.key === 'naigou') {
    const foe = F.filter((o) => o !== f && o.alive).sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z))[0];
    if (foe) {
      const fx = foe.x - f.x, fz = foe.z - f.z, fl = Math.hypot(fx, fz) || 1;
      if ((fx / fl) * ux + (fz / fl) * uz > 0.55) mult *= 1.15;
    }
  }
  f.vx = ux * DASH * mult; f.vz = uz * DASH * mult;
  f.dashT = T; f.standT = 0; f.braced = false;
  const baseCd = f.c.dashCd || (f.isMe ? 0.72 : 1.35);
  f.cool = f.buff === 'turbo' ? (f.isMe ? 0.22 : 0.5) : (f.isMe ? baseCd : Math.max(baseCd, ai.cd));
  if (f.key === 'naicha') f.puddleCd = 0.02;
  if (f.isMe) beep(520, 0.09, 0.1, 'triangle');
  return true;
}

function walk(f, dx, dz, dt, k = 1) {
  const l = Math.hypot(dx, dz); if (l < 0.05) return;
  const ux = dx / l, uz = dz / l;
  const slow = (T < f.rev ? 0.45 : 1) * (inSyrup(f) ? 0.55 : 1);
  const max = WALK * (f.c.walk || 1) * k * slow;
  const along = f.vx * ux + f.vz * uz;
  if (along < max) { const a = Math.min(22 * dt, max - along); f.vx += ux * a; f.vz += uz * a; }
  // 自己走不会出圈，只有被撞飞或冲过头才会掉下去
  const d = Math.hypot(f.x, f.z);
  if (d > arenaR - 0.52 && d > 0) {
    const nx = f.x / d, nz = f.z / d, out = f.vx * nx + f.vz * nz;
    if (out > 0 && out < WALK * 1.15) { f.vx -= nx * out; f.vz -= nz * out; }
  }
}

function growNaidou(f) {
  if (f.key !== 'naidou' || f.stacks >= 5) return;
  f.stacks++;
  f.size = f.baseSize * (1 + f.stacks * 0.12);
  f.r = f.c.r * f.size;
  f.mass = f.c.mass * (1 + f.stacks * 0.22);
  say(f, `膨胀×${f.stacks}`);
}

function collide(a, b) {
  if (Math.abs(a.y - b.y) > 1.2) return;
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
  if (d >= m || d === 0) return;
  const nx = dx / d, nz = dz / d;
  let ma = massOf(a), mb = massOf(b), e = 1.05;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;

  // 奶鸡冲刺踢蛋：把蛋当台球高速弹射出去！
  if (a.egg && !b.egg && dashing(b)) {
    a.vx = -nx * 14.5; a.vz = -nz * 14.5; a.lastHit = b;
    beep(980, 0.08, 0.1, 'triangle');
    return;
  }
  if (b.egg && !a.egg && dashing(a)) {
    b.vx = nx * 14.5; b.vz = nz * 14.5; b.lastHit = a;
    beep(980, 0.08, 0.1, 'triangle');
    return;
  }
  if (a.egg || b.egg) e = 1.65;

  const dashA = dashing(a), dashB = dashing(b);
  const clash = lv >= 2 && dashA && dashB && vn < -4;
  if (clash) { ma = mb = 1; e = 1.35; }
  else if (dashA || dashB) e = 1.38;

  // 奶蛙比心盾：挡一次重撞并反震（蛋/轻碰直接破盾，不再无限白给）
  let shielded = false;
  if (!clash && a.shield && vn < -2.2) {
    a.shield = false; a.shieldAt = T;
    if (b.egg) { say(a, '盾破了！'); }
    else { ma = 8; e = 1.55; shielded = true; say(a, '❤ 比心弹反！'); beep(1100, 0.14, 0.1); }
  } else if (!clash && b.shield && vn < -2.2) {
    b.shield = false; b.shieldAt = T;
    if (a.egg) { say(b, '盾破了！'); }
    else { mb = 8; e = 1.55; shielded = true; say(b, '❤ 比心弹反！'); beep(1100, 0.14, 0.1); }
  }

  // 只有冲撞、踢蛋、弹反才算“撞飞”；走路挤来挤去不会把人推下台
  const ram = dashA || dashB || shielded || a.egg || b.egg || T - a.knockT < 0.5 || T - b.knockT < 0.5;
  if (!ram) e = 0;
  else if (vn < -2.2) { if (!dashA) a.knockT = T; if (!dashB) b.knockT = T; }
  const ia = 1 / ma, ib = 1 / mb, o = (m - d) / (ia + ib);
  a.x -= nx * o * ia; a.z -= nz * o * ia; b.x += nx * o * ib; b.z += nz * o * ib;
  if (vn >= 0) return;

  let j = -(1 + e) * vn / (ia + ib) * 0.58;
  let mulA = clash ? 1 : kbScale(a), mulB = clash ? 1 : kbScale(b);

  // 背刺暴击 & 奶猫潜行暗影突袭
  let backA = false, backB = false, ambA = false, ambB = false;
  if (!clash && !a.egg && !b.egg) {
    if (dashA && !dashB) {
      const dot = nx * Math.sin(b.face) + nz * Math.cos(b.face);
      if (lv >= 1 && dot > 0.42) { mulB *= 1.35; backB = true; }
      if (a.stealth) { a.stealth = false; mulB *= 1.55; ambB = true; }
    } else if (dashB && !dashA) {
      const dot = -nx * Math.sin(a.face) + -nz * Math.cos(a.face);
      if (lv >= 1 && dot > 0.42) { mulA *= 1.35; backA = true; }
      if (b.stealth) { b.stealth = false; mulA *= 1.55; ambA = true; }
    }
  }

  const dvA = clamp(j * ia * mulA, 0, 15), dvB = clamp(j * ib * mulB, 0, 15);
  a.vx -= dvA * nx; a.vz -= dvA * nz;
  b.vx += dvB * nx; b.vz += dvB * nz;

  const hard = -vn;
  if (ram && hard > 2.2) {
    a.squash = b.squash = T;
    if (clash) {
      hurt(a, 8); hurt(b, 8);
      hitStop = 0.055; shake = 0.32;
      if (a.isMe || b.isMe) matchStats.clashes++;
      stamp({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, '⚡ 拼刀！', 'gold');
      beep(920, 0.12, 0.13, 'square');
    } else {
      const baseDmg = Math.round(clamp(hard * 2.1, 8, 22));
      if (!a.egg && !b.egg) {
        a.lastHit = b; a.lastHitT = T; a.lastHitViaEgg = false;
        b.lastHit = a; b.lastHitT = T; b.lastHitViaEgg = false;
        const dmgToB = Math.round(baseDmg * (dashA ? 1.25 : 0.7) * (b.braced ? 0.55 : 1) + (backB ? 8 : 0) + (ambB ? 14 : 0));
        const dmgToA = Math.round(baseDmg * (dashB ? 1.25 : 0.7) * (a.braced ? 0.55 : 1) + (backA ? 8 : 0) + (ambA ? 14 : 0));
        if (!shielded || mb < 4) hurt(b, dmgToB);
        if (!shielded || ma < 4) hurt(a, dmgToA);
        if (dashA && hard > 4.2) growNaidou(a);
        if (dashB && hard > 4.2) growNaidou(b);
        if (ambB) stamp(b, '🐾 暗影突袭！', 'gold');
        else if (backB) { stamp(b, '💥 背刺！', 'gold'); if (a.isMe) matchStats.backstabs++; }
        if (ambA) stamp(a, '🐾 暗影突袭！', 'gold');
        else if (backA) { stamp(a, '💥 背刺！', 'gold'); if (b.isMe) matchStats.backstabs++; }
      } else if (a.egg && !b.egg) {
        const src = a.lastHit || a.owner;
        if (src && src !== b) { b.lastHit = src; b.lastHitT = T; b.lastHitViaEgg = true; }
        hurt(b, (a.big ? 20 : 14));
        a.lastHit = b;
      } else if (b.egg && !a.egg) {
        const src = b.lastHit || b.owner;
        if (src && src !== a) { a.lastHit = src; a.lastHitT = T; a.lastHitViaEgg = true; }
        hurt(a, (b.big ? 20 : 14));
        b.lastHit = a;
      }
      // 奶粉眩晕（带 3 秒眩晕免疫防连控）
      if (a.key === 'naifen' && !b.egg && b.key !== 'naifen' && T > b.stunImm) { b.rev = T + 1.3; b.stunImm = T + 4.3; say(b, '😵 晕乎乎'); }
      if (b.key === 'naifen' && !a.egg && a.key !== 'naifen' && T > a.stunImm) { a.rev = T + 1.3; a.stunImm = T + 4.3; say(a, '😵 晕乎乎'); }
      boing(clamp(hard / 46, 0.05, 0.16));
      if (hard > 6.5) { shake = 0.26; if (backA || backB || ambA || ambB) hitStop = 0.04; }
    }
    if (navigator.vibrate && (a.isMe || b.isMe)) try { navigator.vibrate(clamp(hard * 3, 10, 40)); } catch { /* */ }
    updateRoster();
  }
}

function collectPickup(f, pk) {
  if (f.isMe) matchStats.pickups++;
  beep(1040, 0.14, 0.12);
  if (pk.type === 'giant') {
    f.buff = 'giant'; f.buffEnd = T + 5.5; f.dmg = Math.max(0, f.dmg - 25);
    say(f, '🍼 巨化！-25%');
    stamp(f, '🍼 巨化牛奶', 'mint');
  } else if (pk.type === 'turbo') {
    f.buff = 'turbo'; f.buffEnd = T + 5; f.cool = 0;
    say(f, '⚡ 无限连冲！');
    stamp(f, '⚡ 无限连冲', 'gold');
  } else if (pk.type === 'wave') {
    ringFxs.push({ x: f.x, z: f.z, t: T, color: 'rgba(100,220,255,' });
    stamp(f, '🧲 震波！', 'mint');
    for (const o of F) {
      if (o === f || !o.alive) continue;
      const dx = o.x - f.x, dz = o.z - f.z, d = Math.hypot(dx, dz) || 0.01;
      if (d < 3.4) {
        const p = (1 - d / 3.4) * 9.5 * kbScale(o) / massOf(o);
        o.vx += dx / d * p; o.vz += dz / d * p; o.knockT = T;
        hurt(o, 16);
        o.lastHit = f; o.lastHitT = T; o.lastHitViaEgg = false; o.squash = T;
      }
    }
    shake = 0.3;
  }
  updateRoster();
}

function step(dt) {
  T += dt;
  const g = T - startAt;
  if (mode === 'classic') {
    arenaR = g < 18 ? R0 : g < 68 ? lerp(R0, 2.2, (g - 18) / 50) : Math.max(1.35, 2.2 - (g - 68) * 0.03);
  } else {
    arenaR = 4.3;
  }
  // 场地道具与随机事件
  if (state === 'play') {
    if (lv >= 1 && g > nextPickupAt) { nextPickupAt = g + rand(9, 13); spawnPickup(); }
    if (lv >= 2 && g > nextEventAt && !activeEvent) { nextEventAt = g + rand(17, 22); triggerEvent(); }
    if (activeEvent && T > activeEvent.endAt) {
      activeEvent = null; stage.rotation.set(0, 0, 0); topMat.color.setHex(0xffffff);
      $('#event-bar').textContent = '';
    }
    // 无尽模式补刷对手
    for (let i = spawnQueue.length - 1; i >= 0; i--) {
      if (T >= spawnQueue[i].at) { const s = spawnQueue.splice(i, 1)[0]; spawnChallenger(s.isBoss); }
    }
  }

  const all = [...F, ...eggs];
  for (const f of all) {
    if (!f.alive) { f.vy -= 30 * dt; f.y += f.vy * dt; f.x += f.vx * dt; f.z += f.vz * dt; continue; }
    // 空中掉落（巨蛋 / 车轮战新对手）
    if (f.y > 0) {
      f.vy -= 26 * dt; f.y += f.vy * dt;
      if (f.y <= 0) { f.y = 0; f.vy = f.egg ? Math.abs(f.vy) * 0.45 : 0; if (f.vy < 1.2) f.vy = 0; f.squash = T; }
    }
    // 重力倾斜事件
    if (activeEvent?.type === 'tilt' && state === 'play' && f.y <= 0.1) {
      f.vx += activeEvent.gx * dt; f.vz += activeEvent.gz * dt;
    }
    const baseDamp = f.egg ? 1.15 : dashing(f) ? 0.85 : activeEvent?.type === 'milk' ? 1.05 : 3.2 * (f.c.slide || 1);
    const damp = Math.exp(-baseDamp * dt); f.vx *= damp; f.vz *= damp;
    f.x += f.vx * dt; f.z += f.vz * dt;
    // 没被撞、也没在冲的时候，站在台边不会掉；前两局玩家自己冲也不会冲出去
    if (!f.egg && T - f.knockT > 1.1 && (T - f.dashT > 0.8 || (lv === 0 && f.isMe))) {
      const d = Math.hypot(f.x, f.z), lim = arenaR - 0.3;
      if (d > lim) { const nx = f.x / d, nz = f.z / d, out = f.vx * nx + f.vz * nz; f.x = nx * lim; f.z = nz * lim; if (out > 0) { f.vx -= nx * out; f.vz -= nz * out; } }
    }

    if (!f.egg) {
      f.cool = Math.max(0, f.cool - dt);
      const sp = Math.hypot(f.vx, f.vz);
      if (sp < 0.7 && !dashing(f)) f.standT += dt; else f.standT = 0;
      // Buff 过期
      if (f.buff && T > f.buffEnd) f.buff = null;
      const targetSize = f.baseSize * (1 + (f.key === 'naidou' ? f.stacks * 0.12 : 0)) * (f.buff === 'giant' ? 1.28 : 1);
      f.size = lerp(f.size, targetSize, 0.15);
      f.r = f.c.r * f.size;
      // 奶蛙站定蓄盾
      if (f.key === 'naiwa' && !f.shield && f.standT > 1.0 && T - f.shieldAt > 7) { f.shield = true; say(f, '❤ 盾好啦'); beep(860, 0.08, 0.07); }
      // 西格玛站定抱臂霸体
      if (f.key === 'sigma') {
        const was = f.braced; f.braced = f.standT > 0.55 && !dashing(f);
        if (!was && f.braced) say(f, '🛡️ 抱臂');
      }
      // 奶猫潜行
      if (f.key === 'naimao') {
        if (!dashing(f) && T - f.dashT > 2.0) f.stealth = true;
        else if (dashing(f) && T - f.dashT > 0.3) f.stealth = false;
      }
      // 奶鸡下蛋
      if (f.key === 'naiji' && state === 'play') {
        f.eggT -= dt * (sp > 1 ? 1 : 0.3);
        if (f.eggT <= 0) { f.eggT = 3.8; layEgg(f); }
      }
      // 奶茶冲刺撒全糖浆
      if (f.key === 'naicha' && dashing(f) && state === 'play') {
        f.puddleCd -= dt;
        if (f.puddleCd <= 0) { f.puddleCd = 0.13; dropPuddle(f); }
      }
      // 捡道具
      for (let i = pickups.length - 1; i >= 0; i--) {
        const pk = pickups[i];
        if (Math.hypot(f.x - pk.x, f.z - pk.z) < f.r + 0.42) {
          collectPickup(f, pk);
          pk.m.material.dispose(); scene.remove(pk.m); pk.tag.remove(); pickups.splice(i, 1);
        }
      }
      // AI 偶尔冒一句梗台词
      if (!f.isMe && state === 'play' && T > f.banterT && f.c.lines?.length) {
        f.banterT = T + rand(7, 13);
        if (Math.random() < 0.45) say(f, f.c.lines[Math.floor(Math.random() * f.c.lines.length)]);
      }
    } else f.life -= dt;
  }

  for (let i = puddles.length - 1; i >= 0; i--) {
    puddles[i].life -= dt;
    puddles[i].m.material = puddleMat;
    if (puddles[i].life <= 0) { scene.remove(puddles[i].m); puddles.splice(i, 1); }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    pickups[i].life -= dt;
    if (pickups[i].life <= 0) { pickups[i].m.material.dispose(); scene.remove(pickups[i].m); pickups[i].tag.remove(); pickups.splice(i, 1); }
  }

  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].alive && all[j].alive) collide(all[i], all[j]);
  for (const f of all) if (f.alive && (Math.hypot(f.x, f.z) > arenaR + 0.12 || (f.egg && f.life <= 0))) knockOut(f);
}

function knockOut(f) {
  if (endAt && !f.egg) return;
  f.alive = false; f.vy = f.egg ? 0 : 8.5; f.fallT = T;
  const d = Math.hypot(f.x, f.z) || 1; f.vx += f.x / d * 3.2; f.vz += f.z / d * 3.2;
  if (f.egg) return;
  const killer = f.lastHit && T - f.lastHitT < 4.0 && f.lastHit.alive ? f.lastHit : null;
  if (killer) {
    killer.kos++;
    if (killer.isMe && f.lastHitViaEgg) matchStats.eggKos++;
  }
  outOrder.push({ f, by: killer });
  stamp(f, f.isMe ? '你掉下去了' : (f.isBoss ? '👑 Boss 出局！' : '出局！'), f.isBoss ? 'gold' : '');
  beep(700, 0.22, 0.1); setTimeout(() => beep(350, 0.28, 0.1), 110);

  if (mode === 'endless' && !f.isMe && state === 'play') {
    downs++;
    const mine = killer === me;
    if (mine) matchStats.endlessKos++;
    if (f.isBoss && mine && me?.alive && lv >= 1) {
      me.dmg = Math.max(0, me.dmg - 25);
      toast('击退 Boss！回血 -25%', 1400, true);
    }
    const wantFoes = downs >= 4 ? 3 : 2;
    let activeFoes = F.filter((o) => !o.isMe && o.alive).length + spawnQueue.length + pending;
    let delay = 1.0;
    while (activeFoes < wantFoes) {
      activeFoes++;
      const nextWave = downs + (activeFoes - 1);
      matchStats.wave = Math.max(matchStats.wave, nextWave);
      spawnQueue.push({ at: T + delay, isBoss: nextWave % 3 === 0 });
      delay += 0.6;
    }
  }
  updateRoster();
}

async function spawnChallenger(isBoss) {
  const pool = KEYS.filter((k) => k !== pick);
  const k = pool[Math.floor(Math.random() * pool.length)];
  const a = rand(0, Math.PI * 2), d = rand(1.0, 2.2), id = matchId;
  pending++;
  const nf = await makeFighter(k, Math.cos(a) * d, Math.sin(a) * d, false, { isBoss, dropY: 4.5 });
  if (id !== matchId) { scene.remove(nf.m); nf.tag.remove(); return; }
  pending--;
  if (state !== 'play') { scene.remove(nf.m); nf.tag.remove(); return; }
  F.push(nf);
  if (isBoss) toast(`👑 强化 Boss「${nf.c.name}」空降！`, 1800, true);
  updateRoster();
}

/* ======================= 有性格的 AI ======================= */
function think(f, dt) {
  if (!f.alive) return;
  const edge = arenaR - Math.hypot(f.x, f.z);
  f.think -= dt;
  if (f.think <= 0) {
    f.think = rand(...ai.think);
    const foes = F.filter((o) => o !== f && o.alive);
    if (f.aiType === 'opportunist' && foes.length) {
      f.goal = [...foes].sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
    } else if (f.aiType === 'chaser' && foes.length) {
      f.goal = [...foes].sort((a, b) => b.dmg - a.dmg)[0];
    } else {
      f.goal = foes.length && Math.random() < 0.8 ? foes[Math.floor(Math.random() * foes.length)] : null;
    }
    f.wander = [rand(-1, 1) * arenaR * 0.45, rand(-1, 1) * arenaR * 0.45];

    // 西格玛/奶蛙偶尔故意停一下蓄技能
    if ((f.key === 'sigma' || (f.key === 'naiwa' && !f.shield)) && edge > 1.4 && Math.random() < 0.25) {
      f.holdPos = T + 0.9;
    }
    // 新手期少盯着玩家打
    if (f.goal?.isMe && Math.random() > ai.meBias) f.goal = foes.find((o) => !o.isMe) || (mode === 'endless' || foes.length === 1 ? f.goal : null);
    const o = f.goal;
    if (o && f.cool <= 0 && T - startAt > ai.guard) {
      const dx = o.x - f.x, dz = o.z - f.z, dd = Math.hypot(dx, dz);
      if (dd < 2.9 && Math.random() < ai.p + (f.isBoss ? 0.15 : 0)) {
        const ang = Math.atan2(dz, dx) + rand(-ai.aim, ai.aim);
        dash(f, Math.cos(ang), Math.sin(ang));
      }
    }
  }
  if (T < (f.holdPos || 0) && edge > 1.2) return;
  let tx, tz;
  if (edge < 1.15) { tx = -f.x; tz = -f.z; }
  else if (f.aiType === 'greedy' && pickups.length) { tx = pickups[0].x - f.x; tz = pickups[0].z - f.z; }
  else if (f.goal?.alive) { tx = f.goal.x - f.x; tz = f.goal.z - f.z; }
  else { tx = f.wander[0] - f.x; tz = f.wander[1] - f.z; }
  if (!dashing(f)) walk(f, tx, tz, dt, ai.walk + (f.isBoss ? 0.08 : 0));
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
      if (dash(me, dx, dz)) tapFx = { x: p[0], z: p[1], t: T }; else toast(T < me.rev ? '晕着呢，等一下' : '喘口气……', 650, true);
    }
  }
  hold = null;
});
gl.addEventListener('pointercancel', () => { hold = null; });
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key === ' ' && state === 'play' && me?.alive) {
    e.preventDefault();
    const sp = Math.hypot(me.vx, me.vz);
    dash(me, sp > 0.3 ? me.vx : Math.sin(me.face), sp > 0.3 ? me.vz : Math.cos(me.face));
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
function control(dt) {
  if (!me?.alive) return;
  let dx = 0, dz = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx--; if (keys.has('d') || keys.has('arrowright')) dx++;
  if (keys.has('w') || keys.has('arrowup')) dz--; if (keys.has('s') || keys.has('arrowdown')) dz++;
  if (hold && performance.now() - hold.t0 > 110) {
    const p = worldAt(hold.x, hold.y);
    if (p) { dx = p[0] - me.x; dz = p[1] - me.z; if (Math.hypot(dx, dz) < 0.25) dx = dz = 0; mark.position.set(p[0], 0.02, p[1]); mark.visible = true; }
  } else mark.visible = false;
  if ((dx || dz) && !dashing(me)) walk(me, dx, dz, dt);
}

/* ======================= 画面 & HUD ======================= */
const toScreen = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
let toastT;
function toast(s, ms = 1500, small = false) { const t = $('#toast'); t.textContent = s; t.classList.toggle('small', small); t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, ms); }
function say(f, s) { f.sayT = T; f.sayS = s; }
function stamp(f, s, cls = '') {
  const [x, y] = toScreen(f.x, 1, f.z), el = document.createElement('div');
  el.className = 'stamp' + (cls ? ' ' + cls : ''); el.textContent = s;
  el.style.left = clamp(x, 80, W - 80) + 'px'; el.style.top = clamp(y, 90, H - 80) + 'px';
  $('#tags').append(el); setTimeout(() => el.remove(), 1500);
}
const pctCls = (d) => d >= 110 ? 'hot' : d >= 60 ? 'mid' : '';
function updateRoster() {
  if (mode === 'endless') {
    const meDmg = me ? Math.round(me.dmg) : 0;
    $('#roster').innerHTML = `<span class="me">你 ${me?.c.name || ''} ${lv ? `<em class="${pctCls(meDmg)}">${meDmg}%</em>` : ''}</span><span>🔥 已撞飞 ${matchStats.endlessKos}</span><span>🏆 纪录 ${Math.max(save.bestEndless, matchStats.endlessKos)}</span>`;
    return;
  }
  $('#roster').innerHTML = F.map((f) => {
    const d = Math.round(f.dmg);
    return `<span class="${f.isMe ? 'me' : ''}${f.alive ? '' : ' out'}">${f.isMe ? '你 ' : ''}${f.c.name}${lv ? `<em class="${pctCls(d)}">${d}%</em>` : ''}</span>`;
  }).join('');
}
const lerpAngle = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

function draw() {
  const s = arenaR / R0; disk.scale.set(s, 1, s); warn.scale.set(s, s, 1);
  warnMat.opacity = arenaR < R0 && state === 'play' ? 0.35 + 0.3 * Math.sin(T * 7) : 0;
  if (activeEvent?.type === 'tilt') {
    stage.rotation.z = lerp(stage.rotation.z, -activeEvent.gx * 0.02, 0.08);
    stage.rotation.x = lerp(stage.rotation.x, activeEvent.gz * 0.02, 0.08);
  } else {
    stage.rotation.z = lerp(stage.rotation.z, 0, 0.1);
    stage.rotation.x = lerp(stage.rotation.x, 0, 0.1);
  }
  clouds.rotation.y = T * 0.03;
  for (const pk of pickups) { pk.m.position.y = 0.52 + Math.sin(T * 5) * 0.12; pk.m.rotation.y = T * 2.4; }
  for (const f of [...F, ...eggs]) {
    const m = f.m;
    if (f.egg) { m.position.set(f.x, f.y + (f.big ? 0.5 : 0.34), f.z); m.visible = f.y > -20; continue; }
    m.position.set(f.x, f.y, f.z);
    const sp = Math.hypot(f.vx, f.vz), moving = state === 'play' && f.alive && sp > 0.6 && !dashing(f);
    if (sp > 0.6) f.face = lerpAngle(f.face, Math.atan2(f.vx, f.vz), 0.22);
    m.rotation.set(f.alive ? clamp(sp * 0.02, 0, 0.3) : (T - f.fallT) * 4, f.alive ? f.face : f.face + (T - f.fallT) * 9, moving ? Math.sin(T * 18) * 0.12 : 0);
    const k = T - f.squash, sq = k >= 0 && k < 0.8 ? Math.exp(-k * 6) * Math.cos(k * 26) * 0.3 : 0;
    const br = reduce ? 0 : Math.sin(T * 3 + f.x) * 0.02, kk = m.userData.k;
    if (moving) m.position.y += Math.abs(Math.sin(T * 9)) * 0.08;
    m.userData.inner.scale.set(kk * (1 + sq * 0.6 - br * 0.5), kk * (1 - sq + br), kk * (1 + sq * 0.6 - br * 0.5));
    m.scale.setScalar(1.35 * f.size);
    const pulse = 0.5 + 0.5 * Math.sin(T * 6), dizzy = T < f.rev;
    for (const mt of m.userData.mats) {
      if (mt.emissive) {
        let er = 0, eg = 0, eb = 0;
        if (f.buff === 'turbo' || f.isBoss) { er = 0.25 * pulse; eg = 0.18 * pulse; eb = 0.03; }
        else if (f.buff === 'giant') { er = 0.18; eg = 0.18; eb = 0.14; }
        else if (f.shield) { er = 0.22 * pulse; eg = 0.05 * pulse; eb = 0.1 * pulse; }
        else if (f.braced) { er = 0.06; eg = 0.14 * pulse; eb = 0.24 * pulse; }
        else if (dizzy) { er = 0; eg = 0.2; eb = 0.12; }
        else if (f.shiny) { er = 0.12 * pulse; eg = 0.1 * pulse; eb = 0.16 * (1 - pulse); }
        mt.emissive.setRGB(er, eg, eb);
      }
      if ('opacity' in mt) {
        const wantOp = f.stealth ? (f.isMe ? 0.45 : 0.22) : 1;
        if (mt.opacity !== wantOp) { mt.transparent = wantOp < 1; mt.opacity = wantOp; }
      }
    }
    m.visible = f.y > -25;
  }
  cam.position.x = shake > 0 ? rand(-shake, shake) * 0.3 : 0; shake = Math.max(0, shake - 0.016);
  R.render(scene, cam);

  // 2D HUD 叠层
  hg.clearRect(0, 0, W, H);
  if (state === 'play' && me?.alive) {
    const [px, py] = toScreen(me.x, 0, me.z);
    const maxCd = me.buff === 'turbo' ? 0.22 : (me.c.dashCd || 0.72);
    hg.lineWidth = 5; hg.lineCap = 'round';
    hg.strokeStyle = 'rgba(255,255,255,.65)'; hg.beginPath(); hg.ellipse(px, py, 34 * me.size, 15 * me.size, 0, 0, Math.PI * 2); hg.stroke();
    hg.strokeStyle = me.cool > 0 ? '#ff7fa8' : (me.buff === 'turbo' ? '#00d4ff' : '#ffd65c'); hg.beginPath();
    hg.ellipse(px, py, 34 * me.size, 15 * me.size, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(1 - me.cool / maxCd, 0, 1)); hg.stroke();
  }
  if (tapFx && T - tapFx.t < 0.4) {
    const [x, y] = toScreen(tapFx.x, 0, tapFx.z), k = (T - tapFx.t) / 0.4;
    hg.strokeStyle = `rgba(255,127,168,${1 - k})`; hg.lineWidth = 4; hg.beginPath(); hg.ellipse(x, y, 10 + k * 40, 5 + k * 18, 0, 0, Math.PI * 2); hg.stroke();
  }
  for (let i = ringFxs.length - 1; i >= 0; i--) {
    const rf = ringFxs[i], k = (T - rf.t) / 0.55;
    if (k >= 1) { ringFxs.splice(i, 1); continue; }
    const [x, y] = toScreen(rf.x, 0.1, rf.z);
    hg.strokeStyle = `${rf.color}${1 - k})`; hg.lineWidth = 5 * (1 - k); hg.beginPath();
    hg.ellipse(x, y, 20 + k * 170, 9 + k * 75, 0, 0, Math.PI * 2); hg.stroke();
  }
  if (activeEvent?.type === 'tilt' && state === 'play') {
    const [cx, cy] = toScreen(0, 0.2, 0), [ax, ay] = toScreen(activeEvent.gx * 0.5, 0.2, activeEvent.gz * 0.5);
    hg.strokeStyle = 'rgba(255,127,168,.55)'; hg.lineWidth = 4; hg.beginPath(); hg.moveTo(cx, cy); hg.lineTo(ax, ay); hg.stroke();
  }

  for (const pk of pickups) {
    const [x, y] = toScreen(pk.x, 1.15, pk.z);
    pk.tag.style.left = x + 'px'; pk.tag.style.top = y + 'px';
  }
  for (const f of F) {
    if (!f.alive || state === 'pick' || state === 'load') { f.tag.style.display = 'none'; continue; }
    const [x, y] = toScreen(f.x, 1.55 * f.size + 0.25, f.z);
    const st = T - (f.sayT ?? -9) < 1.3 ? f.sayS : T < f.rev ? '😵' : f.shield ? '❤' : f.braced ? '🛡️' : f.stealth ? '👻' : f.buff === 'turbo' ? '⚡' : '';
    const d = Math.round(f.dmg);
    f.tag.style.display = ''; f.tag.style.left = x + 'px'; f.tag.style.top = y + 'px';
    const head = f.isMe ? '<b>你</b>' : f.isBoss ? '<b>👑 Boss</b>' : '';
    const html = `${head}${lv ? `<span class="pct ${pctCls(d)}">${d}%</span>` : ''}${st ? `<i>${st}</i>` : ''}`;
    if (f.tag._h !== html) { f.tag.innerHTML = html; f.tag._h = html; }
  }
}

/* ======================= 选人 / 结算 / 存档流程 ======================= */
let pick = null;
function renderStats() {
  $('#stats-bar').hidden = !save.games;
  const parts = [
    `胜场 ${save.wins}`,
    `总击飞 ${save.kos}`,
    `最高连胜 ${save.bestStreak}`,
    `车轮战纪录 ${save.bestEndless}`,
  ];
  if (DESTINY && ROSTER[DESTINY]) parts.push(`🧬 鉴定本命：${ROSTER[DESTINY].name}`);
  $('#stats-bar').innerHTML = parts.map((p) => `<span>${p}</span>`).join('');
}
function showPick() {
  $('#go').disabled = false; $('#go').textContent = `用${ROSTER[pick].name}开打`;
  $('#pick-skill').textContent = ROSTER[pick].skill;
}
function buildCards() {
  renderStats();
  $('#cards').innerHTML = KEYS.map((k) => {
    const c = ROSTER[k], open = isUnlocked(k);
    const badges = [];
    if (DESTINY === k) badges.push('<span class="badge destiny">🧬 本命</span>');
    if (SHINY.has(k)) badges.push('<span class="badge shiny">✨ 闪卡</span>');
    return `<button class="card${open ? '' : ' locked'}" type="button" data-k="${k}" aria-pressed="${pick === k}" ${open ? '' : 'aria-disabled="true"'}><span class="w">${c.w}</span>${badges.length ? `<span class="badges">${badges.join('')}</span>` : ''}<img src="../naiwa/img/${k}-s.webp" alt=""><b>${c.name}</b><p>${open ? c.short : `🔒 ${c.lockText()}`}</p></button>`;
  }).join('');
  $('#cards').onclick = (e) => {
    const b = e.target.closest('.card'); if (!b) return;
    const k = b.dataset.k;
    if (!isUnlocked(k)) { toast(`🔒 ${ROSTER[k].lockText()}`, 1500, true); beep(240, 0.1, 0.08); return; }
    pick = k; beep(700, 0.05, 0.07);
    document.querySelectorAll('.card').forEach((c) => c.setAttribute('aria-pressed', c === b));
    showPick();
  };
  if (!pick) pick = DESTINY && ROSTER[DESTINY] && isUnlocked(DESTINY) ? DESTINY : 'naiwa';
  document.querySelectorAll('.card').forEach((c) => c.setAttribute('aria-pressed', c.dataset.k === pick));
  showPick();
}

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.onclick = () => {
    mode = btn.dataset.mode; beep(660, 0.05, 0.06);
    document.querySelectorAll('.mode-btn').forEach((b) => b.setAttribute('aria-pressed', b === btn));
  };
});

let seenTut = false;
try { seenTut = !!localStorage.getItem('brawl-tut'); } catch { /* */ }
function go() {
  if (!pick) return;
  if (!seenTut) { $('#pick').hidden = true; $('#tut').hidden = false; return; }
  startMatch();
}

async function startMatch() {
  $('#pick').hidden = true; $('#end').hidden = true; $('#tut').hidden = true;
  clearFighters(); outOrder = []; endAt = 0; warned = false; state = 'load';
  matchId++; pending = 0; downs = 0; setDifficulty();
  matchStats = { clashes: 0, backstabs: 0, eggKos: 0, pickups: 0, endlessKos: 0, wave: 1 };
  nextPickupAt = 7.5; nextEventAt = 15;
  $('#timer').textContent = ''; toast('准备……', 4000, true);

  const oppCount = mode === 'endless' ? 2 : 3;
  const others = KEYS.filter((k) => k !== pick).sort(() => Math.random() - 0.5).slice(0, oppCount);
  const keysList = [pick, ...others];
  const spots = mode === 'endless' ? [[0, 2.5], [-2.2, -1.6], [2.2, -1.6]] : [[0, 2.6], [-2.6, 0], [0, -2.6], [2.6, 0]];
  F = await Promise.all(keysList.map((k, i) => makeFighter(k, spots[i][0], spots[i][1], i === 0)));
  me = F[0]; updateRoster();
  $('#skill').textContent = `${me.c.name}${me.shiny ? ' ✨' : ''}：${me.c.short}`;
  T = 0; startAt = 0; arenaR = mode === 'endless' ? 4.3 : R0; state = 'count';
  for (const [i, s] of ['3', '2', '1', '开打！'].entries()) addTimer(() => { toast(s, 700); beep(i < 3 ? 520 : 880, 0.12, 0.1); }, i * 620);
  addTimer(() => { state = 'play'; startAt = T; toast(mode === 'endless' ? '守住擂台！每 3 波出 Boss' : '按住走，点一下冲', 2500, true); }, 1860);
}

function finish() {
  state = 'end'; mark.visible = false; $('#event-bar').textContent = '';
  const lvBefore = levelOf(save.games);
  save.games++;
  const myKos = mode === 'endless' ? matchStats.endlessKos : me.kos;
  save.kos += myKos;
  save.bestMatchKos = Math.max(save.bestMatchKos, myKos);
  save.eggKos += matchStats.eggKos;

  const honors = [];
  if (mode === 'endless') {
    const isNewRecord = matchStats.endlessKos > save.bestEndless;
    save.bestEndless = Math.max(save.bestEndless, matchStats.endlessKos);
    $('#end-title').textContent = isNewRecord && matchStats.endlessKos > 0 ? `🔥 新纪录！守擂撞飞 ${matchStats.endlessKos} 人！` : `守擂结束：撞飞 ${matchStats.endlessKos} 人`;
    if (matchStats.endlessKos >= 6) honors.push('🔥 守擂战神');
    if (isNewRecord && matchStats.endlessKos > 0) honors.push('🏅 刷新纪录');
    const lastOut = outOrder.find((o) => o.f === me);
    $('#end-log').innerHTML = `
      <li class="me"><span>🏆</span><span>你 · ${me.c.name}　共撞飞 ${matchStats.endlessKos} 个对手</span></li>
      <li><span>💥</span><span>最后被${lastOut?.by ? lastOut.by.c.name + '撞下去' : '自己滑下去了'}（最终击飞值 ${Math.round(me.dmg)}%）</span></li>
      <li><span>📊</span><span>生涯总击飞 ${save.kos} · 历史最高守擂 ${save.bestEndless}</span></li>`;
    beep(matchStats.endlessKos >= 3 ? 660 : 320, 0.25, 0.1);
  } else {
    const alive = F.filter((f) => f.alive), order = [...alive, ...outOrder.map((o) => o.f).reverse()];
    const rank = order.indexOf(me) + 1;
    if (rank === 1) { save.wins++; save.streak++; save.bestStreak = Math.max(save.bestStreak, save.streak); save.lossRun = 0; }
    else { save.streak = 0; save.lossRun = Math.min(5, save.lossRun + 1); }
    $('#end-title').textContent = rank === 1 ? `🎉 ${me.c.name}赢了！${save.streak >= 2 ? `（${save.streak} 连胜！）` : ''}` : `第 ${rank} 名，再来一把？`;
    if (rank === 1 && me.kos >= 3) honors.push('👑 一穿三');
    else if (rank === 1 && me.dmg >= 100) honors.push('❤️‍🔥 丝血反杀');
    if (rank === 1 && me.kos === 0) honors.push('🧘 躺赢大师');
    $('#end-log').innerHTML = order.map((f, i) => {
      const o = outOrder.find((x) => x.f === f);
      const how = !o ? (alive.length > 1 ? '还在台上' : '站到了最后') : o.by ? `被${o.by.c.name}撞下去` : '自己掉下去了';
      return `<li class="${f.isMe ? 'me' : ''}"><span>${i + 1}</span><span>${f.isMe ? '你 · ' : ''}${f.c.name}　${how}${f.kos ? `，撞飞 ${f.kos} 个` : ''}</span></li>`;
    }).join('');
    if (rank === 1) [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.18, 0.1), i * 120)); else beep(300, 0.3, 0.08);
  }

  if (matchStats.backstabs >= 2) honors.push('💥 背刺大师');
  if (matchStats.clashes >= 1) honors.push('⚡ 拼刀达人');
  if (matchStats.eggKos >= 1) honors.push('🥚 蛋杀专家');
  if (matchStats.pickups >= 2) honors.push('🍼 抢奶狂魔');
  $('#end-honors').innerHTML = honors.map((h) => `<span>${h}</span>`).join('');

  persistSave();
  const newly = syncUnlocks();
  const ub = $('#end-unlock');
  if (newly.length) {
    ub.hidden = false;
    ub.innerHTML = `<b>🔓 解锁新奶家人！</b>${newly.map((k) => `${ROSTER[k].name}（${ROSTER[k].skill}）`).join('<br>')}`;
  } else ub.hidden = true;
  const lvNow = levelOf(save.games), nb = $('#end-news');
  nb.hidden = lvNow === lvBefore;
  if (lvNow !== lvBefore) nb.innerHTML = `<strong>下一局有新东西</strong>${LV_NEWS[lvNow].map((x) => `<span>${x}</span>`).join('')}`;

  $('#end').hidden = false; $('#skill').textContent = '';
}

$('#go').onclick = go;
$('#help').onclick = () => { $('#pick').hidden = true; $('#tut').hidden = false; };
$('#tut-ok').onclick = () => { seenTut = true; try { localStorage.setItem('brawl-tut', '1'); } catch { /* */ } $('#tut').hidden = true; if (pick) startMatch(); else $('#pick').hidden = false; };
$('#again').onclick = startMatch;
$('#repick').onclick = () => {
  $('#end').hidden = true; $('#pick').hidden = false; state = 'pick';
  clearFighters(); $('#timer').textContent = ''; $('#roster').innerHTML = ''; $('#skill').textContent = '';
  buildCards(); idleShow();
};

async function idleShow() {
  const showKeys = KEYS.filter((k) => isUnlocked(k)).slice(0, 6);
  const list = await Promise.all(showKeys.map((k, i) => { const a = i / showKeys.length * Math.PI * 2; return makeFighter(k, Math.sin(a) * 2.6, Math.cos(a) * 2.6, false); }));
  if (state !== 'pick') { list.forEach((f) => { scene.remove(f.m); f.tag.remove(); }); return; }
  F = list; F.forEach((f) => { f.face = 0; });
}

/* ======================= 主循环 ======================= */
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (hitStop > 0) { hitStop -= dt; draw(); return; }
  if (state === 'play' || state === 'end') {
    const n = Math.ceil(dt / (1 / 120));
    for (let i = 0; i < n; i++) {
      const h = dt / n;
      if (state === 'play') { control(h); F.forEach((f) => { if (!f.isMe) think(f, h); }); }
      step(h);
    }
    if (state === 'play') {
      const alive = F.filter((f) => f.alive);
      const shouldEnd = mode === 'endless' ? !me.alive : (alive.length <= 1 || !me.alive);
      if (!endAt && shouldEnd) endAt = T + 1.3;
      if (endAt && T > endAt) { endAt = 0; finish(); }
      const g = T - startAt;
      if (mode === 'classic') {
        $('#timer').textContent = g < 18 ? '' : '⭕';
        if (g > 18 && !warned) { warned = true; toast('圈要变小了！', 1400, true); }
      } else {
        $('#timer').textContent = `W${matchStats.wave}`;
      }
    }
    eggs = eggs.filter((e) => { if (!e.alive && e.y < -20) { scene.remove(e.m); return false; } return true; });
    if (mode === 'endless') {
      F = F.filter((f) => { if (!f.alive && !f.isMe && f.y < -22) { scene.remove(f.m); f.tag.remove(); return false; } return true; });
    }
  } else { T += dt; if (state === 'pick') F.forEach((f) => { f.face = lerpAngle(f.face, Math.sin(T + f.x) * 0.5, 0.05); }); }
  draw();
}

buildCards(); idleShow(); requestAnimationFrame(loop);
window.__brawl = {
  get state() { return state; },
  get mode() { return mode; },
  get F() { return F; },
  get save() { return save; },
  dash: (dx, dz) => dash(me, dx, dz),
  triggerEvent,
  spawnPickup,
};
