// 対戦画面。盤面をなぞる・取る・点数・時間・結果。
// 今は通信なし（コンピューターが相手）。あとで通信を入れるときは、
// 「取る」を claim() の中で部屋のデータに書き、通ったら applyTake() を呼ぶ形にする。
import { solve, makeBoard, COLS } from './board.js';
import { scoreWord } from './score.js';
import { tone, SC, unlock } from './audio.js';

const C = 88, GAME_SEC = 90;   // 1試合の長さ（秒）。変えたら index.html の「1分30秒で」と 1:30 も直す
const COLORS = ['#3d8bff', '#ff5a4e', '#2fc46b', '#ffb321'];
const DARKS = ['#1f5fd0', '#c93a30', '#1f9a50', '#c98a10'];
const BAKE = ['#f6cf8b', '#f2c67c', '#f8d79a'];   // ビスケットの やき色
// コンピューターの強さ：1人が次の言葉を取るまでの秒数と、ねらう文字数
const LEVELS = {
  easy:   { wait: [26, 40], lens: [2, 2, 2, 3, 3, 3, 4] },
  normal: { wait: [15, 27], lens: [2, 2, 3, 3, 3, 3, 4, 4, 5] },
  hard:   { wait: [8, 14],  lens: [3, 3, 4, 4, 4, 5, 5, 6] },
};
const HINT = 'となりの文字を なぞって ことばを つくろう';
const $ = id => document.getElementById(id);
const stage = $('stage'), inner = $('inner'), board = $('board'), fx = $('fx'), center = $('center');
const wordEl = $('word'), msgEl = $('msg'), over = $('over'), polys = document.querySelectorAll('#line polyline');

let opt = null, dict = null, P = [], me = 0;
let KANA = [], cells = [], owner = [], scores = [], shown = [], combos = [], taken = [], hidden = [];
let activeId = -1;   // なぞっている指の番号
let path = [], active = false, locked = false, running = false, timeLeft = GAME_SEC;
let tick = 0, cpuT = 0, msgT = 0, startT = [];
let now = () => Date.now(), endAt = 0, offline = false;   // now：みんなでそろえた時計（通信ありのときはサーバーの時刻）

/* ---------- 上の帯 ---------- */
const face = p => '<svg viewBox="0 0 64 64"><use href="#c' + p + '"/></svg>';   // どうぶつの顔（絵は index.html）
function buildChips() {
  const html = p => `<div class="chip${p === me ? ' me' : ''}" data-p="${p}" style="--c:${COLORS[p]}">
    <svg class="crown" viewBox="0 0 28 20"><path d="M2 18 L1 4 L8 10 L14 1 L20 10 L27 4 L26 18 Z" fill="#ffd93b" stroke="#a36b00" stroke-width="2" stroke-linejoin="round"/></svg>
    <span class="av">${face(p)}</span><div class="nm"></div><div class="sc">0</div><div class="cb"></div></div>`;
  const half = Math.ceil(P.length / 2), ids = P.map((_, p) => p);
  $('chipsL').innerHTML = ids.slice(0, half).map(html).join('');
  $('chipsR').innerHTML = ids.slice(half).map(html).join('');
  P.forEach((pl, p) => { chip(p).querySelector('.nm').textContent = pl.name; });
}
const chip = p => document.querySelector('.chip[data-p="' + p + '"]');
// 試合のとちゅうで名前がわかったとき（友だちと対戦）
export function setPlayerName(p, name, mark) {
  if (!P[p] || P[p].name === name) return;
  P[p].name = name; P[p].mark = mark;
  const c = chip(p); if (c) c.querySelector('.nm').textContent = name;
}
function refreshLead() {
  const top = Math.max(...scores);
  P.forEach((_, p) => chip(p).classList.toggle('lead', top > 0 && scores[p] === top));
}
function countUp(p) {
  const el = chip(p).querySelector('.sc');
  const step = () => {
    if (shown[p] === scores[p]) return;
    shown[p] += Math.max(1, Math.ceil((scores[p] - shown[p]) / 5));
    el.textContent = shown[p];
    setTimeout(step, 40);
  };
  step();
  const c = chip(p);
  c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 260 });
  c.classList.add('happy'); clearTimeout(c._h); c._h = setTimeout(() => c.classList.remove('happy'), 1100);   // 点が入ると にっこり
}
function showCombo(p) {
  const c = combos[p];
  chip(p).querySelector('.cb').textContent = c.n >= 1 ? `${c.len}文字れんさ${c.n}` : '';
}
function setMsg(text, cls, ms) {
  clearTimeout(msgT);
  msgEl.className = cls || '';
  if (typeof text === 'string') msgEl.textContent = text; else { msgEl.textContent = ''; msgEl.append(...text); }
  if (!active) center.dataset.mode = 'msg';
  if (ms) msgT = setTimeout(() => setMsg(HINT), ms);
}
const el = (tag, text, style) => { const e = document.createElement(tag); e.textContent = text; if (style) e.style.cssText = style; return e; };

