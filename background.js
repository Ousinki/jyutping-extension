/**
 * 粵語懸浮詞典 - Background Service Worker
 * 處理 Chrome TTS、Edge TTS、Azure Speech 和 Bert-VITS2 調用
 */

import GoogleAnalytics from './scripts/google-analytics.js';
import './edge-tts-client.js';
import { createAuthSession, SESSION_KEY, USER_KEY } from './auth-session.js';
import { createWordbookSync, WORDBOOK_KEY, FOLDERS_KEY } from './wordbook-sync.js';
import { migrateStorage, migrateThemeSettings, migrateAzureTtsKey } from './storage-migration.js';
import { installNoticeAction } from './install-notice.js';
import { buildContextMenuItems, contextMenuUpdates, loadMenuTranslator, menuCommand, resolveUiLang } from './context-menus.js';
import { localeMessagesPath, resolveContrastTargetLang, resolveAiExplainLang } from './lang-preferences.js';

// 記錄背景腳本未捕捉的錯誤
addEventListener('unhandledrejection', async (event) => {
  GoogleAnalytics.fireEvent('extension_error', {
    message: event.reason ? event.reason.message : 'Unknown error'
  });
});


// ── 除錯日誌開關 ──────────────────────────────────────────────
// 預設關閉：正式版不輸出流水帳日誌。console.warn / console.error 不受此開關影響，
// 真正出錯時照樣會印，方便回報問題。
//
// 開啟方式（在擴充功能的 Service Worker 主控台執行）：
//   永久 — chrome.storage.local.set({ debugLogging: true })
//   臨時 — __jyutpingDebug = true      （Service Worker 重啟後失效）
let debugLogging = false;

chrome.storage.local.get(['debugLogging'], (result) => {
  debugLogging = result?.debugLogging === true;
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.debugLogging !== undefined) {
    debugLogging = changes.debugLogging.newValue === true;
  }
});

/**
 * 代 content script 提交反饋。jyut.hk 只接受擴展本身（chrome-extension://）的 Origin，
 * content script 直接 fetch 會帶上所在網頁的 Origin 而被拒絕。只轉發文字欄位。
 */
async function submitFeedback(payload) {
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  try {
    const res = await fetch('https://jyut.hk/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        subject: text(payload?.subject, 120),
        source: text(payload?.source, 100),
        message: text(payload?.message, 1850), // 加上主題後仍在網站 2000 字上限內
        version: chrome.runtime.getManifest().version,
      }),
    });
    const result = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, result };
  } catch (e) {
    return { ok: false, status: 0, result: { success: false, message: String(e?.message || e) } };
  }
}

function dlog(...args) {
  if (debugLogging || globalThis.__jyutpingDebug === true) console.log(...args);
}

// ── 擴展內部統計轉發白名單（content script 與非模組頁面統一經此上報） ──
const ALLOWED_TRACK_EVENTS = new Set([
  'page_view',
  'whats_new_cta',
  'tts_play',
  'translate',
  'full_page_ruby',
  'full_page_translate',
  'site_enhancer',
  'wordbook_action',
  'spelling_practice',
  'auth_action',
  'change_setting',
]);

let dailyActiveCheckedThisWake = false;
async function maybeFireDailyActive() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [local, sync] = await Promise.all([
      chrome.storage.local.get('ga_lastActiveDate'),
      chrome.storage.sync.get(['enabled', 'popupDisplayStyle']),
    ]);
    if (local?.ga_lastActiveDate === today) return;
    await chrome.storage.local.set({ ga_lastActiveDate: today });
    GoogleAnalytics.fireEvent('daily_active', {
      enabled: sync?.enabled !== false,
      display_style: sync?.popupDisplayStyle || 'full',
    });
  } catch (e) {}
}

// 監聽來自 content script 的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!dailyActiveCheckedThisWake && sender?.id === chrome.runtime.id) {
    dailyActiveCheckedThisWake = true;
    maybeFireDailyActive();
  }
  if (request.action === 'trackEvent') {
    if (sender?.id === chrome.runtime.id && typeof request.name === 'string' && ALLOWED_TRACK_EVENTS.has(request.name)) {
      GoogleAnalytics.fireEvent(
        request.name,
        request.params && typeof request.params === 'object' ? request.params : {}
      );
      if (typeof sendResponse === 'function') sendResponse({ ok: true });
    } else if (typeof sendResponse === 'function') {
      sendResponse({ ok: false });
    }
    return false;
  }
  if (request.action === 'chromeTtsSpeak') {
    GoogleAnalytics.fireEvent('tts_play', { engine: 'chromeTts', source: request.source || 'popup' });
    chrome.tts.speak(request.text, {
      lang: request.options.lang || 'zh-HK',
      rate: request.options.rate || 0.9,
      onEvent: (event) => {
        if (event.type === 'end' || event.type === 'interrupted' || event.type === 'cancelled' || event.type === 'error') {
          if (event.type === 'error') {
            console.error('Chrome TTS error:', event.errorMessage);
          }
          if (sender && sender.tab) {
            chrome.tabs.sendMessage(sender.tab.id, { action: 'ttsEnded' }).catch(() => {});
          }
        }
      }
    });
  } else if (request.action === 'edgeTtsSpeak') {
    GoogleAnalytics.fireEvent('tts_play', { engine: 'edgeTts', source: request.source || 'popup' });
    handleEdgeTts(request.text, request.baseUrl, request.rate, sender.tab?.id, request.jyutping, request.sessionId);
  } else if (request.action === 'googleTtsSpeak') {
    GoogleAnalytics.fireEvent('tts_play', { engine: 'googleTts', source: request.source || 'popup' });
    handleGoogleTts(request.text, request.rate, sender.tab?.id, request.sessionId);
  } else if (request.action === 'azureTtsSpeak') {
    GoogleAnalytics.fireEvent('tts_play', { engine: 'azureTts', source: request.source || 'popup' });
    handleAzureTts(request.text, request.azureKey, request.azureRegion, request.azureVoice, request.rate, sender.tab?.id, request.jyutping, request.sessionId);
  } else if (request.action === 'translate') {
    GoogleAnalytics.fireEvent('translate', { type: request.transType || 'bing' });
    handleTranslate(request, sender.tab.id);
  } else if (request.action === 'aiTranslate') {
    GoogleAnalytics.fireEvent('translate', { type: 'ai' });
    handleAiTranslate(request, sender.tab.id);
  } else if (request.action === 'aiTranslateParagraph') {
    GoogleAnalytics.fireEvent('translate', { type: 'ai_paragraph' });
    handleAiTranslateParagraph(request, sender.tab.id);
  } else if (request.action === 'aiTranslateSentenceLang') {
    GoogleAnalytics.fireEvent('translate', { type: 'ai_sentence' });
    handleAiTranslateSentenceLang(request, sender.tab.id);
  } else if (request.action === 'submitFeedback') {
    submitFeedback(request.payload).then((res) => {
      GoogleAnalytics.fireEvent('feedback_submit', { ok: Boolean(res?.ok) });
      sendResponse(res);
    });
    return true; // Keep channel open for async response
  } else if (request.action === 'translateYueDef') {
    GoogleAnalytics.fireEvent('translate', { type: 'yue_def', engine: request.engine || 'bing' });
    handleTranslateYueDef(request, sendResponse);
    return true; // Keep channel open for async response
  } else if (request.action === 'translateTelegramBatch') {
    GoogleAnalytics.fireEvent('translate', { type: 'telegram_batch', engine: request.engine || 'bing' });
    handleTranslateTelegramBatch(request, sendResponse);
    return true; // Keep channel open for async response
  } else if (request.action === 'aiChatQuery') {
    GoogleAnalytics.fireEvent('ai_chat', {
      source: request.source || 'popup',
      turn: Array.isArray(request.history) && request.history.length > 0 ? 'followup' : 'initial',
    });
    handleAiChatQuery(request, sendResponse);
    return true; // Keep channel open
  } else if (request.action === 'openOptionsPage') {
    const hash = request.hash ? (request.hash.startsWith('#') ? request.hash : '#' + request.hash) : '';
    const optionsUrl = chrome.runtime.getURL(`options.html${hash}`);
    chrome.tabs.query({ url: chrome.runtime.getURL('options.html*') }, (tabs) => {
      if (tabs && tabs.length > 0) {
        chrome.tabs.update(tabs[0].id, { url: optionsUrl, active: true });
      } else {
        if (hash) {
          chrome.tabs.create({ url: optionsUrl });
        } else {
          chrome.runtime.openOptionsPage();
        }
      }
    });
  } else if (request.action === 'openWordbook') {
    chrome.tabs.create({ url: chrome.runtime.getURL('wordbook.html') });
  }
});

