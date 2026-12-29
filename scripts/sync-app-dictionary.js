#!/usr/bin/env node
/**
 * 把 app 詞庫（Supabase dict_entries 的已發布詞條）的修正同步到 dictionary.json，
 * 並修正 dictionary.json 自身的三類問題。可以重複執行（第二次執行不會再有改動）。
 *
 *   node --max-old-space-size=8192 scripts/sync-app-dictionary.js \
 *       --app-entries <published_entries.jsonl> --zho <zho_trans.jsonl.gz> [--dry-run]
 *
 * 輸入：
 *   --app-entries  app 的已發布詞條，每行一條（rich_dict 的 JSON：i, v, p, l, s, a, m, d …），
 *                  例如 app/build/dict_release/published_entries.jsonl
 *   --zho          app 的普通話釋義附表（app/tools/dict_release/data/zho_trans.jsonl.gz），
 *                  《開放粵語詞典》詞條的國語解釋在這裡
 *   --dict         預設 dictionary.json
 *   --dry-run      只統計，不寫檔
 *
 * 做的事：
 *   1. Words.hk 詞條（id < 200000）以 app 為準：
 *        * dictionary.json 沒有的 id（解析器曾經丟棄的 28 條：內地、細路、買嘢……）加進去；
 *        * 已有的 id，釋義 / 例句 / 詞性 / 讀音與 app 不同的，換成 app 的內容
 *          （陰德、奶嘴糖把英文誤放在粵語欄；Words.hk 新匯出檔改過的詞條）；
 *        * app 已經沒有的 id（Words.hk 刪除或合併了的詞條）從 dictionary.json 拿走；詞條不再有的寫法
 *          （Words.hk 改了字頭）鍵保留，內容照樣更新；
 *        * Words.hk 新收錄的詞頭取代原來 id 0 的義項（CC-Canto 或《開放粵語詞典》）。新詞條只有
 *          佔位符（X）或「用於人名」之類時，原來的義項保留並排在前面，與 app 保留補充詞條的做法一致。
 *   2. 放錯詞頭的 Words.hk 詞條：鍵是 Words.hk 的字頭（制），traditional 卻是另一個詞（製）
 *      → traditional / simplified 改回這個鍵自己。
 *   3. id 為 0 的義項把 Words.hk 的粵語釋義放在 eng（"[粵] …"）→ 移到 yue，
 *      並把平鋪 examples[] 裡對應的例句接回義項。
 *   4. 《開放粵語詞典》的補充詞條（app id 400000 起，粵語欄與英文欄都是空的）：
 *      新增為 source: "kaifangcidian" 的詞條，義項 { yue: "", eng: <國語解釋>, zh: true }。
 *      已有的鍵不覆蓋。
 *   5. 普粵對照的詞條（鍵是普通話詞，唯一的義項是「普通話詞彙，對應地道粵語說法：…」）：
 *      那句說明是中文，卻放在 eng → 加上 zh: true，彈窗把它當中文顯示（lang="zh"，簡體介面轉成簡體）。
 *      文字與位置不動。
 *   6. 套用合規規則（compliance_rules.json）。
 *   7. 異體字別名：Words.hk 字形（説、温、麪、衞……）的詞條同時掛到網頁常用字形（說、溫、麵、衛……）
 *      的鍵下，排在 CC-Canto 補充義項之前（見 VARIANT_PAIRS）。只做這一步：--variants-only。
 *
 * 不改：CC-Canto / CC-CEDICT 的英文釋義、普粵對照、自定義詞條。
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMandarinBridgeEntry } from '../src/content/feitsui-enhancer.js';
import { createWordCostLookup, resolveLiteralJyutping } from '../src/content/cantonese-segmenter.js';
import { createToJyutpingLexicon } from '../src/content/to-jyutping-lite.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

export const WORDSHK_MAX_ID = 200000;
export const KAIFANGCIDIAN_SOURCE = 'kaifangcidian';
export const YUE_MARKER = '[粵]';

const lower = (s) => (s ? String(s).toLowerCase() : '');

/** {"S": {i, n, c, t}} / {"N": "…"} → 粵拼音節 */
export function syllableText(seg) {
  if (!seg) return '';
  if (seg.S) return lower(seg.S.i) + lower(seg.S.n) + lower(seg.S.c) + String(seg.S.t || '').replace(/^T/, '');
  return typeof seg.N === 'string' ? seg.N : '';
}

export const readingText = (reading) => (reading || []).map(syllableText).filter(Boolean).join(' ').trim();

/** 與 build-native-wordshk-dictionary.js 的 jyutpingToYale 相同 */
export function jyutpingToYale(jyutping) {
  if (!jyutping) return '';
  const marks = { 1: '̄', 2: '́', 3: '', 4: '̀', 5: '̏', 6: '' };
  return jyutping.toLowerCase().split(' ').map((syllable) => {
    const m = syllable.match(/^([a-z]+)([1-6])$/);
    if (!m) return syllable;
    const [, letters, tone] = m;
    const at = letters.search(/[aeiou]/);
    return at !== -1 && marks[tone] ? letters.slice(0, at + 1) + marks[tone] + letters.slice(at + 1) : letters;
  }).join(' ');
}

const seeAlso = (word) => `<span class="see-also-link" data-word="${word}">${word}</span>`;

