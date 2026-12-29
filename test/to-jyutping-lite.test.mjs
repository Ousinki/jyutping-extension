// node --test test/to-jyutping-lite.test.mjs
// src/content/to-jyutping-lite.js：to-jyutping 詞表讀取器（移植自 to-jyutping 3.1.1，BSD-2-Clause）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { createToJyutpingLexicon, decodeJyutping } from '../src/content/to-jyutping-lite.js';

const TRIE = new URL('../vendor/to-jyutping/trie.txt', import.meta.url);
const ORIGINAL = new URL('../node_modules/to-jyutping/dist/index.mjs', import.meta.url);

describe('to-jyutping 詞表讀取器', () => {
  test('音節編碼：聲母 × 韻母 × 聲調', () => {
    assert.equal(decodeJyutping(0), 'aa1');
    assert.equal(decodeJyutping(5), 'aa6');
    assert.equal(decodeJyutping(402 * 16 + 6 * 54 + 2), 'zoe3');
  });

  test('詞表檔隨擴展提供，附 BSD-2 授權與版本', () => {
    assert.ok(fs.existsSync(TRIE));
    assert.match(fs.readFileSync(new URL('../vendor/to-jyutping/LICENSE', import.meta.url), 'utf8'), /BSD 2-Clause License/);
    assert.match(fs.readFileSync(new URL('../vendor/to-jyutping/VERSION', import.meta.url), 'utf8'), /^to-jyutping \d+\.\d+\.\d+/);
  });

  const lex = createToJyutpingLexicon(fs.readFileSync(TRIE, 'utf8'));

  test('按上下文給讀音：開會 wui2、我會 wui5、銀行 hong4、行咗 haang4', () => {
    const r = Object.fromEntries(lex.get('我要開會').map(([c, j], i) => [`${c}${i}`, j]));
    assert.equal(r['會3'], 'wui2');
    assert.equal(lex.get('我會嚟')[1][1], 'wui5');
    assert.deepEqual(lex.get('銀行').map((x) => x[1]), ['ngan4', 'hong4']);
    assert.equal(lex.get('行咗')[0][1], 'haang4');
    assert.deepEqual(lex.get('，'), [['，', null]]);
  });

  test('has / readings：詞表只收讀音需要特別標註的詞（佢哋不在詞表，靠單字預設讀音）', () => {
    assert.equal(lex.has('開會'), true);
    assert.deepEqual(lex.readings('開會'), ['hoi1 wui2']);
    assert.equal(lex.has('佢哋'), false);
    assert.equal(lex.readings('會')[0], 'wui5');
    assert.deepEqual(lex.readings(''), []);
  });

  test('與原套件的 getJyutpingList 結果相同', { skip: !fs.existsSync(ORIGINAL) && '未安裝 to-jyutping（npm install）' }, async () => {
    const { getJyutpingList } = await import(ORIGINAL.href);
    for (const s of ['咁啱老世要求佢等陣要開會，剩低嘅嘢我會搞掂㗎喇。', '口中聲聲別了難掩渴望面容', '研究生命', '長大以後重新再嚟', 'abc 123']) {
      assert.deepEqual(lex.get(s), getJyutpingList(s), s);
    }
  });
});
