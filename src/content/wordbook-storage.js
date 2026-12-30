/**
 * 生詞本存儲模塊
 * 使用 chrome.storage.local 存儲用戶收藏的粵語詞彙與資料夾
 */

import { cleanGlossList, csvCell, exportGloss, markdownCell, tsvCell } from '../shared/dict-text.js';
// 一個詞可以同時在幾個詞單裡：folderIds 是存放的真相，folderId 永遠是它的第一個。
// 兩個欄位只經這些函式寫（規則在根目錄的 wordbook-membership.js，background 與生詞本頁用的是同一份）。
import {
  addToFolders, detachFolder, folderIdsOf, normalizeFolderIds, replaceFolders, restoreToFolders, setFolders,
} from '../../wordbook-membership.js';

export { folderIdsOf, isInFolder, wordsInFolder, countByFolder } from '../../wordbook-membership.js';

const WORDBOOK_KEY = 'wordbook';
const WORDBOOK_FOLDERS_KEY = 'wordbook_folders';
const WORDBOOK_DEFAULT_FOLDER_KEY = 'wordbook_default_folder_id';
const TRASH_AUTO_PURGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const DEFAULT_FOLDER = {
  id: 'default',
  name: '生詞本',
  nameI18nKey: 'folderDefault',
  color: 'default',
  createdAt: 0,
  isDefault: true
};

/**
 * 生成唯一 ID
 */
function generateId() {
  return 'w_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}

// ==================== 資料夾管理 (Folder Management) ====================

/**
 * 獲取所有資料夾列表（若不存在則初始化預設資料夾）
 * @returns {Promise<Array>}
 */
export async function getFolders() {
  return new Promise((resolve) => {
    chrome.storage.local.get([WORDBOOK_FOLDERS_KEY, WORDBOOK_DEFAULT_FOLDER_KEY], (res) => {
      let folders = res[WORDBOOK_FOLDERS_KEY];
      let defaultId = res[WORDBOOK_DEFAULT_FOLDER_KEY] || 'default';
      if (!Array.isArray(folders) || folders.length === 0) {
        folders = [{ ...DEFAULT_FOLDER }];
        chrome.storage.local.set({
          [WORDBOOK_FOLDERS_KEY]: folders,
          [WORDBOOK_DEFAULT_FOLDER_KEY]: 'default'
        });
      }
      let hasDefault = false;
      folders.forEach(f => {
        if (f.id === defaultId) {
          f.isDefault = true;
          hasDefault = true;
        } else {
          f.isDefault = false;
        }
      });
      if (!hasDefault && folders.length > 0) {
        folders[0].isDefault = true;
        defaultId = folders[0].id;
        chrome.storage.local.set({ [WORDBOOK_DEFAULT_FOLDER_KEY]: defaultId });
      }
      resolve(folders);
    });
  });
}

/**
 * 獲取當前預設資料夾 ID
 * @returns {Promise<string>}
 */
export async function getDefaultFolderId() {
  return new Promise((resolve) => {
    chrome.storage.local.get([WORDBOOK_DEFAULT_FOLDER_KEY], (res) => {
      resolve(res[WORDBOOK_DEFAULT_FOLDER_KEY] || 'default');
    });
  });
}

/**
 * 設置某個資料夾為預設資料夾
 * @param {string} folderId
 * @returns {Promise<boolean>}
 */
export async function setDefaultFolderId(folderId) {
  const folders = await getFolders();
  const target = folders.find(f => f.id === folderId);
  if (!target) return false;

  folders.forEach(f => { f.isDefault = (f.id === folderId); });
  return new Promise((resolve) => {
    chrome.storage.local.set({
      [WORDBOOK_FOLDERS_KEY]: folders,
      [WORDBOOK_DEFAULT_FOLDER_KEY]: folderId
    }, () => resolve(true));
  });
}

/**
 * 保存資料夾列表
 * @param {Array} folders
 * @returns {Promise<boolean>}
 */
export async function saveFolders(folders) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_FOLDERS_KEY]: folders }, () => resolve(true));
  });
}

/**
 * 創建新資料夾
 * @param {string} name - 資料夾名稱
 * @param {string} [color='default'] - 標籤顏色
 * @returns {Promise<Object>}
 */
export async function createFolder(name, color = 'default') {
  if (!name || !name.trim()) return null;
  const folders = await getFolders();
  const newFolder = {
    id: 'folder_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: name.trim(),
    color: color,
    createdAt: Date.now(),
    isDefault: false
  };
  folders.push(newFolder);
  await saveFolders(folders);
  return newFolder;
}

