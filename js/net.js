// 友だちと対戦の通信。部屋（4けたの番号）・入る・はじめる・文字を取る。
// Firebase の設定（js/firebase-config.js）が空のとき、または ?local のときは「ためしモード」：
// データはこのブラウザの中だけ。同じブラウザのタブを2つ開くと2人で対戦できる。
//
// データの形（Firebase では kt/rooms/{4けた} の下）
//   meta    : { host: 作った人, state: 'lobby'|'playing', round: 何試合目, seed: 運のたね, startAt: 始まる時刻, at: 作った時刻 }
//   players : { その人のID: { name, seat: 0〜3, on: つながっているか } }（name は、つながっている間だけ入っている。切れたら '' になる）
//   game    : { round, seats: { 席: その人のID }（始まったときの全員。とちゅうでぬけた人ものこる。名前は書かない）, n: 取った回数, cells: { マス番号: seat }, takes: { 0: {s: seat, p: 通り道, w: 言葉}, 1: … } }

const SDK = '10.14.1';
const SDK_FILES = [
  ['firebase-app-compat.js', 'sha384-ZaR6mWzmJtrRibZ1Vm7SoHFr8OXjyAuGAXalGDKqbxFT18oi/z+oZLIRFkpeNor1'],
  ['firebase-auth-compat.js', 'sha384-I1LYojsZ5RM1cOda44Z2h42Qa6YfsQ1XkXxREnhp4ueYBR/4d1pG1K+NZM537Vsj'],
  ['firebase-database-compat.js', 'sha384-g5H2aNdtgRBYOBLsuOAuHvUXWnw4bswmU+tYjmGc1G3JfKxl79uWwV4sQarJsLwu'],
];
const ROOT = 'kt/rooms';
const STALE = 3 * 3600 * 1000;      // 3時間たった部屋は、空いているものとして使い回す・片づける
const MINE = 'kt_rooms';            // この端末が入ったことのある部屋の番号（片づけ用）
const qs = new URLSearchParams(location.search);
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- ためしモードのデータ置き場（localStorage） ---------- */
function makeLocalDb() {
  const KEY = 'kt_localdb', subs = [];
  let uid = sessionStorage.getItem('kt_uid');
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('kt_uid', uid); }
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
  const at = (d, path) => path.split('/').reduce((o, k) => (o == null ? undefined : o[k]), d);
  const setAt = (d, path, val) => {
    const ks = path.split('/'), last = ks[ks.length - 1];
    let o = d;
    ks.slice(0, -1).forEach(k => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    if (val == null) delete o[last]; else o[last] = val;
  };
  const fire = () => {
    const d = read();
    subs.slice().forEach(s => {
      const v = at(d, s.path), j = JSON.stringify(v == null ? null : v);
      if (j !== s.last) { s.last = j; s.cb(v == null ? null : JSON.parse(j)); }
    });
  };
  let bc = null;
  try { bc = new BroadcastChannel(KEY); bc.onmessage = fire; } catch (_) {}
  addEventListener('storage', e => { if (e.key === KEY) fire(); });
  const write = d => { localStorage.setItem(KEY, JSON.stringify(d)); if (bc) bc.postMessage(1); fire(); };
  return {
    mode: 'local', uid, now: () => Date.now(),
    get: async p => { const v = at(read(), p); return v == null ? null : v; },
    set: async (p, v) => { const d = read(); setAt(d, p, v); write(d); },
    update: async (p, obj) => { const d = read(); for (const k in obj) setAt(d, p + '/' + k, obj[k]); write(d); },
    transaction: async (p, fn) => {
      const d = read(), cur = at(d, p);
      const nv = fn(cur == null ? null : JSON.parse(JSON.stringify(cur)));
      if (nv === undefined) return false;
      setAt(d, p, nv); write(d); return true;
    },
    on: (p, cb) => { const s = { path: p, cb, last: undefined }; subs.push(s); setTimeout(fire, 0); return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); }; },
    onDisconnect: (p, v) => {
      const h = () => { const d = read(); if (at(d, p.split('/').slice(0, -1).join('/')) != null) { setAt(d, p, v); write(d); } };
      addEventListener('pagehide', h);
      return () => removeEventListener('pagehide', h);
    },
    onConn: cb => { cb(true); },
  };
}

