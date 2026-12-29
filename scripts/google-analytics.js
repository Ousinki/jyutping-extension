const GA_ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const GA_DEBUG_ENDPOINT = 'https://www.google-analytics.com/debug/mp/collect';

// 請替換成你在 GA 後台獲取的金鑰
const MEASUREMENT_ID = 'G-3YTJJTTEM4';
const API_SECRET = 'CxWTgG-FQ9OrCEliKCBRDg';

// Session 預設過期時間（分鐘）
const SESSION_EXPIRATION_IN_MIN = 30;
const DEFAULT_ENGAGEMENT_TIME_IN_MSEC = 100;
const MAX_PARAM_STR_LEN = 80;

const SUPPORTED_UI_LANGS = ['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko'];
const KNOWN_OS_VALUES = new Set(['win', 'mac', 'linux', 'cros', 'android', 'openbsd']);
const SENSITIVE_KEY_RE = /key|token|secret|password|email|url|prompt|text|word|query|sentence|message_body/i;
const SENSITIVE_SETTING_RE = /key|url|prompt|token|secret/i;
const HTTP_URL_RE = /https?:\/\/\S+/gi;
const EXT_URL_RE = /chrome-extension:\/\/\S+/gi;
const EMAIL_RE = /\S+@\S+\.\S+/g;

let cachedOs = null;
let cachedBrowser = null;
let cachedUiLang = null;
let storageListenerInstalled = false;
let memorySessionData = null;

function normalizeUiLang(raw) {
  if (typeof raw !== 'string') return 'zh-HK';
  const s = raw.trim();
  if (!s) return 'zh-HK';
  if (SUPPORTED_UI_LANGS.includes(s)) return s;
  const lower = s.toLowerCase().replace(/_/g, '-');
  if (lower === 'yue' || lower.startsWith('yue-')) return 'yue';
  if (lower === 'zh-cn' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower === 'zh-sg') return 'zh-CN';
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('ko')) return 'ko';
  return 'zh-HK';
}

function detectOsFromUA(ua = '') {
  const s = String(ua || '').toLowerCase();
  if (s.includes('windows') || s.includes('win32') || s.includes('win64')) return 'win';
  if (s.includes('cros')) return 'cros';
  if (s.includes('android')) return 'android';
  if (s.includes('mac os') || s.includes('macintosh')) return 'mac';
  if (s.includes('linux')) return 'linux';
  return 'unknown';
}

export function detectBrowserFromUA(ua = '', brands = null) {
  if (Array.isArray(brands)) {
    const brandNames = brands.map((b) => String(b?.brand || '').toLowerCase());
    if (brandNames.some((b) => b.includes('microsoft edge'))) return 'edge';
    if (brandNames.some((b) => b.includes('opera'))) return 'opera';
    if (brandNames.some((b) => b.includes('brave'))) return 'brave';
    if (brandNames.some((b) => b.includes('vivaldi'))) return 'vivaldi';
  }
  const s = String(ua || '');
  if (/\bEdg[A-Za-z]*\//.test(s)) return 'edge';
  if (/\bOPR\/|\bOpera\b/.test(s)) return 'opera';
  if (/\bBrave\b/i.test(s)) return 'brave';
  if (/\bVivaldi\b/i.test(s)) return 'vivaldi';
  if (/\bFirefox\//.test(s)) return 'firefox';
  if (/\bChrome\/|\bChromium\//.test(s)) return 'chrome';
  if (/\bSafari\//.test(s)) return 'safari';
  return 'other';
}

function scrubString(value) {
  return String(value)
    .replace(EXT_URL_RE, '[ext]')
    .replace(HTTP_URL_RE, '[url]')
    .replace(EMAIL_RE, '[email]')
    .slice(0, MAX_PARAM_STR_LEN);
}

export function sanitizeEventParams(eventName, rawParams = {}) {
  if (!rawParams || typeof rawParams !== 'object') return {};

  if (eventName === 'change_setting' && typeof rawParams.setting === 'string' && SENSITIVE_SETTING_RE.test(rawParams.setting)) {
    return null;
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(rawParams)) {
    if (val === undefined || val === null) continue;

    if (key === 'page_location') {
      if (typeof val === 'string' && val.startsWith('/') && !val.startsWith('//')) {
        sanitized.page_location = scrubString(val);
      }
      continue;
    }

    if (SENSITIVE_KEY_RE.test(key)) continue;

    const t = typeof val;
    if (t === 'boolean') {
      sanitized[key] = String(val);
    } else if (t === 'number') {
      if (Number.isFinite(val)) sanitized[key] = val;
    } else if (t === 'string') {
      sanitized[key] = scrubString(val);
    }
  }
  return sanitized;
}

function ensureStorageListener() {
  if (storageListenerInstalled) return;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.uiLang !== undefined || changes.extensionLang !== undefined)) {
          const next = changes.uiLang?.newValue ?? changes.extensionLang?.newValue;
          if (next !== undefined) cachedUiLang = normalizeUiLang(next);
        }
      });
      storageListenerInstalled = true;
    }
  } catch (e) {}
}

