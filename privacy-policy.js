// 私隱政策頁（privacy-policy.html）：根據擴展 uiLang 同步頂欄導航與預設語言分頁（MV3 外部腳本）。
// 法律條款正文保持嚴謹繁體中文／英文雙語對照；當介面語言為粵文（yue）時，頂欄導航顯示地道粵文並維持中文正文，絕不回退至英文。
(() => {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
      chrome.runtime.sendMessage({
        action: 'trackEvent',
        name: 'page_view',
        params: { page_title: 'Privacy Policy Page', page_location: '/privacy-policy.html' },
      }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
      });
    }
  } catch (e) {}

  const UI_CHROME = {
    'zh-HK': {
      htmlLang: 'zh-Hant',
      brand: '粵語懸浮詞典',
      title: '粵語懸浮詞典 - 隱私政策 / Privacy Policy',
      back: '← 返回設定',
      tab: 'zh',
    },
    yue: {
      htmlLang: 'yue-Hant-HK',
      brand: '粵語懸浮詞典',
      title: '粵語懸浮詞典 - 私隱政策 / Privacy Policy',
      back: '← 返去設定',
      tab: 'zh',
    },
    'zh-CN': {
      htmlLang: 'zh-Hans',
      brand: '粤语悬浮词典',
      title: '粤语悬浮词典 - 隐私政策 / Privacy Policy',
      back: '← 返回设置',
      tab: 'zh',
    },
    en: {
      htmlLang: 'en',
      brand: 'Jyutping Hover Dictionary',
      title: 'Jyutping Hover Dictionary - Privacy Policy',
      back: '← Back to Settings',
      tab: 'en',
    },
    ja: {
      htmlLang: 'ja',
      brand: '広東語ホバー辞書',
      title: '広東語ホバー辞書 - プライバシーポリシー / Privacy Policy',
      back: '← 設定に戻る',
      tab: 'en',
    },
    ko: {
      htmlLang: 'ko',
      brand: '광둥어 호버 사전',
      title: '광둥어 호버 사전 - 개인정보 처리방침 / Privacy Policy',
      back: '← 설정으로 돌아가기',
      tab: 'en',
    },
  };

  function normalizeUiLang(raw) {
    if (!raw || typeof raw !== 'string') return 'zh-HK';
    const s = raw.trim();
    if (s === 'yue' || /^yue[-_]/i.test(s)) return 'yue';
    if (s === 'zh-CN' || s === 'zh_CN' || /^zh[-_](Hans|CN|SG)/i.test(s)) return 'zh-CN';
    if (/^en/i.test(s)) return 'en';
    if (/^ja/i.test(s)) return 'ja';
    if (/^ko/i.test(s)) return 'ko';
    return 'zh-HK';
  }

  function applyLang(raw) {
    const lang = normalizeUiLang(raw);
    const copy = UI_CHROME[lang] || UI_CHROME['zh-HK'];
    document.documentElement.lang = copy.htmlLang;
    document.title = copy.title;
    const brandSpan = document.querySelector('.brand span');
    if (brandSpan) brandSpan.textContent = copy.brand;
    const backLink = document.querySelector('.topbar-back');
    if (backLink) backLink.textContent = copy.back;
    const zhRadio = document.getElementById('lang-zh');
    const enRadio = document.getElementById('lang-en');
    if (zhRadio && enRadio) {
      zhRadio.checked = copy.tab === 'zh';
      enRadio.checked = copy.tab === 'en';
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['uiLang', 'extensionLang'], (res) => {
      if (res && (res.uiLang || res.extensionLang)) {
        applyLang(res.uiLang || res.extensionLang);
      }
    });
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.uiLang || changes.extensionLang)) {
          const next = (changes.uiLang || changes.extensionLang).newValue;
          if (next) applyLang(next);
        }
      });
    }
  }
})();
