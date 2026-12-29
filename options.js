/**
 * 粵語懸浮詞典 - Options Script
 * 處理設定頁面的邏輯
 */

import GoogleAnalytics from './scripts/google-analytics.js';
import './edge-tts-client.js';
import { requestLocalServerAccess } from './local-server-permission.js';
import { EDITIONS, DAILY, DAILY_EDITION_IDS, editionById, THEME_VERSION, resolveEdition, resolveSurface, buildThemeVars, normalizeThemeSettings, clothAssetPath, paperAssetPath, paperPalette, onClothColor, mix, IVORY } from './bookcloth-editions.js';
import { resolveUiLang, loadMergedLocaleMessages, normalizeContrastTargetLang, resolveYueDefTargetLang, normalizeAiExplainLang, resolveAiExplainLang } from './lang-preferences.js';
import { DEFAULT_ZH_FONT_STACK, DEFAULT_EN_FONT_STACK, buildInstalledFontCatalog, probeInstalledFontsViaCanvas, resolveSavedFontSelection, normalizeCustomFontInput, formatCustomFontForInput, getCustomFontPlaceholder, formatCustomFontStatus } from './font-catalog.js';


// 立即應用主題，防止閃爍
// 經 theme-init.js 的 jyutApplyTheme 原子切換，避免控件過渡落後於頁面
function applyUITheme(theme) {
  window.jyutApplyTheme(theme);
}

chrome.storage.sync.get(['uiTheme'], (res) => {
  localStorage.setItem('jyutping_ui_theme', res.uiTheme || 'auto');
  applyUITheme(res.uiTheme || 'auto');
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  chrome.storage.sync.get(['uiTheme'], (res) => {
    if ((res.uiTheme || 'auto') === 'auto') {
      applyUITheme('auto');
    }
  });
});