/**
 * 更新資料夾信息
 * @param {string} id - 資料夾 ID
 * @param {Object} updates - 更新內容 { name, color, isDefault }
 * @returns {Promise<boolean>}
 */
export async function updateFolder(id, updates) {
  const folders = await getFolders();
  const folder = folders.find(f => f.id === id);
  if (!folder) return false;

  if (updates.name && updates.name.trim()) folder.name = updates.name.trim();
  if (updates.color) folder.color = updates.color;
  if (updates.isDefault) {
    folders.forEach(f => { f.isDefault = (f.id === id); });
    await chrome.storage.local.set({ [WORDBOOK_DEFAULT_FOLDER_KEY]: id });
  }
  await saveFolders(folders);
  return true;
}

/**
 * 刪除資料夾
 * @param {string} id - 資料夾 ID
 * @param {boolean} [moveToDefault=true] - 是否將其內部生詞轉移到預設資料夾
 * @returns {Promise<boolean>}
 */
export async function deleteFolder(id, moveToDefault = true) {
  if (id === 'default') return false;
  const folders = await getFolders();
  const defaultFolderId = await getDefaultFolderId();

  let nextDefaultId = defaultFolderId;
  if (id === defaultFolderId) {
    nextDefaultId = 'default';
    await setDefaultFolderId('default');
  }

  const filteredFolders = folders.filter(f => f.id !== id);
  await saveFolders(filteredFolders);

  // 只由每個詞的 folderIds 拿走這個詞單：還在其他詞單的詞不受影響。
  // 只在這個詞單的詞才照 moveToDefault 處理（搬到預設詞單，或移到廢紙簍）。
  const wordbook = await getWordbook();
  const report = detachFolder(wordbook, id, { fallbackId: nextDefaultId, trash: !moveToDefault });
  const modified = report.detached + report.moved + report.trashed > 0;

  if (modified) {
    await new Promise(resolve => {
      chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, resolve);
    });
  }

  return true;
}

/**
 * 把生詞加進詞單（只會加：它們原來所在的詞單不變）
 * @param {Array<string>} wordIds - 生詞 ID 數組
 * @param {string|Array<string>} targetFolderIds - 要加進去的詞單 ID
 * @returns {Promise<number>} 實際改了幾個生詞
 */
export async function addWordsToFolders(wordIds, targetFolderIds) {
  const idSet = new Set(wordIds);
  const targets = normalizeFolderIds(Array.isArray(targetFolderIds) ? targetFolderIds : [targetFolderIds]);
  const wordbook = await getWordbook();
  let count = 0;

  for (const w of wordbook) {
    if (idSet.has(w.id) && !w.deletedAt && addToFolders(w, targets)) count++;
  }

  if (count > 0) {
    await new Promise(resolve => {
      chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, resolve);
    });
  }
  return count;
}

// ==================== 生詞管理 (Word Management) ====================

/**
 * 獲取完整生詞列表（自動清除超過 30 天的廢紙簍詞條）
 * @returns {Promise<Array>} 生詞數組
 */
export async function getWordbook() {
  return new Promise((resolve) => {
    chrome.storage.local.get([WORDBOOK_KEY], (result) => {
      let list = result[WORDBOOK_KEY] || [];
      const now = Date.now();
      let hasExpired = false;

      // 自動清理超過 30 天的廢紙簍詞條
      const purged = list.filter(w => {
        if (w.deletedAt && (now - w.deletedAt > TRASH_AUTO_PURGE_MS)) {
          hasExpired = true;
          return false;
        }
        return true;
      });

      if (hasExpired) {
        chrome.storage.local.set({ [WORDBOOK_KEY]: purged });
        resolve(purged);
      } else {
        resolve(list);
      }
    });
  });
}

/**
 * 添加一個詞到生詞本（自動去重；若在廢紙簍中則自動復活）
 * @param {Object} wordData - 詞條數據
 * @param {string} wordData.character - 繁體漢字
 * @param {string} [wordData.simplified] - 簡體
 * @param {string} [wordData.jyutping] - 粵拼
 * @param {string} [wordData.yale] - 耶魯拼音
 * @param {Array<string>} [wordData.english] - 英文釋義
 * @param {string} [wordData.sourceUrl] - 來源網頁 URL
 * @param {string} [wordData.sourceTitle] - 來源網頁標題
 * @param {string} [wordData.folderId] - 所屬資料夾 ID
 * @param {number} [wordData.entry_id] - 詞典條目數字 ID（用於與 APP 同步）
 * @returns {Promise<{success: boolean, isNew: boolean, entry: Object}>}
 */
