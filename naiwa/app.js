const $ = (s) => document.querySelector(s);
const LETTERS = [['A', 'W'], ['X', 'M'], ['L', 'C'], ['S', 'B']];
const WEIGHTS = [2, 1, -1, -2];
const MUT_ORDER = [1, 3, 2, 0]; // |s| 并列时：畸变、情绪、社交、能级
const DNA = '无论你变异成何种形态，你的底层 DNA 里依然流淌着【奶蛙】的血。';

function score(answers) {
  const s = [0, 0, 0, 0];
  answers.forEach((a, i) => { s[QUESTIONS[i].d] += WEIGHTS[a]; });
  const letters = s.map((v, d) => {
    const sign = v || WEIGHTS[answers[QUESTIONS.findIndex((q) => q.d === d)]];
    return LETTERS[d][sign > 0 ? 0 : 1];
  });
  let m = MUT_ORDER[0];
  for (const d of MUT_ORDER) if (Math.abs(s[d]) < Math.abs(s[m])) m = d;
  let mut = null;
  if (Math.abs(s[m]) <= 1) {
    const from = letters[m];
    const to = LETTERS[m][from === LETTERS[m][0] ? 1 : 0];
    mut = {
      code: letters.map((l, d) => (d === m ? to : l)).join(''),
      key: from + to,
      rate: Math.round((8 - Math.abs(s[m])) / 16 * 100),
    };
  }
  const pct = (v) => Math.round(v / 16 * 100);
  return {
    code: letters.join(''), mut,
    bars: [['轮椅度', pct(8 - s[0])], ['含糖量', pct(s[1] + 8)], ['显眼度', pct(s[2] + 8)], ['反骨值', pct(8 - s[3])]],
  };
}

const SITE = 'https://kyzzz22.github.io/naiwa/';
const WECHAT = /MicroMessenger/i.test(navigator.userAgent);
const pic = (c, cls = '', big = cls === 'hero') => `<img class="${cls}" src="img/${ROLES[c].img}${big ? '' : '-s'}.webp" alt="${ROLES[c].name}">`;
// 最近一次结果存在本机，刷新或回到首页后还能找回
const store = {
  get() { try { const a = JSON.parse(localStorage.getItem('naiwa-last')); return Array.isArray(a) && a.length === QUESTIONS.length && a.every((k) => k >= 0 && k < 4) ? score(a) : null; } catch { return null; } },
  set(a) { try { localStorage.setItem('naiwa-last', JSON.stringify(a)); } catch { /* 无痕模式下不保存 */ } },
};
let order = [], answers = [], cur = 0, locked = false;

function show(id) {
  for (const s of ['home', 'quiz', 'result']) $('#' + s).hidden = s !== id;
  document.body.classList.toggle('quizzing', id === 'quiz');
  if (id !== 'quiz') setMilk(0);
  scrollTo(0, 0);
}
function setMilk(p) {
  $('#milk').style.height = p * 100 + '%';
  $('#milk').classList.toggle('on', p > 0);
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function start() {
  history.replaceState(null, '', location.pathname);
  answers = []; cur = 0;
  order = QUESTIONS.map(() => shuffle([0, 1, 2, 3]));
  show('quiz'); ask();
}
function ask() {
  locked = false;
  const q = QUESTIONS[cur];
  $('#count').textContent = `${cur + 1} / ${QUESTIONS.length}`;
  $('#back').textContent = cur ? '上一题' : '退出';
  $('#qtext').textContent = q.q;
  $('#opts').innerHTML = order[cur].map((k) => `<button class="opt" data-k="${k}" aria-pressed="${answers[cur] === k}">${q.o[k]}</button>`).join('');
  $('#buddy').src = `img/${ROLES[codes[cur * 5 % 16]].img}-s.webp`;
  setMilk((cur + 1) / QUESTIONS.length * 0.88);
  $('#qtext').focus({ preventScroll: true });
  scrollTo(0, 0);
}
function pick(k) {
  if (locked) return;
  locked = true;
  answers[cur] = k;
  document.querySelectorAll('.opt').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.k === k));
  setTimeout(() => {
    if ($('#quiz').hidden) return;
    if (++cur < QUESTIONS.length) ask(); else { store.set(answers); finish(score(answers)); }
  }, 260);
}

