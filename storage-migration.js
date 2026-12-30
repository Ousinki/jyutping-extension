/**
 * 升級時的儲存遷移（background 的 onInstalled 'update' 呼叫）。
 *
 * 線上應用程式商店的上一個公開版本是 1.5.7（沒有帳號系統）；1.5.8 只有開發版。
 * 1.6.0 的本機資料格式與 1.5.7 相同（wordbook / wordbook_folders），同步用的資料另存，
 * 所以這裡只做清理與修正，而且可以重複執行（結果相同）：
 *
 *  1. Edge 語音伺服器：1.5.7 的預設是 http://114.55.243.162:8090（明文 HTTP）。
 *     程式內的預設已改為 https://jyut.hk/api/tts；如果使用者的「自訂伺服器」填的正是舊預設，
 *     改回預設模式。真正自訂的網址不動。
 *  2. 生詞本：把字串型的 english / tags 轉成陣列、去掉同一個字的重複項（保留較新的，
 *     兩邊所在的詞單合起來），確保內建預設資料夾存在。詞條本身不刪除。
 *     詞單：每個詞補上 folderIds（它所在的全部詞單；wordbook-membership.js）。1.5.7 / 1.5.8 的詞只有
 *     folderId，變成 folderIds: [folderId]；更早的連 folderId 也沒有，變成 ['default']；
 *     指向不存在資料夾的 id 拿走，一個都不剩就回到預設資料夾。folderId 永遠是 folderIds[0]。
 *  3. 清除開發版留下、已不再使用的鍵（定時把 session 推給桌面 App 的記錄等）。
 *  4. 懸浮窗主題：舊主題（經典 / 香港紅 / 深邃夜色 / 墨韻 / 海洋藍 / 暖陽 / 薄荷綠 / 毛玻璃）
 *     換成 JHK 書布版本 + 紙面明暗（bookcloth-editions.js 的 migrateLegacyThemeSettings），寫上版本標記。
 *  5. Azure 語音金鑰：由 chrome.storage.sync 搬到 chrome.storage.local（migrateAzureTtsKey），不再經瀏覽器同步。
 *
 * 不依賴 chrome.*，方便在 Node 中以 1.5.7 格式的資料測試。
 */
import { toStringList, WORDBOOK_KEY, FOLDERS_KEY, DEFAULT_FOLDER_KEY, LOCAL_DEFAULT_FOLDER } from './wordbook-sync.js';
import { migrateLegacyThemeSettings } from './bookcloth-editions.js';
import { folderIdsOf, hasCanonicalFolders, normalizeFolderIds, setFolders } from './wordbook-membership.js';

/** 主題遷移讀取的 chrome.storage.sync 鍵 */
export const THEME_KEYS = ['popupTheme', 'popupThemeMode', 'popupThemeDay', 'popupThemeNight', 'popupSurface', 'popupThemeVersion'];

/**
 * 舊主題設定 → 書布版本（可重複執行；已遷移時不寫入）。onInstalled 'update' 與 onStartup 都會呼叫。
 * @returns {Promise<null | { set: object, remove: string[] }>}
 */
export async function migrateThemeSettings({ sync }) {
  const stored = await sync.get(THEME_KEYS);
  const result = migrateLegacyThemeSettings(stored || {});
  if (!result) return null;
  await sync.set(result.set);
  if (result.remove.length && typeof sync.remove === 'function') await sync.remove(result.remove);
  return result;
}

/** Azure 語音金鑰：使用者自己的第三方密鑰，只存在本機（chrome.storage.local） */
export const AZURE_TTS_KEY = 'azureTtsKey';

/**
 * Azure 語音金鑰由 chrome.storage.sync 搬到 chrome.storage.local（可重複執行）。
 *
 * 1.6.0 之前金鑰存在 sync，會經瀏覽器帳號同步到其他裝置；現在與 AI API Key 一樣只留在本機。
 * sync 裡有值時：本機沒有才搬過來（本機已有的以本機為準），然後一律從 sync 刪除。
 * onInstalled 'update' 與 onStartup 都會呼叫：另一部仍是舊版的裝置之後再寫入 sync，下次啟動也會搬走。
 * @returns {Promise<boolean>} 這次有沒有清掉 sync 裡的金鑰
 */
export async function migrateAzureTtsKey({ local, sync }) {
  const fromSync = (await sync.get([AZURE_TTS_KEY])) || {};
  if (fromSync[AZURE_TTS_KEY] === undefined) return false;
  const syncedKey = typeof fromSync[AZURE_TTS_KEY] === 'string' ? fromSync[AZURE_TTS_KEY].trim() : '';
  if (syncedKey) {
    const fromLocal = (await local.get([AZURE_TTS_KEY])) || {};
    // 先寫本機再刪 sync：中途失敗也不會兩邊都沒有
    if (!fromLocal[AZURE_TTS_KEY]) await local.set({ [AZURE_TTS_KEY]: syncedKey });
  }
  await sync.remove([AZURE_TTS_KEY]);
  return true;
}

export const MIGRATED_KEY = 'storage_migrated_to';

/** 1.5.7 及更早版本內建的 Edge 語音伺服器 */
export const LEGACY_EDGE_TTS_URLS = ['http://114.55.243.162:8090', 'https://114.55.243.162:8090'];

/** 開發版（1.5.8）用過、1.6.0 不再使用的 chrome.storage.local 鍵 */
export const OBSOLETE_LOCAL_KEYS = ['desktop_handoff_offered_for', 'desktop_bridge_synced_at'];

const stripSlash = (url) => String(url || '').trim().replace(/\/+$/, '');