/* ---------- 盤面 ---------- */
function buildBoard() {
  board.innerHTML = '';
  cells = KANA.map((k, i) => {
    const c = document.createElement('div');
    c.className = 'cell'; c.dataset.i = i;
    const t = c.appendChild(el('div', k)); t.className = 't';
    // ビスケットらしく、少しずつ かたむきと やき色を変える（見た目だけ）
    t.style.setProperty('--r', ((Math.random() - .5) * 5).toFixed(1) + 'deg');
    t.style.setProperty('--bk', BAKE[Math.floor(Math.random() * BAKE.length)]);
    board.appendChild(c);
    return c;
  });
}
const cx = i => (i % COLS) * C + C / 2, cy = i => Math.floor(i / COLS) * C + C / 2;
const adjacent = (a, b) => Math.max(Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS)), Math.abs(a % COLS - b % COLS)) === 1;
const scaleNow = () => stage.getBoundingClientRect().width / 1180;
function cellAt(x, y) {
  const e = document.elementFromPoint(x, y);
  const c = e && e.closest ? e.closest('.cell') : null;
  if (!c || c.parentNode !== board) return null;
  const i = +c.dataset.i;
  if (owner[i] >= 0) return null;
  const r = c.getBoundingClientRect();
  // マスのまん中に近いときだけひろう（ななめになぞるとき、となりをまちがえてひろわないように）
  if (Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) > r.width * .42) return null;
  return i;
}
function renderPath() {
  cells.forEach((c, i) => c.classList.toggle('on', path.includes(i)));
  const pts = path.map(i => cx(i) + ',' + (cy(i) - 8)).join(' ');
  polys.forEach(l => l.setAttribute('points', pts));
  if (path.length) {
    center.dataset.mode = 'word';
    const n = path.length;
    wordEl.style.fontSize = Math.min(42, Math.floor(250 / n)) + 'px';
    wordEl.textContent = '';
    path.forEach(i => wordEl.appendChild(el('i', KANA[i])));
    if (n >= 2) wordEl.appendChild(el('span', n + '文字')).className = 'n';
  } else center.dataset.mode = 'msg';
}
board.addEventListener('pointerdown', e => {
  unlock();
  if (!running || locked || offline) return;
  // なぞっているとちゅうで、ほかの指や手のひらがさわっても、なぞりを切らない（iPad）
  if (active && e.pointerId !== activeId) {
    if (!e.isPrimary) return;
    active = false; path = []; renderPath();   // 前の指の「はなした」がとどかなかったとき
  }
  const i = cellAt(e.clientX, e.clientY);
  if (i == null) return;
  active = true; activeId = e.pointerId; path = [i];
  try { board.setPointerCapture(e.pointerId); } catch (_) {}
  tone(SC[0], .1); renderPath(); e.preventDefault();
});
board.addEventListener('pointermove', e => {
  if (!active || e.pointerId !== activeId) return;
  const i = cellAt(e.clientX, e.clientY);
  if (i == null) return;
  const last = path[path.length - 1];
  if (i === last) return;
  if (path.length >= 2 && i === path[path.length - 2]) path.pop();          // 1つもどると取り消し
  else if (!path.includes(i) && adjacent(last, i)) path.push(i);
  else return;
  tone(SC[Math.min(path.length - 1, SC.length - 1)], .1);
  renderPath();
});
function release(e) {
  if (!active || (e && e.pointerId !== activeId)) return;
  active = false;
  const pa = path.slice(), w = pa.map(i => KANA[i]).join('');
  path = []; renderPath();
  if (pa.length < 2) { setMsg(HINT); return; }
  if (dict.words.has(w)) claim(me, pa, w); else miss(pa, w);
}
board.addEventListener('pointerup', release);
board.addEventListener('pointercancel', release);

