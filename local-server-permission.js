/**
 * 本機伺服器（自行運行的 AI / 語音伺服器，例如 Ollama 的 http://localhost:11434/v1）的主機權限。
 *
 * manifest.json 預設只保留桌面 App 本機橋接（http://127.0.0.1:18989）這一個本機來源；
 * 其餘本機連接埠列在 optional_host_permissions，只有使用者在設定頁填入本機地址時才請求，
 * 沒有用到本機伺服器的使用者不會被授予任何 localhost 權限。
 *
 * 沒有這項權限時，擴展仍可連接有回應 CORS 標頭的本機伺服器；權限只是讓沒有 CORS 標頭的
 * 伺服器也能用。所以請求失敗或被拒絕都不算錯誤，照常儲存設定。
 */

/** 與 manifest.json 的 optional_host_permissions 一致（match pattern 不寫連接埠即涵蓋所有連接埠）。 */
export const LOCAL_SERVER_ORIGINS = Object.freeze(['http://localhost/*', 'http://127.0.0.1/*']);

/**
 * 網址若指向本機 http 伺服器，回傳要請求的來源 pattern；否則回傳 null。
 * 只認 localhost 與 127.0.0.1 的 http://（https、區域網路 IP、其他主機一律不請求額外權限）。
 * @param {unknown} url
 * @returns {string | null}
 */
export function localServerOriginPattern(url) {
  if (typeof url !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:') return null;
  if (parsed.hostname === 'localhost') return LOCAL_SERVER_ORIGINS[0];
  if (parsed.hostname === '127.0.0.1') return LOCAL_SERVER_ORIGINS[1];
  return null;
}

/**
 * 需要時請求本機伺服器的主機權限。必須在使用者手勢（click / change）內同步呼叫。
 * @param {unknown} url
 * @param {{ contains: Function, request: Function } | undefined} [permissions] 預設為 chrome.permissions
 * @returns {Promise<boolean>} 是否已具備（或不需要）權限
 */
export function requestLocalServerAccess(url, permissions = globalThis.chrome?.permissions) {
  const pattern = localServerOriginPattern(url);
  if (!pattern) return Promise.resolve(true);
  if (!permissions || typeof permissions.request !== 'function') return Promise.resolve(false);
  try {
    // 已授權時 request 會直接成功、不彈出提示；不先 await contains，以免丟失使用者手勢。
    return Promise.resolve(permissions.request({ origins: [pattern] })).then(Boolean, () => false);
  } catch {
    return Promise.resolve(false);
  }
}
