// node --test test/whats-new.test.mjs
// 「最新功能」介紹頁：語言、主題、已看過標記、連結與文案準確性。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const HTML = read('whats-new.html');
const SCRIPT = read('whats-new.js');
const THEME_INIT = read('theme-init.js');
const LOCALES = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'];
const messages = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(read(`_locales/${l}/messages.json`))]));

async function mount({ local = {}, sync = {}, uiLanguage = 'en-US', prefersDark = false } = {}) {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'chrome-extension://abc/whats-new.html' });
  const { window } = dom;
  const stored = { local: { ...local }, sync: { ...sync } };
  const listeners = [];
  const area = (name) => ({
    get: (keys, cb) => cb(Object.fromEntries(keys.filter((k) => k in stored[name]).map((k) => [k, stored[name][k]]))),
    set: (items) => {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: stored[name][k], newValue: v };
        stored[name][k] = v;
      }
      listeners.forEach((fn) => fn(changes, name));
      return Promise.resolve();
    },
  });
  window.matchMedia = () => ({ matches: prefersDark, addEventListener() {} });
  window.chrome = {
    runtime: { getManifest: () => ({ version: '1.6.0' }), getURL: (p) => `chrome-extension://abc/${p}` },
    i18n: { getUILanguage: () => uiLanguage },
    storage: { local: area('local'), sync: area('sync'), onChanged: { addListener: (fn) => listeners.push(fn) } },
  };
  window.fetch = async (url) => {
    const rel = String(url).replace(/^chrome-extension:\/\/[^/]+\//, '');
    return { ok: true, json: async () => JSON.parse(read(rel)) };
  };
  window.eval(THEME_INIT);
  window.eval(SCRIPT);
  await window.JyutWhatsNew.ready;
  const $ = (sel) => window.document.querySelector(sel);
  return { window, document: window.document, stored, $, setLocal: area('local').set };
}

describe('resolveLang', () => {
  test('與 options.js / background.js 一致：uiLang → extensionLang → 預設 zh-HK（支援 yue），不跟隨瀏覽器語言', async () => {
    const { window } = await mount();
    const { resolveLang, DEFAULT_LANG } = window.JyutWhatsNew;
    assert.equal(DEFAULT_LANG, 'zh-HK');
    assert.equal(resolveLang('yue', 'en'), 'yue');
    assert.equal(resolveLang(undefined, 'yue'), 'yue');
    assert.equal(resolveLang('ja', 'en'), 'ja');
    assert.equal(resolveLang(undefined, 'ko'), 'ko');
    assert.equal(resolveLang('xx', 'zh-CN'), 'zh-CN');
    assert.equal(resolveLang(undefined, undefined), 'zh-HK');
    assert.equal(resolveLang('fr', 'de'), 'zh-HK');
  });
});