export async function addWord(wordData) {
  // 釋義存成純文字：不帶詞典內部的 see-also 標記與 [粵] 記號（它們會流到匯出、同步與 AI 提示）
  wordData = { ...wordData, english: cleanGlossList(wordData.english) };
  const wordbook = await getWordbook();
  const defaultFolderId = await getDefaultFolderId();

  // 檢查是否已存在
  const existingIndex = wordbook.findIndex(w => w.character === wordData.character);
  if (existingIndex !== -1) {
    const existing = wordbook[existingIndex];
    if (existing.deletedAt) {
      // 處於廢紙簍中，自動還原並置頂
      existing.timestamp = Date.now();
      if (wordData.jyutping) existing.jyutping = wordData.jyutping;
      if (wordData.yale) existing.yale = wordData.yale;
      if (wordData.english && wordData.english.length > 0) existing.english = wordData.english;
      // 回到它刪除前所在、現在還存在的詞單；都不在了就放進這次指定的（或預設的）詞單
      const known = (await getFolders()).map(f => f.id);
      restoreToFolders(existing, known, wordData.folderId || defaultFolderId || 'default');
      wordbook.splice(existingIndex, 1);
      wordbook.unshift(existing);
      return new Promise((resolve) => {
        chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
          resolve({ success: true, isNew: true, entry: existing, restoredFromTrash: true });
        });
      });
    }
    return { success: true, isNew: false, entry: existing };
  }

  const entry = {
    id: generateId(),
    character: wordData.character,
    simplified: wordData.simplified || wordData.character,
    jyutping: wordData.jyutping || '',
    yale: wordData.yale || '',
    english: wordData.english || [],
    timestamp: Date.now(),
    sourceUrl: wordData.sourceUrl || '',
    sourceTitle: wordData.sourceTitle || '',
    tags: [],
    notes: '',
    entry_id: wordData.entry_id || null, // APP-compatible dictionary entry ID
  };
  // 快速收藏放進一個詞單（指定的，否則預設的）；要放進幾個詞單時傳 folderIds
  setFolders(entry, normalizeFolderIds(wordData.folderIds).length ? wordData.folderIds : [wordData.folderId], defaultFolderId || 'default');

  // 新詞插入到頭部（最新的在前面）
  wordbook.unshift(entry);

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      // 雲端同步由 background 負責：它監聽 chrome.storage.local 的改動並自動同步（wordbook-sync.js），
      // 這裡不需要、也不應該直接呼叫伺服器。
      resolve({ success: true, isNew: true, entry });
    });
  });
}

/**
 * 檢查一個詞是否已收藏（排除廢紙簍）
 * @param {string} character - 漢字
 * @returns {Promise<boolean>}
 */
export async function isWordSaved(character) {
  const wordbook = await getWordbook();
  return wordbook.some(w => w.character === character && !w.deletedAt);
}

/**
 * 按 ID 軟刪除一個詞（移至廢紙簍）
 * @param {string} id - 詞條 ID
 * @returns {Promise<boolean>}
 */
export async function removeWord(id) {
  const wordbook = await getWordbook();
  const item = wordbook.find(w => w.id === id);
  if (!item || item.deletedAt) return false;

  item.deletedAt = Date.now();

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve(true);
    });
  });
}

/**
 * 批量軟刪除（移至廢紙簍）
 * @param {Array<string>} ids - 要刪除的 ID 列表
 * @returns {Promise<number>} 移至廢紙簍的數量
 */
export async function removeWords(ids) {
  const idSet = new Set(ids);
  const wordbook = await getWordbook();
  let count = 0;
  const now = Date.now();

  for (const w of wordbook) {
    if (idSet.has(w.id) && !w.deletedAt) {
      w.deletedAt = now;
      count++;
    }
  }

  if (count === 0) return 0;

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve(count);
    });
  });
}

/**
 * 還原詞條（從廢紙簍救回）
 * @param {Array<string>} ids - 要還原的 ID 列表
 * @returns {Promise<number>} 還原的數量
 */