/** 釋義（多行，每行一串 [標記, 文字]）→ 文字；各行以 "; " 相接。links 為 true 時連結詞包成 see-also-link。 */
export function clauseText(clause, links = false) {
  if (!Array.isArray(clause)) return '';
  return clause
    .map((line) => (Array.isArray(line) ? line : [])
      .map((seg) => (Array.isArray(seg) && seg.length >= 2 ? (links && seg[0] === 'L' && seg[1] ? seeAlso(seg[1]) : seg[1]) : ''))
      .join(''))
    .filter((line) => line.trim().length > 0)
    .join('; ');
}

/** 帶樣式的文字 [[樣式, 字], …]（樣式 N / B）→ 文字；本身是字串時原樣回傳 */
const richText = (rich) => (typeof rich === 'string' ? rich
  : Array.isArray(rich) ? rich.map((part) => (Array.isArray(part) ? part[1] || '' : '')).join('') : '');

/**
 * 例句的一行 → 文字。三種寫法：
 *   帶讀音 {"R": [{"W": [帶樣式的文字, [讀音…]]}, {"L": [[帶樣式的文字, [讀音…]], …]}, {"P": "，"}, …]}
 *   不帶讀音 {"T": [[標記, 帶樣式的文字], …]}
 *   英文 [[標記, 文字], …]
 */
export function exampleLineText(line) {
  if (!line) return '';
  if (Array.isArray(line)) return line.map((seg) => (Array.isArray(seg) ? richText(seg[1]) : '')).join('');
  if (Array.isArray(line.T)) return exampleLineText(line.T);
  if (Array.isArray(line.R)) {
    return line.R.map((seg) => {
      if (typeof seg.P === 'string') return seg.P;
      if (Array.isArray(seg.W)) return richText(seg.W[0]);
      if (Array.isArray(seg.L)) return seg.L.map((word) => (Array.isArray(word) ? richText(word[0]) : '')).join('');
      return '';
    }).join('');
  }
  return '';
}

/** app 的義項 → dictionary.json 的義項；空白的義項不要（與 build-native-wordshk-dictionary.js 相同） */
export function convertDefs(defs) {
  return (defs || [])
    .map((d) => ({
      yue: clauseText(d.y, true),
      eng: clauseText(d.e, false),
      egs: (d.eg || [])
        .map((eg) => ({ yue: exampleLineText(eg.y), eng: exampleLineText(eg.e) }))
        .filter((eg) => eg.yue || eg.eng),
    }))
    .filter((d) => d.yue || d.eng);
}

const words = (list) => (list || []).map((seg) => (Array.isArray(seg) ? seg[1] : seg)).filter((w) => typeof w === 'string' && w);

/** app 的 Words.hk 詞條 → 每個寫法一個 { word, simp, entry }，另加近義 / 反義 / 異體 */
export function convertWordshkEntry(app) {
  const pos = [...(app.p || []), ...(app.l || [])].join(' · ');
  const defs = convertDefs(app.d);
  // 同一個寫法分列多行（每行一個讀音，例如 除名:ceoi4 meng2 與 除名:ceoi4 ming4）時合成一個，讀音並列
  const variants = [];
  for (const v of (app.v || []).filter((x) => x && x.w)) {
    const seen = variants.find((x) => x.w === v.w);
    if (seen) seen.p = [...(seen.p || []), ...(v.p || [])];
    else variants.push({ ...v, p: [...(v.p || [])] });
  }
  const all = variants.map((v) => v.w);
  return variants.map((v) => ({
    word: v.w,
    simp: v.ws || v.w,
    entry: {
      id: app.i,
      pos,
      pronunciations: [...new Set((v.p || []).map(readingText).filter(Boolean))].map((jyutping) => ({ jyutping, yale: jyutpingToYale(jyutping) })),
      defs,
    },
    sims: words(app.s).filter((w) => w !== v.w),
    ants: words(app.a).filter((w) => w !== v.w),
    see_also: all.filter((w) => w !== v.w),
  }));
}

