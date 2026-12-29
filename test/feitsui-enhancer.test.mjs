import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFeitsuiHost,
  isWatermarkLine,
  isRomanizationLine,
  isMandarinBridgeEntry,
  tokenizeRomanization,
  parseSyllableToken,
  alignLyricWithRomanization,
  segmentLyricLineWithDictionary,
  parseParagraphLines,
  expandReadingVariants,
  readingsOfEntry,
  chooseCharReading,
  buildCharReadingCounts,
  getAgreedIcuBoundaries,
} from '../src/content/feitsui-enhancer.js';
import { rubyLinePairs, countCharReadings } from '../scripts/build-char-readings.js';

describe('feitsui-enhancer', () => {
  it('detects feitsui.com hostnames accurately', () => {
    assert.equal(isFeitsuiHost('www.feitsui.com'), true);
    assert.equal(isFeitsuiHost('feitsui.com'), true);
    assert.equal(isFeitsuiHost('FEITSUI.COM'), true);
    assert.equal(isFeitsuiHost('notfeitsui.com'), false);
    assert.equal(isFeitsuiHost('jyut.hk'), false);
  });

  it('detects Traditional and Simplified feitsui watermark lines', () => {
    assert.equal(
      isWatermarkLine('翡翠粵語歌詞 https://www.feitsui.com/zh-hant/lyrics/1254'),
      true
    );
    assert.equal(
      isWatermarkLine('翡翠粤语歌词 https://www.feitsui.com/zh-hans/lyrics/1254'),
      true
    );
    assert.equal(isWatermarkLine('翡翠粵語歌詞 '), true);
    assert.equal(isWatermarkLine('明明還說分開 怎麼會情動'), false);
  });

  it('identifies romanization lines including multi-reading and multi-tone forms', () => {
    assert.equal(
      isRomanizationLine('ming4 ming4 waan4 syut3 fan1/fan6 hoi1 zam2 mo1 wui cing4 dung6'),
      true
    );
    assert.equal(
      isRomanizationLine('ho2 sik1 ci2 zung1 bei6/ nei5 liu1/liu4 hei2 oi3 nim6 gik6 nung4'),
      true
    );
    assert.equal(
      isRomanizationLine('zou2 zou2 jing13 goi1 lei4 heoi3 jau6 ging2 jat1 zoi3 soeng13 jung2'),
      true
    );
    assert.equal(isRomanizationLine('明明還說分開 怎麼會情動'), false);
    assert.equal(isRomanizationLine('翡翠粵語歌詞 https://www.feitsui.com/zh-hant/lyrics/1254'), false);
  });

  it('parses multi-reading slash tokens and strips stray slashes', () => {
    assert.deepEqual(parseSyllableToken('fan1/fan6'), {
      primary: 'fan1',
      variants: ['fan1', 'fan6'],
      raw: 'fan1/fan6',
    });
    assert.deepEqual(parseSyllableToken('bei6/'), {
      primary: 'bei6',
      variants: ['bei6'],
      raw: 'bei6',
    });
    assert.deepEqual(parseSyllableToken('cung45/zung6'), {
      primary: 'cung45',
      variants: ['cung45', 'zung6'],
      raw: 'cung45/zung6',
    });
  });

  it('aligns CJK lyric characters with Jyutping syllables while preserving spaces', () => {
    const segments = alignLyricWithRomanization(
      '明明還說分開 怎麼會情動',
      'ming4 ming4 waan4 syut3 fan1/fan6 hoi1 zam2 mo1 wui cing4 dung6'
    );
    assert.ok(Array.isArray(segments));
    const rubies = segments.filter((s) => s.type === 'ruby');
    assert.equal(rubies.length, 11);
    assert.equal(rubies[0].char, '明');
    assert.equal(rubies[0].primary, 'ming4');
    assert.equal(rubies[4].char, '分');
    assert.equal(rubies[4].primary, 'fan1');
    assert.deepEqual(rubies[4].variants, ['fan1', 'fan6']);
    assert.equal(rubies[8].char, '會');
    assert.equal(rubies[8].primary, 'wui');
    assert.equal(segments[6].type, 'text');
    assert.equal(segments[6].text, ' ');
  });

  it('segments lyrics into multi-character words and disambiguates polyphones via JHK dictionary', () => {
    const mockDict = {
      明明: { jyutping: ['ming4 ming4'] },
      分開: { jyutping: ['fan1 hoi1'] },
      怎麼: { jyutping: ['zam2 mo1'] },
      會: { jyutping: ['wui5'] },
      應該: { jyutping: ['jing1 goi1'] },
      相擁: { jyutping: ['soeng1 jung2'] },
    };
    const lookupWord = (text) => {
      for (let len = Math.min(4, text.length); len >= 1; len--) {
        const w = text.slice(0, len);
        if (mockDict[w]) return { word: w, entry: mockDict[w], length: len };
      }
      return null;
    };

    const segs = segmentLyricLineWithDictionary(
      '明明還說分開 怎麼會情動',
      'ming4 ming4 waan4 syut3 fan1/fan6 hoi1 zam2 mo1 wui cing4 dung6',
      { lookupWord, preferDictJyutping: true }
    );

    const fenkai = segs.find((s) => s.type === 'word' && s.word === '分開');
    assert.ok(fenkai, '分開 should be grouped as a single multi-character word');
    assert.deepEqual(
      fenkai.chars.map((c) => [c.char, c.primary, c.variants.length, c.source]),
      [
        ['分', 'fan1', 1, 'dict'],
        ['開', 'hoi1', 1, 'dict'],
      ]
    );

    const wui = segs.find((s) => s.type === 'word' && s.word === '會');
    assert.equal(wui.chars[0].primary, 'wui5');

    // 未在 mockDict 中的「還」自動回退到 feitsui 原站音標
    const waan = segs.find((s) => s.type === 'word' && s.word === '還');
    assert.equal(waan.chars[0].primary, 'waan4');
    assert.equal(waan.chars[0].source, 'feitsui');
  });

  it('detects Mandarin-to-Cantonese bridge entries accurately', () => {
    assert.equal(
      isMandarinBridgeEntry({
        jyutping: 'bin1 dou6',
        english: ['普通話詞彙，對應地道粵語說法：邊度、點解、冇理由、邊會'],
      }),
      true
    );
    assert.equal(
      isMandarinBridgeEntry({
        jyutping: 'fan1 hoi1',
        english: ['[粵] 將一樣嘢拆做幾樣細嘅嘢', 'to divide; to separate'],
      }),
      false
    );
  });

  it('strips watermarks and pairs lyric + romanization lines cleanly', () => {
    const rawLines = [
      '明明還說分開 怎麼會情動',
      'ming4 ming4 waan4 syut3 fan1/fan6 hoi1 zam2 mo1 wui cing4 dung6',
      '翡翠粵語歌詞 https://www.feitsui.com/zh-hant/lyrics/1254',
      '早早應該離去 又竟一再相擁',
      'zou2 zou2 jing13 goi1 lei4 heoi3 jau6 ging2 jat1 zoi3 soeng13 jung2',
    ];
    const parsed = parseParagraphLines(rawLines);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].lyric, '明明還說分開 怎麼會情動');
    assert.equal(parsed[0].segments.filter((s) => s.type === 'ruby').length, 11);
    assert.equal(parsed[1].lyric, '早早應該離去 又竟一再相擁');
    assert.equal(parsed[1].segments[2].primary, 'jing13');
    assert.equal(tokenizeRomanization(parsed[1].roman).length, 12);
  });

  it('expands combined tones and keeps tone-less syllables', () => {
    assert.deepEqual(expandReadingVariants(['jing13']), ['jing1', 'jing3']);
    assert.deepEqual(expandReadingVariants(['sing1', 'seng1']), ['sing1', 'seng1']);
    assert.deepEqual(expandReadingVariants(['wui']), ['wui']);
    assert.deepEqual(expandReadingVariants([]), []);
  });

  it('lists every reading of an entry, filtered by syllable count', () => {
    const entry = {
      jyutping: 'seoi3',
      entries: [
        { id: 60006, pronunciations: [{ jyutping: 'seoi3' }] },
        { id: 61772, pronunciations: [{ jyutping: 'syut3' }] },
        { id: 0, pronunciations: [{ jyutping: 'seoi3' }] },
      ],
    };
    assert.deepEqual(readingsOfEntry(entry, 1), [['seoi3'], ['syut3']]);
    assert.deepEqual(readingsOfEntry({ jyutping: 'fan1 hoi1' }, 1), []);
  });

  describe('chooseCharReading (accuracy first: dictionary decides, Feitsui cross-checks)', () => {
    const shuoEntry = { entries: [{ id: 60006, pronunciations: [{ jyutping: 'seoi3' }] }, { id: 61772, pronunciations: [{ jyutping: 'syut3' }] }] };
    const shuoCounts = { syut3: 176, seoi3: 16 };

    it('accepts the Feitsui reading when the dictionary has it (說 syut3, not the first-listed seoi3)', () => {
      assert.deepEqual(chooseCharReading('說', ['syut3'], { entry: shuoEntry, counts: shuoCounts }), { reading: 'syut3', source: 'dict' });
    });

    it('uses sentence statistics when Feitsui gives nothing', () => {
      assert.deepEqual(chooseCharReading('說', [], { entry: shuoEntry, counts: shuoCounts }), { reading: 'syut3', source: 'dict' });
    });

    it('keeps the Feitsui order for slash readings that are both valid (聲 sing1/seng1, 難 naan4/naan6)', () => {
      const shengCounts = { seng1: 322, sing1: 160 };
      assert.equal(chooseCharReading('聲', ['sing1', 'seng1'], { counts: shengCounts }).reading, 'sing1');
      assert.equal(chooseCharReading('難', ['naan4', 'naan6'], { counts: { naan4: 440, naan6: 78 } }).reading, 'naan4');
    });

    it('fills a missing tone from the most frequent reading with the same syllable (會 wui → wui5)', () => {
      const counts = new Map([['wui5', 1971], ['wui2', 671], ['wui6', 333]]);
      assert.deepEqual(chooseCharReading('會', ['wui'], { counts }), { reading: 'wui5', source: 'dict' });
    });

    it('prefers the dictionary when the Feitsui reading is not a known reading of the character', () => {
      assert.equal(chooseCharReading('說', ['gong2'], { entry: shuoEntry, counts: shuoCounts }).reading, 'syut3');
    });

    it('falls back to Feitsui only when the dictionary knows nothing about the character', () => {
      assert.deepEqual(chooseCharReading('𠮶', ['go2'], {}), { reading: 'go2', source: 'feitsui' });
      assert.deepEqual(chooseCharReading('𠮶', [], {}), { reading: '', source: 'none' });
    });
  });

  it('segments each run with the best overall split instead of greedy longest-first', () => {
    const dict = {
      研究: { jyutping: 'jin4 gau3' },
      研究生: { jyutping: 'jin4 gau3 sang1' },
      生命: { jyutping: 'sang1 ming6' },
    };
    const segs = segmentLyricLineWithDictionary('研究生命', null, { getEntry: (w) => dict[w] || null });
    assert.deepEqual(segs.filter((s) => s.type === 'word').map((s) => s.word), ['研究', '生命']);
  });

  it('gives every character exactly one reading (no alternate-reading markers)', () => {
    const dict = { 口: { jyutping: 'hau2' }, 聲: { jyutping: 'sing1' } };
    const segs = segmentLyricLineWithDictionary('口聲聲', 'hau2 sing1/seng1 sing1/seng1', {
      getEntry: (w) => dict[w] || null,
      getCharReadingCounts: (c) => (c === '聲' ? { seng1: 322, sing1: 160 } : null),
    });
    for (const seg of segs.filter((s) => s.type === 'word')) {
      for (const c of seg.chars) assert.equal(c.variants.length, 1);
    }
    assert.deepEqual(segs.filter((s) => s.type === 'word').map((s) => s.chars[0].primary), ['hau2', 'sing1', 'sing1']);
  });

  it('picks the reading of a multi-reading word that agrees with Feitsui', () => {
    const dict = { 不如: { entries: [{ id: 1, pronunciations: [{ jyutping: 'bat1 jyu4' }, { jyutping: 'bat1 jy4' }] }] } };
    const segs = segmentLyricLineWithDictionary('不如', 'bat1 jy4', { getEntry: (w) => dict[w] || null });
    assert.deepEqual(segs[0].chars.map((c) => c.primary), ['bat1', 'jy4']);
  });

  it('keeps Feitsui romanization untouched for non-Jyutping schemes', () => {
    const dict = { 分開: { jyutping: 'fan1 hoi1' } };
    const segs = segmentLyricLineWithDictionary('分開', 'fan1/fan6 hoi1', { getEntry: (w) => dict[w] || null, preferDictJyutping: false });
    assert.equal(segs[0].word, '分開');
    assert.deepEqual(segs[0].chars.map((c) => [c.primary, c.source]), [['fan1', 'feitsui'], ['hoi1', 'feitsui']]);
  });

  it('counts compound readings from Words.hk entries only, skipping simplified alias keys', () => {
    const counts = buildCharReadingCounts({
      開會: { traditional: '開會', entries: [{ id: 5, pronunciations: [{ jyutping: 'hoi1 wui2' }] }] },
      开会: { traditional: '開會', entries: [{ id: 5, pronunciations: [{ jyutping: 'hoi1 wui2' }] }] },
      會計: { traditional: '會計', entries: [{ id: 0, pronunciations: [{ jyutping: 'wui6 gai3' }] }] },
    });
    assert.deepEqual([...counts.get('會')], [['wui2', 1]]);
  });

  it('counts sentence readings from Words.hk ruby examples and merges variant forms (説 → 說)', () => {
    const line = { R: [{ W: [[['N', '你']], ['nei5']] }, { L: [[[['B', '説']], ['syut3']], [[['N', '話']], ['waa6']]] }, { P: '。' }] };
    assert.deepEqual(rubyLinePairs(line), [['你', 'nei5'], ['説', 'syut3'], ['話', 'waa6']]);
    const eg = { y: line, z: null };
    const out = countCharReadings([
      { i: 1, d: [{ eg: [eg, eg] }] },
      { i: 300000, d: [{ eg: [eg, eg, eg] }] },
    ]);
    assert.deepEqual(out['說'], { syut3: 2 });
    assert.deepEqual(out['説'], { syut3: 2 });
    // 只出現一次的讀音不收
    assert.equal(countCharReadings([{ i: 1, d: [{ eg: [eg] }] }])['你'], undefined);
  });

  describe('to-jyutping context reading (second, independent opinion)', () => {
    const hangCounts = { hang4: 762, haang4: 429, hong4: 179 };

    it('decides between valid readings when Feitsui gives nothing (行咗 haang4, not the most frequent hang4)', () => {
      assert.equal(chooseCharReading('行', [], { counts: hangCounts }).reading, 'hang4');
      assert.equal(chooseCharReading('行', [], { counts: hangCounts, contextReading: 'haang4' }).reading, 'haang4');
    });

    it('breaks ties among Feitsui slash readings, but never overrides a single agreed Feitsui reading', () => {
      const counts = { seng1: 322, sing1: 160 };
      assert.equal(chooseCharReading('聲', ['sing1', 'seng1'], { counts, contextReading: 'seng1' }).reading, 'seng1');
      assert.equal(chooseCharReading('聲', ['sing1'], { counts, contextReading: 'seng1' }).reading, 'sing1');
    });

    it('is ignored when it is not a known reading of the character', () => {
      assert.equal(chooseCharReading('嚟', [], { counts: { lei4: 300 }, contextReading: 'lai4' }).reading, 'lei4');
    });

    it('is threaded through line segmentation, aligned by character', () => {
      const dict = { 銀行: { jyutping: 'ngan4 hong4' } };
      const segs = segmentLyricLineWithDictionary('銀行 行咗', null, {
        getEntry: (w) => dict[w] || null,
        getCharReadingCounts: (c) => (c === '行' ? { hang4: 762, haang4: 429, hong4: 179 } : c === '咗' ? { zo2: 500 } : null),
        getContextReadings: () => [['銀', 'ngan4'], ['行', 'hong4'], [' ', null], ['行', 'haang4'], ['咗', 'zo2']],
      });
      const words = segs.filter((s) => s.type === 'word');
      assert.deepEqual(words.map((s) => [s.word, s.chars.map((c) => c.primary).join(' ')]), [['銀行', 'ngan4 hong4'], ['行', 'haang4'], ['咗', 'zo2']]);
    });
  });

  describe('ICU dual-boundary confirmation (Trad + Simp Intl.Segmenter)', () => {
    const simpleConvert = (s) => s.replace(/聲/g, '声').replace(/開/g, '开');

    it('intersects Traditional and Simplified ICU boundaries so 分開 is not falsely split', () => {
      const agreed = getAgreedIcuBoundaries('分開', simpleConvert);
      assert.equal(agreed.has(1), false);
      const agreedKou = getAgreedIcuBoundaries('口中聲聲', simpleConvert);
      assert.equal(agreedKou.has(2), true);
    });

    it('groups agreed ICU phrases (口中, 聲聲) while suppressing rare cross-boundary words (中聲) and keeping Words.hk words (分開, 佢哋)', () => {
      const dict = {
        中聲: { entries: [{ id: 0, pronunciations: [{ jyutping: 'zung1 sing1' }] }] },
        分開: { entries: [{ id: 100, pronunciations: [{ jyutping: 'fan1 hoi1' }] }] },
        佢哋: { entries: [{ id: 200, pronunciations: [{ jyutping: 'keoi5 dei6' }] }] },
      };
      const segKou = segmentLyricLineWithDictionary('口中聲聲', 'hau2 zung1 sing1/seng1 sing1/seng1', {
        getEntry: (w) => dict[w] || null,
        toSimplified: simpleConvert,
      });
      const kouWords = segKou.filter((s) => s.type === 'word');
      assert.deepEqual(kouWords.map((s) => s.word), ['口中', '聲聲']);
      assert.deepEqual(kouWords.map((s) => s.hasEntry), [false, false]);
      assert.deepEqual(kouWords.map((s) => s.chars.map((c) => c.primary).join(' ')), ['hau2 zung1', 'sing1 sing1']);

      const segFen = segmentLyricLineWithDictionary('分開', 'fan1/fan6 hoi1', {
        getEntry: (w) => dict[w] || null,
        toSimplified: simpleConvert,
      });
      assert.deepEqual(segFen.filter((s) => s.type === 'word').map((s) => s.word), ['分開']);

      const segCanto = segmentLyricLineWithDictionary('佢哋', 'keoi5 dei6', {
        getEntry: (w) => dict[w] || null,
        toSimplified: simpleConvert,
      });
      assert.deepEqual(segCanto.filter((s) => s.type === 'word').map((s) => s.word), ['佢哋']);

      // 未收錄的 ICU 詞組（如「就走」）代價為 3，絕不搶奪詞庫中真實存在的粵語詞（如「走寶」）
      const cantoDict = {
        走寶: { entries: [{ id: 300, pronunciations: [{ jyutping: 'zau2 bou2' }] }] },
      };
      const segZauBou = segmentLyricLineWithDictionary('唔買就走寶', null, {
        getEntry: (w) => cantoDict[w] || null,
        toSimplified: (s) => s.replace(/買/g, '买').replace(/寶/g, '宝'),
      });
      assert.deepEqual(segZauBou.filter((s) => s.type === 'word').map((s) => s.word), ['唔', '買', '就', '走寶']);

      // 接入 word-costs 對數詞頻後：未收錄的「口中」「聲聲」仍合併成詞，且「唔買就走寶」仍保住「走寶」
      const mockCosts = { 係: 45, 口: 81, 中: 62, 聲: 83, 中聲: 203, 唔: 52, 買: 78, 就: 48, 走: 82, 寶: 105, 走寶: 128 };
      const getWordCost = (w) => mockCosts[w] ?? 184;
      const segViterbiKou = segmentLyricLineWithDictionary('口中聲聲', 'hau2 zung1 sing1/seng1 sing1/seng1', {
        getEntry: (w) => dict[w] || null,
        getWordCost,
        toSimplified: simpleConvert,
      });
      assert.deepEqual(segViterbiKou.filter((s) => s.type === 'word').map((s) => s.word), ['口中', '聲聲']);

      const segViterbiZauBou = segmentLyricLineWithDictionary('唔買就走寶', null, {
        getEntry: (w) => cantoDict[w] || null,
        getWordCost,
        toSimplified: (s) => s.replace(/買/g, '买').replace(/寶/g, '宝'),
      });
      assert.deepEqual(segViterbiZauBou.filter((s) => s.type === 'word').map((s) => s.word), ['唔', '買', '就', '走寶']);
    });

    it('rejects fake unrecorded ICU grammatical function-word glues (還說, 誰能, 的是, 都在, 笑了) and protects colloquial single-char readings via getContextDetails', () => {
      const dict = {
        明明: { entries: [{ id: 1, pronunciations: [{ jyutping: 'ming4 ming4' }] }] },
        分開: { entries: [{ id: 2, pronunciations: [{ jyutping: 'fan1 hoi1' }] }] },
        重要: { entries: [{ id: 3, pronunciations: [{ jyutping: 'zung6 jiu3' }] }] },
        坐: { entries: [{ id: 4, pronunciations: [{ jyutping: 'co5' }, { jyutping: 'zo6' }] }] },
        穩: { entries: [{ id: 5, pronunciations: [{ jyutping: 'wan2' }] }] },
      };
      const toSimp = (s) => s.replace(/還/g, '还').replace(/說/g, '说').replace(/開/g, '开').replace(/誰/g, '谁').replace(/穩/g, '稳');

      const seg1 = segmentLyricLineWithDictionary('明明還說分開', null, {
        getEntry: (w) => dict[w] || null,
        toSimplified: toSimp,
      });
      assert.deepEqual(seg1.filter((s) => s.type === 'word').map((s) => s.word), ['明明', '還', '說', '分開']);

      const seg2 = segmentLyricLineWithDictionary('重要的是', null, {
        getEntry: (w) => dict[w] || null,
        toSimplified: toSimp,
      });
      assert.deepEqual(seg2.filter((s) => s.type === 'word').map((s) => s.word), ['重要', '的', '是']);

      // 無原站音標時，單字預設（isPhrase: false, zo6）不得覆蓋口語高頻音（co5）
      const seg3 = segmentLyricLineWithDictionary('坐穩', null, {
        getEntry: (w) => dict[w] || null,
        getCharReadingCounts: (ch) => (ch === '坐' ? { co5: 800, zo6: 40 } : null),
        getContextDetails: () => [
          { char: '坐', reading: 'zo6', isPhrase: false },
          { char: '穩', reading: 'wan2', isPhrase: false },
        ],
      });
      assert.equal(seg3[0].chars[0].primary, 'co5');
    });
  });
});
