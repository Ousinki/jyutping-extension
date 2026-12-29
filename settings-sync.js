/**
 * 把翻譯 / AI 設定上傳到帳號（Supabase `user_settings`），設定頁使用。
 *
 * 只同步不是密鑰的四項：translate_engine、translate_ai_base_url、translate_ai_model、
 * translate_ai_prompt。使用者自己的 AI API Key（translate_ai_api_key）是第三方密鑰，只留在本機，
 * 這裡無論如何都不會送出（伺服器端另有觸發器丟棄它）。
 *
 * 帳號的 id 來自 chrome.storage.local 的 `supabase_user`：`supabase_auth_session` 只有 token，
 * 沒有 user（以前由 session 讀 user.id，永遠讀不到，設定一直沒有上傳）。
 *
 * 不依賴 chrome.*：以 { fetch, storage } 傳入，方便在 Node 中測試。
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'supabase_auth_session';
  const USER_KEY = 'supabase_user';

  /** 可以同步到帳號的設定 */
  const SYNCED_KEYS = ['translate_engine', 'translate_ai_base_url', 'translate_ai_model', 'translate_ai_prompt'];
  /** 只留在本機、絕不上傳的設定 */
  const LOCAL_ONLY_KEYS = ['translate_ai_api_key'];

  const parse = (value) => {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string' || !value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  /**
   * 目前登入的帳號。未登入、資料不完整時回傳 null。
   * @param {{ get: (keys: string[]) => Promise<object> }} storage chrome.storage.local
   * @returns {Promise<null | { accessToken: string, userId: string }>}
   */
  async function readAuth(storage) {
    const stored = (await storage.get([SESSION_KEY, USER_KEY])) || {};
    const session = parse(stored[SESSION_KEY]);
    const user = parse(stored[USER_KEY]);
    const accessToken = session && typeof session.access_token === 'string' ? session.access_token : '';
    const userId = user && typeof user.id === 'string' ? user.id : '';
    return accessToken && userId ? { accessToken, userId } : null;
  }

  /** 要上傳的列：只留可同步的鍵與非空的字串值 */
  function buildRows(userId, settings) {
    const rows = [];
    for (const [key, value] of Object.entries(settings || {})) {
      if (LOCAL_ONLY_KEYS.includes(key) || !SYNCED_KEYS.includes(key)) continue;
      if (typeof value !== 'string' || !value.trim()) continue;
      rows.push({ owner_id: userId, key, value: value.trim() });
    }
    return rows;
  }

  /**
   * 上傳設定（同一個鍵已存在時覆寫）。
   * @returns {Promise<{ ok: boolean, sent: number, reason?: string, status?: number }>}
   */
  async function uploadSettings({ fetch, storage, supabaseUrl, anonKey, settings }) {
    const auth = await readAuth(storage);
    if (!auth) return { ok: false, sent: 0, reason: 'not_signed_in' };
    const rows = buildRows(auth.userId, settings);
    if (!rows.length) return { ok: true, sent: 0 };
    const res = await fetch(`${supabaseUrl}/rest/v1/user_settings?on_conflict=owner_id,key`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${auth.accessToken}`,
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(rows),
    });
    return res.ok ? { ok: true, sent: rows.length } : { ok: false, sent: 0, reason: 'http_error', status: res.status };
  }

  root.JyutSettingsSync = { SYNCED_KEYS, LOCAL_ONLY_KEYS, readAuth, buildRows, uploadSettings };
})(globalThis);
