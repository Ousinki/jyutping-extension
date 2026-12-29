import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  sanitizeTranslatedHtml,
  classifyParagraphRegister,
  resolveParagraphTranslationPlan,
  collectFullPageTranslatableBlocks,
} from '../src/content/paragraph-translate.js';

describe('paragraph-translate', () => {
  it('sanitizes untrusted HTML while preserving safe inline markup and links', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
    const prevDoc = globalThis.document;
    globalThis.document = dom.window.document;
    try {
      const cleaned = sanitizeTranslatedHtml(
        '你好 <a href="https://jyut.hk" onclick="evil()">粵典</a><script>alert(1)</script><a href="javascript:alert(2)">bad</a>'
      );
      assert.ok(cleaned.includes('href="https://jyut.hk"'));
      assert.ok(!cleaned.includes('onclick'));
      assert.ok(!cleaned.includes('<script'));
      assert.ok(!cleaned.includes('javascript:'));
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it('classifies Traditional Cantonese, Guangzhou Simplified Cantonese, and mixed-English Cantonese as cantonese', () => {
    assert.equal(classifyParagraphRegister('早幾日老師嘅 vibe writing 睇得有啲辛苦'), 'cantonese');
    assert.equal(classifyParagraphRegister('你几时得闲出嚟食饭？佢话冇问题'), 'cantonese');
    assert.equal(classifyParagraphRegister('冇意見 = 你想就去馬'), 'cantonese');
    assert.equal(classifyParagraphRegister('大家好，我係 Green，希望一齊幫手！'), 'cantonese');
  });

  it('classifies Simplified Mandarin, Traditional Written Chinese (including 關係/體係), and Foreign text accurately', () => {
    assert.equal(classifyParagraphRegister('这项研究显示他们没有发现任何异常情况'), 'mandarin_hans');
    assert.equal(classifyParagraphRegister('前几天写得有点辛苦，我们明天再继续讨论'), 'mandarin_hans');
    assert.equal(classifyParagraphRegister('這兩者之間沒有直接關係，系統體係很完整'), 'written_hant');
    assert.equal(classifyParagraphRegister('這項研究顯示氣候變化正在加劇，我們需要立即行動'), 'written_hant');
    assert.equal(classifyParagraphRegister('These days most editor discussions are in the telegram group.'), 'foreign');
    assert.equal(classifyParagraphRegister('今日はいい天気ですね'), 'foreign');
    assert.equal(classifyParagraphRegister('안녕하세요 반갑습니다'), 'foreign');
  });

  it('resolves bidirectional auto translation plans and binds speaker to the Cantonese side', () => {
    const yuePlan = resolveParagraphTranslationPlan('早幾日睇得有啲辛苦', {
      configuredDirection: 'auto',
      uiLang: 'zh-HK',
      zhScript: 'auto',
    });
    assert.equal(yuePlan.register, 'cantonese');
    assert.equal(yuePlan.effectiveDirection, 'yue_to_target');
    assert.equal(yuePlan.sourceLang, 'yue');
    assert.equal(yuePlan.targetLang, 'zh-Hans');
    assert.equal(yuePlan.speakSide, 'source');

    const yueToEnPlan = resolveParagraphTranslationPlan('你几时得闲出嚟食饭？', {
      configuredDirection: 'auto',
      uiLang: 'en',
      zhScript: 'auto',
    });
    assert.equal(yueToEnPlan.effectiveDirection, 'yue_to_target');
    assert.equal(yueToEnPlan.sourceLang, 'yue');
    assert.equal(yueToEnPlan.targetLang, 'en');
    assert.equal(yueToEnPlan.speakSide, 'source');

    const hantWrittenPlan = resolveParagraphTranslationPlan('這項研究顯示他們沒有發現異常', {
      configuredDirection: 'auto',
      uiLang: 'zh-HK',
      zhScript: 'auto',
    });
    assert.equal(hantWrittenPlan.register, 'written_hant');
    assert.equal(hantWrittenPlan.effectiveDirection, 'target_to_yue');
    assert.equal(hantWrittenPlan.sourceLang, 'zh-Hant');
    assert.equal(hantWrittenPlan.targetLang, 'yue');
    assert.equal(hantWrittenPlan.speakSide, 'translation');

    const hansPlan = resolveParagraphTranslationPlan('这项研究显示他们没有发现异常', {
      configuredDirection: 'auto',
      uiLang: 'zh-CN',
    });
    assert.equal(hansPlan.register, 'mandarin_hans');
    assert.equal(hansPlan.effectiveDirection, 'target_to_yue');
    assert.equal(hansPlan.sourceLang, 'zh-Hans');
    assert.equal(hansPlan.targetLang, 'yue');
    assert.equal(hansPlan.speakSide, 'translation');

    // 粵文介面（uiLang: 'yue'）+ auto 對照語言：粵語原文譯為繁體書面語（絕不粵譯粵），外語/普通話原文照常譯為粵語
    const yueUiCantoneseSrc = resolveParagraphTranslationPlan('早幾日睇得有啲辛苦', {
      configuredDirection: 'auto',
      uiLang: 'yue',
      zhScript: 'auto',
      contrastTargetLang: 'auto',
    });
    assert.equal(yueUiCantoneseSrc.effectiveDirection, 'yue_to_target');
    assert.equal(yueUiCantoneseSrc.sourceLang, 'yue');
    assert.equal(yueUiCantoneseSrc.targetLang, 'zh-Hant');
    assert.equal(yueUiCantoneseSrc.speakSide, 'source');

    const yueUiEnglishSrc = resolveParagraphTranslationPlan('These days most discussions are in the group.', {
      configuredDirection: 'auto',
      uiLang: 'yue',
      contrastTargetLang: 'auto',
    });
    assert.equal(yueUiEnglishSrc.effectiveDirection, 'target_to_yue');
    assert.equal(yueUiEnglishSrc.targetLang, 'yue');
    assert.equal(yueUiEnglishSrc.speakSide, 'translation');

    // 顯式指定對照語言（如英文）時，覆蓋粵文介面的預設對照語言
    const yueUiExplicitEn = resolveParagraphTranslationPlan('早幾日睇得有啲辛苦', {
      configuredDirection: 'auto',
      uiLang: 'yue',
      contrastTargetLang: 'en',
    });
    assert.equal(yueUiExplicitEn.effectiveDirection, 'yue_to_target');
    assert.equal(yueUiExplicitEn.targetLang, 'en');

    const foreignPlan = resolveParagraphTranslationPlan('Love your enthusiasm! Let me know if you have questions.', {
      configuredDirection: 'auto',
      uiLang: 'zh-HK',
    });
    assert.equal(foreignPlan.register, 'foreign');
    assert.equal(foreignPlan.effectiveDirection, 'target_to_yue');
    assert.equal(foreignPlan.sourceLang, 'auto');
    assert.equal(foreignPlan.targetLang, 'yue');
    assert.equal(foreignPlan.speakSide, 'translation');

    // Manual direction lock overrides auto detection
    const lockedPlan = resolveParagraphTranslationPlan('這項研究顯示他們沒有發現異常', {
      configuredDirection: 'yue_to_target',
      uiLang: 'zh-HK',
      zhScript: 'hant',
    });
    assert.equal(lockedPlan.effectiveDirection, 'yue_to_target');
    assert.equal(lockedPlan.sourceLang, 'yue');
    assert.equal(lockedPlan.targetLang, 'zh-Hant');
    assert.equal(lockedPlan.speakSide, 'source');
  });

  it('wires always-auto bidirectional routing, Cantonese-side speaker audio, focus-ring suppression, and removes legacy direction switcher UI', () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const indexSrc = fs.readFileSync(path.join(__dirname, '../src/content/index.js'), 'utf8');
    const bgSrc = fs.readFileSync(path.join(__dirname, '../background.js'), 'utf8');
    const optSrc = fs.readFileSync(path.join(__dirname, '../options.js'), 'utf8');
    const optHtml = fs.readFileSync(path.join(__dirname, '../options.html'), 'utf8');

    // 1. index.js uses resolveParagraphTranslationPlan & binds speaker to Cantonese side without focus rings
    assert.match(indexSrc, /resolveParagraphTranslationPlan\(/);
    assert.doesNotMatch(indexSrc, /configuredDirection:/, 'content script always uses automatic bidirectional detection');
    assert.match(indexSrc, /getParagraphTransMode:\s*\(\)\s*=>\s*paragraphTransMode/);
    assert.match(indexSrc, /\.jyutping-speaker-btn[\s\S]{0,400}outline:\s*none\s*!important/);
    assert.match(indexSrc, /speakerIcon\.addEventListener\(\s*'mousedown'/);
    assert.match(indexSrc, /speakSide\s*===\s*'source'/);

    // 2. background.js passes explicit sourceLang ('yue' for Cantonese) instead of hardcoded 'auto'
    assert.match(bgSrc, /request\.sourceLang/);

    // 3. options.html & options.js have removed the redundant manual direction switcher UI
    assert.doesNotMatch(optHtml, /paraTransDirectionContainer/);
    assert.doesNotMatch(optHtml, /paraDirSwitcher/);
    assert.doesNotMatch(optSrc, /toggleParaTransDirection/);

    // 4. Global whole-page commands (inspect-ruby & toggle-full-translate) default to unset (no suggested_key)
    //    and use Chrome native commands + options "修改快捷鍵" UI
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
    assert.ok(manifest.commands && manifest.commands['inspect-ruby'], 'manifest registers inspect-ruby command');
    assert.ok(manifest.commands && manifest.commands['toggle-full-translate'], 'manifest registers toggle-full-translate command');
    assert.equal(manifest.commands['inspect-ruby'].suggested_key, undefined, 'inspect-ruby defaults to unset');
    assert.equal(manifest.commands['toggle-full-translate'].suggested_key, undefined, 'toggle-full-translate defaults to unset');
    assert.equal(manifest.commands['toggle-full-translate'].description, '__MSG_cmdToggleFullTranslate__');

    // 5. Full-text ruby demo hides fake keycaps when no shortcut is bound (no hardcoded ⇧ ⌘ F fallback)
    assert.doesNotMatch(optHtml, /<div class="demo-key">⌘<\/div>/);
    assert.doesNotMatch(optSrc, /⇧\+⌘\+F|Ctrl\+Shift\+F/);

    for (const locale of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msg = JSON.parse(fs.readFileSync(path.join(__dirname, `../_locales/${locale}/messages.json`), 'utf8'));
      assert.ok(msg.cmdToggleFullTranslate?.message, `${locale}.cmdToggleFullTranslate exists`);
      assert.ok(msg.optParaTransTitle?.message, `${locale}.optParaTransTitle exists`);
      assert.ok(msg.optParaTransEngine?.message, `${locale}.optParaTransEngine exists`);
      assert.ok(msg.optToggleExtShortcutTitle?.message, `${locale}.optToggleExtShortcutTitle exists`);
    }
    const zhTwMsg = JSON.parse(fs.readFileSync(path.join(__dirname, '../_locales/zh_TW/messages.json'), 'utf8'));
    const zhCnMsg = JSON.parse(fs.readFileSync(path.join(__dirname, '../_locales/zh_CN/messages.json'), 'utf8'));
    assert.equal(zhTwMsg.optParaTransTitle.message, '段落與全文翻譯');
    assert.equal(zhCnMsg.optParaTransTitle.message, '段落与全文翻译');
    assert.equal(zhTwMsg.optParaTransEngine.message, '翻譯引擎');
    assert.equal(zhCnMsg.optParaTransEngine.message, '翻译引擎');

    assert.match(optHtml, /id="toggleExtShortcutContainer"/);
    assert.match(optHtml, /id="toggleExtShortcutDesc"/);
    assert.match(optHtml, /id="modifyToggleExtShortcutBtn"/);
    assert.match(optSrc, /cmd\.name\s*===\s*'_execute_action'/);
    assert.match(optHtml, /id="modifyFullPageTransShortcutBtn"/);
    assert.match(optHtml, /id="fullPageTransShortcutDesc"/);
    assert.doesNotMatch(optHtml, /shortcut-recorder-btn/);
    assert.match(indexSrc, /toggleFullPageTranslation/);
    assert.doesNotMatch(indexSrc, /matchesShortcutEvent/);
    assert.match(bgSrc, /command\s*===\s*'toggle-full-translate'/);
  });

  it('collects clean leaf content blocks for full-page translation while skipping nav, code, and nested wrappers', () => {
    const dom = new JSDOM(`<!DOCTYPE html>
      <html><body>
        <nav><p>網站導航欄不應被翻譯</p></nav>
        <main>
          <h1>粵語專欄標題測試</h1>
          <p>早幾日老師嘅 vibe writing 睇得有啲辛苦。</p>
          <blockquote>
            <p>呢句係引用入面嘅獨立段落，只應該翻譯內層 p 而唔係外層 blockquote。</p>
          </blockquote>
          <div class="forum-post">你几时得闲出嚟食饭？<br>佢话听日冇问题。</div>
          <div class="tiny-ui">登入</div>
          <pre><code>const cantonese = "唔應該翻譯代碼塊";</code></pre>
        </main>
        <footer><p>版權所有 不應翻譯頁尾</p></footer>
      </body></html>
    `);
    const blocks = collectFullPageTranslatableBlocks(dom.window.document.body);
    const tagsAndTexts = blocks.map((el) => `${el.tagName}:${el.textContent.trim().slice(0, 10)}`);

    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].tagName, 'H1');
    assert.equal(blocks[1].tagName, 'P');
    assert.equal(blocks[2].tagName, 'P');
    assert.equal(blocks[3].tagName, 'DIV');
    assert.ok(blocks[3].classList.contains('forum-post'));
    assert.ok(!tagsAndTexts.some((s) => s.includes('導航') || s.includes('版權') || s.includes('代碼') || s.includes('登入')));
  });

  it('uses warm bookcloth dark-surface tokens on options segmented-slider instead of cool blue-tinted grey', () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const optHtml = fs.readFileSync(path.join(__dirname, '../options.html'), 'utf8');
    assert.doesNotMatch(optHtml, /#2e2c33/i, 'must not use violet-blue #2e2c33 in dark mode slider');
    assert.match(optHtml, /:root\[data-theme="dark"\]\s*\.segmented-slider\s*\{[^}]*#352f30/i);
  });

  it('splits multi-key shortcuts like ⇧⌘D and Ctrl+Shift+D into separate tactile <kbd> keycaps instead of one combined <kbd>', () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const optHtml = fs.readFileSync(path.join(__dirname, '../options.html'), 'utf8');
    const optSrc = fs.readFileSync(path.join(__dirname, '../options.js'), 'utf8');

    assert.match(optHtml, /\.kbd-combo\s*\{/, 'options.html defines .kbd-combo flex group');
    assert.match(optHtml, /kbd\.kbd-symbol\s*\{/, 'options.html optically balances modifier symbol keycaps');
    assert.doesNotMatch(optSrc, /<kbd>\$\{formattedShortcut\}<\/kbd>/, 'no longer stuffs full shortcut into one <kbd>');

    const fnMatch = optSrc.match(/function parseShortcutKeys\([\s\S]*?\n  \}/);
    assert.ok(fnMatch, 'options.js defines parseShortcutKeys helper');
    const parseShortcutKeys = new Function(`return (${fnMatch[0]});`)();

    assert.deepEqual(parseShortcutKeys('⇧⌘D', true), ['⇧', '⌘', 'D']);
    assert.deepEqual(parseShortcutKeys('⌃⌥⇧⌘G', true), ['⌃', '⌥', '⇧', '⌘', 'G']);
    assert.deepEqual(parseShortcutKeys('Command+Shift+D', true), ['⌘', '⇧', 'D']);
    assert.deepEqual(parseShortcutKeys('Ctrl+Shift+D', false), ['Ctrl', 'Shift', 'D']);
    assert.deepEqual(parseShortcutKeys('', true), []);
  });
});
