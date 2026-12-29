import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createToJyutpingLexicon } from '../src/content/to-jyutping-lite.js';
import { createCharConverter } from '../src/content/zh-translations.js';
import {
  segmentTextForFullPageRuby,
  lookupWordAtCursor,
  extractSubwordCandidates,
  createWordCostLookup,
  resolveLiteralJyutping,
} from '../src/content/cantonese-segmenter.js';
import { getAccurateOffset, scanInlineText, isForeignCjkLangTag, shouldSkipFullPageRubyElement } from '../src/content/dom.js';
import { parseFrequencyText, computeCanonicalWordCosts } from '../scripts/build-word-costs.js';
import { countCharReadings } from '../scripts/build-char-readings.js';

const WORD_COSTS_DATA = JSON.parse(fs.readFileSync(new URL('../word-costs.json', import.meta.url), 'utf8'));

const TRIE_TEXT = fs.readFileSync(new URL('../vendor/to-jyutping/trie.txt', import.meta.url), 'utf8');
const CHAR_MAP = JSON.parse(fs.readFileSync(new URL('../zh-hant-to-hans.json', import.meta.url), 'utf8'));
const lexicon = createToJyutpingLexicon(TRIE_TEXT);
const toSimplified = createCharConverter(CHAR_MAP);

describe('Stage 1: global full-page ruby segmenter (cantonese-segmenter)', () => {
  it('distinguishes multi-char context phrase matches from single-char defaults in to-jyutping', () => {
    const res = lexicon.getWithPhraseFlags('銀行行咗坐穩');
    // 銀行 (phrase), 行咗 (行 is single or phrase depending on trie, check flags accurately)
    assert.equal(Array.isArray(res), true);
    assert.equal(res.length, 6);
    assert.deepEqual(res[0], { char: '銀', reading: 'ngan4', isPhrase: true });
    assert.deepEqual(res[1], { char: '行', reading: 'hong4', isPhrase: true });
    // 坐穩 is not a multi-char entry in trie, so 坐 comes from single-char default (isPhrase: false)
    const coItem = res.find((x) => x.char === '坐');
    assert.equal(coItem.isPhrase, false);
  });

  it('filters out Mandarin-to-Cantonese bridge entries so 一杯水 never gets sot1 and 看電影 never gets tai2 hei3', () => {
    const mockDict = {
      一杯: {
        jyutping: 'sot1',
        english: ['普通話詞彙，對應地道粵語說法：shot'],
        entries: [{ id: 0, pronunciations: [{ jyutping: 'sot1' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：shot' }] }],
      },
      看電影: {
        jyutping: 'tai2 hei3',
        english: ['普通話詞彙，對應地道粵語說法：睇戲'],
        entries: [{ id: 0, pronunciations: [{ jyutping: 'tai2 hei3' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：睇戲' }] }],
      },
      一: { jyutping: 'jat1', entries: [{ id: 1, pronunciations: [{ jyutping: 'jat1' }] }] },
      杯: { jyutping: 'bui1', entries: [{ id: 2, pronunciations: [{ jyutping: 'bui1' }] }] },
      水: { jyutping: 'seoi2', entries: [{ id: 3, pronunciations: [{ jyutping: 'seoi2' }] }] },
      看: { jyutping: 'hon3', entries: [{ id: 4, pronunciations: [{ jyutping: 'hon3' }] }] },
      電影: { jyutping: 'din6 jing2', entries: [{ id: 5, pronunciations: [{ jyutping: 'din6 jing2' }] }] },
    };

    const cupSegs = segmentTextForFullPageRuby('一杯水', {
      dictionary: mockDict,
      toSimplified,
    });
    const cupSyls = cupSegs.filter((s) => s.type === 'ruby').flatMap((s) => s.chars.map((c) => c.jyutping));
    assert.deepEqual(cupSyls, ['jat1', 'bui1', 'seoi2']);

    const movieSegs = segmentTextForFullPageRuby('看電影', {
      dictionary: mockDict,
      toSimplified,
    });
    assert.deepEqual(
      movieSegs.filter((s) => s.type === 'ruby').map((s) => [s.word, s.chars.map((c) => c.jyutping).join(' ')]),
      [
        ['看', 'hon3'],
        ['電影', 'din6 jing2'],
      ]
    );
  });

  it('handles CJK Extension B surrogate-pair Cantonese words (𠺘口, 𠮶) without splitting code units', () => {
    const mockDict = {
      𠺘口: { jyutping: 'long2 hau2', entries: [{ id: 10, pronunciations: [{ jyutping: 'long2 hau2' }] }] },
      𠮶: { jyutping: 'go2', entries: [{ id: 11, pronunciations: [{ jyutping: 'go2' }] }] },
      個: { jyutping: 'go3', entries: [{ id: 12, pronunciations: [{ jyutping: 'go3' }] }] },
    };

    const segs = segmentTextForFullPageRuby('𠮶個𠺘口', {
      dictionary: mockDict,
      toSimplified,
    });
    const rubies = segs.filter((s) => s.type === 'ruby');
    assert.deepEqual(
      rubies.map((r) => [r.word, r.chars.map((c) => `${c.char}:${c.jyutping}`).join(',')]),
      [
        ['𠮶', '𠮶:go2'],
        ['個', '個:go3'],
        ['𠺘口', '𠺘:long2,口:hau2'],
      ]
    );
  });

  it('preserves colloquial Cantonese single-char frequencies (坐 co5, 嘩 waa3, 返 faan1) over literary single-char defaults while keeping phrase context (銀行 hong4, 開會 wui2)', () => {
    const mockDict = {
      坐: { entries: [{ id: 20, pronunciations: [{ jyutping: 'co5' }, { jyutping: 'zo6' }] }] },
      穩: { entries: [{ id: 21, pronunciations: [{ jyutping: 'wan2' }] }] },
      嘩: { entries: [{ id: 22, pronunciations: [{ jyutping: 'waa3' }, { jyutping: 'waa1' }] }] },
      返: { entries: [{ id: 23, pronunciations: [{ jyutping: 'faan1' }, { jyutping: 'faan2' }] }] },
      到: { entries: [{ id: 24, pronunciations: [{ jyutping: 'dou3' }] }] },
      銀: { entries: [{ id: 25, pronunciations: [{ jyutping: 'ngan4' }] }] },
      行: { entries: [{ id: 26, pronunciations: [{ jyutping: 'hang4' }, { jyutping: 'haang4' }, { jyutping: 'hong4' }] }] },
      開: { entries: [{ id: 27, pronunciations: [{ jyutping: 'hoi1' }] }] },
      會: { entries: [{ id: 28, pronunciations: [{ jyutping: 'wui5' }, { jyutping: 'wui2' }] }] },
    };
    const charReadings = {
      坐: { co5: 380, zo6: 12 },
      嘩: { waa3: 140, waa1: 8 },
      返: { faan1: 920, faan2: 15 },
      行: { hang4: 762, haang4: 429, hong4: 179 },
      會: { wui5: 1971, wui2: 671 },
    };

    const segs = segmentTextForFullPageRuby('嘩，坐穩返到銀行開會', {
      dictionary: mockDict,
      charReadings,
      getContextDetails: (s) => lexicon.getWithPhraseFlags(s),
      toSimplified,
    });
    const map = Object.fromEntries(
      segs.filter((s) => s.type === 'ruby').flatMap((s) => s.chars.map((c) => [c.char, c.jyutping]))
    );
    assert.equal(map['嘩'], 'waa3');
    assert.equal(map['坐'], 'co5');
    assert.equal(map['返'], 'faan1');
    assert.equal(map['行'], 'hong4');
    assert.equal(map['會'], 'wui2');
  });

  it('disambiguates 研究生命 and suppresses span-tearing 中聲 without breaking union compounds like 研究生院 or synthesizing unrecorded words', () => {
    const mockDict = {
      研究: { entries: [{ id: 30, pronunciations: [{ jyutping: 'jin4 gau3' }] }] },
      研究生: { entries: [{ id: 31, pronunciations: [{ jyutping: 'jin4 gau3 sang1' }] }] },
      研究生院: { entries: [{ id: 0, pronunciations: [{ jyutping: 'jin4 gau3 sang1 jyun2' }] }] },
      院: { entries: [{ id: 32, pronunciations: [{ jyutping: 'jyun2' }] }] },
      生命: { entries: [{ id: 33, pronunciations: [{ jyutping: 'sang1 ming6' }] }] },
      命: { entries: [{ id: 34, pronunciations: [{ jyutping: 'ming6' }] }] },
      中聲: { entries: [{ id: 0, pronunciations: [{ jyutping: 'zung1 sing1' }] }] },
      口: { entries: [{ id: 35, pronunciations: [{ jyutping: 'hau2' }] }] },
      中: { entries: [{ id: 36, pronunciations: [{ jyutping: 'zung1' }] }] },
      聲: { entries: [{ id: 37, pronunciations: [{ jyutping: 'sing1' }] }] },
    };

    const segLife = segmentTextForFullPageRuby('研究生命', { dictionary: mockDict, toSimplified });
    assert.deepEqual(segLife.filter((s) => s.type === 'ruby').map((s) => s.word), ['研究', '生命']);

    const segSchool = segmentTextForFullPageRuby('研究生院', { dictionary: mockDict, toSimplified });
    assert.deepEqual(segSchool.filter((s) => s.type === 'ruby').map((s) => s.word), ['研究生院']);

    // 口中聲聲: neither 口中 nor 聲聲 is in mockDict; must NOT synthesize unrecorded words and must NOT match 中聲!
    const segVoice = segmentTextForFullPageRuby('口中聲聲', { dictionary: mockDict, toSimplified });
    assert.deepEqual(segVoice.filter((s) => s.type === 'ruby').map((s) => s.word), ['口', '中', '聲', '聲']);
  });
});

describe('Stage 2: global hover lookup, subwords, and Extension B DOM hit-testing', () => {
  const hoverDict = {
    冰淇淋: {
      jyutping: 'syut3 gou1',
      english: ['普通話詞彙，對應地道粵語說法：雪糕'],
      entries: [{ id: 0, pronunciations: [{ jyutping: 'syut3 gou1' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：雪糕' }] }],
    },
    怂了: {
      jyutping: 'ngaau4 dai2',
      english: ['普通話詞彙，對應地道粵語說法：淆底'],
      entries: [{ id: 0, pronunciations: [{ jyutping: 'ngaau4 dai2' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：淆底' }] }],
    },
    怂: { entries: [{ id: 0, pronunciations: [{ jyutping: 'sung2' }] }] },
    了: { entries: [{ id: 1, pronunciations: [{ jyutping: 'liu5' }] }] },
    怎麼會: {
      jyutping: 'bin1 dou6',
      english: ['普通話詞彙，對應地道粵語說法：邊度、點解'],
      entries: [{ id: 0, pronunciations: [{ jyutping: 'bin1 dou6' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：邊度、點解' }] }],
    },
    怎麼: { entries: [{ id: 2, pronunciations: [{ jyutping: 'zam2 mo1' }] }] },
    會: { entries: [{ id: 3, pronunciations: [{ jyutping: 'wui5' }] }] },
    研究: { entries: [{ id: 30, pronunciations: [{ jyutping: 'jin4 gau3' }] }] },
    研究生: { entries: [{ id: 31, pronunciations: [{ jyutping: 'jin4 gau3 sang1' }] }] },
    研究生院: { entries: [{ id: 0, pronunciations: [{ jyutping: 'jin4 gau3 sang1 jyun2' }] }] },
    院: { entries: [{ id: 32, pronunciations: [{ jyutping: 'jyun2' }] }] },
    生命: { entries: [{ id: 33, pronunciations: [{ jyutping: 'sang1 ming6' }] }] },
    命: { entries: [{ id: 34, pronunciations: [{ jyutping: 'ming6' }] }] },
    中聲: { entries: [{ id: 0, pronunciations: [{ jyutping: 'zung1 sing1' }] }] },
    中: { entries: [{ id: 36, pronunciations: [{ jyutping: 'zung1' }] }] },
    聲: { entries: [{ id: 37, pronunciations: [{ jyutping: 'sing1' }] }] },
    𠺘口盅: { entries: [{ id: 40, pronunciations: [{ jyutping: 'long2 hau2 zung1' }] }] },
    𠺘口: { entries: [{ id: 41, pronunciations: [{ jyutping: 'long2 hau2' }] }] },
    𠺘: { entries: [{ id: 42, pronunciations: [{ jyutping: 'long2' }] }] },
    口: { entries: [{ id: 43, pronunciations: [{ jyutping: 'hau2' }] }] },
    盅: { entries: [{ id: 44, pronunciations: [{ jyutping: 'zung1' }] }] },
    𠮶: { entries: [{ id: 45, pronunciations: [{ jyutping: 'go2' }] }] },
    打邊爐: { entries: [{ id: 50, pronunciations: [{ jyutping: 'daa2 bin1 lou4' }] }] },
    邊: { entries: [{ id: 51, pronunciations: [{ jyutping: 'bin1' }] }] },
    返工: { entries: [{ id: 52, pronunciations: [{ jyutping: 'faan1 gung1' }] }] },
  };

  it('preserves Mandarin bridge entries (冰淇淋, 怂了, 怎麼會) in hover lookup without breaking them at ICU boundaries', () => {
    assert.equal(lookupWordAtCursor('冰淇淋和西瓜', { dictionary: hoverDict, toSimplified })?.word, '冰淇淋');
    assert.equal(lookupWordAtCursor('怂了不敢去', { dictionary: hoverDict, toSimplified })?.word, '怂了');
    assert.equal(lookupWordAtCursor('怎麼會情動', { dictionary: hoverDict, toSimplified })?.word, '怎麼會');
  });

  it('never lets a trailing Mandarin bridge entry (大的 -> 大粒) hijack a valid prefix word (宏大 in 宏大的主题)', () => {
    const d = {
      ...hoverDict,
      宏大: { entries: [{ id: 0, pronunciations: [{ jyutping: 'wang4 daai6' }], defs: [{ yue: '', eng: 'great; grand' }] }] },
      宏: { entries: [{ id: 86885, pronunciations: [{ jyutping: 'wang4' }], defs: [{ yue: '闊；大', eng: 'wide' }] }] },
      大的: {
        jyutping: 'daai6 nap1',
        english: ['普通話詞彙，對應地道粵語說法：大粒'],
        entries: [{ id: 0, pronunciations: [{ jyutping: 'daai6 nap1' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：大粒' }] }],
      },
      的: { entries: [{ id: 69904, pronunciations: [{ jyutping: 'dik1' }] }] },
      主题: { entries: [{ id: 89594, pronunciations: [{ jyutping: 'zyu2 tai4' }] }] },
    };
    assert.equal(lookupWordAtCursor('宏大的主题', { dictionary: d, toSimplified })?.word, '宏大');
    assert.equal(lookupWordAtCursor('宏大的主题', { dictionary: d, toSimplified: null })?.word, '宏大');
    // Directly hovering '大的' at its own start still matches the bridge entry
    assert.equal(lookupWordAtCursor('大的主题', { dictionary: d, toSimplified })?.word, '大的');
  });

  it('disambiguates prefix traps (研究生命 -> 研究) while preserving union compounds (研究生院) and blocking span-tearing rare words (中聲 -> 中)', () => {
    assert.equal(lookupWordAtCursor('研究生命的奧秘', { dictionary: hoverDict, toSimplified })?.word, '研究');
    assert.equal(lookupWordAtCursor('生命的奧秘', { dictionary: hoverDict, toSimplified })?.word, '生命');
    assert.equal(lookupWordAtCursor('研究生院', { dictionary: hoverDict, toSimplified })?.word, '研究生院');
    assert.equal(lookupWordAtCursor('中聲聲別了', { dictionary: hoverDict, toSimplified })?.word, '中');
  });

  it('matches Extension B Cantonese words and returns UTF-16 code unit length for DOM Range compatibility', () => {
    const m1 = lookupWordAtCursor('𠺘口呀', { dictionary: hoverDict, toSimplified });
    assert.equal(m1?.word, '𠺘口');
    assert.equal(m1?.length, '𠺘口'.length); // 3 UTF-16 code units (2 for 𠺘 + 1 for 口)

    const m2 = lookupWordAtCursor('𠮶個人', { dictionary: hoverDict, toSimplified });
    assert.equal(m2?.word, '𠮶');
    assert.equal(m2?.length, '𠮶'.length); // 2 UTF-16 code units

    assert.equal(lookupWordAtCursor('lift 返工', { dictionary: hoverDict, toSimplified }), null);
    assert.equal(lookupWordAtCursor('返工好攰', { dictionary: hoverDict, toSimplified })?.word, '返工');
    assert.equal(lookupWordAtCursor('打邊爐好冇', { dictionary: hoverDict, toSimplified })?.word, '打邊爐');
    assert.equal(lookupWordAtCursor('邊爐好冇', { dictionary: hoverDict, toSimplified })?.word, '邊');
  });

  it('extracts subword candidates by Unicode code points so Extension B surrogate pairs are never sliced in half', () => {
    assert.deepEqual(extractSubwordCandidates('𠺘口盅', hoverDict), ['𠺘口盅', '𠺘口', '𠺘', '口', '盅']);
    assert.deepEqual(extractSubwordCandidates('𠮶', hoverDict), []);
  });

  it('getAccurateOffset hits Extension B surrogate-pair characters and always returns the high-surrogate start UTF-16 index', () => {
    // Text: 'A𠺘口' -> UTF-16 indices: 'A'=0, '𠺘'=[1,3), '口'=[3,4)
    const textNode = { textContent: 'A𠺘口' };
    const origDoc = globalThis.document;
    let curStart = 0;
    let curEnd = 0;
    globalThis.document = {
      createRange() {
        return {
          setStart(_node, s) { curStart = s; },
          setEnd(_node, e) { curEnd = e; },
          getClientRects() {
            // Only full valid characters produce a non-empty bounding box: '𠺘' is [1, 3), '口' is [3, 4)
            if (curStart === 1 && curEnd === 3) return [{ left: 10, right: 30, top: 0, bottom: 20, width: 20, height: 20 }];
            if (curStart === 3 && curEnd === 4) return [{ left: 30, right: 50, top: 0, bottom: 20, width: 20, height: 20 }];
            return [];
          },
        };
      },
    };
    try {
      // Hovering over '𠺘' (x=20, y=10) when caretHint is 1 (high surrogate), 2 (low surrogate), or 3 (after '𠺘')
      assert.equal(getAccurateOffset(textNode, 20, 10, 1), 1);
      assert.equal(getAccurateOffset(textNode, 20, 10, 2), 1);
      assert.equal(getAccurateOffset(textNode, 20, 10, 3), 1);
      // Full scan without caretHint
      assert.equal(getAccurateOffset(textNode, 20, 10), 1);
      assert.equal(getAccurateOffset(textNode, 40, 10), 3);
    } finally {
      globalThis.document = origDoc;
    }
  });
});

describe('Log-Probability Viterbi engine (word-costs.json, zero hand-tuned heuristics)', () => {
  const wordCosts = createWordCostLookup(WORD_COSTS_DATA);

  it('computes deduplicated canonical word costs from Rime Cantonese and Jieba frequency tables', () => {
    const yue = parseFrequencyText('係\t500000\n好\t200000\n冇癮\t5000\n好冇\t20000\n');
    const zh = parseFrequencyText('宏大 8000 a\n研究 50000 vn\n');
    const miniDict = {
      宏大: { traditional: '宏大', simplified: '宏大', entries: [{ id: 0 }] },
      研究: { traditional: '研究', simplified: '研究', entries: [{ id: 77283 }] },
      好冇: { traditional: '好冇', simplified: '好冇', entries: [{ id: 102313 }] },
      冇癮: { traditional: '冇癮', simplified: '冇瘾', entries: [{ id: 80891 }] },
      冇瘾: { traditional: '冇癮', simplified: '冇瘾', entries: [{ id: 80891 }] },
    };
    const built = computeCanonicalWordCosts(miniDict, yue, zh);
    const lookup = createWordCostLookup(built);
    // Simplified alias '冇瘾' inherits canonical '冇癮' cost automatically
    assert.equal(lookup('冇瘾', miniDict['冇瘾']), lookup('冇癮', miniDict['冇癮']));
    // High-frequency word has strictly lower cost than lower-frequency word
    assert.ok(lookup('研究', miniDict['研究']) < lookup('宏大', miniDict['宏大']));
  });

  it('solves overlapping Cantonese ambiguity (真係好冇癮 -> 真係 / 好 / 冇癮) and classic cases purely via log-probabilities without Intl.Segmenter', () => {
    const d = {
      真係: { traditional: '真係', entries: [{ id: 1, pronunciations: [{ jyutping: 'zan1 hai6' }] }] },
      真: { traditional: '真', entries: [{ id: 2, pronunciations: [{ jyutping: 'zan1' }] }] },
      係: { traditional: '係', entries: [{ id: 3, pronunciations: [{ jyutping: 'hai6' }] }] },
      好冇: { traditional: '好冇', entries: [{ id: 102313, pronunciations: [{ jyutping: 'hou2 mou5' }] }] },
      冇癮: { traditional: '冇癮', entries: [{ id: 80891, pronunciations: [{ jyutping: 'mou5 jan5' }] }] },
      好: { traditional: '好', entries: [{ id: 4, pronunciations: [{ jyutping: 'hou2' }] }] },
      冇: { traditional: '冇', entries: [{ id: 5, pronunciations: [{ jyutping: 'mou5' }] }] },
      癮: { traditional: '癮', entries: [{ id: 6, pronunciations: [{ jyutping: 'jan5' }] }] },
      研究: { traditional: '研究', entries: [{ id: 30, pronunciations: [{ jyutping: 'jin4 gau3' }] }] },
      研究生: { traditional: '研究生', entries: [{ id: 31, pronunciations: [{ jyutping: 'jin4 gau3 sang1' }] }] },
      研究生院: { traditional: '研究生院', entries: [{ id: 0, pronunciations: [{ jyutping: 'jin4 gau3 sang1 jyun2' }] }] },
      生命: { traditional: '生命', entries: [{ id: 33, pronunciations: [{ jyutping: 'sang1 ming6' }] }] },
      命: { traditional: '命', entries: [{ id: 34, pronunciations: [{ jyutping: 'ming6' }] }] },
      院: { traditional: '院', entries: [{ id: 32, pronunciations: [{ jyutping: 'jyun2' }] }] },
      中聲: { traditional: '中聲', entries: [{ id: 0, pronunciations: [{ jyutping: 'zung1 sing1' }] }] },
      口: { traditional: '口', entries: [{ id: 35, pronunciations: [{ jyutping: 'hau2' }] }] },
      中: { traditional: '中', entries: [{ id: 36, pronunciations: [{ jyutping: 'zung1' }] }] },
      聲: { traditional: '聲', entries: [{ id: 37, pronunciations: [{ jyutping: 'sing1' }] }] },
      係噉: { traditional: '係噉', entries: [{ id: 99, pronunciations: [{ jyutping: 'hai6 gam2' }] }] },
      噉: { traditional: '噉', entries: [{ id: 98, pronunciations: [{ jyutping: 'gam2' }] }] },
    };

    // Pass ONLY wordCosts (no toSimplified / no ICU!):
    const segBoring = segmentTextForFullPageRuby('真係好冇癮', { dictionary: d, getWordCost: wordCosts });
    assert.deepEqual(segBoring.filter((s) => s.type === 'ruby').map((s) => s.word), ['真係', '好', '冇癮']);

    const segLife = segmentTextForFullPageRuby('研究生命', { dictionary: d, getWordCost: wordCosts });
    assert.deepEqual(segLife.filter((s) => s.type === 'ruby').map((s) => s.word), ['研究', '生命']);

    const segVoice = segmentTextForFullPageRuby('口中聲聲', { dictionary: d, getWordCost: wordCosts });
    assert.deepEqual(segVoice.filter((s) => s.type === 'ruby').map((s) => s.word), ['口', '中', '聲', '聲']);

    // Hover disambiguation + Zhongwen/Yomitan non-self-split invariant:
    assert.equal(lookupWordAtCursor('好冇癮', { dictionary: d, getWordCost: wordCosts })?.word, '好');
    assert.equal(lookupWordAtCursor('冇癮', { dictionary: d, getWordCost: wordCosts })?.word, '冇癮');
    assert.equal(lookupWordAtCursor('研究生命', { dictionary: d, getWordCost: wordCosts })?.word, '研究');
    assert.equal(lookupWordAtCursor('研究生院', { dictionary: d, getWordCost: wordCosts })?.word, '研究生院');
    assert.equal(lookupWordAtCursor('中聲聲', { dictionary: d, getWordCost: wordCosts })?.word, '中');
    // Curated Words.hk phrase '係噉' hovered directly never self-splits into '係' + '噉'
    assert.equal(lookupWordAtCursor('係噉', { dictionary: d, getWordCost: wordCosts })?.word, '係噉');
  });

  it('scans across fragmented adjacent Text nodes and inline spans (streaming AI / Wikipedia DOM) while stopping at block or <br> boundaries', () => {
    // Helper to build minimal DOM tree for Node unit testing
    const mkText = (str) => ({ nodeType: 3, textContent: str, parentNode: null, nextSibling: null });
    const mkEl = (tag, children = []) => {
      const el = { nodeType: 1, tagName: tag.toUpperCase(), childNodes: children, firstChild: children[0] || null, parentNode: null, nextSibling: null };
      for (let i = 0; i < children.length; i++) {
        children[i].parentNode = el;
        children[i].nextSibling = children[i + 1] || null;
      }
      return el;
    };

    const d = {
      研究者: { traditional: '研究者', entries: [{ id: 0, pronunciations: [{ jyutping: 'jin4 gau3 ze2' }] }] },
      研究: { traditional: '研究', entries: [{ id: 77283, pronunciations: [{ jyutping: 'jin4 gau3' }] }] },
      者: { traditional: '者', entries: [{ id: 1, pronunciations: [{ jyutping: 'ze2' }] }] },
      们: { traditional: '們', entries: [{ id: 2, pronunciations: [{ jyutping: 'mun4' }] }] },
    };

    // 1. Streaming LLM split Text nodes: #text("...。研究") + #text("者们普遍认为")
    const t1 = mkText('或其组成部分是如何产生的。研究');
    const t2 = mkText('者们普遍认为，目前');
    mkEl('p', [t1, t2]);

    const scan1 = scanInlineText(t1, 13, 24);
    assert.equal(scan1.text, '研究者们普遍认为，目前');
    const match1 = lookupWordAtCursor(scan1.text, { dictionary: d, getWordCost: wordCosts });
    assert.equal(match1?.word, '研究者');
    assert.deepEqual(scan1.resolveEnd(match1.length), { node: t2, offset: 1 });

    // 2. Inline <span> wrapper: <p><span>研究</span>者们</p>
    const sText = mkText('研究');
    const span = mkEl('span', [sText]);
    const afterSpan = mkText('者们');
    mkEl('p', [span, afterSpan]);

    const scan2 = scanInlineText(sText, 0, 24);
    assert.equal(scan2.text, '研究者们');
    assert.deepEqual(scan2.resolveEnd(3), { node: afterSpan, offset: 1 });

    // 3. Block boundary (<p>...</p><p>...</p>) and <br> boundary MUST NOT cross
    const p1Text = mkText('研究');
    const p2Text = mkText('者们');
    mkEl('div', [mkEl('p', [p1Text]), mkEl('p', [p2Text])]);
    assert.equal(scanInlineText(p1Text, 0, 24).text, '研究');

    const brLeft = mkText('研究');
    const brRight = mkText('者们');
    mkEl('p', [brLeft, mkEl('br'), brRight]);
    assert.equal(scanInlineText(brLeft, 0, 24).text, '研究');
  });

  it('resolves literal Cantonese Jyutping for Mandarin bridge headwords (怎麼會 -> zam2 mo1 wui5 instead of bin1 dou6)', () => {
    const d = {
      怎麼會: {
        traditional: '怎麼會',
        jyutping: 'bin1 dou6',
        cantonese: ['邊度', '點解', '冇理由', '邊會'],
        english: ['普通話詞彙，對應地道粵語說法：邊度、點解、冇理由、邊會'],
        entries: [{ id: 0, pronunciations: [{ jyutping: 'bin1 dou6' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：邊度、點解、冇理由、邊會' }] }],
      },
      怎麼: { entries: [{ id: 87421, pronunciations: [{ jyutping: 'zam2 mo1' }] }] },
      會: { entries: [{ id: 60001, pronunciations: [{ jyutping: 'wui5' }] }] },
      看電影: {
        traditional: '看電影',
        jyutping: 'tai2 hei3',
        cantonese: ['睇戲'],
        english: ['普通話詞彙，對應地道粵語說法：睇戲'],
        entries: [{ id: 0, pronunciations: [{ jyutping: 'tai2 hei3' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：睇戲' }] }],
      },
      看: { entries: [{ id: 60002, pronunciations: [{ jyutping: 'hon3' }] }] },
      電影: { entries: [{ id: 60003, pronunciations: [{ jyutping: 'din6 jing2' }] }] },
      相: { entries: [{ id: 60004, pronunciations: [{ jyutping: 'soeng1' }] }] },
      見: { entries: [{ id: 60005, pronunciations: [{ jyutping: 'gin3' }] }] },
      易: { entries: [{ id: 60006, pronunciations: [{ jyutping: 'ji6' }] }] },
      同: { entries: [{ id: 60007, pronunciations: [{ jyutping: 'tung4' }] }] },
      住: { entries: [{ id: 60008, pronunciations: [{ jyutping: 'zyu6' }] }] },
      難: { entries: [{ id: 60009, pronunciations: [{ jyutping: 'naan4' }] }] },
    };
    const opts = {
      dictionary: d,
      getWordCost: createWordCostLookup(WORD_COSTS_DATA),
      getContextDetails: (s) => lexicon.getWithPhraseFlags(s),
    };
    assert.equal(resolveLiteralJyutping('怎麼會', opts), 'zam2 mo1 wui5');
    assert.equal(resolveLiteralJyutping('看電影', opts), 'hon3 din6 jing2');
    assert.equal(resolveLiteralJyutping('相見易，同住難', opts), 'soeng1 gin3 ji6 tung4 zyu6 naan4');
    // 含省略號或純西文／數字的模板詞條不輸出殘缺讀音
    assert.equal(resolveLiteralJyutping('⋯得要死', opts), '');
    assert.equal(resolveLiteralJyutping('Wi-Fi', opts), '');
  });

  it('wires getEffectiveEntryJyutping in content script so both compact and full popups display literal Cantonese Jyutping on bridge words', () => {
    const src = fs.readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
    assert.match(src, /function getEffectiveEntryJyutping\(/);
    assert.doesNotMatch(src, /if \(isMandarinBridgeEntry\(entry\)\) return '';/);
  });

  it('disambiguates clause-final particles (吧 baa6, 呢 ne1, SWC 嗎 maa1) and SWC post-verbal aspect (着/著 zoek6) without breaking colloquial 呢個/酒吧/着衫', () => {
    const d = {
      放棄: { entries: [{ id: 1, pronunciations: [{ jyutping: 'fong3 hei3' }] }] },
      理想: { entries: [{ id: 2, pronunciations: [{ jyutping: 'lei5 soeng2' }] }] },
      吧: { entries: [{ id: 3, pronunciations: [{ jyutping: 'baa1' }, { jyutping: 'baa6' }] }] },
      酒吧: { entries: [{ id: 4, pronunciations: [{ jyutping: 'zau2 baa1' }] }] },
      點算: { entries: [{ id: 5, pronunciations: [{ jyutping: 'dim2 syun3' }] }] },
      好: { entries: [{ id: 6, pronunciations: [{ jyutping: 'hou2' }] }] },
      呢: { entries: [{ id: 7, pronunciations: [{ jyutping: 'ni1' }, { jyutping: 'ne1' }] }] },
      本: { entries: [{ id: 8, pronunciations: [{ jyutping: 'bun2' }] }] },
      書: { entries: [{ id: 9, pronunciations: [{ jyutping: 'syu1' }] }] },
      他: { entries: [{ id: 10, pronunciations: [{ jyutping: 'taa1' }] }] },
      在: { entries: [{ id: 11, pronunciations: [{ jyutping: 'zoi6' }] }] },
      看: { entries: [{ id: 12, pronunciations: [{ jyutping: 'hon3' }] }] },
      着: { entries: [{ id: 13, pronunciations: [{ jyutping: 'zoek3' }, { jyutping: 'zoek6' }] }] },
      唔: { entries: [{ id: 14, pronunciations: [{ jyutping: 'm4' }] }] },
      鞋: { entries: [{ id: 15, pronunciations: [{ jyutping: 'haai4' }] }] },
      你: { entries: [{ id: 16, pronunciations: [{ jyutping: 'nei5' }] }] },
      了: { entries: [{ id: 17, pronunciations: [{ jyutping: 'liu5' }] }] },
      嗎: { entries: [{ id: 18, pronunciations: [{ jyutping: 'maa3' }, { jyutping: 'maa1' }] }] },
    };
    const counts = {
      吧: { baa1: 42, baa6: 4 },
      呢: { ni1: 1700, ne1: 210 },
      着: { zoek3: 120, zoek6: 26 },
      嗎: { maa3: 14, maa1: 3 },
    };
    const run = (txt) =>
      segmentTextForFullPageRuby(txt, {
        dictionary: d,
        getWordCost: createWordCostLookup(WORD_COSTS_DATA),
        getCharReadingCounts: (ch) => counts[ch] || null,
        getContextDetails: (s) => lexicon.getWithPhraseFlags(s),
      })
        .filter((s) => s.type === 'ruby')
        .flatMap((s) => s.chars.map((c) => `${c.char}:${c.jyutping}`))
        .join(' ');

    assert.match(run('放棄理想吧'), /吧:baa6$/);
    assert.match(run('酒吧'), /吧:baa1$/);
    assert.match(run('點算好呢？'), /呢:ne1$/);
    assert.match(run('呢本書'), /^呢:ni1 /);
    assert.match(run('他在看着你。'), /着:zoek6/);
    assert.match(run('唔好唔着鞋'), /着:zoek3/);
    assert.match(run('你看了嗎？'), /嗎:maa1$/);
  });

  it('calibrates uncurated id=0 supplement multi-char tones and filters compositional false-compounds (嘅嘢, non-metropolis 都會) while keeping hover lookup intact', () => {
    const d = {
      㗎喇: { traditional: '㗎喇', entries: [{ id: 0, pronunciations: [{ jyutping: 'gaa2 laa1' }] }] },
      唔會: { traditional: '唔會', entries: [{ id: 0, pronunciations: [{ jyutping: 'm4 wui2' }] }] },
      嚟㗎: { traditional: '嚟㗎', entries: [{ id: 0, pronunciations: [{ jyutping: 'lai2 gaa2' }] }] },
      成個: { traditional: '成個', entries: [{ id: 0, pronunciations: [{ jyutping: 'sing4 go3' }] }] },
      㗎啦: { traditional: '㗎啦', entries: [{ id: 0, pronunciations: [{ jyutping: 'gaa3 laa4' }] }] },
      過嚟: { traditional: '過嚟', entries: [{ id: 0, pronunciations: [{ jyutping: 'gwo3 lai2' }] }] },
      畀佢: { traditional: '畀佢', entries: [{ id: 0, pronunciations: [{ jyutping: 'bei2 keoi4' }] }] },
      朝朝: { traditional: '朝朝', entries: [{ id: 0, pronunciations: [{ jyutping: 'ciu4 ciu4' }] }] },
      呢樣: { traditional: '呢樣', entries: [{ id: 0, pronunciations: [{ jyutping: 'nei4 joeng6' }] }] },
      研究生院: { traditional: '研究生院', entries: [{ id: 0, pronunciations: [{ jyutping: 'jin4 gau3 sang1 jyun2' }] }] },
      微生態: { traditional: '微生態', entries: [{ id: 0, pronunciations: [{ jyutping: 'mei4 sang1 taai3' }] }] },
      都會: { traditional: '都會', entries: [{ id: 70301, pronunciations: [{ jyutping: 'dou1 wui6' }] }] },
      嘅嘢: { traditional: '嘅嘢', entries: [{ id: 97144, pronunciations: [{ jyutping: 'ge2 je5' }] }] },
      我: { traditional: '我', entries: [{ id: 1, pronunciations: [{ jyutping: 'ngo5' }] }] },
      都: { traditional: '都', entries: [{ id: 2, pronunciations: [{ jyutping: 'dou1' }] }] },
      會: { traditional: '會', entries: [{ id: 3, pronunciations: [{ jyutping: 'wui5' }, { jyutping: 'wui2' }, { jyutping: 'wui6' }] }] },
      堅持: { traditional: '堅持', entries: [{ id: 4, pronunciations: [{ jyutping: 'gin1 ci4' }] }] },
      好食: { traditional: '好食', entries: [{ id: 5, pronunciations: [{ jyutping: 'hou2 sik6' }] }] },
      嘅: { traditional: '嘅', entries: [{ id: 6, pronunciations: [{ jyutping: 'ge3' }, { jyutping: 'ge2' }] }] },
      嘢: { traditional: '嘢', entries: [{ id: 7, pronunciations: [{ jyutping: 'je5' }] }] },
      國際: { traditional: '國際', entries: [{ id: 8, pronunciations: [{ jyutping: 'gwok3 zai3' }] }] },
      大: { traditional: '大', entries: [{ id: 9, pronunciations: [{ jyutping: 'daai6' }] }] },
      新: { traditional: '新', entries: [{ id: 10, pronunciations: [{ jyutping: 'san1' }] }] },
      區: { traditional: '區', entries: [{ id: 11, pronunciations: [{ jyutping: 'keoi1' }] }] },
      請: { traditional: '請', entries: [{ id: 12, pronunciations: [{ jyutping: 'ceng2' }, { jyutping: 'cing2' }] }] },
      你: { traditional: '你', entries: [{ id: 13, pronunciations: [{ jyutping: 'nei5' }] }] },
      食: { traditional: '食', entries: [{ id: 14, pronunciations: [{ jyutping: 'sik6' }] }] },
      不要: { traditional: '不要', entries: [{ id: 15, pronunciations: [{ jyutping: 'bat1 jiu3' }] }] },
      在: { traditional: '在', entries: [{ id: 16, pronunciations: [{ jyutping: 'zoi6' }] }] },
      此: { traditional: '此', entries: [{ id: 17, pronunciations: [{ jyutping: 'ci2' }] }] },
      吸煙: { traditional: '吸煙', entries: [{ id: 18, pronunciations: [{ jyutping: 'kap1 jin1' }] }] },
    };
    const counts = {
      㗎: { gaa3: 2239, gaa2: 25 },
      喇: { laa3: 1788, laa1: 54 },
      嚟: { lai4: 1619, lei4: 392, lai2: 3 },
      啦: { laa1: 2026, laa4: 2 },
      佢: { keoi5: 8698 },
      呢: { ni1: 3482, ne1: 260 },
      會: { wui5: 1971, wui2: 120, wui6: 40 },
      嘅: { ge3: 5200, ge2: 80 },
      生: { saang1: 142, sang1: 61 },
      院: { jyun2: 120, jyun6: 35 },
      請: { ceng2: 180, cing2: 45 },
    };
    const segPairs = (txt) =>
      segmentTextForFullPageRuby(txt, {
        dictionary: d,
        getWordCost: wordCosts,
        getCharReadingCounts: (ch) => counts[ch] || null,
        getContextDetails: (s) => lexicon.getWithPhraseFlags(s),
        toSimplified,
      })
        .filter((s) => s.type === 'ruby')
        .map((s) => [s.word, s.chars.map((c) => c.jyutping).join(' ')]);

    // 1) id=0 supplement multi-char compounds stay word-grouped while fixing quirky CC-Canto tones
    assert.deepEqual(segPairs('㗎喇'), [['㗎喇', 'gaa3 laa3']]);
    assert.deepEqual(segPairs('唔會'), [['唔會', 'm4 wui5']]);
    assert.deepEqual(segPairs('嚟㗎'), [['嚟㗎', 'lai4 gaa3']]);
    assert.deepEqual(segPairs('成個'), [['成個', 'seng4 go3']]);
    assert.deepEqual(segPairs('㗎啦'), [['㗎啦', 'gaa3 laa1']]);
    assert.deepEqual(segPairs('過嚟'), [['過嚟', 'gwo3 lai4']]);
    assert.deepEqual(segPairs('畀佢'), [['畀佢', 'bei2 keoi5']]);
    assert.deepEqual(segPairs('朝朝'), [['朝朝', 'ziu1 ziu1']]);
    assert.deepEqual(segPairs('呢樣'), [['呢樣', 'ni1 joeng6']]);
    // Valid union and literary id=0 compounds are preserved intact
    assert.deepEqual(segPairs('研究生院'), [['研究生院', 'jin4 gau3 sang1 jyun2']]);
    assert.deepEqual(segPairs('微生態'), [['微生態', 'mei4 sang1 taai3']]);

    // 2) Compositional false-compounds excluded in running text, preserved in metropolis contexts & hover lookup
    assert.deepEqual(segPairs('好食嘅嘢我都會堅持'), [
      ['好食', 'hou2 sik6'],
      ['嘅', 'ge3'],
      ['嘢', 'je5'],
      ['我', 'ngo5'],
      ['都', 'dou1'],
      ['會', 'wui5'],
      ['堅持', 'gin1 ci4'],
    ]);
    assert.deepEqual(segPairs('國際大都會'), [
      ['國際', 'gwok3 zai3'],
      ['大', 'daai6'],
      ['都會', 'dou1 wui6'],
    ]);
    assert.deepEqual(segPairs('都會區'), [
      ['都會', 'dou1 wui6'],
      ['區', 'keoi1'],
    ]);
    assert.equal(lookupWordAtCursor('都會', { dictionary: d, getWordCost: wordCosts })?.word, '都會');
    assert.equal(lookupWordAtCursor('嘅嘢', { dictionary: d, getWordCost: wordCosts })?.word, '嘅嘢');

    // 3) Written Chinese polite 請 -> cing2 vs colloquial 請 -> ceng2
    assert.deepEqual(segPairs('請你食好食嘅嘢')[0], ['請', 'ceng2']);
    assert.deepEqual(segPairs('請不要在此吸煙。')[0], ['請', 'cing2']);
  });

  it('computes residual-conditioned character readings so compound-bound morphemes (行為 hang4/wai4) do not drown standalone usage (行 haang4, 為 wai6)', () => {
    const mkLine = (pairs) => ({
      R: pairs.map(([ch, jp]) => ({ W: [[['N', ch]], [jp]] })),
    });
    const entries = [
      {
        i: 10,
        d: [
          {
            eg: [
              // 5 compound occurrences of 行為 (hang4 wai4) + 3 standalone occurrences of 行 (haang4) and 為 (wai6)
              { y: mkLine([['行', 'hang4'], ['為', 'wai4']]), z: null },
              { y: mkLine([['行', 'hang4'], ['為', 'wai4']]), z: null },
              { y: mkLine([['行', 'hang4'], ['為', 'wai4']]), z: null },
              { y: mkLine([['行', 'hang4'], ['為', 'wai4']]), z: null },
              { y: mkLine([['行', 'hang4'], ['為', 'wai4']]), z: null },
              { y: mkLine([['慢', 'maan6'], ['行', 'haang4']]), z: null },
              { y: mkLine([['再', 'zoi3'], ['行', 'haang4']]), z: null },
              { y: mkLine([['快', 'faai3'], ['行', 'haang4']]), z: null },
              { y: mkLine([['為', 'wai6'], ['你', 'nei5']]), z: null },
              { y: mkLine([['為', 'wai6'], ['佢', 'keoi5']]), z: null },
              { y: mkLine([['為', 'wai6'], ['乜', 'mat1']]), z: null },
            ],
          },
        ],
      },
    ];
    const residualDict = {
      行為: { traditional: '行為', entries: [{ id: 10, pronunciations: [{ jyutping: 'hang4 wai4' }] }] },
      行: { traditional: '行', entries: [{ id: 11, pronunciations: [{ jyutping: 'hang4' }, { jyutping: 'haang4' }] }] },
      為: { traditional: '為', entries: [{ id: 12, pronunciations: [{ jyutping: 'wai4' }, { jyutping: 'wai6' }] }] },
      慢: { traditional: '慢', entries: [{ id: 13, pronunciations: [{ jyutping: 'maan6' }] }] },
      再: { traditional: '再', entries: [{ id: 14, pronunciations: [{ jyutping: 'zoi3' }] }] },
      快: { traditional: '快', entries: [{ id: 15, pronunciations: [{ jyutping: 'faai3' }] }] },
      你: { traditional: '你', entries: [{ id: 16, pronunciations: [{ jyutping: 'nei5' }] }] },
      佢: { traditional: '佢', entries: [{ id: 17, pronunciations: [{ jyutping: 'keoi5' }] }] },
      乜: { traditional: '乜', entries: [{ id: 18, pronunciations: [{ jyutping: 'mat1' }] }] },
    };
    const out = countCharReadings(entries, {
      dictionary: residualDict,
      getWordCost: wordCosts,
    });
    assert.ok((out['行'].haang4 || 0) > (out['行'].hang4 || 0), `expected haang4 > hang4, got ${JSON.stringify(out['行'])}`);
    assert.ok((out['為'].wai6 || 0) > (out['為'].wai4 || 0), `expected wai6 > wai4, got ${JSON.stringify(out['為'])}`);
  });
});

describe('Full-page Ruby DOM hygiene borrowed from CanCLID/inject-jyutping (copy-safe data-rt & foreign CJK filtering)', () => {
  it('identifies foreign CJK language tags (ja, ko, vi) while allowing Cantonese, Chinese, and other tags', () => {
    assert.equal(isForeignCjkLangTag('ja'), true);
    assert.equal(isForeignCjkLangTag('ja-JP'), true);
    assert.equal(isForeignCjkLangTag('ja_JP'), true);
    assert.equal(isForeignCjkLangTag('ko'), true);
    assert.equal(isForeignCjkLangTag('ko-KR'), true);
    assert.equal(isForeignCjkLangTag('vi-VN'), true);
    assert.equal(isForeignCjkLangTag('jpn'), true);

    assert.equal(isForeignCjkLangTag('zh'), false);
    assert.equal(isForeignCjkLangTag('zh-HK'), false);
    assert.equal(isForeignCjkLangTag('zh-Hant-HK'), false);
    assert.equal(isForeignCjkLangTag('zh-CN'), false);
    assert.equal(isForeignCjkLangTag('yue'), false);
    assert.equal(isForeignCjkLangTag('yue-Hant'), false);
    assert.equal(isForeignCjkLangTag('en-US'), false);
    assert.equal(isForeignCjkLangTag(''), false);
    assert.equal(isForeignCjkLangTag(null), false);
  });

  it('skips <svg>/<math> subtrees and foreign [lang] subtrees in shouldSkipFullPageRubyElement while respecting inner lang="yue" overrides', () => {
    const mkTree = (tag, attrs = {}, parent = null) => {
      const el = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        id: attrs.id || '',
        isContentEditable: !!attrs.contentEditable,
        parentElement: parent,
        parentNode: parent,
        getAttribute(name) {
          return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        matches(sel) {
          return sel.split(',').some((raw) => {
            const s = raw.trim();
            if (s === '[lang]:not([lang=""])') {
              const l = this.getAttribute('lang');
              return typeof l === 'string' && l.trim().length > 0;
            }
            if (s.startsWith('#')) return this.id === s.slice(1);
            if (s.startsWith('[')) {
              const attrName = s.slice(1, -1);
              return this.getAttribute(attrName) !== null;
            }
            const [tagPart, clsPart] = s.split('.');
            if (tagPart && this.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
            if (clsPart) {
              const classes = String(attrs.class || '').split(/\s+/);
              return classes.includes(clsPart);
            }
            return true;
          });
        },
        closest(sel) {
          let cur = this;
          while (cur) {
            if (cur.matches && cur.matches(sel)) return cur;
            cur = cur.parentElement;
          }
          return null;
        },
      };
      return el;
    };

    const htmlZh = mkTree('html', { lang: 'zh-HK' });
    const bodyZh = mkTree('body', {}, htmlZh);
    const pNormal = mkTree('p', {}, bodyZh);
    assert.equal(shouldSkipFullPageRubyElement(pNormal), false);

    // Japanese tweet / span inside a Chinese page -> skip
    const spanJa = mkTree('span', { lang: 'ja' }, pNormal);
    const innerEmInJa = mkTree('em', {}, spanJa);
    assert.equal(shouldSkipFullPageRubyElement(spanJa), true);
    assert.equal(shouldSkipFullPageRubyElement(innerEmInJa), true);

    // Korean and Vietnamese blocks -> skip
    assert.equal(shouldSkipFullPageRubyElement(mkTree('p', { lang: 'ko-KR' }, bodyZh)), true);
    assert.equal(shouldSkipFullPageRubyElement(mkTree('div', { lang: 'vi' }, bodyZh)), true);

    // Inner Cantonese quote nested inside a Japanese page -> annotate!
    const htmlJa = mkTree('html', { lang: 'ja-JP' });
    const divInJa = mkTree('div', {}, htmlJa);
    const quoteYue = mkTree('span', { lang: 'yue' }, divInJa);
    assert.equal(shouldSkipFullPageRubyElement(divInJa), true);
    assert.equal(shouldSkipFullPageRubyElement(quoteYue), false);

    // <svg><text>圖表</text></svg> and <math><mtext>公式</mtext></math> -> skip
    const svg = mkTree('svg', {}, bodyZh);
    const svgText = mkTree('text', {}, svg);
    assert.equal(shouldSkipFullPageRubyElement(svgText), true);
    const math = mkTree('math', {}, bodyZh);
    const mtext = mkTree('mtext', {}, math);
    assert.equal(shouldSkipFullPageRubyElement(mtext), true);

    // Already-injected ruby & extension UI -> skip
    const injectedRuby = mkTree('ruby', { class: 'jyutping-ruby-injected' }, pNormal);
    assert.equal(shouldSkipFullPageRubyElement(injectedRuby), true);
  });

  it('renders full-page ruby via data-rt + CSS ::after (zero textContent pollution on copy) and uses CJK_CHAR_RE in startRubyObserver', () => {
    const indexSrc = fs.readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
    const popupCss = fs.readFileSync(new URL('../popup.css', import.meta.url), 'utf8');

    assert.match(indexSrc, /rt\.dataset\.rt\s*=\s*formattedSyls\[idx\]/);
    assert.doesNotMatch(indexSrc, /rt\.textContent\s*=\s*formattedSyls\[idx\]/);
    assert.match(indexSrc, /ruby\.jyutping-ruby-injected\s*>\s*rt::after\s*\{\s*content:\s*attr\(data-rt\)/);
    assert.match(popupCss, /ruby\.jyutping-ruby-injected\s*>\s*rt::after\s*\{\s*content:\s*attr\(data-rt\)/);
    assert.doesNotMatch(indexSrc, /\/\[\\\\u4e00-\\\\u9fff\]\//);
  });
});
