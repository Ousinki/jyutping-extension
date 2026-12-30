// node --test test/
// 默寫（spelling.js）：詞典沒有收錄的生詞（短句、自訂的詞、由 iPhone 同步過來的主題卡片短句）
// 用生詞自己帶着的釋義出題，不可以把詞頭（答案）當成題幹。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../spelling.js', import.meta.url), 'utf8');

/** 由 spelling.js 取出一個兩格縮排的函式的原始碼 */
function functionSource(name) {
  const start = src.indexOf(`  function ${name}(`);
  assert.ok(start !== -1, `${name} 在 spelling.js 裡`);
  const end = src.indexOf('\n  }\n', start);
  return src.slice(start, end + 4);
}

const context = vm.createContext({ ZhT: null });
vm.runInContext(`${functionSource('storedDefinitionOf')}\n${functionSource('getAllCleanQuizDefinitions')}\n${functionSource('isChineseText')}`, context);
const storedDefinitionOf = (w) => vm.runInContext('storedDefinitionOf', context)(w);
const allDefs = (entry, fallback) => [...vm.runInContext('getAllCleanQuizDefinitions', context)(entry, fallback)];

/** generateQuizQuestions 揀題幹的那幾行，照抄它的邏輯：詞典釋義 → 生詞自己的釋義 → 詞頭 */
function primaryDefinition(word, entry) {
  const defs = allDefs(entry, storedDefinitionOf(word));
  return defs.length > 0 ? defs[0] : (storedDefinitionOf(word) || word.character);
}

describe('詞典沒有收錄的生詞：用它自己帶着的釋義', () => {
  // 由 iPhone 收藏的主題卡片短句同步到瀏覽器後的樣子：沒有 explanation，釋義在 english
  const phrase = { character: '呢個餐有冇包嘢飲', jyutping: 'ni1 go3 caan1 jau5 mou5 baau1 je5 jam2', english: ['Does this set come with a drink'], notes: '' };

  test('english 的第一個釋義', () => {
    assert.equal(storedDefinitionOf(phrase), 'Does this set come with a drink');
    assert.equal(storedDefinitionOf({ character: 'x', english: ['', '  ', 'second'] }), 'second', '略過空的');
    assert.equal(storedDefinitionOf({ character: 'x', english: 'as a string' }), 'as a string', '舊資料的 english 是字串');
  });

  test('沒有 english 就用筆記的第一行', () => {
    assert.equal(storedDefinitionOf({ character: 'x', english: [], notes: '\n  落單時用\n第二行' }), '落單時用');
    assert.equal(storedDefinitionOf({ character: 'x', notes: '只有筆記' }), '只有筆記');
  });

  test('次序：explanation → english → notes；都沒有是空字串', () => {
    assert.equal(storedDefinitionOf({ explanation: 'old field', english: ['e'], notes: 'n' }), 'old field');
    assert.equal(storedDefinitionOf({ explanation: '  ', english: ['e'], notes: 'n' }), 'e');
    assert.equal(storedDefinitionOf({ character: 'x' }), '');
    assert.equal(storedDefinitionOf({ character: 'x', english: null, notes: null }), '');
    assert.equal(storedDefinitionOf(null), '');
  });

  test('題幹是釋義，不是詞頭本身（以前的錯：答案當成題目顯示）', () => {
    const def = primaryDefinition(phrase, undefined);
    assert.equal(def, 'Does this set come with a drink');
    assert.notEqual(def, phrase.character);
    assert.deepEqual(allDefs(undefined, storedDefinitionOf(phrase)), ['Does this set come with a drink']);
    // 只有筆記的自訂詞
    assert.equal(primaryDefinition({ character: '我個肚唔係好舒服', english: [], notes: '睇醫生時講' }, undefined), '睇醫生時講');
  });

  test('詞典有收錄的詞照舊用詞典的釋義', () => {
    const entry = { english: ['milk tea; tea with milk'] };
    assert.equal(primaryDefinition({ character: '奶茶', english: ['my own gloss'] }, entry), 'milk tea；tea with milk');
  });

  test('甚麼釋義都沒有的詞才退回詞頭（與以前一樣）', () => {
    assert.equal(primaryDefinition({ character: '孤詞' }, undefined), '孤詞');
  });

  test('spelling.js 三處都經 storedDefinitionOf，不再直接讀 explanation', () => {
    assert.equal((src.match(/storedDefinitionOf\(/g) || []).length, 4, '定義一次，用三次（干擾項、釋義清單、題幹的後備）');
    assert.doesNotMatch(src, /\.explanation \|\|/, '沒有只讀 explanation 的後備');
    assert.match(src, /getAllCleanQuizDefinitions\(entry, storedDefinitionOf\(word\)\)/);
    assert.match(src, /: \(storedDefinitionOf\(word\) \|\| trad\);/);
    assert.match(src, /getAllCleanQuizDefinitions\(e, storedDefinitionOf\(w\)\)/);
  });
});