/** 由第一個 entry 重建平鋪的 english / examples（與 build-native-wordshk-dictionary.js 相同） */
export function legacyLists(entry) {
  const english = [];
  const examples = [];
  for (const d of (entry && entry.defs) || []) {
    if (d.yue) {
      english.push(`${YUE_MARKER} ${d.yue}`);
      examples.push(d.egs && d.egs.length > 0 ? d.egs : null);
    }
    if (d.eng) {
      english.push(d.eng);
      examples.push(null);
    }
  }
  return { english, examples };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (v) => JSON.parse(JSON.stringify(v));
const isWordshk = (e) => Number(e && e.id) > 0;

function refreshTopLevel(record) {
  const first = record.entries[0];
  const pr = first && first.pronunciations && first.pronunciations[0];
  if (pr && pr.jyutping) {
    record.jyutping = pr.jyutping;
    record.yale = pr.yale;
  }
  const { english, examples } = legacyLists(first);
  record.english = english;
  record.examples = examples;
}

const squash = (s) => String(s || '').replace(/\s+/g, '');

/**
 * 已有的 Words.hk 義項換成 app 的釋義文字。例句只差空格時保留原有的一句：
 * app 帶讀音的例句不記錄字與字之間的空格（「睇 facebook」會變成「睇facebook」），原有的較準確。
 * 文字真的改了的例句用 app 的。
 */
export function mergeDefs(current, next) {
  if (!Array.isArray(current) || current.length !== next.length) return next;
  return next.map((d, i) => {
    const old = current[i] || {};
    const oldEgs = Array.isArray(old.egs) && old.egs.length === d.egs.length ? old.egs : null;
    const egs = oldEgs
      ? d.egs.map((eg, j) => (oldEgs[j] && squash(oldEgs[j].yue) === squash(eg.yue) && squash(oldEgs[j].eng) === squash(eg.eng) ? oldEgs[j] : eg))
      : d.egs;
    return { ...old, yue: d.yue, eng: d.eng, egs };
  });
}

const PLACEHOLDER = /^\s*[Xx]\s*([（(|].*)?$/;
const NAME_ONLY = /^(用於|用于)?(人名|地名|姓氏)/;

/** Words.hk 詞條只有佔位符（X）或「用於人名」之類：不足以取代原來的義項 */
export function isThinEntry(entry) {
  const defs = (entry && entry.defs) || [];
  return !defs.some((d) => (d.yue ? !PLACEHOLDER.test(d.yue) && !NAME_ONLY.test(d.yue) : !!d.eng));
}

/**
 * 1. Words.hk 詞條以 app 為準。appEntries：app 的 Words.hk 詞條（id < 200000）。
 *    新的 id 整條加入；已有的 id 換釋義（見 mergeDefs）、詞性與讀音。
 * 回傳 { added: [id…], updated: [id…], keysAdded, keysChanged }。
 */
export function syncWordshk(dictionary, appEntries) {
  const added = new Set();
  const updated = new Set();
  let keysAdded = 0;
  const touched = new Set();
  const inherited = ['entries', 'english', 'examples', 'jyutping', 'yale', 'sims', 'ants', 'see_also'];

  /** 把這個 id 的義項放進 record；回傳 'added' / 'updated' / null（沒有改動） */
  function apply(record, v, id) {
    const entries = Array.isArray(record.entries) ? record.entries : (record.entries = []);
    const at = entries.findIndex((e) => Number(e.id) === id);
    let result;
    if (at === -1) {
      const fallback = entries.filter((e) => !isWordshk(e));
      const existing = entries.filter(isWordshk);
      // 新詞條沒有實質釋義時，原來的義項保留並排在前面（來源標記一併保留）；
      // 否則 Words.hk 取代 CC-Canto／《開放粵語詞典》的預設義項（id 0），與其他 Words.hk 義項並列
      const keepFallback = fallback.length > 0 && existing.every(isThinEntry) && isThinEntry(v.entry);
      record.entries = keepFallback ? [...fallback, ...existing, clone(v.entry)] : [...existing, clone(v.entry)];
      if (!keepFallback && record.source === KAIFANGCIDIAN_SOURCE) delete record.source;
      result = 'added';
    } else {
      const defs = mergeDefs(entries[at].defs, v.entry.defs);
      const next = { ...entries[at], pos: v.entry.pos, pronunciations: v.entry.pronunciations.length > 0 ? v.entry.pronunciations : entries[at].pronunciations, defs };
      if (same(entries[at], next)) return null;
      entries[at] = clone(next);
      result = 'updated';
    }
    for (const field of ['sims', 'ants', 'see_also']) {
      if (v[field].length > 0 && !record[field]) record[field] = v[field];
    }
    refreshTopLevel(record);
    return result;
  }

  for (const app of appEntries) {
    const simpDone = new Set();
    for (const v of convertWordshkEntry(app)) {
      if (v.entry.defs.length === 0 && v.entry.pronunciations.length === 0) continue;
      let record = dictionary[v.word];
      if (!record) {
        record = dictionary[v.word] = {
          traditional: v.word, simplified: v.simp, pinyin: '',
          jyutping: '', yale: '', english: [], examples: [], entries: [],
        };
        keysAdded++;
      }
      const result = apply(record, v, app.i);
      if (result) {
        (result === 'added' ? added : updated).add(app.i);
        touched.add(v.word);
      }
      // 簡體寫法本身也是這個詞條的一個寫法（剩／賸 → 剩）：那個鍵由它自己的寫法處理；
      // 幾個寫法共用一個簡體鍵時，只由第一個寫法處理（否則每個寫法輪流改寫它的讀音）
      if (v.simp === v.word || (app.v || []).some((x) => x && x.w === v.simp) || simpDone.has(v.simp)) continue;
      simpDone.add(v.simp);
      // 簡體鍵：沒有就新增；有這個 id 的照樣更新；是這個詞的簡體而且還沒有 Words.hk 義項的，繼承繁體詞條
      const alias = dictionary[v.simp];
      if (!alias) {
        // 只為這次有改動的詞補簡體鍵，其餘缺少的簡體鍵不在這個腳本的範圍
        if (!result) continue;
        dictionary[v.simp] = { ...clone(record), simplified: v.simp };
        keysAdded++;
      } else if ((alias.entries || []).some((e) => Number(e.id) === app.i)) {
        if (apply(alias, v, app.i)) touched.add(v.simp);
      } else if (result === 'added' && alias.traditional === v.word && !(alias.entries || []).some(isWordshk)) {
        for (const field of inherited) {
          if (record[field] !== undefined) alias[field] = clone(record[field]);
        }
        if (record.source === undefined && alias.source === KAIFANGCIDIAN_SOURCE) delete alias.source;
        touched.add(v.simp);
      }
    }
  }
  return { added: [...added].sort((a, b) => a - b), updated: [...updated].sort((a, b) => a - b), keysAdded, keysChanged: touched.size };
}

/**
 * 1a.（在 syncWordshk 之前）app 已經沒有的 Words.hk id（Words.hk 刪除或合併了）從各個鍵拿走。
 * 因此變成沒有義項的鍵先留着：接手這個詞頭的詞條會在 syncWordshk 補進來（簡體鍵亦然）；
 * 到最後仍然沒有義項的，由 dropEmptied 刪除。headwords：Map<id, Map<寫法, 簡體寫法>>。
 */
export function stripRemovedIds(dictionary, headwords) {
  let entriesRemoved = 0;
  const emptied = [];
  for (const [key, record] of Object.entries(dictionary)) {
    const entries = record && Array.isArray(record.entries) ? record.entries : [];
    const kept = entries.filter((e) => !isWordshk(e) || headwords.has(Number(e.id)));
    if (kept.length === entries.length) continue;
    entriesRemoved += entries.length - kept.length;
    record.entries = kept;
    if (kept.length === 0) emptied.push(key);
    else refreshTopLevel(record);
  }
  return { entriesRemoved, emptied };
}

/** 1a 之後仍然沒有義項的鍵（沒有詞條接手）整個刪除。回傳刪了的鍵。 */
export function dropEmptied(dictionary, emptied) {
  return emptied.filter((key) => {
    const record = dictionary[key];
    if (!record || (record.entries || []).length > 0) return false;
    delete dictionary[key];
    return true;
  });
}

/**
 * 1b. id 仍在 app，但這個鍵不是它現在的寫法（Words.hk 改了字頭，例如 風栗 → 楓栗；或舊有的別寫鍵）：
 *     syncWordshk 只走 app 的寫法與其簡體，走不到這些鍵。鍵保留（懸停查詞仍然查得到舊寫法），
 *     釋義與詞性換成 app 的。current：Map<id, { pos, defs }>（app 的內容）。
 */
export function refreshOldSpellings(dictionary, headwords, current) {
  let entriesRefreshed = 0;
  const keys = [];
  for (const [key, record] of Object.entries(dictionary)) {
    const entries = record && Array.isArray(record.entries) ? record.entries : [];
    let refreshed = false;
    entries.forEach((e, i) => {
      if (!isWordshk(e)) return;
      const variants = headwords.get(Number(e.id));
      const app = current.get(Number(e.id));
      if (!variants || !app || variants.has(key) || [...variants.values()].includes(key)) return;
      const next = { ...e, pos: app.pos, defs: mergeDefs(e.defs, app.defs) };
      if (same(e, next)) return;
      entries[i] = clone(next);
      entriesRefreshed++;
      refreshed = true;
    });
    if (!refreshed) continue;
    refreshTopLevel(record);
    keys.push(key);
  }
  return { entriesRefreshed, keys };
}

/**
 * 1c. 同一個鍵之下同一個 Words.hk id 出現多次（舊建置腳本為「同一寫法的每個讀音」各建一條）：
 *     只留第一條；它的讀音已經由 syncWordshk 合併成並列。回傳拿走的義項數。
 */
export function dedupeEntryIds(dictionary) {
  let removed = 0;
  for (const record of Object.values(dictionary)) {
    const entries = record && Array.isArray(record.entries) ? record.entries : [];
    const seen = new Set();
    const kept = entries.filter((e) => {
      if (!isWordshk(e)) return true;
      if (seen.has(Number(e.id))) return false;
      seen.add(Number(e.id));
      return true;
    });
    if (kept.length !== entries.length) {
      removed += entries.length - kept.length;
      record.entries = kept;
    }
  }
  return removed;
}

/**
 * 2. 放錯詞頭：鍵是它其中一個 Words.hk 義項的字頭寫法，traditional 卻不是。
 * headwords：Map<id, Map<寫法, 簡體寫法>>（來自 app）。回傳改了的鍵。
 */
export function fixMisfiledHeadwords(dictionary, headwords) {
  const fixed = [];
  for (const [key, record] of Object.entries(dictionary)) {
    if (!record || record.traditional === key) continue;
    for (const e of record.entries || []) {
      const variants = headwords.get(Number(e.id));
      if (!variants || !variants.has(key)) continue;
      // traditional 本身也是這個義項的寫法時（鍵只是另一個異體），同樣改成鍵自己：彈窗與生詞本以它為準
      record.traditional = key;
      record.simplified = variants.get(key) || key;
      fixed.push(key);
      break;
    }
  }
  return fixed;
}

/**
 * 3. id 0 的義項把粵語釋義放在 eng（"[粵] …"）→ 移到 yue，接回例句。
 * 只看 examples[] 與 english[] 逐項對齊的情況（defs 由 english[] 逐項生成）。
 */
export function fixYueInEnglish(dictionary) {
  let defsFixed = 0;
  let examplesAttached = 0;
  const keys = [];
  for (const [key, record] of Object.entries(dictionary)) {
    let changed = false;
    for (const e of record.entries || []) {
      if (isWordshk(e)) continue;
      const aligned = Array.isArray(record.english) && record.english.length === (e.defs || []).length;
      (e.defs || []).forEach((d, i) => {
        if (d.yue || typeof d.eng !== 'string' || !d.eng.startsWith(YUE_MARKER)) return;
        const line = d.eng;
        d.yue = line.slice(YUE_MARKER.length).trim();
        d.eng = '';
        defsFixed++;
        changed = true;
        const egs = aligned && record.english[i] === line && Array.isArray(record.examples) ? record.examples[i] : null;
        if (Array.isArray(egs) && egs.length > 0 && (!Array.isArray(d.egs) || d.egs.length === 0)) {
          d.egs = clone(egs);
          examplesAttached++;
        }
      });
    }
    if (changed) keys.push(key);
  }
  return { defsFixed, examplesAttached, keys };
}

/** app 詞條是不是只有普通話釋義的補充詞條：每個義項粵語欄空白、英文為 null，而且附表逐個義項有解釋 */
export function mandarinGlosses(app, zhoRow) {
  const defs = app.d || [];
  if (app.i < WORDSHK_MAX_ID || defs.length === 0 || !Array.isArray(zhoRow) || zhoRow.length !== defs.length) return null;
  const blank = (c) => !Array.isArray(c) || c.length === 0;
  if (!defs.every((d) => blank(d.y) && d.e == null && (d.eg || []).length === 0)) return null;
  const glosses = zhoRow.map((cell) => (Array.isArray(cell) && typeof cell[0] === 'string' ? cell[0].trim() : ''));
  return glosses.every(Boolean) ? glosses : null;
}

export const MANDARIN_NOTE_PREFIX = '普通話詞彙';

/**
 * 5. 普粵對照詞條的中文說明（id 0、yue 空白、eng 以「普通話詞彙」開頭）加上 zh: true。
 * 回傳 { defsFlagged, keys }。
 */
export function flagMandarinNotes(dictionary) {
  let defsFlagged = 0;
  const keys = [];
  for (const [key, record] of Object.entries(dictionary)) {
    let hit = false;
    for (const entry of (record && record.entries) || []) {
      if (entry.id !== 0) continue;
      for (const def of entry.defs || []) {
        if (def.zh || def.yue || typeof def.eng !== 'string' || !def.eng.startsWith(MANDARIN_NOTE_PREFIX)) continue;
        def.zh = true;
        defsFlagged++;
        hit = true;
      }
    }
    if (hit) keys.push(key);
  }
  return { defsFlagged, keys };
}

/** 4. 《開放粵語詞典》補充詞條。回傳 { added, skipped: [已有的鍵…] }。 */
export function addKaifangcidian(dictionary, appEntries, zho) {
  let added = 0;
  let aliases = 0;
  const skipped = [];
  for (const app of appEntries) {
    const glosses = mandarinGlosses(app, zho.get(app.i));
    if (!glosses) continue;
    const v = (app.v || [])[0];
    if (!v || !v.w) continue;
    const existing = dictionary[v.w];
    if (existing && existing.source !== KAIFANGCIDIAN_SOURCE) {
      skipped.push(v.w);
      continue;
    }
    const pronunciations = (v.p || []).map(readingText).filter(Boolean).map((jyutping) => ({ jyutping, yale: jyutpingToYale(jyutping) }));
    const record = {
      traditional: v.w,
      simplified: v.ws || v.w,
      pinyin: '',
      jyutping: pronunciations[0] ? pronunciations[0].jyutping : '',
      yale: pronunciations[0] ? pronunciations[0].yale : '',
      // 國語解釋是普通話文字：zh 標記讓彈窗按普通話一行顯示（簡體介面逐字轉簡體）
      english: glosses,
      entries: [{ id: 0, pos: '', pronunciations, defs: glosses.map((eng) => ({ yue: '', eng, zh: true, egs: [] })) }],
      source: KAIFANGCIDIAN_SOURCE,
    };
    if (!existing) added++;
    dictionary[v.w] = record;
    if (record.simplified !== v.w) {
      const alias = dictionary[record.simplified];
      if (!alias || alias.source === KAIFANGCIDIAN_SOURCE) {
        if (!alias) aliases++;
        dictionary[record.simplified] = clone(record);
      }
    }
  }
  return { added, aliases, skipped };
}

export function readJsonl(text) {
  return text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}

/**
 * 6. 套用 app/tools/dict_release/data/compliance_rules.json 中的合規規則，
 * 確保 CC-CEDICT（id 0）的違禁詞與主權改寫同步生效，且不遺留簡體別名鍵。
 */
export function applyComplianceRules(dictionary, rules) {
  if (!rules) return { keysRemoved: 0, keysRewritten: 0 };
  const removedHeadwords = new Set();
  for (const item of rules.removals || []) {
    for (const part of String(item.headword || '').split('/')) {
      const w = part.trim();
      if (w) removedHeadwords.add(w);
    }
  }
  for (const hw of (rules.guard_patterns && rules.guard_patterns.forbidden_headwords) || []) {
    if (hw) removedHeadwords.add(hw);
  }
  // 僅針對無同名常規詞的違禁字頭刪鍵（避免誤刪 78007 雨傘、121157 狗屋）
  const preserveSharedHeadwords = new Set(['雨傘', '雨伞', '狗屋']);
  let keysRemoved = 0;
  for (const [key, rec] of Object.entries(dictionary)) {
    if (preserveSharedHeadwords.has(key)) continue;
    const trad = rec && rec.traditional;
    const simp = rec && rec.simplified;
    if (removedHeadwords.has(key) || (trad && removedHeadwords.has(trad)) || (simp && removedHeadwords.has(simp))) {
      delete dictionary[key];
      keysRemoved++;
    }
  }

  let keysRewritten = 0;
  for (const [idStr, rw] of Object.entries(rules.rewrites || {})) {
    const id = Number(idStr);
    if (id < WORDSHK_MAX_ID) continue; // Words.hk 詞條已在步驟 1 由 app 同步
    const targets = String(rw.headword || '').split('/').map((s) => s.trim()).filter(Boolean);
    const defPatch = (rw.defs || [])[0];
    const newEng = defPatch && defPatch.e ? clauseText(defPatch.e, false) : '';
    if (!newEng) continue;
    for (const [key, rec] of Object.entries(dictionary)) {
      if (!rec) continue;
      if (!targets.includes(key) && !targets.includes(rec.traditional)) continue;
      let touched = false;
      for (const entry of rec.entries || []) {
        if (entry.id === 0 && Array.isArray(entry.defs) && entry.defs.length > 0) {
          entry.defs = [{ yue: '', eng: newEng, egs: [] }];
          touched = true;
        }
      }
      if (Array.isArray(rec.english) && rec.english.length > 0) {
        rec.english = [newEng];
        touched = true;
      }
      if (touched) keysRewritten++;
    }
  }
  return { keysRemoved, keysRewritten };
}

/**
 * 7. 異體字別名：Words.hk 的字頭用它自己的標準字形（説 U+8AAC、温、麪、衞……），
 * 香港網頁與翡翠歌詞多數用另一個字形（說 U+8AAA、溫、麵、衛……）。兩者是不同的碼位，
 * 懸停「小說」「溫暖」「麵包」時查不到 Words.hk，只有 CC-Canto 的英文補充義項。
 *
 * 這裡逐字把 Words.hk 字形換成網頁字形，把 Words.hk 義項掛到網頁字形的鍵下：
 *   * 鍵不存在：整條複製一份（traditional 改成網頁字形）。
 *   * 鍵已存在：缺少的 Words.hk 義項按原有次序補進去，排在 CC-Canto／《開放粵語詞典》義項之前；
 *     原有義項全部保留。
 *   * 這個詞的簡體鍵（説 → 说）若沒有任何 Words.hk 義項、而且 traditional 指向這個詞，同樣補上。
 * 只處理 traditional 就是鍵本身的 Words.hk 詞條（簡體別名鍵裏的「内」「册」不是異體字）。
 * 只收純字形差異、不會改變意思的字對；着／著、偽／僞、噏／吸 之類不收。可以重複執行。
 */
export const VARIANT_PAIRS = [
  ['説', '說'], ['鋭', '銳'], ['税', '稅'], ['脱', '脫'], ['兑', '兌'], ['閲', '閱'], ['悦', '悅'], ['蜕', '蛻'],
  ['衞', '衛'], ['綫', '線'], ['裏', '裡'], ['麪', '麵'], ['温', '溫'], ['䟴', '蹝'], ['㩒', '撳'], ['啓', '啟'],
  ['醖', '醞'], ['鈎', '鉤'], ['牀', '床'], ['揾', '搵'],
];

const VARIANT_MAP = new Map(VARIANT_PAIRS);

/** 把詞裏的 Words.hk 字形逐字換成網頁字形；沒有可換的字回傳原詞 */
export function toWebVariant(word) {
  return Array.from(String(word || '')).map((ch) => VARIANT_MAP.get(ch) || ch).join('');
}

export function applyVariantAliases(dictionary) {
  let keysAdded = 0;
  const keysMerged = [];
  const sources = Object.entries(dictionary).filter(([key, record]) =>
    record && record.traditional === key && (record.entries || []).some(isWordshk) && toWebVariant(key) !== key);

  /** 把 source 的 Words.hk 義項補進 target；回傳有沒有改動 */
  function merge(target, source) {
    const entries = Array.isArray(target.entries) ? target.entries : [];
    const have = new Set(entries.filter(isWordshk).map((e) => Number(e.id)));
    const missing = source.entries.filter((e) => isWordshk(e) && !have.has(Number(e.id)));
    if (missing.length === 0) return false;
    target.entries = [...entries.filter(isWordshk), ...clone(missing), ...entries.filter((e) => !isWordshk(e))];
    for (const field of ['sims', 'ants', 'see_also', 'cantonese']) {
      if (Array.isArray(source[field]) && source[field].length > 0 && !target[field]) target[field] = clone(source[field]);
    }
    if (target.source === KAIFANGCIDIAN_SOURCE) delete target.source;
    refreshTopLevel(target);
    return true;
  }

  for (const [key, record] of sources) {
    const webKey = toWebVariant(key);
    const existing = dictionary[webKey];
    if (!existing) {
      const copy = clone(record);
      copy.traditional = webKey;
      dictionary[webKey] = copy;
      keysAdded++;
    } else if (merge(existing, record)) {
      keysMerged.push(webKey);
    }
    // 簡體鍵：Words.hk 詞條的 simplified 有時就是字頭本身（説 → 説），所以也看網頁字形鍵的 simplified（說 → 说）
    const simpKeys = new Set([record.simplified, dictionary[webKey] && dictionary[webKey].simplified]);
    for (const simpKey of simpKeys) {
      const simp = simpKey && simpKey !== key && simpKey !== webKey ? dictionary[simpKey] : null;
      if (simp && !(simp.entries || []).some(isWordshk) && (simp.traditional === webKey || simp.traditional === key) && merge(simp, record)) {
        keysMerged.push(simpKey);
      }
    }
  }
  return { keysAdded, keysMerged };
}

/**
 * 8. 修正「普通話→粵語對照」橋接詞條的字面粵拼：
 * 歷史數據把首個對應粵語詞讀音（如「怎麼會」寫了「邊度」的 bin1 dou6、「看電影」寫了「睇戲」的 tai2 hei3）
 * 填入 jyutping 與 entries[0].pronunciations，導致精簡模式誤顯對應詞讀音、完整模式無粵拼可顯。
 * 此處統一改為字頭本身的粵語字面讀音（zam2 mo1 wui5 / hon3 din6 jing2）；純西文或省略號模板則清空讀音。
 */
export function fixMandarinBridgeReadings(dictionary, segOptions = null) {
  let opts = segOptions;
  if (!opts) {
    const wordCostsPath = path.join(root, 'word-costs.json');
    const charReadingsPath = path.join(root, 'char-readings.json');
    const triePath = path.join(root, 'vendor/to-jyutping/trie.txt');
    const getWordCost = fs.existsSync(wordCostsPath)
      ? createWordCostLookup(JSON.parse(fs.readFileSync(wordCostsPath, 'utf8')))
      : null;
    const rawCharReadings = fs.existsSync(charReadingsPath)
      ? JSON.parse(fs.readFileSync(charReadingsPath, 'utf8'))
      : null;
    const charReadings = (rawCharReadings && rawCharReadings.chars) || rawCharReadings;
    const lex = fs.existsSync(triePath)
      ? createToJyutpingLexicon(fs.readFileSync(triePath, 'utf8'))
      : null;
    opts = {
      dictionary,
      getWordCost,
      getCharReadingCounts: charReadings
        ? (ch) => {
            if (charReadings[ch]) return charReadings[ch];
            const tradCh = dictionary[ch] && dictionary[ch].traditional;
            return (tradCh && charReadings[tradCh]) || null;
          }
        : null,
      getContextDetails: lex ? (s) => lex.getWithPhraseFlags(s) : null,
    };
  } else {
    opts = { ...opts, dictionary };
  }

  const cache = new Map();
  let updated = 0;
  let cleared = 0;
  const sampleKeys = [];

  for (const [key, record] of Object.entries(dictionary)) {
    if (!record || !isMandarinBridgeEntry(record)) continue;
    const headword = record.traditional || key;
    let literalJp = cache.get(headword);
    if (literalJp === undefined) {
      literalJp = resolveLiteralJyutping(headword, opts);
      cache.set(headword, literalJp);
    }
    const literalYale = literalJp ? jyutpingToYale(literalJp) : '';
    const nextPrs = literalJp ? [{ jyutping: literalJp, yale: literalYale }] : [];

    const curPrs = (record.entries && record.entries[0] && record.entries[0].pronunciations) || [];
    const sameTop = (record.jyutping || '') === literalJp && (record.yale || '') === literalYale;
    const sameEntryPr =
      curPrs.length === nextPrs.length &&
      (nextPrs.length === 0 || (curPrs[0].jyutping === literalJp && curPrs[0].yale === literalYale));

    if (sameTop && sameEntryPr) continue;

    record.jyutping = literalJp;
    record.yale = literalYale;
    if (Array.isArray(record.entries) && record.entries[0]) {
      record.entries[0].pronunciations = nextPrs;
    }
    updated++;
    if (!literalJp) cleared++;
    if (sampleKeys.length < 12) sampleKeys.push(`${key}→${literalJp || '(空)'}`);
  }

  return { updated, cleared, sampleKeys };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function main() {
  const appPath = arg('--app-entries');
  const zhoPath = arg('--zho');
  const dictPath = path.resolve(root, arg('--dict', 'dictionary.json'));
  const defaultCompliance = path.resolve(root, '../app/tools/dict_release/data/compliance_rules.json');
  const compliancePath = arg('--compliance', fs.existsSync(defaultCompliance) ? defaultCompliance : null);
  const dryRun = process.argv.includes('--dry-run');
  const variantsOnly = process.argv.includes('--variants-only');
  const fixBridgeOnly = process.argv.includes('--fix-bridge-readings');
  if (variantsOnly || fixBridgeOnly) {
    // 單獨對現有 dictionary.json 執行異體字別名（第 7 步）及／或橋接詞字面粵拼修正（第 8 步）
    console.log(`📖 讀取 ${dictPath} …`);
    const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
    const keysBefore = Object.keys(dictionary).length;
    if (variantsOnly) {
      const variants = applyVariantAliases(dictionary);
      console.log(`7. 異體字別名：新鍵 ${variants.keysAdded}，補上 Words.hk 義項的鍵 ${variants.keysMerged.length}（${variants.keysMerged.slice(0, 12).join('、')}${variants.keysMerged.length > 12 ? ' …' : ''}）`);
    }
    if (fixBridgeOnly) {
      const bridge = fixMandarinBridgeReadings(dictionary);
      console.log(`8. 普粵橋接詞字面粵拼：更新 ${bridge.updated} 條（清空非漢字模板 ${bridge.cleared} 條；示例：${bridge.sampleKeys.join('、')}）`);
    }
    console.log(`   鍵：${keysBefore.toLocaleString()} → ${Object.keys(dictionary).length.toLocaleString()}`);
    if (dryRun) {
      console.log('--dry-run：不寫檔。');
      return;
    }
    const tmp = `${dictPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(dictionary, null, 2), 'utf8');
    fs.renameSync(tmp, dictPath);
    console.log(`💾 已寫入 ${path.relative(root, dictPath)}`);
    return;
  }
  if (!appPath || !zhoPath) {
    console.error('用法：node --max-old-space-size=8192 scripts/sync-app-dictionary.js --app-entries <jsonl> --zho <zho_trans.jsonl.gz> [--compliance <rules.json>] [--dry-run]\n      或：node --max-old-space-size=8192 scripts/sync-app-dictionary.js --variants-only [--dry-run]');
    process.exit(2);
  }

  console.log(`📖 讀取 ${dictPath} …`);
  const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
  const keysBefore = Object.keys(dictionary).length;
  const app = readJsonl(fs.readFileSync(appPath, 'utf8'));
  const zho = new Map(readJsonl(zlib.gunzipSync(fs.readFileSync(zhoPath)).toString('utf8')).map((r) => [r.id, r.d]));
  const complianceRules = compliancePath && fs.existsSync(compliancePath) ? JSON.parse(fs.readFileSync(compliancePath, 'utf8')) : null;
  const wordshk = app.filter((e) => e.i < WORDSHK_MAX_ID);
  const headwords = new Map(wordshk.map((e) => [e.i, new Map((e.v || []).filter((v) => v && v.w).map((v) => [v.w, v.ws || v.w]))]));
  console.log(`   dictionary.json ${keysBefore.toLocaleString()} 鍵；app ${app.length.toLocaleString()} 條（Words.hk ${wordshk.length.toLocaleString()}）`);

  const stripped = stripRemovedIds(dictionary, headwords);
  const ws = syncWordshk(dictionary, wordshk);
  const dropped = dropEmptied(dictionary, stripped.emptied);
  const current = new Map(wordshk.map((e) => [e.i, convertWordshkEntry(e)[0]]).filter(([, v]) => v).map(([id, v]) => [id, v.entry]));
  const old = refreshOldSpellings(dictionary, headwords, current);
  const duplicates = dedupeEntryIds(dictionary);
  const misfiled = fixMisfiledHeadwords(dictionary, headwords);
  const yue = fixYueInEnglish(dictionary);
  const kfcd = addKaifangcidian(dictionary, app, zho);
  const notes = flagMandarinNotes(dictionary);
  const compliance = applyComplianceRules(dictionary, complianceRules);
  const variants = applyVariantAliases(dictionary);
  const bridge = fixMandarinBridgeReadings(dictionary);

  const sample = (list) => list.slice(0, 12).join('、') + (list.length > 12 ? ' …' : '');
  console.log(`1. Words.hk：新增 ${ws.added.length} 個 id（${sample(ws.added)}），更新 ${ws.updated.length} 個 id（${sample(ws.updated)}）；新鍵 ${ws.keysAdded}，改動的鍵 ${ws.keysChanged}`);
  console.log(`1a. app 已沒有的 Words.hk id：拿走 ${stripped.entriesRemoved} 個義項，刪除 ${dropped.length} 個沒有詞條接手的鍵（${sample(dropped)}）`);
  console.log(`1b. 舊寫法的鍵：更新 ${old.entriesRefreshed} 個義項（${old.keys.length} 個鍵：${sample(old.keys)}）`);
  console.log(`1c. 同一個鍵之下重複的 id：拿走 ${duplicates} 個義項`);
  console.log(`2. 放錯詞頭：${misfiled.length} 個鍵（${sample(misfiled)}）`);
  console.log(`3. [粵] 在 eng：${yue.defsFixed} 個義項（${yue.keys.length} 個鍵），接回例句 ${yue.examplesAttached} 組`);
  console.log(`4. 開放粵語詞典：新增 ${kfcd.added} 條，簡體鍵 ${kfcd.aliases}；已有鍵而略過 ${kfcd.skipped.length}（${sample(kfcd.skipped)}）`);
  console.log(`5. 普粵對照的中文說明：標記 ${notes.defsFlagged} 個義項（${notes.keys.length} 個鍵）`);
  console.log(`6. 合規規則：移除 ${compliance.keysRemoved} 個違禁鍵，改寫 ${compliance.keysRewritten} 個補充詞鍵`);
  console.log(`7. 異體字別名：新鍵 ${variants.keysAdded}，補上 Words.hk 義項的鍵 ${variants.keysMerged.length}（${sample(variants.keysMerged)}）`);
  console.log(`8. 普粵橋接詞字面粵拼：更新 ${bridge.updated} 條（清空非漢字模板 ${bridge.cleared} 條）`);
  console.log(`   鍵：${keysBefore.toLocaleString()} → ${Object.keys(dictionary).length.toLocaleString()}`);

  if (dryRun) {
    console.log('--dry-run：不寫檔。');
    return;
  }
  const tmp = `${dictPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dictionary, null, 2), 'utf8');
  fs.renameSync(tmp, dictPath);
  console.log(`💾 已寫入 ${path.relative(root, dictPath)}；接着請執行 npm run build:zh`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
