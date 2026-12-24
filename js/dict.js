// 辞書（言葉リスト）を読みこむ。
import { buildTrie, kanaWeights } from './board.js';

export async function loadDict() {
  const [w, b] = await Promise.all(['data/words.txt', 'data/basic.txt'].map(u =>
    fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.text(); })));
  const words = w.trim().split(/\r?\n/), basic = b.trim().split(/\r?\n/);
  return {
    words: new Set(words),                                         // みとめる言葉
    basic: new Set(basic),                                         // きほんの言葉（コンピューターが使う）
    trie: buildTrie(words),
    weights: kanaWeights(basic),                                   // 文字の出やすさ
    plantWords: basic.filter(x => x.length >= 4 && x.length <= 7), // 盤面にうめこむ言葉
  };
}
