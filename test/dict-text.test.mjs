// node --test test/dict-text.test.mjs
// 詞典文字的顯示與清理：HTML 轉義、see-also 標記、"[粵] " 記號、沒有釋義的詞條、匯出格式。
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  escapeHtml, dictHtml, plainDictText, splitYueMarker, cleanGloss, cleanGlossList,
  normalizeDef, hasDefText, isDefinitionless, csvCell, markdownCell, tsvCell, exportGloss, noDefinitionText,
} from '../src/shared/dict-text.js';
import * as zhT from '../src/content/zh-translations.js';
import { cleanGlossList as syncCleanGlossList } from '../wordbook-sync.js';
import { buildDetailSenses } from '../src/shared/wordbook-senses.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const link = (w) => `<span class="see-also-link" data-word="${w}">${w}</span>`;

describe('HTML 轉義', () => {
  test('唔使本：「<action>-happy」是文字，不可以被當成標籤吃掉', () => {
    const eng = "as if there's no cost or repercussion; <action>-happy (literally: at no cost)";
    const html = dictHtml(eng);
    assert.ok(html.includes('&lt;action&gt;-happy'));
    assert.doesNotMatch(html, /<action>/);
    assert.ok(html.includes('there&#39;s'));
    assert.equal(plainDictText(eng), eng, '純文字不刪「<action>」');
  });

  test('只有詞典自己的 see-also 連結保留為標籤，其餘標籤一律轉義', () => {
    assert.equal(dictHtml(`${link('制定')}嘅安排 & <b>x</b>`), `${link('制定')}嘅安排 &amp; &lt;b&gt;x&lt;/b&gt;`);
    assert.equal(dictHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
    assert.equal(dictHtml('<span class="see-also-link" data-word="a" onclick="x">a</span>'),
      '&lt;span class=&quot;see-also-link&quot; data-word=&quot;a&quot; onclick=&quot;x&quot;&gt;a&lt;/span&gt;');
    assert.equal(escapeHtml(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
    assert.equal(dictHtml(null), '');
  });
});

describe('"[粵] " 記號與 see-also 標記不外流', () => {
  test('splitYueMarker / cleanGloss', () => {
    assert.deepEqual(splitYueMarker('[粵] 一種硬糖'), { yue: true, text: '一種硬糖' });
    assert.deepEqual(splitYueMarker('ring pop'), { yue: false, text: 'ring pop' });
    assert.equal(cleanGloss(`[粵] ${link('制定')}嘅安排；${link('制度')}`), '制定嘅安排；制度');
    assert.equal(cleanGloss('policy; system'), 'policy; system');
  });

  test('cleanGlossList：空行與相鄰重複不要；接受字串', () => {
    assert.deepEqual(cleanGlossList(['[粵] 甲', '甲', '', null, ' b ', `${link('乙')}`]), ['甲', 'b', '乙']);
    assert.deepEqual(cleanGlossList('[粵] 甲'), ['甲']);
    assert.deepEqual(cleanGlossList(undefined), []);
    assert.equal(exportGloss(['[粵] 甲', 'a']), '甲; a');
  });

  test('同步模組（不經打包）的清理與共用模組一致', () => {
    for (const list of [['[粵] 甲', '甲', '', ' b ', link('乙')], [`[粵] ${link('制定')}嘅安排`, 'policy'], 'x', [], null]) {
      assert.deepEqual(syncCleanGlossList(list), cleanGlossList(list));
    }
  });

  test('生詞本的儲存、匯出、AI 提示與拼寫練習都經過清理', () => {
    const storage = read('src/content/wordbook-storage.js');
    assert.match(storage, /english: cleanGlossList\(/);
    for (const use of ['.map(csvCell)', '.map(markdownCell)', '.map(tsvCell)', 'exportGloss(w.english)']) assert.ok(storage.includes(use), use);
    const wordbook = read('wordbook.js');
    assert.doesNotMatch(wordbook, /english: entry\.english\b(?! \?)/, '不可以把詞典的原始 english[] 直接存進生詞本');
    assert.ok(wordbook.includes('cleanGlossList(entry.english)'));
    assert.ok(read('wordbook-sync.js').includes('english: cleanGlossList(item.english)'));
    assert.ok(read('spelling.js').includes('plainDictText'));
  });
});

describe('義項的規範形狀', () => {
  test('粵語釋義放在 eng 的舊資料歸位到 yue', () => {
    assert.deepEqual(normalizeDef({ yue: '', eng: '[粵] 一種硬糖', egs: [] }), { yue: '一種硬糖', eng: '', zh: false, egs: [] });
    const d = normalizeDef({ yue: '粵', eng: 'en' });
    assert.deepEqual([d.yue, d.eng, d.zh, d.egs], ['粵', 'en', false, []]);
  });

  test('只有英文、只有普通話、沒有釋義', () => {
    assert.equal(normalizeDef({ yue: '', eng: 'sawdust' }).zh, false);
    assert.deepEqual(normalizeDef({ yue: '', eng: '鋸末', zh: true, egs: [] }), { yue: '', eng: '鋸末', zh: true, egs: [] });
    assert.equal(normalizeDef({ yue: '', eng: '', zh: true }).zh, false);
    assert.equal(hasDefText({ yue: '', eng: '  ' }), false);
    assert.equal(isDefinitionless({ id: 0, defs: [] }), true);
    assert.equal(isDefinitionless({ id: 0, defs: [{ yue: '', eng: '' }] }), true);
    assert.equal(isDefinitionless({ id: 0, defs: [{ yue: '', eng: '鋸末', zh: true }] }), false);
    assert.equal(isDefinitionless(null), true);
  });

  test('沒有釋義時顯示的一行字（與 app 相同），各介面語言都有', () => {
    assert.equal(noDefinitionText('zh-HK'), '暫無釋義，可查讀音');
    assert.equal(noDefinitionText('zh-CN'), '暂无释义，可查读音');
    assert.match(noDefinitionText('en'), /No definition/);
    for (const lang of ['zh-TW', 'ja', 'ko', 'xx']) assert.ok(noDefinitionText(lang));
  });

  test('生詞本詳情欄：[粵] 歸位，普通話釋義帶 zh', () => {
    assert.deepEqual(buildDetailSenses({ entries: [{ id: 0, defs: [{ yue: '', eng: '[粵] 甲', egs: [] }, { yue: '', eng: 'b', egs: [] }] }] }),
      [{ yue: '甲', eng: '', egs: [] }, { yue: '', eng: 'b', egs: [] }]);
    assert.deepEqual(buildDetailSenses({ entries: [{ id: 0, defs: [{ yue: '', eng: '鋸末', zh: true, egs: [] }] }] }),
      [{ yue: '', eng: '鋸末', zh: true, egs: [] }]);
  });
});

describe('普通話釋義的補充詞條（《開放粵語詞典》）', () => {
  test('沒有附表譯文時，簡體介面把 zh 釋義逐字轉簡體；繁體介面與英文義項不動', () => {
    const entry = { id: 0, defs: [{ yue: '', eng: '鋸末', zh: true, egs: [] }, { yue: '', eng: 'sawdust', egs: [] }] };
    const conv = (s) => s.replace(/鋸/g, '锯');
    const out = zhT.convertInlineZh(entry, conv);
    assert.equal(out.defs[0].eng, '锯末');
    assert.equal(out.defs[1].eng, 'sawdust');
    assert.equal(entry.defs[0].eng, '鋸末', '不改原物件');
    assert.equal(zhT.convertInlineZh(entry), entry);
  });

  test('zh-translations 的全域物件帶有共用的清理函式（生詞本與拼寫頁使用）', () => {
    for (const name of ['dictHtml', 'plainDictText', 'cleanGlossList', 'exportGloss', 'csvCell', 'markdownCell', 'tsvCell', 'noDefinitionText', 'escapeHtml']) {
      assert.equal(typeof zhT[name], 'function', name);
    }
  });
});

describe('匯出格式', () => {
  test('CSV：雙引號寫兩次，換行變空格', () => {
    assert.equal(csvCell('he said "hi"\nok'), '"he said ""hi"" ok"');
    assert.equal(csvCell(null), '""');
  });
  test('Markdown 表格與 Tab 分隔', () => {
    assert.equal(markdownCell('a|b\nc'), 'a\\|b c');
    assert.equal(tsvCell('a\tb\nc'), 'a b c');
  });
});

describe('彈窗', () => {
  const content = read('src/content/index.js');
  test('釋義、例句與相關詞都經 dictHtml / escapeHtml 才放進 innerHTML', () => {
    assert.ok(content.includes('dictHtml('));
    assert.ok(content.includes('def-none'));
    assert.ok(content.includes('def-zh-only'));
    assert.ok(read('popup.css').includes('.def-item.def-none'));
  });
});
