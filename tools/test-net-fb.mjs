// 通信（本物の Firebase のかわりの、にせもの）のテスト：電波が切れて、もどったときの動き。使い方：node tools/test-net-fb.mjs
// 本物の Firebase そのもののたしかめではない（それは ?u=1 と ?u=2 のタブ2つでやる）
import assert from 'node:assert/strict';
const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.window = globalThis; globalThis.FIREBASE_CONFIG = { apiKey: 'x' };
globalThis.location = { search: '' }; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
globalThis.document = { createElement: () => ({ remove() {} }), head: { appendChild: s => setTimeout(() => s.onload(), 0) } };

// にせのサーバー：データは1つ。端末（app）ごとに、つながっているか・切れたときの書きこみを持つ
let data = {}; const subs = [], clients = []; let applyLocallyArgs = [];
const clone = v => (v == null ? null : JSON.parse(JSON.stringify(v)));
const at = p => p.split('/').reduce((o, k) => (o == null ? undefined : o[k]), data);
const put = (p, v) => {
  if (v == null && at(p) === undefined) return;                             // 本物と同じ：ないものを消しても、入れ物はできない
  const ks = p.split('/'), last = ks.pop(); let o = data;
  ks.forEach(k => { o[k] ??= {}; o = o[k]; });
  if (v == null) delete o[last]; else o[last] = clone(v);
  subs.slice().forEach(s => { const j = JSON.stringify(at(s.p) ?? null); if (j !== s.last) { s.last = j; s.cb({ val: () => JSON.parse(j) }); } });
};
let n = 0;
const makeApp = (_, name) => {
  const c = { name, uid: 'u' + (++n), od: new Map(), conn: [] }; clients.push(c);
  c.cut = () => { c.conn.forEach(f => f({ val: () => false })); c.od.forEach((v, p) => put(p, v)); c.od.clear(); };
  c.back = () => c.conn.forEach(f => f({ val: () => true }));
  c.auth = () => ({ onAuthStateChanged: cb => { setTimeout(() => cb({ uid: c.uid }), 0); return () => {}; } });
  c.database = () => ({ ref: p => ({
    get: async () => ({ val: () => clone(at(p)) }), set: async v => put(p, v), update: async o => { for (const k in o) put(p + '/' + k, o[k]); },
    transaction: async (fn, _2, applyLocally) => { applyLocallyArgs.push(applyLocally);
      if (fn(null) === undefined) return { committed: false };              // 本物は、まず手元のデータ（ないときは null）で1回ためす
      // 名前を書く前に、「切れたら消す」をたのんである
      const v = fn(clone(at(p))); if (v && v.name) assert.ok(c.od.has(p));
      if (v === undefined) return { committed: false }; put(p, v); return { committed: true }; },
    on: (_e, cb) => {
      if (p === '.info/connected') { c.conn.push(cb); cb({ val: () => true }); return cb; }
      if (p.startsWith('.info')) return cb;
      const s = { p, cb, last: undefined }; subs.push(s); const v = clone(at(p)); s.last = JSON.stringify(v); cb({ val: () => v }); return cb;
    },
    off: (_e, cb) => { const i = subs.findIndex(s => s.cb === cb); if (i >= 0) subs.splice(i, 1); },
    onDisconnect: () => ({ set: v => c.od.set(p, v), cancel: () => c.od.delete(p) }),
  }) });
  return c;
};
globalThis.firebase = { apps: [], initializeApp: makeApp };
const load = async () => (await import('../js/net.js?' + Math.random())).initNet();
const a = await load(), b = await load(), [ca, cb] = clients;
const player = (code, x) => at('kt/rooms/' + code + '/players/' + x.uid);
const on = (code, x) => player(code, x)?.on;
const hasName = n => JSON.stringify(data).includes(n);