export async function restoreWords(ids) {
  const idSet = new Set(ids);
  const wordbook = await getWordbook();
  let count = 0;

  // 回到刪除前所在、現在還存在的詞單；都不在了就放進預設詞單
  const known = new Set((await getFolders()).map(f => f.id));
  const fallback = await getDefaultFolderId();
  for (const w of wordbook) {
    if (idSet.has(w.id) && w.deletedAt) {
      restoreToFolders(w, known, fallback || 'default');
      count++;
    }
  }

  if (count === 0) return 0;

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve(count);
    });
  });
}

/**
 * 徹底永久刪除詞條
 * @param {Array<string>} ids - 要徹底刪除的 ID 列表
 * @returns {Promise<number>} 徹底刪除的數量
 */
export async function permanentlyDeleteWords(ids) {
  const idSet = new Set(ids);
  const wordbook = await getWordbook();
  const filtered = wordbook.filter(w => !idSet.has(w.id));
  const removedCount = wordbook.length - filtered.length;

  if (removedCount === 0) return 0;

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: filtered }, () => {
      resolve(removedCount);
    });
  });
}

/**
 * 清空廢紙簍
 * @returns {Promise<number>} 清空的詞條數量
 */
export async function emptyTrash() {
  const wordbook = await getWordbook();
  const filtered = wordbook.filter(w => !w.deletedAt);
  const count = wordbook.length - filtered.length;

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: filtered }, () => {
      resolve(count);
    });
  });
}

/**
 * 更新一個詞條的備注、標籤或所在的詞單
 * @param {string} id - 詞條 ID
 * @param {Object} updates - 要更新的字段。folderIds：它所在的全部詞單（空陣列＝移到廢紙簍，
 *   刪除前的詞單留着，還原時回去）；folderId：只放在這一個詞單
 * @returns {Promise<boolean>}
 */
export async function updateWord(id, updates) {
  const wordbook = await getWordbook();
  const index = wordbook.findIndex(w => w.id === id);
  if (index === -1) return false;

  // 只允許更新安全的字段
  const safeFields = ['notes', 'tags'];
  for (const key of safeFields) {
    if (key in updates) {
      wordbook[index][key] = updates[key];
    }
  }
  // 詞單：兩個欄位一起寫
  if ('folderIds' in updates) replaceFolders(wordbook[index], updates.folderIds);
  else if ('folderId' in updates) replaceFolders(wordbook[index], [updates.folderId]);

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve(true);
    });
  });
}

/**
 * 從生詞本移除一個詞（按 character 軟刪除）
 * @param {string} character - 漢字
 * @returns {Promise<boolean>}
 */
export async function removeWordByCharacter(character) {
  const wordbook = await getWordbook();
  const item = wordbook.find(w => w.character === character && !w.deletedAt);
  if (!item) return false;

  item.deletedAt = Date.now();

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve(true);
    });
  });
}

/**
 * 獲取生詞本統計信息（僅統計未刪除詞條）
 * @returns {Promise<Object>}
 */
export async function getWordbookStats() {
  const allWords = await getWordbook();
  const activeWords = allWords.filter(w => !w.deletedAt);
  const trashWords = allWords.filter(w => !!w.deletedAt);
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const weekStart = todayStart - 6 * 24 * 60 * 60 * 1000;

  return {
    total: activeWords.length,
    today: activeWords.filter(w => w.timestamp >= todayStart).length,
    thisWeek: activeWords.filter(w => w.timestamp >= weekStart).length,
    trashTotal: trashWords.length
  };
}

/**
 * 獲取存儲使用量
 * @returns {Promise<{used: number, quota: number, percentage: number}>}
 */
export async function getStorageUsage() {
  return new Promise((resolve) => {
    chrome.storage.local.getBytesInUse([WORDBOOK_KEY], (bytes) => {
      const quota = 5 * 1024 * 1024; // 5MB default
      resolve({
        used: bytes,
        quota,
        percentage: Math.round((bytes / quota) * 100 * 10) / 10
      });
    });
  });
}

/**
 * 導出生詞本
 * @param {'json'|'csv'|'markdown'|'txt'} format
 * @returns {Promise<{content: string, mimeType: string, ext: string}>}
 */
