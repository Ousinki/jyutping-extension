// node --test test/wordbook-senses.test.mjs
// 生詞本詳情欄的義項層級（粵語釋義 → 對譯 → 例句，同 app）與例句預設展開規則；
// 以及 wordbook.js 的 ∨ / ∧ 切換只認專屬按鈕，不會被「粵」徽章裡的地球 <svg> 搶走。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  buildDetailSenses, sensesFromLegacy, countExamples, shouldExpandExamplesByDefault,
  MAX_SENSES, CONCISE_MAX_SENSES, CONCISE_MAX_EXAMPLES,
} from '../src/shared/wordbook-senses.js';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const eg = (yue, eng) => ({ yue, eng });

// dictionary.json 裡「讀音」的實際形狀（english[] / examples[] 由 entries[0].defs 攤平而來）
const DUK_JAM = {
  traditional: '讀音',
  english: ['[粵] 字詞嘅發音，即係點讀佢出嚟（量詞：個）', 'pronunciation'],
  examples: [[eg('呢個字有兩個唔同嘅讀音。', 'There are two different pronunciations of this word.')], null],
  entries: [{
    pos: '名詞',
    defs: [{ yue: '字詞嘅發音，即係點讀佢出嚟（量詞：個）', eng: 'pronunciation', egs: [eg('呢個字有兩個唔同嘅讀音。', 'There are two different pronunciations of this word.')] }],
  }],
};

describe('buildDetailSenses：一個義項 = 粵語釋義 + 配對對譯 + 例句', () => {
  test('讀音：對譯緊貼粵語釋義，不再成為例句下面的「第二個釋義」', () => {
    const senses = buildDetailSenses(DUK_JAM);
    assert.equal(senses.length, 1);
    assert.equal(senses[0].yue, '字詞嘅發音，即係點讀佢出嚟（量詞：個）');
    assert.equal(senses[0].eng, 'pronunciation');
    assert.equal(senses[0].egs.length, 1);
  });

  test('優先用 entries[0].defs（普通話模式的本地化譯文就在這裡）', () => {
    const zh = { ...DUK_JAM, entries: [{ defs: [{ yue: '字詞嘅發音', eng: '字詞的發音', zh: true, egs: [] }] }] };
    // zh 標記保留：詳情欄據此把譯文標成 lang="zh"
    assert.deepEqual(buildDetailSenses(zh), [{ yue: '字詞嘅發音', eng: '字詞的發音', zh: true, egs: [] }]);
  });

  test('只取第一個 entry（與舊版平鋪列表範圍一致），最多 MAX_SENSES 個義項', () => {
    const many = { entries: [{ defs: Array.from({ length: 14 }, (_, i) => ({ eng: `sense ${i}` })) }, { defs: [{ eng: 'other entry' }] }] };
    const senses = buildDetailSenses(many);
    assert.equal(senses.length, MAX_SENSES);
    assert.ok(!senses.some((s) => s.eng === 'other entry'));
  });

  test('沒有 entries 時從平鋪列表還原：[粵] 行 + 緊隨的對譯行配對；純英文行各自成義項', () => {
    const senses = sensesFromLegacy(
      ['[粵] 用腳前進', 'to walk', '[粵] 周圍行', 'to stroll', 'to go', 'to travel'],
      [[eg('行路', 'walk')], null, null, [eg('行街', 'go shopping')], null, null],
    );
    assert.deepEqual(senses.map((s) => [s.yue, s.eng, s.egs.length]), [
      ['用腳前進', 'to walk', 1],
      ['周圍行', 'to stroll', 1], // 例句掛在對譯行的舊資料亦歸入同一義項
      ['', 'to go', 0],
      ['', 'to travel', 0],
    ]);
    assert.deepEqual(buildDetailSenses({ english: ['to go'], examples: [null] }), [{ yue: '', eng: 'to go', egs: [] }]);
  });

  test('連續兩個粵語釋義不會把第二個當成第一個的對譯', () => {
    const senses = sensesFromLegacy(['[粵] 甲', '[粵] 乙', 'B'], [null, null, null]);
    assert.deepEqual(senses.map((s) => [s.yue, s.eng]), [['甲', ''], ['乙', 'B']]);
  });

  test('空白 / 無效輸入', () => {
    assert.deepEqual(buildDetailSenses(null), []);
    assert.deepEqual(buildDetailSenses({}), []);
    assert.deepEqual(buildDetailSenses({ entries: [{ defs: [{ yue: '', eng: '' }] }] }), []);
    assert.deepEqual(buildDetailSenses({ entries: [{ defs: [{ yue: 'x', egs: [null, { yue: '' }, eg('ok', '')] }] }] })[0].egs, [eg('ok', '')]);
  });
});