/* ---------- 本物（Firebase Realtime Database・匿名ログイン） ---------- */
async function makeFirebaseDb() {
  const loadScript = (file, integrity) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.integrity = integrity; s.crossOrigin = 'anonymous';
    s.src = 'https://www.gstatic.com/firebasejs/' + SDK + '/' + file;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('読みこめませんでした: ' + file)); };
    document.head.appendChild(s);
  });
  for (const f of SDK_FILES) await loadScript(f[0], f[1]);
  const fb = window.firebase;
  // ?u=数字 をつけると、同じブラウザでも別の人として入れる（たしかめ用）
  const appName = 'kt' + (qs.get('u') || '');
  const app = fb.apps.find(a => a.name === appName) || fb.initializeApp(window.FIREBASE_CONFIG, appName);
  const auth = app.auth(), db = app.database();
  let user = await new Promise(resolve => { const off = auth.onAuthStateChanged(u => { off(); resolve(u); }, () => { off(); resolve(null); }); });
  if (!user) user = (await auth.signInAnonymously()).user;
  let offset = 0;
  db.ref('.info/serverTimeOffset').on('value', s => { offset = s.val() || 0; });
  const ref = p => db.ref(p);
  return {
    mode: 'firebase', uid: user.uid, now: () => Date.now() + offset,
    get: p => ref(p).get().then(s => s.val()),
    set: (p, v) => ref(p).set(v),
    update: (p, obj) => ref(p).update(obj),
    // 3つ目の false：サーバーで決まるまで画面に知らせない（先に知らせると、同時に取ったとき順番が入れかわって点数がずれる）
    transaction: (p, fn) => ref(p).transaction(fn, undefined, false).then(r => r.committed),
    on: (p, cb) => { const r = ref(p), h = r.on('value', s => cb(s.val())); return () => r.off('value', h); },
    onDisconnect: (p, v) => { const od = ref(p).onDisconnect(); od.set(v); return () => od.cancel(); },
    onConn: cb => { db.ref('.info/connected').on('value', s => cb(!!s.val())); },
  };
}

/* ---------- 部屋のしくみ（ためしモードと本物で同じ） ---------- */
// 数字のキーだけのデータは、Firebase だと配列で返ることがある。どちらでも順番のリストにする
export const toList = v => (v == null ? [] : Array.isArray(v) ? v : Object.keys(v).sort((a, b) => a - b).map(k => v[k])).filter(x => x != null);