export async function exportWordbook(format) {
  const allWords = await getWordbook();
  const wordbook = allWords.filter(w => !w.deletedAt);
  const folders = await getFolders();
  const defaultFolderId = await getDefaultFolderId();
  const folderMap = new Map(folders.map(f => [f.id, f.name]));
  // 一個詞在幾個詞單裡時，名稱以「; 」分隔
  const folderNames = (w) => folderIdsOf(w).map(id => folderMap.get(id)).filter(Boolean).join('; ') || '預設生詞';

  switch (format) {
    case 'json':
      return {
        content: JSON.stringify({
          version: 2,
          defaultFolderId,
          folders,
          words: wordbook
        }, null, 2),
        mimeType: 'application/json',
        ext: 'json'
      };

    case 'csv': {
      const header = '漢字,粵拼,Yale,英文釋義,資料夾,添加日期,來源\n';
      const rows = wordbook.map(w => [
        w.character, w.jyutping, w.yale || '', exportGloss(w.english),
        folderNames(w), new Date(w.timestamp).toLocaleDateString(), w.sourceUrl || '',
      ].map(csvCell).join(',')).join('\n');
      return {
        content: '\uFEFF' + header + rows,  // BOM for Excel UTF-8
        mimeType: 'text/csv;charset=utf-8',
        ext: 'csv'
      };
    }

    case 'markdown': {
      const mdHeader = '| 漢字 | 粵拼 | 英文 | 資料夾 | 日期 |\n|------|------|------|--------|------|\n';
      const mdRows = wordbook.map(w =>
        `| ${[w.character, w.jyutping, exportGloss(w.english), folderNames(w), new Date(w.timestamp).toLocaleDateString()].map(markdownCell).join(' | ')} |`
      ).join('\n');
      return {
        content: `# 我的粵語生詞本\n\n共 ${wordbook.length} 詞\n\n${mdHeader}${mdRows}\n`,
        mimeType: 'text/markdown',
        ext: 'md'
      };
    }

    case 'txt': {
      const txtRows = wordbook.map(w =>
        [w.character, w.jyutping, exportGloss(w.english), folderNames(w)].map(tsvCell).join('\t')
      ).join('\n');
      return {
        content: txtRows,
        mimeType: 'text/plain',
        ext: 'txt'
      };
    }

    default:
      throw new Error(`Unsupported format: ${format}`);
  }
}

/**
 * 導入生詞本（合併去重）
 * @param {Array|Object} data - 要導入的詞條數組或包含 folders 的對象
 * @returns {Promise<{added: number, skipped: number}>}
 */
export async function importWordbook(data) {
  let wordsData = [];
  // 匯入檔裡的詞單 id → 這裡的詞單 id（同名的詞單不另建，檔裡的詞要跟到這裡同名的那一個）
  const folderIdRemap = new Map();
  if (Array.isArray(data)) {
    wordsData = data;
  } else if (data && typeof data === 'object') {
    wordsData = Array.isArray(data.words) ? data.words : [];
    if (Array.isArray(data.folders)) {
      const existingFolders = await getFolders();
      const existingNames = new Set(existingFolders.map(f => f.name));
      for (const f of data.folders) {
        if (!f || !f.id) continue;
        if (f.name && !existingNames.has(f.name) && f.id !== 'default') {
          existingFolders.push(f);
          existingNames.add(f.name);
        } else if (f.name && f.id !== 'default') {
          const same = existingFolders.find(e => e.name === f.name);
          if (same) folderIdRemap.set(f.id, same.id);
        }
      }
      await saveFolders(existingFolders);
    }
  } else {
    throw new Error('Invalid data format');
  }

  const wordbook = await getWordbook();
  const defaultFolderId = await getDefaultFolderId();
  const existingChars = new Set(wordbook.map(w => w.character));
  const knownFolderIds = new Set((await getFolders()).map(f => f.id));

  let added = 0;
  let skipped = 0;

  for (const item of wordsData) {
    if (!item.character) continue;

    if (existingChars.has(item.character)) {
      skipped++;
      continue;
    }

    const entry = {
      id: generateId(),
      character: item.character,
      simplified: item.simplified || item.character,
      jyutping: item.jyutping || '',
      yale: item.yale || '',
      english: Array.isArray(item.english) ? item.english : (item.english ? [item.english] : []),
      timestamp: item.timestamp || Date.now(),
      sourceUrl: item.sourceUrl || '',
      sourceTitle: item.sourceTitle || '',
      tags: item.tags || [],
      notes: item.notes || ''
    };
    // 匯入檔的詞單（folderIds，舊檔只有 folderId）只留這裡真的有的，都沒有就放進預設詞單
    setFolders(entry, folderIdsOf(item).map(id => folderIdRemap.get(id) || id).filter(id => knownFolderIds.has(id)), defaultFolderId || 'default');

    wordbook.unshift(entry);
    existingChars.add(item.character);
    added++;
  }

  return new Promise((resolve) => {
    chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
      resolve({ added, skipped });
    });
  });
}
