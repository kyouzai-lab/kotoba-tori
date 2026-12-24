// 画面の切りかえ・タイトルの設定・友だちと対戦の部屋。
import { loadDict } from './dict.js';
import { startGame, stopGame, remoteTake, setOffline, refreshResult } from './game.js';
import { initNet, toList } from './net.js';
import { tone, unlock, isMuted, setMuted } from './audio.js';

const $ = id => document.getElementById(id);
const stage = $('stage');
const COLORS = ['#3d8bff', '#ff5a4e', '#2fc46b', '#ffb321'];
const CPUS = [{ name: 'ねこ', mark: 'ね', cpu: true }, { name: 'うさぎ', mark: 'う', cpu: true }, { name: 'ペンギン', mark: 'ペ', cpu: true }];
const store = {
  get(k, d) { try { return localStorage.getItem('kt_' + k) || d; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('kt_' + k, v); } catch (_) {} },
};
let dict = null;
const setup = { rivals: store.get('rivals', '3'), level: store.get('level', 'normal') };

// 1180×820 の画面を、端末の大きさに合わせてのびちぢみさせる
function fit() {
  const s = Math.min(innerWidth / 1180, innerHeight / 820);
  stage.style.transform = 'scale(' + s + ')';
  stage.style.left = Math.max(0, (innerWidth - 1180 * s) / 2) + 'px';
  stage.style.top = Math.max(0, (innerHeight - 820 * s) / 2) + 'px';
}
addEventListener('resize', fit); fit();

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('show', s.id === id));
}
const showing = id => $(id).classList.contains('show');
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { unlock(); tone(660, .08); show(b.dataset.go); }));

// えらぶボタン（あいての人数・つよさ）
document.querySelectorAll('.seg').forEach(seg => {
  const key = seg.dataset.seg;
  const paint = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('cur', b.dataset.v === setup[key]));
  seg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { setup[key] = b.dataset.v; store.set(key, b.dataset.v); tone(660, .08); paint(); }));
  paint();
});

// 音の入・切
function paintMute() { document.querySelectorAll('.muteBtn').forEach(b => { b.textContent = isMuted() ? '音：切' : '音：入'; }); }
document.querySelectorAll('.muteBtn').forEach(b => b.addEventListener('click', () => { setMuted(!isMuted()); paintMute(); tone(660, .08); }));
paintMute();

// 名前
$('name').value = store.get('name', '');
$('name').addEventListener('change', () => store.set('name', $('name').value.trim()));
function myName(fallback) { const n = $('name').value.trim(); store.set('name', n); return n || fallback; }
const mark = name => [...name][0];

/* ---------- コンピューターと対戦 ---------- */
$('startBtn').addEventListener('click', () => {
  unlock();
  const name = myName('あなた');
  const players = [{ name, mark: mark(name) }].concat(CPUS.slice(0, +setup.rivals));
  show('s-battle');
  startGame({ dict, players, me: 0, level: setup.level, onExit: () => show('s-title') });
});

/* ---------- 友だちと対戦 ---------- */
let net = null, inRoom = false, roomNow = null, playRound = null, applied = 0, seatIdx = {}, wasHost = false;
const JOIN_MSG = { none: 'その番号の部屋は 見つからないよ', full: 'この部屋は いっぱいだよ', playing: '今の試合が 終わるまで まってね' };
const joinMsg = t => { $('joinMsg').textContent = t; };

$('friendBtn').addEventListener('click', async () => {
  unlock(); tone(660, .08);
  show('s-join');
  try { $('codeIn').value = sessionStorage.getItem('kt_code') || ''; } catch (_) {}
  if (!net) {
    joinMsg('つないでいます…');
    $('createBtn').disabled = $('joinBtn').disabled = true;
    try {
      net = await initNet();
      net.onConn(ok => setOffline(!ok));
    } catch (e) { console.warn(e); joinMsg('つながらなかったよ。電波を たしかめて、もどって もう一度'); return; }
    $('createBtn').disabled = $('joinBtn').disabled = false;
  }
  joinMsg(net.mode === 'local' ? 'ためしモード（このブラウザの中だけ。タブを2つ開くと2人で遊べる）' : '');
});
$('createBtn').addEventListener('click', async () => {
  unlock(); joinMsg('部屋を 作っています…');
  try { await net.create(myName('ゲスト')); enterRoom(); }
  catch (e) { console.warn(e); joinMsg('部屋を 作れなかったよ。もう一度 おしてね'); }
});
$('joinBtn').addEventListener('click', async () => {
  unlock();
  const c = $('codeIn').value.trim();
  if (!/^[0-9]{4}$/.test(c)) { joinMsg('4けたの 数字を 入れてね'); return; }
  joinMsg('さがしています…');
  try {
    const res = await net.join(c, myName('ゲスト'));
    if (res === 'ok') enterRoom(); else joinMsg(JOIN_MSG[res]);
  } catch (e) { console.warn(e); joinMsg('入れなかったよ。もう一度 おしてね'); }
});

