// 点数と連鎖（れんさ）のきまり。数字は仮（docs/02-scope.md）。
export const basePts = n => n >= 7 ? 28 : ({ 2: 2, 3: 5, 4: 9, 5: 14, 6: 20 })[n];

// combo：その人の今の連鎖 {len: 文字数, n: 何回目}
// 同じ文字数（3文字以上）を続けると、2回目は1.5倍、3回目からは2倍。
// 返り値：pts（入る点）・n（何回目）・mult（倍率）・combo（次に持ちこす連鎖）
export function scoreWord(combo, len) {
  const n = (len >= 3 && combo.len === len) ? combo.n + 1 : 1;
  const mult = n === 1 ? 1 : n === 2 ? 1.5 : 2;
  return { pts: Math.round(basePts(len) * mult), n, mult, combo: len >= 3 ? { len, n } : { len: 0, n: 0 } };
}
