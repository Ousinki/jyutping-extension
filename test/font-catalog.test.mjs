import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

import {
  DEFAULT_ZH_FONT_STACK,
  DEFAULT_EN_FONT_STACK,
  buildInstalledFontCatalog,
  filterUsableLocalFonts,
  resolveSavedFontSelection,
  normalizeCustomFontInput,
  formatCustomFontForInput,
} from '../font-catalog.js';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

describe('font-catalog：依當前設備真實已安裝字體動態篩選預設項與跨平台回退鏈', () => {
  test('macOS 字體庫：顯示蘋方、宋體、楷體；自動隱藏未安裝的微軟正黑/雅黑、思源黑體與花園明朝（僅內置 HanaMinB 時不冒充主字體）', () => {
    const macFonts = [
      { fontId: '.AppleSystemUIFont', displayName: '.AppleSystemUIFont' },
      { fontId: 'Apple Color Emoji', displayName: 'Apple Color Emoji' },
      { fontId: 'PingFang HK', displayName: '蘋方-港' },
      { fontId: 'PingFang TC', displayName: '蘋方-繁' },
      { fontId: 'PingFang SC', displayName: '蘋方-簡' },
      { fontId: 'Songti TC', displayName: '宋體-繁' },
      { fontId: 'Kaiti TC', displayName: '楷體-繁' },
      { fontId: 'SF Mono', displayName: 'SF Mono' },
      { fontId: 'Menlo', displayName: 'Menlo' },
      { fontId: 'Courier New', displayName: 'Courier New' },
    ];

    const catalog = buildInstalledFontCatalog(macFonts, 'zh-HK');
    const zhIds = catalog.zhPresets.map((p) => p.id);
    assert.deepEqual(zhIds, ['system', 'pingfang', 'songti', 'kaiti']);
    assert.ok(!zhIds.includes('ms-hei'), 'Mac 未裝微軟字體時不應顯示微軟正黑/雅黑');
    assert.ok(!zhIds.includes('noto-sans'), 'Mac 未裝思源黑體時不應顯示思源黑體');
    assert.ok(!zhIds.includes('hanamin'), '未安裝 HanaMinA 時不應把僅含生僻字的 HanaMinB 列為主字體');

    const pf = catalog.zhPresets.find((p) => p.id === 'pingfang');
    assert.match(pf.value, /^'PingFang HK'/);
    assert.match(pf.value, /"HanaMinB"/);

    // 隱藏內部點號字體與 Emoji / 符號字體
    const localIds = catalog.localFonts.map((f) => f.fontId);
    assert.ok(!localIds.includes('.AppleSystemUIFont'));
    assert.ok(!localIds.includes('Apple Color Emoji'));
    assert.ok(localIds.includes('PingFang HK'));
  });

  test('簡體 Windows 字體庫：顯示「微软雅黑 (Microsoft YaHei)」且 CSS 首選 Microsoft YaHei；自動隱藏未安裝的蘋方', () => {
    const winCnFonts = [
      { fontId: 'Segoe UI Emoji', displayName: 'Segoe UI Emoji' },
      { fontId: 'Webdings', displayName: 'Webdings' },
      { fontId: 'Wingdings', displayName: 'Wingdings' },
      { fontId: 'Microsoft YaHei', displayName: '微软雅黑' },
      { fontId: 'SimSun', displayName: '宋体' },
      { fontId: 'KaiTi', displayName: '楷体' },
      { fontId: 'Consolas', displayName: 'Consolas' },
      { fontId: 'Courier New', displayName: 'Courier New' },
    ];

    const catalog = buildInstalledFontCatalog(winCnFonts, 'zh-CN');
    const zhIds = catalog.zhPresets.map((p) => p.id);
    assert.deepEqual(zhIds, ['system', 'ms-hei', 'songti', 'kaiti']);
    assert.ok(!zhIds.includes('pingfang'), 'Windows 不應顯示未安裝的蘋方');

    const ms = catalog.zhPresets.find((p) => p.id === 'ms-hei');
    assert.match(ms.label, /微软雅黑.*Microsoft YaHei/);
    assert.match(ms.value, /^'Microsoft YaHei'/);

    const song = catalog.zhPresets.find((p) => p.id === 'songti');
    assert.match(song.value, /^'SimSun'/);

    const kai = catalog.zhPresets.find((p) => p.id === 'kaiti');
    assert.match(kai.value, /^'KaiTi'/);
  });

  test('繁體 Windows 字體庫：支援微軟正黑體、新細明體（PMingLiU）與標楷體（DFKai-SB）', () => {
    const winTwFonts = [
      { fontId: 'Microsoft JhengHei', displayName: '微軟正黑體' },
      { fontId: 'PMingLiU', displayName: '新細明體' },
      { fontId: 'DFKai-SB', displayName: '標楷體' },
      { fontId: 'Consolas', displayName: 'Consolas' },
    ];

    const catalog = buildInstalledFontCatalog(winTwFonts, 'zh-HK');
    const zhIds = catalog.zhPresets.map((p) => p.id);
    assert.deepEqual(zhIds, ['system', 'ms-hei', 'songti', 'kaiti']);

    assert.match(catalog.zhPresets.find((p) => p.id === 'ms-hei').value, /^'Microsoft JhengHei'/);
    assert.match(catalog.zhPresets.find((p) => p.id === 'songti').value, /^'PMingLiU'/);
    assert.match(catalog.zhPresets.find((p) => p.id === 'kaiti').value, /^'DFKai-SB'/);

    // 未安裝 Courier 時，拼音字體亦自動隱藏「經典等寬 (Courier)」
    const enIds = catalog.enPresets.map((p) => p.id);
    assert.deepEqual(enIds, ['modern-mono', 'system-sans']);
  });

  test('Linux 字體庫：識別 Noto Sans CJK HK/TC/SC、Noto Serif CJK、AR PL UKai 與 Liberation Mono，不再因只寫 Noto Sans TC 而落空', () => {
    const linuxFonts = [
      { fontId: 'Noto Color Emoji', displayName: 'Noto Color Emoji' },
      { fontId: 'Noto Sans CJK HK', displayName: 'Noto Sans CJK HK' },
      { fontId: 'Noto Sans CJK TC', displayName: 'Noto Sans CJK TC' },
      { fontId: 'Noto Serif CJK TC', displayName: 'Noto Serif CJK TC' },
      { fontId: 'AR PL UKai HK', displayName: 'AR PL UKai HK' },
      { fontId: 'DejaVu Sans Mono', displayName: 'DejaVu Sans Mono' },
      { fontId: 'Liberation Mono', displayName: 'Liberation Mono' },
    ];

    const catalog = buildInstalledFontCatalog(linuxFonts, 'yue');
    const zhIds = catalog.zhPresets.map((p) => p.id);
    assert.deepEqual(zhIds, ['system', 'noto-sans', 'songti', 'kaiti']);
    assert.match(catalog.zhPresets.find((p) => p.id === 'noto-sans').value, /^'Noto Sans CJK HK'/);
    assert.match(catalog.zhPresets.find((p) => p.id === 'songti').value, /^'Noto Serif CJK TC'/);
    assert.match(catalog.zhPresets.find((p) => p.id === 'kaiti').value, /^'AR PL UKai HK'/);

    const enIds = catalog.enPresets.map((p) => p.id);
    assert.deepEqual(enIds, ['modern-mono', 'courier', 'system-sans']);
    assert.match(catalog.enPresets.find((p) => p.id === 'courier').value, /^'Liberation Mono'/);
  });

  test('跨設備同步與舊版設定相容：舊版預設值自動映射至當前設備對應項；另一系統專屬預設在當前未安裝時優雅回退至系統預設而不彈出裸 CSS 輸入框', () => {
    const winCnFonts = [
      { fontId: 'Microsoft YaHei', displayName: '微软雅黑' },
      { fontId: 'SimSun', displayName: '宋体' },
    ];
    const catalog = buildInstalledFontCatalog(winCnFonts, 'zh-CN');
    const availableValues = [
      ...catalog.zhPresets.map((p) => p.value),
      ...catalog.localFonts.map((f) => f.zhValue),
    ];

    // 1. 舊版保存的微軟正黑體字串 -> 自動映射到當前 Windows 已安裝的 ms-hei 預設值
    const mappedMs = resolveSavedFontSelection("'Microsoft JhengHei', sans-serif", catalog.zhPresets, availableValues, 'zh');
    assert.equal(mappedMs.mode, 'preset');
    assert.equal(mappedMs.value, catalog.zhPresets.find((p) => p.id === 'ms-hei').value);

    // 2. 從 Mac 同步過來的 PingFang 預設字串 -> Windows 未安裝 PingFang，優雅顯示「系統預設」而非打開自定義輸入框
    const syncedMac = resolveSavedFontSelection("'PingFang HK', sans-serif", catalog.zhPresets, availableValues, 'zh');
    assert.equal(syncedMac.mode, 'fallback-default');
    assert.equal(syncedMac.value, '');

    // 3. 用戶真正手動輸入的自定義字體 -> 維持 custom 模式並保留原值
    const userCustom = resolveSavedFontSelection("'LXGW WenKai', sans-serif", catalog.zhPresets, availableValues, 'zh');
    assert.equal(userCustom.mode, 'custom');
    assert.equal(userCustom.value, "'LXGW WenKai', sans-serif");

    // 4. filterUsableLocalFonts 過濾符號與點號字體
    assert.equal(
      filterUsableLocalFonts([
        { fontId: '.SFNS-Regular', displayName: '.SFNS' },
        { fontId: 'Wingdings 2', displayName: 'Wingdings 2' },
        { fontId: 'LXGW WenKai', displayName: '霞鶩文楷' },
      ]).length,
      1
    );

    // 5. 預設跨平台回退棧涵蓋 Mac / Win (繁+簡) / Linux
    assert.match(DEFAULT_ZH_FONT_STACK, /Microsoft YaHei/);
    assert.match(DEFAULT_ZH_FONT_STACK, /Noto Sans CJK HK/);
    assert.match(DEFAULT_EN_FONT_STACK, /DejaVu Sans Mono/);
  });
});