/**
 * 雲端語音取不到音頻（逾時、離線、伺服器錯誤）時通知發起的分頁，
 * 由 content script 改用系統語音（Web Speech）並收起喇叭動畫；不通知的話朗讀會無聲無息地失敗。
 */
function notifyTtsFailed(tabId, engine, sessionId, error) {
  if (typeof tabId !== 'number') return;
  chrome.tabs.sendMessage(tabId, {
    action: 'ttsFailed',
    engine,
    sessionId,
    reason: error && error.name === 'TimeoutError' ? 'timeout' : 'error',
  }).catch(() => {});
}

// Edge TTS 請求處理
async function handleEdgeTts(text, baseUrl, rate, tabId, jyutping, sessionId = 0) {
  try {
    const blob = await globalThis.JyutEdgeTts.fetchAudio({
      text, baseUrl, rate, jyutping,
      timeoutMs: globalThis.JyutEdgeTts.DEFAULT_TIMEOUT_MS,
    });
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const len = bytes.byteLength;
    const chunkSize = 8192;
    for (let i = 0; i < len; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, len)));
    }
    const base64 = btoa(binary);
    const dataUrl = 'data:audio/mpeg;base64,' + base64;

    chrome.tabs.sendMessage(tabId, {
      action: 'playAudio',
      audioData: dataUrl,
      sessionId: sessionId
    }).catch(err => {
      console.warn('[Background] Failed to send playAudio to tab:', err);
    });
    
  } catch (error) {
    console.error('Edge TTS error:', error);
    notifyTtsFailed(tabId, 'edgeTts', sessionId, error);
  }
}

// Google TTS 請求處理 (Google Translate Cantonese API)
async function handleGoogleTts(text, rate, tabId, sessionId = 0) {
  try {
    const encodedText = encodeURIComponent(text.slice(0, 200));
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=gtx&tl=yue&q=${encodedText}`;

    const response = await fetch(url, { signal: AbortSignal.timeout(globalThis.JyutEdgeTts.DEFAULT_TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`Google TTS error: ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const len = bytes.byteLength;
    const chunkSize = 8192;
    for (let i = 0; i < len; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, len)));
    }
    const base64 = btoa(binary);
    const dataUrl = 'data:audio/mpeg;base64,' + base64;

    chrome.tabs.sendMessage(tabId, {
      action: 'playAudio',
      audioData: dataUrl,
      sessionId: sessionId
    }).catch(err => {
      console.warn('[Background] Failed to send playAudio to tab:', err);
    });

  } catch (error) {
    console.error('Google TTS error:', error);
    notifyTtsFailed(tabId, 'googleTts', sessionId, error);
  }
}

// Azure Speech TTS 請求處理
async function handleAzureTts(text, apiKey, region, voice, rate, tabId, jyutping, sessionId = 0) {
  try {
    voice = voice || 'zh-HK-HiuMaanNeural';
    // Rate: 1.0 = default, convert to SSML percentage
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
        body: ssml,
        signal: AbortSignal.timeout(globalThis.JyutEdgeTts.DEFAULT_TIMEOUT_MS)
      }
    );
    
    if (!response.ok) {
      throw new Error(`Azure TTS error: ${response.status}`);
    }
    
    const blob = await response.blob();
    const reader = new FileReader();
    reader.onloadend = () => {
      chrome.tabs.sendMessage(tabId, {
        action: 'playAudio',
        audioData: reader.result,
        sessionId: sessionId
      }).catch(() => {});
    };
    reader.readAsDataURL(blob);
    
  } catch (error) {
    console.error('Azure TTS error:', error);
    notifyTtsFailed(tabId, 'azureTts', sessionId, error);
  }
}



// ==================== 翻譯功能（免費 API，無需配置） ====================

// 主翻譯處理函數：將粵語同時翻譯成多個語言
async function handleTranslate(request, tabId) {
  const { text, transLang, transLangs } = request;
  
  let targetLangs = [];
  if (transLangs && Array.isArray(transLangs)) {
    targetLangs = transLangs;
  } else if (transLang) {
    if (transLang === 'both') targetLangs = ['zh-Hans', 'en'];
    else if (transLang === 'mandarin') targetLangs = ['zh-Hans'];
    else if (transLang === 'english') targetLangs = ['en'];
    else targetLangs = ['zh-Hans', 'en'];
  } else {
    targetLangs = ['zh-Hans', 'en']; // fallback
  }

  try {
    // 預先確保 token 已獲取，避免多個翻譯請求同時去搶 token
    await getBingAccessToken();
    
    // Bing 原生支持 yue（粵語），並行發送需要的翻譯請求
    const promises = targetLangs.map(lang => translateWithBing(text, 'yue', lang));
    const results = await Promise.all(promises);
    
    const translations = {};
    for (let i = 0; i < targetLangs.length; i++) {
      translations[targetLangs[i]] = results[i];
    }
    
    // 兼容舊版
    const mandarin = translations['zh-Hans'] || null;
    const english = translations['en'] || null;

    chrome.tabs.sendMessage(tabId, {
      action: 'translateResult',
      success: true,
      translations: translations,
      mandarin: mandarin, // fallback compatibility
      english: english // fallback compatibility
    }).catch(() => {});
  } catch (error) {
    console.error('翻譯失敗:', error);
    chrome.tabs.sendMessage(tabId, {
      action: 'translateResult',
      success: false,
      error: error.message
    }).catch(() => {});
  }
}

async function handleBingTranslateSentenceLang(request, tabId) {
  const { text, targetLang, key } = request;
  try {
    await getBingAccessToken();
    const result = await translateWithBing(text, 'yue', targetLang);
    chrome.tabs.sendMessage(tabId, {
      action: 'bingTranslateSentenceLangResult',
      success: true,
      result: result,
      key: key
    }).catch(() => {});
  } catch (error) {
    console.warn('Bing 單語翻譯失敗:', error);
    chrome.tabs.sendMessage(tabId, {
      action: 'bingTranslateSentenceLangResult',
      success: false,
      error: error.message || String(error),
      key: key
    }).catch(() => {});
  }
}

// Bing 翻譯（免費，通過抓取頁面 token 調用）
let bingAccessToken = null;
let bingTokenPromise = null;

// 修復 Chrome MV3 Service Worker 喚醒時常見的 "Failed to fetch" 網路錯誤
async function fetchWithRetry(url, options = {}, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fetch(url, options);
    } catch (error) {
      if (i === retries - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}

async function getBingAccessToken() {
  // 1. 先檢查記憶體中是否有有效的 token
  if (bingAccessToken && (Date.now() - bingAccessToken.tokenTs < bingAccessToken.tokenExpiryInterval)) {
    return bingAccessToken;
  }

  // 2. 如果沒有，嘗試從 storage 讀取（防止 Service Worker 休眠後丟失，省去 1 秒的獲取延遲）
  const stored = await chrome.storage.local.get('bingAccessToken');
  if (stored.bingAccessToken && (Date.now() - stored.bingAccessToken.tokenTs < stored.bingAccessToken.tokenExpiryInterval)) {
    bingAccessToken = stored.bingAccessToken;
    return bingAccessToken;
  }
  
  // 3. 如果已經在獲取中，直接等待同一個 Promise（防止並發請求時抓取多次 token）
  if (bingTokenPromise) {
    return bingTokenPromise;
  }
  
  // 4. 重新發送請求抓取最新 Token
  bingTokenPromise = (async () => {
    try {
      const html = await (await fetchWithRetry('https://www.bing.com/translator')).text();
      const IG = html.match(/IG:"([^"]+)"/)?.[1];
      const IID = html.match(/data-iid="([^"]+)"/)?.[1];
      const paramsMatch = html.match(/params_AbusePreventionHelper\s?=\s?([^\]]+\])/)?.[1];
      
      if (!IG || !paramsMatch) {
        throw new Error('無法獲取 Bing 翻譯 Token');
      }
      
      const [key, token, interval] = JSON.parse(paramsMatch);
      bingAccessToken = { IG, IID, key, token, tokenTs: Date.now(), tokenExpiryInterval: interval, count: 0 };
      
      // 保存到 storage
      await chrome.storage.local.set({ bingAccessToken });
      
      return bingAccessToken;
    } finally {
      bingTokenPromise = null; // 請求完成後清除 Promise
    }
  })();
  
  return bingTokenPromise;
}

