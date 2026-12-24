// 盤面づくりと、盤面から言葉をさがすしくみ。ブラウザと Node（テスト）の両方で使う。
export const COLS = 12, ROWS = 8, SIZE = COLS * ROWS;

// 運のたね：同じ数字からは、どの端末でも同じ並びが出る
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// となりのマス（たて・よこ・ななめ）
export const NEIGHBORS = Array.from({ length: SIZE }, (_, i) => {
  const r = Math.floor(i / COLS), c = i % COLS, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS) out.push(rr * COLS + cc);
  }
  return out;
});

// 辞書を「1文字ずつたどれる木」にする（さがすのを速くするため）
export function buildTrie(words) {
  const root = {};
  for (const w of words) {
    let n = root;
    for (const ch of w) n = n[ch] || (n[ch] = {});
    n.$ = 1;
  }
  return root;
}

// 盤面にかくれている言葉をぜんぶさがす。board[i] が null のマスは穴。
// 返り値：Map（言葉 → 通り道のマス番号）。同じ言葉は最初に見つけた道だけ。
export function solve(board, trie) {
  const found = new Map(), used = new Uint8Array(SIZE), path = [];
  const go = (i, node, word) => {
    const next = node[board[i]];
    if (!next) return;
    used[i] = 1; path.push(i);
    const w = word + board[i];
    if (next.$ && !found.has(w)) found.set(w, path.slice());
    for (const j of NEIGHBORS[i]) if (!used[j] && board[j] != null) go(j, next, w);
    used[i] = 0; path.pop();
  };
  for (let i = 0; i < SIZE; i++) if (board[i] != null) go(i, trie, '');
  return found;
}

// 言葉リストから「どの文字がどれくらい使われるか」を数える
export function kanaWeights(words) {
  const m = new Map();
  for (const w of words) for (const ch of w) m.set(ch, (m.get(ch) || 0) + 1);
  return m;
}

function pick(rand, entries, total) {
  let x = rand() * total;
  for (const [k, v] of entries) { x -= v; if (x <= 0) return k; }
  return entries[entries.length - 1][0];
}

// 盤面を作る。
//   weights：kanaWeights の結果／plantWords：うめこむ言葉の候補／lens：うめこむ言葉の文字数のならび（長い順に置く）
// うめこむ言葉は、となり同士をたどるくねくね道に置く。のこりは、よく使う文字ほど出やすいくじで埋める。
export const PLANT_LENS = [7, 6, 6, 5, 5, 5, 4, 4, 4, 4];
export function makeBoard(seed, { weights, plantWords = [], lens = PLANT_LENS }) {
  const rand = rng(seed), board = new Array(SIZE).fill(null);
  const planted = [];
  const byLen = new Map();
  for (const w of plantWords) { if (!byLen.has(w.length)) byLen.set(w.length, []); byLen.get(w.length).push(w); }
  for (const len of lens) for (let tries = 0; tries < 30; tries++) {
    const pool = byLen.get(len);
    if (!pool) break;
    const w = pool[Math.floor(rand() * pool.length)];
    if (planted.includes(w)) continue;
    const start = Math.floor(rand() * SIZE);
    if (board[start] != null) continue;
    const path = [start];
    const walk = () => {
      if (path.length === w.length) return true;
      const opts = NEIGHBORS[path[path.length - 1]].filter(j => board[j] == null && !path.includes(j));
      for (let k = opts.length - 1; k > 0; k--) { const r = Math.floor(rand() * (k + 1)); [opts[k], opts[r]] = [opts[r], opts[k]]; }
      for (const j of opts) { path.push(j); if (walk()) return true; path.pop(); }
      return false;
    };
    if (!walk()) continue;
    path.forEach((i, k) => { board[i] = w[k]; });
    planted.push(w);
    break;
  }
  const entries = [...weights.entries()], total = entries.reduce((s, e) => s + e[1], 0);
  for (let i = 0; i < SIZE; i++) if (board[i] == null) board[i] = pick(rand, entries, total);
  return { board, planted };
}