describe('設定頁與真實樣式聯動：只列出本機可用字體，且切換中文字體／拼音字體即時聯動所有演示框與真實模式變數', () => {
  test('popup.css 與 content 腳本：詞頭支援 --popup-headword-font 覆蓋，精簡小籤與內嵌注音（含書籤色籤）均聯動 --popup-font-en', () => {
    const popupCss = read('popup.css');
    const contentJs = read('src/content/index.js');

    assert.match(popupCss, /#cantonese-popup-dict\s+\.word-text\s*\{[\s\S]*?font-family:\s*var\(--popup-headword-font,\s*var\(--jy-serif\)\)\s*!important/);
    assert.match(popupCss, /\.compact-text\s*\{[\s\S]*?font-family:\s*var\(--popup-font-en,/);
    assert.match(popupCss, /#cantonese-popup-dict\.popup-ruby-mode\.tab-bg\s+\.ruby-floating-text\s*\{[\s\S]*?font-family:\s*var\(--popup-font-en,/);
    assert.match(contentJs, /--popup-headword-font/);
  });

  test('options.html + options.js JSDOM 實測：隱藏本機未裝字體，切換字體同步更新完整彈窗、精簡音標、內嵌注音與全文注音四個演示區', async () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const tw = JSON.parse(read('_locales/zh_TW/messages.json'));

    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      url: 'https://ext.local/options.html',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    const { window } = dom;
    const { document } = window;

    window.matchMedia = () => ({ matches: false, addEventListener() {} });
    window.ResizeObserver = class { observe() {} disconnect() {} };
    window.chrome = {
      runtime: {
        getManifest: () => ({ version: '1.6.0' }),
        getURL: (p) => `chrome-extension://abc/${p}`,
        sendMessage: (_msg, cb) => cb && cb({ ok: true }),
        onMessage: { addListener() {} },
      },
      i18n: {
        getUILanguage: () => 'zh-TW',
        getMessage: (k) => tw[k]?.message || '',
      },
      commands: { getAll: (cb) => queueMicrotask(() => cb([])) },
      fontSettings: {
        // 模擬一台只安裝了蘋方與 Menlo（未裝微軟雅黑、未裝思源黑體、未裝楷體、未裝 HanaMinA、未裝 Courier）的 Mac
        getFontList: (cb) => queueMicrotask(() => cb([
          { fontId: '.AppleSystemUIFont', displayName: '.AppleSystemUIFont' },
          { fontId: 'Apple Color Emoji', displayName: 'Apple Color Emoji' },
          { fontId: 'PingFang HK', displayName: '蘋方-港' },
          { fontId: 'Menlo', displayName: 'Menlo' },
        ])),
      },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'zh-CN', wordbook: [] };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
          remove: () => Promise.resolve(),
        },
        sync: {
          get: (_keys, cb) => {
            const res = { popupDisplayStyle: 'ruby', uiTheme: 'dark' };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: () => Promise.resolve(),
        },
        onChanged: { addListener() {} },
      },
      tabs: { query: (_q, cb) => cb && cb([]), sendMessage() {}, create() {} },
    };
    window.fetch = async (url) => {
      const rel = String(url).replace(/^chrome-extension:\/\/[^/]+\//, '');
      return { ok: true, json: async () => JSON.parse(read(rel)) };
    };

    window.eval(read('theme-init.js'));
    window.eval(read('edge-tts-client.js'));
    window.eval(read('popover-dismiss.js'));
    window.eval(read('otp-input.js'));
    window.eval(read('oauth-login.js'));

    window.__testBookcloth = await import('../bookcloth-editions.js');
    window.__testLangPrefs = await import('../lang-preferences.js');
    window.__testFontCatalog = await import('../font-catalog.js');
    window.__testLocalServerPermission = await import('../local-server-permission.js');
    window.GoogleAnalytics = { trackPageView() {}, firePageViewEvent() {}, fireEvent() {} };

    const runnableJs = optJs
      .replace(/^import\s+GoogleAnalytics\s+from\s+'\.\/scripts\/google-analytics\.js';/m, '')
      .replace(/^import\s+'\.\/edge-tts-client\.js';/m, '')
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/bookcloth-editions\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testBookcloth;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/lang-preferences\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLangPrefs;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/font-catalog\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testFontCatalog;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/local-server-permission\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLocalServerPermission;`);

    window.eval(runnableJs);
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await new Promise((r) => setTimeout(r, 50));

    // 1. 自定義下拉面板只顯示本機真實安裝的字體，不出現微軟雅黑、思源黑體、楷體、花園明朝或 Courier
    const zhSelect = document.getElementById('zhFontSelect');
    const zhWrapper = zhSelect.nextElementSibling;
    const zhLabels = [...zhWrapper.querySelectorAll('.custom-select-item')].map((el) => el.textContent.trim());
    assert.ok(zhLabels.some((t) => /苹方|蘋方|PingFang/.test(t)), `應顯示已安裝的蘋方，實際：${zhLabels.join(', ')}`);
    assert.ok(!zhLabels.some((t) => /微软|微軟|YaHei|JhengHei/.test(t)), '不應顯示未安裝的微軟雅黑/正黑');
    assert.ok(!zhLabels.some((t) => /思源|Noto Sans/.test(t)), '不應顯示未安裝的思源黑體');
    assert.ok(!zhLabels.some((t) => /楷体|楷體|Kaiti/.test(t)), '不應顯示未安裝的楷體');
    assert.ok(!zhLabels.some((t) => /花园|花園|HanaMin/.test(t)), '不應顯示未安裝的 HanaMinA');
    assert.ok(!zhLabels.some((t) => /Apple Color Emoji|\.AppleSystemUIFont/.test(t)), '不應顯示 Emoji 與系統隱藏字體');

    const enSelect = document.getElementById('enFontSelect');
    const enWrapper = enSelect.nextElementSibling;
    const enLabels = [...enWrapper.querySelectorAll('.custom-select-item')].map((el) => el.textContent.trim());
    assert.ok(!enLabels.some((t) => /Courier/.test(t)), '未裝 Courier 時不應顯示經典等寬 (Courier)');
    assert.ok(enLabels.includes('Menlo'), '應顯示本機已安裝的 Menlo');

    // 2. 選擇「蘋方」與「Menlo」時，完整預覽、示範句、精簡音標演示框 (#compactDemo)、內嵌注音演示框 (#rubyDemo) 與全文注音演示框全部即時聯動
    const pfOption = [...zhSelect.options].find((o) => /PingFang/.test(o.value));
    zhSelect.value = pfOption.value;
    zhSelect.dispatchEvent(new window.Event('change'));

    const menloOption = [...enSelect.options].find((o) => /Menlo/.test(o.value));
    enSelect.value = menloOption.value;
    enSelect.dispatchEvent(new window.Event('change'));

    const previewPopup = document.getElementById('cantonese-popup-dict');
    const previewGroup = document.getElementById('fullPopupPreviewGroup');
    const compactDemo = document.getElementById('compactDemo');
    const rubyDemo = document.getElementById('rubyDemo');

    assert.match(previewPopup.style.getPropertyValue('--popup-font-zh'), /PingFang/);
    assert.match(previewPopup.style.getPropertyValue('--popup-headword-font'), /PingFang/);
    assert.match(previewGroup.style.getPropertyValue('--popup-font-zh'), /PingFang/);
    assert.match(compactDemo.style.getPropertyValue('--popup-font-zh'), /PingFang/);
    assert.match(rubyDemo.style.getPropertyValue('--popup-font-zh'), /PingFang/);

    assert.match(previewPopup.style.getPropertyValue('--popup-font-en'), /Menlo/);
    assert.match(compactDemo.style.getPropertyValue('--popup-font-en'), /Menlo/);
    assert.match(rubyDemo.style.getPropertyValue('--popup-font-en'), /Menlo/);

    // 3. 自定義輸入抽屜：與上方下拉框保持明確間距（margin-top: 8px）與一致的 36px 高度／--bg-input 底色；
    //    直接輸入中文顯示名「蘋方-港」（免手寫引號與 sans-serif）即可自動匹配 PingFang HK 並顯示已匹配狀態提示
    assert.match(optHtml, /\.custom-font-drawer\s*\{[^}]*margin-top:\s*8px/);
    assert.match(optHtml, /\.custom-font-input\s*\{[^}]*min-height:\s*36px[^}]*background:\s*var\(--bg-input\)/);

    zhSelect.value = 'custom';
    zhSelect.dispatchEvent(new window.Event('change'));
    const zhDrawer = document.getElementById('customZhFontDrawer');
    const customZhInput = document.getElementById('customZhFont');
    const zhStatus = document.getElementById('customZhFontStatus');
    assert.ok(zhDrawer && zhDrawer.style.display !== 'none', '選中自定義輸入後應展開抽屜容器');

    customZhInput.value = '蘋方-港';
    customZhInput.dispatchEvent(new window.Event('input'));
    assert.match(previewPopup.style.getPropertyValue('--popup-font-zh'), /PingFang HK/);
    assert.equal(zhStatus.dataset.state, 'matched');
    assert.match(zhStatus.textContent, /PingFang HK|蘋方-港/);

    customZhInput.value = 'NotInstalledFontXYZ';
    customZhInput.dispatchEvent(new window.Event('input'));
    assert.equal(zhStatus.dataset.state, 'unmatched');
    assert.match(zhStatus.textContent, /NotInstalledFontXYZ/);
  });

  test('normalizeCustomFontInput & formatCustomFontForInput：免寫 CSS 引號、支援全角逗號多字體回退、自動映射本地中文名至 fontId 並補齊 HanaMinB', () => {
    const installed = [
      { fontId: 'LXGW WenKai', displayName: '霞鶩文楷' },
      { fontId: 'PingFang HK', displayName: '蘋方-港' },
      { fontId: 'JetBrains Mono', displayName: 'JetBrains Mono' },
    ];

    // 1. 直接輸入中文名與全角逗號，自動補上真實 fontId 與 HanaMinB 生僻字兜底
    const resZh = normalizeCustomFontInput('霞鶩文楷，Microsoft YaHei', 'zh', installed);
    assert.match(resZh.cssValue, /'LXGW WenKai'/);
    assert.match(resZh.cssValue, /'Microsoft YaHei'/);
    assert.match(resZh.cssValue, /"HanaMinB",\s*sans-serif$/);
    assert.deepEqual(resZh.matched, ['霞鶩文楷']);
    assert.deepEqual(resZh.unmatched, ['Microsoft YaHei']);

    // 2. 拼音字體輸入無引號等寬字體名，自動加引號並補齊 monospace
    const resEn = normalizeCustomFontInput('JetBrains Mono', 'en', installed);
    assert.equal(resEn.cssValue, "'JetBrains Mono', monospace");
    assert.deepEqual(resEn.matched, ['JetBrains Mono']);
    assert.deepEqual(resEn.unmatched, []);

    // 3. 重新打開設定頁時，輸入框回顯乾淨的字體名，不把底層自動補上的 "HanaMinB", sans-serif 暴露給用戶
    assert.equal(formatCustomFontForInput("'LXGW WenKai', \"HanaMinB\", sans-serif", 'zh'), 'LXGW WenKai');
    assert.equal(formatCustomFontForInput("'JetBrains Mono', monospace", 'en'), 'JetBrains Mono');
  });
});
