/**
 * 帳號切換確認頁（由 background 在網站要求把擴展切換到「另一個帳號」時開啟）。
 * 等待確認的登入存於 background（chrome.storage.session）；這個頁面只顯示帳號並回傳使用者的決定。
 */
(function () {
  const $ = (id) => document.getElementById(id);
  const send = (type) =>
    new Promise((resolve) => {
      chrome.runtime.sendMessage({ type }, (res) => resolve(res || { ok: false, error: chrome.runtime.lastError?.message || 'no_response' }));
    });

  function finish(text) {
    $('pending').hidden = true;
    $('result').textContent = text;
  }

  async function init() {
    const info = await send('JYUT_AUTH_SWITCH_INFO');
    if (!info.ok || !info.pending) {
      $('none').hidden = false;
      return;
    }
    $('origin').textContent = (info.origin || 'https://jyut.hk').replace(/^https:\/\//, '');
    $('currentEmail').textContent = info.currentEmail || '—';
    $('newEmail').textContent = info.email || '—';
    $('pending').hidden = false;

    $('confirm').addEventListener('click', async () => {
      $('confirm').disabled = $('decline').disabled = true;
      const res = await send('JYUT_AUTH_SWITCH_CONFIRM');
      finish(res.ok ? `已切換到 ${res.email || info.email}。可以關閉這個分頁。` : '切換失敗：登入請求已過期，請回到網站重試。');
    });
    $('decline').addEventListener('click', async () => {
      $('confirm').disabled = $('decline').disabled = true;
      await send('JYUT_AUTH_SWITCH_DECLINE');
      finish('已保持目前帳號，沒有任何改動。可以關閉這個分頁。');
    });
  }

  // 主題：與設定頁 / 生詞本一致，跟隨已保存的 uiTheme（auto 才跟隨系統）
  function initTheme() {
    const applyTheme = (theme) => window.jyutApplyTheme(theme || 'auto');
    chrome.storage.sync.get(['uiTheme'], (res) => {
      const theme = (res && res.uiTheme) || 'auto';
      try { localStorage.setItem('jyutping_ui_theme', theme); } catch (e) { /* ignore */ }
      applyTheme(theme);
    });
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync' && changes.uiTheme) {
        const theme = changes.uiTheme.newValue || 'auto';
        try { localStorage.setItem('jyutping_ui_theme', theme); } catch (e) { /* ignore */ }
        applyTheme(theme);
      }
    });
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        chrome.storage.sync.get(['uiTheme'], (res) => applyTheme((res && res.uiTheme) || 'auto'));
      });
    }
  }

  initTheme();
  init();
})();
