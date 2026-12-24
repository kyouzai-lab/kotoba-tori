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
    transaction: async (fn, _2, applyLocally) => { applyLocallyArgs.push(applyLocally); const v = fn(clone(at(p))); if (v === undefined) return { committed: false }; put(p, v); return { committed: true }; },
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
const on = (code, x) => at('kt/rooms/' + code + '/players/' + x.uid + '/on');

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
console.log('電波が切れたときのテスト OK');