describe('whats-new.html', () => {
  test('按保存的 uiLang 套用文案、版本號與頁面標題', async () => {
    const { $, document } = await mount({ local: { uiLang: 'zh-CN' }, uiLanguage: 'en-US' });
    assert.equal($('#heroTitle').textContent, 'JHK粤语词典');
    assert.equal(document.documentElement.lang, 'zh-CN');
    assert.equal($('.js-version').textContent, 'v1.6.0');
    assert.equal(document.title, '粤语悬浮词典 v1.6.0 新功能');
    assert.equal($('.js-app-icon-alt').getAttribute('alt'), 'JHK粤语词典');
  });

  test('未保存語言時與設定頁一致，預設繁體中文（即使瀏覽器是英文）', async () => {
    const { $, document } = await mount({ uiLanguage: 'en-GB' });
    assert.equal($('#heroTitle').textContent, 'JHK粵語詞典');
    assert.equal(document.documentElement.lang, 'zh-HK');
    assert.equal($('#langLabel').textContent, '繁體中文');
  });

  test('只有 extensionLang 時沿用它', async () => {
    const { $ } = await mount({ local: { extensionLang: 'en' } });
    assert.equal($('#heroTitle').textContent, 'JHK Cantonese Dictionary');
    assert.equal($('.btn-primary span').textContent, 'Learn more & download');
  });

  test('頂欄語言選單是自訂下拉（無原生 select）：六種語言（含粵文排在繁體中文正下方）、顯示目前語言', async () => {
    const { $, document } = await mount({ local: { uiLang: 'en' } });
    assert.equal(document.querySelector('select'), null);
    const wrapper = $('#langSwitcher');
    assert.ok(wrapper.closest('.topbar'));
    assert.ok(wrapper.classList.contains('custom-select-wrapper'));
    const items = [...wrapper.querySelectorAll('.custom-select-item[role="option"]')];
    assert.deepEqual(items.map((o) => o.dataset.value), ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']);
    assert.deepEqual(items.map((o) => o.textContent), ['繁體中文', '粵文', '简体中文', 'English', '日本語', '한국어']);
    assert.equal($('#langLabel').textContent, 'English');
    assert.deepEqual(items.filter((o) => o.classList.contains('selected')).map((o) => o.dataset.value), ['en']);
    assert.equal(items.find((o) => o.dataset.value === 'en').getAttribute('aria-selected'), 'true');
    assert.equal($('#langPanel').getAttribute('role'), 'listbox');
    assert.equal($('#langTrigger').getAttribute('aria-haspopup'), 'listbox');
  });

  test('點擊開關；點擊外部或按 Escape 關閉', async () => {
    const { $, window, document } = await mount();
    const wrapper = $('#langSwitcher');
    const trigger = $('#langTrigger');
    const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const down = (el) => el.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true }));

    click(trigger);
    assert.ok(wrapper.classList.contains('open'));
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    click(trigger);
    assert.ok(!wrapper.classList.contains('open'));
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');

    click(trigger);
    down($('#langPanel'));
    assert.ok(wrapper.classList.contains('open'), '點擊選單內部不關閉');
    down(document.querySelector('.hero-title'));
    assert.ok(!wrapper.classList.contains('open'), '點擊外部關閉');

    click(trigger);
    key(document.body, 'Escape');
    assert.ok(!wrapper.classList.contains('open'), 'Escape 關閉');
    assert.equal(document.activeElement, trigger, '關閉後焦點回到觸發鈕');
  });

  test('點選語言：即時更新頁面並寫回 uiLang / extensionLang', async () => {
    const { $, window, stored } = await mount({ local: { uiLang: 'en' } });
    $('#langTrigger').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    $('#langOpt-ja').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(!$('#langSwitcher').classList.contains('open'));
    assert.equal(stored.local.uiLang, 'ja');
    assert.equal(stored.local.extensionLang, 'ja');
    assert.equal($('#langLabel').textContent, '日本語');
    assert.equal($('#langOpt-ja').getAttribute('aria-selected'), 'true');
    assert.equal($('.btn-primary span').textContent, '詳細・ダウンロード');
    assert.equal(window.document.documentElement.lang, 'ja');
    $('#langOpt-yue').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(stored.local.uiLang, 'yue');
    assert.equal($('#langLabel').textContent, '粵文');
    assert.equal(window.document.documentElement.lang, 'yue-Hant-HK');
    assert.match($('.hero-tagline').textContent, /攞字卡溫書/);
  });

  test('鍵盤：ArrowDown 開啟並移動、ArrowUp 回移、Enter 選擇', async () => {
    const { $, window, stored } = await mount({ local: { uiLang: 'zh-HK' } });
    const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true }));
    const panel = $('#langPanel');
    key($('#langTrigger'), 'ArrowDown');
    assert.ok($('#langSwitcher').classList.contains('open'));
    assert.equal(panel.getAttribute('aria-activedescendant'), 'langOpt-zh-HK', '從目前語言開始');
    key(panel, 'ArrowDown');
    key(panel, 'ArrowDown');
    key(panel, 'ArrowDown');
    key(panel, 'ArrowDown');
    key(panel, 'ArrowUp');
    assert.equal(panel.getAttribute('aria-activedescendant'), 'langOpt-en');
    assert.ok($('#langOpt-en').classList.contains('active'));
    key(panel, 'Enter');
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(!$('#langSwitcher').classList.contains('open'));
    assert.equal(stored.local.uiLang, 'en');
    assert.equal($('#heroTitle').textContent, 'JHK Cantonese Dictionary');
    // 循環：在最後一項按 ArrowDown 回到第一項
    key($('#langTrigger'), 'ArrowDown');
    key(panel, 'End');
    key(panel, 'ArrowDown');
    assert.equal(panel.getAttribute('aria-activedescendant'), 'langOpt-zh-HK');
    key(panel, 'Escape');
    assert.ok(!$('#langSwitcher').classList.contains('open'));
    assert.equal(stored.local.uiLang, 'en', 'Escape 不改變語言');
  });

  test('在設定頁改語言時，本頁選單同步更新', async () => {
    const { $, setLocal } = await mount({ local: { uiLang: 'en' } });
    await setLocal({ uiLang: 'ko' });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal($('#langLabel').textContent, '한국어');
    assert.equal($('#langOpt-ko').getAttribute('aria-selected'), 'true');
  });

  test('改變擴展語言時即時更新', async () => {
    const { $, setLocal } = await mount({ local: { uiLang: 'en' } });
    await setLocal({ uiLang: 'zh-HK' });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal($('#heroTitle').textContent, 'JHK粵語詞典');
  });

  test('與設定頁公告板互相獨立：開啟本頁不寫、不改 lastSeenVersion', async () => {
    assert.equal((await mount()).stored.local.lastSeenVersion, undefined);
    assert.equal((await mount({ local: { lastSeenVersion: '1.5.7' } })).stored.local.lastSeenVersion, '1.5.7');
    assert.doesNotMatch(SCRIPT, /lastSeenVersion\s*:/);
  });

  test('只有設定頁公告板的關閉鍵會寫入 lastSeenVersion', () => {
    const opts = read('options.js');
    const writes = [...opts.matchAll(/storage\.local\.set\(\{\s*lastSeenVersion/g)];
    assert.equal(writes.length, 1);
    const closeHandler = opts.slice(opts.indexOf("closeChangelogBtn.addEventListener('click'"));
    assert.match(closeHandler.slice(0, 400), /lastSeenVersion: currentVersion/);
  });

  test('設定頁公告板點叉後收起為右側「小火箭 + 版本號」停靠鈕，點擊可再次展開，已讀版本載入時直接顯示小火箭', async () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'chrome-extension://abc/options.html' });
    const { window } = dom;
    const { document } = window;

    const board = document.getElementById('changelogBoard');
    const closeBtn = document.getElementById('closeChangelogBtn');
    const dockBtn = document.getElementById('changelogDockBtn');
    const dockVer = document.getElementById('changelogDockVersion');
    assert.ok(board && closeBtn && dockBtn && dockVer, '公告板與右側小火箭停靠鈕均存在');
    // 小火箭停靠鈕的 SVG 必須使用獨立的 clipPath / mask id，避免公告板 display:none 時遮罩失效
    assert.match(dockBtn.innerHTML, /id="p-dock-changelog"/);
    assert.match(dockBtn.innerHTML, /id="k-dock-changelog-body"/);
    assert.match(dockBtn.innerHTML, /class="changelog-rocket-porthole"/);
    assert.match(optHtml, /\.changelog-dock-btn\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?right:\s*40px;[\s\S]*?background:\s*transparent;[\s\S]*?border:\s*none;/);
    // 外層按鈕 :hover 禁止位移自身命中框（否則游標在底緣會觸發 hover 進出無限抖動）
    assert.doesNotMatch(optHtml, /\.changelog-dock-btn:hover\s*\{[^}]*transform:/);

    // 提取並執行 options.js 中的公告板控制器邏輯以驗證真實 DOM 狀態機
    const startIdx = optJs.indexOf('// === Changelog Notice Board Logic ===');
    const endIdx = optJs.indexOf('// === Wordbook Count Badge ===', startIdx);
    assert.ok(startIdx > 0 && endIdx > startIdx);
    const snippet = optJs.slice(startIdx, endIdx);

    const runController = (initialLastSeen, initialWidth = 1500) => {
      window.innerWidth = initialWidth;
      board.className = 'changelog-board';
      dockBtn.className = 'changelog-dock-btn';
      const saved = { lastSeenVersion: initialLastSeen };
      let pendingTimer = null;
      const chromeMock = {
        runtime: { getManifest: () => ({ version: '1.6.0' }) },
        storage: {
          local: {
            get: (_keys, cb) => cb({ lastSeenVersion: saved.lastSeenVersion }),
            set: (obj) => Object.assign(saved, obj),
          },
        },
      };
      const fn = new Function('document', 'window', 'chrome', 'setTimeout', snippet);
      fn(document, window, chromeMock, (cb) => { pendingTimer = cb; });
      if (pendingTimer) pendingTimer();
      return saved;
    };

    // 1. 寬視窗（≥1420px）新版本首次打開：展開公告板，隱藏小火箭；點 × 後寫入 lastSeenVersion 並收起為右側小火箭 + 1.6.0（不帶 v）
    const saved1 = runController('1.5.8', 1500);
    assert.ok(board.classList.contains('show'));
    assert.ok(!dockBtn.classList.contains('show'));
    assert.equal(dockVer.textContent, '1.6.0');

    closeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(saved1.lastSeenVersion, '1.6.0');
    assert.ok(!board.classList.contains('show'), '點 × 後收起完整公告板');
    assert.ok(dockBtn.classList.contains('show'), '點 × 後顯示右側小火箭停靠鈕');

    // 點擊小火箭：再次展開完整公告板，小火箭隱藏
    dockBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(board.classList.contains('show'), '點擊小火箭重新展開公告板');
    assert.ok(board.classList.contains('from-dock'));
    assert.ok(!dockBtn.classList.contains('show'));

    // 按 Escape：收回小火箭
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(!board.classList.contains('show'));
    assert.ok(dockBtn.classList.contains('show'));

    // 2. 已讀版本再次進入設定頁：直接顯示右側小火箭 + 1.6.0，不自動彈開大卡片
    const dom2 = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'chrome-extension://abc/options.html' });
    dom2.window.innerWidth = 1500;
    const fn2 = new Function('document', 'window', 'chrome', 'setTimeout', snippet);
    fn2(
      dom2.window.document,
      dom2.window,
      {
        runtime: { getManifest: () => ({ version: '1.6.0' }) },
        storage: { local: { get: (_k, cb) => cb({ lastSeenVersion: '1.6.0' }), set() {} } },
      },
      (cb) => cb()
    );
    assert.ok(!dom2.window.document.getElementById('changelogBoard').classList.contains('show'));
    assert.ok(dom2.window.document.getElementById('changelogDockBtn').classList.contains('show'));
    assert.equal(dom2.window.document.getElementById('changelogDockVersion').textContent, '1.6.0');
  });

  test('窄視窗或壓縮寬度（<1420px）時：公告板自動收起為右上角語言下拉框右側的小火箭，絕不置於右下角', () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'chrome-extension://abc/options.html' });
    const { window } = dom;
    const { document } = window;

    const utilityBar = document.querySelector('.header-utility-bar');
    const utilityRight = document.querySelector('.header-utility-right');
    const langToggle = document.getElementById('langToggle');
    const dockBtn = document.getElementById('changelogDockBtn');
    const board = document.getElementById('changelogBoard');
    const closeBtn = document.getElementById('closeChangelogBtn');

    assert.ok(utilityBar && utilityRight, '頂欄右側擁有獨立 flex 容器 .header-utility-right');
    assert.ok(utilityBar.contains(utilityRight), '.header-utility-right 位於 .header-utility-bar 內');
    assert.ok(utilityRight.contains(langToggle) && utilityRight.contains(dockBtn), '語言選單與小火箭同處頂欄右側容器');
    assert.notEqual(
      langToggle.parentElement,
      dockBtn.parentElement,
      'langToggle 保留獨立內層包裹 div，避免 initCustomSelects 影響小火箭排列'
    );
    assert.ok(
      Boolean(langToggle.compareDocumentPosition(dockBtn) & window.Node.DOCUMENT_POSITION_FOLLOWING),
      '小火箭位於語言下拉框右側（將語言下拉框向左推開）'
    );
    // 禁止任何螢幕尺寸把小火箭或公告板放到右下角 bottom: 20px
    assert.doesNotMatch(optHtml, /\.changelog-dock-btn\s*\{[^}]*bottom:\s*20px/);
    assert.doesNotMatch(optHtml, /\.changelog-board\.from-dock\s*\{[^}]*bottom:\s*20px/);

    const startIdx = optJs.indexOf('// === Changelog Notice Board Logic ===');
    const endIdx = optJs.indexOf('// === Wordbook Count Badge ===', startIdx);
    const snippet = optJs.slice(startIdx, endIdx);

    window.innerWidth = 1500;
    const saved = { lastSeenVersion: '1.5.8' };
    let pendingTimer = null;
    const fn = new Function('document', 'window', 'chrome', 'setTimeout', snippet);
    fn(
      document,
      window,
      {
        runtime: { getManifest: () => ({ version: '1.6.0' }) },
        storage: {
          local: {
            get: (_k, cb) => cb({ lastSeenVersion: saved.lastSeenVersion }),
            set: (obj) => Object.assign(saved, obj),
          },
        },
      },
      (cb) => { pendingTimer = cb; }
    );
    if (pendingTimer) pendingTimer();

    // 1. 寬視窗展開狀態下（未點 ×），壓縮視窗至 640px：自動收起為右上角小火箭，且不寫入 lastSeenVersion
    assert.ok(board.classList.contains('show'));
    assert.ok(!dockBtn.classList.contains('show'));

    window.innerWidth = 640;
    window.dispatchEvent(new window.Event('resize'));
    assert.ok(!board.classList.contains('show'), '壓縮寬度後自動收起已展開的公告板');
    assert.ok(dockBtn.classList.contains('show'), '壓縮寬度後在語言下拉框右側顯示小火箭');
    assert.equal(dockBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(saved.lastSeenVersion, '1.5.8', '僅因寬度壓縮收起時不標記為已讀關閉');

    // 2. 窄視窗下點擊右上角小火箭：以頂欄下方浮層展開公告板，且小火箭保持顯示以免語言下拉框左右跳動；再點一次則收起
    dockBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(board.classList.contains('show'));
    assert.ok(board.classList.contains('narrow-popover'));
    assert.ok(dockBtn.classList.contains('show'), '窄視窗展開浮層時小火箭保持佔位，避免語言選單跳動');
    assert.equal(dockBtn.getAttribute('aria-expanded'), 'true');

    dockBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(!board.classList.contains('show'), '再次點擊小火箭可收起浮層');
    assert.equal(dockBtn.getAttribute('aria-expanded'), 'false');

    // 點開後點擊外部亦可關閉浮層
    dockBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.ok(board.classList.contains('show'));
    document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    assert.ok(!board.classList.contains('show'), '點擊外部收起窄視窗浮層');

    // 3. 拉寬回 1500px（因用戶未曾點 ×）：自動恢復右側展開公告板
    window.innerWidth = 1500;
    window.dispatchEvent(new window.Event('resize'));
    assert.ok(board.classList.contains('show'), '拉回寬視窗時恢復未關閉的右側公告板');
    assert.ok(!board.classList.contains('narrow-popover'));
    assert.ok(!dockBtn.classList.contains('show'));

    // 4. 若在窄視窗點開後點擊 × 關閉：寫入 lastSeenVersion，此後拉回寬視窗亦保持小火箭收起狀態
    window.innerWidth = 640;
    window.dispatchEvent(new window.Event('resize'));
    dockBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    closeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(saved.lastSeenVersion, '1.6.0');
    assert.ok(!board.classList.contains('show'));
    assert.ok(dockBtn.classList.contains('show'));

    window.innerWidth = 1500;
    window.dispatchEvent(new window.Event('resize'));
    assert.ok(!board.classList.contains('show'), '已點 × 關閉後拉寬視窗仍保持小火箭收起態');
    assert.ok(dockBtn.classList.contains('show'));
  });

  test('深色主題：保存為 dark，或 auto 且系統為深色；淺色設定優先於系統', async () => {
    assert.equal((await mount({ sync: { uiTheme: 'dark' } })).document.documentElement.getAttribute('data-theme'), 'dark');
    assert.equal((await mount({ prefersDark: true })).document.documentElement.getAttribute('data-theme'), 'dark');
    assert.equal((await mount({ sync: { uiTheme: 'light' }, prefersDark: true })).document.documentElement.getAttribute('data-theme'), null);
  });

  test('iOS 連結在新分頁開啟並帶 noopener；同步按鈕直達設定頁帳號區；底部有設定 / 生詞本 / iOS 連結', async () => {
    const { document } = await mount();
    const ios = [...document.querySelectorAll('a[href="https://jyut.hk/#ios"]')];
    assert.ok(ios.length >= 2);
    for (const a of ios) {
      assert.equal(a.getAttribute('target'), '_blank');
      assert.match(a.getAttribute('rel'), /noopener/);
      assert.match(a.getAttribute('rel'), /noreferrer/);
    }
    assert.ok(document.querySelector('a.btn[href="options.html#sec-account"]'));
    assert.ok(document.querySelector('#sec-account') === null); // 錨點在 options.html
    assert.match(read('options.html'), /id="sec-account"/);
    // 設定頁的「最新功能」連結以新分頁開啟，不取代設定頁
    const optDom = new JSDOM(read('options.html'));
    const link = optDom.window.document.getElementById('whatsNewLink');
    assert.equal(link.getAttribute('href'), 'whats-new.html');
    assert.equal(link.getAttribute('target'), '_blank');
    assert.match(link.getAttribute('rel'), /noopener/);
    assert.match(link.getAttribute('rel'), /noreferrer/);
    // 所有進入帳號區的連結都用正確的錨點
    assert.doesNotMatch(read('background.js'), /options\.html#account\b/);
    assert.match(read('background.js'), /options\.html#sec-account/);
    const footer = [...document.querySelectorAll('.footer-links a')].map((a) => a.getAttribute('href'));
    assert.deepEqual(footer, ['options.html', 'wordbook.html', 'https://jyut.hk/#ios']);
  });

  test('頁面引用的本機資源都存在', () => {
    const refs = [...HTML.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
    assert.ok(refs.includes('assets/app-icon-ios.png'));
    for (const ref of refs) assert.ok(existsSync(new URL(ref, root)), `missing ${ref}`);
  });
});

describe('文案', () => {
  const wnKeys = Object.keys(messages.zh_TW).filter((k) => k.startsWith('wn'));

  test('五種語言都有完整的 wn* 文案', () => {
    assert.ok(wnKeys.length > 20);
    for (const l of LOCALES) {
      for (const k of wnKeys) assert.ok(messages[l][k]?.message, `${l} missing ${k}`);
    }
    // 頁面用到的 key 都存在
    for (const m of HTML.matchAll(/data-i18n="([^"]+)"/g)) assert.ok(messages.zh_TW[m[1]], `zh_TW missing ${m[1]}`);
  });

  test('只提 iOS App：不提桌面 / Android App，也不聲稱可在 jyut.hk 網站登入', () => {
    const forbidden = /macOS|Windows|Linux|Android|網站帳號|网站账号|website account|jyut\.hk (?:account|網站登入)/i;
    for (const l of LOCALES) {
      for (const k of wnKeys) assert.doesNotMatch(messages[l][k].message, forbidden, `${l}.${k}`);
    }
    assert.doesNotMatch(HTML, forbidden);
  });

  test('App 名稱按語言使用正式名稱', () => {
    assert.equal(messages.zh_TW.wnAppName.message, 'JHK粵語詞典');
    assert.equal(messages.zh_CN.wnAppName.message, 'JHK粤语词典');
    assert.equal(messages.en.wnAppName.message, 'JHK Cantonese Dictionary');
  });
});
