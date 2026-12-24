// JMdict（_dict_src/JMdict_e.gz）から、ゲーム用の言葉リスト data/words.txt を作る。
// 使い方：node tools/build-dict.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const xml = zlib.gunzipSync(fs.readFileSync(path.join(root, '_dict_src/JMdict_e.gz'))).toString('utf8');

// よく使う言葉のしるし（JMdict で (P) がつくもの）
const COMMON = new Set(['news1', 'ichi1', 'spec1', 'spec2', 'gai1']);
// みとめる品詞：名詞・動詞（言い切りの形）・形容詞・形容動詞・副詞・代名詞・あいさつなど
const POS_OK = /^(n|n-adv|n-t|adj-i|adj-ix|adj-na|adj-no|adv|adv-to|pn|int|v1|v1-s|v5[a-z]+(-[a-z]+)?|vk|vs-i|vs-s|vz)$/;
const MIN = 2, MAX = 8;
const ng = new Set(fs.readFileSync(path.join(root, 'tools/ng-words.txt'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')));

const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const tags = (block, tag) => [...block.matchAll(new RegExp('<' + tag + '>&?([^<;]+);?</' + tag + '>', 'g'))].map(m => m[1]);

// 意味（英語の説明）にこの言葉が入っているものは外す：性・殺人・自殺・薬物など
// （\b は単語の切れ目。condominium・heroine・congenital・rapeseed・homosexual などをまちがって外さないため）
const BAD_GLOSS = /\bsexual|sex appeal|sex act|\bsexy|\bgenital|penis|vagina|prostitut|\brape\b|\braped\b|erotic|porn|masturbat|orgasm|brothel|libido|condom\b|\bsemen\b|incest|molest|pervert|fetish|obscen|\blewd|murder|homicide|suicide|\bto kill\b|massacre|slaughter|narcotic|stimulant drug|\bcannabis|marijuana|cocaine|heroin\b/i;

const words = new Set(), basic = new Set();
const dropped = { pos: 0, vulg: 0, gloss: 0, old: 0, chars: 0, len: 0, ng: 0 };
const glossSample = [];
for (const entry of xml.split('</entry>')) {
  if (!entry.includes('<r_ele>')) continue;
  const senses = entry.split('<sense>').slice(1);
  const pos = senses.flatMap(s => tags(s, 'pos'));
  const misc = senses.map(s => tags(s, 'misc'));
  const readings = [];
  for (const r of entry.split('<r_ele>').slice(1)) {
    const block = r.split('</r_ele>')[0];
    if (!tags(block, 're_pri').some(p => COMMON.has(p))) continue;
    if (tags(block, 're_inf').some(i => ['ok', 'ik', 'sk'].includes(i))) continue;
    readings.push([tags(block, 'reb')[0], tags(block, 're_pri').includes('ichi1')]);
  }
  if (!readings.length) continue;
  if (!pos.some(p => POS_OK.test(p))) { dropped.pos++; continue; }
  if (misc.some(m => m.includes('vulg') || m.includes('X')) || ['derog', 'sens'].some(t => misc[0].includes(t))) { dropped.vulg++; continue; }
  if (misc.every(m => m.some(t => ['arch', 'obs', 'rare'].includes(t)))) { dropped.old++; continue; }
  const gloss = [...senses[0].matchAll(/<gloss[^>]*>([^<]+)</g)].map(m => m[1]).join('; ');
  if (BAD_GLOSS.test(gloss)) { dropped.gloss++; glossSample.push(toHira(readings[0][0])); continue; }
  for (const [r, isBasic] of readings) {
    const w = toHira(r);
    if (!/^[ぁ-んー]+$/.test(w) || /[ゐゑゎ]/.test(w) || /^[ーんぁぃぅぇぉゃゅょっ]/.test(w)) { dropped.chars++; continue; }
    if (w.length < MIN || w.length > MAX) { dropped.len++; continue; }
    if (ng.has(w)) { dropped.ng++; continue; }
    words.add(w);
    if (isBasic) basic.add(w);
  }
}
const list = [...words].sort();
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data/words.txt'), list.join('\n') + '\n');
// きほんの言葉（JMdict の ichi1＝基本語のしるし）。盤面にうめこむ言葉と、文字の出やすさに使う
const basicList = [...basic].sort();
fs.writeFileSync(path.join(root, 'data/basic.txt'), basicList.join('\n') + '\n');

const byLen = {};
for (const w of list) byLen[w.length] = (byLen[w.length] || 0) + 1;
console.log('言葉の数', list.length, '／文字数ごと', JSON.stringify(byLen));
console.log('きほんの言葉', basicList.length);
console.log('外した数', JSON.stringify(dropped));
console.log('意味で外した言葉', glossSample.join(' '));
console.log('ファイルの大きさ(KB)', Math.round(fs.statSync(path.join(root, 'data/words.txt')).size / 1024));
