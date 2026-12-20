(() => {
  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const IMG = '../naiwa/img/';
  const FAMILY = [['naiwa', '奶蛙'], ['naigou', '奶狗'], ['sigma', '西格玛奶蛙'], ['naishu', '奶鼠'], ['naiji', '奶鸡'], ['xiaonaiwa', '小奶蛙'], ['naifen', '奶粉'], ['dounai', '豆奶'], ['naishi', '奶屎'], ['naicha', '奶茶'], ['naiping', '奶瓶'], ['naiyu', '奶鱼'], ['naidou', '奶豆'], ['naidan', '奶蛋'], ['naimao', '奶猫'], ['naitu', '奶兔']];
  // 奖池：作品（权重高）、奶家人贴纸、废话、稀有金奶蛙
  const ITEMS = [
    { id: 'w-naiwa', kind: '作品', c: '#ffd84a', name: '奶蛙大学入学物种鉴定', text: '16 道题，查出你体内流着哪一位奶家人的血。', img: IMG + 'naiwa-s.webp', href: '../naiwa/', go: '去测', w: 10 },
    { id: 'w-vad', kind: '作品', c: '#ffd84a', name: '情绪词宇宙', text: '把情绪词放进三维空间，看“开心”和“害怕”离多远。', href: '../vad/', go: '去转转', w: 9, orb: true },
    { id: 'w-research', kind: '作品', c: '#ffd84a', name: '白天的我', text: '在研究身体信号到底能不能读出情绪。', href: '../research/', go: '去看看', w: 6 },
    ...FAMILY.map(([k, n]) => ({ id: 's-' + k, kind: '奶家人贴纸', c: '#9fe1cb', name: n, text: '收进收藏格了。', img: IMG + k + '-s.webp', w: 3 })),
    { id: 'g-naiwa', kind: '超稀有', c: '#ffb800', name: '金色奶蛙', text: '一千颗里大概有一颗。你今天的运气用完了。', img: IMG + 'naiwa-s.webp', w: 0.6, gold: true },
  ];
  const LINES = ['抽到什么都是命，爱它。', '这颗是空的。空的也是一种结果。', '命运说：先去喝口水。', '研究表明：拧扭蛋不能读出你的情绪。', '据说连抽三次会更幸运。没有根据。', '你本来可以抽到更好的，但这就是 amor fati。', '今天的运气已经用在拧开这颗蛋上了。', '这颗扭蛋里装着一句没写完的'];
  const COLORS = ['#ff4d3d', '#ffd84a', '#5dcaa5', '#85b7eb', '#ed93b1', '#afa9ec', '#ff9f43'];
  const COLLECT = ITEMS.filter((i) => i.kind !== '废话');

  const store = { get() { try { return JSON.parse(localStorage.getItem('ky-gacha')) || { got: [], spins: 0 }; } catch { return { got: [], spins: 0 }; } },
    set(v) { try { localStorage.setItem('ky-gacha', JSON.stringify(v)); } catch { /* 无痕模式 */ } } };
  let st = store.get();
  $('#total').textContent = COLLECT.length;
  const count = () => { $('#count').textContent = st.got.length; document.querySelectorAll('.cnt').forEach((e) => { e.textContent = st.got.length; }); renderGrid($('#side-grid')); };
  document.querySelectorAll('.tot').forEach((e) => { e.textContent = COLLECT.length; });
  count();

  // ---- 声音：很短的咔哒声 ----
  let ac, muted = false;
  function click(f = 900, d = 0.03, v = 0.15) {
    if (muted) return;
    try {
      ac = ac || new AudioContext();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d);
      o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
    } catch { /* 不支持就算了 */ }
  }
  $('.mute').onclick = (e) => { muted = !muted; e.target.textContent = muted ? '声音：关' : '声音：开'; e.target.setAttribute('aria-pressed', muted); };

  // ---- 玻璃罩里的扭蛋：简单的圆形碰撞 ----
  const cv = $('#balls'), g = cv.getContext('2d');
  let W, R, balls = [];
  function resize() {
    const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    cv.width = r.width * dpr; cv.height = r.height * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = r.width; R = W / 2 - 4;
    if (!balls.length) balls = Array.from({ length: 13 }, (_, i) => ({ x: W / 2 + (i % 4 - 1.5) * W * 0.14, y: W * 0.3 + Math.floor(i / 4) * W * 0.14, vx: 0, vy: 0, r: W * 0.085, c: COLORS[i % COLORS.length], a: Math.random() * 6 }));
    else balls.forEach((b) => { b.r = W * 0.085; });
  }
  function physics() {
    const cx = W / 2, cy = W / 2;
    for (const b of balls) {
      b.vy += 0.35; b.vx *= 0.99; b.vy *= 0.99; b.x += b.vx; b.y += b.vy; b.a += b.vx * 0.03;
      const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy), lim = R - b.r;
      if (d > lim) { const nx = dx / d, ny = dy / d; b.x = cx + nx * lim; b.y = cy + ny * lim; const vn = b.vx * nx + b.vy * ny; if (vn > 0) { b.vx -= 1.5 * vn * nx; b.vy -= 1.5 * vn * ny; } }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, m = a.r + b.r;
      if (d < m) { const nx = dx / d, ny = dy / d, o = (m - d) / 2; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (vn < 0) { a.vx += vn * nx * 0.9; a.vy += vn * ny * 0.9; b.vx -= vn * nx * 0.9; b.vy -= vn * ny * 0.9; } }
    }
  }
  function draw() {
    g.clearRect(0, 0, W, W);
    for (const b of balls) {
      g.save(); g.translate(b.x, b.y); g.rotate(b.a);
      g.lineWidth = 3; g.strokeStyle = '#10246e';
      g.fillStyle = b.c; g.beginPath(); g.arc(0, 0, b.r, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#fffdf3'; g.beginPath(); g.arc(0, 0, b.r, 0, Math.PI); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }
  function loop() { physics(); draw(); requestAnimationFrame(loop); }
  function shake(power) { balls.forEach((b) => { b.vx += (Math.random() - 0.5) * power; b.vy -= Math.random() * power; }); }

  // ---- 把手：可以真的拧，也可以点一下 ----
  const knob = $('.knob'), hint = $('.hint');
  let angle = 0, busy = false, dragging = null, turned = 0;
  const setAngle = (a) => { knob.style.rotate = a + 'deg'; };
  function centerOf() { const r = knob.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
  knob.addEventListener('pointerdown', (e) => {
    if (busy) return; knob.setPointerCapture(e.pointerId);
    const [cx, cy] = centerOf(); dragging = { last: Math.atan2(e.clientY - cy, e.clientX - cx), moved: 0 };
  });
  knob.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const [cx, cy] = centerOf(), a = Math.atan2(e.clientY - cy, e.clientX - cx);
    let d = (a - dragging.last) * 180 / Math.PI; if (d > 180) d -= 360; if (d < -180) d += 360;
    dragging.last = a; dragging.moved += Math.abs(d);
    if (d > 0) { turned += d; angle += d; setAngle(angle); if (Math.floor((turned - d) / 30) !== Math.floor(turned / 30)) { click(); shake(1.5); } }
    if (turned >= 300) { dragging = null; turned = 0; dispense(); }
  });
  const up = () => { if (!dragging) return; const tap = dragging.moved < 8; dragging = null; if (tap) autoTurn(); else if (turned) { turned = 0; hint.textContent = '再多拧一点，要转一圈'; } };
  knob.addEventListener('pointerup', up); knob.addEventListener('pointercancel', () => { dragging = null; });
  knob.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); autoTurn(); } });
  function autoTurn() {
    if (busy) return; busy = true;
    if (reduce) { angle += 360; setAngle(angle); dispense(); return; }
    let t = 0;
    const id = setInterval(() => { angle += 24; t += 24; setAngle(angle); if (t % 48 === 0) { click(); shake(2); } if (t >= 360) { clearInterval(id); dispense(); } }, 28);
  }

  // ---- 掉出扭蛋 ----
  function pick() {
    st.spins++;
    if (st.spins === 1) return ITEMS[0]; // 第一颗一定是奶蛙鉴定
    if (Math.random() < 0.22) return { kind: '废话', c: '#e0e0e0', name: '一句废话', text: LINES[Math.floor(Math.random() * LINES.length)] };
    const tot = ITEMS.reduce((s, i) => s + i.w, 0); let r = Math.random() * tot;
    for (const i of ITEMS) { if ((r -= i.w) < 0) return i; }
    return ITEMS[0];
  }
  function dispense() {
    busy = true; shake(4); click(300, 0.12, 0.2);
    const item = pick(), color = item.gold ? '#ffb800' : COLORS[Math.floor(Math.random() * COLORS.length)];
    const cap = document.createElement('button');
    cap.className = 'cap'; cap.type = 'button'; cap.style.setProperty('--c', color); cap.setAttribute('aria-label', '打开扭蛋');
    $('.tray').replaceChildren(cap);
    hint.textContent = '掉出来了，点一下打开';
    setTimeout(() => { cap.classList.add('wiggle'); cap.focus({ preventScroll: true }); click(500, 0.05); }, reduce ? 0 : 700);
    cap.onclick = () => {
      if (cap.classList.contains('opening')) return;
      cap.classList.remove('wiggle'); cap.classList.add('opening'); click(1400, 0.06, 0.2);
      setTimeout(() => { reveal(item); cap.remove(); }, reduce ? 0 : 380);
    };
  }

  function reveal(item) {
    const isNew = item.id && !st.got.includes(item.id);
    if (isNew) { st.got.push(item.id); count(); }
    store.set(st);
    const pic = item.orb ? '<div class="orb-mini" aria-hidden="true" style="width:120px;height:120px;margin:0 auto 10px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#7f9be6,#25357a 60%,#0e1640);"></div>'
      : item.img ? `<img src="${item.img}" alt=""${item.gold ? ' style="filter:sepia(1) saturate(4) hue-rotate(-12deg) brightness(1.05)"' : ''}>` : '';
    const acts = item.href ? `<a class="btn" href="${item.href}">${item.go}</a><button class="btn ghost" data-close>再抽一颗</button>` : '<button class="btn" data-close>再抽一颗</button>';
    $('#open-body').innerHTML = `<span class="kind" style="--c:${item.c}">${item.kind}</span>${pic}<h2 id="open-title">${item.name}</h2><p>${item.text}</p>${isNew ? '<p class="new">新收藏！</p>' : item.id ? '<p class="new" style="color:#5e5e5e">这颗你已经有了</p>' : ''}<div class="acts">${acts}</div>`;
    $('#open').showModal();
    hint.textContent = st.got.length === COLLECT.length ? '全部集齐了。命运已经没有什么可以给你的了。' : '拧一下把手';
    busy = false;
  }

  function renderGrid(el) {
    el.innerHTML = COLLECT.map((i) => {
      const got = st.got.includes(i.id), cls = ['slot', i.kind === '作品' ? 'work' : '', i.gold ? 'gold' : '', got ? '' : 'locked'].join(' ');
      const inner = i.img && !i.orb ? `<img src="${i.img}" alt=""${i.gold && got ? ' style="filter:sepia(1) saturate(4) hue-rotate(-12deg)"' : ''}>` : `<span style="font-size:12px;font-weight:700;line-height:1.2">${got ? i.name : '？'}</span>`;
      const label = got ? i.name : '还没抽到';
      return got && i.href ? `<a class="${cls}" href="${i.href}" aria-label="${label}">${inner}</a>` : `<span class="${cls}" role="img" aria-label="${label}">${inner}</span>`;
    }).join('');
  }
  function shelf() { renderGrid($('#grid')); $('#shelf').showModal(); }
  $('.shelf-btn').onclick = shelf;
  document.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) e.target.closest('dialog').close(); });
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  addEventListener('resize', resize);
  resize(); loop();
})();
