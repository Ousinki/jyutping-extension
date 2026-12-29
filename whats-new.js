/**
 * 「最新功能」介紹頁（whats-new.html）
 *  - 依擴展保存的 uiTheme 套用淺色 / 深色主題（auto 時跟隨系統）
 *  - 依擴展保存的介面語言（uiLang，其次 extensionLang）載入 _locales 文案；
 *    未設定時與 options.js / background.js 一致，預設繁體中文（zh-HK），不跟隨瀏覽器語言
 *  - 頂欄語言選單可直接切換，並同步寫回 uiLang / extensionLang（與設定頁共用）
 *  - 與設定頁右側的「最新更新」公告板（#changelogBoard）互相獨立：本頁不寫 lastSeenVersion，
 *    只有在設定頁按公告板的關閉鍵才會記為已看過
 *
 * 純函式掛在 window.JyutWhatsNew 上，方便測試。
 */
(function () {
  'use strict';

  const SUPPORTED_LANGS = ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko'];
  const LOCALE_PATHS = {
    'zh-HK': '_locales/zh_TW/messages.json',
    yue: 'locales/yue/messages.json',
    'zh-CN': '_locales/zh_CN/messages.json',
    en: '_locales/en/messages.json',
    ja: '_locales/ja/messages.json',
    ko: '_locales/ko/messages.json',
  };
  const HTML_LANG = { 'zh-HK': 'zh-HK', yue: 'yue-Hant-HK', 'zh-CN': 'zh-CN', en: 'en', ja: 'ja', ko: 'ko' };

  const DEFAULT_LANG = 'zh-HK';

  function matchLang(raw) {
    if (typeof raw !== 'string') return null;
    if (SUPPORTED_LANGS.includes(raw)) return raw;
    const lower = raw.trim().toLowerCase().replace(/_/g, '-');
    if (lower === 'yue' || lower.startsWith('yue-')) return 'yue';
    return null;
  }

  /** 與 options.js / background.js 相同：uiLang → extensionLang → 預設 zh-HK */
  function resolveLang(uiLang, extensionLang) {
    return matchLang(uiLang) || matchLang(extensionLang) || DEFAULT_LANG;
  }

  function isDarkTheme(theme, prefersDark) {
    return theme === 'dark' || (theme !== 'light' && !!prefersDark);
  }

  function applyTheme(theme) {
    window.jyutApplyTheme(theme || 'auto');
  }

  function fill(text, version) {
    return String(text).split('{version}').join(version);
  }

  /** 把文案套到頁面（只用 textContent，不插入 HTML） */
  function applyMessages(messages, { lang, version }) {
    const msg = (key) => (messages[key] && messages[key].message) || '';
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const text = msg(el.getAttribute('data-i18n'));
      if (text) el.textContent = fill(text, version);
    });
    document.querySelectorAll('.js-version').forEach((el) => {
      el.textContent = 'v' + version;
    });
    const appName = msg('wnAppName');
    if (appName) {
      document.querySelectorAll('.js-app-icon-alt').forEach((img) => img.setAttribute('alt', appName));
    }
    const title = msg('wnPageTitle');
    if (title) document.title = fill(title, version);
    document.documentElement.lang = HTML_LANG[lang] || 'en';
  }

  async function loadMessages(lang) {
    const canonical = resolveLang(lang);
    if (canonical !== 'yue') {
      const res = await fetch(chrome.runtime.getURL(LOCALE_PATHS[canonical]));
      return res.json();
    }
    const [fbRes, yueRes] = await Promise.all([
      fetch(chrome.runtime.getURL(LOCALE_PATHS['zh-HK'])),
      fetch(chrome.runtime.getURL(LOCALE_PATHS.yue)),
    ]);
    const [fb, yue] = await Promise.all([fbRes.json(), yueRes.json()]);
    return { ...fb, ...yue };
  }

  let renderSeq = 0;

  // ── 頂欄語言選單（與設定頁同款的自訂下拉選單，listbox 無障礙模式）──

  function langSwitcherParts() {
    const wrapper = document.getElementById('langSwitcher');
    if (!wrapper) return null;
    return {
      wrapper,
      trigger: document.getElementById('langTrigger'),
      label: document.getElementById('langLabel'),
      panel: document.getElementById('langPanel'),
      items: [...wrapper.querySelectorAll('.custom-select-item')],
    };
  }

  /** 顯示目前語言（觸發鈕文字與選中標記），不觸發任何寫入 */
  function setLangSwitcherValue(lang) {
    const parts = langSwitcherParts();
    if (!parts) return;
    for (const item of parts.items) {
      const on = item.dataset.value === lang;
      item.classList.toggle('selected', on);
      item.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) parts.label.textContent = item.textContent;
    }
  }

  /**
   * 綁定語言選單互動：點擊開關、點擊外部 / Escape 關閉、方向鍵 / Home / End 移動、Enter / 空白鍵選擇。
   * @param {(lang: string) => void} onChoose 選擇了與目前不同的語言時呼叫
   */
  function setupLangSwitcher(onChoose) {
    const parts = langSwitcherParts();
    if (!parts) return;
    const { wrapper, trigger, panel, items } = parts;
    let activeIndex = -1;

    const isOpen = () => wrapper.classList.contains('open');
    const selectedIndex = () => Math.max(0, items.findIndex((i) => i.classList.contains('selected')));

    function setActive(index) {
      activeIndex = (index + items.length) % items.length;
      items.forEach((item, i) => item.classList.toggle('active', i === activeIndex));
      panel.setAttribute('aria-activedescendant', items[activeIndex].id);
      items[activeIndex].scrollIntoView?.({ block: 'nearest' });
    }

    function open() {
      wrapper.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      setActive(selectedIndex());
      panel.focus({ preventScroll: true });
    }

    function close({ focusTrigger = false } = {}) {
      if (!isOpen()) return;
      wrapper.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      items.forEach((item) => item.classList.remove('active'));
      panel.removeAttribute('aria-activedescendant');
      activeIndex = -1;
      if (focusTrigger) trigger.focus({ preventScroll: true });
    }

    function choose(index) {
      const item = items[index];
      if (!item) return;
      const lang = item.dataset.value;
      const changed = !item.classList.contains('selected');
      close({ focusTrigger: true });
      if (changed) {
        setLangSwitcherValue(lang);
        onChoose(lang);
      }
    }

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      if (isOpen()) close({ focusTrigger: true });
      else open();
    });

    trigger.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        open();
        if (e.key === 'ArrowUp') setActive(activeIndex - 1);
      }
    });

    panel.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowDown': e.preventDefault(); setActive(activeIndex + 1); break;
        case 'ArrowUp': e.preventDefault(); setActive(activeIndex - 1); break;
        case 'Home': e.preventDefault(); setActive(0); break;
        case 'End': e.preventDefault(); setActive(items.length - 1); break;
        case 'Enter':
        case ' ': e.preventDefault(); choose(activeIndex); break;
        case 'Escape': e.preventDefault(); close({ focusTrigger: true }); break;
        case 'Tab': close(); break;
        default: break;
      }
    });

    items.forEach((item, index) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        choose(index);
      });
      item.addEventListener('mousemove', () => {
        if (activeIndex !== index) setActive(index);
      });
    });

    // 點擊選單以外（捕獲階段，別人 stopPropagation 也攔不住）、Escape、焦點離開、視窗失焦都會關閉
    const dismissApi = typeof window !== 'undefined' && window.JyutPopoverDismiss;
    if (dismissApi) {
      const reg = dismissApi.getPopoverDismiss().register({
        root: wrapper,
        isOpen,
        close: (reason) => close({ focusTrigger: reason === 'escape' }),
      });
      trigger.addEventListener('click', () => { if (isOpen()) reg.opened(); });
    } else {
      document.addEventListener('mousedown', (e) => {
        if (isOpen() && !wrapper.contains(e.target)) close();
      }, true);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) close({ focusTrigger: true });
      }, true);
    }
  }

  async function renderLanguage(lang, version) {
    const seq = ++renderSeq;
    setLangSwitcherValue(lang);
    try {
      const messages = await loadMessages(lang);
      if (seq !== renderSeq) return lang; // 期間又切換了語言，以最新的為準
      applyMessages(messages, { lang, version });
    } catch (e) {
      console.warn('[WhatsNew] failed to load messages for', lang, e);
    }
    return lang;
  }

  function trackEvent(name, params) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
        chrome.runtime.sendMessage({ action: 'trackEvent', name, params: params || {} }, () => {
          if (chrome.runtime.lastError) { /* ignore */ }
        });
      }
    } catch (e) {}
  }

  function setupCtaTracking() {
    const bind = (selector, target) => {
      document.querySelectorAll(selector).forEach((el) => {
        el.addEventListener('click', () => trackEvent('whats_new_cta', { target }));
      });
    };
    bind('.hero-actions a[href*="jyut.hk"]', 'ios_hero');
    bind('a[href*="options.html#sec-account"]', 'sync_account');
    bind('.footer-links a[href="options.html"]', 'settings');
    bind('.footer-links a[href="wordbook.html"]', 'wordbook');
    bind('.footer-links a[href*="jyut.hk"]', 'ios_footer');
  }

  async function init() {
    const version = chrome.runtime.getManifest().version;
    trackEvent('page_view', { page_title: 'Whats New Page', page_location: '/whats-new.html' });
    setupCtaTracking();

    // 主題
    chrome.storage.sync.get(['uiTheme'], (res) => {
      const theme = res.uiTheme || 'auto';
      try { localStorage.setItem('jyutping_ui_theme', theme); } catch (e) {}
      applyTheme(theme);
    });
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        chrome.storage.sync.get(['uiTheme'], (res) => applyTheme(res.uiTheme || 'auto'));
      });
    }

    // 語言
    const saved = await new Promise((resolve) => {
      chrome.storage.local.get(['uiLang', 'extensionLang'], (res) => resolve(res));
    });
    await renderLanguage(resolveLang(saved.uiLang, saved.extensionLang), version);

    // 頂欄語言選單：即時切換，並寫回與設定頁相同的鍵
    setupLangSwitcher((choice) => {
      const lang = resolveLang(choice);
      chrome.storage.local.set({ uiLang: lang, extensionLang: lang });
      renderLanguage(lang, version);
    });

    // 設定頁改了主題或語言時即時跟上
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.uiTheme) applyTheme(changes.uiTheme.newValue || 'auto');
      if (area === 'local' && changes.uiLang) renderLanguage(resolveLang(changes.uiLang.newValue), version);
    });
  }

  window.JyutWhatsNew = { resolveLang, isDarkTheme, applyMessages, init, SUPPORTED_LANGS, LOCALE_PATHS, DEFAULT_LANG };

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
    window.JyutWhatsNew.ready = init().catch((e) => console.warn('[WhatsNew] init failed', e));
  }
})();