function enterRoom() {
  inRoom = true; playRound = null; roomNow = null;
  try { sessionStorage.setItem('kt_code', net.code); } catch (_) {}
  $('roomCode').textContent = net.code;
  $('slots').textContent = ''; $('roomMsg').textContent = '';
  show('s-room'); tone(880, .12);
  net.watch(onRoom);
}
function leaveRoom(gone) {
  if (!inRoom) return;
  inRoom = false; stopGame();
  if (gone) net.forget(); else net.leave().catch(e => console.warn(e));
  show('s-title');
}
$('leaveBtn').addEventListener('click', () => leaveRoom());
$('goBtn').addEventListener('click', () => {
  if (!roomNow) return;
  $('goBtn').disabled = true;
  const names = {}; Object.values(roomNow.players).forEach(p => { names[p.seat] = p.name; });
  net.start((roomNow.meta.round || 0) + 1, names).catch(e => console.warn(e));
});

// 部屋のデータが変わるたびに呼ばれる
function onRoom(room) {
  if (!inRoom) return;
  if (!room || !room.meta || !room.players || !room.players[net.uid]) { leaveRoom(true); return; }   // 部屋がなくなった
  roomNow = room;
  const list = Object.keys(room.players).map(id => Object.assign({ id }, room.players[id])).sort((a, b) => a.seat - b.seat);
  // 作った人がいなくなったら、のこっている中で席の番号がいちばん小さい人がひきつぐ
  const host = room.players[room.meta.host];
  if (!host || !host.on) { const first = list.find(p => p.on); if (first && first.id === net.uid) { net.takeHost().catch(e => console.warn(e)); return; } }   // ひきつぐと、すぐ新しい知らせが来る
  const amHost = room.meta.host === net.uid;
  if (amHost !== wasHost) { wasHost = amHost; refreshResult(); }   // 結果の画面でひきついだら「もう1回」を出す

  if (room.meta.state === 'playing') {
    if (playRound !== room.meta.round) {                 // 新しい試合が始まった
      playRound = room.meta.round; applied = 0;
      // 始まったときの全員で並べる（とちゅうでぬけた人も入れる）。Firebase は席0〜3の名前を配列で返すことがある
      const names = room.game && room.game.round === playRound && room.game.names;
      const all = names ? Object.keys(names).filter(s => names[s] != null).map(s => ({ seat: +s, name: names[s] })).sort((a, b) => a.seat - b.seat) : list;
      seatIdx = {}; all.forEach((p, i) => { seatIdx[p.seat] = i; });
      const mySeat = room.players[net.uid].seat, round = playRound;
      show('s-battle');
      startGame({
        dict, players: all.map(p => ({ name: p.name, mark: mark(p.name) })), me: seatIdx[mySeat],
        seed: room.meta.seed, startAt: room.meta.startAt, now: net.now,
        net: { claim: (pa, w) => net.claim(round, mySeat, pa, w), isHost: () => !!roomNow && roomNow.meta.host === net.uid, again: () => net.toLobby() },
        onExit: () => leaveRoom(),
      });
    }
    const g = room.game;
    if (g && g.round === playRound) {                    // まだ画面に出していない「取った」を順に出す
      const takes = toList(g.takes);
      for (; applied < takes.length; applied++) {
        const t = takes[applied];
        if (seatIdx[t.s] != null) remoteTake(seatIdx[t.s], toList(t.p), t.w);
      }
    }
    return;
  }
  // 待っているところ
  if (playRound !== null) { playRound = null; stopGame(); }
  if (!showing('s-room')) show('s-room');
  const slots = $('slots'); slots.textContent = '';
  for (let i = 0; i < 4; i++) {
    const p = list[i], d = document.createElement('div');
    d.className = 'slot' + (p ? ' in' + (p.on ? '' : ' off') : '');
    if (p) {
      d.style.setProperty('--c', COLORS[i]);
      const av = document.createElement('span'); av.className = 'av'; av.style.background = COLORS[i]; av.textContent = mark(p.name);
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = p.name;
      const tag = document.createElement('span'); tag.className = 'tag';
      tag.textContent = [p.id === net.uid ? '自分' : '', p.id === room.meta.host ? '部屋を作った人' : '', p.on ? '' : 'おやすみ中'].filter(Boolean).join('・');
      d.append(av, nm, tag);
    } else d.textContent = 'あいている';
    slots.appendChild(d);
  }
  const n = list.filter(p => p.on).length;
  $('goBtn').style.display = amHost ? '' : 'none';
  $('goBtn').disabled = n < 2;
  $('roomMsg').textContent = amHost ? (n < 2 ? '友だちに 番号を 教えてね（2人から はじめられる）' : '「はじめる」で スタート！') : 'はじまるのを まってね';
}

/* ---------- 対戦中のメニュー ---------- */
$('menuBtn').addEventListener('click', () => $('menu').classList.add('show'));
$('resumeBtn').addEventListener('click', () => $('menu').classList.remove('show'));
$('quitBtn').addEventListener('click', () => {
  $('menu').classList.remove('show');
  if (inRoom) leaveRoom(); else { stopGame(); show('s-title'); }
});

/* ---------- 辞書の読みこみ ---------- */
async function boot() {
  $('startBtn').disabled = $('friendBtn').disabled = true;
  $('loadmsg').textContent = '辞書を じゅんび中…';
  try {
    dict = await loadDict();
    $('loadmsg').textContent = '';
    $('startBtn').disabled = $('friendBtn').disabled = false;
  } catch (e) {
    $('loadmsg').textContent = '';
    const b = document.createElement('button');
    b.className = 'btn sub small'; b.textContent = '辞書が読みこめなかったよ。もう一度読みこむ';
    b.onclick = boot;
    $('loadmsg').appendChild(b);
  }
}
boot();