async function translateWithBing(text, from, to, retryCount = 0) {
  const { token, key, IG, IID } = await getBingAccessToken();
  
  // Bing 語言代碼映射
  const bingFrom = from === 'auto' ? 'auto-detect' : (from === 'zh-TW' ? 'zh-Hant' : from);
  const bingTo = to === 'zh-TW' ? 'zh-Hant' : to;
  
  const searchParams = new URLSearchParams({ IG, isVertical: '1' });
  if (IID) searchParams.set('IID', IID + '.' + bingAccessToken.count++);
  
  const response = await fetchWithRetry(`https://www.bing.com/ttranslatev3?${searchParams}`, {
    method: 'POST',
    body: new URLSearchParams({ text, fromLang: bingFrom, to: bingTo, token, key })
  });
  
  if (!response.ok) {
    throw new Error(`Bing Translate 錯誤 (${response.status})`);
  }
  
  const data = await response.json();
  if (data && data[0] && data[0].translations && data[0].translations[0]) {
    return data[0].translations[0].text;
  }

  // Token 失效或被拒絕 (Bing 有時返回 200 OK，但內容是 statusCode: 401 等)
  if (data && data.statusCode) {
    bingAccessToken = null; // 清除失效的 Token
    chrome.storage.local.remove('bingAccessToken'); // 從 storage 中也清除
    if (retryCount === 0) {
      dlog('Bing Token expired or invalid, retrying...', data);
      return translateWithBing(text, from, to, 1); // 重試一次
    }
    throw new Error(`Bing API Error: ${data.errorMessage || data.statusCode}`);
  }

  throw new Error(`Bing Translate 返回空結果: ${JSON.stringify(data)}`);
}

// ==================== 粵語釋義多引擎高可用翻譯 ====================

async function translateWithGoogleGtx(text, to) {
  let googleTo = to || 'zh-CN';
  if (to === 'zh-Hans' || to === 'zh-CN') googleTo = 'zh-CN';
  else if (to === 'zh-Hant' || to === 'zh-TW' || to === 'zh-HK') googleTo = 'zh-TW';

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${googleTo}&dt=t&q=${encodeURIComponent(text)}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!resp.ok) throw new Error(`Google GTX HTTP ${resp.status}`);
  const data = await resp.json();
  if (data && data[0] && Array.isArray(data[0])) {
    const res = data[0].map(item => item[0]).filter(Boolean).join('');
    if (res) return res;
  }
  throw new Error('Google GTX empty');
}

async function translateWithGoogleDict(text, to) {
  let googleTo = to || 'zh-CN';
  if (to === 'zh-Hans' || to === 'zh-CN') googleTo = 'zh-CN';
  else if (to === 'zh-Hant' || to === 'zh-TW' || to === 'zh-HK') googleTo = 'zh-TW';

  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${googleTo}&q=${encodeURIComponent(text)}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!resp.ok) throw new Error(`Google Dict HTTP ${resp.status}`);
  const data = await resp.json();
  if (Array.isArray(data) && data[0]) {
    const res = Array.isArray(data[0]) ? data[0][0] : data[0];
    if (res && typeof res === 'string') return res;
  }
  throw new Error('Google Dict empty');
}

async function translateWithMyMemory(text, to) {
  let target = to || 'zh-CN';
  if (target === 'zh-Hans') target = 'zh-CN';
  else if (target === 'zh-Hant' || target === 'zh-HK') target = 'zh-TW';
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=zh-HK|${target}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!resp.ok) throw new Error(`MyMemory HTTP ${resp.status}`);
  const data = await resp.json();
  if (data && data.responseData && data.responseData.translatedText) {
    return data.responseData.translatedText;
  }
  throw new Error('MyMemory empty');
}

async function translateWithWebEngines(text, targetLang) {
  // 優先 1: Google GTX
  try {
    return await translateWithGoogleGtx(text, targetLang);
  } catch (e1) {
    console.warn('[Translate] Google GTX failed:', e1.message);
  }
  // 優先 2: Google Dict API
  try {
    return await translateWithGoogleDict(text, targetLang);
  } catch (e2) {
    console.warn('[Translate] Google Dict failed:', e2.message);
  }
  // 優先 3: MyMemory
  try {
    return await translateWithMyMemory(text, targetLang);
  } catch (e3) {
    console.warn('[Translate] MyMemory failed:', e3.message);
  }
  // 優先 4: Bing
  try {
    return await translateWithBing(text, 'yue', targetLang);
  } catch (e4) {
    console.warn('[Translate] Bing failed:', e4.message);
  }
  throw new Error('所有翻譯引擎均未返回有效結果');
}

