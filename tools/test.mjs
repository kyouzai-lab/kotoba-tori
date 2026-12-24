// 盤面づくりと言葉さがしの小さいテスト。使い方：node tools/test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildTrie, solve, kanaWeights, makeBoard, NEIGHBORS, SIZE } from '../js/board.js';
const words = fs.readFileSync(new URL('../data/words.txt', import.meta.url), 'utf8').trim().split('\n');
const basic = fs.readFileSync(new URL('../data/basic.txt', import.meta.url), 'utf8').trim().split('\n');
const trie = buildTrie(words), weights = kanaWeights(basic), plantWords = basic.filter(w => w.length >= 4 && w.length <= 7);
const opts = { weights, plantWords };

// 同じたねなら同じ盤面、ちがうたねならちがう盤面
const a = makeBoard(12345, opts), b = makeBoard(12345, opts), c = makeBoard(12346, opts);
assert.deepEqual(a.board, b.board); assert.notDeepEqual(a.board, c.board);
assert.equal(a.board.length, SIZE); assert.ok(a.board.every(k => typeof k === 'string' && k.length === 1));

// うめた言葉は必ず見つかる。見つけた道は、となり同士・同じマスを2回使わない・辞書にある
const found = solve(a.board, trie), dict = new Set(words);
assert.equal(a.planted.length, 10);
for (const w of a.planted) assert.ok(found.has(w), w);
for (const [w, path] of found) {
  assert.ok(dict.has(w)); assert.equal(path.map(i => a.board[i]).join(''), w);
  assert.equal(new Set(path).size, path.length);
  for (let k = 1; k < path.length; k++) assert.ok(NEIGHBORS[path[k - 1]].includes(path[k]));
}
// 穴にしたマスは使われない
const holed = a.board.slice(); const first = found.get(a.planted[0]); first.forEach(i => { holed[i] = null; });
for (const path of solve(holed, trie).values()) assert.ok(path.every(i => !first.includes(i)));
// 教室で困る言葉は辞書に入っていない
for (const w of ['うんこ', 'ばか', 'せいよく', 'ころす']) assert.ok(!dict.has(w), w);
for (const w of ['がっこう', 'ともだち', 'たべる', 'まんしょん', 'えいゆう']) assert.ok(dict.has(w), w);
console.log('テスト OK（見つかった言葉 ' + found.size + '語）');

// 点数と連鎖
import { basePts, scoreWord } from '../js/score.js';
assert.deepEqual([2, 3, 4, 5, 6, 7, 8].map(basePts), [2, 5, 9, 14, 20, 28, 28]);
let cb = { len: 0, n: 0 }, r;
r = scoreWord(cb, 3); assert.deepEqual([r.pts, r.n, r.mult], [5, 1, 1]); cb = r.combo;
r = scoreWord(cb, 3); assert.deepEqual([r.pts, r.n, r.mult], [8, 2, 1.5]); cb = r.combo;      // 5×1.5＝7.5→8
r = scoreWord(cb, 3); assert.deepEqual([r.pts, r.n, r.mult], [10, 3, 2]); cb = r.combo;
r = scoreWord(cb, 3); assert.deepEqual([r.pts, r.n, r.mult], [10, 4, 2]); cb = r.combo;       // 3回目からはずっと2倍
r = scoreWord(cb, 4); assert.deepEqual([r.pts, r.n], [9, 1]); cb = r.combo;                  // 文字数がちがうと切れる
r = scoreWord(cb, 2); assert.deepEqual([r.pts, r.n], [2, 1]); cb = r.combo;                  // 2文字は連鎖なし
r = scoreWord(cb, 2); assert.deepEqual([r.pts, r.n], [2, 1]); cb = r.combo;
r = scoreWord(cb, 4); assert.deepEqual([r.pts, r.n], [9, 1]);                                // 2文字をはさむと切れている
console.log('点数のテスト OK');