document.addEventListener('DOMContentLoaded', () => {
  GoogleAnalytics.trackPageView('Options Page', '/options.html');

let activeDict = {};

// 與 src/content/zh-translations.js 的 resolveDefTranslationLang 一致：
// 用戶設定過就用設定值，否則中文及粵文介面預設普通話（'zh'），其他介面預設英文（'en'）。
function resolveDefTranslationLangSetting(stored, uiLang) {
  if (stored === 'zh' || stored === 'en') return stored;
  return /^(zh|yue)/i.test(uiLang || 'zh-HK') ? 'zh' : 'en';
}

async function loadLanguage(lang) {
  try {
    const data = await loadMergedLocaleMessages(lang, {
      fetchFn: (...args) => fetch(...args),
      getURL: (p) => chrome.runtime.getURL(p),
    });
    activeDict = {};
    for (const [key, val] of Object.entries(data)) {
      if (val && typeof val.message === 'string') activeDict[key] = val.message;
    }
  } catch (err) {
    console.error(`Failed to load ${lang} translations dynamically:`, err);
  }
}

function t(key) {
  return activeDict[key] || key;
}

async function applyI18n(lang) {
  document.documentElement.lang = lang === 'yue' ? 'yue-Hant-HK' : (lang || 'zh-HK');
  await loadLanguage(lang);
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (activeDict[key]) {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.placeholder = activeDict[key];
      } else {
        if (el.children.length > 0 && !key.startsWith('clItem') && key !== 'optCompactExpandBtn' && key !== 'optTtsAccuracyDesc' && key !== 'optPopupDemoSentence') {
            for (let child of el.childNodes) {
                if (child.nodeType === Node.TEXT_NODE && child.nodeValue.trim().length > 0) {
                    child.nodeValue = activeDict[key];
                    break;
                }
            }
        } else {
            const val = key === 'clTitle' ? activeDict[key].replace(/^🚀\s*/, '') : activeDict[key];
            el.innerHTML = val;
        }
      }
    }
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    if (activeDict[key]) {
      const val = key === 'clTitle' ? activeDict[key].replace(/^🚀\s*/, '') : activeDict[key];
      el.setAttribute('title', val);
      if (el.hasAttribute('aria-label')) {
        el.setAttribute('aria-label', val);
      }
    }
  });
  document.querySelectorAll('select:not(.native-only)').forEach(select => {
    select.dispatchEvent(new Event('updateUI'));
  });
  if (typeof window.__updateFbUI === 'function') {
    window.__updateFbUI();
  }
  if (typeof window.__refreshOptionsAccountLang === 'function') {
    window.__refreshOptionsAccountLang(lang);
  }
  const aiDemoHeaderLabel = document.getElementById('optAiDemoHeaderLabel');
  if (aiDemoHeaderLabel) {
    const aiDemoLabels = {
      'zh-HK': 'AI 語境解釋',
      yue: 'AI 上文下理解詞',
      'zh-CN': 'AI 语境解释',
      en: 'AI Context Explanation',
      ja: 'AI 文脈解説',
      ko: 'AI 문맥 해설',
    };
    aiDemoHeaderLabel.textContent = aiDemoLabels[lang] || aiDemoLabels['zh-HK'];
  }
  if (typeof applyPreviewHighlight === 'function') {
    applyPreviewHighlight();
  }
  if (typeof alignPreviewArrow === 'function') {
    alignPreviewArrow();
  }
  if (typeof rebuildFontSelects === 'function') {
    rebuildFontSelects(lang);
  }
  if (typeof updateFullPageRubyEngineUI === 'function') {
    const engineSel = document.getElementById('fullPageRubyEngine');
    updateFullPageRubyEngineUI(engineSel ? engineSel.value : 'ruby');
  }
  updateShortcutDesc(lang);
  updateTargetLangHints(lang);
  chrome.storage.sync.get(['yueDefDisplayMode'], (res) => {
    if (typeof updateDemoParaDirection === 'function') {
      updateDemoParaDirection();
    }
    if (typeof updateYueDefDemo === 'function') {
      updateYueDefDemo(lang, res.yueDefDisplayMode || 'expand');
    }
  });
}

  // Get saved language or default & purge legacy aiLanguage
  chrome.storage.local.remove(['aiLanguage']);
  chrome.storage.local.get(['uiLang', 'extensionLang'], async (res) => {
    const lang = resolveUiLang(res.uiLang, res.extensionLang);
    document.getElementById('langToggle').value = lang;
    await applyI18n(lang);
    updateTargetLangHints(lang);
    renderEditionPicker(lang); // 書布版本名稱跟隨介面語言
    chrome.storage.sync.get(['defTranslationLang'], (syncRes) => {
      const defLangSel = document.getElementById('defTranslationLang');
      if (defLangSel) {
        defLangSel.value = resolveDefTranslationLangSetting(syncRes.defTranslationLang, lang);
        defLangSel.dispatchEvent(new Event('updateUI'));
      }
    });
  });

  document.getElementById('langToggle').addEventListener('change', async (e) => {
    const lang = e.target.value;
    chrome.storage.local.set({ uiLang: lang, extensionLang: lang });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'uiLang', value: lang });
    await applyI18n(lang);
    updateTargetLangHints(lang);
    renderEditionPicker(lang); // 書布版本名稱跟隨介面語言
    chrome.storage.sync.get(['yueDefDisplayMode', 'defTranslationLang'], (res) => {
      updateDemoParaDirection();
      updateYueDefDemo(lang, res.yueDefDisplayMode || 'expand');
      // 未手動設定時，釋義翻譯語言跟隨介面語言（中文介面 → 普通話）
      const defLangSel = document.getElementById('defTranslationLang');
      if (defLangSel) {
        defLangSel.value = resolveDefTranslationLangSetting(res.defTranslationLang, lang);
        defLangSel.dispatchEvent(new Event('updateUI'));
      }
    });
    // Also refresh dynamically generated buttons
    if (typeof resetTestButton === 'function') resetTestButton();
    if (typeof resetAiTestButton === 'function') resetAiTestButton();
  });



  const displayModeSelect = document.getElementById('displayMode');
  const hoverModifierSelect = document.getElementById('hoverModifier');
  const popupAlignSelect = document.getElementById('popupAlign');
  const compactExpandKeySelect = document.getElementById('compactExpandKey');
  const popupDisplayStyleSelect = document.getElementById('popupDisplayStyle');
  // 懸浮窗主題：書布版本（色樣選擇）× 紙面明暗（下拉：淺 / 深 / 跟隨系統 / 跟隨網頁）
  const popupThemeModeSelect = document.getElementById('popupThemeMode');
  const editionPicker = document.getElementById('bookclothEditionPicker');
  let themeState = normalizeThemeSettings({});
  
  // 字體設定
  const zhFontSelect = document.getElementById('zhFontSelect');
  const customZhFontDrawer = document.getElementById('customZhFontDrawer');
  const customZhFontInput = document.getElementById('customZhFont');
  const customZhFontClear = document.getElementById('customZhFontClear');
  const customZhFontStatus = document.getElementById('customZhFontStatus');
  const enFontSelect = document.getElementById('enFontSelect');
  const customEnFontDrawer = document.getElementById('customEnFontDrawer');
  const customEnFontInput = document.getElementById('customEnFont');
  const customEnFontClear = document.getElementById('customEnFontClear');
  const customEnFontStatus = document.getElementById('customEnFontStatus');

  const ttsEnabledToggle = document.getElementById('ttsEnabledToggle');
  const ttsEngineSelect = document.getElementById('ttsEngine');
  const edgeTtsSettings = document.getElementById('edgeTtsSettings');
  const edgeTtsModeSelect = document.getElementById('edgeTtsMode');
  const edgeCustomSettings = document.getElementById('edgeCustomSettings');
  const edgeTtsUrlInput = document.getElementById('edgeTtsUrl');
  const azureTtsSettings = document.getElementById('azureTtsSettings');
  const azureTtsKeyInput = document.getElementById('azureTtsKey');
  const azureTtsRegionInput = document.getElementById('azureTtsRegion');
  const azureTtsVoiceSelect = document.getElementById('azureTtsVoice');
  const ttsRateSlider = document.getElementById('ttsRate');
  const ttsRateValue = document.getElementById('ttsRateValue');
  const testTtsBtn = document.getElementById('testTtsBtn');

  // AI 翻譯設定
  const aiEnabledToggle = document.getElementById('aiEnabledToggle');
  const aiSettings = document.getElementById('aiSettings');
  const aiBaseUrlInput = document.getElementById('aiBaseUrl');
  const aiApiKeyInput = document.getElementById('aiApiKey');
  const aiModelInput = document.getElementById('aiModel');
  const aiPromptInput = document.getElementById('aiPrompt');
  const testAiBtn = document.getElementById('testAiBtn');

  // ── Supabase 雲端同步 AI 設定 ──────────────────────────────────────
  const SYNC_SUPABASE_URL = 'https://gbgwypgyucttshxobyau.supabase.co';
  const SYNC_SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiZ3d5cGd5dWN0dHNoeG9ieWF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzNzIwNjQsImV4cCI6MjEwNDk0ODA2NH0.2VcljL-INObbFc4zA1bBaRSHIywTlGb5Hve78cBozFQ';

  /**
   * Upsert a key-value pair to Supabase user_settings.
   * Silently no-ops if the user is not logged in.
   */
  // 使用者自己的 AI API Key 是第三方密鑰：只存在本機（chrome.storage.local），
  // 永不上傳雲端、也不從雲端讀回。其餘四項翻譯設定照常同步。
  const LOCAL_ONLY_SETTING_KEYS = ['translate_ai_api_key'];

  async function syncSettingToCloud(key, value) {
    if (LOCAL_ONLY_SETTING_KEYS.includes(key)) return;
    try {
      const stored = await new Promise(r =>
        chrome.storage.local.get(['supabase_auth_session'], res => r(res))
      );
      if (!stored.supabase_auth_session) return;
      const session = JSON.parse(stored.supabase_auth_session);
      const accessToken = session.access_token;
      const userId = session.user?.id;
      if (!accessToken || !userId) return;

      const resp = await fetch(`${SYNC_SUPABASE_URL}/rest/v1/user_settings?on_conflict=owner_id,key`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SYNC_SUPABASE_ANON,
          'Authorization': `Bearer ${accessToken}`,
          'Prefer': 'resolution=merge-duplicates',
        },
        body: JSON.stringify({ owner_id: userId, key, value }),
      });
      if (resp.ok) {
        console.debug('[sync] Synced', key, 'to cloud');
      } else {
        console.warn('[sync] syncSettingToCloud failed:', resp.status, await resp.text());
      }
    } catch (e) {
      console.debug('[sync] syncSettingToCloud error:', e);
    }
  }

  /**
   * Push all locally configured translation/AI settings to Supabase cloud.
   */
  async function syncAllTranslationSettingsToCloud() {
    try {
      const stored = await new Promise(r =>
        chrome.storage.local.get(['supabase_auth_session', 'aiEnabled', 'aiBaseUrl', 'aiModel', 'aiPrompt'], res => r(res))
      );
      if (!stored.supabase_auth_session) return;
      const session = JSON.parse(stored.supabase_auth_session);
      const accessToken = session.access_token;
      const userId = session.user?.id;
      if (!accessToken || !userId) return;

      const items = [];
      const baseUrl = stored.aiBaseUrl || (aiBaseUrlInput ? aiBaseUrlInput.value.trim() : '');
      const model = stored.aiModel || (aiModelInput ? aiModelInput.value.trim() : '');
      const prompt = stored.aiPrompt || (aiPromptInput ? aiPromptInput.value.trim() : '');
      const isAi = stored.aiEnabled !== undefined ? stored.aiEnabled : (aiEnabledToggle ? aiEnabledToggle.checked : false);

      if (isAi) items.push({ owner_id: userId, key: 'translate_engine', value: 'ai' });
      if (baseUrl) items.push({ owner_id: userId, key: 'translate_ai_base_url', value: baseUrl });
      if (model) items.push({ owner_id: userId, key: 'translate_ai_model', value: model });
      if (prompt) items.push({ owner_id: userId, key: 'translate_ai_prompt', value: prompt });

      if (items.length === 0) return;

      const resp = await fetch(`${SYNC_SUPABASE_URL}/rest/v1/user_settings?on_conflict=owner_id,key`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SYNC_SUPABASE_ANON,
          'Authorization': `Bearer ${accessToken}`,
          'Prefer': 'resolution=merge-duplicates',
        },
        body: JSON.stringify(items),
      });
      if (resp.ok) {
        console.debug('[sync] Pushed', items.length, 'local settings to cloud');
      } else {
        console.warn('[sync] syncAllTranslationSettingsToCloud failed:', resp.status, await resp.text());
      }
    } catch (e) {
      console.debug('[sync] syncAllTranslationSettingsToCloud error:', e);
    }
  }

  /**
   * Pull all translation settings from Supabase and apply to local storage.
   * If local storage has settings that the cloud lacks or has blank, push local settings to cloud.
   */
  async function pullTranslationSettingsFromCloud() {
    try {
      const stored = await new Promise(r =>
        chrome.storage.local.get(['supabase_auth_session', 'aiEnabled', 'aiBaseUrl', 'aiModel', 'aiPrompt'], res => r(res))
      );
      if (!stored.supabase_auth_session) return;
      const session = JSON.parse(stored.supabase_auth_session);
      const accessToken = session.access_token;
      if (!accessToken) return;

      const resp = await fetch(
        `${SYNC_SUPABASE_URL}/rest/v1/user_settings?select=key,value&key=in.(translate_engine,translate_ai_base_url,translate_ai_model,translate_ai_prompt)`,
        {
          headers: {
            'apikey': SYNC_SUPABASE_ANON,
            'Authorization': `Bearer ${accessToken}`,
          },
        }
      );
      if (!resp.ok) return;
      const rows = await resp.json();

      const cloudMap = {};
      if (rows && rows.length) {
        for (const row of rows) {
          if (row.key && row.value && row.value.trim().length > 0) {
            cloudMap[row.key] = row.value;
          }
        }
      }

      const keyMap = {
        'translate_ai_base_url': 'aiBaseUrl',
        'translate_ai_model': 'aiModel',
        'translate_ai_prompt': 'aiPrompt',
      };

      const updates = {};
      for (const [cloudKey, localKey] of Object.entries(keyMap)) {
        if (cloudMap[cloudKey]) {
          updates[localKey] = cloudMap[cloudKey];
        }
      }
      if (cloudMap['translate_engine'] === 'ai') {
        updates.aiEnabled = true;
      }

      if (Object.keys(updates).length > 0) {
        chrome.storage.local.set(updates);
        // Update UI inputs
        if (updates.aiBaseUrl && aiBaseUrlInput) aiBaseUrlInput.value = updates.aiBaseUrl;
        if (updates.aiModel && aiModelInput) aiModelInput.value = updates.aiModel;
        if (updates.aiPrompt && aiPromptInput) aiPromptInput.value = updates.aiPrompt;
        if (updates.aiEnabled !== undefined && aiEnabledToggle) {
          aiEnabledToggle.checked = updates.aiEnabled;
          aiSettings.style.display = updates.aiEnabled ? 'block' : 'none';
        }
        console.debug('[sync] Pulled', Object.keys(updates).length, 'settings from cloud');
      }

      // Reverse-sync: if local storage has config (never the API key) that cloud lacks or has blank, push to cloud
      const localBaseUrl = stored.aiBaseUrl || (aiBaseUrlInput ? aiBaseUrlInput.value.trim() : '');
      const localModel = stored.aiModel || (aiModelInput ? aiModelInput.value.trim() : '');
      const missingInCloud = (localBaseUrl && !cloudMap['translate_ai_base_url']) ||
        (localModel && !cloudMap['translate_ai_model']);
      if (missingInCloud) {
        console.debug('[sync] Local has AI config that cloud lacks. Pushing local settings to cloud...');
        await syncAllTranslationSettingsToCloud();
      }
    } catch (e) {
      console.debug('[sync] pullTranslationSettingsFromCloud error:', e);
    }
  }

  // Pull cloud settings on options page load
  pullTranslationSettingsFromCloud();

  /** 固定種子生成雙版疊印徽章的斑駁網點 <pattern>（只建一次，不閃爍） */
  function initEmblemGrainPattern() {
    const pattern = document.getElementById('jy-emblem-grain');
    if (!pattern || pattern.childNodes.length) return;
    const NS = 'http://www.w3.org/2000/svg';
    const makePass = (seed, fillVar, opacity, count) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('fill', `var(${fillVar})`);
      g.setAttribute('fill-opacity', String(opacity));
      let s = seed;
      const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) & 0x7fffffff; return s / 0x7fffffff; };
      for (let i = 0; i < count; i++) {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', (rnd() * 100).toFixed(1));
        c.setAttribute('cy', (rnd() * 100).toFixed(1));
        c.setAttribute('r', '1.15');
        g.appendChild(c);
      }
      return g;
    };
    pattern.appendChild(makePass(0x2f6e2b1, '--emblem-speck-light', 0.32, 360));
    pattern.appendChild(makePass(0x51a79e13, '--emblem-speck-dark', 0.24, 360));
  }
  initEmblemGrainPattern();

  /** 讓頁眉書布、目錄點綴色與雙版疊印徽章跟隨當前選中的書布版本；其餘連結與主按鈕維持沉穩的 JHK 香港紅 */
  function applyPageBookclothChrome(edition, pageDark) {
    const root = document.documentElement.style;
    const pageSurface = pageDark ? 'dark' : 'light';
    const pal = paperPalette(edition, pageSurface);
    const tone = pageDark ? edition.dark : edition.light;
    const clothFg = onClothColor(edition);
    const isLightCloth = !!edition.lightCloth;
    // 雙版疊印第一版：淺色用布面 mid，深色用 edge 向象牙白提亮 50%（符合 bookcloth-overprint-design 規則 6）
    const plate1 = pageDark
      ? (isLightCloth ? '#D97B82' : mix(tone.edge, IVORY, 0.5))
      : (isLightCloth ? '#8A1C1C' : tone.mid);
    root.setProperty('--toc-accent', pal.accent);
    root.setProperty('--emblem-plate1', plate1);
    root.setProperty('--emblem-plate2', pageDark ? '#ECE6E1' : '#2A2224');
    root.setProperty('--emblem-speck-light', pageDark ? '#1D1A1B' : '#FBF7F1');
    root.setProperty('--emblem-speck-dark', pageDark ? '#131112' : '#2A2224');
    root.setProperty('--jy-masthead-bg', tone.mid);
    root.setProperty('--jy-masthead-deep', tone.deep);
    root.setProperty('--jy-masthead-img', `url("${chrome.runtime.getURL(clothAssetPath(edition.id, pageSurface))}")`);
    root.setProperty('--jy-masthead-fg', clothFg);
    root.setProperty('--jy-masthead-fg-soft', isLightCloth ? 'rgba(33, 26, 23, 0.72)' : 'rgba(255, 247, 243, 0.8)');
    root.setProperty('--jy-masthead-border', isLightCloth ? 'rgba(33, 26, 23, 0.16)' : 'rgba(255, 247, 243, 0.22)');
    root.setProperty('--jy-masthead-btn-bg', isLightCloth ? 'rgba(33, 26, 23, 0.06)' : 'rgba(255, 247, 243, 0.11)');
    root.setProperty('--jy-masthead-btn-hover', isLightCloth ? 'rgba(33, 26, 23, 0.12)' : 'rgba(255, 247, 243, 0.2)');
    root.setProperty('--jy-masthead-line', edition.line || tone.deep);
  }

  // 更新主題預覽：與 content 腳本相同的書布變量與材質（同時驅動完整詞典預覽與精簡音標小籤預覽）
  function updateThemePreview() {
    const dict = document.getElementById('cantonese-popup-dict');
    const compactDemoEl = document.getElementById('compactDemo');
    const edition = resolveEdition(themeState.popupTheme);
    const systemDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    // 跟隨網頁明暗：設定頁本身沒有「網頁」，以設定頁的深淺外觀示意
    const pageDark = document.documentElement.getAttribute('data-theme') === 'dark';
    applyPageBookclothChrome(edition, pageDark);
    const surface = resolveSurface({ mode: themeState.popupThemeMode, surface: themeState.popupSurface, systemDark, pageDark, dayStart: themeState.popupThemeDayStart, nightStart: themeState.popupThemeNightStart });
    const themeVars = buildThemeVars(edition, surface);
    const clothUrl = `url("${chrome.runtime.getURL(clothAssetPath(edition.id, surface))}")`;
    if (compactDemoEl) {
      for (const [key, value] of Object.entries(themeVars)) compactDemoEl.style.setProperty(key, value);
      compactDemoEl.style.setProperty('--jy-bookcloth-img', clothUrl);
    }
    if (!dict) return;
    for (const [key, value] of Object.entries(themeVars)) dict.style.setProperty(key, value);
    dict.style.setProperty('--jy-bookcloth-img', clothUrl);
    dict.style.setProperty('--jy-paper-img', `url("${chrome.runtime.getURL(paperAssetPath(surface))}")`);
    dict.classList.add('popup-theme-bookcloth');
    dict.classList.toggle('jy-surface-dark', surface === 'dark');
    dict.dataset.edition = edition.id;
    applyPreviewHighlight();
    alignPreviewArrow();
  }

  // 目前的網頁高亮樣式（highlightStyle 設定）；預設的柔和高亮會跟隨書布版本預覽
  let previewHighlightStyle = 'yellow';

  /** 示範句「你好」：預設高亮與真實網頁一致（柔和暖色底 + 版本點綴色下劃線，深淺網頁各一套） */
  function applyPreviewHighlight() {
    const el = document.querySelector('.preview-hl-word');
    if (!el || previewHighlightStyle !== 'yellow') return;
    const pageDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const edition = resolveEdition(themeState.popupTheme);
    el.style.outline = '';
    el.style.border = '';
    el.style.borderBottom = '';
    el.style.color = 'inherit';
    el.style.background = pageDark ? 'rgba(255, 205, 140, 0.16)' : 'rgba(222, 170, 80, 0.20)';
    el.style.textDecoration = `underline solid ${paperPalette(edition, pageDark ? 'dark' : 'light').highlightUnderline}`;
    el.style.textDecorationThickness = '1.5px';
    el.style.textUnderlineOffset = '3px';
  }

  /** 預覽懸浮窗的箭頭對準示範句「你好」的中心（子詞面板開關、語言、字體、視窗寬度變化後都重新對齊） */
  function alignPreviewArrow() {
    const box = document.getElementById('cantonese-popup-dict');
    const word = document.querySelector('.preview-hl-word');
    const arrow = box && box.querySelector(':scope > .popup-arrow');
    if (!box || !word || !arrow) return;
    const previewGroup = document.getElementById('fullPopupPreviewGroup');
    const sentenceRow = document.getElementById('previewSentenceRow');
    const demoEl = sentenceRow && sentenceRow.querySelector('.preview-target-demo');
    const isCenter = previewGroup && previewGroup.getAttribute('data-align') === 'center';
    if (demoEl && sentenceRow) {
      if (!isCenter) {
        demoEl.style.marginLeft = '0px';
      } else {
        const groupRect = previewGroup && previewGroup.getBoundingClientRect();
        const rowRect = sentenceRow.getBoundingClientRect();
        const demoRect = demoEl.getBoundingClientRect();
        const wordRect = word.getBoundingClientRect();
        const flyoutToggle = document.getElementById('enableSubwordsFlyoutToggle');
        const offset = (!flyoutToggle || flyoutToggle.checked) ? 68 : 0;
        const stageWidth = (groupRect && groupRect.width > 0)
          ? Math.max(0, Math.min(640 - offset, groupRect.width - offset))
          : rowRect.width;
        const stageLeft = (groupRect && groupRect.width > 0)
          ? groupRect.left + offset
          : rowRect.left;
        if (stageWidth > 0 && wordRect.width > 0) {
          const wordCenterInDemo = (wordRect.left - demoRect.left) + wordRect.width / 2;
          const desiredLeft = (stageLeft + stageWidth / 2) - rowRect.left - wordCenterInDemo;
          const maxLeft = Math.max(0, stageWidth - demoRect.width);
          demoEl.style.marginLeft = `${Math.round(Math.max(0, Math.min(desiredLeft, maxLeft)))}px`;
        }
      }
    }
    const b = box.getBoundingClientRect();
    const w = word.getBoundingClientRect();
    if (!b.width || !w.width) return;
    const center = w.left + w.width / 2 - b.left;
    const clamped = Math.max(16, Math.min(center, b.width - 16));
    arrow.style.left = `${clamped}px`;
    const mainCol = box.querySelector('.popup-main');
    const mainWidth = (mainCol && mainCol.offsetWidth) || 320;
    // .popup-inner 左邊框 1px，分隔線位於 1 + mainWidth；容許 1.5px 亞像素誤差，居中貼齊兩欄之間時維持書布色箭頭不跳色
    arrow.classList.toggle('arrow-over-paper', box.classList.contains('expanded-mode') && clamped > mainWidth + 2.5);
  }

  function updatePreviewAlignment(align) {
    const normalizedAlign = align === 'center' ? 'center' : 'left';
    const previewGroup = document.getElementById('fullPopupPreviewGroup');
    if (previewGroup) {
      previewGroup.setAttribute('data-align', normalizedAlign);
    }
    const sentenceRow = document.getElementById('previewSentenceRow');
    if (sentenceRow) {
      sentenceRow.style.justifyContent = 'flex-start';
    }
    if (typeof updatePreviewSubwordsHint === 'function') {
      updatePreviewSubwordsHint();
    } else {
      alignPreviewArrow();
    }
  }
  window.addEventListener('resize', () => alignPreviewArrow());
  // 設定頁自身切換深淺外觀時，示範高亮（深 / 淺網頁兩套）與「跟隨網頁明暗」的預覽一併更新
  new MutationObserver(() => updateThemePreview()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => alignPreviewArrow());

  /** 書布版本名稱（依介面語言） */
  function editionName(edition, lang) {
    return edition.names[lang] || edition.names['zh-HK'];
  }

  /** 生成版本色樣（每日輪換 + 六款） */
  function renderEditionPicker(lang = 'zh-HK') {
    if (!editionPicker) return;
    const dailyLabel = t('optEditionDaily') || '每日輪換';
    const items = [{ id: DAILY, name: dailyLabel }, ...EDITIONS.map((e) => ({ id: e.id, name: editionName(e, lang) }))];
    editionPicker.innerHTML = '';
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bookcloth-swatch';
      btn.setAttribute('role', 'radio');
      btn.dataset.edition = item.id;
      btn.title = item.name;
      const chip = document.createElement('span');
      chip.className = 'bookcloth-swatch-chip';
      if (item.id === DAILY) {
        // 每日輪換：參與輪換的六款布色並排（素麻需手動選擇，不在輪換內）
        const daily = DAILY_EDITION_IDS.map(editionById);
        const stops = daily.map((e, k) => `${e.light.mid} ${(k / daily.length * 100).toFixed(2)}% ${((k + 1) / daily.length * 100).toFixed(2)}%`).join(', ');
        chip.style.background = `linear-gradient(90deg, ${stops})`;
      } else {
        chip.style.backgroundImage = `url("${chrome.runtime.getURL(clothAssetPath(item.id, 'light'))}")`;
      }
      const name = document.createElement('span');
      name.className = 'bookcloth-swatch-name';
      name.textContent = item.name;
      btn.append(chip, name);
      btn.addEventListener('click', () => selectEdition(item.id));
      editionPicker.appendChild(btn);
    }
    syncEditionPicker();
    alignPreviewArrow();
  }

  function syncEditionPicker() {
    if (!editionPicker) return;
    editionPicker.querySelectorAll('.bookcloth-swatch').forEach((btn) => {
      const on = btn.dataset.edition === themeState.popupTheme;
      btn.setAttribute('aria-checked', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
  }

  function selectEdition(id) {
    themeState = { ...themeState, popupTheme: id };
    chrome.storage.sync.set({ popupTheme: id, popupThemeVersion: THEME_VERSION });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'popupTheme', value: id });
    syncEditionPicker();
    updateThemePreview();
    notifyContentScripts({ action: 'changePopupTheme', theme: id });
  }

  // 方向鍵在色樣之間移動（radiogroup）
  if (editionPicker) {
    editionPicker.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const btns = Array.from(editionPicker.querySelectorAll('.bookcloth-swatch'));
      const idx = btns.findIndex((b) => b.dataset.edition === themeState.popupTheme);
      const next = btns[(idx + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + btns.length) % btns.length];
      e.preventDefault();
      selectEdition(next.dataset.edition);
      next.focus();
    });
  }

  // 更新預覽字體（同步聯動完整彈窗預覽、示範句、精簡音標演示框、內嵌注音演示框與全文注音演示框）
  function updatePreviewFont(type, font) {
    const dict = document.getElementById('cantonese-popup-dict');
    const previewGroup = document.getElementById('fullPopupPreviewGroup');
    const compactDemoEl = document.getElementById('compactDemo');
    const rubyDemoEl = document.getElementById('rubyDemo');
    const trimmed = String(font || '').trim();

    if (type === 'zh') {
      const zhStack = trimmed || DEFAULT_ZH_FONT_STACK;
      for (const el of [dict, previewGroup, compactDemoEl, rubyDemoEl]) {
        if (el) el.style.setProperty('--popup-font-zh', zhStack);
      }
      if (dict) {
        if (trimmed) dict.style.setProperty('--popup-headword-font', trimmed);
        else dict.style.removeProperty('--popup-headword-font');
      }
      if (typeof alignPreviewArrow === 'function') {
        alignPreviewArrow();
      }
    } else if (type === 'en') {
      const enStack = trimmed || DEFAULT_EN_FONT_STACK;
      for (const el of [dict, compactDemoEl, rubyDemoEl]) {
        if (el) el.style.setProperty('--popup-font-en', enStack);
      }
    }
    if (typeof updateInspectDemoTones === 'function') {
      updateInspectDemoTones();
    }
  }

  // 模擬預覽彈窗的完整交互（整詞 TTS、單字發音、例句展開、釋義翻譯）
  function initThemePreviewInteractions() {
    const wordSec = document.getElementById('previewWordSection');
    const pinyinBtn = document.getElementById('previewPinyinBtn');
    const defItem = document.getElementById('previewDefItem');
    const badgeYue = document.getElementById('previewBadgeYue');
    const exampleTtsBtn = document.getElementById('previewExampleTtsBtn');
    const previewPopup = document.getElementById('cantonese-popup-dict');
    const previewExamples = document.getElementById('previewPopupExamples');
    const previewYue = document.getElementById('previewYue');

    // 1. 點擊詞頭：調用 TTS 朗讀整詞「你好」
    if (wordSec) {
      wordSec.addEventListener('click', () => {
        speakWithOptionsTTS('你好', wordSec);
      });
    }

    // 2. 點擊粵拼：調用單字發音音檔 (nei5, hou2)，逐字卡拉OK點亮
    if (pinyinBtn) {
      pinyinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        playPreviewSyllables(['nei5', 'hou2'], pinyinBtn);
      });
    }

    // 3. 點擊粵語釋義：展開/收起右側具體例句（1:1 雙欄 <-> 左半單欄，向右流暢滑開、收起結束後再卸載例句欄）
    let arrowTrackRaf = 0;
    const trackPreviewArrowTransition = () => {
      if (arrowTrackRaf) cancelAnimationFrame(arrowTrackRaf);
      const start = (window.performance && window.performance.now()) || Date.now();
      const step = () => {
        alignPreviewArrow();
        const now = (window.performance && window.performance.now()) || Date.now();
        if (now - start < 260) {
          arrowTrackRaf = requestAnimationFrame(step);
        } else {
          arrowTrackRaf = 0;
        }
      };
      arrowTrackRaf = requestAnimationFrame(step);
    };
    if (previewPopup) {
      previewPopup.addEventListener('transitionend', (e) => {
        if ((!e.propertyName || e.propertyName === 'width') && !previewPopup.classList.contains('expanded-mode') && previewExamples) {
          previewExamples.style.display = 'none';
        }
        if (arrowTrackRaf) {
          cancelAnimationFrame(arrowTrackRaf);
          arrowTrackRaf = 0;
        }
        alignPreviewArrow();
      });
    }
    if (defItem) {
      defItem.addEventListener('click', (e) => {
        // 如果點擊的是 [粵 🌐] 徽章，不觸發例句折疊
        if (e.target.closest('#previewBadgeYue')) return;
        const isExpanded = previewPopup && previewPopup.classList.contains('expanded-mode');
        if (isExpanded) {
          previewPopup.classList.remove('expanded-mode');
          defItem.classList.remove('active');
        } else if (previewPopup) {
          if (previewExamples) previewExamples.style.display = 'block';
          previewPopup.classList.add('expanded-mode');
          defItem.classList.add('active');
        }
        if (typeof updatePreviewSubwordsHint === 'function') {
          updatePreviewSubwordsHint();
        }
        trackPreviewArrowTransition();
      });
    }

    // 4. 點擊 [粵 🌐] 徽章：切換普通話翻譯
    if (badgeYue) {
      let isTranslated = false;
      const origText = '打招呼嘅問候語或者一般對話嘅開場白';
      const transText = '打招呼的问候语或一般对话的开场白';
      badgeYue.addEventListener('click', (e) => {
        e.stopPropagation();
        isTranslated = !isTranslated;
        if (previewYue) previewYue.textContent = isTranslated ? transText : origText;
        badgeYue.style.opacity = isTranslated ? '0.7' : '1';
      });
    }

    // 5. 點擊例句右側喇叭：朗讀例句「你好，我叫陳大文。」
    if (exampleTtsBtn) {
      exampleTtsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        speakWithOptionsTTS('你好，我叫陳大文。', exampleTtsBtn);
      });
    }

    // 6. 點擊關聯詞（如 hi、嗨、hello、哈佬）：發音該詞
    if (previewPopup) {
      previewPopup.querySelectorAll('.see-also-link').forEach(link => {
        link.addEventListener('click', (e) => {
          e.stopPropagation();
          const word = link.dataset.word || link.textContent.trim();
          speakWithOptionsTTS(word, link);
        });
      });

      // 7. 點擊子詞候選面板單項（你好、你、好）
      const flyout = document.getElementById('previewSubwordsFlyout');
      if (flyout) {
        flyout.querySelectorAll('.subword-item').forEach(item => {
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            flyout.querySelectorAll('.subword-item').forEach(it => it.classList.remove('active'));
            item.classList.add('active');
            const word = item.dataset.word || item.textContent.trim();
            speakWithOptionsTTS(word, item);
          });
        });
      }
    }
  }

  // 輔助：調用當前配置的 TTS 引擎朗讀文本
  async function speakWithOptionsTTS(text, btn = null) {
    if (btn) btn.classList.add('speaking');
    const engine = ttsEngineSelect ? ttsEngineSelect.value : 'edgeTts';
    const rate = ttsRateSlider ? parseFloat(ttsRateSlider.value) : 1.0;
    try {
      if (engine === 'webSpeech') {
        await speakWithWebSpeech(text, rate);
      } else if (engine === 'chromeTts') {
        await speakWithChromeTts(text, rate);
      } else if (engine === 'edgeTts') {
        await speakWithEdgeTts(text, rate);
      } else if (engine === 'googleTts') {
        await speakWithGoogleTts(text, rate);
      } else if (engine === 'azureTts') {
        const voice = azureTtsVoiceSelect ? azureTtsVoiceSelect.value : 'zh-HK-HiuMaanNeural';
        await speakWithAzureTts(text, rate, voice);
      } else {
        await speakWithEdgeTts(text, rate);
      }
    } catch (err) {
      console.warn('TTS speak error, fallback to WebSpeech:', err);
      await speakWithWebSpeech(text, rate).catch(() => {});
    } finally {
      if (btn) btn.classList.remove('speaking');
    }
  }

  // 輔助：單字發音連續播放與音節點亮
  let previewAudioCtx = null;
  async function playPreviewSyllables(syllables, btn) {
    if (!btn) return;
    btn.classList.add('speaking');
    const sylEls = btn.querySelectorAll('.syllable-item');
    
    try {
      if (!previewAudioCtx) {
        previewAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (previewAudioCtx.state === 'suspended') {
        await previewAudioCtx.resume().catch(() => {});
      }
      for (let i = 0; i < syllables.length; i++) {
        const syl = syllables[i];
        const url = chrome.runtime.getURL(`audio/jyutping_female/${syl}.mp3`);
        sylEls.forEach((el, idx) => el.classList.toggle('speaking-active', idx === i));
        
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('Audio file not found: ' + syl);
        const arrayBuffer = await resp.arrayBuffer();
        const audioBuffer = await previewAudioCtx.decodeAudioData(arrayBuffer);
        const source = previewAudioCtx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(previewAudioCtx.destination);
        source.start();
        await new Promise(resolve => setTimeout(resolve, (audioBuffer.duration * 1000) / 1.15));
      }
    } catch (err) {
      console.warn('Preview syllable fallback to TTS:', err);
      await speakWithOptionsTTS('你好', btn);
    } finally {
      sylEls.forEach(el => el.classList.remove('speaking-active'));
      btn.classList.remove('speaking');
    }
  }

  // 初始化預覽交互事件
  initThemePreviewInteractions();

  let cachedInstalledFonts = null;
  let currentSavedFonts = { zh: '', en: '' };

  function syncCustomFontDrawer(kind, uiLang) {
    const isEn = kind === 'en';
    const lang = uiLang || document.getElementById('langToggle')?.value || 'zh-HK';
    const inputElem = isEn ? customEnFontInput : customZhFontInput;
    const clearBtn = isEn ? customEnFontClear : customZhFontClear;
    const statusElem = isEn ? customEnFontStatus : customZhFontStatus;
    if (!inputElem) return '';

    inputElem.placeholder = getCustomFontPlaceholder(kind, lang);
    const parsed = normalizeCustomFontInput(inputElem.value, kind, cachedInstalledFonts || []);
    if (clearBtn) {
      clearBtn.style.display = parsed.isEmpty ? 'none' : 'inline-flex';
    }
    if (statusElem) {
      const st = formatCustomFontStatus(parsed, lang);
      statusElem.dataset.state = st.state;
      statusElem.textContent = st.text;
    }
    return parsed.cssValue;
  }

  function rebuildFontSelects(uiLang) {
    if (cachedInstalledFonts === null || !zhFontSelect || !enFontSelect) return;
    const lang = uiLang || document.getElementById('langToggle')?.value || 'zh-HK';
    const catalog = buildInstalledFontCatalog(cachedInstalledFonts, lang);
    const customLabel = (activeDict && activeDict.optCustomInput) || '自定義輸入...';

    const populateOne = (selectElem, drawerElem, inputElem, presets, isEn, savedValue) => {
      const kind = isEn ? 'en' : 'zh';
      selectElem.innerHTML = '';
      const availableValues = [];

      for (const preset of presets) {
        const opt = document.createElement('option');
        opt.value = preset.value;
        opt.textContent = preset.label;
        selectElem.appendChild(opt);
        availableValues.push(preset.value);
      }

      if (catalog.localFonts.length > 0) {
        const group = document.createElement('optgroup');
        group.label = catalog.localGroupLabel;
        for (const f of catalog.localFonts) {
          const val = isEn ? f.enValue : f.zhValue;
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = f.displayName;
          group.appendChild(opt);
          availableValues.push(val);
        }
        selectElem.appendChild(group);
      }

      const customOpt = document.createElement('option');
      customOpt.value = 'custom';
      customOpt.setAttribute('data-i18n', 'optCustomInput');
      customOpt.textContent = customLabel;
      selectElem.appendChild(customOpt);

      if (typeof buildSingleCustomSelect === 'function') {
        buildSingleCustomSelect(selectElem);
      }

      const resolved = resolveSavedFontSelection(savedValue, presets, availableValues, kind);
      if (resolved.mode === 'custom') {
        selectElem.value = 'custom';
        if (drawerElem) drawerElem.style.display = 'flex';
        if (document.activeElement !== inputElem) {
          inputElem.value = formatCustomFontForInput(resolved.value, kind);
        }
        const cssVal = syncCustomFontDrawer(kind, lang);
        selectElem.dispatchEvent(new Event('updateUI'));
        return cssVal;
      }

      selectElem.value = resolved.value;
      if (drawerElem) drawerElem.style.display = 'none';
      inputElem.value = '';
      syncCustomFontDrawer(kind, lang);
      selectElem.dispatchEvent(new Event('updateUI'));
      return resolved.value;
    };

    const effectiveZh = populateOne(zhFontSelect, customZhFontDrawer, customZhFontInput, catalog.zhPresets, false, currentSavedFonts.zh);
    const effectiveEn = populateOne(enFontSelect, customEnFontDrawer, customEnFontInput, catalog.enPresets, true, currentSavedFonts.en);
    updatePreviewFont('zh', effectiveZh);
    updatePreviewFont('en', effectiveEn);
  }

  chrome.storage.sync.get([
    'enabled', 'displayMode', 'toneStyle', 'rubyRtBackground', 'hoverModifier', 'popupAlign', 'compactExpandKey', 'popupDisplayStyle', 'popupTheme', 'popupThemeMode', 'popupThemeDay', 'popupThemeNight', 'popupSurface', 'popupThemeVersion', 'popupThemeDayStart', 'popupThemeNightStart', 'customZhFont', 'customEnFont', 'highlightStyle', 'compactExpandBtn', 'ttsEnabled', 
    'ttsEngine', 'edgeTtsMode', 'edgeTtsUrl', 'azureTtsMode', 'azureTtsRegion', 'azureTtsVoice', 'ttsRate'
  , 'fullPageRubyEngine', 'toneDisplayStyle', 'rubyTextFont', 'rubyTextStyle', 'rubyTextOpacity', 'rubyDictionaryColor', 'transLangs', 'transTrigger', 'transHoverEngine', 'uiTheme', 'paragraphTransKey', 'paragraphTransMode', 'paragraphTransEngine', 'contrastTargetLang', 'aiExplainLang', 'zhScript', 'enableAutoTranslateYueDefs', 'autoTranslateYueDefsTargetLang', 'autoTranslateYueDefsEngine', 'yueDefDisplayMode', 'defTranslationLang' ], (result) => {

    // 總開關
    const isEnabled = result.enabled !== false;
    const enableToggle = document.getElementById('enableToggle');
    if (enableToggle) enableToggle.checked = isEnabled;
    document.body.classList.toggle('disabled', !isEnabled);

    // 其他設置
    document.getElementById('displayMode').value = result.displayMode || 'jyutping';
    document.getElementById('hoverModifier').value = result.hoverModifier || 'none';
    // 載入段落翻譯快捷鍵
    document.getElementById('paragraphTransKey').value = result.paragraphTransKey || 'shift';
    updateDemoParaKeyText(result.paragraphTransKey || 'shift');
    
    // 載入段落翻譯顯示方式
    const paraModeEl = document.getElementById('paragraphTransMode');
    if (paraModeEl) {
      paraModeEl.value = result.paragraphTransMode || 'below';
      updateDemoParaMode(result.paragraphTransMode || 'below');
    }

    const contrastTargetLangEl = document.getElementById('contrastTargetLang');
    if (contrastTargetLangEl) {
      contrastTargetLangEl.value = normalizeContrastTargetLang(result.contrastTargetLang);
      contrastTargetLangEl.dispatchEvent(new Event('updateUI'));
    }

    const aiExplainLangEl = document.getElementById('aiExplainLang');
    if (aiExplainLangEl) {
      aiExplainLangEl.value = normalizeAiExplainLang(result.aiExplainLang);
      aiExplainLangEl.dispatchEvent(new Event('updateUI'));
    }

    updateTargetLangHints();
    updateYueDefDemo(undefined, result.yueDefDisplayMode || 'expand');
    
    const paraEngineRadios = document.querySelectorAll('input[name="paragraphTransEngineRadio"]');
    if (paraEngineRadios.length > 0) {
      const selectedValue = result.paragraphTransEngine || 'bing';
      paraEngineRadios.forEach(r => {
        r.checked = (r.value === selectedValue);
      });
    }

    updateDemoParaDirection();
    
    document.getElementById('popupDisplayStyle').value = result.popupDisplayStyle || 'full';
    
    const rubyRtBackgroundSelect = document.getElementById('rubyRtBackgroundSelect');
    if (rubyRtBackgroundSelect) {
      // 兼容舊版布爾值；未設定時預設為排第 1 位的「書籤色籤（tab）」
      const rawBg = result.rubyRtBackground;
      let bgVal = 'tab';
      if (rawBg === true || rawBg === 'solid') bgVal = 'solid';
      else if (rawBg === false || rawBg === 'none') bgVal = 'none';
      else if (rawBg === 'fade') bgVal = 'fade';
      else if (rawBg === 'tab') bgVal = 'tab';
      rubyRtBackgroundSelect.value = bgVal;
      updateDemoText();
    }


    const updateThemeToggleUI = (theme) => {
      document.getElementById('themeLight')?.classList.toggle('active', theme === 'light');
      document.getElementById('themeDark')?.classList.toggle('active', theme === 'dark');
      document.getElementById('themeAuto')?.classList.toggle('active', theme === 'auto');
    };

    const currentTheme = result.uiTheme || 'auto';
    updateThemeToggleUI(currentTheme);

    ['light', 'dark', 'auto'].forEach(theme => {
      const btn = document.getElementById(`theme${theme.charAt(0).toUpperCase() + theme.slice(1)}`);
      if (btn) {
        btn.addEventListener('click', () => {
          updateThemeToggleUI(theme);
          chrome.storage.sync.set({ uiTheme: theme });
          GoogleAnalytics.fireEvent('change_setting', { setting: 'uiTheme', value: theme });
          localStorage.setItem('jyutping_ui_theme', theme);
          applyUITheme(theme);
          notifyContentScripts({ action: 'changeUITheme', theme });
        });
      }
    });

    // 跨頁面主題即時同步 (Wordbook / Spelling / WhatsNew <-> Options)
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync' && changes.uiTheme) {
        const newTheme = changes.uiTheme.newValue || 'auto';
        localStorage.setItem('jyutping_ui_theme', newTheme);
        updateThemeToggleUI(newTheme);
        applyUITheme(newTheme);
      }
    });



    const fullPageRubyEngineSelect = document.getElementById('fullPageRubyEngine');
    const toneDisplayStyleSelect = document.getElementById('toneDisplayStyle');
    const rubyTextStyleSelect = document.getElementById('rubyTextStyle');
    const rubyTextOpacitySelect = document.getElementById('rubyTextOpacity');
    const rubyDictionaryColorSelect = document.getElementById('rubyDictionaryColor');
    const transLangsCheckboxes = document.querySelectorAll('input[name="transLangs"]');
    const transTriggerSelect = document.getElementById('transTriggerSelect');
    const transHoverEngineRadios = document.querySelectorAll('input[name="transHoverEngineRadio"]');

    const savedRubyEngine = result.fullPageRubyEngine === 'jyutfont' ? 'jyutfont' : 'ruby';
    if (fullPageRubyEngineSelect) {
      fullPageRubyEngineSelect.value = savedRubyEngine;
      fullPageRubyEngineSelect.dispatchEvent(new Event('updateUI'));
    }

    if (toneDisplayStyleSelect) toneDisplayStyleSelect.value = result.toneDisplayStyle || 'normal';

    if (rubyTextStyleSelect) {
      const savedStyle = result.rubyTextStyle || 'default';
      rubyTextStyleSelect.value = savedStyle;
      updateRubyTextStyleUI(savedStyle);
    }

    if (rubyTextOpacitySelect) rubyTextOpacitySelect.value = result.rubyTextOpacity || '0.85';
    if (rubyDictionaryColorSelect) rubyDictionaryColorSelect.value = result.rubyDictionaryColor || '#999999';
    updateFullPageRubyEngineUI(savedRubyEngine);
    if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();

    const savedTransLangs = result.transLangs || ['zh-Hans', 'en'];
    if (transLangsCheckboxes) {
      transLangsCheckboxes.forEach(cb => {
        cb.checked = savedTransLangs.includes(cb.value);
      });
      updateTransLangsDemo(savedTransLangs);
    }

    if (transTriggerSelect) {
      transTriggerSelect.value = result.transTrigger || 'dblclick';
      updateDemoTransTrigger(result.transTrigger || 'dblclick');
    }

    if (transHoverEngineRadios.length > 0) {
      const val = result.transHoverEngine || 'bing';
      transHoverEngineRadios.forEach(radio => {
        radio.checked = (radio.value === val);
      });
      if (typeof updateDemoTransHoverEngine === 'function') {
        updateDemoTransHoverEngine(val);
      }
    }

    const enableAutoTranslateYueDefsToggle = document.getElementById('enableAutoTranslateYueDefs');
    const autoTranslateYueDefsEngineSelect = document.getElementById('autoTranslateYueDefsEngine');
    const yueDefDisplayModeSelect = document.getElementById('yueDefDisplayMode');
    const defTranslationLangSelect = document.getElementById('defTranslationLang');

    if (defTranslationLangSelect) {
      const uiLangNow = document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK';
      defTranslationLangSelect.value = resolveDefTranslationLangSetting(result.defTranslationLang, uiLangNow);
    }
    if (enableAutoTranslateYueDefsToggle) {
      enableAutoTranslateYueDefsToggle.checked = result.enableAutoTranslateYueDefs === true;
    }
    if (autoTranslateYueDefsEngineSelect) {
      autoTranslateYueDefsEngineSelect.value = result.autoTranslateYueDefsEngine || 'google';
    }
    if (yueDefDisplayModeSelect) {
      yueDefDisplayModeSelect.value = result.yueDefDisplayMode || 'expand';
    }
    const currentUiLang = document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK';
    updateYueDefDemo(currentUiLang, result.yueDefDisplayMode || 'expand');

    displayModeSelect.value = result.displayMode || 'jyutping';
    if (toneStyleToggle) toneStyleToggle.checked = result.toneStyle !== 'inline'; // 預設為 'superscript'
    if (hoverModifierSelect) hoverModifierSelect.value = result.hoverModifier || 'none';
    if (popupAlignSelect) {
      popupAlignSelect.value = result.popupAlign || 'left';
      updatePreviewAlignment(popupAlignSelect.value);
    }
    if (compactExpandKeySelect) compactExpandKeySelect.value = result.compactExpandKey || 'none';
    popupDisplayStyleSelect.value = result.popupDisplayStyle || 'full';
    updateCompactDemoVisibility();
    updateDemoText();
    
    // 載入展開按鈕設定
    const compactExpandBtnToggle = document.getElementById('compactExpandBtnToggle');
    const demoCompactExpandBtn = document.getElementById('demoCompactExpandBtn');
    if (compactExpandBtnToggle) {
      compactExpandBtnToggle.checked = result.compactExpandBtn !== false;
      if (demoCompactExpandBtn) {
        demoCompactExpandBtn.style.display = compactExpandBtnToggle.checked ? 'inline-flex' : 'none';
      }
    }

    // 載入詞頭子詞懸浮面板開關設定
    const enableSubwordsFlyoutToggle = document.getElementById('enableSubwordsFlyoutToggle');
    if (enableSubwordsFlyoutToggle) {
      enableSubwordsFlyoutToggle.checked = result.enableSubwordsFlyout !== false;
      updatePreviewSubwordsHint();
    }
    
    // 載入高亮樣式
    const savedHL = result.highlightStyle || 'yellow';
    const hlRadio = document.querySelector(`input[name="highlightStyle"][value="${savedHL}"]`);
    if (hlRadio) hlRadio.checked = true;
    
    // 載入書布版本與紙面明暗（舊主題設定即時換算；寫回由 background 遷移完成）
    themeState = normalizeThemeSettings(result);
    updateThemeSettingsUI();
    updateDemoHighlightStyle(savedHL);
    
    currentSavedFonts = {
      zh: result.customZhFont || '',
      en: result.customEnFont || '',
    };

    if (chrome.fontSettings && chrome.fontSettings.getFontList) {
      chrome.fontSettings.getFontList((fonts) => {
        cachedInstalledFonts = Array.isArray(fonts) ? fonts : [];
        rebuildFontSelects(document.getElementById('langToggle')?.value || 'zh-HK');
      });
    } else {
      cachedInstalledFonts = probeInstalledFontsViaCanvas(document);
      rebuildFontSelects(document.getElementById('langToggle')?.value || 'zh-HK');
    }

    ttsEnabledToggle.checked = result.ttsEnabled !== false;
    
    let engine = result.ttsEngine || 'edgeTts';
    const engineExists = Array.from(ttsEngineSelect.options).some(opt => opt.value === engine);
    if (!engineExists) {
      engine = 'edgeTts';
      chrome.storage.sync.set({ ttsEngine: engine });
    }
    ttsEngineSelect.value = engine;
    updateEngineUI(engine);
    
    const edgeMode = result.edgeTtsMode || 'default';
    edgeTtsModeSelect.value = edgeMode;
    updateEdgeModeUI(edgeMode);
    edgeTtsUrlInput.value = result.edgeTtsUrl || '';
    
    // Azure 金鑰是使用者自己的第三方密鑰：只存在本機（chrome.storage.local），不經瀏覽器同步
    chrome.storage.local.get(['azureTtsKey'], (localResult) => {
      azureTtsKeyInput.value = (localResult && localResult.azureTtsKey) || '';
    });
    azureTtsRegionInput.value = result.azureTtsRegion || '';
    azureTtsVoiceSelect.value = result.azureTtsVoice || 'zh-HK-HiuMaanNeural';
    
    const rate = result.ttsRate || 0.9;
    ttsRateSlider.value = rate;
    ttsRateValue.textContent = rate + 'x';
    
    // 觸發自定義 UI 更新
    document.querySelectorAll('select').forEach(s => s.dispatchEvent(new Event('updateUI')));
  });

  // AI 設定用 local storage（避免 sync 配額不足）
  chrome.storage.local.get(['aiEnabled', 'aiBaseUrl', 'aiApiKey', 'aiModel', 'aiPrompt'], (result) => {
    aiEnabledToggle.checked = result.aiEnabled === true;
    aiSettings.style.display = result.aiEnabled ? 'block' : 'none';
    aiBaseUrlInput.value = result.aiBaseUrl || '';
    aiApiKeyInput.value = result.aiApiKey || '';
    aiModelInput.value = result.aiModel || '';
    if (aiPromptInput) {
      aiPromptInput.value = result.aiPrompt || '';
    }
  });

  // 更新引擎相關 UI
  function updateEngineUI(engine) {
    edgeTtsSettings.style.display = engine === 'edgeTts' ? 'flex' : 'none';
    azureTtsSettings.style.display = engine === 'azureTts' ? 'flex' : 'none';
  }

  // 更新 Edge TTS 模式 UI
  function updateEdgeModeUI(mode) {
    edgeCustomSettings.style.display = mode === 'custom' ? 'block' : 'none';
  }

  // 監聽顯示模式切換
  displayModeSelect.addEventListener('change', () => {
    const mode = displayModeSelect.value;
    chrome.storage.sync.set({ displayMode: mode });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'displayMode', value: mode });
    updateDemoText();
    notifyContentScripts({ action: 'changeDisplayMode', mode });
  });

  
  const toneDisplayStyleSelect = document.getElementById('toneDisplayStyle');
  const rubyTextStyleSelect = document.getElementById('rubyTextStyle');
  const rubyTextOpacitySelect = document.getElementById('rubyTextOpacity');
  const rubyDictionaryColorSelect = document.getElementById('rubyDictionaryColor');
  const transLangsCheckboxes = document.querySelectorAll('input[name="transLangs"]');
  const transTriggerSelect = document.getElementById('transTriggerSelect');
  const transHoverEngineRadios = document.querySelectorAll('input[name="transHoverEngineRadio"]');
  const modifyToggleExtShortcutBtn = document.getElementById('modifyToggleExtShortcutBtn');
  const modifyShortcutBtn = document.getElementById('modifyShortcutBtn');
  const modifyFullPageTransShortcutBtn = document.getElementById('modifyFullPageTransShortcutBtn');
  
  for (const btn of [modifyToggleExtShortcutBtn, modifyShortcutBtn, modifyFullPageTransShortcutBtn]) {
    if (btn) {
      btn.addEventListener('click', () => {
        chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
      });
    }
  }

  function updateTransLangsDemo(langs) {
    const rows = [
      document.getElementById('demoTransZhHans'),
      document.getElementById('demoTransEn'),
      document.getElementById('demoTransJa'),
      document.getElementById('demoTransKo')
    ];
    let foundFirst = false;
    rows.forEach(row => {
      if (!row) return;
      const langMap = {
        'demoTransZhHans': 'zh-Hans',
        'demoTransEn': 'en',
        'demoTransJa': 'ja',
        'demoTransKo': 'ko'
      };
      const lang = langMap[row.id];
      const isVisible = langs.includes(lang);
      row.style.display = isVisible ? 'flex' : 'none';
      
      row.classList.remove('demo-animating-row');
      if (isVisible && !foundFirst) {
        row.classList.add('demo-animating-row');
        foundFirst = true;
      }
    });
    
    // Manage demo state and restart animations to keep the 9-second loop perfectly synchronized
    const demoContainer = document.getElementById('translateDemoContainer');
    if (demoContainer) {
      if (langs.length === 0) {
        demoContainer.classList.add('demo-disabled');
      } else {
        demoContainer.classList.remove('demo-disabled');
        const animElements = demoContainer.querySelectorAll('.demo-selection, .demo-popup, .demo-cursor, .demo-ripple, .demo-ai-badge, .demo-ai-loading');
        animElements.forEach(el => {
          el.style.animation = 'none';
        });
        void demoContainer.offsetWidth; // trigger reflow
        animElements.forEach(el => {
          el.style.animation = '';
        });
      }
    }
  }

  function updateDemoTransHoverEngine(engine) {
    const popup = document.querySelector('.demo-popup');
    if (popup) {
      if (engine === 'ai') {
        popup.classList.remove('demo-engine-bing');
        popup.classList.add('demo-engine-ai');
      } else {
        popup.classList.remove('demo-engine-ai');
        popup.classList.add('demo-engine-bing');
      }
    }
    
    // Restart animations
    const demoContainer = document.getElementById('translateDemoContainer');
    if (demoContainer) {
      const animElements = demoContainer.querySelectorAll('.demo-selection, .demo-popup, .demo-cursor, .demo-ripple, .demo-ai-badge, .demo-ai-loading');
      animElements.forEach(el => {
        el.style.animation = 'none';
      });
      void demoContainer.offsetWidth; // trigger reflow
      animElements.forEach(el => {
        el.style.animation = '';
      });
    }
  }

  function updateDemoTransTrigger(trigger) {
    const demoContainer = document.getElementById('translateDemoContainer');
    if (demoContainer) {
      const animElements = demoContainer.querySelectorAll('.demo-selection, .demo-popup, .demo-cursor, .demo-ripple');
      animElements.forEach(el => el.style.animation = 'none');
      void demoContainer.offsetWidth;
      if (trigger === 'click') {
        demoContainer.classList.add('single-click-demo');
      } else {
        demoContainer.classList.remove('single-click-demo');
      }
      animElements.forEach(el => el.style.animation = '');
    }
  }

  if (transLangsCheckboxes) {
    transLangsCheckboxes.forEach(cb => {
      cb.addEventListener('change', () => {
        const selected = Array.from(transLangsCheckboxes).filter(c => c.checked).map(c => c.value);
        chrome.storage.sync.set({ transLangs: selected });
        GoogleAnalytics.fireEvent('change_setting', { setting: 'transLangs', value: selected.join(',') });
        updateTransLangsDemo(selected);
        notifyContentScripts({ action: 'changeTransLangs', transLangs: selected });
      });
    });
  }

  if (transTriggerSelect) {
    transTriggerSelect.addEventListener('change', () => {
      const val = transTriggerSelect.value;
      chrome.storage.sync.set({ transTrigger: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'transTrigger', value: val });
      updateDemoTransTrigger(val);
      notifyContentScripts({ action: 'changeTransTrigger', transTrigger: val });
    });
  }

  if (transHoverEngineRadios.length > 0) {
    transHoverEngineRadios.forEach(radio => {
      radio.addEventListener('change', (e) => {
        if (e.target.checked) {
          const val = e.target.value;
          chrome.storage.sync.set({ transHoverEngine: val });
          GoogleAnalytics.fireEvent('change_setting', { setting: 'transHoverEngine', value: val });
          notifyContentScripts({ action: 'changeTransHoverEngine', transHoverEngine: val });
          updateDemoTransHoverEngine(val);
        }
      });
    });
  }

  const enableAutoTranslateYueDefsEl = document.getElementById('enableAutoTranslateYueDefs');
  const autoTranslateYueDefsEngineEl = document.getElementById('autoTranslateYueDefsEngine');

  function getEffectiveYueDefTarget(uiLangOverride) {
    const uiLang = uiLangOverride || (document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK');
    const contrastTargetLang = document.getElementById('contrastTargetLang') ? document.getElementById('contrastTargetLang').value : 'auto';
    const zhScript = document.getElementById('zhScript') ? document.getElementById('zhScript').value : 'auto';
    return resolveYueDefTargetLang({ contrastTargetLang, uiLang, zhScript });
  }

  function getEffectiveAiExplainLang(uiLangOverride) {
    const uiLang = uiLangOverride || (document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK');
    const aiExplainLang = document.getElementById('aiExplainLang') ? document.getElementById('aiExplainLang').value : 'auto';
    return resolveAiExplainLang({ aiExplainLang, uiLang });
  }

  function updateYueDefDemo(uiLangOrTarget, mode) {
    const container = document.getElementById('yueDefDemoContainer');
    if (!container) return;

    const targetLang = getEffectiveYueDefTarget(uiLangOrTarget);
    const langMap = {
      'zh-Hans': { label: '普', text: '标明事物或动作所在的时空' },
      'zh-CN': { label: '普', text: '标明事物或动作所在的时空' },
      'en': { label: '英', text: 'Indicates the time and space of things or actions' },
      'ja': { label: '日', text: '物事や動作の時空を示す' },
      'ko': { label: '韓', text: '사물이나 동작의 시공간을 나타냄' },
      'zh-Hant': { label: '書', text: '標明事物或動作所在的時空' },
      'zh-TW': { label: '書', text: '標明事物或動作所在的時空' },
      'zh-HK': { label: '書', text: '標明事物或動作所在的時空' }
    };

    const info = langMap[targetLang] || { label: '譯', text: '標明事物或動作所在的時空' };

    const expandBadge = document.getElementById('demoExpandLangBadge');
    const expandText = document.getElementById('demoExpandTransText');
    const replacedLang = document.getElementById('demoReplacedLang');
    const replacedText = document.getElementById('demoReplacedText');

    if (expandBadge) expandBadge.textContent = info.label;
    if (expandText) expandText.textContent = info.text;
    if (replacedLang) replacedLang.textContent = info.label;
    if (replacedText) replacedText.textContent = info.text;

    const loadingText = t('badgeTranslating') || '翻譯中...';
    container.querySelectorAll('.demo-text-loading, .demo-expand-loading-text').forEach(el => {
      el.textContent = loadingText;
    });

    // Switch demo container mode
    const isReplace = mode === 'replace';
    container.classList.toggle('demo-mode-replace', isReplace);
    container.classList.toggle('demo-mode-expand', !isReplace);

    // Restart animations smoothly
    const animEls = container.querySelectorAll('.demo-def-cursor, .cursor-svg-arrow, .cursor-svg-hand, .demo-def-ripple, .demo-badge-yue, .demo-badge-replaced, .demo-yue-expand-subline, .demo-text-orig, .demo-text-loading, .demo-text-trans, .demo-expand-loading-text, .demo-expand-done-text');
    animEls.forEach(el => el.style.animation = 'none');
    void container.offsetWidth;
    animEls.forEach(el => el.style.animation = '');
  }

  if (enableAutoTranslateYueDefsEl) {
    enableAutoTranslateYueDefsEl.addEventListener('change', () => {
      const val = enableAutoTranslateYueDefsEl.checked;
      chrome.storage.sync.set({ enableAutoTranslateYueDefs: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'enableAutoTranslateYueDefs', value: val });
      notifyContentScripts({ action: 'changeEnableAutoTranslateYueDefs', enableAutoTranslateYueDefs: val });
    });
  }

  if (autoTranslateYueDefsEngineEl) {
    autoTranslateYueDefsEngineEl.addEventListener('change', () => {
      const val = autoTranslateYueDefsEngineEl.value;
      chrome.storage.sync.set({ autoTranslateYueDefsEngine: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'autoTranslateYueDefsEngine', value: val });
      notifyContentScripts({ action: 'changeAutoTranslateYueDefsEngine', autoTranslateYueDefsEngine: val });
    });
  }

  // 普通話字形（跟隨介面 / 簡體 / 繁體）：只在釋義翻譯為普通話時顯示
  const zhScriptEl = document.getElementById('zhScript');
  const zhScriptRow = document.getElementById('zhScriptRow');
  function syncZhScriptRowVisibility() {
    const defSel = document.getElementById('defTranslationLang');
    if (zhScriptRow) zhScriptRow.style.display = (defSel && defSel.value === 'zh') ? '' : 'none';
  }
  if (zhScriptEl) {
    const refreshZhScriptDependentPreviews = () => {
      updateTargetLangHints();
      const yueMode = document.getElementById('yueDefDisplayMode') ? document.getElementById('yueDefDisplayMode').value : 'expand';
      updateYueDefDemo(undefined, yueMode);
    };
    chrome.storage.sync.get(['zhScript'], (res) => {
      const v = res.zhScript === 'hans' || res.zhScript === 'hant' ? res.zhScript : 'auto';
      zhScriptEl.value = v;
      zhScriptEl.dispatchEvent(new Event('updateUI'));
      syncZhScriptRowVisibility();
      refreshZhScriptDependentPreviews();
    });
    zhScriptEl.addEventListener('change', () => {
      const v = zhScriptEl.value === 'hans' || zhScriptEl.value === 'hant' ? zhScriptEl.value : 'auto';
      // content script / 生詞本 / 默寫頁透過 chrome.storage.onChanged 即時生效
      chrome.storage.sync.set({ zhScript: v });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'zhScript', value: v });
      refreshZhScriptDependentPreviews();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes.zhScript) return;
      const v = changes.zhScript.newValue === 'hans' || changes.zhScript.newValue === 'hant' ? changes.zhScript.newValue : 'auto';
      if (zhScriptEl.value !== v) {
        zhScriptEl.value = v;
        zhScriptEl.dispatchEvent(new Event('updateUI'));
      }
      refreshZhScriptDependentPreviews();
    });
  }

  const defTranslationLangEl = document.getElementById('defTranslationLang');
  if (defTranslationLangEl) {
    defTranslationLangEl.addEventListener('updateUI', syncZhScriptRowVisibility);
    defTranslationLangEl.addEventListener('change', () => {
      syncZhScriptRowVisibility();
      const val = defTranslationLangEl.value === 'zh' ? 'zh' : 'en';
      // content script / 生詞本 / 默寫頁透過 chrome.storage.onChanged 即時生效
      chrome.storage.sync.set({ defTranslationLang: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'defTranslationLang', value: val });
    });
  }

  const yueDefDisplayModeEl = document.getElementById('yueDefDisplayMode');
  if (yueDefDisplayModeEl) {
    yueDefDisplayModeEl.addEventListener('change', () => {
      const val = yueDefDisplayModeEl.value;
      chrome.storage.sync.set({ yueDefDisplayMode: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'yueDefDisplayMode', value: val });
      notifyContentScripts({ action: 'changeYueDefDisplayMode', yueDefDisplayMode: val });
      const curUiLang = document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK';
      updateYueDefDemo(curUiLang, val);
    });
  }

  const fullPageRubyEngineEl = document.getElementById('fullPageRubyEngine');
  if (fullPageRubyEngineEl) {
    fullPageRubyEngineEl.addEventListener('change', () => {
      const val = fullPageRubyEngineEl.value === 'jyutfont' ? 'jyutfont' : 'ruby';
      chrome.storage.sync.set({ fullPageRubyEngine: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'fullPageRubyEngine', value: val });
      notifyContentScripts({ action: 'changeFullPageRubyEngine', engine: val });
      updateFullPageRubyEngineUI(val);
      if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();
    });
  }

  if (toneDisplayStyleSelect) {
    toneDisplayStyleSelect.addEventListener('change', () => {
      const val = toneDisplayStyleSelect.value;
      chrome.storage.sync.set({ toneDisplayStyle: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'toneDisplayStyle', value: val });
      notifyContentScripts({ action: 'changeToneDisplayStyle', style: val });
      if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();
    });
  }



  if (rubyTextStyleSelect) {
    rubyTextStyleSelect.addEventListener('change', () => {
      const val = rubyTextStyleSelect.value;
      chrome.storage.sync.set({ rubyTextStyle: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'rubyTextStyle', value: val });
      updateRubyTextStyleUI(val);
      if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();
    });
  }

  if (rubyTextOpacitySelect) {
    rubyTextOpacitySelect.addEventListener('change', () => {
      const val = rubyTextOpacitySelect.value;
      chrome.storage.sync.set({ rubyTextOpacity: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'rubyTextOpacity', value: val });
      if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();
    });
  }

  if (rubyDictionaryColorSelect) {
    rubyDictionaryColorSelect.addEventListener('change', () => {
      const val = rubyDictionaryColorSelect.value;
      chrome.storage.sync.set({ rubyDictionaryColor: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'rubyDictionaryColor', value: val });
      if (typeof updateInspectDemoTones === 'function') updateInspectDemoTones();
    });
  }

  function updateFullPageRubyEngineUI(engineRaw) {
    const isFontMode = engineRaw === 'jyutfont';
    const hintEl = document.getElementById('fullPageRubyEngineHint');
    const toneRow = document.getElementById('inspectToneStyleRow');
    const styleRow = document.getElementById('inspectRubyStyleRow');
    const opacityRow = document.getElementById('rubyTextOpacityContainer');
    const dictColorRow = document.getElementById('rubyDictionaryColorContainer');

    if (hintEl) {
      const hintKey = isFontMode ? 'optInspectEngineHintJyutfont' : 'optInspectEngineHintRuby';
      hintEl.setAttribute('data-i18n', hintKey);
      if (activeDict[hintKey]) hintEl.textContent = activeDict[hintKey];
    }
    if (toneRow) {
      toneRow.style.display = '';
      toneRow.style.borderBottom = isFontMode ? 'none' : '';
      toneRow.style.paddingBottom = isFontMode ? '4px' : '';
    }
    if (styleRow) styleRow.style.display = isFontMode ? 'none' : '';
    if (isFontMode) {
      if (opacityRow) opacityRow.style.display = 'none';
      if (dictColorRow) dictColorRow.style.display = 'none';
    } else {
      const curStyle = document.getElementById('rubyTextStyle')?.value || 'default';
      updateRubyTextStyleUI(curStyle);
    }
  }

  function updateRubyTextStyleUI(style) {
    const isFontMode = document.getElementById('fullPageRubyEngine')?.value === 'jyutfont';
    const rubyTextOpacityContainer = document.getElementById('rubyTextOpacityContainer');
    const rubyDictionaryColorContainer = document.getElementById('rubyDictionaryColorContainer');
    if (isFontMode) {
      if (rubyTextOpacityContainer) rubyTextOpacityContainer.style.display = 'none';
      if (rubyDictionaryColorContainer) rubyDictionaryColorContainer.style.display = 'none';
      return;
    }
    if (style === 'dictionary') {
      if (rubyTextOpacityContainer) rubyTextOpacityContainer.style.display = 'none';
      if (rubyDictionaryColorContainer) rubyDictionaryColorContainer.style.display = 'flex';
    } else {
      if (rubyTextOpacityContainer) rubyTextOpacityContainer.style.display = 'flex';
      if (rubyDictionaryColorContainer) rubyDictionaryColorContainer.style.display = 'none';
    }
  }

  function updateInspectDemoTones() {
    const rubiesEl = document.getElementById('demoRubyRubies');
    const baseTextEl = document.getElementById('demoRubyBaseText') || document.querySelector('#inspectDemo .demo-ruby-text');
    const demoBlockEl = document.getElementById('inspectDemo');
    if (!rubiesEl) return;

    const toneSelect = document.getElementById('toneDisplayStyle');
    const toneVal = toneSelect ? toneSelect.value : 'normal';

    const isFontMode = document.getElementById('fullPageRubyEngine')?.value === 'jyutfont';
    if (isFontMode) {
      rubiesEl.style.display = 'none';
      if (baseTextEl) {
        baseTextEl.style.fontFamily = '"JHKJyutpingSans", "Noto Sans TC", sans-serif';
        baseTextEl.style.fontWeight = '400';
        baseTextEl.style.fontSize = '24px';
        baseTextEl.style.lineHeight = '2.15';
        baseTextEl.style.letterSpacing = '1px';
        baseTextEl.style.fontFeatureSettings =
          toneVal === 'hidden' ? '"ss02"' : toneVal === 'normal' ? '"ss03"' : 'normal';
      }
      return;
    }

    rubiesEl.style.display = 'flex';
    if (baseTextEl) {
      baseTextEl.style.fontFamily = '';
      baseTextEl.style.fontWeight = '600';
      baseTextEl.style.fontSize = '20px';
      baseTextEl.style.lineHeight = '';
      baseTextEl.style.letterSpacing = '4px';
      baseTextEl.style.fontFeatureSettings = '';
    }

    const styleSelect = document.getElementById('rubyTextStyle');
    const styleVal = styleSelect ? styleSelect.value : 'default';

    const opacitySelect = document.getElementById('rubyTextOpacity');
    const opacityVal = opacitySelect ? opacitySelect.value : '0.85';

    const colorSelect = document.getElementById('rubyDictionaryColor');
    const colorVal = colorSelect ? colorSelect.value : '#999999';

    const customEnInput = document.getElementById('customEnFont');
    const enSelect = document.getElementById('enFontSelect');
    const enFont = (enSelect && enSelect.value === 'custom' && customEnInput && customEnInput.value.trim()) || (enSelect && enSelect.value) || 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace';

    // 1. 生成對應音調顯示格式的音節
    const syllables = [
      { base: 'cyun', tone: '4' },
      { base: 'man',  tone: '4' },
      { base: 'zyu',  tone: '3' },
      { base: 'jam',  tone: '1' },
      { base: 'si',   tone: '6' },
      { base: 'faan', tone: '6' }
    ];

    rubiesEl.innerHTML = syllables.map(s => {
      let text = s.base + s.tone;
      if (toneVal === 'superscript') {
        text = `${s.base}<sup style="font-size: 0.75em; vertical-align: super; line-height: 0;">${s.tone}</sup>`;
      } else if (toneVal === 'hidden') {
        text = s.base;
      }
      return `<span style="flex: 1; text-align: center;">${text}</span>`;
    }).join('');

    // 2. 套用排版風格、字體、顏色與不透明度
    if (styleVal === 'dictionary') {
      rubiesEl.style.setProperty('--demo-ruby-target-font-family', '"Chiron Hei HK WS", "Microsoft YaHei", sans-serif');
      rubiesEl.style.setProperty('--demo-ruby-target-font-style', 'italic');
      rubiesEl.style.setProperty('--demo-ruby-target-color', colorVal);
      rubiesEl.style.setProperty('--demo-ruby-target-opacity', '1');
      if (demoBlockEl) demoBlockEl.style.setProperty('--demo-ruby-target-opacity', '1');
    } else {
      rubiesEl.style.setProperty('--demo-ruby-target-font-family', enFont);
      rubiesEl.style.setProperty('--demo-ruby-target-font-style', 'normal');
      rubiesEl.style.setProperty('--demo-ruby-target-color', 'var(--primary)');
      rubiesEl.style.setProperty('--demo-ruby-target-opacity', opacityVal);
      if (demoBlockEl) demoBlockEl.style.setProperty('--demo-ruby-target-opacity', opacityVal);
    }
  }

  function isMacPlatform() {
    return (typeof navigator !== 'undefined') && (
      (navigator.userAgentData && navigator.userAgentData.platform === 'macOS') ||
      (navigator.platform && navigator.platform.toUpperCase().indexOf('MAC') >= 0) ||
      (navigator.userAgent && navigator.userAgent.toUpperCase().indexOf('MAC') >= 0)
    );
  }

  function parseShortcutKeys(shortcutStr, isMac) {
    const raw = shortcutStr ? String(shortcutStr).trim() : '';
    if (!raw) return [];
    const symbolTokens = ['⇧', '⌘', '⌥', '⌃', '⎇'];
    let tokenized = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (symbolTokens.includes(ch)) {
        if (tokenized.length > 0 && !tokenized.endsWith('+') && !tokenized.endsWith(' ')) tokenized += '+';
        tokenized += ch + '+';
      } else {
        tokenized += ch;
      }
    }
    tokenized = tokenized.replace(/\++/g, '+').replace(/^\+|\+$/g, '');

    const keySymbolMap = {
      'Shift': isMac ? '⇧' : 'Shift',
      'Command': '⌘',
      'Cmd': '⌘',
      'MacCtrl': '⌃',
      'Ctrl': isMac ? '⌃' : 'Ctrl',
      'Control': isMac ? '⌃' : 'Ctrl',
      'Alt': isMac ? '⌥' : 'Alt',
      'Option': isMac ? '⌥' : 'Alt'
    };

    return tokenized
      .split(/[+\s]+/)
      .map(p => p.trim())
      .filter(Boolean)
      .map(part => keySymbolMap[part] || part);
  }

  function isSingleKeySymbol(part) {
    return /^[⇧⌘⌥⌃⎇↵↩⌫⌦⇥⎋↑↓←→]$/.test(part);
  }

  function updateDemoRubyKeys(shortcutStr) {
    const keysContainer = document.querySelector('.demo-ruby-keys');
    if (!keysContainer) return;
    const parts = parseShortcutKeys(shortcutStr, isMacPlatform());
    if (parts.length === 0) {
      keysContainer.textContent = '';
      keysContainer.style.display = 'none';
      return;
    }

    keysContainer.textContent = '';
    for (const part of parts) {
      const keyEl = document.createElement('div');
      keyEl.className = isSingleKeySymbol(part) ? 'demo-key kbd-symbol' : 'demo-key';
      keyEl.textContent = part;
      keysContainer.appendChild(keyEl);
    }
    keysContainer.style.display = 'flex';
  }

  if (toneStyleToggle) {
    toneStyleToggle.addEventListener('change', () => {
      const style = toneStyleToggle.checked ? 'superscript' : 'inline';
      chrome.storage.sync.set({ toneStyle: style });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'toneStyle', value: style });
      updateDemoText();
      notifyContentScripts({ action: 'changeToneStyle', style });
    });
  }

  const rubyRtBackgroundSelect = document.getElementById('rubyRtBackgroundSelect');
  if (rubyRtBackgroundSelect) {
    rubyRtBackgroundSelect.addEventListener('change', () => {
      const val = rubyRtBackgroundSelect.value;
      chrome.storage.sync.set({ rubyRtBackground: val });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'rubyRtBackground', value: val });
      updateDemoText();
      notifyContentScripts({ action: 'changeRubyRtBackground', value: val });
    });
  }

  const DEMO_SUPERSCRIPT_TONES = {
    '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹'
  };
  function toDemoSuperscriptTone(str) {
    return str.replace(/\d/g, (d) => DEMO_SUPERSCRIPT_TONES[d] || d);
  }

  function updateDemoText() {
    const isYale = displayModeSelect && displayModeSelect.value === 'yale';
    const demoCompactText = document.getElementById('demoCompactText');
    if (demoCompactText) {
      let text = isYale ? 'tīn hei' : 'tin1 hei3';
      if (!isYale && toneStyleToggle && toneStyleToggle.checked) {
        text = toDemoSuperscriptTone(text);
      }
      demoCompactText.textContent = text;
    }
    
    // 同步更新內嵌注音演示動畫中的注音（與真實網頁 convertToSuperscriptTone 一致）
    const rubyRts = document.querySelectorAll('.demo-ruby-rt');
    rubyRts.forEach(rt => {
      let text = rt.getAttribute('data-text');
      if (text) {
        if (isYale) {
          text = text.replace(/tin1/g, 'tīn').replace(/hei3/g, 'hei');
        } else if (toneStyleToggle && toneStyleToggle.checked) {
          text = toDemoSuperscriptTone(text);
        }
        rt.textContent = text;
      }
    });
    
    // 同步更新外觀主題預覽懸浮窗中的發音標籤與拼音
    const previewDict = document.getElementById('cantonese-popup-dict');
    if (previewDict) {
      const labelEl = previewDict.querySelector('.pronunciation-label');
      const pinyinEl = document.getElementById('previewPinyin');
      if (labelEl) {
        labelEl.textContent = isYale ? 'Yale:' : '粵拼:';
      }
      if (pinyinEl) {
        if (isYale) {
          pinyinEl.innerHTML = '<span class="syllable-item">néih</span> <span class="syllable-item">hóu</span>';
        } else {
          if (toneStyleToggle && toneStyleToggle.checked) {
            pinyinEl.innerHTML = '<span class="syllable-item">nei⁵</span> <span class="syllable-item">hou²</span>';
          } else {
            pinyinEl.innerHTML = '<span class="syllable-item">nei5</span> <span class="syllable-item">hou2</span>';
          }
        }
      }
    }
    
    const rubyDemo = document.getElementById('rubyDemo');
    if (rubyDemo) {
      rubyDemo.classList.remove('with-bg', 'fade-bg', 'tab-bg');
      if (rubyRtBackgroundSelect) {
        const bgVal = rubyRtBackgroundSelect.value || 'tab';
        if (bgVal === 'tab') rubyDemo.classList.add('tab-bg');
        else if (bgVal === 'solid') rubyDemo.classList.add('with-bg');
        else if (bgVal === 'fade') rubyDemo.classList.add('fade-bg');
      }
    }
  }
  updateDemoText(); // Initialize on load

  if (hoverModifierSelect) {
    hoverModifierSelect.addEventListener('change', () => {
      const modifier = hoverModifierSelect.value;
      chrome.storage.sync.set({ hoverModifier: modifier });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'hoverModifier', value: modifier });
      notifyContentScripts({ action: 'changeHoverModifier', modifier });
    });
  }

  if (popupAlignSelect) {
    popupAlignSelect.addEventListener('change', () => {
      const align = popupAlignSelect.value === 'center' ? 'center' : 'left';
      chrome.storage.sync.set({ popupAlign: align });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'popupAlign', value: align });
      updatePreviewAlignment(align);
      notifyContentScripts({ action: 'changePopupAlign', align });
    });
  }

  if (compactExpandKeySelect) {
    compactExpandKeySelect.addEventListener('change', () => {
      const key = compactExpandKeySelect.value || 'none';
      chrome.storage.sync.set({ compactExpandKey: key });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'compactExpandKey', value: key });
      notifyContentScripts({ action: 'changeCompactExpandKey', key });
    });
  }

  const paragraphTransKeySelect = document.getElementById('paragraphTransKey');
  if (paragraphTransKeySelect) {
    paragraphTransKeySelect.addEventListener('change', () => {
      const paragraphTransKey = paragraphTransKeySelect.value;
      chrome.storage.sync.set({ paragraphTransKey });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'paragraphTransKey', value: paragraphTransKey });
      updateDemoParaKeyText(paragraphTransKey);
      notifyContentScripts({ action: 'changeParagraphTransKey', paragraphTransKey });
    });
  }

  const paragraphTransModeSelect = document.getElementById('paragraphTransMode');
  if (paragraphTransModeSelect) {
    paragraphTransModeSelect.addEventListener('change', () => {
      const paragraphTransMode = paragraphTransModeSelect.value;
      chrome.storage.sync.set({ paragraphTransMode });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'paragraphTransMode', value: paragraphTransMode });
      updateDemoParaMode(paragraphTransMode);
      notifyContentScripts({ action: 'changeParagraphTransMode', paragraphTransMode });
    });
  }

  const paragraphTransEngineRadios = document.querySelectorAll('input[name="paragraphTransEngineRadio"]');
  paragraphTransEngineRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) {
        const paragraphTransEngine = radio.value;
        chrome.storage.sync.set({ paragraphTransEngine });
        notifyContentScripts({ action: 'updateParagraphTransEngine', paragraphTransEngine });
        GoogleAnalytics.fireEvent('change_setting', { setting: 'paragraphTransEngine', value: paragraphTransEngine });
      }
    });
  });

  const contrastTargetLangSelect = document.getElementById('contrastTargetLang');
  if (contrastTargetLangSelect) {
    contrastTargetLangSelect.addEventListener('change', (e) => {
      const contrastTargetLang = normalizeContrastTargetLang(e.target.value);
      chrome.storage.sync.set({ contrastTargetLang });
      updateTargetLangHints();
      const yueMode = document.getElementById('yueDefDisplayMode') ? document.getElementById('yueDefDisplayMode').value : 'expand';
      updateYueDefDemo(undefined, yueMode);
      GoogleAnalytics.fireEvent('change_setting', { setting: 'contrastTargetLang', value: contrastTargetLang });
    });
  }

  const aiExplainLangSelect = document.getElementById('aiExplainLang');
  if (aiExplainLangSelect) {
    aiExplainLangSelect.addEventListener('change', (e) => {
      const aiExplainLang = normalizeAiExplainLang(e.target.value);
      chrome.storage.sync.set({ aiExplainLang });
      updateTargetLangHints();
      GoogleAnalytics.fireEvent('change_setting', { setting: 'aiExplainLang', value: aiExplainLang });
    });
  }

  function getTargetLangDisplayName(langCode) {
    switch (langCode) {
      case 'yue': return t('optAiExplainLangYue') || '粵文（廣東話口語）';
      case 'zh-CN':
      case 'zh-Hans': return t('optAILangCN') || '簡體中文';
      case 'zh-Hant': return t('optContrastLangZhHant') || t('optAILangTW') || '繁體中文（書面語）';
      case 'zh-TW':
      case 'zh-HK': return t('optAILangTW') || '繁體中文';
      case 'en': return t('optAILangEN') || 'English';
      case 'ja': return t('optAILangJA') || '日本語';
      case 'ko': return t('optAILangKO') || '한국어';
      default: return t('optAILangTW') || '繁體中文';
    }
  }

  function updateTargetLangHints(langCode) {
    const uiLang = langCode || (document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK');
    const rawTemplate = t('optTargetLangFollowsUiLangNote') || '💡 目標語言將自動跟隨當前「介面語言」（當前：$LANG$）。';

    const yueHintEl = document.getElementById('yueDefsTargetLangHint');
    if (yueHintEl) {
      const yueTargetName = getTargetLangDisplayName(getEffectiveYueDefTarget(uiLang));
      yueHintEl.innerHTML = rawTemplate.replace('$LANG$', `<strong>${yueTargetName}</strong>`).replace('$1', `<strong>${yueTargetName}</strong>`);
    }

    const aiHintEl = document.getElementById('aiTargetLangHint');
    if (aiHintEl) {
      const aiTargetName = getTargetLangDisplayName(getEffectiveAiExplainLang(uiLang));
      aiHintEl.innerHTML = rawTemplate.replace('$LANG$', `<strong>${aiTargetName}</strong>`).replace('$1', `<strong>${aiTargetName}</strong>`);
    }
  }

  function updateDemoParaDirection() {
    const demoTextEl = document.querySelector('#paraTransDemo .demo-para-text');
    const demoTransEl = document.querySelector('#paraTransDemo .demo-para-translated span');
    if (demoTextEl && demoTransEl) {
      demoTextEl.textContent = t('optParaTransDemoTranslated') || '呢段係用嚟示範段落翻譯功能嘅文字。';
      demoTransEl.textContent = t('optParaTransDemoText') || '這是一段用來示範段落翻譯功能的文字。';
    }
  }

  function updateDemoParaKeyText(val) {
    const keyEl = document.getElementById('demoParaKey');
    const demoParaDemo = document.getElementById('paraTransDemo');
    if (!keyEl) return;
    
    if (val === 'off') {
      if (demoParaDemo) demoParaDemo.style.opacity = '0.3';
      keyEl.textContent = 'Off';
      return;
    } else {
      if (demoParaDemo) demoParaDemo.style.opacity = '1';
    }

    const keyMap = {
      'double_shift': 'Shift ⇧⇧',
      'shift': 'Shift ⇧',
      'double_alt': 'Alt ⌥⌥',
      'alt': 'Alt ⌥',
      'double_ctrl': 'Ctrl ⌃⌃',
      'ctrl': 'Ctrl ⌃',
      'meta': 'Cmd ⌘'
    };
    
    if (val === 'longpress') {
      keyEl.classList.remove('demo-para-key');
      keyEl.classList.add('demo-para-mouse');
      keyEl.style.background = 'transparent';
      keyEl.style.border = 'none';
      keyEl.style.boxShadow = 'none';
      keyEl.style.padding = '0';
      keyEl.innerHTML = `
        <svg width="26" height="38" viewBox="0 0 26 38" style="vertical-align: middle; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.08));">
          <rect x="3" y="4" width="20" height="30" rx="10" fill="#ffffff" stroke="none"/>
          <path class="demo-para-mouse-click" d="M 3 16 L 3 14 A 10 10 0 0 1 13 4 L 13 16 Z"/>
          <rect x="3" y="4" width="20" height="30" rx="10" fill="none" stroke="#94a3b8" stroke-width="1.5"/>
          <line x1="3" y1="16" x2="23" y2="16" stroke="#94a3b8" stroke-width="1.5"/>
          <line x1="13" y1="4" x2="13" y2="16" stroke="#94a3b8" stroke-width="1.5"/>
          <rect x="12" y="7" width="2" height="6" rx="1" fill="#94a3b8"/>
        </svg>
      `;
    } else {
      keyEl.classList.remove('demo-para-mouse');
      keyEl.classList.add('demo-para-key');
      keyEl.style.background = '#fff';
      keyEl.style.border = '1px solid #d0d0d0';
      keyEl.style.borderBottom = '3px solid #b0b0b0';
      keyEl.style.boxShadow = '0 2px 4px rgba(0,0,0,0.05)';
      keyEl.style.padding = '4px 10px';
      keyEl.textContent = keyMap[val] || val;
    }

    if (demoParaDemo) {
      const animElements = demoParaDemo.querySelectorAll('.demo-para-cursor, .demo-para-translated, .demo-para-key, .demo-para-mouse, .demo-para-mouse-click, .demo-para-text-replace');
      animElements.forEach(el => el.style.animation = 'none');
      void demoParaDemo.offsetWidth; // trigger reflow
      animElements.forEach(el => el.style.animation = '');
    }
  }

  function updateDemoParaMode(mode) {
    const demoText = document.querySelector('.demo-para-text');
    const demoTrans = document.querySelector('.demo-para-translated');
    const demoParaDemo = document.getElementById('paraTransDemo');
    if (!demoText || !demoTrans) return;

    if (mode === 'replace') {
      demoText.classList.add('demo-para-text-replace');
      demoTrans.style.marginTop = '0';
      demoTrans.style.color = 'var(--text-primary)';
      demoTrans.style.fontSize = '15px';
      demoTrans.style.fontWeight = '500';
      demoTrans.style.position = 'absolute';
      demoTrans.style.top = '0';
      demoTrans.style.left = '0';
      demoTrans.style.width = '100%';
    } else {
      demoText.classList.remove('demo-para-text-replace');
      demoTrans.style.marginTop = '6px';
      demoTrans.style.color = '#888';
      demoTrans.style.fontSize = '14.5px';
      demoTrans.style.fontWeight = 'normal';
      demoTrans.style.position = 'static';
      demoTrans.style.top = 'auto';
      demoTrans.style.left = 'auto';
      demoTrans.style.width = 'auto';
    }

    if (demoParaDemo && document.getElementById('paragraphTransKey').value !== 'off') {
      const animElements = demoParaDemo.querySelectorAll('.demo-para-cursor, .demo-para-translated, .demo-para-key, .demo-para-mouse, .demo-para-mouse-click, .demo-para-text-replace');
      animElements.forEach(el => el.style.animation = 'none');
      void demoParaDemo.offsetWidth; // trigger reflow
      animElements.forEach(el => el.style.animation = '');
    }
  }

  // 監聽懸浮窗樣式切換
  const compactDemo = document.getElementById('compactDemo');
  const rubyDemo = document.getElementById('rubyDemo');
  const themeSection = document.getElementById('themeSection');
  const highlightStyleSection = document.getElementById('highlightStyleSection');
  const rubyHoverStyleSection = document.getElementById('rubyHoverStyleSection');
  function updateCompactDemoVisibility() {
    const isCompact = popupDisplayStyleSelect.value === 'compact';
    const isRuby = popupDisplayStyleSelect.value === 'ruby';
    const isFull = popupDisplayStyleSelect.value === 'full';
    
    if (compactDemo) compactDemo.style.display = isCompact ? 'flex' : 'none';
    if (rubyDemo) rubyDemo.style.display = isRuby ? 'flex' : 'none';
    if (themeSection) themeSection.style.display = (isFull || isCompact) ? 'block' : 'none';
    const popupThemeModeWrapper = document.getElementById('popupThemeModeWrapper');
    if (popupThemeModeWrapper) popupThemeModeWrapper.style.display = isFull ? '' : 'none';
    const themeFullDesc = document.getElementById('themeFullDesc');
    if (themeFullDesc) themeFullDesc.style.display = isFull ? '' : 'none';
    const themeCompactDesc = document.getElementById('themeCompactDesc');
    if (themeCompactDesc) themeCompactDesc.style.display = isCompact ? '' : 'none';
    const fullPopupPreviewGroup = document.getElementById('fullPopupPreviewGroup');
    if (fullPopupPreviewGroup) fullPopupPreviewGroup.style.display = isFull ? 'block' : 'none';
    const subwordsFlyoutSettingGroup = document.getElementById('subwordsFlyoutSettingGroup');
    if (subwordsFlyoutSettingGroup) subwordsFlyoutSettingGroup.style.display = isFull ? 'flex' : 'none';
    if (isFull) requestAnimationFrame(() => alignPreviewArrow());
    if (highlightStyleSection) highlightStyleSection.style.display = isRuby ? 'none' : 'flex';
    if (rubyHoverStyleSection) rubyHoverStyleSection.style.display = isRuby ? 'flex' : 'none';
    
    const hoverModifierContainer = document.getElementById('hoverModifierContainer');
    if (hoverModifierContainer) {
      hoverModifierContainer.style.display = isFull ? 'flex' : 'none';
    }
    const compactExpandKeyContainer = document.getElementById('compactExpandKeyContainer');
    if (compactExpandKeyContainer) {
      compactExpandKeyContainer.style.display = (isCompact || isRuby) ? 'flex' : 'none';
    }
    
    const compactSettingsContainer = document.getElementById('compactSettingsContainer');
    if (compactSettingsContainer) {
      compactSettingsContainer.style.display = (isCompact || isRuby) ? 'flex' : 'none';
      const expandBtnLabel = document.getElementById('compactExpandBtnToggle')?.parentElement;
      if (expandBtnLabel) {
        expandBtnLabel.style.display = isCompact ? 'inline-flex' : 'none';
      }
      const rubyRtBgLabel = document.getElementById('rubyRtBgLabel');
      if (rubyRtBgLabel) {
        rubyRtBgLabel.style.display = isRuby ? 'inline-flex' : 'none';
      }
    }
  }
  updateCompactDemoVisibility(); // 初始化

  popupDisplayStyleSelect.addEventListener('change', () => {
    const style = popupDisplayStyleSelect.value;
    chrome.storage.sync.set({ popupDisplayStyle: style });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'popupDisplayStyle', value: style });
    updateCompactDemoVisibility();
    notifyContentScripts({ action: 'changePopupDisplayStyle', style });
  });

  // Ruby 懸停樣式選擇器
  const rubyHoverStylePicker = document.getElementById('rubyHoverStylePicker');
  const rubyHoverRadios = rubyHoverStylePicker ? rubyHoverStylePicker.querySelectorAll('input[name="rubyHoverStyle"]') : [];

  // 內嵌注音 Demo 樣式同步（顏色由 options.html 的 --ink-ruby-* 隨淺/深主題原子切換）
  function updateRubyDemoStyle(style) {
    const rubyDemoEl = document.getElementById('rubyDemo');
    if (!rubyDemoEl) return;
    rubyDemoEl.dataset.style = style || 'ruby-red';
  }

  // 初始化 rubyHoverStyle
  chrome.storage.sync.get(['rubyHoverStyle'], (result) => {
    const savedRubyStyle = result.rubyHoverStyle || 'ruby-red';
    rubyHoverRadios.forEach(radio => {
      if (radio.value === savedRubyStyle) radio.checked = true;
    });
    updateRubyDemoStyle(savedRubyStyle);
  });

  rubyHoverRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      const style = radio.value;
      chrome.storage.sync.set({ rubyHoverStyle: style });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'rubyHoverStyle', value: style });
      updateRubyDemoStyle(style);
      notifyContentScripts({ action: 'changeHighlightStyle', style });
    });
  });

  // 展開按鈕開關
  const compactExpandBtnToggle = document.getElementById('compactExpandBtnToggle');
  const demoCompactExpandBtn = document.getElementById('demoCompactExpandBtn');
  if (compactExpandBtnToggle) {
    compactExpandBtnToggle.addEventListener('change', () => {
      const enabled = compactExpandBtnToggle.checked;
      chrome.storage.sync.set({ compactExpandBtn: enabled });
      if (demoCompactExpandBtn) {
        demoCompactExpandBtn.style.display = enabled ? 'inline-flex' : 'none';
      }
      GoogleAnalytics.fireEvent('change_setting', { setting: 'compactExpandBtn', value: enabled });
      notifyContentScripts({ action: 'changeCompactExpandBtn', enabled });
    });
  }

  // 詞頭子詞面板開關
  const enableSubwordsFlyoutToggle = document.getElementById('enableSubwordsFlyoutToggle');
  function updatePreviewSubwordsHint() {
    const hint = document.getElementById('previewSubwordsHint');
    const wordSec = document.getElementById('previewWordSection');
    const flyout = document.getElementById('previewSubwordsFlyout');
    const wrapper = document.querySelector('.theme-preview-wrapper');
    const enabled = enableSubwordsFlyoutToggle ? enableSubwordsFlyoutToggle.checked : true;
    if (hint) hint.style.display = enabled ? 'inline' : 'none';
    if (wordSec) {
      if (enabled) wordSec.classList.add('has-subwords');
      else wordSec.classList.remove('has-subwords');
    }
    if (flyout) {
      flyout.style.display = enabled ? 'block' : 'none';
    }
    // 示範句與書布色樣固定靠左、不隨開關移動；只有懸浮窗預覽本身右移，給左側子詞面板留位
    if (wrapper) wrapper.style.paddingLeft = '0px';
    // 示範句與懸浮窗一起右移（它們是同一個「網頁 + 懸浮窗」示意），色樣列固定不動；實際 margin-left 與欄寬統一由 CSS --preview-flyout-offset 驅動
    const previewGroup = document.getElementById('fullPopupPreviewGroup');
    const previewBox = document.getElementById('cantonese-popup-dict');
    const sentenceRow = document.getElementById('previewSentenceRow');
    const offset = enabled ? 68 : 0;
    if (previewGroup) {
      previewGroup.style.setProperty('--preview-flyout-offset', `${offset}px`);
    }
    if (previewBox) {
      const centerCollapsed =
        previewGroup &&
        previewGroup.getAttribute('data-align') === 'center' &&
        !previewBox.classList.contains('expanded-mode');
      const marginVal = centerCollapsed
        ? `calc(${offset}px + (var(--preview-stage-w) - (var(--preview-pane-w) + 2px)) / 2)`
        : `${offset}px`;
      previewBox.style.setProperty('margin-left', marginVal, 'important');
    }
    if (sentenceRow) {
      sentenceRow.style.marginLeft = `${offset}px`;
      sentenceRow.style.width = `calc(100% - ${offset}px)`;
      sentenceRow.style.maxWidth = `calc(640px - ${offset}px)`;
    }
    alignPreviewArrow();
  }

  if (enableSubwordsFlyoutToggle) {
    enableSubwordsFlyoutToggle.addEventListener('change', () => {
      const enabled = enableSubwordsFlyoutToggle.checked;
      chrome.storage.sync.set({ enableSubwordsFlyout: enabled });
      updatePreviewSubwordsHint();
      GoogleAnalytics.fireEvent('change_setting', { setting: 'enableSubwordsFlyout', value: enabled });
      notifyContentScripts({ action: 'changeEnableSubwordsFlyout', enabled });
    });
  }

  // 高亮樣式選擇器
  const highlightStylePicker = document.getElementById('highlightStylePicker');
  const highlightRadios = highlightStylePicker ? highlightStylePicker.querySelectorAll('input[name="highlightStyle"]') : [];

  // 更新 Demo 高亮樣式（與真實網頁 ::highlight 1:1 一致：半透明色塊、color: inherit、平直虛線底線、貼合虛線字框）
  function updateDemoHighlightStyle(style) {
    previewHighlightStyle = style || 'yellow';
    const compactDemoEl = document.getElementById('compactDemo');
    if (compactDemoEl) {
      compactDemoEl.dataset.hlStyle = previewHighlightStyle;
    }
    const previewHL = document.querySelector('.preview-hl-word');
    if (!previewHL) return;

    const washes = {
      blue: 'rgba(96, 165, 250, 0.35)',
      red: 'rgba(248, 113, 113, 0.35)',
      pink: 'rgba(248, 113, 113, 0.35)',
      green: 'rgba(74, 222, 128, 0.35)',
      gray: 'rgba(156, 163, 175, 0.30)',
    };

    previewHL.style.background = '';
    previewHL.style.outline = '';
    previewHL.style.outlineOffset = '';
    previewHL.style.borderBottom = '';
    previewHL.style.border = '';
    previewHL.style.borderRadius = '2px';
    previewHL.style.color = 'inherit';
    previewHL.style.textDecoration = '';
    previewHL.style.textDecorationThickness = '';
    previewHL.style.textUnderlineOffset = '';

    if (previewHighlightStyle === 'yellow') {
      applyPreviewHighlight();
    } else if (washes[previewHighlightStyle]) {
      previewHL.style.background = washes[previewHighlightStyle];
    } else if (previewHighlightStyle === 'underline-dashed' || previewHighlightStyle === 'underline') {
      previewHL.style.background = 'transparent';
      previewHL.style.textDecoration = 'underline dashed #888';
      previewHL.style.textUnderlineOffset = '3px';
      previewHL.style.textDecorationThickness = '1.5px';
    } else if (previewHighlightStyle === 'border-dashed') {
      previewHL.style.background = 'transparent';
      previewHL.style.outline = '1.5px dashed #888';
      previewHL.style.outlineOffset = '2px';
      previewHL.style.borderRadius = '3px';
    }
  }

  highlightRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      const style = radio.value;
      chrome.storage.sync.set({ highlightStyle: style });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'highlightStyle', value: style });
      updateDemoHighlightStyle(style);
      notifyContentScripts({ action: 'changeHighlightStyle', style });
    });
  });

  /** 紙面明暗下拉的值：固定模式顯示為 light / dark，其餘為模式本身 */
  function appearanceValue(state) {
    return state.popupThemeMode === 'manual' ? state.popupSurface : state.popupThemeMode;
  }

  // 刷新主題配置面板 UI 與預覽
  function updateThemeSettingsUI() {
    if (popupThemeModeSelect) {
      popupThemeModeSelect.value = appearanceValue(themeState);
      popupThemeModeSelect.dispatchEvent(new Event('updateUI'));
    }
    syncEditionPicker();
    updateThemePreview();
  }

  // 紙面明暗：淺 / 深 = 固定模式 + popupSurface；其餘 = 跟隨模式
  if (popupThemeModeSelect) {
    popupThemeModeSelect.addEventListener('change', () => {
      const v = popupThemeModeSelect.value;
      const patch = (v === 'light' || v === 'dark')
        ? { popupThemeMode: 'manual', popupSurface: v }
        : { popupThemeMode: v };
      themeState = { ...themeState, ...patch };
      chrome.storage.sync.set({ ...patch, popupThemeVersion: THEME_VERSION });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'popupAppearance', value: v });
      updateThemeSettingsUI();
      notifyContentScripts({ action: 'changePopupThemeMode', mode: themeState.popupThemeMode, surface: themeState.popupSurface });
    });
  }

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', () => updateThemePreview());
  }

  // 監聽中文字體下拉選單
  zhFontSelect.addEventListener('change', () => {
    if (zhFontSelect.value === 'custom') {
      if (customZhFontDrawer) customZhFontDrawer.style.display = 'flex';
      customZhFontInput.value = '';
      syncCustomFontDrawer('zh');
      customZhFontInput.focus();
    } else {
      if (customZhFontDrawer) customZhFontDrawer.style.display = 'none';
      customZhFontInput.value = '';
      const font = zhFontSelect.value;
      currentSavedFonts.zh = font;
      chrome.storage.sync.set({ customZhFont: font });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'customZhFont', value: font || 'default' });
      updatePreviewFont('zh', font);
      notifyContentScripts({ action: 'changeCustomFont', customZhFont: font });
    }
  });

  // 監聽中文字體自定義輸入與清除
  const applyCustomZhInput = () => {
    if (zhFontSelect.value === 'custom') {
      const cssFont = syncCustomFontDrawer('zh');
      currentSavedFonts.zh = cssFont;
      chrome.storage.sync.set({ customZhFont: cssFont });
      updatePreviewFont('zh', cssFont);
      notifyContentScripts({ action: 'changeCustomFont', customZhFont: cssFont });
    }
  };
  customZhFontInput.addEventListener('input', applyCustomZhInput);
  if (customZhFontClear) {
    customZhFontClear.addEventListener('click', () => {
      customZhFontInput.value = '';
      applyCustomZhInput();
      customZhFontInput.focus();
    });
  }

  // 監聽拼音字體下拉選單
  enFontSelect.addEventListener('change', () => {
    if (enFontSelect.value === 'custom') {
      if (customEnFontDrawer) customEnFontDrawer.style.display = 'flex';
      customEnFontInput.value = '';
      syncCustomFontDrawer('en');
      customEnFontInput.focus();
    } else {
      if (customEnFontDrawer) customEnFontDrawer.style.display = 'none';
      customEnFontInput.value = '';
      const font = enFontSelect.value;
      currentSavedFonts.en = font;
      chrome.storage.sync.set({ customEnFont: font });
      GoogleAnalytics.fireEvent('change_setting', { setting: 'customEnFont', value: font || 'default' });
      updatePreviewFont('en', font);
      notifyContentScripts({ action: 'changeCustomFont', customEnFont: font });
    }
  });

  // 監聽拼音字體自定義輸入與清除
  const applyCustomEnInput = () => {
    if (enFontSelect.value === 'custom') {
      const cssFont = syncCustomFontDrawer('en');
      currentSavedFonts.en = cssFont;
      chrome.storage.sync.set({ customEnFont: cssFont });
      updatePreviewFont('en', cssFont);
      notifyContentScripts({ action: 'changeCustomFont', customEnFont: cssFont });
    }
  };
  customEnFontInput.addEventListener('input', applyCustomEnInput);
  if (customEnFontClear) {
    customEnFontClear.addEventListener('click', () => {
      customEnFontInput.value = '';
      applyCustomEnInput();
      customEnFontInput.focus();
    });
  }

  // 監聽 TTS 開關
  ttsEnabledToggle.addEventListener('change', () => {
    const ttsEnabled = ttsEnabledToggle.checked;
    chrome.storage.sync.set({ ttsEnabled });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'ttsEnabled', value: String(ttsEnabled) });
    notifyContentScripts({ action: 'changeTtsEnabled', ttsEnabled });
  });

  // 監聽 TTS 引擎切換
  ttsEngineSelect.addEventListener('change', () => {
    const engine = ttsEngineSelect.value;
    chrome.storage.sync.set({ ttsEngine: engine });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'ttsEngine', value: engine });
    updateEngineUI(engine);
    notifyContentScripts({ action: 'changeTtsEngine', ttsEngine: engine });
  });

  // 監聽 Edge TTS URL 變更
  edgeTtsUrlInput.addEventListener('change', () => {
    const url = edgeTtsUrlInput.value.trim();
    // 本機語音伺服器：按需請求 localhost 主機權限（見 local-server-permission.js）
    requestLocalServerAccess(url);
    chrome.storage.sync.set({ edgeTtsUrl: url });
    notifyContentScripts({ action: 'changeEdgeTtsUrl', edgeTtsUrl: url });
  });

  // 監聽 Edge TTS 模式切換
  edgeTtsModeSelect.addEventListener('change', () => {
    const mode = edgeTtsModeSelect.value;
    chrome.storage.sync.set({ edgeTtsMode: mode });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'edgeTtsMode', value: mode });
    updateEdgeModeUI(mode);
    notifyContentScripts({ action: 'changeEdgeTtsMode', edgeTtsMode: mode });
  });

  // 監聽 Azure TTS 設定變更
  azureTtsKeyInput.addEventListener('change', () => {
    const key = azureTtsKeyInput.value.trim();
    chrome.storage.local.set({ azureTtsKey: key });
    notifyContentScripts({ action: 'changeAzureTtsKey', azureTtsKey: key });
  });

  azureTtsRegionInput.addEventListener('change', () => {
    const region = azureTtsRegionInput.value.trim();
    chrome.storage.sync.set({ azureTtsRegion: region });
    notifyContentScripts({ action: 'changeAzureTtsRegion', azureTtsRegion: region });
  });

  // 監聽 Azure TTS 音色切換
  azureTtsVoiceSelect.addEventListener('change', () => {
    const voice = azureTtsVoiceSelect.value;
    chrome.storage.sync.set({ azureTtsVoice: voice });
    notifyContentScripts({ action: 'changeAzureTtsVoice', azureTtsVoice: voice });
  });

  // 監聽語速調整
  ttsRateSlider.addEventListener('input', () => {
    const rate = parseFloat(ttsRateSlider.value);
    ttsRateValue.textContent = rate + 'x';
    chrome.storage.sync.set({ ttsRate: rate });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'ttsRate', value: String(rate) });
    notifyContentScripts({ action: 'changeTtsRate', ttsRate: rate });
  });

  // 匿名使用統計開關（預設開啟）
  const analyticsEnabledToggle = document.getElementById('analyticsEnabled');
  if (analyticsEnabledToggle) {
    chrome.storage.sync.get(['analyticsEnabled'], (res) => {
      analyticsEnabledToggle.checked = res?.analyticsEnabled !== false;
    });
    analyticsEnabledToggle.addEventListener('change', () => {
      const enabled = analyticsEnabledToggle.checked;
      if (!enabled) {
        GoogleAnalytics.fireEvent('change_setting', { setting: 'analyticsEnabled', value: 'false' });
        chrome.storage.sync.set({ analyticsEnabled: false });
      } else {
        chrome.storage.sync.set({ analyticsEnabled: true });
        GoogleAnalytics.fireEvent('change_setting', { setting: 'analyticsEnabled', value: 'true' });
      }
    });
  }

  // === AI 翻譯設定 ===

  // AI 開關
  aiEnabledToggle.addEventListener('change', () => {
    const aiEnabled = aiEnabledToggle.checked;
    chrome.storage.local.set({ aiEnabled });
    GoogleAnalytics.fireEvent('change_setting', { setting: 'aiEnabled', value: String(aiEnabled) });
    aiSettings.style.display = aiEnabled ? 'block' : 'none';
    syncSettingToCloud('translate_engine', aiEnabled ? 'ai' : 'google');
    notifyContentScripts({ action: 'changeAiEnabled', aiEnabled });
  });

  // AI Base URL 變更
  aiBaseUrlInput.addEventListener('change', () => {
    const url = aiBaseUrlInput.value.trim();
    // 本機 AI 伺服器（如 Ollama）：按需請求 localhost 主機權限（見 local-server-permission.js）
    requestLocalServerAccess(url);
    chrome.storage.local.set({ aiBaseUrl: url });
    syncSettingToCloud('translate_ai_base_url', url);
    notifyContentScripts({ action: 'changeAiBaseUrl', aiBaseUrl: url });
  });

  // AI API Key 變更
  aiApiKeyInput.addEventListener('change', () => {
    const key = aiApiKeyInput.value.trim();
    // 只存本機：API Key 不同步到雲端
    chrome.storage.local.set({ aiApiKey: key });
    notifyContentScripts({ action: 'changeAiApiKey', aiApiKey: key });
  });

  // Toggle API Key Visibility
  const toggleApiKeyBtn = document.getElementById('toggleApiKeyBtn');
  const eyeIconShow = document.getElementById('eyeIconShow');
  const eyeIconHide = document.getElementById('eyeIconHide');
  if (toggleApiKeyBtn && eyeIconShow && eyeIconHide) {
    toggleApiKeyBtn.addEventListener('click', () => {
      if (aiApiKeyInput.type === 'password') {
        aiApiKeyInput.type = 'text';
        eyeIconShow.style.display = 'none';
        eyeIconHide.style.display = 'block';
      } else {
        aiApiKeyInput.type = 'password';
        eyeIconShow.style.display = 'block';
        eyeIconHide.style.display = 'none';
      }
    });
  }

  // AI 模型變更
  aiModelInput.addEventListener('change', () => {
    const model = aiModelInput.value.trim();
    chrome.storage.local.set({ aiModel: model });
    syncSettingToCloud('translate_ai_model', model);
    notifyContentScripts({ action: 'changeAiModel', aiModel: model });
  });



  // AI 提示詞變更
  if (aiPromptInput) {
    aiPromptInput.addEventListener('change', () => {
      const prompt = aiPromptInput.value.trim();
      chrome.storage.local.set({ aiPrompt: prompt });
      syncSettingToCloud('translate_ai_prompt', prompt);
      notifyContentScripts({ action: 'changeAiPrompt', aiPrompt: prompt });
    });
  }

  // 測試 AI 連接
  testAiBtn.addEventListener('click', async () => {
    const baseUrl = aiBaseUrlInput.value.trim();
    // 點擊是可靠的使用者手勢：change 時若未能請求到本機權限，在這裡補請求
    const localAccess = requestLocalServerAccess(baseUrl);
    const apiKey = aiApiKeyInput.value.trim();
    const model = aiModelInput.value.trim();

    if (!baseUrl || !apiKey || !model) {
      alert('請先填寫 API Base URL、API Key 和模型名稱');
      return;
    }

    testAiBtn.disabled = true;
    testAiBtn.textContent = t('optTestingAI');
    await localAccess;

    try {
      const effectiveAiLang = getEffectiveAiExplainLang();
      const targetLang = getTargetLangDisplayName(effectiveAiLang);
      
      let promptTemplate = aiPromptInput ? aiPromptInput.value.trim() : '';
      if (!promptTemplate) {
        promptTemplate = t('optAIDefaultPrompt');
      }

      const sampleWord = "廣東話";
      const sampleSentence = "我哋平時講嘅廣東話，真係好得意。";

      const testPrompt = promptTemplate
        .replace(/{targetLang}/g, targetLang)
        .replace(/\${targetLang}/g, targetLang)
        .replace(/{word}/g, sampleWord)
        .replace(/\${word}/g, sampleWord)
        .replace(/{sentence}/g, sampleSentence)
        .replace(/\${sentence}/g, sampleSentence);
      
      const url = baseUrl.replace(/\/$/, '') + '/chat/completions';
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model,
          messages: [{ role: 'user', content: testPrompt }],
          max_tokens: 200
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`API 錯誤 (${response.status}): ${errText.substring(0, 100)}`);
      }

      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || t('optNoReply');
      
      const lang = document.getElementById('langToggle') ? document.getElementById('langToggle').value : 'zh-HK';
      const successTitle = {
        'zh-HK': '連接成功！',
        yue: '連線成功！',
        'zh-CN': '连接成功！',
        'en': 'Connection Successful!',
        'ja': '接続成功！',
        'ko': '연결 성공!'
      };
      const labels = {
        'zh-HK': { word: '測試字詞', sentence: '測試句子', reply: '模型回覆' },
        yue: { word: '測試字詞', sentence: '測試句子', reply: '模型回覆' },
        'zh-CN': { word: '测试字词', sentence: '测试句子', reply: '模型回复' },
        'en': { word: 'Test Word', sentence: 'Test Sentence', reply: 'Model Reply' },
        'ja': { word: 'テスト単語', sentence: 'テスト文', reply: 'モデルの返答' },
        'ko': { word: '테스트 단어', sentence: '테스트 문장', reply: '모델 응답' }
      };
      const title = successTitle[lang] || successTitle['zh-HK'];
      const label = labels[lang] || labels['zh-HK'];

      alert(`✅ ${title}\n\n${label.word}："${sampleWord}"\n${label.sentence}："${sampleSentence}"\n\n${label.reply}：\n${reply}`);
    } catch (error) {
      alert(`${t('optFail')}${error.message}`);
    }

    testAiBtn.disabled = false;
    testAiBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="currentColor"/>
      </svg>
      ${t('optTestAI')}
    `;
  });

  // 測試 TTS 按鈕
  testTtsBtn.addEventListener('click', async () => {
    const engine = ttsEngineSelect.value;
    const rate = parseFloat(ttsRateSlider.value);
    const testText = '你好，歡迎使用粵語詞典';
    
    testTtsBtn.disabled = true;
    testTtsBtn.textContent = t('optPlaying');
    
    try {
      if (engine === 'webSpeech') {
        await speakWithWebSpeech(testText, rate);
      } else if (engine === 'chromeTts') {
        await speakWithChromeTts(testText, rate);
      } else if (engine === 'edgeTts') {
        await speakWithEdgeTts(testText, rate);
      } else if (engine === 'googleTts') {
        await speakWithGoogleTts(testText, rate);
      } else if (engine === 'azureTts') {
        const voice = azureTtsVoiceSelect.value;
        await speakWithAzureTts(testText, rate, voice);
      }
    } catch (error) {
      console.error('TTS error:', error);
      alert('語音播放失敗: ' + error.message);
    }
    
    resetTestButton();
  });

  // Web Speech API
  function speakWithWebSpeech(text, rate) {
    return new Promise((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-HK';
      utterance.rate = rate;
      
      const voices = speechSynthesis.getVoices();
      const cantoneseVoice = voices.find(v => 
        v.lang === 'zh-HK' || v.lang.startsWith('zh-HK')
      );
      if (cantoneseVoice) {
        utterance.voice = cantoneseVoice;
      }
      
      utterance.onend = resolve;
      utterance.onerror = (e) => reject(new Error(e.error));
      
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
    });
  }

  // Chrome TTS API
  function speakWithChromeTts(text, rate) {
    return new Promise((resolve, reject) => {
      chrome.tts.speak(text, {
        lang: 'zh-HK',
        rate: rate,
        onEvent: (event) => {
          if (event.type === 'end') resolve();
          if (event.type === 'error') reject(new Error(event.errorMessage));
        }
      });
    });
  }

  // Google TTS (via Google Translate Cantonese API)
  async function speakWithGoogleTts(text, rate) {
    const encoded = encodeURIComponent(text.slice(0, 200));
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=gtx&tl=yue&q=${encoded}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Google TTS 錯誤: ${response.status}`);
    }
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    if (rate && rate !== 1.0) {
      audio.playbackRate = rate;
    }
    return new Promise((resolve, reject) => {
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        resolve();
      };
      audio.onerror = () => reject(new Error('音頻播放失敗'));
      audio.play().catch(reject);
    });
  }

  // Edge TTS：預設經 jyut.hk/api/tts，自訂伺服器用 OpenAI 相容接口（見 edge-tts-client.js）
  async function speakWithEdgeTts(text, rate) {
    const edgeMode = edgeTtsModeSelect.value;
    const baseUrl = edgeMode === 'custom' ? edgeTtsUrlInput.value.trim() : globalThis.JyutEdgeTts.DEFAULT_URL;
    if (!baseUrl) {
      throw new Error('請先設定 Edge TTS 伺服器地址');
    }
    await requestLocalServerAccess(baseUrl);

    const audioBlob = await globalThis.JyutEdgeTts.fetchAudio({ text, baseUrl, rate });
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    
    return new Promise((resolve, reject) => {
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        resolve();
      };
      audio.onerror = () => reject(new Error('音頻播放失敗'));
      audio.play();
    });
  }

  // Azure Speech TTS (official Microsoft API)
  async function speakWithAzureTts(text, rate, voice) {
    const apiKey = azureTtsKeyInput.value.trim();
    const region = azureTtsRegionInput.value.trim();
    if (!apiKey || !region) {
      throw new Error('請先設定 Azure Speech API 金鑰和區域');
    }
    
    voice = voice || 'zh-HK-HiuMaanNeural';
    const ratePercent = Math.round((rate - 1) * 100);
    const rateStr = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;
    
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-HK'>
      <voice name='${voice}'>
        <prosody rate='${rateStr}'>${text}</prosody>
      </voice>
    </speak>`;
    
    const response = await fetch(
      `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': apiKey,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3'
        },
        body: ssml
      }
    );
    
    if (!response.ok) {
      throw new Error(`Azure TTS 錯誤: ${response.status}`);
    }
    
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    
    return new Promise((resolve, reject) => {
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        resolve();
      };
      audio.onerror = () => reject(new Error('音頻播放失敗'));
      audio.play();
    });
  }

  // 重置測試按鈕
  function resetTestButton() {
    testTtsBtn.disabled = false;
    testTtsBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M3 9V15H7L12 20V4L7 9H3ZM16.5 12C16.5 10.23 15.48 8.71 14 7.97V16.02C15.48 15.29 16.5 13.77 16.5 12ZM14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z" fill="currentColor"/>
      </svg>
      ${t('optTestTTS')}
    `;
  }

  // 重置 AI 測試按鈕
  function resetAiTestButton() {
    testAiBtn.disabled = false;
    testAiBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="currentColor"/>
      </svg>
      ${t('optTestAI')}
    `;
  }

  // 通知所有 content scripts
  function notifyContentScripts(message) {
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, message).catch(() => {});
      });
    });
  }

  // === 意見與反饋表單處理 ===
  const feedbackForm = document.getElementById('feedbackForm');
  const submitFeedbackBtn = document.getElementById('submitFeedbackBtn');
  const feedbackResult = document.getElementById('feedbackResult');
  const feedbackAttachBtn = document.getElementById('feedbackAttachBtn');
  const feedbackAttachmentInput = document.getElementById('feedbackAttachmentInput');
  const feedbackMessageInput = document.getElementById('feedbackMessageInput') || document.querySelector('textarea[name="message"]');
  const feedbackAttachmentPreview = document.getElementById('feedbackAttachmentPreview');
  const attachmentError = document.getElementById('attachmentError');
  const imageLightboxModal = document.getElementById('imageLightboxModal');
  const imageLightboxImg = document.getElementById('imageLightboxImg');
  const imageLightboxCaption = document.getElementById('imageLightboxCaption');
  const imageLightboxCloseBtn = document.getElementById('imageLightboxCloseBtn');
  const imageLightboxBackdrop = document.querySelector('.image-lightbox-backdrop');

  const MAX_SCREENSHOTS = 3;
  const MAX_SINGLE_SIZE = 3 * 1024 * 1024; // 3MB
  const MAX_TOTAL_SIZE = 4.5 * 1024 * 1024; // 4.5MB

  let attachedScreenshotFiles = []; // Array of File objects

  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function setAttachmentError(msg) {
    if (attachmentError) {
      if (msg) {
        attachmentError.textContent = msg;
        attachmentError.style.display = 'block';
      } else {
        attachmentError.style.display = 'none';
      }
    }
  }

  function openLightbox(file) {
    if (!imageLightboxModal || !imageLightboxImg || !file) return;
    const url = URL.createObjectURL(file);
    imageLightboxImg.src = url;
    if (imageLightboxCaption) {
      imageLightboxCaption.textContent = `${file.name || 'screenshot.png'} (${formatFileSize(file.size)})`;
    }
    imageLightboxModal.style.display = 'flex';
    requestAnimationFrame(() => {
      imageLightboxModal.classList.add('active');
    });
  }

  function closeLightbox() {
    if (!imageLightboxModal) return;
    imageLightboxModal.classList.remove('active');
    setTimeout(() => {
      imageLightboxModal.style.display = 'none';
      if (imageLightboxImg) imageLightboxImg.src = '';
    }, 250);
  }

  if (imageLightboxCloseBtn) imageLightboxCloseBtn.addEventListener('click', closeLightbox);
  if (imageLightboxBackdrop) imageLightboxBackdrop.addEventListener('click', closeLightbox);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && imageLightboxModal && imageLightboxModal.classList.contains('active')) {
      closeLightbox();
    }
  });

  function updateAttachBtnState() {
    if (!feedbackAttachBtn) return;
    const count = attachedScreenshotFiles.length;
    const btnSpan = feedbackAttachBtn.querySelector('span');
    const baseText = t('optAddScreenshot') || '附帶截圖';
    if (btnSpan) {
      btnSpan.textContent = count > 0 ? `${baseText} (${count}/${MAX_SCREENSHOTS})` : baseText;
    }
    if (count >= MAX_SCREENSHOTS) {
      feedbackAttachBtn.style.opacity = '0.6';
      feedbackAttachBtn.style.cursor = 'not-allowed';
      feedbackAttachBtn.title = t('optMaxImagesLimit') || '最多只能附帶 3 張截圖';
    } else {
      feedbackAttachBtn.style.opacity = '1';
      feedbackAttachBtn.style.cursor = 'pointer';
      feedbackAttachBtn.removeAttribute('title');
    }
  }

  function renderAttachmentPreviews() {
    if (!feedbackAttachmentPreview) return;
    updateAttachBtnState();

    if (attachedScreenshotFiles.length === 0) {
      feedbackAttachmentPreview.innerHTML = '';
      feedbackAttachmentPreview.style.display = 'none';
      return;
    }

    let html = '';
    attachedScreenshotFiles.forEach((file, index) => {
      const objectUrl = URL.createObjectURL(file);
      html += `
        <div class="attachment-item-card" data-index="${index}">
          <div class="attachment-thumb-wrap zoom-preview-trigger" data-index="${index}" title="${t('optZoomPreview') || '點擊放大預覽'}">
            <img src="${objectUrl}" alt="Screenshot ${index + 1}" />
            <div class="zoom-icon-hint">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="11" y1="8" x2="11" y2="14"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
            </div>
          </div>
          <div class="zoom-preview-trigger" data-index="${index}" style="flex: 1; min-width: 0; display: flex; flex-direction: column; overflow: hidden; cursor: zoom-in;" title="${t('optZoomPreview') || '點擊放大預覽'}">
            <span style="font-size: 12.5px; font-weight: 500; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${file.name || 'screenshot_' + (index + 1) + '.png'}</span>
            <span style="font-size: 11px; color: var(--text-muted); line-height: 1.2; margin-top: 2px;">${formatFileSize(file.size)}</span>
          </div>
          <button type="button" class="remove-single-attachment-btn" data-index="${index}" title="${t('optRemoveAttachment') || '移除截圖'}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 2px 4px; font-size: 14px; line-height: 1; border-radius: 4px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: color 0.2s;" onmouseover="this.style.color='var(--primary)'" onmouseout="this.style.color='var(--text-muted)'">✕</button>
        </div>
      `;
    });

    feedbackAttachmentPreview.innerHTML = html;
    feedbackAttachmentPreview.style.display = 'grid';

    // 綁定點擊放大預覽事件
    feedbackAttachmentPreview.querySelectorAll('.zoom-preview-trigger').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(el.dataset.index, 10);
        if (!isNaN(idx) && idx >= 0 && idx < attachedScreenshotFiles.length) {
          openLightbox(attachedScreenshotFiles[idx]);
        }
      });
    });

    // 綁定每個獨立卡片的刪除事件
    feedbackAttachmentPreview.querySelectorAll('.remove-single-attachment-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (!isNaN(idx) && idx >= 0 && idx < attachedScreenshotFiles.length) {
          attachedScreenshotFiles.splice(idx, 1);
          setAttachmentError('');
          renderAttachmentPreviews();
        }
      });
    });
  }

  function handleAttachmentFiles(fileList) {
    setAttachmentError('');
    if (!fileList || fileList.length === 0) return;

    const validTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const filesToAdd = Array.from(fileList);

    for (const file of filesToAdd) {
      if (attachedScreenshotFiles.length >= MAX_SCREENSHOTS) {
        setAttachmentError(t('optMaxImagesLimit') || '最多只能附帶 3 張截圖');
        break;
      }

      if (!validTypes.includes(file.type)) {
        setAttachmentError(t('optOnlyImageAllowed') || '僅支援上傳 PNG、JPG、WEBP 格式的圖片');
        continue;
      }

      if (file.size > MAX_SINGLE_SIZE) {
        setAttachmentError(t('optSingleImageTooLarge') || '單張圖片不能超過 3MB');
        continue;
      }

      const currentTotal = attachedScreenshotFiles.reduce((acc, f) => acc + f.size, 0);
      if (currentTotal + file.size > MAX_TOTAL_SIZE) {
        setAttachmentError(t('optTotalImagesTooLarge') || '所有圖片總和不能超過 4.5MB');
        break;
      }

      attachedScreenshotFiles.push(file);
    }

    renderAttachmentPreviews();
  }

  function clearAllAttachments() {
    attachedScreenshotFiles = [];
    if (feedbackAttachmentInput) feedbackAttachmentInput.value = '';
    setAttachmentError('');
    renderAttachmentPreviews();
  }

  if (feedbackAttachBtn && feedbackAttachmentInput) {
    feedbackAttachBtn.addEventListener('click', () => {
      if (attachedScreenshotFiles.length >= MAX_SCREENSHOTS) {
        setAttachmentError(t('optMaxImagesLimit') || '最多只能附帶 3 張截圖');
        return;
      }
      feedbackAttachmentInput.click();
    });

    feedbackAttachmentInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleAttachmentFiles(e.target.files);
      }
      feedbackAttachmentInput.value = ''; // 允許重複選取相同檔案
    });
  }

  if (feedbackMessageInput) {
    // 監聽 Cmd/Ctrl + V 剪貼板貼上圖片
    feedbackMessageInput.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const imageFiles = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            imageFiles.push(file);
          }
        }
      }
      if (imageFiles.length > 0) {
        handleAttachmentFiles(imageFiles);
      }
    });

    // 支援拖拽圖片到輸入框
    feedbackMessageInput.addEventListener('dragover', (e) => {
      e.preventDefault();
      feedbackMessageInput.style.borderColor = 'var(--accent, #3b82f6)';
    });
    feedbackMessageInput.addEventListener('dragleave', () => {
      feedbackMessageInput.style.borderColor = '';
    });
    feedbackMessageInput.addEventListener('drop', (e) => {
      e.preventDefault();
      feedbackMessageInput.style.borderColor = '';
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleAttachmentFiles(e.dataTransfer.files);
      }
    });
  }

  let feedbackResultTimer = null;

  if (feedbackForm) {
    feedbackForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      
      const formData = new FormData(feedbackForm);
      if (attachedScreenshotFiles.length > 0) {
        formData.append("attachment", attachedScreenshotFiles[0], attachedScreenshotFiles[0].name || 'screenshot_1.png');
        if (attachedScreenshotFiles[1]) {
          formData.append("attachment_2", attachedScreenshotFiles[1], attachedScreenshotFiles[1].name || 'screenshot_2.png');
        }
        if (attachedScreenshotFiles[2]) {
          formData.append("attachment_3", attachedScreenshotFiles[2], attachedScreenshotFiles[2].name || 'screenshot_3.png');
        }
      }

      const originalHTML = submitFeedbackBtn.innerHTML;
      
      submitFeedbackBtn.innerHTML = `
        <svg class="spin-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" stroke-dasharray="32" stroke-dashoffset="12" />
        </svg>
        <span>${t('optSending') || '發送中...'}</span>
      `;
      submitFeedbackBtn.disabled = true;
      submitFeedbackBtn.style.opacity = '0.75';
      feedbackResult.style.display = 'none';
      if (feedbackResultTimer) clearTimeout(feedbackResultTimer);

      try {
        const response = await fetch("https://jyut.hk/api/feedback", {
          method: "POST",
          body: formData
        });

        const data = await response.json();

        if (response.ok && data.success) {
          feedbackResult.className = 'feedback-result-banner success';
          feedbackResult.innerHTML = `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
            <span>${t('optFeedbackSuccess') || '發送成功！非常感謝您的寶貴反饋！'}</span>
          `;
          feedbackForm.reset();
          clearAllAttachments();
        } else {
          feedbackResult.className = 'feedback-result-banner error';
          feedbackResult.innerHTML = `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="15" y1="9" x2="9" y2="15"></line>
              <line x1="9" y1="9" x2="15" y2="15"></line>
            </svg>
            <span>${(t('optFeedbackFailed') || '發送失敗：') + (data && data.message ? data.message : (t('optFeedbackNetworkError') || '請稍後重試'))}</span>
          `;
        }
      } catch (error) {
        feedbackResult.className = 'feedback-result-banner error';
        feedbackResult.innerHTML = `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          <span>${t('optFeedbackNetworkError') || '網絡連接異常或發生錯誤，請稍後重試。'}</span>
        `;
      } finally {
        feedbackResult.style.display = 'flex';
        submitFeedbackBtn.innerHTML = originalHTML;
        submitFeedbackBtn.disabled = false;
        submitFeedbackBtn.style.opacity = '1';
        
        // 6秒後淡出提示
        feedbackResultTimer = setTimeout(() => {
          feedbackResult.style.display = 'none';
        }, 6000);
      }
    });
  }

  // === Changelog Notice Board Logic ===
  const currentVersion = chrome.runtime.getManifest().version;
  const changelogBoard = document.getElementById('changelogBoard');
  const closeChangelogBtn = document.getElementById('closeChangelogBtn');
  const changelogVersionBadge = document.getElementById('changelogVersionBadge');
  const changelogDockBtn = document.getElementById('changelogDockBtn');
  const changelogDockVersion = document.getElementById('changelogDockVersion');

  const whatsNewVersion = document.getElementById('whatsNewVersion');
  if (whatsNewVersion) whatsNewVersion.textContent = 'v' + currentVersion;
  if (changelogDockVersion) changelogDockVersion.textContent = currentVersion;

  if (changelogBoard && closeChangelogBtn && changelogVersionBadge) {
    changelogVersionBadge.textContent = 'v' + currentVersion;

    const isWideViewport = () => (
      typeof window.innerWidth === 'number' && window.innerWidth > 0
        ? window.innerWidth >= 1420
        : true
    );

    let storageLoaded = false;
    let entryReady = false;
    let wideExpanded = false;
    let wideFromDock = false;
    let narrowPopoverOpen = false;

    const syncChangelogLayout = () => {
      if (!storageLoaded) return;

      if (isWideViewport()) {
        narrowPopoverOpen = false;
        changelogBoard.classList.remove('narrow-popover');
        if (wideExpanded) {
          if (!entryReady) return;
          changelogBoard.classList.toggle('from-dock', wideFromDock);
          changelogBoard.classList.add('show');
          if (changelogDockBtn) {
            changelogDockBtn.classList.remove('show');
            changelogDockBtn.setAttribute('aria-expanded', 'true');
          }
        } else {
          changelogBoard.classList.remove('show', 'from-dock');
          if (changelogDockBtn) {
            changelogDockBtn.classList.add('show');
            changelogDockBtn.setAttribute('aria-expanded', 'false');
          }
        }
      } else {
        entryReady = true;
        if (changelogDockBtn) {
          changelogDockBtn.classList.add('show');
          changelogDockBtn.setAttribute('aria-expanded', narrowPopoverOpen ? 'true' : 'false');
        }
        if (narrowPopoverOpen) {
          changelogBoard.classList.add('narrow-popover', 'from-dock', 'show');
        } else {
          changelogBoard.classList.remove('show', 'from-dock', 'narrow-popover');
        }
      }
    };

    chrome.storage.local.get(['lastSeenVersion'], (result) => {
      storageLoaded = true;
      const lastSeenVersion = result.lastSeenVersion;

      if (lastSeenVersion !== currentVersion) {
        wideExpanded = true;
        if (isWideViewport()) {
          // Show board after a slight delay for smooth entry on wide desktop
          setTimeout(() => {
            entryReady = true;
            syncChangelogLayout();
          }, 300);
        } else {
          entryReady = true;
          syncChangelogLayout();
        }
      } else {
        wideExpanded = false;
        entryReady = true;
        syncChangelogLayout();
      }
    });

    closeChangelogBtn.addEventListener('click', () => {
      // Save the current version to storage so next load starts collapsed as rocket dock
      chrome.storage.local.set({ lastSeenVersion: currentVersion });
      wideExpanded = false;
      wideFromDock = false;
      narrowPopoverOpen = false;
      syncChangelogLayout();
    });

    if (changelogDockBtn) {
      changelogDockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.custom-select-wrapper.open').forEach((w) => w.classList.remove('open'));
        if (isWideViewport()) {
          wideExpanded = true;
          wideFromDock = true;
          entryReady = true;
        } else {
          narrowPopoverOpen = !narrowPopoverOpen;
        }
        syncChangelogLayout();
      });
    }

    window.addEventListener('resize', syncChangelogLayout);
    if (typeof window.matchMedia === 'function') {
      const wideMql = window.matchMedia('(min-width: 1420px)');
      if (wideMql && typeof wideMql.addEventListener === 'function') {
        wideMql.addEventListener('change', syncChangelogLayout);
      }
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && changelogBoard.classList.contains('show')) {
        if (isWideViewport()) {
          wideExpanded = false;
          wideFromDock = false;
        } else {
          narrowPopoverOpen = false;
        }
        syncChangelogLayout();
      }
    });

    document.addEventListener('mousedown', (e) => {
      if (
        !isWideViewport() &&
        narrowPopoverOpen &&
        !changelogBoard.contains(e.target) &&
        (!changelogDockBtn || !changelogDockBtn.contains(e.target))
      ) {
        narrowPopoverOpen = false;
        syncChangelogLayout();
      }
    });
  }

  // === Wordbook Count Badge ===
  const wordbookBadge = document.getElementById('wordbookCountBadge');
  if (wordbookBadge) {
    chrome.storage.local.get(['wordbook'], (result) => {
      wordbookBadge.textContent = (result.wordbook || []).length;
    });
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.wordbook) {
        wordbookBadge.textContent = (changes.wordbook.newValue || []).length;
      }
    });
  }

  // 更新動態快捷鍵提示資訊（詞典總開關 + 全文翻譯 + 全文注音統一讀取 chrome.commands）
  function updateShortcutDesc(lang) {
    const toggleExtDescEl = document.getElementById('toggleExtShortcutDesc');
    const inspectDescEl = document.getElementById('inspectShortcutDesc');
    const fullTransDescEl = document.getElementById('fullPageTransShortcutDesc');
    if (!toggleExtDescEl && !inspectDescEl && !fullTransDescEl) return;

    function renderCommandStatus(el, shortcutStr) {
      if (!el) return;
      const prefix = activeDict['optInspectShortcutCurrent'] || '當前快捷鍵：';
      const hint = activeDict['optInspectShortcutModifyHint'] || '點擊右側按鈕修改或綁定。';
      const none = activeDict['optInspectShortcutNone'] || '未設定快捷鍵。';
      const parts = parseShortcutKeys(shortcutStr, isMacPlatform());
      el.textContent = '';
      if (parts.length > 0) {
        el.appendChild(document.createTextNode(prefix.replace(/\s+$/, '')));
        const combo = document.createElement('span');
        combo.className = 'kbd-combo';
        for (const part of parts) {
          const kbd = document.createElement('kbd');
          if (isSingleKeySymbol(part)) {
            kbd.className = 'kbd-symbol';
          }
          kbd.textContent = part;
          combo.appendChild(kbd);
        }
        el.appendChild(combo);
        const sep = document.createElement('span');
        sep.className = 'kbd-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        el.appendChild(sep);
        el.appendChild(document.createTextNode(hint));
      } else {
        const space = (lang === 'en' || lang === 'ko') ? ' ' : '';
        el.textContent = `${none}${space}${hint}`;
      }
    }

    if (chrome.commands && chrome.commands.getAll) {
      chrome.commands.getAll((commands) => {
        let toggleExtShortcut = '';
        let rubyShortcut = '';
        let fullTransShortcut = '';
        for (const cmd of commands) {
          if (cmd.name === '_execute_action') {
            toggleExtShortcut = cmd.shortcut;
          } else if (cmd.name === 'inspect-ruby') {
            rubyShortcut = cmd.shortcut;
          } else if (cmd.name === 'toggle-full-translate') {
            fullTransShortcut = cmd.shortcut;
          }
        }
        renderCommandStatus(toggleExtDescEl, toggleExtShortcut);
        renderCommandStatus(inspectDescEl, rubyShortcut);
        renderCommandStatus(fullTransDescEl, fullTransShortcut);
        updateDemoRubyKeys(rubyShortcut);
      });
    } else {
      if (toggleExtDescEl) toggleExtDescEl.innerText = '';
      if (inspectDescEl) inspectDescEl.innerText = '';
      if (fullTransDescEl) fullTransDescEl.innerText = '';
      updateDemoRubyKeys('');
    }
  }

  // 初始化自定義下拉選單 (Progressive Enhancement)
  // 由 popover-dismiss.js（全域 JyutPopoverDismiss）統一處理點擊外部 / Escape / 失焦關閉
  function getPopoverDismiss() {
    return (window.JyutPopoverDismiss && window.JyutPopoverDismiss.getPopoverDismiss()) || null;
  }
  function buildSingleCustomSelect(select) {
    if (!select) return;
    if (select.nextElementSibling && select.nextElementSibling.classList.contains('custom-select-wrapper')) {
      const old = select.nextElementSibling;
      if (old._dismiss) old._dismiss.unregister();
      old.remove();
    }
    
    const wrapper = document.createElement('div');
    wrapper.className = 'custom-select-wrapper';
    
    const trigger = document.createElement('div');
    trigger.className = 'custom-select-trigger';
    trigger.setAttribute('tabindex', '0');
    
    const label = document.createElement('span');
    label.className = 'custom-select-label';
    
    const arrow = document.createElement('div');
    arrow.className = 'custom-select-arrow';
    arrow.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    
    trigger.appendChild(label);
    trigger.appendChild(arrow);
    
    const panel = document.createElement('div');
    panel.className = 'custom-select-panel';
    
    let lastGroup = null;
    Array.from(select.options).forEach(option => {
      const group = option.parentElement && option.parentElement.tagName === 'OPTGROUP' ? option.parentElement : null;
      if (group && group !== lastGroup) {
        lastGroup = group;
        const groupHeader = document.createElement('div');
        groupHeader.className = 'custom-select-group-header';
        groupHeader.textContent = group.label;
        groupHeader.style.cssText = 'padding: 6px 12px; font-size: 11px; font-weight: bold; color: var(--text-secondary, #888); border-top: 1px solid var(--border, #eee); margin-top: 4px; pointer-events: none; opacity: 0.8;';
        panel.appendChild(groupHeader);
      }

      const item = document.createElement('div');
      item.className = 'custom-select-item';
      
      if (option.hasAttribute('data-i18n')) {
        item.setAttribute('data-i18n', option.getAttribute('data-i18n'));
      }
      
      if (option.selected || option.value === select.value) {
        item.classList.add('selected');
        label.textContent = option.textContent;
        if (option.hasAttribute('data-i18n')) {
          label.setAttribute('data-i18n', option.getAttribute('data-i18n'));
        }
      }
      item.textContent = option.textContent;
      item.dataset.value = option.value;
      
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        select.value = option.value;
        
        label.textContent = option.textContent;
        if (option.hasAttribute('data-i18n')) {
          label.setAttribute('data-i18n', option.getAttribute('data-i18n'));
        } else {
          label.removeAttribute('data-i18n');
        }
        panel.querySelectorAll('.custom-select-item').forEach(i => i.classList.remove('selected'));
        item.classList.add('selected');
        
        wrapper.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        select.dispatchEvent(new Event('change'));
      });
      panel.appendChild(item);
    });
    
    const updateUI = () => {
      const selectedOption = (select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null) || Array.from(select.options).find(o => o.value === select.value);
      if (selectedOption) {
        label.textContent = selectedOption.textContent;
        if (selectedOption.hasAttribute('data-i18n')) {
          label.setAttribute('data-i18n', selectedOption.getAttribute('data-i18n'));
        } else {
          label.removeAttribute('data-i18n');
        }
        panel.querySelectorAll('.custom-select-item').forEach(i => {
          if (i.dataset.value === selectedOption.value) {
            i.classList.add('selected');
          } else {
            i.classList.remove('selected');
          }
        });
      }
    };
    
    select.addEventListener('change', updateUI);
    select.addEventListener('updateUI', updateUI);
    
    wrapper.appendChild(trigger);
    wrapper.appendChild(panel);
    
    select.parentNode.insertBefore(wrapper, select.nextSibling);
    select.style.display = 'none';

    // 統一關閉：點擊外部（即使目標 stopPropagation）、Escape、打開另一個選單、焦點離開、視窗失焦
    const popoverDismiss = getPopoverDismiss();
    const dismiss = popoverDismiss
      ? popoverDismiss.register({
        root: wrapper,
        isOpen: () => wrapper.classList.contains('open') && wrapper.isConnected,
        close: (reason) => {
          wrapper.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          if (reason === 'escape') trigger.focus({ preventScroll: true });
        },
      })
      : null;
    wrapper._dismiss = dismiss;
    trigger.setAttribute('role', 'button');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        trigger.click();
      }
    });

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const isOpen = wrapper.classList.contains('open');
      document.querySelectorAll('.custom-select-wrapper.open').forEach(w => w.classList.remove('open'));
      trigger.setAttribute('aria-expanded', String(!isOpen));
      if (!isOpen) {
        if (dismiss) dismiss.opened();
        wrapper.classList.add('open');
        const rect = panel.getBoundingClientRect();
        if (rect.bottom > window.innerHeight) {
          panel.style.top = 'auto';
          panel.style.bottom = 'calc(100% + 6px)';
          panel.style.transform = 'translateY(6px)';
        } else {
          panel.style.top = 'calc(100% + 6px)';
          panel.style.bottom = 'auto';
          panel.style.transform = 'none';
        }
      }
    });
  }

  function initCustomSelects() {
    const selects = document.querySelectorAll('select:not(.native-only)');
    selects.forEach(select => {
      if (!select.nextElementSibling || !select.nextElementSibling.classList.contains('custom-select-wrapper')) {
        buildSingleCustomSelect(select);
      }
    });

    // 區分鍵盤 Tab 導航與滑鼠點擊：原生 .theme-flat-select 在滑鼠選擇後自動卸除焦點，不殘留紅色聚焦框
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') document.documentElement.dataset.kbdNav = '1';
    }, true);
    window.addEventListener('pointerdown', () => {
      delete document.documentElement.dataset.kbdNav;
    }, true);
    document.querySelectorAll('select.theme-flat-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        if (!document.documentElement.dataset.kbdNav) sel.blur();
      });
    });
  }

  initCustomSelects();

  // 監聽視窗聚焦與分頁切換，當用戶從 chrome://extensions/shortcuts 返回時自動更新快捷鍵顯示
  const refreshCommandShortcuts = () => {
    const lang = document.getElementById('langToggle').value || 'zh-HK';
    updateShortcutDesc(lang);
  };
  window.addEventListener('focus', refreshCommandShortcuts);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCommandShortcuts();
  });

  // TOC Navigation Logic
  const tocLinks = document.querySelectorAll('.toc-list a');
  const sections = Array.from(document.querySelectorAll('.settings-card[id]'));

  let isManualScrolling = false;
  let scrollTimeout = null;

  function setActiveTOC(id) {
    tocLinks.forEach(link => {
      const href = link.getAttribute('href');
      if (href === `#${id}`) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });
  }

  function updateActiveTOC() {
    if (isManualScrolling || sections.length === 0) return;

    // Check if scrolled near the bottom of page
    const isAtBottom = (window.innerHeight + window.pageYOffset) >= (document.documentElement.scrollHeight - 60);
    if (isAtBottom) {
      const lastSectionId = sections[sections.length - 1].getAttribute('id');
      setActiveTOC(lastSectionId);
      return;
    }

    // Find current active section based on reading trigger line (140px from top)
    let activeId = sections[0].getAttribute('id');
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      const rect = section.getBoundingClientRect();
      if (rect.top <= 140) {
        activeId = section.getAttribute('id');
      } else {
        break;
      }
    }

    setActiveTOC(activeId);
  }

  // Smooth scroll click
  tocLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!href || !href.startsWith('#')) return;

      e.preventDefault();
      const targetId = href.substring(1);
      const targetSection = document.getElementById(targetId);
      if (targetSection) {
        isManualScrolling = true;
        setActiveTOC(targetId);

        window.scrollTo({
          top: targetSection.offsetTop - 20,
          behavior: 'smooth'
        });

        if (scrollTimeout) clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
          isManualScrolling = false;
          updateActiveTOC();
        }, 800);
      }
    });
  });

  // RAF throttled scroll event listener
  let isTicking = false;
  window.addEventListener('scroll', () => {
    if (!isTicking) {
      window.requestAnimationFrame(() => {
        updateActiveTOC();
        isTicking = false;
      });
      isTicking = true;
    }
  }, { passive: true });

  // Initial check on load
  updateActiveTOC();

  // ==========================================
  // User Account & SSO Management on Options Page
  // ==========================================
  /** 帳號資料（名稱、郵箱、頭像網址）來自伺服器或其他程式，插入 HTML 前一律轉義 */
  function escapeAccountHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  /** 只接受 https 頭像網址 */
  function safeAvatarUrl(value) {
    try {
      const u = new URL(String(value || ''));
      return u.protocol === 'https:' ? u.href : '';
    } catch {
      return '';
    }
  }

  /** 帳號操作交給 background（session 續期、伺服器端登出、生詞本同步） */
  function authMessage(type, extra = {}) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type, ...extra }, (res) => resolve(res || { ok: false, error: chrome.runtime.lastError?.message || 'no_response' }));
    });
  }

  const ACCOUNT_I18N = {
    'zh-HK': {
      checking: '檢查中...',
      connected: '● 已連接',
      disconnected: '未連接',
      signedOutTitle: '尚未登入帳號',
      signedOutDesc: '登入後可享受生詞本多端自動雲備份，並與 iPhone 上的 JHK粵語詞典 App 同步。',
      loginBtn: '立即登入',
      logoutBtn: '退出登入',
      defaultLearner: '粵語學習者',
      syncSignedOut: '登入後自動同步生詞本',
      syncPending: '，$1 個詞待同步',
      syncing: '正在同步生詞本…',
      syncOffline: '目前離線，連線後自動重試$1',
      syncAuthError: '登入已失效，請重新登入後再同步',
      syncRejected: '伺服器拒絕了 $1 個詞$2：$3',
      syncFailed: '同步失敗：$1',
      syncUnknownErr: '未知錯誤',
      syncRetryAt: '；將於 $1 重試',
      syncedAt: '生詞本已同步（$1）$2',
      notSyncedYet: '生詞本尚未同步',
      syncNowBtn: '立即同步',
      syncingBtn: '同步中…',
      modalTitle: '登入帳號',
      modalDesc: '使用與 JHK粵語詞典 App 相同的帳號登入，即可在擴展與手機之間自動同步生詞本。',
      googleBtn: '使用 Google 帳號一鍵登入',
      googleLoggingIn: '登入中…',
      googleError: 'Google 登入出錯',
      orEmail: '或使用電郵驗證碼',
      emailPlaceholder: '輸入電郵地址',
      invalidEmail: '請輸入有效的電郵地址',
      sendOtpBtn: '發送驗證碼',
      sendingOtp: '發送中…',
      sentPrefix: '驗證碼已發送至',
      incompleteOtp: '請輸入完整的驗證碼',
      verifyBtn: '驗證並登入',
      verifying: '驗證中…',
      backBtn: '← 返回修改電郵',
      successTitle: '登入成功！',
      successDesc: '生詞本雲端同步已啟動',
    },
    yue: {
      checking: '檢查緊...',
      connected: '● 已經連上',
      disconnected: '仲未登入',
      signedOutTitle: '仲未登入帳號',
      signedOutDesc: '登入咗之後，生詞本會自動上雲端備份，仲可以同 iPhone 上面嘅 JHK粵語詞典 App 即時同步。',
      loginBtn: '即刻登入',
      logoutBtn: '登出帳號',
      defaultLearner: '廣東話學習者',
      syncSignedOut: '登入咗就會自動同步生詞本',
      syncPending: '，仲有 $1 個詞等緊同步',
      syncing: '同步緊生詞本…',
      syncOffline: '目前離線，連返線之後會自動再試$1',
      syncAuthError: '登入已經過期，唔該重新登入再同步',
      syncRejected: '伺服器未能接受 $1 個詞$2：$3',
      syncFailed: '未能同步：$1',
      syncUnknownErr: '未知問題',
      syncRetryAt: '；會喺 $1 再試',
      syncedAt: '生詞本已經同步（$1）$2',
      notSyncedYet: '生詞本仲未同步過',
      syncNowBtn: '即刻同步',
      syncingBtn: '同步緊…',
      modalTitle: '登入 JYUT.HK 帳號',
      modalDesc: '用返同 JHK粵語詞典 App 一樣嘅帳號登入，擴展同手機生詞本就會自動同步。',
      googleBtn: '用 Google 帳號一鍵登入',
      googleLoggingIn: '登入緊…',
      googleError: 'Google 登入出咗問題',
      orEmail: '或者用電郵驗證碼',
      emailPlaceholder: '輸入電郵地址',
      invalidEmail: '唔該輸入有效嘅電郵地址',
      sendOtpBtn: '傳送驗證碼',
      sendingOtp: '傳送緊…',
      sentPrefix: '驗證碼已經寄去',
      incompleteOtp: '唔該填齊 6 位驗證碼',
      verifyBtn: '確認並登入',
      verifying: '核對緊…',
      backBtn: '← 返去修改電郵',
      successTitle: '成功登入！',
      successDesc: '已經開啟生詞本雲端同步',
    },
    'zh-CN': {
      checking: '检查中...',
      connected: '● 已连接',
      disconnected: '未连接',
      signedOutTitle: '尚未登录账号',
      signedOutDesc: '登录后可享受生词本多端自动云备份，并与 iPhone 上的 JHK粤语词典 App 同步。',
      loginBtn: '立即登录',
      logoutBtn: '退出登录',
      defaultLearner: '粤语学习者',
      syncSignedOut: '登录后自动同步生词本',
      syncPending: '，$1 个词待同步',
      syncing: '正在同步生词本…',
      syncOffline: '当前离线，联网后自动重试$1',
      syncAuthError: '登录已失效，请重新登录后再同步',
      syncRejected: '服务器拒绝了 $1 个词$2：$3',
      syncFailed: '同步失败：$1',
      syncUnknownErr: '未知错误',
      syncRetryAt: '；将于 $1 重试',
      syncedAt: '生词本已同步（$1）$2',
      notSyncedYet: '生词本尚未同步',
      syncNowBtn: '立即同步',
      syncingBtn: '同步中…',
      modalTitle: '登录账号',
      modalDesc: '使用与 JHK粤语词典 App 相同的账号登录，即可在扩展与手机之间自动同步生词本。',
      googleBtn: '使用 Google 账号一键登录',
      googleLoggingIn: '登录中…',
      googleError: 'Google 登录出错',
      orEmail: '或使用邮箱验证码',
      emailPlaceholder: '输入邮箱地址',
      invalidEmail: '请输入有效的邮箱地址',
      sendOtpBtn: '发送验证码',
      sendingOtp: '发送中…',
      sentPrefix: '验证码已发送至',
      incompleteOtp: '请输入完整的验证码',
      verifyBtn: '验证并登录',
      verifying: '验证中…',
      backBtn: '← 返回修改邮箱',
      successTitle: '登录成功！',
      successDesc: '生词本云端同步已启动',
    },
    en: {
      checking: 'Checking...',
      connected: '● Connected',
      disconnected: 'Not signed in',
      signedOutTitle: 'Not Signed In',
      signedOutDesc: 'Sign in to back up your Wordbook to the cloud and sync with the JHK Cantonese Dictionary app on iPhone.',
      loginBtn: 'Sign In',
      logoutBtn: 'Sign Out',
      defaultLearner: 'Cantonese Learner',
      syncSignedOut: 'Sign in to sync your Wordbook automatically',
      syncPending: ', $1 pending',
      syncing: 'Syncing Wordbook…',
      syncOffline: 'Offline — will retry automatically when back online$1',
      syncAuthError: 'Session expired — please sign in again to sync',
      syncRejected: 'Server rejected $1 word(s)$2: $3',
      syncFailed: 'Sync failed: $1',
      syncUnknownErr: 'Unknown error',
      syncRetryAt: '; retrying at $1',
      syncedAt: 'Wordbook synced ($1)$2',
      notSyncedYet: 'Wordbook not synced yet',
      syncNowBtn: 'Sync Now',
      syncingBtn: 'Syncing…',
      modalTitle: 'Sign In',
      modalDesc: 'Sign in with the same account as the JHK Cantonese Dictionary app to sync your Wordbook across devices.',
      googleBtn: 'Continue with Google',
      googleLoggingIn: 'Signing in…',
      googleError: 'Google sign-in failed',
      orEmail: 'or sign in with email code',
      emailPlaceholder: 'Enter your email address',
      invalidEmail: 'Please enter a valid email address',
      sendOtpBtn: 'Send Verification Code',
      sendingOtp: 'Sending…',
      sentPrefix: 'Code sent to',
      incompleteOtp: 'Please enter the full 6-digit code',
      verifyBtn: 'Verify & Sign In',
      verifying: 'Verifying…',
      backBtn: '← Change email',
      successTitle: 'Signed In!',
      successDesc: 'Wordbook cloud sync is now active',
    },
    ja: {
      checking: '確認中...',
      connected: '● 接続済み',
      disconnected: '未ログイン',
      signedOutTitle: '未ログイン',
      signedOutDesc: 'ログインすると単語帳がクラウドに自動バックアップされ、iPhone の「JHK粵語詞典」アプリと同期できます。',
      loginBtn: 'ログイン',
      logoutBtn: 'ログアウト',
      defaultLearner: '広東語学習者',
      syncSignedOut: 'ログイン後に単語帳を自動同期します',
      syncPending: '（未同期 $1 件）',
      syncing: '単語帳を同期中…',
      syncOffline: 'オフライン中・接続復帰後に再試行します$1',
      syncAuthError: 'セッションの有効期限切れです。再ログインしてください',
      syncRejected: 'サーバーが $1 件を拒否しました$2：$3',
      syncFailed: '同期失敗：$1',
      syncUnknownErr: '不明なエラー',
      syncRetryAt: '（$1 に再試行）',
      syncedAt: '単語帳を同期済み（$1）$2',
      notSyncedYet: '単語帳はまだ同期されていません',
      syncNowBtn: '今すぐ同期',
      syncingBtn: '同期中…',
      modalTitle: 'アカウントにログイン',
      modalDesc: '「JHK粵語詞典」アプリと同じアカウントでログインすると、拡張機能とアプリ間で単語帳を同期できます。',
      googleBtn: 'Google アカウントでログイン',
      googleLoggingIn: 'ログイン中…',
      googleError: 'Google ログインエラー',
      orEmail: 'またはメール認証コード',
      emailPlaceholder: 'メールアドレスを入力',
      invalidEmail: '有効なメールアドレスを入力してください',
      sendOtpBtn: '認証コードを送信',
      sendingOtp: '送信中…',
      sentPrefix: '認証コード送信先：',
      incompleteOtp: '6桁の認証コードを入力してください',
      verifyBtn: '認証してログイン',
      verifying: '認証中…',
      backBtn: '← メールアドレスを変更',
      successTitle: 'ログイン完了！',
      successDesc: '単語帳のクラウド同期が有効になりました',
    },
    ko: {
      checking: '확인 중...',
      connected: '● 연결됨',
      disconnected: '로그인 안 됨',
      signedOutTitle: '아직 로그인하지 않았습니다',
      signedOutDesc: '로그인하면 단어장이 클라우드에 자동 백업되고 iPhone의 「JHK粵語詞典」 앱과 동기화됩니다.',
      loginBtn: '로그인',
      logoutBtn: '로그아웃',
      defaultLearner: '광둥어 학습자',
      syncSignedOut: '로그인 후 단어장이 자동 동기화됩니다',
      syncPending: ' ($1개 대기 중)',
      syncing: '단어장 동기화 중…',
      syncOffline: '오프라인 상태 — 연결 후 자동 재시도$1',
      syncAuthError: '로그인이 만료되었습니다. 다시 로그인해 주세요',
      syncRejected: '서버에서 $1개 단어를 거부함$2: $3',
      syncFailed: '동기화 실패: $1',
      syncUnknownErr: '알 수 없는 오류',
      syncRetryAt: ' ($1 재시도)',
      syncedAt: '단어장 동기화됨 ($1)$2',
      notSyncedYet: '아직 동기화되지 않음',
      syncNowBtn: '지금 동기화',
      syncingBtn: '동기화 중…',
      modalTitle: '계정 로그인',
      modalDesc: '「JHK粵語詞典」 앱과 동일한 계정으로 로그인하면 확장 프로그램과 앱 간에 단어장이 동기화됩니다.',
      googleBtn: 'Google 계정으로 로그인',
      googleLoggingIn: '로그인 중…',
      googleError: 'Google 로그인 오류',
      orEmail: '또는 이메일 인증번호 사용',
      emailPlaceholder: '이메일 주소 입력',
      invalidEmail: '올바른 이메일 주소를 입력해 주세요',
      sendOtpBtn: '인증번호 보내기',
      sendingOtp: '전송 중…',
      sentPrefix: '인증번호 전송 대상:',
      incompleteOtp: '6자리 인증번호를 모두 입력해 주세요',
      verifyBtn: '인증 및 로그인',
      verifying: '인증 중…',
      backBtn: '← 이메일 수정으로 돌아가기',
      successTitle: '로그인 성공!',
      successDesc: '단어장 클라우드 동기화가 시작되었습니다',
    },
  };

  function ac(key) {
    const curLang = resolveUiLang(document.getElementById('langToggle')?.value);
    return (ACCOUNT_I18N[curLang] && ACCOUNT_I18N[curLang][key]) || ACCOUNT_I18N['zh-HK'][key] || key;
  }

  function applyLoginModalI18n() {
    const setTxt = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.textContent = ac(key);
    };
    setTxt('optLoginModalTitle', 'modalTitle');
    setTxt('optLoginModalDesc', 'modalDesc');
    const googleBtn = document.getElementById('optLoginGoogleBtn');
    if (googleBtn && !googleBtn.disabled) setTxt('optLoginGoogleLabel', 'googleBtn');
    setTxt('optLoginOrDivider', 'orEmail');
    const emailInput = document.getElementById('optLoginEmailInput');
    if (emailInput) emailInput.placeholder = ac('emailPlaceholder');
    const sendBtn = document.getElementById('optLoginSendOtpBtn');
    if (sendBtn && !sendBtn.disabled) sendBtn.textContent = ac('sendOtpBtn');
    setTxt('optLoginSentPrefix', 'sentPrefix');
    const verifyBtn = document.getElementById('optLoginVerifyBtn');
    if (verifyBtn && !verifyBtn.disabled) verifyBtn.textContent = ac('verifyBtn');
    setTxt('optLoginBackBtn', 'backBtn');
    setTxt('optLoginSuccessTitle', 'successTitle');
    setTxt('optLoginSuccessDesc', 'successDesc');
  }

  /** 生詞本同步狀態（background 寫入 wordbook_sync_status）→ 顯示文字 */
  function describeSyncStatus(status) {
    const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '');
    if (!status || status.state === 'signed_out') return { tone: 'muted', text: ac('syncSignedOut') };
    const pending = status.pending ? ac('syncPending').replace('$1', status.pending) : '';
    if (status.state === 'syncing') return { tone: 'info', text: ac('syncing') };
    if (status.state === 'offline') return { tone: 'warn', text: ac('syncOffline').replace('$1', pending) };
    if (status.state === 'auth_error') return { tone: 'error', text: ac('syncAuthError') };
    if (status.state === 'error') {
      const e = status.lastError || {};
      const names = (status.rejected || []).map((r) => r.character).slice(0, 5).join('、');
      const detail = e.kind === 'rejected'
        ? ac('syncRejected').replace('$1', e.count || 1).replace('$2', names ? `（${names}）` : '').replace('$3', e.message || e.code || '')
        : ac('syncFailed').replace('$1', e.message || e.code || ac('syncUnknownErr'));
      return { tone: 'error', text: `${detail}${status.retryAt ? ac('syncRetryAt').replace('$1', fmt(status.retryAt)) : ''}` };
    }
    return {
      tone: 'ok',
      text: status.lastSyncAt
        ? ac('syncedAt').replace('$1', fmt(status.lastSyncAt)).replace('$2', pending)
        : ac('notSyncedYet'),
    };
  }

  function initOptionsAccount() {
    const badgeStatus = document.getElementById('optAccountBadgeStatus');
    const cardContent = document.getElementById('optAccountCardContent');
    let _extensionLoggedIn = false;

    const TONES = {
      ok: ['rgba(34, 197, 94, 0.08)', 'rgba(34, 197, 94, 0.2)', '#16a34a'],
      info: ['rgba(59, 130, 246, 0.06)', 'rgba(59, 130, 246, 0.2)', '#3b82f6'],
      warn: ['rgba(234, 179, 8, 0.08)', 'rgba(234, 179, 8, 0.2)', '#ca8a04'],
      error: ['rgba(239, 68, 68, 0.08)', 'rgba(239, 68, 68, 0.25)', '#dc2626'],
      muted: ['transparent', 'var(--border, rgba(127,127,127,0.2))', 'var(--text-muted)'],
    };
    const BTN = 'padding:5px 12px;border-radius:6px;border:1px solid var(--border, rgba(127,127,127,0.3));background:var(--bg-input);color:var(--text-primary);font-size:12px;cursor:pointer;';

    function panel(id) {
      let el = document.getElementById(id);
      if (!el && cardContent) {
        el = document.createElement('div');
        el.id = id;
        el.style.cssText = 'margin-top: 12px; padding: 10px 14px; border-radius: 8px; font-size: 12px; display: none; align-items: center; gap: 8px; flex-wrap: wrap;';
        cardContent.parentElement?.appendChild(el);
      }
      return el;
    }

    function paint(el, tone, html) {
      const [bg, border, color] = TONES[tone] || TONES.muted;
      el.style.display = 'flex';
      el.style.background = bg;
      el.style.border = `1px solid ${border}`;
      el.style.color = color;
      el.innerHTML = html;
    }

    /** 生詞本同步狀態列：最後同步時間、待同步數、錯誤訊息與「立即同步」 */
    function renderSyncStatus(status) {
      const el = panel('optWordbookSyncStatus');
      if (!el) return;
      if (!_extensionLoggedIn) {
        el.style.display = 'none';
        return;
      }
      const { tone, text } = describeSyncStatus(status);
      paint(el, tone, `<span style="flex:1;min-width:200px;font-weight:500">${escapeAccountHtml(text)}</span><button id="optSyncNowBtn" style="${BTN}">${escapeAccountHtml(ac('syncNowBtn'))}</button>`);
      document.getElementById('optSyncNowBtn')?.addEventListener('click', async function () {
        this.disabled = true;
        this.textContent = ac('syncingBtn');
        const res = await authMessage('JYUT_WORDBOOK_SYNC', { manual: true });
        renderSyncStatus(res.status);
      });
    }

    function refreshSyncStatus() {
      chrome.storage.local.get(['wordbook_sync_status'], (res) => renderSyncStatus(res.wordbook_sync_status));
    }

    function renderAccountUI(user, hasSupabaseSession) {
      _extensionLoggedIn = !!(user || hasSupabaseSession);

      // Badge status
      if (badgeStatus) {
        if (_extensionLoggedIn) {
          badgeStatus.textContent = ac('connected');
          badgeStatus.style.background = 'rgba(34, 197, 94, 0.15)';
          badgeStatus.style.color = '#16a34a';
        } else {
          badgeStatus.textContent = ac('disconnected');
          badgeStatus.style.background = 'var(--bg-input)';
          badgeStatus.style.color = 'var(--text-muted)';
        }
      }

      if (cardContent) {
        if (!user && !hasSupabaseSession) {
          // ── Not logged in ──
          cardContent.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap;">
              <div style="flex: 1; min-width: 240px;">
                <div style="font-size: 14px; font-weight: 600; color: var(--text-primary); margin-bottom: 4px;">${escapeAccountHtml(ac('signedOutTitle'))}</div>
                <div style="font-size: 13px; color: var(--text-secondary); line-height: 1.5;">${escapeAccountHtml(ac('signedOutDesc'))}</div>
              </div>
              <button id="optLoginBtn" style="display: inline-flex; align-items: center; gap: 8px; padding: 9px 18px; border-radius: 9px; background: var(--primary-solid, var(--primary)); color: var(--on-primary-solid, #FFF7F3); border: none; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s ease; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path><polyline points="10 17 15 12 10 7"></polyline><line x1="15" y1="12" x2="3" y2="12"></line></svg>
                <span>${escapeAccountHtml(ac('loginBtn'))}</span>
              </button>
            </div>
          `;
          document.getElementById('optLoginBtn')?.addEventListener('click', () => showOptLoginModal());

        } else {
          // ── Logged in (website SSO, Supabase, or both) ──
          const displayUser = user || {};
          const avatarUrl = safeAvatarUrl(displayUser.avatar);
          const avatarHtml = avatarUrl
            ? `<img src="${escapeAccountHtml(avatarUrl)}" style="width: 44px; height: 44px; border-radius: 50%; object-fit: cover; box-shadow: var(--shadow);" alt="${escapeAccountHtml(displayUser.name || ac('defaultLearner'))}" />`
            : `<div style="width: 44px; height: 44px; border-radius: 50%; background: var(--primary); color: #fff; font-size: 18px; display: flex; align-items: center; justify-content: center; font-weight: bold; box-shadow: var(--shadow);">${escapeAccountHtml((displayUser.name || displayUser.email || 'U').charAt(0).toUpperCase())}</div>`;

          cardContent.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 8px 0;">
              <div style="display: flex; align-items: center; gap: 14px;">
                ${avatarHtml}
                <div>
                  <span style="font-size: 15px; font-weight: 700; color: var(--text-primary);">${escapeAccountHtml(displayUser.name || (displayUser.email ? displayUser.email.split('@')[0] : ac('defaultLearner')))}</span>
                  <div style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">${escapeAccountHtml(displayUser.email || '')}</div>
                </div>
              </div>
              <button id="optLogoutBtn" style="display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 6px; border: 1px solid rgba(239, 68, 68, 0.2); background: rgba(239, 68, 68, 0.08); color: #ef4444; font-size: 12px; font-weight: 500; cursor: pointer; transition: all 0.2s ease;">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                <span>${escapeAccountHtml(ac('logoutBtn'))}</span>
              </button>
            </div>
          `;
          document.getElementById('optLogoutBtn')?.addEventListener('click', async () => {
            // 在伺服器端撤銷 session，再清除本機資料
            await authMessage('JYUT_AUTH_LOGOUT');
            readAndRender();
          });
        }
      }

      // 生詞本雲端同步狀態
      refreshSyncStatus();
    }

    function readAndRender() {
      chrome.storage.local.get(['jyut_auth_user', 'supabase_auth_session', 'supabase_user'], (res) => {
        let user = null;
        if (res.jyut_auth_user) {
          try {
            user = typeof res.jyut_auth_user === 'string' ? JSON.parse(res.jyut_auth_user) : res.jyut_auth_user;
          } catch (_) {
            user = null;
          }
        }
        if (!user && res.supabase_user) {
          try {
            const su = typeof res.supabase_user === 'string' ? JSON.parse(res.supabase_user) : res.supabase_user;
            if (su && su.email) {
              const meta = su.user_metadata || {};
              const gId = su.identities?.find(i => i.provider === 'google');
              const gMeta = gId?.identity_data || {};
              user = {
                id: su.id,
                email: su.email,
                name: meta.full_name || meta.name || gMeta.full_name || gMeta.name || su.email.split('@')[0],
                avatar: meta.avatar_url || gMeta.avatar_url || '',
                provider: su.app_metadata?.provider || gId?.provider || 'email',
              };
            }
          } catch (_) {}
        }
        const hasSession = !!res.supabase_auth_session;
        renderAccountUI(user, hasSession);
      });
    }

    // Initial render
    applyLoginModalI18n();
    readAndRender();

    window.__refreshOptionsAccountLang = () => {
      applyLoginModalI18n();
      readAndRender();
    };

    // Re-render on storage changes (login/logout from other tabs or auth bridge)
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.jyut_auth_user || changes.supabase_auth_session || changes.supabase_user)) {
        readAndRender();
      }
      if (area === 'local' && changes.wordbook_sync_status) renderSyncStatus(changes.wordbook_sync_status.newValue);
    });

    // Re-check when user returns to this tab
    window.addEventListener('focus', () => readAndRender());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) readAndRender();
    });

  }

  // Initialize account UI on options page
  initOptionsAccount();

  // ==========================================
  // Options Page: Inline OTP Login Flow
  // ==========================================
  const OPT_SUPABASE_URL = 'https://gbgwypgyucttshxobyau.supabase.co';
  const OPT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiZ3d5cGd5dWN0dHNoeG9ieWF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzNzIwNjQsImV4cCI6MjEwNDk0ODA2NH0.2VcljL-INObbFc4zA1bBaRSHIywTlGb5Hve78cBozFQ';

  let optPendingEmail = '';
  let optVerifyInFlight = false;
  const optOtpBoxes = document.getElementById('optLoginOtpBoxes');
  const optOtp = optOtpBoxes && globalThis.JyutOtpInput
    ? globalThis.JyutOtpInput.create(optOtpBoxes, {
      onComplete: () => verifyOptOtp(),
      onSubmit: () => verifyOptOtp(),
      onChange: () => {
        const otpError = document.getElementById('optLoginOtpError');
        if (otpError) otpError.style.display = 'none';
      },
    })
    : null;

  function showOptLoginModal() {
    const modal = document.getElementById('optLoginModal');
    if (!modal) return;
    modal.style.display = 'flex';

    // Reset steps
    const stepEmail = document.getElementById('optLoginStepEmail');
    const stepOtp = document.getElementById('optLoginStepOtp');
    const stepSuccess = document.getElementById('optLoginStepSuccess');
    if (stepEmail) stepEmail.style.display = 'block';
    if (stepOtp) stepOtp.style.display = 'none';
    if (stepSuccess) stepSuccess.style.display = 'none';

    const emailInput = document.getElementById('optLoginEmailInput');
    const googleBtn = document.getElementById('optLoginGoogleBtn');
    const googleLabel = document.getElementById('optLoginGoogleLabel');
    if (googleBtn) googleBtn.disabled = false;
    applyLoginModalI18n();
    if (googleLabel) googleLabel.textContent = ac('googleBtn');
    const loginError = document.getElementById('optLoginError');
    if (loginError) loginError.style.display = 'none';
    const otpError = document.getElementById('optLoginOtpError');
    if (otpError) otpError.style.display = 'none';
    optOtp?.clear();

    // Pre-fill email from existing jyut_auth_user (e.g., Google SSO email)
    chrome.storage.local.get(['jyut_auth_user'], (res) => {
      let prefillEmail = '';
      if (res.jyut_auth_user) {
        try {
          const u = typeof res.jyut_auth_user === 'string' ? JSON.parse(res.jyut_auth_user) : res.jyut_auth_user;
          if (u?.email) prefillEmail = u.email;
        } catch {}
      }
      if (emailInput) {
        emailInput.value = prefillEmail;
        emailInput.focus();
      }
    });

  }

  function hideOptLoginModal() {
    const modal = document.getElementById('optLoginModal');
    if (modal) modal.style.display = 'none';
  }

  // Close button
  document.getElementById('optLoginCloseBtn')?.addEventListener('click', hideOptLoginModal);
  document.getElementById('optLoginModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'optLoginModal') hideOptLoginModal();
  });

  // Google One-Click Login
  document.getElementById('optLoginGoogleBtn')?.addEventListener('click', async function() {
    const loginError = document.getElementById('optLoginError');
    const googleLabel = document.getElementById('optLoginGoogleLabel');
    if (loginError) loginError.style.display = 'none';
    this.disabled = true;
    if (googleLabel) googleLabel.textContent = ac('googleLoggingIn');

    try {
      const result = await globalThis.JyutOAuthLogin.signInWithGoogle({
        supabaseUrl: OPT_SUPABASE_URL,
        anonKey: OPT_SUPABASE_ANON_KEY,
      });
      if (!result?.ok) return;

      GoogleAnalytics.fireEvent('auth_action', { action: 'login_google', source: 'options' });
      document.getElementById('optLoginStepEmail').style.display = 'none';
      document.getElementById('optLoginStepSuccess').style.display = 'block';
      try {
        chrome.runtime.sendMessage({ type: 'JYUT_WORDBOOK_SYNC' }, () => void chrome.runtime.lastError);
      } catch {}
      setTimeout(hideOptLoginModal, 1500);
    } catch (e) {
      if (loginError) {
        loginError.textContent = e?.message || ac('googleError');
        loginError.style.display = 'block';
      }
    } finally {
      this.disabled = false;
      if (googleLabel) googleLabel.textContent = ac('googleBtn');
    }
  });

  // Send OTP
  document.getElementById('optLoginSendOtpBtn')?.addEventListener('click', async function() {
    const emailInput = document.getElementById('optLoginEmailInput');
    const googleBtn = document.getElementById('optLoginGoogleBtn');
    const googleLabel = document.getElementById('optLoginGoogleLabel');
    if (googleBtn) googleBtn.disabled = false;
    if (googleLabel) googleLabel.textContent = ac('googleBtn');
    const loginError = document.getElementById('optLoginError');
    const email = emailInput?.value.trim();
    if (!email || !email.includes('@')) {
      if (loginError) { loginError.textContent = ac('invalidEmail'); loginError.style.display = 'block'; }
      return;
    }
    if (loginError) loginError.style.display = 'none';
    this.disabled = true;
    this.textContent = ac('sendingOtp');
    try {
      const res = await fetch(`${OPT_SUPABASE_URL}/auth/v1/otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': OPT_SUPABASE_ANON_KEY },
        body: JSON.stringify({ email, create_user: true }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.msg || err.message || `Request failed: ${res.status}`);
      }
      optPendingEmail = email;
      document.getElementById('optLoginEmailDisplay').textContent = email;
      document.getElementById('optLoginStepEmail').style.display = 'none';
      document.getElementById('optLoginStepOtp').style.display = 'block';
      optOtp?.clear();
      optOtp?.focus();
    } catch (e) {
      if (loginError) { loginError.textContent = e.message; loginError.style.display = 'block'; }
    } finally {
      this.disabled = false;
      this.textContent = ac('sendOtpBtn');
    }
  });

  // Enter key on email
  document.getElementById('optLoginEmailInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('optLoginSendOtpBtn')?.click();
  });

  // Verify OTP（按鈕、Enter、填滿六格自動送出共用；optVerifyInFlight 防止重複送出）
  async function verifyOptOtp() {
    if (optVerifyInFlight) return;
    const verifyBtn = document.getElementById('optLoginVerifyBtn');
    const otpError = document.getElementById('optLoginOtpError');
    const token = optOtp?.getValue() || '';
    if (token.length < 6) {
      if (otpError) { otpError.textContent = ac('incompleteOtp'); otpError.style.display = 'block'; }
      optOtp?.setInvalid(true);
      optOtp?.focus();
      return;
    }
    if (otpError) otpError.style.display = 'none';
    optVerifyInFlight = true;
    optOtp?.setDisabled(true);
    if (verifyBtn) {
      verifyBtn.disabled = true;
      verifyBtn.textContent = ac('verifying');
    }
    let ok = false;
    try {
      const res = await fetch(`${OPT_SUPABASE_URL}/auth/v1/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': OPT_SUPABASE_ANON_KEY },
        body: JSON.stringify({ email: optPendingEmail, token, type: 'email' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.msg || err.message || `Verification failed: ${res.status}`);
      }
      const data = await res.json();

      // Persist Supabase session
      chrome.storage.local.set({
        supabase_auth_session: JSON.stringify({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_at: data.expires_at,
          expires_in: data.expires_in,
        }),
        supabase_user: JSON.stringify(data.user),
      });

      // Also update jyut_auth_user for unified display
      if (data.user?.email) {
        const meta = data.user.user_metadata || {};
        chrome.storage.local.set({
          jyut_auth_user: JSON.stringify({
            id: data.user.id,
            email: data.user.email,
            name: meta.full_name || meta.name || data.user.email.split('@')[0],
            avatar: meta.avatar_url || '',
            provider: data.user.app_metadata?.provider || 'email',
          })
        });
      }

      // Show success
      ok = true;
      GoogleAnalytics.fireEvent('auth_action', { action: 'login_otp', source: 'options' });
      document.getElementById('optLoginStepOtp').style.display = 'none';
      document.getElementById('optLoginStepSuccess').style.display = 'block';
      setTimeout(hideOptLoginModal, 2000);
    } catch (e) {
      if (otpError) { otpError.textContent = e.message; otpError.style.display = 'block'; }
    } finally {
      optVerifyInFlight = false;
      optOtp?.setDisabled(false);
      if (verifyBtn) {
        verifyBtn.disabled = false;
        verifyBtn.textContent = ac('verifyBtn');
      }
      if (!ok) {
        optOtp?.setInvalid(true);
        optOtp?.focus();
      }
    }
  }
  document.getElementById('optLoginVerifyBtn')?.addEventListener('click', () => verifyOptOtp());

  // Back button
  document.getElementById('optLoginBackBtn')?.addEventListener('click', () => {
    document.getElementById('optLoginStepOtp').style.display = 'none';
    document.getElementById('optLoginStepEmail').style.display = 'block';
    document.getElementById('optLoginEmailInput')?.focus();
  });

  function handleHashScroll() {
    const hash = window.location.hash;
    if (!hash) return;
    const target = document.querySelector(hash);
    if (target) {
      setTimeout(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.style.transition = 'box-shadow 0.4s ease, border-color 0.4s ease';
        target.style.boxShadow = '0 0 0 3px rgba(139, 92, 246, 0.45)';
        setTimeout(() => {
          target.style.boxShadow = '';
        }, 2000);
      }, 250);
    }
  }

  window.addEventListener('hashchange', handleHashScroll);
  setTimeout(handleHashScroll, 300);

  });