// 處理粵語 [粵] 釋義翻譯
async function handleTranslateYueDef(request, sendResponse) {
  try {
    const text = (request.text || '').replace(/<[^>]+>/g, '').trim();
    const targetLang = request.targetLang || 'zh-Hans';
    const engine = request.engine || 'google'; // 'google', 'bing', 'ai'
    
    if (!text) {
      sendResponse({ success: false, error: 'Empty text' });
      return;
    }
    
    let result = '';
    
    if (engine === 'ai') {
      try {
        const settings = await new Promise(resolve => {
          chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel'], resolve);
        });
        if (settings.aiBaseUrl && settings.aiApiKey && settings.aiModel) {
          const langNameMap = {
            'zh-Hans': '简体中文',
            'zh-CN': '简体中文',
            'zh-Hant': '繁體中文書面語',
            'zh-TW': '繁體中文書面語',
            'zh-HK': '繁體中文書面語',
            'en': 'English',
            'ja': '日本語',
            'ko': '한국어'
          };
          const langName = langNameMap[targetLang] || targetLang;
          const prompt = `Translate the following Cantonese definition accurately and naturally into ${langName}. Return ONLY the direct translation without extra quotes, explanation, or prefix:\n\n${text}`;
          
          const aiUrl = settings.aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
          const aiResp = await fetch(aiUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${settings.aiApiKey}`
            },
            body: JSON.stringify({
              model: settings.aiModel,
              messages: [
                { role: 'system', content: 'You are an expert translator specializing in Cantonese.' },
                { role: 'user', content: prompt }
              ],
              temperature: 0.3
            }),
            signal: AbortSignal.timeout(6000)
          });
          if (aiResp.ok) {
            const aiData = await aiResp.json();
            result = aiData.choices?.[0]?.message?.content?.trim();
          }
        }
      } catch (aiErr) {
        console.warn('AI translation failed for Yue def, fallback to Web translation:', aiErr);
      }
    }
    
    // Fallback or default to multi-engine web translation
    if (!result) {
      result = await translateWithWebEngines(text, targetLang);
    }
    
    sendResponse({ success: true, translation: result });
  } catch (err) {
    console.error('handleTranslateYueDef error:', err);
    sendResponse({ success: false, error: err.message || String(err) });
  }
}

// 處理 Telegram Web 粵語對話氣泡批量翻譯（明確指定源語言為 yue，避免繁體粵語被 auto-detect 誤判為普通話而原樣返回）
async function translateOneCantoneseMessage(text, targetLang) {
  try {
    return await translateWithBing(text, 'yue', targetLang);
  } catch (bingErr) {
    dlog('[Telegram Translate] Bing yue failed, falling back to multi-engine:', bingErr?.message);
    return await translateWithWebEngines(text, targetLang);
  }
}

async function handleTranslateTelegramBatch(request, sendResponse) {
  try {
    const rawItems = Array.isArray(request.items) ? request.items.slice(0, 10) : [];
    const targetLang = request.targetLang || 'zh-Hans';
    const engine = request.engine === 'ai' ? 'ai' : 'bing';

    const items = rawItems
      .map((item) => ({
        id: String(item?.id || ''),
        text: String(item?.text || '').trim(),
        replyContext: String(item?.replyContext || '').trim().slice(0, 200),
        glossaryHints: Array.isArray(item?.glossaryHints) ? item.glossaryHints.slice(0, 6) : [],
      }))
      .filter((item) => item.id && item.text);

    if (items.length === 0) {
      sendResponse({ success: true, translations: {} });
      return;
    }

    const translations = {};

    // 可選 AI 語境翻譯（僅當用戶在選項頁自行配置並選擇 AI 段落引擎時啟用；未配置或失敗時自動回退至免費內置引擎）
    if (engine === 'ai') {
      try {
        const settings = await chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel']);
        if (settings.aiBaseUrl && settings.aiApiKey && settings.aiModel) {
          const langLabelMap = {
            'zh-Hans': '简体中文（现代标准汉语/普通话）',
            'zh-CN': '简体中文（现代标准汉语/普通话）',
            'zh-Hant': '繁體中文（現代標準漢語書面語）',
            'zh-TW': '繁體中文（現代標準漢語書面語）',
            'zh-HK': '繁體中文（現代標準漢語書面語）',
            en: 'English',
            ja: '日本語',
            ko: '한국어',
          };
          const targetLabel = langLabelMap[targetLang] || targetLang;
          const payloadForAi = items.map((it, idx) => {
            const obj = { index: idx, text: it.text };
            if (it.replyContext) obj.replyTo = it.replyContext;
            if (it.glossaryHints.length > 0) obj.glossary = it.glossaryHints;
            return obj;
          });

          const prompt = `Translate each Cantonese chat message in the JSON array below into natural, idiomatic ${targetLabel}.
Rules:
1. "replyTo" and "glossary" are read-only context to disambiguate slang/idioms (e.g. 去馬 = go ahead/take action); translate ONLY "text".
2. Preserve line breaks (\\n), emojis, @mentions, and English technical terms (e.g. Wiki, vibe writing, AI).
3. Return ONLY valid JSON in the exact format: {"results":[{"index":0,"translation":"..."}]} with no markdown explanation.

Input:
${JSON.stringify(payloadForAi)}`;

          const aiUrl = settings.aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
          const aiResp = await fetch(aiUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${settings.aiApiKey}`,
            },
            body: JSON.stringify({
              model: settings.aiModel,
              messages: [
                { role: 'system', content: 'You are a native Cantonese-to-Mandarin/English chat translator. Output strict JSON only.' },
                { role: 'user', content: prompt },
              ],
              temperature: 0.2,
            }),
            signal: AbortSignal.timeout(9000),
          });

          if (aiResp.ok) {
            const aiData = await aiResp.json();
            let rawContent = aiData.choices?.[0]?.message?.content?.trim() || '';
            rawContent = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
            const parsed = JSON.parse(rawContent);
            const arr = Array.isArray(parsed?.results) ? parsed.results : Array.isArray(parsed) ? parsed : [];
            for (const row of arr) {
              const idx = Number(row?.index);
              const tr = typeof row?.translation === 'string' ? row.translation.trim() : '';
              if (Number.isInteger(idx) && idx >= 0 && idx < items.length && tr) {
                translations[items[idx].id] = tr;
              }
            }
          }
        }
      } catch (aiErr) {
        console.warn('[Telegram Translate] AI batch failed, falling back to Bing yue:', aiErr?.message || aiErr);
      }
    }

    const remaining = items.filter((it) => !translations[it.id]);
    if (remaining.length > 0) {
      await getBingAccessToken().catch(() => null);
      await Promise.all(
        remaining.map(async (it) => {
          try {
            const res = await translateOneCantoneseMessage(it.text, targetLang);
            if (res && res.trim()) {
              translations[it.id] = res.trim();
            }
          } catch (itemErr) {
            console.warn('[Telegram Translate] Item failed:', itemErr?.message || itemErr);
          }
        })
      );
    }

    sendResponse({ success: true, translations });
  } catch (err) {
    console.error('handleTranslateTelegramBatch error:', err);
    sendResponse({ success: false, error: err.message || String(err) });
  }
}

// ==================== AI 語境翻譯 ====================

async function getDefaultPrompt(lang) {
  try {
    const res = await fetch(chrome.runtime.getURL(localeMessagesPath(lang)));
    const data = await res.json();
    return data.optAIDefaultPrompt?.message || '';
  } catch (err) {
    console.error('Failed to load default prompt:', err);
    return '';
  }
}

async function handleAiTranslate(request, tabId) {
  const { word, sentence } = request;
  
  try {
    // 從 storage 讀取 AI 設定與獨立的 AI 解說語言偏好
    const [settings, syncSettings] = await Promise.all([
      chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel', 'aiPrompt', 'uiLang', 'extensionLang']),
      chrome.storage.sync.get(['aiExplainLang']),
    ]);
    const { aiBaseUrl, aiApiKey, aiModel, aiPrompt } = settings;
    
    if (!aiBaseUrl || !aiApiKey || !aiModel) {
      throw new Error('請先在設定頁面配置 AI 翻譯');
    }
    
    const currentUi = resolveUiLang(settings.uiLang, settings.extensionLang);
    const explainLang = resolveAiExplainLang({ aiExplainLang: syncSettings.aiExplainLang, uiLang: currentUi });
    const langMap = {
      'zh-HK': '繁體中文（現代標準漢語書面語）',
      'zh-TW': '繁體中文（現代標準漢語書面語）',
      yue: '地道香港廣東話口語（繁體粵文，例如使用「係、嘅、喺、唔、咁、呢個」等自然口語表達）',
      'zh-CN': '簡體中文',
      en: 'English',
      ja: '日本語',
      ko: '한국어',
    };
    const targetLang = langMap[explainLang] || '繁體中文';
    let promptTemplate = aiPrompt ? aiPrompt.trim() : '';
    if (!promptTemplate) {
      const dynamicDefault = await getDefaultPrompt(explainLang);
      promptTemplate = dynamicDefault || `你是一個粵語語言專家。用戶在閱讀粵語文章時選中了一個詞語，請根據上下文語境，用{targetLang}簡要解釋這個詞在句中的具體含義（1-2句話）。只需要回覆解釋內容本身，不需要任何格式標記。

【詞語】{word}
【句子】{sentence}`;
    }

    const prompt = promptTemplate
      .replace(/{targetLang}/g, targetLang)
      .replace(/\${targetLang}/g, targetLang)
      .replace(/{word}/g, word)
      .replace(/\${word}/g, word)
      .replace(/{sentence}/g, sentence)
      .replace(/\${sentence}/g, sentence);
    
    const url = aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${aiApiKey}`
      },
      body: JSON.stringify({
        model: aiModel,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 200,
        temperature: 0.3
      })
    });
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API 錯誤 (${response.status}): ${errText.substring(0, 100)}`);
    }
    
    const data = await response.json();
    const explanation = data.choices?.[0]?.message?.content?.trim() || '';
    
    if (!explanation) {
      throw new Error('AI 返回空結果');
    }
    
    chrome.tabs.sendMessage(tabId, {
      action: 'aiTranslateResult',
      success: true,
      explanation: explanation,
      word: word
    }).catch(() => {});
  } catch (error) {
    console.warn('AI 翻譯失敗:', error.message || error);
    chrome.tabs.sendMessage(tabId, {
      action: 'aiTranslateResult',
      success: false,
      error: error.message || String(error),
      word: word
    }).catch(() => {});
  }
}