class GoogleAnalytics {
  static _resetCacheForTests() {
    cachedOs = null;
    cachedBrowser = null;
    cachedUiLang = null;
    memorySessionData = null;
  }

  /**
   * 生成隨機字串做為 ID
   */
  static getRandomId() {
    const digits = '123456789'.split('');
    let result = '';
    for (let i = 0; i < 10; i++) {
      result += digits[Math.floor(Math.random() * 9)];
    }
    return result;
  }

  /**
   * 獲取或建立 Client ID (儲存於 local storage，擴充功能安裝期間不變)
   */
  static async getOrCreateClientId() {
    const result = await chrome.storage.local.get('ga_clientId');
    let clientId = result.ga_clientId;
    if (!clientId) {
      const unixTimestampSeconds = Math.floor(Date.now() / 1000);
      clientId = `${this.getRandomId()}.${unixTimestampSeconds}`;
      await chrome.storage.local.set({ ga_clientId: clientId });
    }
    return clientId;
  }

  /**
   * 獲取或建立 Session ID (儲存於 session storage，瀏覽器關閉或閒置 30 分鐘後失效)
   * @returns {Promise<{ sessionId: string, isNewSession: boolean }>}
   */
  static async getOrCreateSession() {
    const hasSessionStorage = Boolean(chrome.storage?.session?.get && chrome.storage?.session?.set);
    let gaSessionData = null;
    if (hasSessionStorage) {
      ({ ga_sessionData: gaSessionData } = await chrome.storage.session.get('ga_sessionData'));
    } else {
      gaSessionData = memorySessionData;
    }

    const currentTimeInMs = Date.now();
    let isNewSession = false;

    if (gaSessionData && gaSessionData.session_id && gaSessionData.timestamp) {
      const lastTimestamp = Number(gaSessionData.timestamp);
      const durationInMin = Number.isFinite(lastTimestamp) ? (currentTimeInMs - lastTimestamp) / 60000 : Infinity;
      if (durationInMin > SESSION_EXPIRATION_IN_MIN) {
        gaSessionData = null;
      } else {
        gaSessionData = {
          session_id: String(gaSessionData.session_id),
          timestamp: currentTimeInMs,
        };
      }
    } else {
      gaSessionData = null;
    }

    if (!gaSessionData) {
      isNewSession = true;
      gaSessionData = {
        session_id: String(currentTimeInMs),
        timestamp: currentTimeInMs,
      };
    }

    if (hasSessionStorage) {
      await chrome.storage.session.set({ ga_sessionData: gaSessionData });
    } else {
      memorySessionData = gaSessionData;
    }

    return { sessionId: gaSessionData.session_id, isNewSession };
  }