export async function migrateStorage({ local, sync, previousVersion = '', version = '' }) {
  const report = { from: previousVersion, to: version, ttsReset: false, wordsFixed: 0, foldersAdded: 0, duplicatesMerged: 0, foldersFixed: false, removedKeys: [], theme: null, azureKeyMoved: false };

  // ---- 1. Edge 語音伺服器 ----
  const tts = await sync.get(['edgeTtsMode', 'edgeTtsUrl']);
  if (tts.edgeTtsUrl !== undefined && LEGACY_EDGE_TTS_URLS.includes(stripSlash(tts.edgeTtsUrl))) {
    await sync.remove(['edgeTtsUrl']);
    await sync.set({ edgeTtsMode: 'default' });
    report.ttsReset = true;
  } else if (tts.edgeTtsMode === 'custom' && !stripSlash(tts.edgeTtsUrl)) {
    // 選了「自訂」卻沒有填網址：舊版會退回內建伺服器，現在同樣回到預設
    await sync.set({ edgeTtsMode: 'default' });
    report.ttsReset = true;
  }

  // ---- 2. 生詞本與資料夾 ----
  const stored = await local.get([WORDBOOK_KEY, FOLDERS_KEY, DEFAULT_FOLDER_KEY]);
  const patch = {};

  if (Array.isArray(stored[FOLDERS_KEY])) {
    const folders = stored[FOLDERS_KEY].filter((f) => f && typeof f.id === 'string' && f.id);
    let changed = folders.length !== stored[FOLDERS_KEY].length;
    if (!folders.some((f) => f.id === LOCAL_DEFAULT_FOLDER)) {
      folders.unshift({ id: LOCAL_DEFAULT_FOLDER, name: '生詞本', nameI18nKey: 'folderDefault', color: 'default', createdAt: 0, isDefault: true });
      changed = true;
    }
    if (changed) {
      patch[FOLDERS_KEY] = folders;
      report.foldersFixed = true;
    }
    const defaultId = stored[DEFAULT_FOLDER_KEY];
    if (defaultId && !folders.some((f) => f.id === defaultId)) {
      patch[DEFAULT_FOLDER_KEY] = LOCAL_DEFAULT_FOLDER;
      report.foldersFixed = true;
    }
  }

  if (Array.isArray(stored[WORDBOOK_KEY])) {
    const folderIds = new Set((patch[FOLDERS_KEY] || stored[FOLDERS_KEY] || []).map((f) => f.id));
    folderIds.add(LOCAL_DEFAULT_FOLDER);
    const byChar = new Map();
    const out = [];
    let changed = false;
    for (const raw of stored[WORDBOOK_KEY]) {
      if (!raw || typeof raw.character !== 'string' || !raw.character) {
        changed = true; // 沒有漢字的壞資料無法顯示也無法同步
        continue;
      }
      const w = { ...raw };
      let fixed = false;
      if (!Array.isArray(w.english)) {
        w.english = toStringList(w.english);
        fixed = true;
      }
      if (!Array.isArray(w.tags)) {
        w.tags = toStringList(w.tags);
        fixed = true;
      }
      // 詞單：補上 folderIds，拿走指向不存在資料夾的 id
      const before = folderIdsOf(w);
      const kept = before.filter((id) => folderIds.has(id));
      if (kept.length !== before.length) fixed = true; // 真的修正了資料（不只是補上新欄位）
      if (!hasCanonicalFolders(w) || kept.length !== before.length) {
        if (!w.folderId) fixed = true;
        setFolders(w, kept, LOCAL_DEFAULT_FOLDER);
        report.foldersAdded++;
        changed = true;
      }
      if (typeof w.notes !== 'string') {
        w.notes = w.notes === null || w.notes === undefined ? '' : String(w.notes);
        fixed = true;
      }
      if (!Number.isFinite(w.timestamp)) {
        w.timestamp = 0;
        fixed = true;
      }
      if (fixed) {
        report.wordsFixed++;
        changed = true;
      }
      const existing = byChar.get(w.character);
      if (existing) {
        // 同一個字出現兩次（伺服器上每個帳號每個字只有一列）：保留未刪除、較新的，筆記與標籤合併
        const keepNew = (!!existing.deletedAt && !w.deletedAt) || (!!existing.deletedAt === !!w.deletedAt && (w.timestamp || 0) > (existing.timestamp || 0));
        const winner = keepNew ? w : existing;
        const loser = keepNew ? existing : w;
        if (!winner.notes && loser.notes) winner.notes = loser.notes;
        winner.tags = [...new Set([...(winner.tags || []), ...(loser.tags || [])])];
        // 兩個重複項各自所在的詞單都留着
        setFolders(winner, normalizeFolderIds([...folderIdsOf(winner), ...folderIdsOf(loser)]), LOCAL_DEFAULT_FOLDER);
        if (keepNew) {
          out[out.indexOf(existing)] = w;
          byChar.set(w.character, w);
        }
        report.duplicatesMerged++;
        changed = true;
        continue;
      }
      byChar.set(w.character, w);
      out.push(w);
    }
    if (changed) patch[WORDBOOK_KEY] = out;
  }

  // ---- 4. 懸浮窗主題 → 書布版本 ----
  const theme = await migrateThemeSettings({ sync });
  if (theme) report.theme = theme.set;

  // ---- 5. Azure 語音金鑰：sync → local ----
  report.azureKeyMoved = await migrateAzureTtsKey({ local, sync });

  // ---- 3. 清理 ----
  const obsolete = await local.get(OBSOLETE_LOCAL_KEYS);
  report.removedKeys = Object.keys(obsolete);
  if (report.removedKeys.length) await local.remove(report.removedKeys);

  patch[MIGRATED_KEY] = version;
  await local.set(patch);
  return report;
}
