// node --test test/lang-preferences.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  SUPPORTED_UI_LANGS,
  DEFAULT_UI_LANG,
  CONTRAST_TARGET_LANGS,
  AI_EXPLAIN_LANGS,
  normalizeUiLang,
  resolveUiLang,
  localeMessagesPath,
  loadMergedLocaleMessages,
  resolveContrastTargetLang,
  resolveYueDefTargetLang,
  resolveAiExplainLang,
} from '../lang-preferences.js';

const root = new URL('../', import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));

describe('lang-preferences', () => {
  test('SUPPORTED_UI_LANGS 將 yue 排在 zh-HK 正下方，未設定時預設仍為 zh-HK', () => {
    assert.deepEqual(SUPPORTED_UI_LANGS, ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']);
    assert.equal(DEFAULT_UI_LANG, 'zh-HK');
    assert.deepEqual(CONTRAST_TARGET_LANGS, ['auto', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']);
    assert.deepEqual(AI_EXPLAIN_LANGS, ['auto', 'yue', 'zh-HK', 'zh-CN', 'en', 'ja', 'ko']);
  });

  test('normalizeUiLang 與 resolveUiLang 支援 yue 及其地區變體標籤', () => {
    assert.equal(normalizeUiLang('yue'), 'yue');
    assert.equal(normalizeUiLang('yue-HK'), 'yue');
    assert.equal(normalizeUiLang('yue-Hant-HK'), 'yue');
    assert.equal(normalizeUiLang('yue_HK'), 'yue');
    assert.equal(normalizeUiLang('zh-CN'), 'zh-CN');
    assert.equal(normalizeUiLang('zh-Hans'), 'zh-CN');
    assert.equal(normalizeUiLang('zh-TW'), 'zh-HK');
    assert.equal(normalizeUiLang('zh-HK'), 'zh-HK');
    assert.equal(normalizeUiLang('en-US'), 'en');
    assert.equal(normalizeUiLang('ja-JP'), 'ja');
    assert.equal(normalizeUiLang('ko-KR'), 'ko');
    assert.equal(normalizeUiLang(undefined), 'zh-HK');

    assert.equal(resolveUiLang('yue', 'en'), 'yue');
    assert.equal(resolveUiLang(undefined, 'yue'), 'yue');
    assert.equal(resolveUiLang('yue-Hant-HK', undefined), 'yue');
    assert.equal(resolveUiLang('fr', 'de'), 'zh-HK');
  });

  test('localeMessagesPath 將 yue 路由至 _locales/ 之外的 locales/yue/messages.json', () => {
    assert.equal(localeMessagesPath('yue'), 'locales/yue/messages.json');
    assert.equal(localeMessagesPath('yue-Hant-HK'), 'locales/yue/messages.json');
    assert.equal(localeMessagesPath('zh-HK'), '_locales/zh_TW/messages.json');
    assert.equal(localeMessagesPath('zh-CN'), '_locales/zh_CN/messages.json');
    assert.equal(localeMessagesPath('en'), '_locales/en/messages.json');
    assert.equal(localeMessagesPath('ja'), '_locales/ja/messages.json');
    assert.equal(localeMessagesPath('ko'), '_locales/ko/messages.json');
    assert.equal(localeMessagesPath('unknown'), '_locales/zh_TW/messages.json');
  });

  test('loadMergedLocaleMessages 在 yue 下自動以 zh_TW 為底層後備，避免新鍵缺失時裸露 key', async () => {
    const fakeFiles = {
      '_locales/zh_TW/messages.json': {
        sharedKey: { message: '繁體文案' },
        fallbackOnlyKey: { message: '繁體後備文案' },
      },
      'locales/yue/messages.json': {
        sharedKey: { message: '粵文文案' },
      },
    };
    const merged = await loadMergedLocaleMessages('yue', {
      getURL: (p) => p,
      fetchFn: async (url) => ({ ok: true, json: async () => fakeFiles[url] }),
    });
    assert.equal(merged.sharedKey.message, '粵文文案');
    assert.equal(merged.fallbackOnlyKey.message, '繁體後備文案');
  });

  test('resolveContrastTargetLang 與 resolveYueDefTargetLang 絕不回傳 yue，並保持 zh-HK 向下兼容', () => {
    // yue + auto -> 預設繁體書面語 zh-Hant（若 zhScript 明確為 hans 則 zh-Hans）
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'auto' }), 'zh-Hant');
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'hans' }), 'zh-Hans');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'auto' }), 'zh-Hant');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'hans' }), 'zh-Hans');

    // zh-HK + auto 向下兼容既有行為（段落/Telegram 預設 zh-Hans，詞典 [粵] 釋義預設 zh-Hant）
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-HK', zhScript: 'auto' }), 'zh-Hans');
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-HK', zhScript: 'hant' }), 'zh-Hant');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-HK', zhScript: 'auto' }), 'zh-Hant');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-CN', zhScript: 'auto' }), 'zh-Hans');

    // 外語介面 + auto -> 跟隨外語介面
    for (const foreign of ['en', 'ja', 'ko']) {
      assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: foreign }), foreign);
      assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: foreign }), foreign);
    }

    // 顯式指定對照語言時，覆蓋所有介面語言與字形設定
    for (const explicit of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
      assert.equal(resolveContrastTargetLang({ contrastTargetLang: explicit, uiLang: 'yue', zhScript: 'hans' }), explicit);
      assert.equal(resolveContrastTargetLang({ contrastTargetLang: explicit, uiLang: 'zh-HK', zhScript: 'auto' }), explicit);
      assert.equal(resolveYueDefTargetLang({ contrastTargetLang: explicit, uiLang: 'yue', zhScript: 'auto' }), explicit);
      assert.equal(resolveYueDefTargetLang({ contrastTargetLang: explicit, uiLang: 'en', zhScript: 'auto' }), explicit);
    }

    // 非法值當作 auto 處理，絕不原樣透傳 'yue'
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'yue', uiLang: 'yue' }), 'zh-Hant');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'yue', uiLang: 'yue' }), 'zh-Hant');
  });

  test('resolveAiExplainLang：auto 時跟隨介面語言（含 yue），顯式指定時按指定語言輸出', () => {
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'auto', uiLang: 'yue' }), 'yue');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'auto', uiLang: 'zh-HK' }), 'zh-HK');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'auto', uiLang: 'en' }), 'en');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'en', uiLang: 'yue' }), 'en');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'zh-HK', uiLang: 'yue' }), 'zh-HK');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'yue', uiLang: 'en' }), 'yue');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'invalid', uiLang: 'yue' }), 'yue');
  });

  test('locales/yue/messages.json 位於 _locales/ 之外，覆蓋 zh_TW 全部鍵且保留所有佔位符，並採用地道香港粵文', () => {
    assert.equal(existsSync(new URL('_locales/yue', root)), false, '嚴禁在 _locales/ 下建立 yue 目錄');
    assert.equal(existsSync(new URL('_locales/zh_HK', root)), false, '嚴禁在 _locales/ 下建立 zh_HK 目錄');

    const zhTw = readJson('_locales/zh_TW/messages.json');
    const yue = readJson('locales/yue/messages.json');

    const extractPlaceholders = (s) => {
      const matches = String(s).match(/\$[A-Z0-9_]+\$|\$[1-9]|\{(?:version|word|sentence|targetLang)\}/g) || [];
      return [...new Set(matches)].sort();
    };

    for (const [key, entry] of Object.entries(zhTw)) {
      assert.ok(yue[key] && typeof yue[key].message === 'string' && yue[key].message.length > 0, `locales/yue 缺少鍵: ${key}`);
      assert.deepEqual(
        extractPlaceholders(yue[key].message),
        extractPlaceholders(entry.message),
        `locales/yue 佔位符不一致: ${key}`
      );
    }

    // 新增的「翻譯對照語言」與「AI 解說語言」設定文案在全部 6 種語言中齊全
    const newKeys = [
      'optContrastTargetLang', 'optContrastTargetLangDesc', 'optContrastLangAuto',
      'optContrastLangZhHant', 'optContrastLangZhHans', 'optContrastLangEn', 'optContrastLangJa', 'optContrastLangKo',
      'optAiExplainLang', 'optAiExplainLangDesc', 'optAiExplainLangAuto', 'optAiExplainLangYue',
      'optAiExplainLangZhHK', 'optAiExplainLangZhCN', 'optAiExplainLangEn', 'optAiExplainLangJa', 'optAiExplainLangKo',
    ];
    for (const rel of [
      'locales/yue/messages.json',
      '_locales/zh_TW/messages.json',
      '_locales/zh_CN/messages.json',
      '_locales/en/messages.json',
      '_locales/ja/messages.json',
      '_locales/ko/messages.json',
    ]) {
      const dict = readJson(rel);
      for (const k of newKeys) {
        assert.ok(dict[k] && dict[k].message, `${rel} missing ${k}`);
      }
    }

    // 抽檢粵文口語特色（嘅 / 喺 / 撳 / 揀 / 唔 / 咗 / 落），確保並非原封複製書面語
    assert.match(yue.optEnableDesc.message, /[喺嘅]/);
    assert.match(yue.optParaTransKeyDesc.message, /[撳喺]/);
    assert.match(yue.wnHeroTagline.message, /[喺攞溫]/);
  });

  test('options.html 提供「粵文」介面選項（排在繁體中文正下方），並具備 #contrastTargetLang 與 #aiExplainLang 智能預設下拉框', () => {
    const optHtml = readFileSync(new URL('options.html', root), 'utf8');
    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''));
    const { document } = dom.window;

    const langOpts = [...document.querySelectorAll('#langToggle option')].map((o) => [o.value, o.textContent.trim()]);
    assert.deepEqual(langOpts, [
      ['zh-HK', '繁體中文'],
      ['yue', '粵文'],
      ['zh-CN', '简体中文'],
      ['en', 'English'],
      ['ja', '日本語'],
      ['ko', '한국어'],
    ]);

    const contrastSel = document.querySelector('#sec-paragraph #contrastTargetLang');
    assert.ok(contrastSel, '#sec-paragraph 內應有 #contrastTargetLang 下拉框');
    assert.deepEqual(
      [...contrastSel.querySelectorAll('option')].map((o) => o.value),
      ['auto', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']
    );

    const aiExplainSel = document.querySelector('#sec-ai #aiExplainLang');
    assert.ok(aiExplainSel, '#sec-ai 內應有 #aiExplainLang 下拉框');
    assert.deepEqual(
      [...aiExplainSel.querySelectorAll('option')].map((o) => o.value),
      ['auto', 'yue', 'zh-HK', 'zh-CN', 'en', 'ja', 'ko']
    );
  });

  test('wordbook.js 與 spelling.js 完整支援 yue 介面、地道香港粵文詞表與目標語言解耦', async () => {
    const themeInitSrc = readFileSync(new URL('theme-init.js', root), 'utf8');
    const edgeTtsSrc = readFileSync(new URL('edge-tts-client.js', root), 'utf8');
    const markedSrc = readFileSync(new URL('marked.min.js', root), 'utf8');
    const otpInputSrc = readFileSync(new URL('otp-input.js', root), 'utf8');
    const oauthLoginSrc = readFileSync(new URL('oauth-login.js', root), 'utf8');
    const zhTransSrc = readFileSync(new URL('zh-translations.js', root), 'utf8');

    const extractPlaceholders = (s) => {
      const tokens = new Set();
      for (const m of String(s).matchAll(/\{[a-zA-Z0-9_]+\}|\$[1-9]/g)) tokens.add(m[0]);
      return [...tokens].sort();
    };

    // 1. spelling.html + spelling.js
    const spellingHtml = readFileSync(new URL('spelling.html', root), 'utf8');
    const spellingJs = readFileSync(new URL('spelling.js', root), 'utf8');
    const spellingDom = new JSDOM(spellingHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      url: 'https://ext.local/spelling.html',
    });
    spellingDom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
    spellingDom.window.chrome = {
      runtime: { getURL: (p) => `chrome-extension://abc/${p}`, sendMessage() {} },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'yue', wordbook: [] };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
        },
        sync: {
          get: (_keys, cb) => {
            const res = { uiTheme: 'light' };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
        },
        onChanged: { addListener() {} },
      },
    };
    spellingDom.window.fetch = async (url) => {
      const s = String(url);
      if (s.endsWith('dictionary.json')) return { ok: true, json: async () => ({}) };
      if (s.endsWith('dictionary-zh.json')) return { ok: true, json: async () => ({}) };
      if (s.endsWith('zh-hant-to-hans.json')) return { ok: true, json: async () => ({ pairs: '' }) };
      throw new Error(`unexpected spelling fetch: ${s}`);
    };
    spellingDom.window.eval(themeInitSrc);
    spellingDom.window.eval(edgeTtsSrc);
    spellingDom.window.eval(zhTransSrc);
    spellingDom.window.eval(readFileSync(new URL('wordbook-membership.page.js', root), 'utf8'));
    spellingDom.window.eval(spellingJs);
    await new Promise((r) => setTimeout(r, 25));

    const spI18n = spellingDom.window.JyutSpellingI18n;
    assert.ok(spI18n && spI18n.i18nStrings && spI18n.i18nStrings.yue, 'spelling.js 應暴露 JyutSpellingI18n.i18nStrings.yue');
    assert.equal(spI18n.normalizeLang('yue'), 'yue');
    assert.equal(spI18n.normalizeLang('yue-Hant-HK'), 'yue');
    for (const key of Object.keys(spI18n.i18nStrings['zh-HK'])) {
      assert.ok(typeof spI18n.i18nStrings.yue[key] === 'string' && spI18n.i18nStrings.yue[key].length > 0, `spelling.js yue missing ${key}`);
      assert.deepEqual(
        extractPlaceholders(spI18n.i18nStrings.yue[key]),
        extractPlaceholders(spI18n.i18nStrings['zh-HK'][key]),
        `spelling.js yue placeholder mismatch for ${key}`
      );
    }
    assert.match(spI18n.i18nStrings.yue.spellingQuizNoWordsDetail, /[喺嘅唔夠]/);

    // 2. wordbook.html + wordbook.js
    const wordbookHtml = readFileSync(new URL('wordbook.html', root), 'utf8');
    const wordbookJs = readFileSync(new URL('wordbook.js', root), 'utf8');
    const popoverDismissSrc = readFileSync(new URL('popover-dismiss.js', root), 'utf8');
    const wordbookSensesSrc = readFileSync(new URL('wordbook-senses.js', root), 'utf8');
    const wbDom = new JSDOM(wordbookHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      url: 'https://ext.local/wordbook.html',
    });
    wbDom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
    wbDom.window.ResizeObserver = class { observe() {} disconnect() {} };
    let syncState = { contrastTargetLang: 'auto', aiExplainLang: 'auto', zhScript: 'auto' };
    wbDom.window.chrome = {
      runtime: {
        getURL: (p) => `chrome-extension://abc/${p}`,
        sendMessage: (_msg, cb) => { if (cb) cb({ ok: true, session: null }); },
      },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'yue', wordbook: [] };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
          getBytesInUse: (_keys, cb) => {
            if (cb) cb(0);
            return Promise.resolve(0);
          },
        },
        sync: {
          get: (_keys, cb) => {
            if (cb) cb({ ...syncState });
            return Promise.resolve({ ...syncState });
          },
          set: (patch) => {
            syncState = { ...syncState, ...patch };
            return Promise.resolve();
          },
        },
        onChanged: { addListener() {} },
      },
    };
    wbDom.window.fetch = async (url) => {
      const s = String(url);
      if (s.endsWith('dictionary.json')) return { ok: true, json: async () => ({}) };
      if (s.endsWith('dictionary-zh.json')) return { ok: true, json: async () => ({}) };
      if (s.endsWith('zh-hant-to-hans.json')) return { ok: true, json: async () => ({ pairs: '' }) };
      return { ok: true, json: async () => ({}) };
    };
    wbDom.window.eval(themeInitSrc);
    wbDom.window.eval(markedSrc);
    wbDom.window.eval(edgeTtsSrc);
    wbDom.window.eval(otpInputSrc);
    wbDom.window.eval(oauthLoginSrc);
    wbDom.window.eval(zhTransSrc);
    wbDom.window.eval(popoverDismissSrc);
    wbDom.window.eval(wordbookSensesSrc);
    wbDom.window.eval(readFileSync(new URL('wordbook-membership.page.js', root), 'utf8'));
    wbDom.window.eval(wordbookJs);
    await new Promise((r) => setTimeout(r, 30));

    const wbI18n = wbDom.window.JyutWordbookI18n;
    assert.ok(wbI18n && wbI18n.i18nStrings && wbI18n.i18nStrings.yue, 'wordbook.js 應暴露 JyutWordbookI18n.i18nStrings.yue');
    assert.equal(wbI18n.normalizeLang('yue'), 'yue');
    assert.equal(wbI18n.normalizeLang('yue-HK'), 'yue');
    for (const key of Object.keys(wbI18n.i18nStrings['zh-HK'])) {
      assert.ok(typeof wbI18n.i18nStrings.yue[key] === 'string' && wbI18n.i18nStrings.yue[key].length > 0, `wordbook.js yue missing ${key}`);
      assert.deepEqual(
        extractPlaceholders(wbI18n.i18nStrings.yue[key]),
        extractPlaceholders(wbI18n.i18nStrings['zh-HK'][key]),
        `wordbook.js yue placeholder mismatch for ${key}`
      );
    }
    assert.match(wbI18n.getDefaultSystemPrompt('yue'), /[係唔該]/);
    assert.equal(wbI18n.resolveWordbookYueDefTarget({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'auto' }), 'zh-Hant');
    assert.equal(wbI18n.resolveWordbookYueDefTarget({ contrastTargetLang: 'en', uiLang: 'yue', zhScript: 'auto' }), 'en');

    // 確認已退役的 roadmap.* 不會再被打包進擴展 zip
    const pkgSrc = readFileSync(new URL('scripts/package.sh', root), 'utf8');
    assert.doesNotMatch(pkgSrc, /\broadmap(-data)?\.(html|js)\b/, 'roadmap.* 已移至官網，不應再打包進擴展');
  });

  test('wordbook.js 與 background.js AI 問答跟隨解耦後的 aiExplainLang，不以預設 UI Prompt 遮蔽 canonical 解說語言', async () => {
    const themeInitSrc = readFileSync(new URL('theme-init.js', root), 'utf8');
    const edgeTtsSrc = readFileSync(new URL('edge-tts-client.js', root), 'utf8');
    const markedSrc = readFileSync(new URL('marked.min.js', root), 'utf8');
    const otpInputSrc = readFileSync(new URL('otp-input.js', root), 'utf8');
    const oauthLoginSrc = readFileSync(new URL('oauth-login.js', root), 'utf8');
    const zhTransSrc = readFileSync(new URL('zh-translations.js', root), 'utf8');
    const popoverDismissSrc = readFileSync(new URL('popover-dismiss.js', root), 'utf8');
    const wordbookSensesSrc = readFileSync(new URL('wordbook-senses.js', root), 'utf8');
    const wordbookHtml = readFileSync(new URL('wordbook.html', root), 'utf8');
    const wordbookJs = readFileSync(new URL('wordbook.js', root), 'utf8');

    const wbDom = new JSDOM(wordbookHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      url: 'https://ext.local/wordbook.html',
    });
    wbDom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
    wbDom.window.ResizeObserver = class { observe() {} disconnect() {} };
    wbDom.window.chrome = {
      runtime: {
        getURL: (p) => `chrome-extension://abc/${p}`,
        sendMessage: (_msg, cb) => { if (cb) cb({ ok: true, session: null }); },
      },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'yue', wordbook: [] };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
          getBytesInUse: (_keys, cb) => {
            if (cb) cb(0);
            return Promise.resolve(0);
          },
        },
        sync: {
          get: (_keys, cb) => {
            const res = { contrastTargetLang: 'auto', aiExplainLang: 'en', zhScript: 'auto' };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
        },
        onChanged: { addListener() {} },
      },
    };
    wbDom.window.fetch = async () => ({ ok: true, json: async () => ({}) });
    wbDom.window.eval(themeInitSrc);
    wbDom.window.eval(markedSrc);
    wbDom.window.eval(edgeTtsSrc);
    wbDom.window.eval(otpInputSrc);
    wbDom.window.eval(oauthLoginSrc);
    wbDom.window.eval(zhTransSrc);
    wbDom.window.eval(popoverDismissSrc);
    wbDom.window.eval(wordbookSensesSrc);
    wbDom.window.eval(readFileSync(new URL('wordbook-membership.page.js', root), 'utf8'));
    wbDom.window.eval(wordbookJs);
    await new Promise((r) => setTimeout(r, 30));

    const wbI18n = wbDom.window.JyutWordbookI18n;
    assert.equal(typeof wbI18n.getCustomSystemPromptForRuntime, 'function');
    assert.equal(wbI18n.getCustomSystemPromptForRuntime(), '', '未自訂全域 Prompt 時應傳空字串，交由 background 按 aiExplainLang 生成');
    assert.equal(wbI18n.resolveWordbookAiExplainLang({ aiExplainLang: 'en', uiLang: 'yue' }), 'en');
    assert.match(
      wbI18n.resolveNotePrompt('', '傾偈', 'king1 gai2', 'chat', 'English', 'en'),
      /^Please provide a concise definition/
    );

    const bgSrc = readFileSync(new URL('background.js', root), 'utf8');
    assert.doesNotMatch(bgSrc, /if\s*\(currentUi\s*===\s*'en'\)\s*\{\s*labelWord/, 'handleAiChatQuery 標籤不應綁定 currentUi');
    assert.match(bgSrc, /explainLang\s*===\s*'yue'[\s\S]{0,120}揀中字詞/);
  });

  test('六語系 optTargetLangFollowsUiLangNote 文案與解耦下拉一致，且 options.js 在 sync 延遲載入後仍刷新目標語言提示', async () => {
    for (const rel of [
      'locales/yue/messages.json',
      '_locales/zh_TW/messages.json',
      '_locales/zh_CN/messages.json',
      '_locales/en/messages.json',
      '_locales/ja/messages.json',
      '_locales/ko/messages.json',
    ]) {
      const msg = readJson(rel).optTargetLangFollowsUiLangNote?.message || '';
      assert.ok(msg.includes('$LANG$'), `${rel} optTargetLangFollowsUiLangNote must include $LANG$`);
      assert.doesNotMatch(
        msg,
        /右上角|top-right|右上の「言語」|오른쪽 상단/,
        `${rel} optTargetLangFollowsUiLangNote must not claim target language can only be changed via top-right UI switcher`
      );
    }

    const optJs = readFileSync(new URL('options.js', root), 'utf8');
    // 確保載入 sync 設定的回調在設置 contrastTargetLang / aiExplainLang 後會主動刷新提示文字
    assert.match(
      optJs,
      /aiExplainLangEl\.value\s*=\s*normalizeAiExplainLang\(result\.aiExplainLang\);[\s\S]{0,200}updateTargetLangHints\(\)/
    );
  });

  test('src/content/index.js 以 resolveUiLang 優先讀取 uiLang，並在動態切換介面語言時同步刷新 Telegram 與全文翻譯', () => {
    const contentIndexSrc = readFileSync(new URL('src/content/index.js', root), 'utf8');
    assert.doesNotMatch(contentIndexSrc, /res\.extensionLang\s*\|\|\s*res\.uiLang/, '不應讓舊 extensionLang 覆蓋 uiLang');
    assert.match(contentIndexSrc, /resolveUiLang\(/);
    // 動態切換 uiLang 時必須清空粵語釋義快取並刷新 Telegram 與全文翻譯
    assert.match(
      contentIndexSrc,
      /area\s*===\s*'local'\s*&&\s*\(changes\.extensionLang\s*\|\|\s*changes\.uiLang\)[\s\S]{0,500}yueDefTranslationCache\.clear\(\)[\s\S]{0,240}telegramEnhancer\.refreshTranslations\(\)[\s\S]{0,240}refreshFullPageTranslation\(\)/
    );
  });

  test('設定頁在 yue 模式下：帳號與同步卡片、登入彈窗及全頁核心標題／按鈕／下拉選項均呈現自然地道粵文（無書面語殘留或「同同」機械拼接）', async () => {
    const tw = readJson('_locales/zh_TW/messages.json');
    const yue = readJson('locales/yue/messages.json');

    // 1. 詞表不得出現「帳號同同步」等機械替換「與→同」造成的「同同」生硬重字
    for (const [k, v] of Object.entries(yue)) {
      assert.doesNotMatch(v.message, /同同步/, `locales/yue/messages.json [${k}] 出現機械重字「同同步」: ${v.message}`);
    }

    // 2. 設定頁首屏與左側欄核心標題、按鈕、下拉框必須真正地道粵語化，而非原封不動照搬書面語
    const mustDifferFromWrittenTw = [
      'optTOC',
      'optAccountSettings',
      'optGenSettings',
      'optParaTransTitle',
      'optInspectModeTitle',
      'optTransSettings',
      'optAISettings',
      'optTTSSettings',
      'optFeedbackTitle',
      'optWhatsNewLink',
      'optOpenWordbook',
      'optOpenWebsite',
      'optToggleExtShortcutTitle',
      'optInspectShortcutNone',
      'optFormat',
      'optZhFont',
      'optEnFont',
      'optPopupStyleSystem',
      'optEnFontModern',
      'optPopupStyle',
      'optStyleFull',
      'optStyleCompact',
      'optStyleRuby',
      'optHighlightStyle',
      'optTheme',
    ];
    for (const k of mustDifferFromWrittenTw) {
      assert.notEqual(
        yue[k]?.message,
        tw[k]?.message,
        `設定頁關鍵文案 ${k} 仍原封不動保留書面語「${tw[k]?.message}」，未轉為地道粵文`
      );
    }

    // 3. 驗證設定頁 #sec-account 帳號卡片與 #optLoginModal 登入彈窗隨 yue 切換為地道粵文
    const optHtml = readFileSync(new URL('options.html', root), 'utf8');
    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      url: 'https://ext.local/options.html',
    });
    const { window } = dom;
    window.matchMedia = () => ({ matches: false, addEventListener() {} });
    window.ResizeObserver = class { observe() {} disconnect() {} };
    window.chrome = {
      runtime: {
        getManifest: () => ({ version: '1.6.0' }),
        getURL: (p) => `chrome-extension://abc/${p}`,
        sendMessage: (_msg, cb) => { if (cb) cb({ ok: true }); },
      },
      i18n: {
        getUILanguage: () => 'zh-TW',
        getMessage: (k) => tw[k]?.message || '',
      },
      commands: {
        getAll: (cb) => queueMicrotask(() => cb([])),
      },
      fontSettings: {
        getFontList: (cb) => queueMicrotask(() => cb([])),
      },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'yue', extensionLang: 'yue', wordbook: [] };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
          remove: () => Promise.resolve(),
        },
        sync: {
          get: (_keys, cb) => {
            const res = { uiTheme: 'light', contrastTargetLang: 'auto', aiExplainLang: 'auto', zhScript: 'auto' };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
        },
        onChanged: { addListener() {} },
      },
    };
    window.fetch = async (url) => {
      const rel = String(url).replace(/^chrome-extension:\/\/[^/]+\//, '');
      return { ok: true, json: async () => readJson(rel) };
    };

    window.eval(readFileSync(new URL('theme-init.js', root), 'utf8'));
    window.eval(readFileSync(new URL('edge-tts-client.js', root), 'utf8'));
    window.eval(readFileSync(new URL('popover-dismiss.js', root), 'utf8'));
    window.eval(readFileSync(new URL('otp-input.js', root), 'utf8'));
    window.eval(readFileSync(new URL('oauth-login.js', root), 'utf8'));
    const optJsSrc = readFileSync(new URL('options.js', root), 'utf8')
      .replace(/^import\s+GoogleAnalytics\s+from\s+'\.\/scripts\/google-analytics\.js';/m, '')
      .replace(/^import\s+'\.\/edge-tts-client\.js';/m, '')
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/bookcloth-editions\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testBookcloth;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/lang-preferences\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLangPrefs;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/font-catalog\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testFontCatalog;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/local-server-permission\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLocalServerPermission;`);

    window.__testBookcloth = await import('../bookcloth-editions.js');
    window.__testLangPrefs = await import('../lang-preferences.js');
    window.__testFontCatalog = await import('../font-catalog.js');
    window.__testLocalServerPermission = await import('../local-server-permission.js');
    window.GoogleAnalytics = { trackPageView() {}, firePageViewEvent() {}, fireEvent() {} };
    window.eval(optJsSrc);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await new Promise((r) => setTimeout(r, 40));

    const badgeText = window.document.getElementById('optAccountBadgeStatus')?.textContent.trim() || '';
    const cardText = window.document.getElementById('optAccountCardContent')?.textContent || '';
    const modalText = window.document.getElementById('optLoginModal')?.textContent || '';

    assert.equal(window.document.documentElement.lang, 'yue-Hant-HK');
    assert.notEqual(badgeText, '未連接', '帳號狀態徽章不應殘留書面語「未連接」');
    assert.doesNotMatch(cardText, /尚未登入帳號|可享受生詞本多端/, '帳號卡片不應殘留書面語「尚未登入帳號 / 可享受生詞本多端」');
    assert.match(cardText, /仲未登入帳號/);
    assert.doesNotMatch(modalText, /使用與 JYUT\.HK APP 相同的帳號/, '登入彈窗不應殘留書面語');
    assert.match(modalText, /用 Google 帳號/);
  });

  test('設定頁公告欄段落不受 .header p 淺色字覆蓋而隱形留白，且粵文文案保持得體專業（無「新鮮滾熱辣／開波／搞掂」等戲謔俗語或「比意見」錯字）', () => {
    const optHtml = readFileSync(new URL('options.html', root), 'utf8');
    // .header p 若未收窄至 .header-titles p，會把位於 .header 內的 #changelogBoard <p data-i18n="clDesc"> 染成象牙白導致隱形空隙
    assert.doesNotMatch(optHtml, /\.header\s+p\s*\{/, '不可用寬泛的 .header p 污染公告欄段落顏色');
    assert.match(optHtml, /\.header-titles\s+p\s*\{/);
    assert.match(optHtml, /\.changelog-content\s+p\s*\{[\s\S]{0,120}color:\s*var\(--text-secondary\)/);

    const yue = readJson('locales/yue/messages.json');
    const forbiddenCasual = /新鮮滾熱辣|開波|搞掂|熄咗佢|閂咗佢|比意見/;
    for (const [k, v] of Object.entries(yue)) {
      assert.doesNotMatch(v.message, forbiddenCasual, `locales/yue/messages.json [${k}] 用詞過於戲謔或有錯別字: ${v.message}`);
    }
    for (const file of ['options.js', 'wordbook.js', 'spelling.js']) {
      const src = readFileSync(new URL(file, root), 'utf8');
      assert.doesNotMatch(src, forbiddenCasual, `${file} 粵文文案不應含戲謔俗語或「比意見」錯字`);
    }
  });

  test('簡體／日文／韓文標題使用獨立語言襯線字體堆疊避免混排高低跳動，且設定頁頁眉標題在桌面端保持單行', () => {
    for (const file of ['options.html', 'wordbook.html', 'spelling.html']) {
      const html = readFileSync(new URL(file, root), 'utf8');
      // 字體只用本機已安裝的（不從 Google Fonts 載入）：堆疊裡必須有各系統自帶的後備字體
      assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/, `${file} 不可載入遠端字體`);
      assert.match(html, /--font-serif:\s*"Noto Serif SC",\s*"Songti SC",\s*"STSong",\s*"SimSun"/, `${file} 簡體襯線要有系統後備字體`);
      assert.match(html, /:root:lang\(zh-CN\)[^{]*\{[^}]*--font-serif:\s*"Noto Serif SC"/, `${file} 應為 zh-CN 定義獨立襯線字體棧`);
    }
    const optHtml = readFileSync(new URL('options.html', root), 'utf8');
    assert.match(optHtml, /\.header-titles\s+h1\s*\{[^}]*white-space:\s*nowrap;/);
    assert.match(optHtml, /:root:lang\(en\)\s+\.header-titles\s+h1\s*\{/);
  });

  test('六種介面語言的設定頁目錄術語與最新功能對齊，且不含舊個人電郵殘留', () => {
    const en = readJson('_locales/en/messages.json');
    const ko = readJson('_locales/ko/messages.json');
    const cn = readJson('_locales/zh_CN/messages.json');
    const yue = readJson('locales/yue/messages.json');

    assert.equal(en.optInspectModeTitle.message, 'Full-Page Jyutping');
    assert.equal(en.optInspectShortcutTitle.message, 'Full-Page Jyutping Shortcut');
    assert.equal(en.optTransSettings.message, 'Translation Settings');
    assert.equal(en.optTTSSettings.message, 'Speech Settings (TTS)');
    assert.equal(ko.optInspectModeTitle.message, '전체 페이지 월병 표기');
    assert.equal(cn.optTransSettings.message, '翻译设置');
    assert.equal(cn.optTTSSettings.message, '语音设置 (TTS)');
    assert.equal(yue.optTransSettings.message, '翻譯選項');

    for (const rel of [
      '_locales/zh_TW/messages.json',
      '_locales/zh_CN/messages.json',
      '_locales/en/messages.json',
      '_locales/ja/messages.json',
      '_locales/ko/messages.json',
      'locales/yue/messages.json',
    ]) {
      const raw = readFileSync(new URL(rel, root), 'utf8');
      assert.doesNotMatch(raw, /ousinki@outlook\.com/i, `${rel} 不應殘留舊個人電郵`);
    }
  });

  test('options.html 使用的每個 data-i18n* 鍵在五個標準語言包與粵文包皆完整存在，且修正過的錯譯不回歸', () => {
    const optHtml = readFileSync(new URL('options.html', root), 'utf8');
    const keys = [...new Set([...optHtml.matchAll(/data-i18n(?:-title|-placeholder)?="([^"]+)"/g)].map((m) => m[1]))];
    assert.ok(keys.length > 150, '應掃描到 options.html 全部多語言鍵');

    const localeMap = Object.fromEntries(
      ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].map((f) => [f, readJson(`_locales/${f}/messages.json`)])
    );
    localeMap.yue = readJson('locales/yue/messages.json');

    for (const [loc, dict] of Object.entries(localeMap)) {
      for (const key of keys) {
        assert.ok(dict[key]?.message?.trim(), `${loc} 缺少 options.html 使用的鍵: ${key}`);
      }
      assert.equal(dict.optTestAI.message, dict.optTestAI.message.trim(), `${loc}.optTestAI 不應有多餘空白`);
      assert.equal(dict.optTestTTS.message, dict.optTestTTS.message.trim(), `${loc}.optTestTTS 不應有多餘空白`);
    }

    assert.equal(localeMap.ko.optDemoPronLabel.message, '월병:');
    assert.equal(localeMap.ja.optOpacity40.message, '40% (薄め)');
    assert.equal(localeMap.ko.optOpacity40.message, '40% (연함)');
    assert.equal(localeMap.ja.optAILangJA.message, '日本語');
    assert.equal(localeMap.en.optInspectEngineRuby.message, 'Dictionary Segmentation');
    assert.equal(localeMap.en.optAIEnable.message, 'Enable Long-Press AI Explanation');
    assert.equal(localeMap.zh_CN.optEdgeSettings.message, 'Edge TTS 设置');
    assert.equal(localeMap.zh_CN.optAzureSettings.message, 'Azure Speech 设置');
  });
});
