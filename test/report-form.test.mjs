// node --test test/report-form.test.mjs
// 詞條反饋彈窗：書布標題帶視覺設計、「發送」精簡文案、精確提取目標詞所在句子、
// 開啟期間完全釘選（游標移開／滾動／點擊網頁／IME Esc／發送失敗皆不丟失草稿，僅點 ✕ 或發送成功後關閉）。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { extractReportSentence } from '../src/content/report-context.js';
import { shouldOpenQaOnDblclick } from '../src/content/popup-qa-layout.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('extractReportSentence：精確提取含目標詞的真實句子（而非整段開頭）', () => {
  test('維基百科真實截圖情境：「對於」位於段落第二句 → 提取第二句而非段落首句「生命是一種特徵…」', () => {
    const para = '生命是一種特徵，物質存在的一種活躍形式。目前對於生命的定義在學術界還無共識，較流行的定義是一類維持體內平衡。';
    const idx = para.indexOf('對於');
    const res = extractReportSentence(para, '對於', idx);
    assert.equal(res.fullSentence, '目前對於生命的定義在學術界還無共識，較流行的定義是一類維持體內平衡。');
    assert.deepEqual(res.previewParts, {
      before: '目前',
      match: '對於',
      after: '生命的定義在學術界還無共識，較流行的定義是一類維持體內平衡。',
    });
  });

  test('同一段落多次出現同一詞（如「生命」出現三次）→ 依 charOffsetHint 命中懸停的那一句', () => {
    const para = '生命是一種特徵。目前對於生命的定義在學術界還無共識。生命包含所有特性。';
    const secondIdx = para.indexOf('生命', 5);
    const res = extractReportSentence(para, '生命', secondIdx);
    assert.equal(res.fullSentence, '目前對於生命的定義在學術界還無共識。');
    assert.equal(res.previewParts.before, '目前對於');
    assert.equal(res.previewParts.match, '生命');
  });

  test('超長單句且目標詞在句尾 → 預覽自動左截斷加省略號，確保目標詞始終出現在兩行預覽內', () => {
    const longClause = '在地球的生物圈內可以找到許多不同的生物，在這些生物中都有共同的特徵，都是由以碳和水為基礎的細胞構成，有其組織以及可以遺傳的基因資訊。';
    const idx = longClause.indexOf('遺傳');
    const res = extractReportSentence(longClause, '遺傳', idx);
    assert.ok(res.previewParts.before.startsWith('…'), `expected leading ellipsis, got: ${res.previewParts.before}`);
    assert.equal(res.previewParts.match, '遺傳');
    assert.ok(res.fullSentence.includes('在地球的生物圈內') && res.fullSentence.includes('遺傳的基因資訊。'));
  });
});

describe('反饋彈窗文案、書布設計與防丟稿釘選生命週期', () => {
  test('多語言按鈕文案統一精簡為「發送 / 发送 / Send / 送信 / 전송」（不再顯示冗長「發送報告」）', () => {
    const indexSrc = read('src/content/index.js');
    assert.match(indexSrc, /dictReportSend:\s*"發送"/);
    assert.match(indexSrc, /dictReportSend:\s*"发送"/);
    assert.match(indexSrc, /dictReportSend:\s*"Send"/);
    assert.match(indexSrc, /dictReportSend:\s*"送信"/);
    assert.match(indexSrc, /dictReportSend:\s*"전송"/);

    const expected = {
      zh_TW: '發送',
      zh_CN: '发送',
      en: 'Send',
      ja: '送信',
      ko: '전송',
    };
    for (const [loc, label] of Object.entries(expected)) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      assert.equal(msgs.dictReportSend?.message, label, `_locales/${loc} dictReportSend`);
    }
  });

  test('反饋表單採用書布標題帶（與頂部箭頭無縫銜接），右上角 ✕ 關閉、右下角單一「發送」主按鈕', () => {
    const indexSrc = read('src/content/index.js');
    const css = read('popup.css');
    assert.match(indexSrc, /class="report-form-header"/);
    assert.match(indexSrc, /class="report-cancel-icon"/);
    assert.match(indexSrc, /class="report-send-btn"/);
    assert.doesNotMatch(indexSrc, /class="report-cancel-btn"/, '移除右下角重複的取消按鈕，統一由右上角 ✕ 關閉');
    assert.match(css, /#cantonese-popup-dict\.popup-theme-bookcloth\s+\.report-form-header/);
  });

  test('雙擊反饋表單內部不會誤觸 AI 隨身問答', () => {
    const fakeTarget = {
      nodeType: 1,
      closest: (sel) => (sel.includes('.popup-report-form') ? {} : null),
    };
    assert.equal(shouldOpenQaOnDblclick(fakeTarget), false);
  });

  test('開啟反饋期間完全釘選：游標移開懸停其他詞、滾動、點擊網頁、按 Esc 或發送失敗皆不關閉不丟稿；hidePopup 不破壞預設隱藏狀態', () => {
    const indexSrc = read('src/content/index.js');

    // 1. handleMouseOver 開頭必須攔截 isReportFormOpen()，避免游標移出彈窗掠過網頁文字時覆寫彈窗
    const hoverStart = indexSrc.indexOf('  function handleMouseOver(e) {');
    const hoverHead = indexSrc.slice(hoverStart, hoverStart + 900);
    assert.match(hoverHead, /if \(isReportFormOpen\(\)\) return;/);

    // 2. scroll / mousedown / dblclick / Escape 皆保護開啟中的反饋表單
    const scrollIdx = indexSrc.indexOf("document.addEventListener('scroll'");
    const scrollBody = indexSrc.slice(scrollIdx, scrollIdx + 350);
    assert.match(scrollBody, /isReportFormOpen\(\)/);

    const escIdx = indexSrc.indexOf("if (e.key === 'Escape')");
    const escBody = indexSrc.slice(escIdx, escIdx + 240);
    assert.match(escBody, /isReportFormOpen\(\)/);

    // 3. hidePopup 重置 .popup-inner 子元素時，不得把 .popup-report-form 的 display 清空為可見
    const hideIdx = indexSrc.indexOf('  function hidePopup(keepHighlight = false) {');
    const hideBody = indexSrc.slice(hideIdx, hideIdx + 1800);
    assert.match(hideBody, /popup-report-form/);

    // 4. 點擊右上角 ✕ 或發送成功時才關閉整個彈窗（hidePopup），發送失敗時保留表單與用戶輸入內容
    const sendIdx = indexSrc.indexOf("popup.querySelector('.report-send-btn').addEventListener('click'");
    const sendBody = indexSrc.slice(sendIdx, sendIdx + 2600);
    assert.match(sendBody, /if \(!userDesc\)/, '空白內容先提示聚焦，不誤發空報告');
    assert.match(sendBody, /if \(sentOk\)/, '僅在發送成功時自動關閉彈窗，失敗時保留草稿供重試');
  });
});
