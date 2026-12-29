# Cantonese UI Language (`yue`) & Smart Target-Language Decoupling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add idiomatic Hong Kong written Cantonese (`粵文`, code `yue`) across every surface of the browser extension while decoupling translation contrast language (`contrastTargetLang`) and AI explanation language (`aiExplainLang`) with smart `auto` defaults that prevent Cantonese-to-Cantonese self-translation.

**Architecture:** Store the Cantonese message catalog at `locales/yue/messages.json` (outside Chrome's strict `_locales/` directory) and centralize language normalization, message URL resolution, and `auto` target-language resolution in a zero-dependency root ES module `lang-preferences.js` (also re-exported through `src/content/zh-translations.js` onto `globalThis.JyutZhTranslations` for non-module pages). Wire `options.html`/`options.js`, `whats-new.*`, `context-menus.js`, `background.js`, `src/content/*`, `wordbook.js`, `spelling.js`, `roadmap.js`, `data-licence.*`, and `privacy-policy.html` to `lang-preferences.js`.

**Tech Stack:** Vanilla ES2022 Modules, Chrome Extension Manifest V3 (`chrome.storage`, `chrome.contextMenus`), `esbuild` (`build.mjs`), Node.js built-in test runner (`node:test`) + `jsdom`, ESLint.

**Spec:** `/Volumes/ExternalSSD/Projects/jyut/extension/docs/superpowers/specs/2026-12-25-cantonese-ui-language-design.md`

## Global Constraints

- Never create `_locales/yue/` or `_locales/zh_HK/`; Chrome Web Store rejects non-standard Chrome locale folders under `_locales/`.
- Supported UI languages in display order: `['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']`; default when unset remains `'zh-HK'`.
- Never produce `yue -> yue` in paragraph translation, Telegram bubble translation, or `[粵]` sense machine translation.
- Preserve existing `zh-HK` behavior under `contrastTargetLang = 'auto'` (`zh-Hans` for Paragraph/Telegram when `zhScript !== 'hant'`; `zh-Hant` `[書]` for dictionary `[粵]` sense translation when `zhScript !== 'hans'`), while `yue` under `contrastTargetLang = 'auto'` defaults to `zh-Hant` across all contrast translation surfaces (unless `zhScript === 'hans'`).
- Authentic, polite everyday Hong Kong Cantonese copy in Traditional characters (`撳兩下 Shift`, `搵唔到讀音`, `已經加咗入生詞本`, `暫時未有解釋，可以查讀音`); never stilted machine pseudo-Cantonese or vulgar slang.
- Never run `git commit` or `git push` unless explicitly instructed by the user (`GEMINI.md` Rule 1 & `AGENTS.md` §1).

## Review Focus

1. **Missing or newly added keys in `locales/yue/messages.json`**: Any key missing in `locales/yue/messages.json` must fall back cleanly to `_locales/zh_TW/messages.json` rather than rendering raw key names or `undefined`, and parity tests must enforce 100% key coverage against `zh_TW`.
2. **Legacy / variant `yue` language tags in storage (`'yue-HK'`, `'yue-Hant-HK'`, `'yue_HK'`)**: `normalizeUiLang` and `resolveUiLang` must canonicalize all `yue*` tags to `'yue'` rather than falling back to `'zh-HK'`.
3. **Offline dictionary definition script under `uiLang = 'yue'`**: `isChineseUiLang('yue')` must be `true` and `wantsSimplified('yue')` must be `false`, so users switching to `粵文` keep Traditional Chinese offline bilingual definitions instead of flipping to English or Simplified Chinese.
4. **Explicit `contrastTargetLang` override vs `zhScript`**: When a user explicitly sets `contrastTargetLang` to `'zh-Hant'`, `'zh-Hans'`, or `'en'`, both Paragraph/Telegram translation and `[粵]` sense translation must honor that exact language regardless of `uiLang` or `zhScript = 'auto'`.
5. **Production `.zip` packaging (`scripts/package.sh`)**: Root ES modules (`options.js`, `background.js`, `context-menus.js`) run unbundled in Chrome; `lang-preferences.js` and `locales/yue/messages.json` must be included in `scripts/package.sh` and `manifest.json` `web_accessible_resources` so packaged builds never fail with `ERR_FILE_NOT_FOUND`.

---

### Task 1: Shared Language Preferences & Locale Routing (`lang-preferences.js`)

**Files:**
- Create: `lang-preferences.js`
- Modify: `src/content/zh-translations.js:20-66`
- Modify: `src/shared/dict-text.js:120-133`
- Modify: `manifest.json:41-61`
- Modify: `scripts/package.sh:95-145,206-225`
- Modify: `package.json:6-12`
- Test: `test/lang-preferences.test.mjs`
- Test: `test/zh-translations.test.mjs`

**Interfaces:**
- Produces from `lang-preferences.js` (and re-exported by `src/content/zh-translations.js`):
  - `SUPPORTED_UI_LANGS`: `readonly ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']`
  - `DEFAULT_UI_LANG`: `'zh-HK'`
  - `CONTRAST_TARGET_LANGS`: `readonly ['auto', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']`
  - `AI_EXPLAIN_LANGS`: `readonly ['auto', 'yue', 'zh-HK', 'zh-CN', 'en', 'ja', 'ko']`
  - `normalizeUiLang(raw)` → `'zh-HK' | 'yue' | 'zh-CN' | 'en' | 'ja' | 'ko'`
  - `resolveUiLang(uiLang, extensionLang)` → `'zh-HK' | 'yue' | 'zh-CN' | 'en' | 'ja' | 'ko'`
  - `localeMessagesPath(lang)` → `string` (`'locales/yue/messages.json'` for `'yue'`, `'_locales/zh_TW/messages.json'` for `'zh-HK'`, etc.)
  - `loadMergedLocaleMessages(lang, { fetchFn, getURL })` → `Promise<Record<string, { message: string }>>` (fetches `zh_TW` fallback + overlays `yue` when `lang === 'yue'`)
  - `resolveContrastTargetLang({ contrastTargetLang, uiLang, zhScript })` → `'zh-Hant' | 'zh-Hans' | 'en' | 'ja' | 'ko'`
  - `resolveYueDefTargetLang({ contrastTargetLang, uiLang, zhScript })` → `'zh-Hant' | 'zh-Hans' | 'en' | 'ja' | 'ko'`
  - `resolveAiExplainLang({ aiExplainLang, uiLang })` → `'yue' | 'zh-HK' | 'zh-CN' | 'en' | 'ja' | 'ko'`

- [ ] **Step 1: Write the failing tests in `test/lang-preferences.test.mjs` and `test/zh-translations.test.mjs`**

```js
// test/lang-preferences.test.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  SUPPORTED_UI_LANGS,
  DEFAULT_UI_LANG,
  normalizeUiLang,
  resolveUiLang,
  localeMessagesPath,
  resolveContrastTargetLang,
  resolveYueDefTargetLang,
  resolveAiExplainLang,
} from '../lang-preferences.js';

describe('lang-preferences', () => {
  test('SUPPORTED_UI_LANGS puts yue immediately after zh-HK and defaults to zh-HK', () => {
    assert.deepEqual(SUPPORTED_UI_LANGS, ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']);
    assert.equal(DEFAULT_UI_LANG, 'zh-HK');
    assert.equal(normalizeUiLang('yue'), 'yue');
    assert.equal(normalizeUiLang('yue-Hant-HK'), 'yue');
    assert.equal(normalizeUiLang('yue_HK'), 'yue');
    assert.equal(resolveUiLang(undefined, 'yue'), 'yue');
    assert.equal(resolveUiLang('fr', undefined), 'zh-HK');
  });

  test('localeMessagesPath routes yue outside _locales/', () => {
    assert.equal(localeMessagesPath('yue'), 'locales/yue/messages.json');
    assert.equal(localeMessagesPath('zh-HK'), '_locales/zh_TW/messages.json');
    assert.equal(localeMessagesPath('zh-CN'), '_locales/zh_CN/messages.json');
    assert.equal(localeMessagesPath('en'), '_locales/en/messages.json');
    assert.equal(localeMessagesPath('unknown'), '_locales/zh_TW/messages.json');
  });

  test('resolveContrastTargetLang and resolveYueDefTargetLang never return yue and preserve zh-HK compatibility', () => {
    // yue UI under auto -> zh-Hant across both paragraph/telegram and [粵] sense translation
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'auto' }), 'zh-Hant');
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'hans' }), 'zh-Hans');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'yue', zhScript: 'auto' }), 'zh-Hant');
    // zh-HK backward compatibility under auto
    assert.equal(resolveContrastTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-HK', zhScript: 'auto' }), 'zh-Hans');
    assert.equal(resolveYueDefTargetLang({ contrastTargetLang: 'auto', uiLang: 'zh-HK', zhScript: 'auto' }), 'zh-Hant');
    // explicit override wins everywhere
    for (const explicit of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
      assert.equal(resolveContrastTargetLang({ contrastTargetLang: explicit, uiLang: 'yue', zhScript: 'auto' }), explicit);
      assert.equal(resolveYueDefTargetLang({ contrastTargetLang: explicit, uiLang: 'zh-HK', zhScript: 'auto' }), explicit);
    }
  });

  test('resolveAiExplainLang follows uiLang (including yue) on auto and honors explicit overrides', () => {
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'auto', uiLang: 'yue' }), 'yue');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'en', uiLang: 'yue' }), 'en');
    assert.equal(resolveAiExplainLang({ aiExplainLang: 'yue', uiLang: 'en' }), 'yue');
  });
});
```

Also add in `test/zh-translations.test.mjs`:
`isChineseUiLang('yue') === true`, `resolveDefTranslationLang(undefined, 'yue') === 'zh'`, `resolveZhSimplified('auto', 'yue') === false`, and `noDefinitionText('yue') === '暫時未有解釋，可以查讀音'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/lang-preferences.test.mjs test/zh-translations.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `lang-preferences.js`).

- [ ] **Step 3: Implement `lang-preferences.js`, update `src/content/zh-translations.js`, `src/shared/dict-text.js`, `manifest.json`, `scripts/package.sh`, and `package.json`**

- Create `lang-preferences.js` implementing all exported constants and functions above (`isChineseUiLang(lang)` in `src/content/zh-translations.js` updated to `/^(zh|yue)/i.test(uiLang)`).
- Add `'yue': '暫時未有解釋，可以查讀音'` to `NO_DEFINITION` in `src/shared/dict-text.js`.
- Add `"locales/yue/messages.json"` to `manifest.json` `web_accessible_resources[0].resources`.
- Add `lang-preferences.js` and `locales/` to `scripts/package.sh` zip list + check that `_locales/yue` does not exist, add `lang-preferences.js` to `package.json` `lint` script, and add `test/lang-preferences.test.mjs` to `package.json` `test` script.
- Run `npm run build` to regenerate `zh-translations.js` and `content.js`.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `npm run build && node --test test/lang-preferences.test.mjs test/zh-translations.test.mjs`
Expected: PASS.

---

### Task 2: Cantonese Message Catalog (`locales/yue/messages.json`) & Bookcloth Edition Names

**Files:**
- Create: `locales/yue/messages.json`
- Modify: `bookcloth-editions.js:33-90`
- Test: `test/lang-preferences.test.mjs`
- Test: `test/bookcloth-theme.test.mjs`

**Interfaces:**
- Consumes: `_locales/zh_TW/messages.json` key schema `{ [key]: { message: string } }`.
- Produces: `locales/yue/messages.json` with 100% key parity with `_locales/zh_TW/messages.json` (preserving all `$1`, `$LANG$`, `{version}`, `{word}`, `{sentence}`, `{targetLang}` placeholders and inline `<img>`/`<a>`/`<kbd>`/`<b>` tags) + `EDITIONS[*].names.yue` in `bookcloth-editions.js`.

- [ ] **Step 1: Write failing catalog parity & safety tests in `test/lang-preferences.test.mjs` and `test/bookcloth-theme.test.mjs`**

Assert in `test/lang-preferences.test.mjs`:
1. `!existsSync(new URL('../_locales/yue', import.meta.url))` (never placed inside `_locales/`).
2. `locales/yue/messages.json` parses cleanly and contains every single key present in `_locales/zh_TW/messages.json` with non-empty `.message`.
3. Every `$1` / `$LANG$` / `{version}` / `{word}` / `{sentence}` / `{targetLang}` placeholder in `zh_TW` is preserved identically in `yue`.
4. Spot-check authentic Cantonese UI phrases (e.g. `yue.ctxAddWord.message`, `yue.optOpenWordbook.message`, `yue.wnHeroSub.message` contain natural Hong Kong Cantonese particles/lexicon such as `嘅` / `喺` / `撳` / `揀` / `唔`).
5. Assert in `test/bookcloth-theme.test.mjs` that every edition in `EDITIONS` defines a non-empty `names.yue`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/lang-preferences.test.mjs test/bookcloth-theme.test.mjs`
Expected: FAIL (`ENOENT: no such file or directory, open '.../locales/yue/messages.json'`).

- [ ] **Step 3: Author `locales/yue/messages.json` and add `names.yue` to `bookcloth-editions.js`**

- Author `locales/yue/messages.json` covering all keys from `_locales/zh_TW/messages.json` (plus new keys for `#contrastTargetLang` and `#aiExplainLang` added identically across `_locales/{zh_TW,zh_CN,en,ja,ko}/messages.json` and `locales/yue/messages.json`:
  - `optContrastTargetLang`, `optContrastTargetLangDesc`, `optContrastLangAuto`, `optContrastLangZhHant`, `optContrastLangZhHans`, `optContrastLangEn`, `optContrastLangJa`, `optContrastLangKo`
  - `optAiExplainLang`, `optAiExplainLangDesc`, `optAiExplainLangAuto`, `optAiExplainLangYue`, `optAiExplainLangZhHK`, `optAiExplainLangZhCN`, `optAiExplainLangEn`, `optAiExplainLangJa`, `optAiExplainLangKo`).
- Add `yue` names (`'酒紅'`, `'維港靛'`, `'松綠'`, `'普洱'`, `'茄紫'`, `'墨'`, `'素麻'`) to `EDITIONS` in `bookcloth-editions.js`.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `node --test test/lang-preferences.test.mjs test/bookcloth-theme.test.mjs`
Expected: PASS.

---

### Task 3: Context Menus & What's New Page Cantonese Support

**Files:**
- Modify: `context-menus.js:15-64`
- Modify: `whats-new.html:60-78`
- Modify: `whats-new.js:15-66`
- Test: `test/context-menus.test.mjs`
- Test: `test/whats-new.test.mjs`

**Interfaces:**
- Consumes: `SUPPORTED_UI_LANGS`, `resolveUiLang`, `loadMergedLocaleMessages`, `localeMessagesPath` from `lang-preferences.js`.
- Produces: Cantonese context menu rendering when `uiLang === 'yue'`; `whats-new.html` topbar language dropdown with `粵文` (`data-value="yue"`, `id="langOpt-yue"`) right after `繁體中文`.

- [ ] **Step 1: Write failing tests in `test/context-menus.test.mjs` and `test/whats-new.test.mjs`**

- In `test/context-menus.test.mjs`: assert `resolveUiLang('yue', 'en') === 'yue'`, and in the `background.js` integration suite assert `await h.setLocal({ uiLang: 'yue', extensionLang: 'yue' })` updates `byId(PAGE_IDS.toggle).title` and `byId(PAGE_IDS.addToWordbook).title` to `locales/yue/messages.json` values.
- In `test/whats-new.test.mjs`: update dropdown option assertion to `['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']` / `['繁體中文', '粵文', '简体中文', 'English', '日本語', '한국어']`, and test selecting `#langOpt-yue` sets `stored.local.uiLang === 'yue'`, `document.documentElement.lang === 'yue-Hant-HK'`, and renders Cantonese copy.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/context-menus.test.mjs test/whats-new.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `yue` support in `context-menus.js`, `whats-new.html`, and `whats-new.js`**

- Delegate `resolveUiLang` and `loadMenuTranslator` in `context-menus.js` to `lang-preferences.js`.
- Add `<div class="custom-select-item" id="langOpt-yue" role="option" data-value="yue" aria-selected="false">粵文</div>` right below `#langOpt-zh-HK` in `whats-new.html`.
- Update `SUPPORTED_LANGS`, `HTML_LANG` (`yue: 'yue-Hant-HK'`), and `loadMessages` in `whats-new.js` (routing `'yue'` to `locales/yue/messages.json` with `zh_TW` fallback).

- [ ] **Step 4: Run tests to verify GREEN**

Run: `node --test test/context-menus.test.mjs test/whats-new.test.mjs`
Expected: PASS.

---

### Task 4: Content Scripts, Hover Popup, Paragraph/Telegram Translation & Background AI Routes

**Files:**
- Modify: `src/content/telegram-enhancer.js:200-270,965-1100`
- Modify: `src/content/paragraph-translate.js:155-230`
- Modify: `src/content/feitsui-enhancer.js:1635-1690`
- Modify: `src/content/index.js:550-925,2815-3010,5470-5560,6910-6940`
- Modify: `background.js:515-635,698-835,885-1005,1275-1340`
- Test: `test/paragraph-translate.test.mjs`
- Test: `test/telegram-enhancer.test.mjs`

**Interfaces:**
- Consumes: `normalizeUiLang`, `localeMessagesPath`, `resolveContrastTargetLang`, `resolveYueDefTargetLang`, `resolveAiExplainLang` from `lang-preferences.js`; `chrome.storage.sync` keys `contrastTargetLang` (default `'auto'`) and `aiExplainLang` (default `'auto'`).
- Produces:
  - `resolveTelegramTargetLang({ uiLang, zhScript, contrastTargetLang })` in `src/content/telegram-enhancer.js` delegating to `resolveContrastTargetLang`.
  - `resolveParagraphTranslationPlan(text, { configuredDirection, uiLang, zhScript, contrastTargetLang, ... })` in `src/content/paragraph-translate.js` — under `uiLang: 'yue'` + `contrastTargetLang: 'auto'`, Cantonese paragraphs translate to `'zh-Hant'` (never `'yue'`), while non-Cantonese paragraphs still translate to `'yue'`.
  - `popupI18n.yue`, `toastI18n.yue`, `POS_TRANSLATIONS[*].yue`, and `getYueDefTargetLangCode()` (using `resolveYueDefTargetLang`) in `src/content/index.js`.
  - `background.js` AI context explanation & `handleAiChatQuery` reading `chrome.storage.sync.get(['aiExplainLang', 'contrastTargetLang', 'zhScript'])` and answering in authentic Hong Kong spoken Cantonese when `resolveAiExplainLang(...) === 'yue'`, while `[粵]` definition and paragraph translations use `resolveYueDefTargetLang` / `resolveContrastTargetLang`.

- [ ] **Step 1: Write failing tests in `test/paragraph-translate.test.mjs` and `test/telegram-enhancer.test.mjs`**

Assert:
1. `resolveParagraphTranslationPlan('早幾日睇得有啲辛苦', { configuredDirection: 'auto', uiLang: 'yue', zhScript: 'auto', contrastTargetLang: 'auto' })` returns `{ effectiveDirection: 'yue_to_target', sourceLang: 'yue', targetLang: 'zh-Hant', speakSide: 'source' }`.
2. `resolveParagraphTranslationPlan('Early days were tough.', { configuredDirection: 'auto', uiLang: 'yue', contrastTargetLang: 'auto' })` returns `{ effectiveDirection: 'target_to_yue', targetLang: 'yue', speakSide: 'translation' }`.
3. Explicit `contrastTargetLang: 'en'` overrides `uiLang: 'yue'` for Cantonese source paragraphs (`targetLang: 'en'`).
4. `resolveTelegramTargetLang({ uiLang: 'yue', zhScript: 'auto', contrastTargetLang: 'auto' }) === 'zh-Hant'` and `resolveTelegramTargetLang({ uiLang: 'yue', contrastTargetLang: 'zh-Hans' }) === 'zh-Hans'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/paragraph-translate.test.mjs test/telegram-enhancer.test.mjs`
Expected: FAIL (`'zh-Hans' !== 'zh-Hant'` for `uiLang: 'yue'`, and `contrastTargetLang` ignored).

- [ ] **Step 3: Implement `yue`, `contrastTargetLang`, and `aiExplainLang` across content scripts and `background.js`**

- Update `src/content/telegram-enhancer.js`, `src/content/paragraph-translate.js`, `src/content/feitsui-enhancer.js`, `src/content/index.js`, and `background.js`.
- In `background.js` `handleAiChatQuery` and AI word-context explanation: add explicit `'yue'` prompt branch instructing 100% authentic Hong Kong Cantonese spoken-style explanation in Traditional characters while keeping Jyutping romanization intact.
- Rebuild bundles via `npm run build`.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `npm run build && node --test test/paragraph-translate.test.mjs test/telegram-enhancer.test.mjs`
Expected: PASS.

---

### Task 5: Options Page (`options.html` & `options.js`) UI Controls & Cantonese Wiring

**Files:**
- Modify: `options.html:1950-1965,2965-3015,4030-4065`
- Modify: `options.js:35-155,870-895,1205-1240,1635-1675`
- Test: `test/lang-preferences.test.mjs`

**Interfaces:**
- Consumes: `localeMessagesPath`, `loadMergedLocaleMessages`, `resolveContrastTargetLang`, `resolveYueDefTargetLang`, `resolveAiExplainLang` from `lang-preferences.js`.
- Produces:
  - `#langToggle` options in order: `zh-HK` (`繁體中文`), `yue` (`粵文`), `zh-CN` (`简体中文`), `en` (`English`), `ja` (`日本語`), `ko` (`한국어`).
  - `#contrastTargetLang` `<select>` inside `#sec-paragraph` persisted to `chrome.storage.sync.contrastTargetLang` (default `'auto'`), updating `#yueDefsTargetLangHint` & `#yueDefDemoContainer` immediately on change.
  - `#aiExplainLang` `<select>` inside `#sec-ai` persisted to `chrome.storage.sync.aiExplainLang` (default `'auto'`), updating `#aiTargetLangHint` immediately on change.

- [ ] **Step 1: Write failing DOM & persistence tests for `options.html` in `test/lang-preferences.test.mjs`**

Parse `options.html` with `JSDOM` and assert:
1. `[...document.querySelectorAll('#langToggle option')].map(o => [o.value, o.textContent])` equals `[['zh-HK', '繁體中文'], ['yue', '粵文'], ['zh-CN', '简体中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어']]`.
2. `#sec-paragraph #contrastTargetLang` exists with values `['auto', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']`.
3. `#sec-ai #aiExplainLang` exists with values `['auto', 'yue', 'zh-HK', 'zh-CN', 'en', 'ja', 'ko']`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/lang-preferences.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `#langToggle` `yue` option, `#contrastTargetLang`, `#aiExplainLang`, and `options.js` wiring**

- Update `options.html` with the `<option value="yue">粵文</option>` entry and the two `.setting-item` `<select>` rows (`#contrastTargetLang` in `#sec-paragraph`, `#aiExplainLang` in `#sec-ai`).
- Update `options.js`:
  - `loadLanguage(lang)` uses `loadMergedLocaleMessages(lang, { getURL: (p) => chrome.runtime.getURL(p) })`.
  - Load & save `contrastTargetLang` and `aiExplainLang` in `chrome.storage.sync`.
  - Update `getTargetLangDisplayName`, `updateTargetLangHints`, `updateYueDefDemo`, and inline auth/feedback/shortcut strings for `'yue'`, reflecting effective resolved languages for `#yueDefsTargetLangHint` and `#aiTargetLangHint`.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `node --check options.js && node --test test/lang-preferences.test.mjs test/whats-new.test.mjs`
Expected: PASS.

---

### Task 6: Standalone Pages (`wordbook`, `spelling`, `roadmap`, `data-licence`, `privacy-policy`) & Full Verification

**Files:**
- Modify: `wordbook.js:235-1525,4050-4080,5180-5205,5620-5660`
- Modify: `spelling.js:460-580,730-815`
- Modify: `roadmap.js:6-45,165-180`
- Modify: `data-licence.js` / `data-licence.html`
- Modify: `privacy-policy.html`
- Test: `test/data-licence.test.mjs`
- Test: `test/wordbook-detail-pane.test.mjs`

**Interfaces:**
- Consumes: `globalThis.JyutZhTranslations` (`normalizeUiLang`, `resolveYueDefTargetLang`, `resolveAiExplainLang`) in `wordbook.js` & `spelling.js`; `locales/yue/messages.json` in `roadmap.js`.
- Produces: Complete Cantonese UI experience across Wordbook, Spelling/Quiz, Roadmap, Data Licence, and Privacy Policy pages.

- [ ] **Step 1: Write failing tests for standalone pages under `uiLang = 'yue'`**

- In `test/data-licence.test.mjs`: assert `uiLang: 'yue'` renders Cantonese page header / navigation copy without falling back to English.
- In `test/lang-preferences.test.mjs`: assert `wordbook.js` and `spelling.js` both define `'yue'` translation dictionaries and `normalizeLang('yue') === 'yue'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test test/data-licence.test.mjs test/lang-preferences.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Add `'yue'` dictionaries and target-language wiring to `wordbook.js`, `spelling.js`, `roadmap.js`, `data-licence.js`, and `privacy-policy.html`**

- Add idiomatic Hong Kong Cantonese `'yue'` dictionary blocks to `wordbook.js` (`i18nStrings.yue` + `getDefaultSystemPrompt('yue')` + `getYueDefTargetLangCode` using `resolveYueDefTargetLang` + AI queries using `resolveAiExplainLang`) and `spelling.js`.
- Update `roadmap.js` `loadLanguage` to route `'yue'` to `locales/yue/messages.json` with `zh_TW` fallback.
- Add `'yue'` UI chrome localization to `data-licence.js`/`data-licence.html` and `privacy-policy.html`.

- [ ] **Step 4: Run full project build, test suite, syntax check, and ESLint**

Run: `npm run build && npm test && npm run lint && node --check options.js background.js wordbook.js spelling.js roadmap.js`
Expected: `0` failures across all test suites, `0` ESLint errors, clean build output.