function miss(pa, w) {
  pa.forEach(i => { cells[i].classList.add('bad'); setTimeout(() => cells[i].classList.remove('bad'), 340); });
  tone(160, .28, 'sawtooth', .1);
  setMsg([el('b', w), 'は 辞書にないよ'], 'ng', 1400);
  locked = true; board.classList.add('locked');
  setTimeout(() => { locked = false; board.classList.remove('locked'); }, 1000);
}

/* ---------- 取る ---------- */
// 取ろうとする。同じ文字を先に取られていたら失敗。（通信を入れるときは、ここが「早い者勝ちの書きこみ」になる）
function lost() { tone(160, .25, 'sawtooth', .1); setMsg('とられた！', 'ng', 1200); }
function claim(p, pa, w) {
  if (!running || pa.some(i => owner[i] >= 0)) { if (p === me) lost(); return false; }
  if (opt.net) {
    // 通信あり：部屋のデータに早い者勝ちで書く。通ったら、部屋のデータから remoteTake() が呼ばれる
    opt.net.claim(pa, w).then(ok => { if (!ok && running) lost(); }, () => { if (running) lost(); });
    return true;
  }
  applyTake(p, pa, w);
  return true;
}
// 通信で「だれかが取った」と知らせが来たとき。始まる前に来た分（入り直し）は、動きなしで今の形にする
export function remoteTake(p, pa, w) { applyTake(p, pa, w, !running); }
// 電波が切れている間は、なぞれないようにする
export function setOffline(v) {
  offline = v; board.classList.toggle('offline', v);
  if (v) { active = false; path = []; if (cells.length) renderPath(); setMsg('つなぎなおし中…', 'ng'); } else if (running) setMsg(HINT);
}
// 取れたことを画面に出す（全員の画面で同じ順に呼ぶ）
function applyTake(p, pa, w, quiet) {
  if (pa.some(i => owner[i] >= 0)) return;                 // 同じ知らせが2回来ても、2回は数えない
  const col = COLORS[p], len = pa.length;
  const r = scoreWord(combos[p], len), gain = r.pts;
  combos[p] = r.combo; taken[p].push(w); showCombo(p);
  if (quiet) {
    pa.forEach(i => { owner[i] = p; cells[i].classList.add('hole'); cells[i].firstChild.style.setProperty('--c', col); });
    scores[p] += gain; shown[p] = scores[p]; chip(p).querySelector('.sc').textContent = scores[p]; refreshLead();
    return;
  }
  pa.forEach((i, k) => { owner[i] = p; setTimeout(() => burst(i, col), k * 55); });
  if (p !== me && path.some(i => pa.includes(i))) {      // なぞっている文字を取られた
    active = false; path = []; renderPath();
    tone(160, .25, 'sawtooth', .1);
  }
  const mx = pa.reduce((s, i) => s + cx(i), 0) / len, my = pa.reduce((s, i) => s + cy(i), 0) / len;
  setTimeout(() => fly(p, gain, mx, my), len * 55 + 80);

  if (p === me) {
    [0, 2, 4, 5].slice(0, Math.min(4, len)).forEach((s, k) => tone(SC[s + Math.min(len - 2, 4)], .16, 'triangle', .17, k * .07));
    setMsg([el('b', w), '＋' + gain + '点'], 'ev', 1800);
    if (r.n >= 2) {
      banner('れんさ ' + r.n + '！', '×' + r.mult);
      [5, 7, 9].forEach((s, k) => tone(SC[s], .2, 'square', .07, .28 + k * .08));
      shake(r.n >= 3 ? 12 : 7);
    } else if (len >= 5) { banner(len + '文字！', 'すごい'); shake(9); }
    else setTimeout(() => paku(mx, my), len * 55);
  } else {
    tone(330, .09, 'square', .05);
    setMsg([el('span', P[p].name, 'color:' + DARKS[p]), 'が', el('b', w), 'をとった' + (r.n >= 2 ? '（れんさ' + r.n + '）' : '')], 'ev', 1800);
  }
  if (running && !solve(current(), dict.trie).size) setTimeout(finish, 900);
}
function burst(i, col) {
  const c = cells[i], t = c.firstChild;
  c.classList.remove('on');
  const ring = '0 0 0 5px ' + col;   // 取った人の色の わ
  t.animate([
    { transform: 'scale(1)', boxShadow: ring },
    { transform: 'scale(1.2) rotate(-8deg)', boxShadow: ring, offset: .4 },
    { transform: 'scale(0) rotate(40deg)', boxShadow: ring, opacity: 0 },
  ], { duration: 330, easing: 'ease-in' });
  // 画面がかくれていてもアニメの終わりを待たずに進むよう、時間で切りかえる
  setTimeout(() => { c.classList.add('hole'); t.style.setProperty('--c', col); }, 330);
  for (let k = 0; k < 7; k++) {
    const d = document.createElement('div');
    d.className = 'pt'; d.style.left = cx(i) + 'px'; d.style.top = cy(i) + 'px';
    d.style.background = k % 3 ? (k % 2 ? '#e0aa5c' : '#c98f45') : col;   // ビスケットのくず＋取った人の色
    const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * 70;
    fx.appendChild(d);
    d.animate([{ transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r + 30}px) scale(.2) rotate(${Math.random() * 360}deg)`, opacity: 0 }],
      { duration: 650, easing: 'cubic-bezier(.15,.8,.3,1)', fill: 'forwards' });
    setTimeout(() => d.remove(), 650);
  }
}
function fly(p, gain, mx, my) {
  const sc = scaleNow(), s = stage.getBoundingClientRect(), b = board.getBoundingClientRect();
  const tr = chip(p).querySelector('.sc').getBoundingClientRect();
  const x0 = (b.left - s.left) / sc + mx, y0 = (b.top - s.top) / sc + my;
  const x1 = (tr.left + tr.width / 2 - s.left) / sc, y1 = (tr.top + tr.height / 2 - s.top) / sc;
  const f = el('div', '+' + gain);
  f.className = 'fly'; f.style.setProperty('--c', COLORS[p]);
  f.style.left = x0 + 'px'; f.style.top = y0 + 'px';
  inner.appendChild(f);
  f.animate([{ transform: 'translate(-50%,-50%) scale(.4)' },
    { transform: 'translate(-50%,-90%) scale(1.5)', offset: .3 },
    { transform: `translate(calc(-50% + ${x1 - x0}px),calc(-50% + ${y1 - y0}px)) scale(.6)` }],
    { duration: 680, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'forwards' });
  setTimeout(() => { f.remove(); scores[p] += gain; countUp(p); refreshLead(); }, 680);
}
// 自分が取ったときの「ぱくっ！」
function paku(x, y) {
  const d = el('div', 'ぱくっ！'); d.className = 'paku';
  d.style.left = Math.min(Math.max(x, 90), 966) + 'px'; d.style.top = Math.max(y - 46, 30) + 'px';
  fx.appendChild(d);
  d.animate([{ transform: 'translate(-50%,-30%) scale(.5)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.15)', opacity: 1, offset: .2 },
    { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: .7 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 0 }],
    { duration: 800, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => d.remove(), 800);
}
function banner(big, small) {
  const d = el('div', big);
  d.appendChild(el('small', small));
  $('banner').textContent = ''; $('banner').appendChild(d);
  d.animate([{ transform: 'scale(.3) rotate(-8deg)', opacity: 0 }, { transform: 'scale(1.15) rotate(-4deg)', opacity: 1, offset: .25 },
    { transform: 'scale(1) rotate(-4deg)', opacity: 1, offset: .75 }, { transform: 'scale(1.3) translateY(-40px) rotate(-4deg)', opacity: 0 }],
    { duration: 1000, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => d.remove(), 1000);
}
function shake(a) {
  inner.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${a}px,${-a / 2}px)` }, { transform: `translate(${-a}px,${a / 2}px)` },
    { transform: `translate(${a / 2}px,${a / 3}px)` }, { transform: 'translate(0,0)' }], { duration: 300 });
}

