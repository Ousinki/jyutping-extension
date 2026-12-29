// node --test test/jyutping-font-gsub.test.mjs
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { extractAnnotatedSentence } from '../tools/jyutping-font/corpus.mjs';
import {
  compileGsubModel,
  simulateGsubShaping,
} from '../tools/jyutping-font/gsub-compiler.mjs';

function makeSentence(pairs) {
  return extractAnnotatedSentence({
    R: pairs.map(([ch, jp]) => (jp ? { W: [[['N', ch]], [jp]] } : { P: ch })),
  }, 1);
}

describe('Task 2: OpenType GSUB 鏈式上下文規則編譯器、誤劫持剪枝與精確模擬器', () => {
  const miniDict = {
    銀: { traditional: '銀', jyutping: 'ngan4', entries: [{ id: 101 }] },
    行: { traditional: '行', jyutping: 'hang4', entries: [{ id: 102 }] },
    業: { traditional: '業', jyutping: 'jip6', entries: [{ id: 103 }] },
    路: { traditional: '路', jyutping: 'lou6', entries: [{ id: 104 }] },
    銀行: { traditional: '銀行', jyutping: 'ngan4 hong4', entries: [{ id: 105 }] },
    行業: { traditional: '行業', jyutping: 'hong4 jip6', entries: [{ id: 106 }] },
    銀行業: { traditional: '銀行業', jyutping: 'ngan4 hong4 jip6', entries: [{ id: 107 }] },
    開: { traditional: '開', jyutping: 'hoi1', entries: [{ id: 108 }] },
    會: { traditional: '會', jyutping: 'wui5', entries: [{ id: 109 }] },
    計: { traditional: '計', jyutping: 'gai3', entries: [{ id: 110 }] },
    見: { traditional: '見', jyutping: 'gin3', entries: [{ id: 111 }] },
    開會: { traditional: '開會', jyutping: 'hoi1 wui2', entries: [{ id: 112 }] },
    會計: { traditional: '會計', jyutping: 'wui2 gai3', entries: [{ id: 113 }] },
    會見: { traditional: '會見', jyutping: 'wui2 gin3', entries: [{ id: 114 }] },
    唔: { traditional: '唔', jyutping: 'm4', entries: [{ id: 115 }] },
    我: { traditional: '我', jyutping: 'ngo5', entries: [{ id: 116 }] },
    佢: { traditional: '佢', jyutping: 'keoi5', entries: [{ id: 117 }] },
    點: { traditional: '點', jyutping: 'dim2', entries: [{ id: 118 }] },
    解: { traditional: '解', jyutping: 'gaai2', entries: [{ id: 119 }] },
    呢: { traditional: '呢', jyutping: 'ni1', entries: [{ id: 120 }] },
    本: { traditional: '本', jyutping: 'bun2', entries: [{ id: 121 }] },
    書: { traditional: '書', jyutping: 'syu1', entries: [{ id: 122 }] },
    酒: { traditional: '酒', jyutping: 'zau2', entries: [{ id: 123 }] },
    吧: { traditional: '吧', jyutping: 'baa1', entries: [{ id: 124 }] },
    酒吧: { traditional: '酒吧', jyutping: 'zau2 baa1', entries: [{ id: 125 }] },
    算: { traditional: '算', jyutping: 'syun3', entries: [{ id: 126 }] },
    怎麼會: { traditional: '怎麼會', jyutping: 'bin1 dou6', zh: true, entries: [{ id: 500001 }] }, // 橋接詞應被剔除
  };

  const trainSentences = [
    // 口語中「行」預設 hang4、「會」預設 wui5、「呢」預設 ni1、「吧」預設 baa1
    makeSentence([['我', 'ngo5'], ['行', 'hang4'], ['路', 'lou6'], ['。', null]]),
    makeSentence([['佢', 'keoi5'], ['行', 'hang4'], ['開', 'hoi1'], ['。', null]]),
    makeSentence([['我', 'ngo5'], ['會', 'wui5'], ['去', 'heoi3'], ['。', null]]),
    makeSentence([['佢', 'keoi5'], ['會', 'wui5'], ['嚟', 'lai4'], ['。', null]]),
    // 口語中「唔會見」出現多次且「會」均讀 wui5，但書面「會見」單獨出現較少 -> 觸發保護鎖或剪枝
    makeSentence([['我', 'ngo5'], ['唔', 'm4'], ['會', 'wui5'], ['見', 'gin3'], ['佢', 'keoi5'], ['。', null]]),
    makeSentence([['佢', 'keoi5'], ['唔', 'm4'], ['會', 'wui5'], ['見', 'gin3'], ['我', 'ngo5'], ['。', null]]),
    makeSentence([['呢', 'ni1'], ['本', 'bun2'], ['書', 'syu1']]),
    makeSentence([['呢', 'ni1'], ['本', 'bun2'], ['嘢', 'je5']]),
    makeSentence([['去', 'heoi3'], ['酒', 'zau2'], ['吧', 'baa1']]),
    makeSentence([['開', 'hoi1'], ['酒', 'zau2'], ['吧', 'baa1']]),
  ];

  test('多字詞破音上下文替換（銀行 / 行業 / 開會 / 會計）與單字口語預設（行路 / 我會）同時精確生效', () => {
    const model = compileGsubModel({
      spokenTrain: trainSentences,
      dictionary: miniDict,
    });

    assert.deepEqual(simulateGsubShaping(model, '銀行'), ['ngan4', 'hong4']);
    assert.deepEqual(simulateGsubShaping(model, '行業'), ['hong4', 'jip6']);
    assert.deepEqual(simulateGsubShaping(model, '銀行業'), ['ngan4', 'hong4', 'jip6']);
    assert.deepEqual(simulateGsubShaping(model, '我行路'), ['ngo5', 'hang4', 'lou6']);
    assert.deepEqual(simulateGsubShaping(model, '開會'), ['hoi1', 'wui2']);
    assert.deepEqual(simulateGsubShaping(model, '會計'), ['wui2', 'gai3']);
  });

  test('口語誤劫持防護：書面雙字詞「會見 wui2」不會把口語句「我唔會見佢」的「會」誤改為 wui2，且剔除 zh 橋接詞', () => {
    const model = compileGsubModel({
      spokenTrain: trainSentences,
      dictionary: miniDict,
    });

    const pred = simulateGsubShaping(model, '我唔會見佢。');
    assert.equal(pred[2], 'wui5', '「唔會見」中的「會」必須保持口語助動詞 wui5');
    // zh: true 橋接詞「怎麼會 -> bin1 dou6」絕不進入字體 GSUB
    const bridgePred = simulateGsubShaping(model, '怎麼會');
    assert.notEqual(bridgePred[2], 'dou6');
  });

  test('句末標點語氣詞消歧：「呢本書 → ni1」vs「點解呢？ → ne1」，「去酒吧！ → baa1（長詞鎖定優先）」vs「算吧！ → baa6」', () => {
    const model = compileGsubModel({
      spokenTrain: trainSentences,
      dictionary: miniDict,
    });

    assert.equal(simulateGsubShaping(model, '呢本書')[0], 'ni1');
    assert.equal(simulateGsubShaping(model, '點解呢？')[2], 'ne1');
    assert.equal(simulateGsubShaping(model, '算吧！')[1], 'baa6');
    // 「酒吧！」中「酒吧」雖在預設讀音（baa1），但因屬實詞詞組「酒吧」，不應被句末標點規則誤改為語氣詞 baa6！
    assert.equal(simulateGsubShaping(model, '去酒吧！')[2], 'baa1', '「酒吧！」末尾的「吧」必須鎖定為名詞 baa1 而非語氣詞 baa6');
  });
});
