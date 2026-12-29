// node --test test/jyutping-font-corpus.test.mjs
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  assignSplit,
  extractAnnotatedSentence,
  countTrainCharReadings,
  evaluatePredictor,
} from '../tools/jyutping-font/corpus.mjs';

describe('Task 1: 真實數據庫真值提取與零洩漏 80/20 基準框架', () => {
  test('extractAnnotatedSentence 完整保留原句標點與空格，並精確對齊粵語擴展 B 區代理對碼點', () => {
    const lineObj = {
      R: [
        { W: [[['N', '𠺘']], ['long2']] },
        { W: [[['N', '完']], ['jyun4']] },
        { W: [[['N', '口']], ['hau2']] },
        { P: '，' },
        { L: [
          [[['B', '搭']], ['daap3']],
          [[['B', '𨋢']], ['lip1']],
        ] },
        { W: [[['N', '呢']], ['ne1']] },
        { P: '？' },
      ],
    };

    const parsed = extractAnnotatedSentence(lineObj);
    assert.ok(parsed);
    assert.equal(parsed.text, '𠺘完口，搭𨋢呢？');
    assert.equal(parsed.annotatedCount, 6);
    assert.equal(parsed.tokens.length, 8, '8 個 Unicode 碼點（含 2 個擴展 B 區字與 2 個全形標點）');
    assert.deepEqual(
      parsed.tokens.map((t) => [t.char, t.jyutping]),
      [
        ['𠺘', 'long2'],
        ['完', 'jyun4'],
        ['口', 'hau2'],
        ['，', null],
        ['搭', 'daap3'],
        ['𨋢', 'lip1'],
        ['呢', 'ne1'],
        ['？', null],
      ]
    );
  });

  test('extractAnnotatedSentence 對少於 3 個有效標音漢字的殘片回傳 null，對英文夾雜詞保留字符但 jyutping 為 null', () => {
    const tooShort = { R: [{ W: [[['N', '好']], ['hou2']] }, { P: '！' }] };
    assert.equal(extractAnnotatedSentence(tooShort), null);

    const withEnglish = {
      R: [
        { W: [[['N', '好']], ['hou2']] },
        { P: ' ' },
        { W: [[['N', 'OK']], ['ou1', 'kei1']] }, // chars.length (2: O,K) === readings.length (2) 但英文字母非漢字
        { W: [[['N', '嘅']], ['ge3']] },
        { W: [[['N', '啫']], ['ze1']] },
        { W: [[['N', '喎']], ['wo3']] },
      ],
    };
    const parsed = extractAnnotatedSentence(withEnglish);
    assert.ok(parsed);
    assert.equal(parsed.text, '好 OK嘅啫喎');
    // 英文字母 O, K 不計入漢字真值，以免干擾漢字注音字體評分
    assert.equal(parsed.tokens[2].char, 'O');
    assert.equal(parsed.tokens[2].jyutping, null);
    assert.equal(parsed.tokens[3].char, 'K');
    assert.equal(parsed.tokens[3].jyutping, null);
    assert.equal(parsed.annotatedCount, 4);
  });

  test('assignSplit 基於 SHA-256 穩定切分 80% train / 20% test，零隨機漂移', () => {
    assert.equal(assignSplit('點解呢？'), assignSplit('點解呢？'));
    let testCount = 0;
    for (let i = 0; i < 1000; i++) {
      if (assignSplit(`測試句子編號第_${i}_句，睇下分佈均唔均勻。`) === 'test') {
        testCount++;
      }
    }
    assert.ok(testCount >= 170 && testCount <= 230, `expected ~20% test split, got ${testCount}/1000`);
  });

  test('countTrainCharReadings 僅從 train 句子統計字頻並同步 VARIANT_PAIRS，絕不洩漏 test 句子', () => {
    const trainSentences = [
      extractAnnotatedSentence({
        R: [
          { W: [[['N', '我']], ['ngo5']] },
          { W: [[['N', '説']], ['syut3']] },
          { W: [[['N', '話']], ['waa6']] },
        ],
      }),
      extractAnnotatedSentence({
        R: [
          { W: [[['N', '你']], ['nei5']] },
          { W: [[['N', '説']], ['syut3']] },
          { W: [[['N', '得']], ['dak1']] },
        ],
      }),
    ];
    const counts = countTrainCharReadings(trainSentences);
    assert.equal(counts.get('説')?.get('syut3'), 2);
    assert.equal(counts.get('說')?.get('syut3'), 2, '異體字 説 -> 說 同步計入訓練字頻');
  });

  test('evaluatePredictor 同時統計精確帶調準確率、聲韻無調準確率與高頻誤差聚合', () => {
    const s = extractAnnotatedSentence({
      R: [
        { W: [[['N', '銀']], ['ngan4']] },
        { W: [[['N', '行']], ['hong4']] },
        { W: [[['N', '呢']], ['ne1']] },
        { P: '？' },
      ],
    });
    // 模擬：銀(ngan4 全對)、行(hang4 錯聲韻)、呢(ne6 聲韻對但聲調錯)、？(null 不計分)
    const report = evaluatePredictor([s], () => ['ngan4', 'hang4', 'ne6', null]);
    assert.equal(report.totalAnnotated, 3);
    assert.equal(report.exactToneCorrect, 1);
    assert.equal(report.onsetRimeCorrect, 2);
    assert.equal(report.topErrors.length, 2);
    assert.equal(report.topErrors[0].char, '行');
  });
});