const code = await a.create('あ'); assert.equal(await b.join(code, 'い'), 'ok');
let seen = null; a.watch(() => {}); b.watch(r => { seen = r; });
cb.cut(); assert.equal(on(code, b), false);                            // 切れたら「おやすみ中」
cb.back(); assert.equal(on(code, b), true); assert.equal(seen.players[b.uid].on, true);   // もどったら「いる」
cb.cut(); assert.equal(on(code, b), false); cb.back();                 // 2回目に切れても、ちゃんと「おやすみ中」になる
put('kt/rooms/' + code + '/players/' + b.uid + '/on', false);          // 前の接続の「切れた」が、おくれて届いたとき
assert.equal(on(code, b), true);
await a.start(1); assert.equal(await b.claim(1, 1, [1, 2], 'いえ'), true);
assert.ok(applyLocallyArgs.length && applyLocallyArgs.every(v => v === false));   // 取った順番は、サーバーで決まってから画面に出す
await b.leave(); cb.cut(); cb.back();
assert.equal(at('kt/rooms/' + code + '/players/' + b.uid), undefined);  // ぬけたあとに電波がもどっても、部屋に出てこない
a.forget(); ca.cut(); ca.back(); assert.equal(on(code, a), true);       // 「わすれた」あとは、その部屋に書かない

/* ---------- 「ぬける」をおさずに閉じても、名前が残らない ---------- */
data = {};
const c = await load(), d = await load(), [, , cc, cd] = clients;
const k = await c.create('さくら'); assert.equal(await d.join(k, 'たろう'), 'ok');
c.watch(() => {}); d.watch(() => {});
await c.start(1, { 0: c.uid, 1: d.uid }); assert.equal(await d.claim(1, 1, [1, 2], 'いえ'), true);
assert.deepEqual(player(k, d), { name: 'たろう', seat: 1, on: true });
cd.cut(); assert.ok(!hasName('たろう')); assert.ok(hasName('さくら'));     // 閉じた人の名前だけ消える
cc.cut(); assert.ok(!hasName('さくら'));                                // 全員が閉じたら、名前は1つもない
assert.equal(at('kt/rooms/' + k).game.n, 1);                            // すぐには部屋を消さない（みんなが iPad を閉じただけかもしれない）
cc.back(); cd.back();
assert.deepEqual(player(k, c), { name: 'さくら', seat: 0, on: true });   // もどると、名前も席ももとどおり
assert.deepEqual(player(k, d), { name: 'たろう', seat: 1, on: true });
assert.equal(at('kt/rooms/' + k).game.n, 1);
cd.cut(); put('kt/rooms/' + k, null); cd.back();                       // 切れている間に部屋がなくなったら、書かない（部屋を生き返らせない）
assert.equal(at('kt/rooms/' + k), undefined);
c.forget(); d.forget();

/* ---------- だれもいない古い部屋の片づけ ---------- */
const realNow = Date.now, later = h => { Date.now = () => realNow() + h * 3600 * 1000; }, tick = () => new Promise(r => setTimeout(r, 20));
data = {}; localStorage.removeItem('kt_rooms');
const e = await load(), f = await load(), ce = clients[4];
const k1 = await e.create('あき'); ce.cut(); e.forget();                 // 閉じただけの部屋
const k2 = await f.create('ふゆ');                                       // まだ人がいる部屋
put('kt/rooms/9', { meta: { at: 0 }, players: {} });                    // この端末が入ったことのない部屋
later(2); await load(); await tick(); assert.ok(at('kt/rooms/' + k1));   // 3時間たっていないうちは、のこす
later(4); await load(); await tick();
assert.equal(at('kt/rooms/' + k1), undefined);                          // 3時間たって、だれもいなければ消える
assert.equal(player(k2, f).name, 'ふゆ'); assert.ok(at('kt/rooms/9'));   // 人がいる部屋・知らない部屋はさわらない
assert.deepEqual(JSON.parse(localStorage.getItem('kt_rooms')), [k2]);
Date.now = realNow;
console.log('電波が切れたとき・閉じたときのテスト OK');
