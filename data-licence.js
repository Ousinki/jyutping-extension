// 詞典與譯文數據授權頁（data-licence.html）：讀取套件內的 DATA_LICENSE.md，以 marked 排版後顯示。
// 文字只有 DATA_LICENSE.md 一個來源；這裏不改寫任何內容，只處理頂欄導航多語系及連結與表格的外觀。
/* global marked */
(async () => {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
      chrome.runtime.sendMessage({
        action: 'trackEvent',
        name: 'page_view',
        params: { page_title: 'Data Licence Page', page_location: '/data-licence.html' },
      }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
      });
    }
  } catch (e) {}

  const UI_CHROME = {
    'zh-HK': {
      htmlLang: 'zh-Hant',
      brand: '粵語懸浮詞典',
      title: '粵語懸浮詞典 - 詞典與譯文數據授權 / Data Licences',
      back: '← 返回設定',
      loading: '載入中… / Loading…',
      loadError: '無法載入授權文件，請直接開啟 <a href="DATA_LICENSE.md">DATA_LICENSE.md</a>。<br>Could not load the licence document. Open <a href="DATA_LICENSE.md">DATA_LICENSE.md</a> directly.',
    },
    yue: {
      htmlLang: 'yue-Hant-HK',
      brand: '粵語懸浮詞典',
      title: '粵語懸浮詞典 - 詞典同譯文資料授權 / Data Licences',
      back: '← 返去設定',
      loading: '載入緊… / Loading…',
      loadError: '載入唔到授權文件，唔該直接開 <a href="DATA_LICENSE.md">DATA_LICENSE.md</a>。<br>Could not load the licence document. Open <a href="DATA_LICENSE.md">DATA_LICENSE.md</a> directly.',
    },
    'zh-CN': {
      htmlLang: 'zh-Hans',
      brand: '粤语悬浮词典',
      title: '粤语悬浮词典 - 词典与译文数据授权 / Data Licences',
      back: '← 返回设置',
      loading: '加载中… / Loading…',
      loadError: '无法加载授权文件，请直接打开 <a href="DATA_LICENSE.md">DATA_LICENSE.md</a>。<br>Could not load the licence document. Open <a href="DATA_LICENSE.md">DATA_LICENSE.md</a> directly.',
    },
    en: {
      htmlLang: 'en',
      brand: 'Jyutping Hover Dictionary',
      title: 'Jyutping Hover Dictionary - Data Licences',
      back: '← Back to Settings',
      loading: 'Loading…',
      loadError: 'Could not load the licence document. Open <a href="DATA_LICENSE.md">DATA_LICENSE.md</a> directly.',
    },
    ja: {
      htmlLang: 'ja',
      brand: '広東語ホバー辞書',
      title: '広東語ホバー辞書 - データライセンス / Data Licences',
      back: '← 設定に戻る',
      loading: '読み込み中… / Loading…',
      loadError: 'ライセンス文書を読み込めませんでした。<a href="DATA_LICENSE.md">DATA_LICENSE.md</a> を直接開いてください。',
    },
    ko: {
      htmlLang: 'ko',
      brand: '광둥어 호버 사전',
      title: '광둥어 호버 사전 - 데이터 라이선스 / Data Licences',
      back: '← 설정으로 돌아가기',
      loading: '불러오는 중… / Loading…',
      loadError: '라이선스 문서를 불러올 수 없습니다. <a href="DATA_LICENSE.md">DATA_LICENSE.md</a>를 직접 열어 주세요.',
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

  let currentUiLang = 'zh-HK';

  function applyChromeLang(lang) {
    currentUiLang = normalizeUiLang(lang);
    const copy = UI_CHROME[currentUiLang] || UI_CHROME['zh-HK'];
    document.documentElement.lang = copy.htmlLang;
    document.title = copy.title;
    const brandSpan = document.querySelector('.brand span');
    if (brandSpan) brandSpan.textContent = copy.brand;
    const backLink = document.querySelector('.topbar-back');
    if (backLink) backLink.textContent = copy.back;
    const statusEl = document.querySelector('#licence > p.status');
    if (statusEl && statusEl.dataset.state !== 'error') statusEl.textContent = copy.loading;
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    await new Promise((resolve) => {
      chrome.storage.local.get(['uiLang', 'extensionLang'], (res) => {
        if (res && (res.uiLang || res.extensionLang)) {
          applyChromeLang(res.uiLang || res.extensionLang);
        }
        resolve();
      });
    });
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.uiLang || changes.extensionLang)) {
          const next = (changes.uiLang || changes.extensionLang).newValue;
          if (next) applyChromeLang(next);
        }
      });
    }
  }

  const root = document.getElementById('licence');
  const plain = (text) => {
    // 排版失敗時仍然把全文顯示出來
    const pre = document.createElement('pre');
    pre.textContent = text;
    root.replaceChildren(pre);
  };
  let markdown;
  try {
    const res = await fetch('DATA_LICENSE.md');
    if (!res.ok) throw new Error(String(res.status));
    markdown = await res.text();
  } catch {
    const copy = UI_CHROME[currentUiLang] || UI_CHROME['zh-HK'];
    root.innerHTML = `<p class="status" data-state="error">${copy.loadError}</p>`;
    return;
  }
  if (typeof marked === 'undefined' || typeof marked.parse !== 'function') {
    plain(markdown);
    return;
  }
  try {
    // DATA_LICENSE.md 是套件自己的檔案，不含用戶輸入
    root.innerHTML = marked.parse(markdown);
  } catch {
    plain(markdown);
    return;
  }
  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^https?:/i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  }
  // 闊表格在窄視窗內可以橫向捲動
  for (const table of root.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    table.replaceWith(wrap);
    wrap.append(table);
  }
})();