  static async getCommonParams(manifest = {}) {
    ensureStorageListener();

    if (!cachedOs) {
      let os = 'unknown';
      try {
        if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getPlatformInfo === 'function') {
          const info = await chrome.runtime.getPlatformInfo();
          if (info?.os && KNOWN_OS_VALUES.has(info.os)) {
            os = info.os;
          }
        }
      } catch (e) {}
      if (os === 'unknown' && typeof navigator !== 'undefined') {
        os = detectOsFromUA(navigator.userAgent);
      }
      cachedOs = os;
    }

    if (!cachedBrowser) {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const brands = typeof navigator !== 'undefined' ? navigator.userAgentData?.brands : null;
      cachedBrowser = detectBrowserFromUA(ua, brands);
    }

    if (!cachedUiLang) {
      try {
        const local = await chrome.storage.local.get(['uiLang', 'extensionLang']);
        cachedUiLang = normalizeUiLang(local?.uiLang || local?.extensionLang);
      } catch (e) {
        cachedUiLang = 'zh-HK';
      }
    }

    return {
      ext_version: String(manifest.version || 'unknown'),
      ext_os: cachedOs,
      ext_browser: cachedBrowser,
      ui_lang: cachedUiLang,
    };
  }

  /**
   * 發送自訂事件到 Google Analytics 4
   * @param {string} eventName 事件名稱
   * @param {object} params 附加參數 (選填)
   */
  static async fireEvent(eventName, params = {}) {
    if (MEASUREMENT_ID === 'G-XXXXXXXXXX') {
      console.warn('GA4: Measurement ID not configured. Skipping event:', eventName);
      return;
    }

    try {
      const manifest = typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function'
        ? (chrome.runtime.getManifest() || {})
        : {};
      const hasUpdateUrl = Boolean(manifest.update_url);

      const [syncSettings, localSettings] = await Promise.all([
        chrome.storage.sync?.get ? chrome.storage.sync.get('analyticsEnabled') : Promise.resolve({}),
        chrome.storage.local?.get ? chrome.storage.local.get('ga_debug') : Promise.resolve({}),
      ]);

      if (syncSettings?.analyticsEnabled === false) return;

      const gaDebug = localSettings?.ga_debug;
      const isDebugActive = gaDebug === true || gaDebug === 'validate';
      if (!hasUpdateUrl && !isDebugActive) return;

      const sanitizedParams = sanitizeEventParams(eventName, params);
      if (sanitizedParams === null) return;

      const [{ sessionId, isNewSession }, clientId, commonParams] = await Promise.all([
        this.getOrCreateSession(),
        this.getOrCreateClientId(),
        this.getCommonParams(manifest),
      ]);

      const baseParams = {
        session_id: sessionId,
        engagement_time_msec: DEFAULT_ENGAGEMENT_TIME_IN_MSEC,
        ...commonParams,
      };
      if (isDebugActive) {
        baseParams.debug_mode = 1;
      }

      const events = [];
      if (isNewSession && eventName !== 'session_start') {
        events.push({
          name: 'session_start',
          params: { ...baseParams },
        });
      }
      events.push({
        name: eventName,
        params: {
          ...baseParams,
          ...sanitizedParams,
        },
      });

      const payload = {
        client_id: clientId,
        events,
      };

      const endpoint = gaDebug === 'validate' ? GA_DEBUG_ENDPOINT : GA_ENDPOINT;
      const url = `${endpoint}?measurement_id=${MEASUREMENT_ID}&api_secret=${API_SECRET}`;

      // 依 Chrome MV3 官方建議省略 Content-Type header，避免觸發多餘 CORS 預檢 (OPTIONS)
      await fetch(url, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (isDebugActive) {
        console.log(`GA4 Event Sent: ${eventName}`, payload);
      }
    } catch (error) {
      console.warn('GA4: Failed to send event', error?.message || error);
    }
  }

  /**
   * 記錄頁面瀏覽 (Page View)
   * @param {string} pageTitle 頁面標題
   * @param {string} pageLocation 擴展內部頁面路徑 (例如 '/options.html')
   */
  static async trackPageView(pageTitle, pageLocation) {
    return this.fireEvent('page_view', {
      page_title: pageTitle,
      page_location: pageLocation,
    });
  }
}

export default GoogleAnalytics;
