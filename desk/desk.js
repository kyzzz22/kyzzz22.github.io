(() => {
  const desk = document.getElementById('desk');
  const things = [...desk.querySelectorAll('.thing')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KEY = 'ky-desk-v1';
  // 初始摆放：位置是桌面宽高的比例（物体中心），竖屏和横屏各一套
  const LAYOUT = {
    wide: { naiwa: [0.24, 0.58, -6], vad: [0.50, 0.42, 0], research: [0.77, 0.36, 4], soon: [0.72, 0.74, -8] },
    tall: { naiwa: [0.27, 0.36, -6], vad: [0.73, 0.28, 0], research: [0.36, 0.70, 3], soon: [0.77, 0.56, -8] },
  };
  const S = new Map(); // id -> {el,x,y,r,vx,vy,vr}
  let top = 10;

  const size = (el) => [el.offsetWidth, el.offsetHeight];
  const layoutName = () => (innerWidth < innerHeight * 0.9 ? 'tall' : 'wide');
  function scale() {
    const k = Math.min(1.15, Math.max(0.5, Math.min(innerWidth / (layoutName() === 'tall' ? 640 : 1250), innerHeight / 860)));
    document.documentElement.style.setProperty('--k', k);
    things.forEach((el) => { el.style.width = `calc(${el.style.getPropertyValue('--w')} * ${k})`; });
  }
  function home(id) {
    const [fx, fy, r] = LAYOUT[layoutName()][id];
    return { x: fx * innerWidth, y: fy * innerHeight, r };
  }
  function draw(s) { const [w, h] = size(s.el); s.el.style.transform = `translate(${s.x - w / 2}px,${s.y - h / 2}px) rotate(${s.r}deg)`; }
  function clamp(s) {
    const [w, h] = size(s.el), m = 20;
    s.x = Math.min(Math.max(s.x, w / 2 + m), innerWidth - w / 2 - m);
    s.y = Math.min(Math.max(s.y, h / 2 + m), innerHeight - h / 2 - m);
  }
  function save() {
    try {
      const o = { L: layoutName(), W: innerWidth, H: innerHeight, p: {} };
      S.forEach((s, id) => { o.p[id] = [s.x / innerWidth, s.y / innerHeight, s.r]; });
      localStorage.setItem(KEY, JSON.stringify(o));
    } catch { /* 无痕模式不保存 */ }
  }
  function load() {
    try { const o = JSON.parse(localStorage.getItem(KEY)); return o && o.L === layoutName() ? o.p : null; } catch { return null; }
  }

  function place(saved) {
    things.forEach((el) => {
      const id = el.dataset.id, h = home(id), p = saved && saved[id];
      const s = S.get(id) || { el, vx: 0, vy: 0, vr: 0 };
      Object.assign(s, p ? { x: p[0] * innerWidth, y: p[1] * innerHeight, r: p[2] } : h);
      clamp(s); draw(s); S.set(id, s);
    });
  }

  // 扔出去以后的惯性、摩擦和撞墙反弹
  let moving = false;
  function step() {
    let any = false;
    S.forEach((s) => {
      if (s.held || (Math.abs(s.vx) < 0.05 && Math.abs(s.vy) < 0.05 && Math.abs(s.vr) < 0.05)) return;
      any = true;
      s.x += s.vx; s.y += s.vy; s.r += s.vr;
      s.vx *= 0.92; s.vy *= 0.92; s.vr *= 0.9;
      const [w, h] = size(s.el), m = 20;
      if (s.x < w / 2 + m || s.x > innerWidth - w / 2 - m) { s.vx *= -0.55; s.vr += s.vy * 0.05; }
      if (s.y < h / 2 + m || s.y > innerHeight - h / 2 - m) { s.vy *= -0.55; s.vr -= s.vx * 0.05; }
      clamp(s); draw(s);
    });
    if (any) requestAnimationFrame(step); else { moving = false; save(); }
  }
  const kick = () => { if (!moving) { moving = true; requestAnimationFrame(step); } };

  things.forEach((el) => {
    const s = () => S.get(el.dataset.id);
    let start, last, dragged = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      const t = s(); t.held = true; t.vx = t.vy = t.vr = 0;
      el.setPointerCapture(e.pointerId); el.classList.add('lift'); el.style.zIndex = ++top;
      start = last = { x: e.clientX, y: e.clientY, t: performance.now(), ox: t.x, oy: t.y };
      dragged = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (!start) return;
      const t = s(), dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!dragged && Math.hypot(dx, dy) < 6) return;
      dragged = true;
      const now = performance.now(), dt = Math.max(8, now - last.t);
      t.vx = (e.clientX - last.x) / dt * 16; t.vy = (e.clientY - last.y) / dt * 16;
      t.x = start.ox + dx; t.y = start.oy + dy; t.r += t.vx * 0.04; t.r *= 0.98;
      last = { x: e.clientX, y: e.clientY, t: now };
      clamp(t); draw(t);
    });
    const end = (e) => {
      if (!start) return;
      const t = s(); t.held = false; el.classList.remove('lift');
      if (performance.now() - last.t > 80) { t.vx = t.vy = 0; }
      if (reduce) { t.vx = t.vy = 0; }
      t.vr = t.vx * 0.15;
      start = null;
      if (dragged) kick();
      if (e.type === 'pointercancel') dragged = true;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // 拖过就不算点击
    el.addEventListener('click', (e) => {
      if (dragged) { e.preventDefault(); dragged = false; return; }
      if (el.classList.contains('note')) flip(el);
    });
  });

  const lines = ['还没做好，过几天再来看看。', '在想下一个做什么。有点子可以去 GitHub 告诉我。', '再点也不会变快的。'];
  let n = 0;
  function flip(el) {
    const back = el.querySelector('.note-back');
    if (el.classList.contains('flip')) { el.classList.remove('flip'); return; }
    back.textContent = lines[n++ % lines.length]; el.classList.add('flip');
  }

  document.querySelector('.tidy').addEventListener('click', () => {
    try { localStorage.removeItem(KEY); } catch { /* 忽略 */ }
    if (reduce) { place(null); return; }
    S.forEach((s, id) => { const h = home(id); s.vx = (h.x - s.x) * 0.08; s.vy = (h.y - s.y) * 0.08; s.vr = (h.r - s.r) * 0.1; });
    kick();
  });

  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { scale(); place(load()); }, 120); });

  // 玻璃珠里漂着的情绪词，位置大致按 效价(横) × 唤醒度(竖)
  const WORDS = [['joy', .84, .52], ['calm', .42, -.76], ['fear', -.84, .72], ['sadness', -.78, -.46], ['awe', .46, .64], ['anger', -.72, .84], ['relief', .56, -.28], ['boredom', -.44, -.76], ['pride', .66, .2], ['anxiety', -.54, .52], ['love', .9, .3], ['shame', -.7, -.1]];
  const cv = desk.querySelector('.orb canvas'), g = cv.getContext('2d'), R = 170;
  function orb(t) {
    g.clearRect(0, 0, 340, 340);
    let gr = g.createRadialGradient(130, 110, 20, 170, 170, 170);
    gr.addColorStop(0, '#5a7fd6'); gr.addColorStop(.6, '#25357a'); gr.addColorStop(1, '#0e1640');
    g.fillStyle = gr; g.beginPath(); g.arc(R, R, R, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(R, R, R - 6, 0, 7); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    WORDS.forEach(([w, v, a], i) => {
      const ph = t / 2600 + i * 1.7, x = R + v * 105 + Math.sin(ph) * 9, y = R - a * 105 + Math.cos(ph * 1.3) * 7, z = (Math.sin(ph * .7) + 1) / 2;
      g.font = `${600} ${15 + z * 11}px system-ui,sans-serif`;
      g.fillStyle = `hsla(${v > 0 ? 48 : 330},95%,${70 + z * 15}%,${.45 + z * .55})`;
      g.fillText(w, x, y);
    });
    g.restore();
    gr = g.createRadialGradient(110, 90, 4, 120, 100, 90);
    gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(R, R, R, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3; g.beginPath(); g.arc(R, R, R - 2, 0, 7); g.stroke();
    if (!reduce && !document.hidden) requestAnimationFrame(orb);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce) requestAnimationFrame(orb); });

  scale(); place(load()); orb(0);
})();
