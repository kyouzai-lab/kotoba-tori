// 盤面に言葉がいくつかくれているかを数える。使い方：node tools/measure.mjs [盤面の数]
import fs from 'node:fs';
import { buildTrie, solve, kanaWeights, makeBoard, COLS } from '../js/board.js';

const words = fs.readFileSync(new URL('../data/words.txt', import.meta.url), 'utf8').trim().split('\n');
const basic = fs.readFileSync(new URL('../data/basic.txt', import.meta.url), 'utf8').trim().split('\n');
const basicSet = new Set(basic);
const trie = buildTrie(words), weights = kanaWeights(basic);
const N = +process.argv[2] || 100;
const longWords = basic.filter(w => w.length >= 4 && w.length <= 7);

function measure(label, opts) {
  const sum = { basic: 0, b4: 0, all: 0, l2: 0, l3: 0, l4: 0, l5: 0, l6: 0, max: 0, taken: 0, tiles: 0 };
  let minAll = 1e9, minMax = 99;
  for (let s = 1; s <= N; s++) {
    const { board } = makeBoard(s * 7919, opts);
    const found = [...solve(board, trie).keys()];
    sum.all += found.length; minAll = Math.min(minAll, found.length);
    for (const w of found) { const k = 'l' + Math.min(w.length, 6); sum[k]++; if (basicSet.has(w)) { sum.basic++; if (w.length >= 4) sum.b4++; } }
    const mx = Math.max(...found.map(w => w.length)); sum.max += mx; minMax = Math.min(minMax, mx);
    // 長い言葉から順に取っていったら、何語・何マス取れるか
    const b = board.slice();
    for (;;) {
      const f = [...solve(b, trie).entries()].sort((x, y) => y[0].length - x[0].length)[0];
      if (!f) break;
      f[1].forEach(i => { b[i] = null; }); sum.taken++; sum.tiles += f[1].length;
    }
  }
  const a = k => (sum[k] / N).toFixed(1);
  console.log(`${label}：かくれている言葉 平均${a('all')}語（少ない盤面で${minAll}）・うち きほんの言葉${a('basic')}語（4文字以上${a('b4')}）／2文字${a('l2')} 3文字${a('l3')} 4文字${a('l4')} 5文字${a('l5')} 6文字以上${a('l6')}／いちばん長い言葉 平均${a('max')}文字（短い盤面で${minMax}文字）／取りきるまで 平均${a('taken')}語・${a('tiles')}マス（96マス中）`);
}
measure('くじだけ', { weights, lens: [] });
measure('7・6・6・5・5・5・4・4・4・4文字をうめる', { weights, plantWords: longWords });

// 見本を1枚
const { board, planted } = makeBoard(20261222, { weights, plantWords: longWords });
console.log('\n見本（10語うめ）：うめた言葉 ' + planted.join('・'));
for (let r = 0; r < 8; r++) console.log(board.slice(r * COLS, r * COLS + COLS).join(' '));
const f = [...solve(board, trie).keys()].sort((x, y) => y.length - x.length);
console.log('見つかる言葉 ' + f.length + '語。長い順に30語：' + f.slice(0, 30).join(' '));
