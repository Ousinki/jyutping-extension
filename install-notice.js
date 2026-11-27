// 安裝 / 更新後要開啟哪個頁面（純函式，供 background.js 使用並由 test/ 測試）。
//
//   - 首次安裝（install）：開啟設定頁作為功能引導。
//   - 版本升級（update，且版本號確實改變）：開啟獨立的「最新功能」介紹頁 whats-new.html。
//   - 其他情況（瀏覽器更新、共享模組更新、重新載入同版本）：不開任何頁面。
//
// 設定頁右側的「最新更新」公告板（#changelogBoard）與此互相獨立：
// 這裡不會寫 lastSeenVersion，只有用戶在設定頁按公告板的關閉鍵才會記為已看過。

export const WHATS_NEW_PAGE = 'whats-new.html';
export const OPTIONS_PAGE = 'options.html';

/**
 * @param {{ reason?: string, previousVersion?: string } | undefined} details chrome.runtime.onInstalled 的參數
 * @param {string} currentVersion manifest 版本
 * @returns {{ page: string | null }}
 */
export function installNoticeAction(details, currentVersion) {
  const reason = details && details.reason;
  if (reason === 'install') return { page: OPTIONS_PAGE };
  if (reason === 'update') {
    const prev = details.previousVersion;
    if (prev && prev !== currentVersion) return { page: WHATS_NEW_PAGE };
  }
  return { page: null };
}