export async function initNet() {
  const cfg = window.FIREBASE_CONFIG || {};
  const db = (cfg.apiKey && !qs.has('local')) ? await makeFirebaseDb() : makeLocalDb();
  const uid = db.uid;
  let code = null, my = null, unsub = null, cancelOD = null, online = false;   // my：{ name, seat }（自分の名前は端末の中におぼえておく）
  const room = () => ROOT + '/' + code;
  const anyOn = r => Object.values(r.players || {}).some(p => p.on);
  const isOld = r => db.now() - ((r.meta && r.meta.at) || 0) >= STALE;
  const inUse = r => r && r.meta && !isOld(r) && anyOn(r);

  // 自分を「いる」にして名前を書く。
  // 順番が大事：先に「接続が切れたら名前を消す」をサーバーにたのんでから、名前を書く（画面を閉じただけでも名前が残らない）
  // 部屋や自分がもう消えていたら（cur が空）、書かない
  function appear() {
    const p = room() + '/players/' + uid, { name, seat } = my;
    if (cancelOD) cancelOD();
    cancelOD = db.onDisconnect(p, { name: '', seat, on: false });
    return db.transaction(p, cur => cur && { name, seat, on: true });
  }
  function enter(c, name, seat) {
    code = c; my = { name, seat };
    tidy(c).catch(e => console.warn(e));
    return appear();
  }
  // 電波が切れると「おやすみ中」になる。つながり直したら、自分で「いる」にもどす
  function comeBack() {
    if (code) appear().catch(e => console.warn(e));
  }
  // 前に入った部屋のうち、だれもいなくて3時間たったものを消す（すぐ消すと、みんなが同時に iPad を閉じただけで試合が消える）
  async function tidy(add) {
    const load = () => { try { return JSON.parse(localStorage.getItem(MINE) || '[]'); } catch (_) { return []; } };
    const save = l => { try { localStorage.setItem(MINE, JSON.stringify(l.slice(-30))); } catch (_) {} };
    const before = load().filter(c => c !== add);
    if (add) save(before.concat(add));
    for (const c of before) {
      const done = await db.transaction(ROOT + '/' + c, r => (!r || (isOld(r) && !anyOn(r)) ? null : undefined));
      if (done) save(load().filter(x => x !== c));
    }
  }
  // この端末の中の「部屋にいる」だけを終わりにする（部屋のデータはさわらない）
  function forget() {
    if (unsub) unsub(); unsub = null;
    if (cancelOD) cancelOD(); cancelOD = null;
    code = my = null;
  }
  db.onConn(ok => { const back = ok && !online; online = ok; if (back) comeBack(); });
  tidy().catch(e => console.warn(e));
  return {
    mode: db.mode, uid, now: db.now, onConn: db.onConn,
    get code() { return code; },

    // 部屋を作る。返り値：4けたの番号
    async create(name) {
      for (let t = 0; t < 30; t++) {
        const c = String(1000 + Math.floor(Math.random() * 9000));
        const ok = await db.transaction(ROOT + '/' + c, cur => {
          if (inUse(cur)) return;                         // 使われている番号はやめる
          return { meta: { host: uid, state: 'lobby', round: 0, at: db.now() }, players: { [uid]: { name: '', seat: 0, on: true } } };
        });
        if (ok) { await enter(c, name, 0); return c; }
      }
      throw new Error('部屋を作れませんでした');
    },

    // 部屋に入る。返り値：'ok'／'none'（ない）／'full'（いっぱい）／'playing'（もう始まっている）
    async join(c, name) {
      const r = await db.get(ROOT + '/' + c);
      if (!inUse(r)) return 'none';
      const back = r.players && r.players[uid];           // 前に入っていた人（読みこみ直し）は、始まっていても戻れる
      if (!back && r.meta.state !== 'lobby') return 'playing';
      let res = 'ok', seat = 0;
      await db.transaction(ROOT + '/' + c + '/players', ps => {
        res = 'ok'; ps = ps || {};
        if (ps[uid]) { seat = ps[uid].seat; ps[uid].on = true; return ps; }
        const seats = Object.values(ps).map(p => p.seat);
        if (seats.length >= 4) { res = 'full'; return; }
        seat = 0; while (seats.includes(seat)) seat++;
        ps[uid] = { name: '', seat, on: true };               // 名前は enter で書く
        return ps;
      });
      if (res !== 'ok') return res;
      await enter(c, name, seat);
      return 'ok';
    },

    // 部屋のデータが変わるたびに cb(部屋) が呼ばれる
    watch(cb) {
      if (unsub) unsub();
      unsub = db.on(room(), r => {
        const me = r && r.players && r.players[uid];
        if (online && me && !me.on) { comeBack(); return; }   // 前の接続の「切れた」が、おくれて届いたとき（もどすと、すぐ新しい知らせが来る）
        cb(r);
      });
    },
    forget,

    async leave() {
      if (!code) return;
      const c = code, gone = db.set(room() + '/players/' + uid, null);   // 自分を消してから「切れたら…」のたのみを取り消す（間で切れても名前が残らない）
      forget(); await gone;
      const ps = (await db.get(ROOT + '/' + c + '/players')) || {};
      if (!Object.keys(ps).some(k => k !== uid && ps[k].on)) await db.set(ROOT + '/' + c, null);   // さいごの1人がぬけたら部屋を消す
    },

    // 作った人がいなくなったら、自分が「作った人」をひきつぐ
    takeHost() { return db.update(room() + '/meta', { host: uid }); },

    // はじめる（作った人だけ）。全員の画面で同じ時刻に始まる
    // seats：{ 席: その人のID }。とちゅうでだれかがぬけても、読みこみ直した人の画面で並びと色がかわらないように残す
    async start(round, seats) {
      await db.set(room() + '/game', { round, n: 0, seats: seats || {} });
      await db.update(room() + '/meta', { state: 'playing', round, seed: (Math.random() * 2 ** 31) | 0, startAt: db.now() + 4500 });
    },
    toLobby() { return db.update(room() + '/meta', { state: 'lobby' }); },

    // 文字を取る。同じ文字を先に取られていたら false（早い者勝ち）
    claim(round, seat, path, word) {
      return db.transaction(room() + '/game', g => {
        g = g || { round, n: 0 };
        if (g.round !== round) return;
        const cells = g.cells || {};
        if (path.some(i => cells[i] != null)) return;
        path.forEach(i => { cells[i] = seat; });
        g.cells = cells;
        g.takes = g.takes || {};
        g.takes[g.n || 0] = { s: seat, p: path, w: word };
        g.n = (g.n || 0) + 1;
        return g;
      });
    },
  };
}
