(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const QS = new URLSearchParams(location.search), EMBED = QS.has('embed');
  if (EMBED) document.documentElement.classList.add('embed');
  let forced = QS.has('t') ? +QS.get('t') : null;
  let led = false;
  addEventListener('message', (e) => {
    if (!e.data || typeof e.data !== 'object') return;
    if ('hour' in e.data) { forced = e.data.hour; renderAll(); }
    if (EMBED && 'turn' in e.data) { led = true; if (Math.abs(e.data.turn - angle) > 20) shake(1.6); angle = e.data.turn; }
  });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const IMG = '../naiwa/img/';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ======================= 奖池 ======================= */
  const ROLE_BY_IMG = {};
  if (typeof ROLES !== 'undefined') for (const [code, r] of Object.entries(ROLES)) ROLE_BY_IMG[r.img] = { ...r, code };
  const FAMILY = ['naiwa', 'naigou', 'sigma', 'naishu', 'naiji', 'xiaonaiwa', 'naifen', 'dounai', 'naishi', 'naicha', 'naiping', 'naiyu', 'naidou', 'naidan', 'naimao', 'naitu'];
  const ITEMS = [
    { id: 'w-naiwa', kind: 'WORK', label: '作品', name: '奶蛙大学入学物种鉴定', tag: '人格测试 · 16 题', img: IMG + 'naiwa-s.webp', href: '../naiwa/', go: '去测', w: 10, rar: 2,
      lore: '16 道日常小题，测出你体内流着哪一位奶家人的血。测完会给你一张能分享的鉴定书。' },
    { id: 'w-vad', kind: 'WORK', label: '作品', name: '情绪词宇宙', tag: '可以转的三维情绪地图', art: 'orb', href: '../vad/', go: '去转转', w: 9, rar: 2,
      lore: '每个情绪词都有三个坐标：愉不愉快、激不激动、有没有掌控感。放进三维空间里转一转，看“开心”和“害怕”离多远。' },
    { id: 'w-research', kind: 'WORK', label: '作品', name: '白天的我', tag: '研究笔记', art: 'plate', href: '../research/', go: '去看看', w: 6, rar: 2,
      lore: '白天在研究一个问题：心跳、出汗、脑电，到底能不能读出一个人的情绪？目前的答案是：很多时候它读出来的只是你在看哪部电影。' },
    ...FAMILY.map((k) => {
      const r = ROLE_BY_IMG[k] || { name: k, tag: '', text: '' };
      return { id: 's-' + k, kind: 'SPECIMEN', label: '奶家人', name: r.name, tag: r.tag, code: r.code, img: IMG + k + '-s.webp', big: IMG + k + '.webp', w: 3, rar: 1, lore: r.text };
    }),
    { id: 'g-naiwa', kind: 'RELIC', label: '超稀有', name: '金色奶蛙', tag: '大概一千颗里有一颗', img: IMG + 'naiwa-s.webp', big: IMG + 'naiwa.webp', w: 0.6, rar: 4, gold: true,
      lore: '据说抽到它的人，接下来一整天都不会再抽到好东西。因为运气已经全在这里了。' },
  ];
  const LINES = ['抽到什么都是命，爱它。', '这颗是空的。空的也是一种结果。', '命运说：先去喝口水。', '研究表明：拧扭蛋不能读出你的情绪。', '据说连抽三次会更幸运。没有根据。', '你本来可以抽到更好的，但这就是 amor fati。', '今天的运气已经用在拧开这颗蛋上了。', '这颗扭蛋里装着一句没写完的'];
  const COLLECT = ITEMS;
  const num = (i) => 'No.' + String(i + 1).padStart(2, '0');

  /* ======================= 存档 ======================= */
  const store = {
    get() {
      let o;
      try { o = JSON.parse(localStorage.getItem('ky-gacha')); } catch { o = null; }
      if (!o) o = { spins: 0, got: {} };
      if (Array.isArray(o.got)) o.got = Object.fromEntries(o.got.map((id) => [id, { t: Date.now(), ph: '', n: 1 }]));
      return o;
    },
    set(v) { try { localStorage.setItem('ky-gacha', JSON.stringify(v)); } catch { /* 无痕模式不保存 */ } },
  };
  let st = store.get();
  const has = (id) => Object.hasOwn(st.got, id);

  /* ======================= 时间与光 ======================= */
  const KEYS = [
    [0, '#070d4a', '#aab8ff', 0.2, 0.55], [5, '#0b1670', '#ffb08a', 0.3, 0.6], [6.5, '#1a2ad6', '#ffb38a', 0.9, 0.85],
    [9, '#0a24ff', '#fff1d6', 0.35, 1], [15, '#0a24ff', '#fff1d6', 0.35, 1], [17.5, '#2a22c4', '#ff9a5c', 1, 0.9],
    [19, '#141a8a', '#ff8a6a', 0.5, 0.7], [21, '#08104f', '#aab8ff', 0.2, 0.55], [24, '#070d4a', '#aab8ff', 0.2, 0.55]];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  const PHASES = [[5, '深夜'], [7, '黎明'], [11, '早上'], [14, '中午'], [17, '下午'], [19, '傍晚'], [24, '夜里']];
  const phaseName = (h) => PHASES.find(([e]) => h < e)[1];
  const PREVIEW = [null, 6.2, 12, 17.7, 22.5];
  let preview = 0;
  const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
  const hour = () => (forced ?? PREVIEW[preview] ?? hourNow());
  let light;
  function computeLight(h) {
    h = ((h % 24) + 24) % 24;
    const i = KEYS.findIndex((k) => k[0] > h), a = KEYS[i - 1], b = KEYS[i], t = (h - a[0]) / (b[0] - a[0]);
    const bg = mix(hex(a[1]), hex(b[1]), t), warm = mix(hex(a[2]), hex(b[2]), t), warmth = a[3] + (b[3] - a[3]) * t, power = a[4] + (b[4] - a[4]) * t;
    const day = h >= 6 && h <= 18, th = day ? (h - 6) / 12 * Math.PI : (((h - 18 + 24) % 24) / 12) * Math.PI;
    const elev = Math.sin(th), side = -Math.cos(th);
    let L = [side * 0.9, 0.25 + elev * 0.9, 0.85]; const n = Math.hypot(...L); L = L.map((v) => v / n);
    return { h, bg, warm, warmth, power, day, th, elev, side, L, ink: [244, 245, 255], dark: bg.map((v) => v * 0.5) };
  }

  /* ======================= 画布与布局 ======================= */
  const cv = $('#scene'), g = cv.getContext('2d');
  const layer = document.createElement('canvas'), lg = layer.getContext('2d');
  let W, H, DPR, M = {};
  const SPRITES = {};
  function layout() {
    W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
    cv.width = layer.width = Math.round(W * DPR); cv.height = layer.height = Math.round(H * DPR);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const wide = !EMBED && W >= 960, stageW = wide ? W - 420 : W, cx = stageW / 2;
    const tsize = clamp(stageW * 0.17, 54, 132);
    const titleTop = wide ? 52 : 56, top = EMBED ? H * 0.05 : titleTop + tsize * 0.86 + 30;
    const bottomUI = EMBED ? H * 0.04 : wide ? 70 : 118;
    const R = Math.min(stageW * 0.31, (H - top - bottomUI) / 3.78);
    const domeCy = top + R, neckTop = domeCy + R * 0.93, neckH = R * 0.16, neckW = R * 0.92;
    const bodyTop = neckTop + neckH, bodyW = R * 1.74, bodyH = R * 1.42, bodyL = cx - bodyW / 2;
    const knob = { x: cx, y: bodyTop + bodyH * 0.44, r: R * 0.3 };
    const chute = { w: R * 0.62, h: R * 0.36 }; chute.x = cx - chute.w / 2; chute.y = bodyTop + bodyH - R * 0.13 - chute.h;
    const base = { x: cx - R * 0.98, y: bodyTop + bodyH, w: R * 1.96, h: R * 0.1 };
    M = { wide, stageW, cx, R, domeCy, neckTop, neckH, neckW, bodyTop, bodyW, bodyH, bodyL, knob, chute, base, floorY: base.y + base.h, tsize, titleTop };
    document.documentElement.style.setProperty('--tsize', tsize + 'px');
    Object.assign($('.title').style, { top: titleTop + 'px', width: stageW + 'px' });
    Object.assign($('.knob-hit').style, { left: knob.x - knob.r * 1.15 + 'px', top: knob.y - knob.r * 1.15 + 'px', width: knob.r * 2.3 + 'px', height: knob.r * 2.3 + 'px' });
    const cw = chute.h * 0.92;
    Object.assign($('.tray').style, { left: cx - cw / 2 + 'px', top: chute.y + chute.h - cw - 2 + 'px', width: cw + 'px', height: cw + 'px' });
    Object.assign($('.hint').style, { top: M.floorY + 14 + 'px', width: stageW + 'px' });
    initBalls();
    renderAll();
    if (EMBED && parent !== window) parent.postMessage({ chute: { x: cx, y: chute.y + chute.h * 0.6, r: chute.h * 0.42, w: W, h: H } }, location.origin);
  }

  /* ---------- 雕版排线：亮度 -> 线宽 ---------- */
  function hatch(I, u, P) {
    const w = Math.pow(clamp(I, 0, 1), 1.15), d = Math.abs((u - Math.floor(u)) - 0.5) * P;
    return clamp(w * P * 0.5 - d + 0.5, 0, 1);
  }
  function shade(n, L, alb, spec = 40, sp = 0.55) {
    const d = n[0] * L[0] - n[1] * L[1] + n[2] * L[2];
    const hx = L[0], hy = L[1], hz = L[2] + 1, hl = Math.hypot(hx, hy, hz);
    const s = Math.pow(Math.max(0, (n[0] * hx - n[1] * hy + n[2] * hz) / hl), spec) * sp;
    return { I: (0.12 + 0.88 * Math.max(0, d)) * alb * light.power + s, d };
  }
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

  function renderMachine() {
    const img = lg.createImageData(layer.width, layer.height), D = img.data, P = 4.2 * DPR, L = light.L;
    const { cx, R, domeCy, neckTop, neckH, neckW, bodyTop, bodyW, bodyH, bodyL, knob, chute, base } = M;
    const x0 = Math.floor((cx - R * 1.05) * DPR), x1 = Math.ceil((cx + R * 1.05) * DPR), y0 = Math.floor((domeCy - R * 1.02) * DPR), y1 = Math.ceil((base.y + base.h + 1) * DPR);
    const ink = light.ink, warm = light.warm, fill = light.dark, br = R * 0.12;
    const put = (i, cov, dot, alpha) => {
      const k = light.warmth * clamp(dot, 0, 1) * 0.85, lc = [ink[0] + (warm[0] - ink[0]) * k, ink[1] + (warm[1] - ink[1]) * k, ink[2] + (warm[2] - ink[2]) * k];
      if (alpha) { D[i] = lc[0]; D[i + 1] = lc[1]; D[i + 2] = lc[2]; D[i + 3] = cov * 255 * alpha; return; }
      D[i] = fill[0] + (lc[0] - fill[0]) * cov; D[i + 1] = fill[1] + (lc[1] - fill[1]) * cov; D[i + 2] = fill[2] + (lc[2] - fill[2]) * cov; D[i + 3] = 255;
    };
    const a1 = 100 * Math.PI / 180, c1 = Math.cos(a1), s1 = Math.sin(a1);
    for (let py = Math.max(0, y0); py < Math.min(layer.height, y1); py++) {
      const y = py / DPR;
      for (let px = Math.max(0, x0); px < Math.min(layer.width, x1); px++) {
        const x = px / DPR, i = (py * layer.width + px) * 4;
        // 把手
        let dx = x - knob.x, dy = y - knob.y, dd = Math.hypot(dx, dy);
        if (dd < knob.r) {
          const q = dd / knob.r, n = norm([dx / knob.r * 0.8, dy / knob.r * 0.8, Math.sqrt(Math.max(0, 1 - q * q * 0.64))]), s = shade(n, L, 1, 30, 0.7);
          let cov = hatch(s.I, dd * DPR / P, P); if (q > 0.9) cov = Math.max(cov, 0.85);
          put(i, cov, s.d); continue;
        }
        // 出口
        if (x > chute.x && x < chute.x + chute.w && y > chute.y && y < chute.y + chute.h) {
          const t = (y - chute.y) / chute.h, I = 0.04 + 0.12 * t;
          put(i, hatch(I, py / P, P), 0); continue;
        }
        // 机身
        if (x > bodyL && x < bodyL + bodyW && y > bodyTop && y < bodyTop + bodyH) {
          const ex = Math.min(x - bodyL, bodyL + bodyW - x), ey = Math.min(y - bodyTop, bodyTop + bodyH - y);
          if (ex < br && ey < br && Math.hypot(br - ex, br - ey) > br) { /* 圆角外 */ } else {
            const b = R * 0.08; let nx = 0, ny = 0;
            if (x - bodyL < b) nx = -(1 - (x - bodyL) / b) * 0.9; else if (bodyL + bodyW - x < b) nx = (1 - (bodyL + bodyW - x) / b) * 0.9;
            if (y - bodyTop < b) ny = -(1 - (y - bodyTop) / b) * 0.9; else if (bodyTop + bodyH - y < b) ny = (1 - (bodyTop + bodyH - y) / b) * 0.9;
            const n = norm([nx, ny, 1]), s = shade(n, L, 0.78 - 0.18 * ((y - bodyTop) / bodyH), 60, 0.25);
            // 把手在机身上投的影
            const sx = x + L[0] * R * 0.22, sy = y - L[1] * R * 0.22, inSh = Math.hypot(sx - knob.x, sy - knob.y) < knob.r;
            put(i, hatch(inSh ? s.I * 0.35 : s.I, (px * c1 + py * s1) / P, P), s.d); continue;
          }
        }
        // 颈
        if (Math.abs(x - cx) < neckW / 2 && y > neckTop && y < neckTop + neckH) {
          const nx = (x - cx) / (neckW / 2), n = norm([nx, 0.15, Math.sqrt(Math.max(0, 1 - nx * nx))]), s = shade(n, L, 0.7);
          put(i, hatch(s.I, py / P, P), s.d); continue;
        }
        // 底座
        if (x > base.x && x < base.x + base.w && y > base.y && y < base.y + base.h) {
          const s = shade([0, -0.6, 0.8], L, 0.55); put(i, hatch(s.I, py / P, P), s.d); continue;
        }
        // 玻璃罩：只画反光和边缘
        dx = x - cx; dy = y - domeCy; dd = Math.hypot(dx, dy);
        if (dd < R) {
          const n = [dx / R, dy / R, Math.sqrt(Math.max(0, 1 - (dd / R) ** 2))];
          const fres = Math.pow(1 - n[2], 2.2) * 0.55, s = shade(n, L, 0.08, 80, 1.1), lat = Math.asin(clamp(n[1], -1, 1)) * R * DPR / P;
          const cov = hatch(fres + s.I, lat, P);
          if (cov > 0.01) put(i, cov, s.d, 0.9);
        }
      }
    }
    lg.putImageData(img, 0, 0);
    // 描边与铭牌
    lg.save(); lg.scale(DPR, DPR); lg.strokeStyle = rgb(ink, 0.92); lg.lineWidth = 1.3;
    lg.beginPath(); lg.arc(cx, domeCy, R - 0.6, 0, Math.PI * 2); lg.stroke();
    lg.beginPath(); lg.roundRect(bodyL, bodyTop, bodyW, bodyH, br); lg.stroke();
    lg.strokeRect(cx - neckW / 2, neckTop, neckW, neckH);
    lg.beginPath(); lg.roundRect(chute.x, chute.y, chute.w, chute.h, R * 0.05); lg.stroke();
    lg.strokeRect(base.x, base.y, base.w, base.h);
    lg.beginPath(); lg.arc(knob.x, knob.y, knob.r, 0, Math.PI * 2); lg.stroke();
    // 投币口
    const coin = { x: bodyL + bodyW - R * 0.32, y: bodyTop + R * 0.16, w: R * 0.13, h: R * 0.26 };
    lg.fillStyle = rgb(light.dark.map((v) => v * 0.6)); lg.fillRect(coin.x, coin.y, coin.w, coin.h); lg.strokeRect(coin.x, coin.y, coin.w, coin.h);
    lg.strokeRect(coin.x - 4, coin.y - 4, coin.w + 8, coin.h + 8);
    // 铭牌文字
    lg.fillStyle = rgb(ink); lg.textBaseline = 'top';
    lg.font = `300 ${R * 0.15}px BSD, "Arial Narrow", sans-serif`; lg.fillText('No.1', bodyL + R * 0.14, bodyTop + R * 0.14);
    lg.restore();
  }

  function ballSprite(r, alb) {
    const s = Math.ceil((r * 2 + 4) * DPR), c = document.createElement('canvas'); c.width = c.height = s;
    const x = c.getContext('2d'), img = x.createImageData(s, s), D = img.data, P = 3.4 * DPR, L = light.L, ink = light.ink, warm = light.warm, fill = light.dark.map((v) => v * 0.9), rp = r * DPR, o = s / 2;
    for (let py = 0; py < s; py++) for (let px = 0; px < s; px++) {
      const dx = (px - o) / rp, dy = (py - o) / rp, q = dx * dx + dy * dy; if (q > 1) continue;
      const n = [dx, dy, Math.sqrt(1 - q)], sh = shade(n, L, alb, 30, 0.8);
      const cov = hatch(sh.I, Math.asin(clamp(dy * 0.95 + dx * 0.3, -1, 1)) * rp / P, P), k = light.warmth * clamp(sh.d, 0, 1) * 0.8, i = (py * s + px) * 4;
      for (let c2 = 0; c2 < 3; c2++) { const lc = ink[c2] + (warm[c2] - ink[c2]) * k; D[i + c2] = fill[c2] + (lc - fill[c2]) * cov; }
      D[i + 3] = 255 * clamp((1 - Math.sqrt(q)) * rp + 0.5, 0, 1);
    }
    x.putImageData(img, 0, 0); return c;
  }

  function renderAll() {
    light = computeLight(hour());
    document.body.style.setProperty('--bg', rgb(light.bg));
    document.querySelector('meta[name=theme-color]').content = rgb(light.bg);
    renderMachine();
    const rb = M.R * 0.17;
    SPRITES.hi = ballSprite(rb, 0.95); SPRITES.lo = ballSprite(rb, 0.42); SPRITES.r = rb;
    $('#clock-time').textContent = PREVIEW[preview] == null ? new Date().toTimeString().slice(0, 5) : fmt(PREVIEW[preview]);
    $('#clock-phase').textContent = (PREVIEW[preview] == null ? '' : '预览 · ') + phaseName(light.h) + '的光';
    initStars();
  }
  const fmt = (h) => String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');

  /* ======================= 背景：光环、日月、地面、影子 ======================= */
  let stars = [], dust = [];
  function initStars() {
    stars = Array.from({ length: 80 }, () => ({ x: Math.random() * W, y: Math.random() * M.floorY * 0.9, p: Math.random() * 6, s: Math.random() * 1.2 + 0.4 }));
    dust = Array.from({ length: 36 }, () => ({ x: Math.random() * M.stageW, y: Math.random() * H, v: Math.random() * 0.15 + 0.05, p: Math.random() * 6 }));
  }
  const RAYS = Array.from({ length: 150 }, (_, i) => ({ a: i / 150 * Math.PI * 2, k: Math.random(), w: Math.random() }));
  function drawBackground(t) {
    const { cx, R, domeCy, floorY } = M, ink = light.ink, night = !(light.h >= 6 && light.h <= 18.3);
    g.fillStyle = rgb(light.bg); g.fillRect(0, 0, W, H);
    // 夜空星星
    if (night) for (const s of stars) { g.fillStyle = rgb(ink, 0.25 + 0.5 * Math.abs(Math.sin(t / 900 + s.p))); g.fillRect(s.x, s.y, s.s, s.s); }
    // 日 / 月
    const sx = cx + light.side * M.stageW * 0.42, sy = floorY - Math.max(0.08, light.elev) * (floorY - 40) * 0.95, sr = R * 0.16;
    g.save(); g.strokeStyle = rgb(night ? ink : light.warm, 0.9); g.lineWidth = 1;
    for (let k = 1; k <= 6; k++) { g.beginPath(); g.arc(sx, sy, sr * k / 6, 0, Math.PI * 2); g.stroke(); }
    if (night) { g.fillStyle = rgb(light.bg); g.beginPath(); g.arc(sx + sr * 0.45, sy - sr * 0.2, sr * 0.9, 0, Math.PI * 2); g.fill(); }
    g.restore();
    // 光环射线，朝光源那边更长
    const sunA = Math.atan2(sy - domeCy, sx - cx), rot = reduce ? 0 : t / 60000;
    g.save(); g.lineWidth = 1;
    for (const r of RAYS) {
      const a = r.a + rot, facing = Math.pow(0.5 + 0.5 * Math.cos(a - sunA), 2);
      const len = R * (1.12 + (0.3 + 1.6 * facing * light.power) * (0.4 + r.k * 0.8));
      const al = (0.1 + 0.35 * facing) * (0.6 + 0.4 * Math.sin(t / 1400 + r.w * 9));
      g.strokeStyle = rgb(facing > 0.5 ? mix(ink, light.warm, light.warmth * 0.7) : ink, al);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 1.06, domeCy + Math.sin(a) * R * 1.06); g.lineTo(cx + Math.cos(a) * len, domeCy + Math.sin(a) * len); g.stroke();
    }
    g.restore();
    // 地面排线（越远越密）
    g.save(); g.strokeStyle = rgb(ink, 0.22); g.lineWidth = 1;
    for (let k = 0, y = floorY + 2; y < H; k++, y += 3 + k * 1.6) { g.beginPath(); g.moveTo(0, y); g.lineTo(M.stageW, y); g.stroke(); }
    // 影子：朝光的反方向拉长
    const len = R * (0.5 + 2.4 * (1 - Math.max(0.05, light.elev))) * (night ? 0.6 : 1), dir = -light.side;
    g.fillStyle = rgb(light.dark, night ? 0.55 : 0.85);
    g.beginPath(); g.moveTo(M.base.x, floorY); g.lineTo(M.base.x + M.base.w, floorY);
    g.lineTo(M.base.x + M.base.w + dir * len + (dir > 0 ? R * 0.5 : 0), floorY + R * 0.42); g.lineTo(M.base.x + dir * len - (dir < 0 ? R * 0.5 : 0), floorY + R * 0.42); g.closePath(); g.fill();
    g.restore();
    // 光里的灰尘
    if (!reduce) for (const d of dust) { d.y -= d.v; if (d.y < 0) d.y = H; const al = 0.15 + 0.35 * Math.abs(Math.sin(t / 1300 + d.p)); g.fillStyle = rgb(night ? ink : light.warm, al * (night ? 0.5 : 1)); g.fillRect(d.x + Math.sin(t / 2000 + d.p) * 8, d.y, 1.6, 1.6); }
  }

  /* ======================= 玻璃罩里的扭蛋 ======================= */
  let balls = [];
  function initBalls() {
    const { cx, domeCy, R } = M, r = R * 0.17;
    if (!balls.length) balls = Array.from({ length: 13 }, (_, i) => ({ x: cx + (i % 4 - 1.5) * r * 2.1, y: domeCy - R * 0.3 + Math.floor(i / 4) * r * 2.1, vx: 0, vy: 0, a: Math.random() * 6 }));
    else balls.forEach((b) => { b.x = clamp(b.x, cx - R, cx + R); b.y = clamp(b.y, domeCy - R, domeCy + R); });
    balls.forEach((b) => { b.r = r; });
  }
  function physics() {
    const { cx, domeCy, R } = M;
    for (const b of balls) {
      b.vy += 0.35 * R / 160; b.vx *= 0.99; b.vy *= 0.99; b.x += b.vx; b.y += b.vy; b.a += b.vx * 0.03;
      const dx = b.x - cx, dy = b.y - domeCy, d = Math.hypot(dx, dy), lim = R - b.r - 3;
      if (d > lim) { const nx = dx / d, ny = dy / d; b.x = cx + nx * lim; b.y = domeCy + ny * lim; const vn = b.vx * nx + b.vy * ny; if (vn > 0) { b.vx -= 1.5 * vn * nx; b.vy -= 1.5 * vn * ny; } }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, m = a.r + b.r;
      if (d < m) {
        const nx = dx / d, ny = dy / d, o = (m - d) / 2; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (vn < 0) { a.vx += vn * nx * 0.9; a.vy += vn * ny * 0.9; b.vx -= vn * nx * 0.9; b.vy -= vn * ny * 0.9; }
      }
    }
  }
  function drawBalls() {
    const { cx, domeCy, R } = M, s = SPRITES.hi.width / DPR, ink = light.ink;
    g.save(); g.beginPath(); g.arc(cx, domeCy, R - 2, 0, Math.PI * 2); g.clip();
    for (const b of [...balls].sort((p, q) => p.y - q.y)) {
      g.drawImage(SPRITES.lo, b.x - s / 2, b.y - s / 2, s, s);
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.beginPath(); g.rect(-b.r - 2, -b.r - 2, b.r * 2 + 4, b.r + 2); g.rotate(-b.a); g.translate(-b.x, -b.y); g.clip();
      g.drawImage(SPRITES.hi, b.x - s / 2, b.y - s / 2, s, s); g.restore();
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.strokeStyle = rgb(ink, 0.95); g.lineWidth = 1.2;
      g.beginPath(); g.arc(0, 0, b.r, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(-b.r, 0); g.lineTo(b.r, 0); g.stroke(); g.restore();
    }
    g.restore();
  }
  function shake(p) { balls.forEach((b) => { b.vx += (Math.random() - 0.5) * p; b.vy -= Math.random() * p; }); }

  /* ======================= 把手 ======================= */
  let angle = 0;
  function drawKnobBar() {
    const { knob } = M, ink = light.ink;
    g.save(); g.translate(knob.x, knob.y); g.rotate(angle * Math.PI / 180);
    const w = knob.r * 1.6, h = knob.r * 0.36;
    g.fillStyle = rgb(light.dark.map((v) => v * 0.8)); g.strokeStyle = rgb(ink); g.lineWidth = 1.3;
    g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, h / 2); g.fill(); g.stroke();
    g.beginPath(); for (let k = -w / 2 + 6; k < w / 2 - 4; k += 3.2) { g.moveTo(k, -h / 2 + 3); g.lineTo(k, h / 2 - 3); } g.strokeStyle = rgb(ink, 0.55); g.lineWidth = 1; g.stroke();
    g.restore();
  }

  function frame(t) {
    physics();
    drawBackground(t);
    drawBalls();
    g.drawImage(layer, 0, 0, W, H);
    drawKnobBar();
    requestAnimationFrame(frame);
  }

  /* ======================= 声音 ======================= */
  let ac, muted = false;
  function click(f = 900, d = 0.03, v = 0.12) {
    if (muted) return;
    try { ac = ac || new AudioContext(); const o = ac.createOscillator(), gg = ac.createGain(); o.type = 'square'; o.frequency.value = f; gg.gain.setValueAtTime(v, ac.currentTime); gg.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d); o.connect(gg).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch { /* 不支持 */ }
  }
  $('.mute').onclick = (e) => { muted = !muted; e.currentTarget.textContent = muted ? '声音 关' : '声音 开'; e.currentTarget.setAttribute('aria-pressed', muted); };

  /* ======================= 拧把手 ======================= */
  const knobHit = $('.knob-hit'), hint = $('.hint');
  let busy = false, dragging = null, turned = 0;
  const center = () => [M.knob.x, M.knob.y];
  knobHit.addEventListener('pointerdown', (e) => { if (busy) return; knobHit.setPointerCapture(e.pointerId); const [x, y] = center(); dragging = { last: Math.atan2(e.clientY - y, e.clientX - x), moved: 0 }; });
  knobHit.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const [x, y] = center(), a = Math.atan2(e.clientY - y, e.clientX - x);
    let d = (a - dragging.last) * 180 / Math.PI; if (d > 180) d -= 360; if (d < -180) d += 360;
    dragging.last = a; dragging.moved += Math.abs(d);
    if (d > 0) { turned += d; angle += d; if (Math.floor((turned - d) / 30) !== Math.floor(turned / 30)) { click(); shake(1.5); } }
    if (turned >= 300) { dragging = null; turned = 0; dispense(); }
  });
  knobHit.addEventListener('pointerup', () => { if (!dragging) return; const tap = dragging.moved < 8; dragging = null; if (tap) autoTurn(); else if (turned) { turned = 0; hint.textContent = '再多拧一点，要转满一圈'; } });
  knobHit.addEventListener('pointercancel', () => { dragging = null; });
  knobHit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); autoTurn(); } });
  function autoTurn() {
    if (busy) return; busy = true;
    if (reduce) { angle += 360; dispense(); return; }
    let t = 0; const id = setInterval(() => { angle += 24; t += 24; if (t % 48 === 0) { click(); shake(2); } if (t >= 360) { clearInterval(id); dispense(); } }, 28);
  }

  /* ======================= 抽 ======================= */
  function pick() {
    st.spins++;
    if (st.spins === 1) return ITEMS[0];
    if (Math.random() < 0.2) return { kind: 'NOTE', label: '一句废话', name: '一句废话', lore: LINES[Math.floor(Math.random() * LINES.length)] };
    const tot = ITEMS.reduce((s, i) => s + i.w, 0); let r = Math.random() * tot;
    for (const i of ITEMS) if ((r -= i.w) < 0) return i;
    return ITEMS[0];
  }
  function dispense() {
    busy = true; shake(4); click(260, 0.12, 0.18);
    const item = pick(), cap = document.createElement('button');
    cap.className = 'cap' + (item.gold ? ' gold' : ''); cap.type = 'button'; cap.setAttribute('aria-label', '打开扭蛋');
    $('.tray').replaceChildren(cap); hint.textContent = '掉出来了，点一下打开';
    setTimeout(() => { cap.classList.add('wiggle'); cap.focus({ preventScroll: true }); click(520, 0.05); }, reduce ? 0 : 700);
    cap.onclick = () => {
      if (cap.classList.contains('opening')) return;
      cap.classList.remove('wiggle'); cap.classList.add('opening'); click(1500, 0.06, 0.16);
      setTimeout(() => { cap.remove(); reveal(item); }, reduce ? 0 : 360);
    };
  }

  /* ---------- 作品的小插画 ---------- */
  const ART = {};
  function art(kind) {
    if (ART[kind]) return ART[kind];
    const c = document.createElement('canvas'), s = 360; c.width = c.height = s; const x = c.getContext('2d');
    x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineWidth = 2;
    if (kind === 'orb') {
      for (let k = 1; k <= 14; k++) { x.globalAlpha = 0.25 + k / 28; x.beginPath(); x.ellipse(180, 180, 150, 150 * k / 14, 0, 0, Math.PI * 2); x.stroke(); }
      x.globalAlpha = 1; x.beginPath(); x.arc(180, 180, 150, 0, Math.PI * 2); x.stroke();
      x.font = '28px serif'; x.textAlign = 'center';
      [['joy', 250, 120], ['calm', 230, 260], ['fear', 110, 110], ['sad', 120, 250], ['awe', 190, 80]].forEach(([w, a, b]) => x.fillText(w, a, b));
    } else {
      x.strokeRect(40, 70, 280, 220); x.strokeRect(52, 82, 256, 196);
      x.font = '44px serif'; x.textAlign = 'center'; x.fillText('白天的我', 180, 170);
      x.font = '20px serif'; x.fillText('身体能读出情绪吗？', 180, 220);
      for (let k = 0; k < 12; k++) { x.beginPath(); x.moveTo(70 + k * 20, 250); x.lineTo(80 + k * 20, 262); x.stroke(); }
    }
    return (ART[kind] = c.toDataURL());
  }
  const picOf = (it, big) => it.img ? (big && it.big ? it.big : it.img) : it.art ? art(it.art) : '';
  const stars5 = (n) => '★'.repeat(n) + '☆'.repeat(4 - n);

  function reveal(item) {
    const isNew = item.id && !has(item.id);
    if (item.id) { const g0 = st.got[item.id] || { t: Date.now(), ph: phaseName(hourNow()), n: 0 }; g0.n++; st.got[item.id] = g0; }
    store.set(st); count();
    const idx = COLLECT.indexOf(item), pic = picOf(item, true);
    const stamp = !item.id ? '' : isNew ? '<span class="stamp">新收录</span>' : `<span class="stamp" style="--warm:var(--ink)">已收录 ×${st.got[item.id].n}</span>`;
    const acts = [];
    if (item.href) acts.push(`<a class="btn solid" href="${item.href}">${item.go}</a>`);
    if (item.id) acts.push(`<button class="btn" data-inspect="${idx}">检视</button>`);
    acts.push(`<button class="btn${acts.length ? '' : ' solid'}" data-close>再抽一颗</button>`);
    $('#open-body').innerHTML = `<div class="frame${item.gold ? ' gold' : ''}">
      <div class="kind">${item.kind}${idx >= 0 ? ' · ' + num(idx) : ''}</div>
      ${pic ? `<div class="duo big"><img src="${pic}" alt=""></div>` : ''}
      <h2 id="open-title">${esc(item.name)}</h2>${item.id && item.id.startsWith('s-') && window.SPECIES?.[item.id.slice(2)] ? `<p class="la">${window.SPECIES[item.id.slice(2)].la}</p>` : ''}${item.tag ? `<p class="tag">${esc(item.tag)}</p>` : ''}
      ${item.kind === 'NOTE' ? `<p style="font-size:18px;margin:18px 0">${esc(item.lore)}</p>` : ''}
      ${stamp}<div class="acts">${acts.join('')}</div></div>`;
    $('#open').showModal();
    hint.textContent = Object.keys(st.got).length === COLLECT.length ? '全部收齐了。命运已经没有什么可以给你的了。' : '拧一下把手';
    busy = false;
  }

  /* ======================= 收藏馆 ======================= */
  function drawersHTML() {
    return COLLECT.map((it, i) => has(it.id)
      ? `<button class="drawer${it.gold ? ' gold' : ''}" data-inspect="${i}" aria-label="${num(i)} ${esc(it.name)}"><span class="no">${num(i)}</span><span class="duo"><img src="${picOf(it)}" alt=""></span><span class="nm">${esc(it.name)}</span></button>`
      : `<div class="drawer locked" role="img" aria-label="${num(i)} 未收录"><span class="no">${num(i)}</span><span class="q">?</span><span class="nm">未收录</span></div>`).join('');
  }
  function count() {
    const n = Object.keys(st.got).length;
    $$('.cnt').forEach((e) => { e.textContent = n; });
    $$('.tot').forEach((e) => { e.textContent = COLLECT.length; });
    $('#drawers').innerHTML = drawersHTML();
    const bc = $('.bond-count'); if (bc) bc.textContent = `羁绊 ${bondCount()} / ${BONDS.length}`;
  }
  function openSheet() {
    $('#ins-body').innerHTML = `<div class="frame sheet" style="text-align:left"><h2><span class="en">ARCHIVE</span>收藏馆</h2>
      <div class="drawers">${drawersHTML()}</div>
      <p class="direct">不想抽？<a href="../">首页</a> · <a href="../naiwa/">奶蛙鉴定</a> · <a href="../vad/">情绪词宇宙</a> · <a href="../research/">研究</a></p>
      <div class="acts"><button class="btn" data-close>关上</button></div></div>`;
    if (!$('#inspect').open) $('#inspect').showModal();
  }
  $('.arc-btn').onclick = openSheet;

  /* ---------- 羁绊：两个都收齐，背面就会写出它们的故事 ---------- */
  const BONDS = [['naigou', 'naishi'], ['naishu', 'naifen'], ['naiji', 'naidan'], ['xiaonaiwa', 'naiping'], ['naimao', 'naigou'], ['naiyu', 'naiji'],
    ['naitu', 'naiwa'], ['naidou', 'naishu'], ['dounai', 'naishi'], ['sigma', 'naidan'], ['naicha', 'naifen']];
  const key = (it) => it.id && it.id.startsWith('s-') ? it.id.slice(2) : it.gold ? 'naiwa' : null;
  const byKey = (k) => COLLECT.find((c) => c.id === 's-' + k);
  const bondsOf = (k) => BONDS.filter((p) => p.includes(k)).map((p) => (p[0] === k ? p[1] : p[0]));
  const bondCount = () => BONDS.filter(([x, y]) => has('s-' + x) && has('s-' + y)).length;

  /* ---------- 3D 检视 ---------- */
  let viewer = null;
  const SAY3 = ['你把我戳醒了。', '别戳了。', '再戳要收费了。', '……', '你看够了没有。', '转慢一点，晕。', '好痒。', '我背面没有东西。'];
  async function view3d(canvas, it, rec) {
    const me = {}; viewer = me;
    const E = await import('../lib/engrave.js?v=2');
    if (viewer !== me) return;
    const { THREE } = E;
    E.applyLight(E.computeLight(hour()));
    const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    const R3 = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    R3.setPixelRatio(dpr); R3.setSize(r.width, r.height, false); E.U.uDPR.value = dpr;
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, r.width / r.height, 0.1, 50);
    let m;
    try { m = await E.loadCharacter(key(it), '../m/'); } catch { R3.dispose(); return; }
    if (viewer !== me) { R3.dispose(); R3.forceContextLoss(); return; }
    canvas.parentElement.classList.add('live');
    const shiny = rec.n >= 3 || it.gold;
    for (const mt of m.userData.mats) {
      if (it.gold) { mt.uniforms.uInk = { value: new THREE.Color(0xffd36b) }; mt.uniforms.uWarm = { value: new THREE.Color(0xffb347) }; }
      mt.uniforms.uShine.value = shiny ? 1 : 0;
    }
    m.position.y = -0.5; sc.add(m);
    let yaw = -0.5, pitch = 0.05, vy = 0, zoom = 3.2, idle = 0, poke = -1e9;
    const ptrs = new Map(); let pinch0 = 0, moved = 0;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (ptrs.size === 2) { const [p, q] = [...ptrs.values()]; pinch0 = Math.hypot(p[0] - q[0], p[1] - q[1]); } });
    canvas.addEventListener('pointermove', (e) => {
      const o = ptrs.get(e.pointerId); if (!o) return;
      const dx = e.clientX - o[0], dy = e.clientY - o[1]; ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
      if (ptrs.size === 2) { const [p, q] = [...ptrs.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]); zoom = clamp(zoom * pinch0 / d, 1.6, 5); pinch0 = d; return; }
      vy = dx * 0.012; yaw += vy; pitch = clamp(pitch + dy * 0.006, -0.5, 0.6); idle = 0;
    });
    const up = (e) => {
      ptrs.delete(e.pointerId);
      if (moved < 6 && ptrs.size === 0) { poke = performance.now(); click(300 + Math.random() * 400, 0.06, 0.12); $('.ins-hint').textContent = SAY3[Math.floor(Math.random() * SAY3.length)]; }
    };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = clamp(zoom * (1 + e.deltaY * 0.001), 1.6, 5); }, { passive: false });
    const k0 = m.userData.k;
    const loop = (t) => {
      if (viewer !== me || !canvas.isConnected) { R3.dispose(); R3.forceContextLoss(); return; }
      requestAnimationFrame(loop);
      if (!ptrs.size) { vy *= 0.94; yaw += vy; idle++; if (idle > 90 && !reduce) yaw += 0.004; }
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * zoom, Math.sin(pitch) * zoom, Math.cos(yaw) * Math.cos(pitch) * zoom);
      cam.lookAt(0, 0, 0);
      const pk = (t - poke) / 1000, sq = pk >= 0 && pk < 1 ? Math.exp(-pk * 5) * Math.cos(pk * 22) * 0.22 : 0, br = reduce ? 0 : Math.sin(t / 900) * 0.015;
      m.userData.inner.scale.set(k0 * (1 + sq * 0.6 - br * 0.5), k0 * (1 - sq + br), k0 * (1 + sq * 0.6 - br * 0.5));
      const alive = pk < 0 ? 0 : pk < 0.8 ? 1 : clamp(1 - (pk - 0.8) / 2.4, 0, 1);
      for (const mt of m.userData.mats) { mt.uniforms.uFlash.value = pk >= 0 && pk < 1 ? Math.exp(-pk * 6) * 0.5 * (1 - alive) : 0; mt.uniforms.uAlive.value = alive; }
      R3.render(sc, cam);
    };
    requestAnimationFrame(loop);
  }

  function inspect(i) {
    viewer = null;
    const owned = COLLECT.map((it, k) => k).filter((k) => has(COLLECT[k].id));
    const it = COLLECT[i], rec = st.got[it.id], pos = owned.indexOf(i), k = key(it);
    const when = new Date(rec.t), date = `${when.getFullYear()}.${String(when.getMonth() + 1).padStart(2, '0')}.${String(when.getDate()).padStart(2, '0')} ${when.toTimeString().slice(0, 5)}`;
    const shiny = rec.n >= 3 && !it.gold, role = k && ROLE_BY_IMG[k], sp = k && window.SPECIES?.[k];
    const grow = it.gold ? '' : rec.n < 3 ? `再抽到 ${3 - rec.n} 次，会变成闪卡。` : (role && rec.n < 5) ? `再抽到 ${5 - rec.n} 次，解锁“奶家的话”。` : '';
    const homeLine = role && rec.n >= 5 ? `<div class="sec"><h4>奶家的话</h4><p>${esc(role.home)}</p></div>` : '';
    const bonds = k && !it.gold ? bondsOf(k).map((o) => {
      const other = byKey(o), got = has('s-' + o);
      if (!got) return `<li class="dim">？？？ <small>还没遇见</small></li>`;
      const story = (ROLE_BY_IMG[k].fate || '').includes(other.name) ? ROLE_BY_IMG[k].fate : (ROLE_BY_IMG[o]?.fate || '');
      return `<li><b>${esc(other.name)}</b><span>${esc(story)}</span></li>`;
    }).join('') : '';
    $('#ins-body').innerHTML = `<div class="frame inspect${it.gold ? ' gold' : ''}${shiny ? ' shiny' : ''}">
      <div class="stage3d"><div class="card3d${k ? ' has3d' : ''}" tabindex="0" aria-label="${k ? '拖动旋转' : '点一下翻面'}">
        <div class="face front"><span class="no">${num(i)}</span><span class="rar">${shiny ? '闪 ' : ''}${stars5(it.rar)}</span>
          <div class="duo"><img src="${picOf(it, true)}" alt="">${k ? '<canvas class="v3d" aria-label="可以拖动旋转的 3D 模型"></canvas>' : ''}</div>
          <div class="cap-line"><b id="ins-title">${esc(it.name)}</b><span>${k && window.SPECIES?.[k] ? `<i class="la">${window.SPECIES[k].la}</i>` : esc(it.tag || it.label)}</span></div><div class="glare"></div></div>
        <div class="face back"><h3>${num(i)} · ${it.kind}</h3>
          <dl><dt>名称</dt><dd>${esc(it.name)}</dd>${it.code ? `<dt>纯血代码</dt><dd>${it.code}</dd>` : ''}<dt>稀有度</dt><dd>${shiny ? '闪 ' : ''}${stars5(it.rar)}</dd>
          ${sp ? `<dt>学名</dt><dd><i class="la">${sp.la}</i></dd><dt>栖息地</dt><dd>${esc(sp.home)}</dd><dt>习性</dt><dd>${esc(sp.habit)}</dd><dt>危险等级</dt><dd>${'▲'.repeat(sp.danger)}${'△'.repeat(4 - sp.danger)} ${DANGER[sp.danger]}</dd>` : ''}
          <dt>首次遇见</dt><dd>${date}${rec.ph ? `，${rec.ph}的光里` : ''}</dd><dt>抽到次数</dt><dd>${rec.n} 次</dd></dl>
          <p class="lore">${esc(it.lore || '')}</p>
          ${homeLine}
          ${bonds ? `<div class="sec"><h4>羁绊</h4><ul class="bonds">${bonds}</ul></div>` : ''}
          ${grow ? `<p class="grow">${grow}</p>` : ''}</div>
      </div></div>
      <p class="ins-hint">${k ? '拖动转一圈，滚轮或双指缩放，点一下戳它' : '拖动看反光，点一下翻到背面'}</p>
      <div class="ins-nav">
        <button class="btn" data-inspect="${owned[(pos - 1 + owned.length) % owned.length]}" aria-label="上一件">‹</button>
        <button class="btn" data-flip>翻面</button>
        ${it.href ? `<a class="btn solid" href="${it.href}">${it.go}</a>` : `<button class="btn" data-sheet>收藏馆</button>`}
        <button class="btn" data-close>关上</button>
        <button class="btn" data-inspect="${owned[(pos + 1) % owned.length]}" aria-label="下一件">›</button>
      </div></div>`;
    if ($('#open').open) $('#open').close();
    if (!$('#inspect').open) $('#inspect').showModal();
    const card = $('.card3d'); let flipped = false, down = null;
    const rest = () => { card.style.transition = ''; card.style.transform = flipped ? 'rotateY(180deg)' : ''; };
    const flip = () => { flipped = !flipped; rest(); click(700, 0.04, 0.08); };
    $('[data-flip]').onclick = flip;
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    if (k) { requestAnimationFrame(() => view3d($('.v3d'), it, rec)); return; }
    const tilt = (e) => {
      const r = card.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      card.style.transition = 'transform .08s';
      card.style.transform = `rotateY(${(flipped ? 180 : 0) + (px - 0.5) * 24}deg) rotateX(${(0.5 - py) * 20}deg)`;
      card.querySelectorAll('.glare').forEach((gl) => { gl.style.setProperty('--gx', (flipped ? 1 - px : px) * 100 + '%'); gl.style.setProperty('--gy', py * 100 + '%'); });
    };
    card.addEventListener('pointermove', tilt);
    card.addEventListener('pointerleave', rest);
    card.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; card.setPointerCapture(e.pointerId); });
    card.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) flip(); down = null; if (e.pointerType !== 'mouse') rest(); });
  }

  document.addEventListener('click', (e) => {
    const ins = e.target.closest('[data-inspect]'); if (ins) { inspect(+ins.dataset.inspect); return; }
    if (e.target.closest('[data-sheet]')) { openSheet(); return; }
    const cl = e.target.closest('[data-close]'); if (cl) cl.closest('dialog').close();
  });
  $$('dialog').forEach((d) => { d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); if (d.id === 'inspect') d.addEventListener('close', () => { viewer = null; }); });

  /* ======================= 时钟 ======================= */
  $('.clock').onclick = () => { preview = (preview + 1) % PREVIEW.length; renderAll(); click(400, 0.05); };
  setInterval(() => { if (PREVIEW[preview] == null) renderAll(); }, 60000);

  if (EMBED && !reduce) setInterval(() => { if (led) return; shake(2.5); angle += 30; }, 2600);
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 150); });
  const start = () => { layout(); count(); requestAnimationFrame(frame); };
  if (document.fonts && document.fonts.load) Promise.race([document.fonts.load('300 40px BSD'), new Promise((r) => setTimeout(r, 1200))]).then(start); else start();
})();
