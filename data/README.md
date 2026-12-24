# 言葉リストについて

- `words.txt`：ゲームで「言葉」とみとめる読み（ひらがな・2〜8文字）
- `basic.txt`：そのうちの基本の言葉。盤面にうめこむ言葉と、文字の出やすさに使う

どちらも JMdict（日本語辞書）から `tools/build-dict.mjs` で作った。

## 出典と使ってよい条件
- 出典：JMdict/EDICT（Electronic Dictionary Research and Development Group）
  https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project
- 条件：Creative Commons Attribution-ShareAlike 4.0（CC BY-SA 4.0） https://www.edrdg.org/edrdg/licence.html
- この2つのファイルも同じ CC BY-SA 4.0 で公開する
- ゲームの中に、出典を書いた画面（「このゲームについて」など）を作る。タイトルにひとこと書くだけでは足りない
- ときどき新しい版の JMdict で作り直す

## 作り直し方
1. https://www.edrdg.org/pub/Nihongo/JMdict_e.gz を `_dict_src/` に入れる（このフォルダは公開しない）
2. `node tools/build-dict.mjs`
3. `node tools/test.mjs`（テスト）、`node tools/measure.mjs`（盤面に言葉がいくつかくれるかを数える）

元にした JMdict：2026-12-22 版