function finish(r, shared) {
  const me = ROLES[r.code], to = ROLES[me.to];
  history.replaceState(null, '', '#' + r.code);
  const facts = r.bars ? `<h2>奶家成分表</h2><dl class="facts">${r.bars.map(([n, v]) =>
    `<div><dt>${n}</dt><dd class="bar"><i style="width:${v}%"></i></dd><dd class="num">${v}%</dd></div>`).join('')}</dl>` : '';
  const mut = !r.bars ? '' : r.mut
    ? `<div class="panel mut">${pic(r.mut.code)}<div><h3>基因突变率 ${r.mut.rate}%，体内潜伏着一只${ROLES[r.mut.code].name}</h3><p>${MUTATIONS[r.mut.key].replace('{r}', ROLES[r.mut.code].name)}</p></div></div>`
    : '<div class="panel mut pure"><div><h3>基因纯度过高</h3><p>你体内没有第二个声音，收容所建议你偶尔怀疑一下自己。</p></div></div>';
  $('#result').innerHTML = `
    ${shared ? '<p class="note">这是别人的鉴定结果，你的还没出来。</p>' : ''}
    <div class="carton">
      <div class="front"><p class="code">${r.code}</p><div class="pic">${pic(r.code, '', true)}</div><h1 tabindex="-1">${me.name}</h1><p class="tag">${me.tag}</p></div>
      <div class="side"><p class="say">${me.text}</p><h2 class="sub">这几条，你中了几个</h2><ul class="signs">${me.signs.map((x) => `<li>${x}</li>`).join('')}</ul>${facts}</div>
    </div>
    <p class="home">${me.home}</p>
    <div class="more">${mut}
      <div class="panel${mut ? '' : ' wide'}">${pic(me.to)}<div><h3>${me.tree ? '族谱宿命' : '反码宿命'}：${to.name}</h3><p>${me.fate}</p></div></div>
    </div>
    <p class="dna">${DNA}</p>
    <div class="acts">${shared ? '<button class="btn big main" data-act="start">我也要鉴定</button>'
      : '<button class="btn main" data-act="image">生成分享图</button><button class="btn white" data-act="copy">复制结果链接</button><button class="btn white" data-act="start">重新鉴定</button>'}
      <button class="btn white" data-act="family">查看全部奶家人</button></div>
    <div class="stick">${shared ? '<button class="btn" data-act="start">我也要鉴定</button>' : '<button class="btn" data-act="image">生成分享图</button>'}</div>`;
  $('#result').onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    ({ start, family: openFamily, image: () => shareImage(r), copy: () => copyLink(b) })[b.dataset.act]();
  };
  show('result');
  $('#result h1').focus({ preventScroll: true });
}
function home() { $('#last').hidden = !store.get(); history.replaceState(null, '', location.pathname); show('home'); $('#home h1').focus({ preventScroll: true }); }

async function copyLink(b) {
  const old = '复制结果链接';
  try { await navigator.clipboard.writeText(location.href); b.textContent = '已复制'; setTimeout(() => { b.textContent = old; }, 1600); }
  catch { openDlg(`<h2 id="dlgt">手动复制链接</h2><p style="word-break:break-all;user-select:all">${location.href}</p>`); }
}

function openDlg(html) {
  $('#dlgbody').innerHTML = html + '<div class="acts"><button class="btn white" id="dlgx">关闭</button></div>';
  $('#dlgx').onclick = () => $('#dlg').close();
  $('#dlgbody .acts').prepend(...document.querySelectorAll('#dlgbody [data-lead]'));
  if (!$('#dlg').open) { $('#dlg').showModal(); history.pushState({ dlg: 1 }, ''); }
  $('#dlg').scrollTop = 0;
}
const shelves = () => [0, 4, 8, 12].map((i) => `<div class="shelf">${codes.slice(i, i + 4).map((c) => `<button data-c="${c}">${pic(c)}</button>`).join('')}</div>`).join('');
function openFamily() {
  openDlg(`<h2 id="dlgt" class="famt">全部奶家人</h2><div class="fridge">${shelves()}</div>`);
  $('#dlgbody .fridge').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) openRole(b.dataset.c, true); };
}
function openRole(c, fromFamily) {
  const r = ROLES[c];
  openDlg(`${fromFamily ? '<button class="btn" data-lead id="tofam">返回图鉴</button>' : ''}${pic(c, 'hero')}<p class="code">${c}</p><h2 id="dlgt">${r.name}</h2><p class="tag">${r.tag}</p><p>${r.text}</p><p class="rhome">${r.home}</p>`);
  if (fromFamily) $('#tofam').onclick = openFamily;
}