/* ---------- コンピューター ---------- */
const current = () => KANA.map((k, i) => owner[i] >= 0 ? null : k);
function cpuTurn() {
  if (!running) return;
  const cpus = P.map((pl, p) => pl.cpu ? p : -1).filter(p => p >= 0), lv = LEVELS[opt.level] || LEVELS.normal;
  if (!cpus.length) return;
  // コンピューターは「きほんの言葉」だけを取る
  const cands = [...solve(current(), dict.trie).entries()].filter(e => dict.basic.has(e[0]));
  if (cands.length) {
    const want = lv.lens[Math.floor(Math.random() * lv.lens.length)];
    const same = cands.filter(e => e[0].length === want), pool = same.length ? same : cands;
    const [w, pa] = pool[Math.floor(Math.random() * pool.length)];
    claim(cpus[Math.floor(Math.random() * cpus.length)], pa, w);
  }
  cpuT = setTimeout(cpuTurn, (lv.wait[0] + Math.random() * (lv.wait[1] - lv.wait[0])) * 1000 / cpus.length);
}

/* ---------- はじまりと終わり ---------- */
function showTime() {
  $('tnum').textContent = Math.floor(timeLeft / 60) + ':' + String(timeLeft % 60).padStart(2, '0');
  $('tfill').style.width = (timeLeft / GAME_SEC * 100) + '%';
  const d = timeLeft <= 10;
  $('tnum').classList.toggle('danger', d); $('tfill').classList.toggle('danger', d);
}
function clearTimers() {
  clearInterval(tick); clearTimeout(cpuT); clearTimeout(msgT);
  startT.forEach(clearTimeout); startT = [];
}
// opts：{ dict, players:[{name, mark, cpu}], me, level, seed, onExit }
// 通信ありのときは、さらに { startAt, now, net:{ claim(道, 言葉), isHost(), again() } }
export function startGame(opts) {
  opt = opts; dict = opts.dict; P = opts.players; me = opts.me || 0;
  clearTimers();
  stage.style.setProperty('--me', COLORS[me]); stage.style.setProperty('--meD', DARKS[me]);
  const seed = opts.seed != null ? opts.seed : (Math.random() * 2 ** 31) | 0;
  KANA = makeBoard(seed, { weights: dict.weights, plantWords: dict.plantWords }).board;
  hidden = [...solve(KANA, dict.trie).keys()].sort((a, b) => b.length - a.length);
  owner = KANA.map(() => -1);
  scores = P.map(() => 0); shown = P.map(() => 0); combos = P.map(() => ({ len: 0, n: 0 })); taken = P.map(() => []);
  path = []; active = false; locked = false; running = false; timeLeft = GAME_SEC;
  board.classList.remove('locked'); $('menu').classList.remove('show');
  buildChips(); buildBoard(); renderPath(); showTime(); refreshLead(); setMsg('');
  board.style.visibility = 'hidden';
  over.className = 'show'; over.textContent = '';
  const count = over.appendChild(el('div', '')); count.id = 'count';
  now = opts.now || (() => Date.now());
  const startAt = opts.startAt != null ? opts.startAt : now() + 3400;
  endAt = startAt + GAME_SEC * 1000;
  const until = startAt - now();                           // 始まりまでの時間（とちゅうから入り直したときは 0 より小さい）
  ['3', '2', '1', 'スタート！'].forEach((s, k) => {
    const d = until - 3400 + k * 750;
    if (d < -300) return;
    startT.push(setTimeout(() => {
    count.textContent = s; count.style.fontSize = k === 3 ? '150px' : '';
    count.animate([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'ease-out' });
    tone(k === 3 ? 1047 : 523, k === 3 ? .4 : .15, 'square', .08);
    }, Math.max(0, d)));
  });
  startT.push(setTimeout(() => {
    over.className = ''; board.style.visibility = '';
    // タイルが上からふってくる。アニメが止まっていても文字が見えるよう、時間で1つずつ出す
    cells.forEach((c, i) => {
      const t = c.firstChild; t.style.visibility = 'hidden';
      startT.push(setTimeout(() => {
        t.style.visibility = '';
        t.animate([{ transform: 'translateY(-60px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.3,1.5,.5,1)' });
      }, Math.floor(i / COLS) * 45 + (i % COLS) * 14));
    });
    running = true; setMsg(offline ? 'つなぎなおし中…' : HINT, offline ? 'ng' : '');
    tick = setInterval(clock, 250); clock();
    if (P.some(pl => pl.cpu)) cpuT = setTimeout(cpuTurn, 4000);
  }, Math.max(0, until)));
}
// のこり時間は「終わりの時刻 − 今」で出す（端末ごとにずれないように）
function clock() {
  const left = Math.max(0, Math.ceil((endAt - now()) / 1000));
  if (left === timeLeft) return;
  timeLeft = left; showTime();
  if (timeLeft <= 10 && timeLeft > 0) tone(880, .07, 'square', .06);
  if (timeLeft <= 0) finish();
}
export function stopGame() {
  running = false; active = false; path = [];
  clearTimers(); over.className = '';
}
function finish() {
  if (!running) return;
  running = false; clearTimers();
  active = false; path = []; renderPath();
  $('menu').classList.remove('show');
  over.className = 'show'; over.textContent = '';
  const c = over.appendChild(el('div', 'そこまで！')); c.id = 'count'; c.style.fontSize = '170px';
  [1047, 784, 523].forEach((f, k) => tone(f, .25, 'square', .08, k * .18));
  startT.push(setTimeout(showResult, 1500));
}
// 結果が出ているときだけ、作り直す（部屋を作った人がかわったとき）
export function refreshResult() { if (over.className === 'show' && over.querySelector('.res')) showResult(); }
function showResult() {
  const order = P.map((_, p) => p).sort((a, b) => scores[b] - scores[a]);
  const mine = taken[me], longest = mine.slice().sort((a, b) => b.length - a.length)[0];
  const res = el('div', ''); res.className = 'res';
  res.appendChild(el('h2', 'けっか'));
  order.forEach((p, r) => {
    const row = el('div', ''); row.className = 'row' + (p === me ? ' me' : '');
    row.appendChild(el('span', String(scores[p] === scores[order[0]] ? 1 : r + 1))).className = 'rk';
    const av = row.appendChild(el('span', '', 'background:' + COLORS[p])); av.className = 'av'; av.innerHTML = face(p);
    row.appendChild(el('span', P[p].name));
    row.appendChild(el('span', scores[p] + '点', 'margin-left:auto')).className = 'sc';
    res.appendChild(row);
  });
  const p1 = el('p', P[me].name + 'が作ったことば：' + (mine.length ? mine.join('・') : 'まだ ことばが ないよ'));
  if (longest) { p1.appendChild(document.createElement('br')); p1.append('いちばん長いことば：', el('b', longest), '（' + longest.length + '文字）'); }
  res.appendChild(p1);
  res.appendChild(el('p', 'この盤面にかくれていた長いことば：' + hidden.slice(0, 6).join('・') + '（ぜんぶで ' + hidden.length + '語）'));
  const btns = el('div', ''); btns.className = 'btns';
  const again = el('button', 'もう1回'), back = el('button', opt.net ? '部屋を出る' : 'タイトルへ'); back.className = 'sub';
  again.onclick = () => (opt.net ? opt.net.again() : startGame(opt));
  back.onclick = () => { stopGame(); opt.onExit(); };
  // 通信ありのとき、「もう1回」は部屋を作った人だけがおせる（全員が部屋にもどる）
  if (opt.net && !opt.net.isHost()) res.appendChild(el('p', '部屋を作った人が「もう1回」を おすのを まってね', 'text-align:center;font-weight:700'));
  else btns.append(again);
  btns.append(back); res.appendChild(btns);
  over.textContent = ''; over.appendChild(res);
}

// たしかめ用（画面には出ない）
window.__dev = {
  finish, claim, words: () => solve(current(), dict.trie),
  get kana() { return KANA; }, get hidden() { return hidden; },
  get s() { return { scores, combos, owner, timeLeft, running, me }; },
  set time(v) { endAt = now() + v * 1000; },
};