// 點擊語言標籤，使用 AI 反向翻譯句子
async function handleAiTranslateSentenceLang(request, tabId) {
  const { text, targetLang, key } = request;
  
  try {
    if (!text || !text.trim()) {
      throw new Error('未獲取到需要翻譯的原文內容');
    }
    
    const settings = await chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel']);
    const { aiBaseUrl, aiApiKey, aiModel } = settings;
    
    if (!aiBaseUrl || !aiApiKey || !aiModel) {
      throw new Error('請先在設定頁面配置自定義 AI');
    }
    
    const langPromptMap = {
      'zh-Hans': '現代標準漢語（普通話/簡體中文）',
      'zh-CN': '現代標準漢語（普通話/簡體中文）',
      'zh-Hant': '現代標準漢語（繁體中文）',
      'zh-TW': '現代標準漢語（繁體中文）',
      'zh-HK': '現代標準漢語（繁體中文）',
      'en': '英文（English）',
      'ja': '日文（日本語）',
      'ko': '韓文（한국어）'
    };
    const targetLanguage = langPromptMap[key] || targetLang || '現代標準漢語（普通話）';

    const prompt = `你是一個專業的翻譯。請將以下粵語（廣東話）文字精確翻譯成${targetLanguage}，只輸出翻譯結果本身，不要任何額外解釋。
原文：
${text}`;
    
    const url = aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${aiApiKey}`
      },
      body: JSON.stringify({
        model: aiModel,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 500,
        temperature: 0.3
      })
    });
    
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API 錯誤 (${response.status}): ${errText.substring(0, 100)}`);
    }
    
    const data = await response.json();
    let translation = data.choices?.[0]?.message?.content?.trim() || '';
    
    // 清理 markdown 標記
    translation = translation.replace(/^\`\`\`(?:html|text)?\\s*/i, '').replace(/\\s*\`\`\`$/i, '').trim();
    
    if (!translation) {
      throw new Error('AI 返回空結果');
    }
    
    chrome.tabs.sendMessage(tabId, {
      action: 'aiTranslateSentenceLangResult',
      success: true,
      key: key,
      translation: translation
    }).catch(() => {});
  } catch (error) {
    console.warn('AI 反向翻譯失敗:', error.message || error);
    chrome.tabs.sendMessage(tabId, {
      action: 'aiTranslateSentenceLangResult',
      success: false,
      key: key,
      error: error.message || String(error)
    }).catch(() => {});
  }
}

// 段落整段翻譯成粵語。AI 模式改為純文字輸出，Bing 模式維持 HTML 替換。
async function handleAiTranslateParagraph(request, tabId) {
  const { html, textContent, id } = request;

  const reply = (payload) => {
    chrome.tabs.sendMessage(tabId, {
      action: 'aiTranslateParagraphResult',
      id,
      ...payload
    }).catch(() => {});
  };

  try {
    const settings = await chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel', 'uiLang', 'extensionLang']);
    const syncSettings = await chrome.storage.sync.get([
      'paragraphTransEngine',
      'paragraphTransDirection',
      'contrastTargetLang',
      'zhScript',
    ]);
    const engine = syncSettings.paragraphTransEngine || 'bing';
    const direction =
      request.direction && request.direction !== 'auto'
        ? request.direction
        : syncSettings.paragraphTransDirection && syncSettings.paragraphTransDirection !== 'auto'
          ? syncSettings.paragraphTransDirection
          : 'yue_to_target';
    const uiLang = resolveUiLang(settings.uiLang, settings.extensionLang);
    const fallbackContrastTarget = resolveContrastTargetLang({
      contrastTargetLang: syncSettings.contrastTargetLang,
      uiLang,
      zhScript: syncSettings.zhScript,
    });
    const { aiBaseUrl, aiApiKey, aiModel } = settings;

    if (!html || !html.trim()) {
      throw new Error('沒有可翻譯的內容');
    }

    // 移除多餘的 HTML 屬性 (保留 href) 以大幅縮減字元數，避免觸發 Bing 1000 字元限制，同時為 AI 省 Token
    let cleanHtml = html.replace(/<([a-z0-9]+)([^>]*)>/gi, (match, tag, attrs) => {
      const t = tag.toLowerCase();
      // 完整保留媒體標籤的所有屬性（如 src, class, alt, width）
      if (['img', 'iframe', 'video', 'audio', 'source'].includes(t)) {
        return match;
      }
      if (t === 'a') {
        const hrefMatch = attrs.match(/href=(["'])(.*?)\1/i);
        if (hrefMatch) return `<a href="${hrefMatch[2]}">`;
        return `<a>`;
      }
      return `<${tag}>`;
    });

    const explicitSourceLang =
      request.sourceLang || (direction === 'yue_to_target' ? 'yue' : 'auto');

    if (engine === 'bing') {
      await getBingAccessToken();

      let bingTarget = request.targetLang || 'yue';
      if ((!request.targetLang || request.targetLang === 'yue') && direction === 'yue_to_target') {
        bingTarget = fallbackContrastTarget;
      }

      if (cleanHtml.length > 950) {
        // 段落過長，使用句子分割法分段請求
        const chunks = cleanHtml.split(/(?<=[。！？\n])(?![^<]*>)/);
        let currentBatch = '';
        const batches = [];
        for (const chunk of chunks) {
          if (currentBatch.length + chunk.length > 950) {
            if (currentBatch) batches.push(currentBatch);
            currentBatch = chunk;
          } else {
            currentBatch += chunk;
          }
        }
        if (currentBatch) batches.push(currentBatch);

        // 並行翻譯所有分段
        const promises = batches.map(batch => translateWithBing(batch, explicitSourceLang, bingTarget));
        const results = await Promise.all(promises);
        
        reply({ success: true, html: results.join('') });
        return;
      }

      // 使用 Bing 進行極速段落翻譯（顯式傳入 yue / zh-Hans / zh-Hant，避免繁體粵語被 auto 誤判不翻譯）
      const result = await translateWithBing(cleanHtml, explicitSourceLang, bingTarget);
      if (!result) {
        throw new Error('Bing Translate 返回空結果');
      }
      reply({ success: true, html: result });
      return;
    }

    // AI 翻譯邏輯
    if (!aiBaseUrl || !aiApiKey || !aiModel) {
      throw new Error('請先在設定頁面配置 AI 翻譯');
    }

    let targetLangPromptLabel = '簡體中文（現代標準漢語/普通話）';
    const resolvedAiTarget =
      direction === 'yue_to_target' && (!request.targetLang || request.targetLang === 'yue')
        ? fallbackContrastTarget
        : (request.targetLang || fallbackContrastTarget);
    switch (resolvedAiTarget) {
      case 'zh-CN':
      case 'zh-Hans': targetLangPromptLabel = '簡體中文（普通話/國語）'; break;
      case 'zh-Hant':
      case 'zh-TW':
      case 'zh-HK': targetLangPromptLabel = '繁體中文（現代標準漢語書面語）'; break;
      case 'en': targetLangPromptLabel = 'English (英語)'; break;
      case 'ja': targetLangPromptLabel = '日本語 (日語)'; break;
      case 'ko': targetLangPromptLabel = '한국어 (韓語)'; break;
      default: targetLangPromptLabel = '簡體中文（普通話/國語）'; break;
    }

    let prompt = '';
    if (direction === 'target_to_yue') {
      prompt = `你是一位地道香港粵語（廣東話）母語翻譯專家。請將下面這段文字（可能是普通話、繁體書面語或外語）翻譯成自然、生動的地道香港粵語口語（使用「係、嘅、咗、冇、唔、佢、呢個、幾時」等地道口語表達，不要保留書面語「的、了、不是、沒有、他們」）。

嚴格要求：
1. 只輸出翻譯後的結果本身，不要任何前後綴或解釋。
2. 保持原文的 HTML 標籤結構完全不變（包括標籤及其屬性），只翻譯純文字內容。

待翻譯內容：
${cleanHtml}`;
    } else {
      prompt = `你是一位專業的粵語（廣東話）語言專家和翻譯家。請將下面這段粵語（廣東話）文字翻譯成流暢、通順且自然的【${targetLangPromptLabel}】。

嚴格要求：
1. 只輸出翻譯後的結果本身，不要任何前後綴或解釋。
2. 保持原文的 HTML 標籤結構完全不變（包括標籤及其屬性），只翻譯純文字內容。

待翻譯內容：
${cleanHtml}`;
    }

    const url = aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${aiApiKey}`
      },
      body: JSON.stringify({
        model: aiModel,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 2000,
        temperature: 0.3
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API 錯誤 (${response.status}): ${errText.substring(0, 100)}`);
    }

    const data = await response.json();
    let result = data.choices?.[0]?.message?.content?.trim() || '';

    // 去除模型可能加上的 markdown 圍欄
    result = result.replace(/^```(?:html|text)?\s*/i, '').replace(/\s*```$/i, '').trim();

    if (!result) {
      throw new Error('AI 返回空結果');
    }

    reply({ success: true, html: result, isPlainText: true });
  } catch (error) {
    console.warn('段落翻譯失敗:', error.message || error);
    reply({ success: false, error: error.message || String(error) });
  }
}

// ==================== 快捷鍵命令 ====================
chrome.commands.onCommand.addListener((command) => {
  dlog('[Background] Received command:', command);
  if (command === 'inspect-ruby') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      dlog('[Background] Found active tabs:', tabs);
      if (tabs.length > 0) {
        dlog('[Background] Sending toggleRuby message to tab:', tabs[0].id);
        chrome.tabs.sendMessage(tabs[0].id, { action: 'toggleRuby', trigger: 'shortcut' }).catch(err => {
          // Do not use console.error here as it triggers extension error badges for chrome:// URLs or unrefreshed tabs
          console.warn('[Background] Failed to send toggleRuby message (page might need refresh or is a chrome:// URL):', err.message);
        });
      }
    });
  } else if (command === 'toggle-full-translate') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs.length > 0) {
        chrome.tabs.sendMessage(tabs[0].id, { action: 'toggleFullTranslate', trigger: 'shortcut' }).catch(err => {
          console.warn('[Background] Failed to send toggleFullTranslate message:', err.message);
        });
      }
    });
  }
});

// ==================== 快捷開關 (單擊圖標) ====================

chrome.action.onClicked.addListener(async (tab) => {
  const result = await chrome.storage.sync.get(['enabled']);
  // 默認為 true
  const isCurrentlyEnabled = result.enabled !== false;
  const newEnabledState = !isCurrentlyEnabled;

  await setExtensionState(newEnabledState);
});

// 啟動或安裝時初始化
chrome.runtime.onStartup.addListener(() => {
  initState();
  rebuildContextMenus();
});
chrome.runtime.onInstalled.addListener((details) => {
  // 建立右鍵選單（工具列圖標頂層 6 項 + 網頁右鍵子選單），文案按擴展介面語言
  rebuildContextMenus();

  initState();

  // 記錄安裝 / 升級事件
  try {
    if (details?.reason === 'install') {
      GoogleAnalytics.fireEvent('ext_lifecycle', { reason: 'install' });
    } else if (details?.reason === 'update') {
      GoogleAnalytics.fireEvent('ext_lifecycle', {
        reason: 'update',
        prev_version: String(details.previousVersion || 'unknown'),
      });
    }
  } catch (e) {}

  // 安裝：開啟設定引導頁；版本升級：開啟獨立的「最新功能」介紹頁（見 install-notice.js）
  try {
    const currentVersion = chrome.runtime.getManifest().version;
    const { page } = installNoticeAction(details, currentVersion);
    if (page) chrome.tabs.create({ url: chrome.runtime.getURL(page) });
  } catch (err) {
    console.error('Failed to open install/update page:', err);
  }
});

// 監聽右鍵選單點擊
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  // 工具列與網頁選單的項目 id 不同，統一對應到同一個指令
  const command = menuCommand(info.menuItemId);
  if (command === 'toggle') {
    const result = await chrome.storage.sync.get(['enabled']);
    const newEnabledState = !(result.enabled !== false);
    await setExtensionState(newEnabledState);
  } else if (command === 'toggle-ruby') {
    if (tab && tab.id) {
      const options = info.frameId !== undefined ? { frameId: info.frameId } : {};
      chrome.tabs.sendMessage(tab.id, { action: 'toggleRuby', trigger: 'context_menu' }, options).catch(() => {});
    }
  } else if (command === 'toggle-full-translate') {
    if (tab && tab.id) {
      const options = info.frameId !== undefined ? { frameId: info.frameId } : {};
      chrome.tabs.sendMessage(tab.id, { action: 'toggleFullTranslate', trigger: 'context_menu' }, options).catch(() => {});
    }
  } else if (command === 'mode-full') {
    await chrome.storage.sync.set({ popupDisplayStyle: 'full' });
    GoogleAnalytics.fireEvent('change_setting_context', { setting: 'popupDisplayStyle', value: 'full' });
  } else if (command === 'mode-compact') {
    await chrome.storage.sync.set({ popupDisplayStyle: 'compact' });
    GoogleAnalytics.fireEvent('change_setting_context', { setting: 'popupDisplayStyle', value: 'compact' });
  } else if (command === 'mode-ruby') {
    await chrome.storage.sync.set({ popupDisplayStyle: 'ruby' });
    GoogleAnalytics.fireEvent('change_setting_context', { setting: 'popupDisplayStyle', value: 'ruby' });
  } else if (command === 'open-settings') {
    chrome.runtime.openOptionsPage();
  } else if (command === 'open-wordbook') {
    chrome.tabs.create({ url: chrome.runtime.getURL('wordbook.html') });
  } else if (command === 'add-to-wordbook') {
    // 將選中的文字發送到 content script 以加入生詞本
    if (tab && tab.id && info.selectionText) {
      chrome.tabs.sendMessage(tab.id, {
        action: 'addToWordbook',
        text: info.selectionText
      }).catch(() => {});
    }
  }
});

// 監聽來自選項頁面的狀態改變
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync') {
    if (changes.enabled !== undefined) {
      const isEnabled = changes.enabled.newValue !== false;
      updateActionBadge(isEnabled);
      updateContextMenuState(isEnabled, null);
    }
    if (changes.popupDisplayStyle !== undefined) {
      updateContextMenuState(null, changes.popupDisplayStyle.newValue);
    }
  }
  // 擴展介面語言改變：即時更新所有右鍵選單文案
  if (namespace === 'local' && (changes.uiLang !== undefined || changes.extensionLang !== undefined)) {
    refreshContextMenus();
  }
});

// 初始化狀態
async function initState() {
  const result = await chrome.storage.sync.get(['enabled', 'popupDisplayStyle']);
  const isEnabled = result.enabled !== false;
  const displayStyle = result.popupDisplayStyle || 'full';
  updateActionBadge(isEnabled);
  updateContextMenuState(isEnabled, displayStyle);
  maybeFireDailyActive();
}

// 統一設置擴展狀態（保存、更新 UI、通知 Tab）
async function setExtensionState(isEnabled) {
  // 保存新狀態
  await chrome.storage.sync.set({ enabled: isEnabled });

  // 更新圖標 badge 和右鍵選單
  updateActionBadge(isEnabled);
  updateContextMenuState(isEnabled, null);

  // 記錄開關事件
  GoogleAnalytics.fireEvent('toggle_extension', { enabled: isEnabled });

  // 通知所有標籤頁更新狀態
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    try {
      chrome.tabs.sendMessage(t.id, {
        action: 'toggleEnabled',
        enabled: isEnabled
      }).catch(() => {}); // 忽略無法接收消息的頁面
    } catch (e) {}
  }
}

// ── 右鍵選單（定義見 context-menus.js）──

/** 讀取目前語言、開關與懸浮窗樣式，並載入對應語言的選單文案 */
async function getContextMenuState() {
  const [local, sync] = await Promise.all([
    chrome.storage.local.get(['uiLang', 'extensionLang']),
    chrome.storage.sync.get(['enabled', 'popupDisplayStyle']),
  ]);
  const lang = resolveUiLang(local.uiLang, local.extensionLang);
  const t = await loadMenuTranslator(lang, { getURL: (p) => chrome.runtime.getURL(p) });
  return { t, state: { enabled: sync.enabled !== false, displayStyle: sync.popupDisplayStyle || 'full' } };
}

// 依序執行，避免安裝 / 啟動 / 語言切換同時觸發時重複建立同一個 id
let contextMenuQueue = Promise.resolve();
function enqueueContextMenuTask(task) {
  contextMenuQueue = contextMenuQueue.then(task).catch((e) => console.warn('[ContextMenu]', e));
  return contextMenuQueue;
}

/** 清空後重新建立全部選單（安裝、更新、瀏覽器啟動時） */
function rebuildContextMenus() {
  return enqueueContextMenuTask(async () => {
    const { t, state } = await getContextMenuState();
    await chrome.contextMenus.removeAll();
    for (const item of buildContextMenuItems(t, state)) {
      chrome.contextMenus.create(item, () => void chrome.runtime.lastError);
    }
  });
}

/** 更新全部選單的文案與勾選狀態（語言、開關、樣式改變時） */
function refreshContextMenus() {
  return enqueueContextMenuTask(async () => {
    const { t, state } = await getContextMenuState();
    await Promise.all(contextMenuUpdates(t, state).map(([id, props]) =>
      chrome.contextMenus.update(id, props).catch(() => {})));
  });
}

// 舊呼叫點保留的介面：狀態已寫入 storage，直接按最新設定刷新兩組選單
function updateContextMenuState(_isEnabled, _displayStyle) {
  refreshContextMenus();
}

function updateActionBadge(isEnabled) {
  chrome.action.setBadgeText({ text: '' });
  if (isEnabled) {
    // 啟用時不顯示文字角標，僅使用彩色圖標
    chrome.action.setIcon({
      path: {
        "16": "icon_action_16.png",
        "32": "icon_action_32.png",
        "48": "icon_action_48.png",
        "128": "icon_action_128.png"
      }
    });
  } else {
    // 停用時不顯示文字角標，僅顯示灰色圖標
    chrome.action.setIcon({
      path: {
        "16": "icon_action_gray_16.png",
        "32": "icon_action_gray_32.png",
        "48": "icon_action_gray_48.png",
        "128": "icon_action_gray_128.png"
      }
    });
  }
}

// ==================== AI 隨身問答 ====================

async function handleAiChatQuery(request, sendResponse) {
  const { word, sentence, originalTranslation, question, history, systemPrompt } = request;
  dlog('[AI Chat Background] Received query request:', { word, question, historyLength: history?.length });

  try {
    const [settings, syncSettings] = await Promise.all([
      chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel', 'uiLang', 'extensionLang', 'aiCustomSystemPrompt']),
      chrome.storage.sync.get(['aiExplainLang']),
    ]);
    const { aiBaseUrl, aiApiKey, aiModel, aiCustomSystemPrompt } = settings;

    dlog('[AI Chat Background] Settings loaded:', { aiBaseUrl, aiModel, hasApiKey: !!aiApiKey });

    if (!aiBaseUrl || !aiApiKey || !aiModel) {
      console.warn('[AI Chat Background] AI API configuration missing');
      throw new Error('請先在設定頁面配置 AI 翻譯');
    }

    const currentUi = resolveUiLang(settings.uiLang, settings.extensionLang);
    const explainLang = resolveAiExplainLang({ aiExplainLang: syncSettings.aiExplainLang, uiLang: currentUi });
    const langMap = {
      'zh-HK': '繁體中文（現代標準漢語書面語）',
      'zh-TW': '繁體中文（現代標準漢語書面語）',
      yue: '地道香港廣東話口語（繁體粵文）',
      'zh-CN': '簡體中文',
      en: 'English',
      ja: '日本語',
      ko: '한국어',
    };
    const targetLang = langMap[explainLang] || '繁體中文';

    const messages = [];

    // System instruction (Custom Prompt if configured, else localized default)
    let effectivePrompt = (systemPrompt || aiCustomSystemPrompt || '').trim();
    if (effectivePrompt && (effectivePrompt.includes('"answer"') || effectivePrompt.includes('JSON 格式') || effectivePrompt.includes('"terms"'))) {
      effectivePrompt = '';
    }

    if (effectivePrompt) {
      messages.push({
        role: 'system',
        content: effectivePrompt.replace(/\{targetLang\}/g, targetLang).replace(/\{word\}/g, word || '')
      });
    } else {
      let defaultSystemPrompt = '';
      if (explainLang === 'en') {
        defaultSystemPrompt = `You are an expert in Cantonese linguistics. Please explain and answer the user's questions about the selected Cantonese words or sentences entirely in English. All definitions, meanings, and explanations must be 100% written in English (keep Cantonese characters and Jyutping romanization intact). Output clear Markdown format without JSON.`;
      } else if (explainLang === 'ko') {
        defaultSystemPrompt = `당신은 광둥어 언어 전문가입니다. 선택한 광둥어 단어나 문장에 대한 사용자의 질문에 모든 설명과 뜻풀이를 반드시 100% 한국어로 작성해 주세요 (광둥어 단어와 粤拼 발음은 그대로 유지하되, 모든 해설과 의미는 반드시 한국어로 작성해야 합니다). 깔끔한 Markdown 형식으로 답변하고 JSON은 출력하지 마세요.`;
      } else if (explainLang === 'ja') {
        defaultSystemPrompt = `あなたは広東語の言語専門家です. 選択された広東語の単語や文章に関する質問について、すべての解説と意味の説明を必ず100%日本語で回答してください（広東語の単語と発音記号はそのまま維持し、解説と意味は日本語で分かりやすく説明してください）。Markdown形式で自然に出力し、JSONは出力しないでください。`;
      } else if (explainLang === 'zh-CN') {
        defaultSystemPrompt = `你是一个粤语语言专家。请用规范的简体中文为用户解答关于选中字词或句子的疑问，所有词义解析、说明文字均使用简体中文输出（粤语字词及拼音音标保持原文）。解答要简明扼要、准确可靠。请直接使用 Markdown 格式，不要输出 JSON 代码。`;
      } else if (explainLang === 'yue') {
        defaultSystemPrompt = `你係一位地道香港粵語（廣東話）語言專家。唔該全程用自然、親切、地道嘅香港廣東話口語（繁體粵文，例如「係、嘅、喺、唔、咁、呢個、點解」等日常表達，唔好用書面語「的、是、在、不」）幫用戶解答關於揀中字詞或者句子嘅疑問（粵拼標音保持原樣）。講解要簡明扼要、準確可靠。直接使用 Markdown 格式回覆，唔好輸出 JSON 代碼。`;
      } else {
        defaultSystemPrompt = `你是一個粵語語言專家。請用繁體中文（標準書面語）為用戶解答關於選中字詞或句子的疑問，所有詞義解析與說明文字均使用繁體中文輸出（粵語字詞及拼音音標保持原文）。解答要簡明扼要、準確可靠。請直接使用 Markdown 格式，不要輸出 JSON 代碼。`;
      }
      messages.push({
        role: 'system',
        content: defaultSystemPrompt
      });
    }

    // Conversation history
    if (history && Array.isArray(history)) {
      for (const msg of history) {
        messages.push({
          role: msg.role,
          content: msg.content
        });
      }
    }

    // New user question: Send selected phrase, context sentence, and question together to the AI
    let userMsg = '';
    let labelWord = '選中短語';
    let labelSentence = '所在句子';
    let labelQuestion = '問題';
    if (explainLang === 'yue') {
      labelWord = '揀中字詞';
      labelSentence = '所在句子';
      labelQuestion = '問題';
    } else if (explainLang === 'en') {
      labelWord = 'Selected Term';
      labelSentence = 'Context';
      labelQuestion = 'Question';
    } else if (explainLang === 'ko') {
      labelWord = '선택된 단어';
      labelSentence = '문맥';
      labelQuestion = '질문';
    } else if (explainLang === 'ja') {
      labelWord = '選択された語彙';
      labelSentence = '文脈';
      labelQuestion = '質問';
    } else if (explainLang === 'zh-CN') {
      labelWord = '选中短语';
      labelSentence = '所在句子';
      labelQuestion = '问题';
    }

    if (word) {
      userMsg += `${labelWord}：「${word}」\n`;
      userMsg += `${labelSentence}：「${sentence || ''}」\n`;
    } else {
      userMsg += `${labelSentence}：「${sentence || ''}」\n`;
    }
    userMsg += `${labelQuestion}：${question}`;

    messages.push({
      role: 'user',
      content: userMsg
    });

    const url = aiBaseUrl.replace(/\/$/, '') + '/chat/completions';
    dlog('[AI Chat Background] Sending request to:', url, 'with model:', aiModel);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${aiApiKey}`
      },
      body: JSON.stringify({
        model: aiModel,
        messages: messages,
        max_tokens: 2500,
        temperature: 0.5
      })
    });

    dlog('[AI Chat Background] Fetch response status:', response.status, response.statusText);

    if (!response.ok) {
      const errText = await response.text();
      console.error('[AI Chat Background] Fetch error body:', errText);
      throw new Error(`API 錯誤 (${response.status}): ${errText.substring(0, 100)}`);
    }

    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content?.trim() || '';

    if (!reply) {
      console.warn('[AI Chat Background] Empty reply returned from model');
      throw new Error('AI 返回空結果');
    }

    dlog('[AI Chat Background] Successfully received reply (length:', reply.length, ')');
    sendResponse({ success: true, reply: reply });
  } catch (error) {
    console.error('[AI Chat Background] Exception caught:', error);
    sendResponse({ success: false, error: error.message });
  }
}

// ============================================================
// 帳號 session：續期、伺服器端登出、與網站 / 桌面 App 的一次性登入交接
// ============================================================
// 不再把 refresh token 傳給桌面 App 或從 App 取得（共用 refresh token 會觸發輪換的
// 重用偵測，整組 session 被撤銷；也讓任何監聽 127.0.0.1:18989 的程式取得長期憑證）。
// 改用 Edge Function session-handoff 產生的一次性 token：每一方換取自己的 session，
// App 端另需使用者確認。詳見 auth-session.js。
// ============================================================

const AUTH_ALARM_NAME = 'jyut-auth-maintenance';
const SYNC_ALARM_NAME = 'jyut-wordbook-sync';
const SUPABASE_URL = 'https://gbgwypgyucttshxobyau.supabase.co';
// Supabase 的公開 anon key（受資料列層級安全性 RLS 保護，本來就會隨用戶端發佈）
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiZ3d5cGd5dWN0dHNoeG9ieWF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzNzIwNjQsImV4cCI6MjEwNDk0ODA2NH0.2VcljL-INObbFc4zA1bBaRSHIywTlGb5Hve78cBozFQ';
const localStore = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (items) => chrome.storage.local.set(items),
  remove: (keys) => chrome.storage.local.remove(keys),
};

const authSession = createAuthSession({
  fetch: (...args) => fetch(...args),
  storage: localStore,
  supabaseUrl: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
  bridgeUrl: 'http://127.0.0.1:18989',
});

// ============================================================
// 生詞本雲端同步（wordbook-sync.js）：只在這裡執行。
// 內容腳本、生詞本頁、設定頁改動 chrome.storage.local 後由 onChanged 觸發，
// 不需要生詞本頁開著；另有定時同步與使用者手動同步。
// ============================================================
const wordbookSync = createWordbookSync({
  fetch: (...args) => fetch(...args),
  storage: localStore,
  supabaseUrl: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
  getAuth: async ({ force = false } = {}) => {
    const session = await authSession.refreshIfNeeded({ force });
    const user = session ? await authSession.readUser() : null;
    return session && user?.id ? { accessToken: session.access_token, userId: user.id } : null;
  },
});

let syncTimer = null;
/** 短暫延後再同步，把連續的改動（批量移動、匯入）合併成一次 */
function scheduleWordbookSync(delayMs = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    wordbookSync.sync().catch((e) => dlog('[Sync] failed', e));
  }, delayMs);
}

/** 只續期 session。不再自動向桌面 App 提議登入（見 auth-session.js 的 offerToDesktop）。 */
async function maintainAuth() {
  try {
    await authSession.refreshIfNeeded();
  } catch (e) {
    dlog('[Auth] maintenance failed', e);
  }
}

function ensureAlarms() {
  chrome.alarms.create(AUTH_ALARM_NAME, { periodInMinutes: 5 });
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 10 });
  // 舊版的「每 2 分鐘把 session 推給桌面 App」排程
  chrome.alarms.clear('desktop-bridge-sync');
}

const syncArea = { get: (keys) => chrome.storage.sync.get(keys), set: (items) => chrome.storage.sync.set(items), remove: (keys) => chrome.storage.sync.remove(keys) };

chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  // 舊主題 → 書布版本（冪等；已遷移時不寫入）
  migrateThemeSettings({ sync: syncArea }).catch((e) => console.warn('[Theme] migration failed', e));
  // Azure 語音金鑰只留在本機：另一部舊版裝置寫回 sync 的金鑰在啟動時搬到 local 並從 sync 刪除（冪等）
  migrateAzureTtsKey({ local: localStore, sync: syncArea }).catch((e) => console.warn('[TTS] Azure key migration failed', e));
  maintainAuth().then(() => scheduleWordbookSync(3000));
});
chrome.runtime.onInstalled.addListener(async (details) => {
  ensureAlarms();
  if (details?.reason === 'update') {
    try {
      const report = await migrateStorage({
        local: localStore,
        sync: syncArea,
        previousVersion: details.previousVersion,
        version: chrome.runtime.getManifest().version,
      });
      dlog('[Upgrade] storage migration', report);
    } catch (e) {
      console.warn('[Upgrade] storage migration failed', e);
    }
  }
  await maintainAuth();
  scheduleWordbookSync(3000);
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTH_ALARM_NAME) maintainAuth();
  if (alarm.name === SYNC_ALARM_NAME) wordbookSync.sync().catch((e) => dlog('[Sync] failed', e));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  // 生詞本或資料夾有改動：記錄修改時間，稍後同步
  if (changes[WORDBOOK_KEY] || changes[FOLDERS_KEY]) {
    wordbookSync
      .recordLocalChange(changes)
      .then((dirty) => {
        if (dirty) scheduleWordbookSync();
      })
      .catch((e) => dlog('[Sync] record failed', e));
  }
  // 登入 / 換帳號 / 登出
  if (changes[SESSION_KEY] || changes[USER_KEY]) {
    const signedIn = !!changes[SESSION_KEY]?.newValue;
    const wasSignedIn = !!changes[SESSION_KEY]?.oldValue;
    if (changes[SESSION_KEY] && !signedIn) wordbookSync.reset().catch(() => {});
    else if ((changes[SESSION_KEY] && !wasSignedIn) || changes[USER_KEY]) scheduleWordbookSync(500);
  }
});

// 擴展內頁面（設定、生詞本、橋接登入頁）的帳號與同步操作
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // 只接受擴展自己的頁面與內容腳本
  if (sender.id !== chrome.runtime.id) return false;
  // 配對碼、向桌面 App 取得登入只能由擴展自己的頁面發出，不接受注入網頁的內容腳本
  const fromExtensionPage = typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
  const pageOnly = (fn) => (fromExtensionPage ? fn() : Promise.resolve({ ok: false, error: 'not_allowed' }));
  const run = {
    JYUT_AUTH_ENSURE_FRESH: () => authSession.refreshIfNeeded({ force: !!request.force }).then((s) => ({ ok: !!s })),
    JYUT_AUTH_LOGOUT: () => authSession.logout().then(() => {
      GoogleAnalytics.fireEvent('auth_action', { action: 'logout' });
      return { ok: true };
    }),
    JYUT_AUTH_PULL_DESKTOP: () => pageOnly(() => authSession.pullFromDesktop().then((r) => {
      GoogleAnalytics.fireEvent('auth_action', { action: 'desktop_handoff', ok: Boolean(r?.ok) });
      return r;
    })),
    JYUT_AUTH_OFFER_DESKTOP: () => authSession.offerToDesktop().then((r) => {
      GoogleAnalytics.fireEvent('auth_action', { action: 'desktop_handoff', ok: Boolean(r?.ok) });
      return r;
    }),
    JYUT_DESKTOP_STATUS: () => authSession.desktopStatus(),
    JYUT_DESKTOP_PAIR: () => pageOnly(() => authSession.pairDesktop(request.code).then((r) => {
      GoogleAnalytics.fireEvent('auth_action', { action: 'desktop_pair', ok: Boolean(r?.ok) });
      return r;
    })),
    JYUT_DESKTOP_UNPAIR: () => pageOnly(() => authSession.unpairDesktop().then((r) => {
      GoogleAnalytics.fireEvent('auth_action', { action: 'desktop_unpair' });
      return r;
    })),
    JYUT_OPEN_OPTIONS: () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#sec-account') }).then(() => ({ ok: true })),
    JYUT_WORDBOOK_SYNC: () => wordbookSync.sync({ manual: !!request.manual, full: !!request.full }).then((r) => {
      if (request.manual === true) {
        GoogleAnalytics.fireEvent('wordbook_sync', { trigger: 'manual', ok: Boolean(r?.ok) });
      }
      return { ok: !!r.ok, error: r.error, skipped: r.skipped, status: r.status };
    }),
    JYUT_WORDBOOK_SYNC_STATUS: () => wordbookSync.status().then((status) => ({ ok: true, status })),
  }[request?.type];
  if (!run) return false;
  run()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: e?.message || 'failed' }));
  return true;
});