describe('shouldExpandExamplesByDefault：簡短詞條展開，較長詞條收起', () => {
  const sense = (n) => ({ yue: 'y', eng: 'e', egs: Array.from({ length: n }, (_, i) => eg(`例${i}`, '')) });

  test('門檻：≤ 2 個義項且例句總數 ≤ 3', () => {
    assert.equal(CONCISE_MAX_SENSES, 2);
    assert.equal(CONCISE_MAX_EXAMPLES, 3);
  });

  test('讀音（1 義項 1 例句）→ 展開', () => {
    assert.equal(shouldExpandExamplesByDefault(buildDetailSenses(DUK_JAM)), true);
  });

  test('2 義項共 3 例句 → 展開；共 4 例句 → 收起', () => {
    assert.equal(shouldExpandExamplesByDefault([sense(2), sense(1)]), true);
    assert.equal(shouldExpandExamplesByDefault([sense(2), sense(2)]), false);
  });

  test('3 個以上義項 → 收起（即使例句很少）', () => {
    assert.equal(shouldExpandExamplesByDefault([sense(1), sense(0), sense(0)]), false);
  });

  test('沒有例句 → 無需展開', () => {
    assert.equal(shouldExpandExamplesByDefault([sense(0)]), false);
    assert.equal(countExamples([sense(0), sense(2)]), 2);
  });
});

describe('wordbook.js 接線', () => {
  const js = read('wordbook.js');
  const html = read('wordbook.html');

  test('由 build.mjs 打包成全域 JyutWordbookSenses，在 wordbook.js 之前載入並列入打包清單', () => {
    assert.match(read('build.mjs'), /in: 'src\/shared\/wordbook-senses\.js', out: 'wordbook-senses\.js', globalName: 'JyutWordbookSenses'/);
    assert.match(read('scripts/package.sh'), /wordbook-senses\.js \\/);
    const helper = html.indexOf('<script src="wordbook-senses.js"></script>');
    assert.ok(helper > 0 && helper < html.indexOf('<script src="wordbook.js"></script>'));
  });

  test('詳情欄按義項渲染：粵語釋義 → 對譯 → 例句，不再逐行遍歷 entry.english', () => {
    assert.match(js, /WbSenses\.buildDetailSenses\(entry\)/);
    assert.match(js, /WbSenses\.shouldExpandExamplesByDefault\(senses\)/);
    assert.doesNotMatch(js, /entry\.english\.slice\(0, 10\)\.map/);
    const block = js.slice(js.indexOf('const defItems = senses.map'), js.indexOf('<div class="definition-section">'));
    const iYue = block.indexOf('${yueRow}');
    const iTrans = block.indexOf('${transRow}');
    const iEx = block.indexOf('${exampleHtml}');
    assert.ok(iYue > 0 && iYue < iTrans && iTrans < iEx, '次序必須是 粵 → 對譯 → 例句');
  });

  test('∨ / ∧ 切換用專屬按鈕與 class，不再用 querySelector(\'svg\') 旋轉（會抓到粵語徽章的地球圖標）', () => {
    assert.doesNotMatch(js, /currentTarget\.querySelector\('svg'\)/);
    assert.match(js, /class="def-examples-toggle" aria-expanded=/);
    assert.match(js, /class="def-examples-chevron"/);
    // 標題列點擊忽略徽章 / 連結 / 按鈕，以及正在選取文字的情況
    assert.match(js, /e\.target\.closest\('\.def-examples-toggle, \.badge-yue,[^']*'\)\) return;/);
    assert.match(js, /!sel\.isCollapsed/);
    // 旋轉由 CSS 驅動，帶過渡
    assert.match(html, /\.def-sense\.is-expanded \.def-examples-chevron \{\s*transform: rotate\(180deg\);/);
    assert.match(html, /\.def-examples-chevron \{[^}]*transition: transform/);
  });

  test('顯示 / 收起例句文案六種語言齊全（含粵文）', () => {
    assert.equal((js.match(/wordbookShowExamples: '/g) || []).length, 6);
    assert.equal((js.match(/wordbookHideExamples: '/g) || []).length, 6);
  });
});
