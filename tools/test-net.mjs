// 通信（ためしモード）のテスト：2人が同じ文字を取り合うと、先の1人だけが取れる。使い方：node tools/test-net.mjs
import assert from 'node:assert/strict';
// ブラウザのかわりを用意（localStorage・sessionStorage・location など）
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const shared = mem();
globalThis.window = globalThis; globalThis.FIREBASE_CONFIG = {};
globalThis.location = { search: '' }; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.BroadcastChannel = undefined;
const load = async () => { globalThis.localStorage = shared; globalThis.sessionStorage = mem(); return (await import('../js/net.js?' + Math.random())).initNet(); };
const a = await load(), b = await load(), c = await load(), d = await load(), e = await load();
assert.notEqual(a.uid, b.uid);

const code = await a.create('あ');
assert.match(code, /^[0-9]{4}$/);
assert.equal(await b.join('0000' === code ? '0001' : '0000', 'い'), 'none');
assert.equal(await b.join(code, 'い'), 'ok');
assert.equal(await c.join(code, 'う'), 'ok');
assert.equal(await d.join(code, 'え'), 'ok');
assert.equal(await e.join(code, 'お'), 'full');                       // 5人目は入れない
// Node には「ほかのタブの変化を知らせるしくみ」がないので、見るたびに読み直す
const fresh = () => new Promise(res => a.watch(res));
let room = await fresh();
assert.deepEqual(Object.values(room.players).map(p => p.name + p.seat).sort(), ['あ0', 'い1', 'う2', 'え3']);

await d.leave(); room = await fresh();
assert.equal(Object.keys(room.players).length, 3);
const seats = { 0: a.uid, 1: b.uid, 2: c.uid };
await a.start(1, seats); room = await fresh();
assert.equal(room.meta.state, 'playing'); assert.equal(room.meta.round, 1); assert.ok(room.meta.startAt > Date.now());
assert.equal(await e.join(code, 'お'), 'playing');                    // 始まった部屋には入れない

// 同じ文字（マス5）をふくむ言葉を2人が取ろうとする → 先の1人だけ
assert.equal(await a.claim(1, 0, [4, 5, 6], 'あいう'), true);
assert.equal(await b.claim(1, 1, [5, 17], 'いえ'), false);
assert.equal(await b.claim(1, 1, [16, 17], 'えお'), true);
assert.equal(await c.claim(2, 2, [30, 31], 'かき'), false);            // 前の試合の番号では取れない
room = await fresh();
const { toList } = await import('../js/net.js');
assert.deepEqual(toList(room.game.takes).map(t => t.w), ['あいう', 'えお']);
assert.deepEqual(room.game.seats, seats);                             // 取ったあとも、始まったときの全員がのこる（名前は書かない）
assert.equal(room.game.cells[5], 0); assert.equal(room.game.cells[17], 1);

await a.toLobby(); room = await fresh();
assert.equal(room.meta.state, 'lobby');
await b.leave(); await c.leave(); await a.leave();                   // さいごの1人がぬけたら部屋が消える
assert.equal(await e.join(code, 'お'), 'none');
console.log('通信のテスト OK');