const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
async function drawShare(r) {
  const me = ROLES[r.code], W = 1080, H = 1920;
  const [im, qr] = await Promise.all([load(`img/${me.img}.webp`), load('img/qr.png'), document.fonts.load('80px Kuaile', me.name + me.tag)]);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const F = getComputedStyle(document.documentElement), head = F.getPropertyValue('--head'), body = F.getPropertyValue('--body');
  const deep = '#10246e', blue = '#1c47c8';
  const t = (s, x, y, size, color, o = {}) => { g.font = `${o.w || 400} ${size}px ${o.b ? body : head}`; g.fillStyle = color; g.textAlign = o.a || 'left'; g.fillText(s, x, y); };
  g.fillStyle = blue; g.fillRect(0, 0, W, H);
  t('奶蛙大学入学物种鉴定', W / 2, 92, 52, '#ffd84a', { a: 'center' });
  // 牛奶盒
  g.fillStyle = '#ffd84a'; g.beginPath();
  [[180, 130], [900, 130], [900, 170], [1000, 240], [1000, 900], [80, 900], [80, 240], [180, 170]].forEach(([x, y]) => g.lineTo(x, y)); g.fill();
  t(r.code, W / 2, 210, 48, deep, { a: 'center' });
  const k = Math.min(640 / im.width, 430 / im.height), iw = im.width * k, ih = im.height * k;
  g.drawImage(im, (W - iw) / 2, 240 + (430 - ih) / 2, iw, ih);
  t(me.name, W / 2, 798, 120, deep, { a: 'center' });
  t(me.tag, W / 2, 862, 42, deep, { a: 'center' });
  g.fillStyle = '#fff'; g.fillRect(80, 900, 920, 730);
  r.bars.forEach(([n, v], i) => {
    const y = 965 + i * 62;
    t(n, 130, y, 34, deep, { b: 1, w: 600 });
    g.fillStyle = '#dfe8fd'; g.fillRect(270, y - 26, 560, 28);
    g.fillStyle = blue; g.fillRect(270, y - 26, 560 * v / 100, 28);
    t(v + '%', 950, y, 34, deep, { a: 'right', b: 1, w: 700 });
  });
  g.fillStyle = deep; g.fillRect(130, 1182, 820, 8);
  const bad = '，。；：、！？”』】';
  const para = (text, y, w) => {
    g.font = `${w} 33px ${body}`;
    let line = '';
    for (const ch of text) {
      if (g.measureText(line + ch).width > 820 && !bad.includes(ch)) { t(line, 130, y, 33, deep, { b: 1, w }); line = ch; y += 50; } else line += ch;
    }
    t(line, 130, y, 33, deep, { b: 1, w });
    return y;
  };
  para(me.home, para(me.text, 1244, 400) + 72, 700);
  g.drawImage(qr, 80, 1664, 200, 200);
  t('扫码测测', 316, 1732, 56, '#ffd84a');
  t('你是哪一位奶家人', 316, 1802, 56, '#ffd84a');
  t(SITE.slice(8), 318, 1854, 28, '#fff', { b: 1 });
  t('角色模型：sheepbooy，CC BY-NC 4.0', W - 80, 1902, 20, '#c9d6f5', { a: 'right', b: 1 });
  return cv;
}
let lastShareUrl = null;
async function shareImage(r) {
  const btns = document.querySelectorAll('[data-act=image]');
  btns.forEach((b) => { b.textContent = '正在生成'; b.disabled = true; });
  try {
    const cv = await drawShare(r), name = `naiwa-${r.code}.png`, touch = matchMedia('(pointer:coarse)').matches;
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
    const file = new File([blob], name, { type: 'image/png' });
    const canShare = !WECHAT && touch && navigator.canShare && navigator.canShare({ files: [file] });
    if (lastShareUrl) { URL.revokeObjectURL(lastShareUrl); lastShareUrl = null; }
    const dlUrl = (!canShare && !WECHAT) ? (lastShareUrl = URL.createObjectURL(blob)) : '';
    const act = canShare ? '<button class="btn" data-lead id="send">发给朋友</button>'
      : WECHAT ? '' : `<a class="btn" data-lead download="${name}" href="${dlUrl}">保存图片</a>`;
    // 微信里只有 data 地址的图片能长按保存
    openDlg(`<h2 id="dlgt" style="font-size:26px;text-align:center;margin-bottom:10px">${touch ? '长按图片保存' : '你的鉴定结果图'}</h2><img class="share" src="${cv.toDataURL('image/png')}" alt="${ROLES[r.code].name}的鉴定结果图">${act}`);
    if (canShare) $('#send').onclick = () => navigator.share({ files: [file] }).catch(() => {});
  } catch {
    openDlg('<h2 id="dlgt">图片没有生成</h2><p>角色图没加载出来。检查网络后再点一次“生成分享图”，或者直接截图。</p>');
  }
  btns.forEach((b) => { b.textContent = '生成分享图'; b.disabled = false; });
}

const codes = Object.keys(ROLES);
$('#fridge').innerHTML = shelves();
$('#fridge').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) openRole(b.dataset.c); };
$('#start').onclick = start;
$('#last').onclick = () => finish(store.get());
// 弹窗打开时，手机返回键只关弹窗，不离开页面
$('#dlg').addEventListener('close', () => { if (history.state && history.state.dlg) history.back(); });
addEventListener('popstate', () => { if ($('#dlg').open) $('#dlg').close(); });
$('#back').onclick = () => { if (locked) return; if (cur) { cur--; ask(); } else home(); };
$('#opts').onclick = (e) => { const b = e.target.closest('.opt'); if (b) pick(+b.dataset.k); };
$('#dlg').onclick = (e) => { if (e.target === $('#dlg')) $('#dlg').close(); };
addEventListener('keydown', (e) => {
  if (!$('#quiz').hidden && /^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) pick(order[cur][e.key - 1]);
});
function fromHash() {
  const c = location.hash.slice(1).toUpperCase(), mine = store.get();
  if (!Object.hasOwn(ROLES, c)) return;
  if (mine && mine.code === c) finish(mine); else finish({ code: c }, true);
}
addEventListener('hashchange', fromHash);
$('#last').hidden = !store.get();
fromHash();
