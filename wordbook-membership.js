/**
 * 一個詞可以同時在幾個詞單（資料夾）裡。
 *
 * 本機詞條（chrome.storage.local 的 wordbook）：
 *   folderIds: string[]  它所在的全部詞單（本機資料夾 id，不重複，次序保留）。這是存放的真相。
 *   folderId:  string    永遠是 folderIds[0]。只是給還在讀單一欄位的地方用，不要單獨寫它。
 *
 * 1.6.0 之前的詞條只有 folderId（更早的連它也沒有）：一律讀成 [folderId || 'default']，
 * 所以舊資料不用先改寫也讀得對；storage-migration.js 升級時再補上 folderIds。
 *
 * 伺服器（wordbook_items）：folder_ids 是 UUID 陣列，folder_id 是第一個（app 的
 * 20261231000000_wordbook_items_folder_ids.sql）。本機 id ↔ UUID 的對照在 wordbook-sync.js。
 *
 * 這個檔案沒有任何依賴：background（wordbook-sync.js、storage-migration.js）直接 import，
 * 內容腳本經 esbuild 打包，wordbook.html / spelling.html 用打包出來的全域 JyutWordbookMembership
 * （wordbook-membership.page.js）。規則只寫在這裡。
 */

/** 內建預設詞單的本機 id */
export const DEFAULT_FOLDER_ID = 'default';

/** 去掉空值、非字串與重複，保留次序 */
export function normalizeFolderIds(ids) {
  const out = [];
  if (!Array.isArray(ids)) return out;
  for (const id of ids) {
    if (typeof id === 'string' && id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 這個詞所在的詞單，至少一個（舊資料沒有 folderIds 時是 [folderId]，都沒有就是預設詞單） */
export function folderIdsOf(word) {
  const ids = normalizeFolderIds(word && word.folderIds);
  if (ids.length) return ids;
  const single = word && typeof word.folderId === 'string' && word.folderId ? word.folderId : DEFAULT_FOLDER_ID;
  return [single];
}

export function isInFolder(word, folderId) {
  return folderIdsOf(word).includes(folderId);
}

/**
 * 把詞單寫到詞條上（就地修改並回傳）：folderIds 與 folderId 一起寫。
 * 空的清單會放進 fallbackId：收藏中的詞一定在某個詞單裡。
 */
export function setFolders(word, ids, fallbackId = DEFAULT_FOLDER_ID) {
  const next = normalizeFolderIds(ids);
  if (!next.length) next.push(fallbackId || DEFAULT_FOLDER_ID);
  word.folderIds = next;
  word.folderId = next[0];
  return word;
}

/** 兩個欄位是否已經是標準的樣子（遷移用：是的話不用改寫） */
export function hasCanonicalFolders(word) {
  if (!word || !Array.isArray(word.folderIds) || !word.folderIds.length) return false;
  const ids = normalizeFolderIds(word.folderIds);
  return ids.length === word.folderIds.length && word.folderId === ids[0];
}

/** 加進這些詞單，原來所在的詞單不變。回傳有沒有改 */
export function addToFolders(word, ids) {
  const before = folderIdsOf(word);
  const next = normalizeFolderIds([...before, ...normalizeFolderIds(ids)]);
  if (next.length === before.length && hasCanonicalFolders(word)) return false;
  setFolders(word, next);
  return next.length !== before.length;
}

/**
 * 由一個詞單拿走。
 *  - 不在那個詞單：'unchanged'
 *  - 還在其他詞單：只少了這一個，'detached'
 *  - 這是它最後一個詞單：移到廢紙簍（deletedAt），所在的詞單原樣留着，還原時回到這裡，'trashed'
 */
export function removeFromFolder(word, folderId, now = Date.now()) {
  const before = folderIdsOf(word);
  if (!before.includes(folderId)) return 'unchanged';
  const rest = before.filter((id) => id !== folderId);
  if (rest.length) {
    setFolders(word, rest);
    return 'detached';
  }
  setFolders(word, before);
  word.deletedAt = now;
  return 'trashed';
}

/**
 * 把這個詞所在的詞單改成正好是 ids。
 * 一個都不選：移到廢紙簍，它原來所在的詞單留着（還原時回去），回傳 'trashed'。
 * 否則回傳 'changed' 或 'unchanged'。
 */
export function replaceFolders(word, ids, now = Date.now()) {
  const before = folderIdsOf(word);
  const next = normalizeFolderIds(ids);
  if (!next.length) {
    setFolders(word, before);
    word.deletedAt = now;
    return 'trashed';
  }
  const same = next.length === before.length && next.every((id, i) => id === before[i]);
  setFolders(word, next);
  return same ? 'unchanged' : 'changed';
}

/**
 * 刪除一個詞單：把它由每個詞（廢紙簍裡的也算）的 folderIds 拿走，就地修改。
 *  - 還在其他詞單的詞：只少了這一個，其餘不動。
 *  - 只在這個詞單的詞：改放進 fallbackId；trash 為 true 時同時移到廢紙簍
 *    （已經在廢紙簍的不重設刪除時間）。
 * @returns {{ detached: number, moved: number, trashed: number }}
 */
export function detachFolder(words, folderId, { fallbackId = DEFAULT_FOLDER_ID, trash = false, now = Date.now() } = {}) {
  const report = { detached: 0, moved: 0, trashed: 0 };
  const fallback = fallbackId && fallbackId !== folderId ? fallbackId : DEFAULT_FOLDER_ID;
  for (const word of Array.isArray(words) ? words : []) {
    if (!word) continue;
    const before = folderIdsOf(word);
    if (!before.includes(folderId)) continue;
    const rest = before.filter((id) => id !== folderId);
    if (rest.length) {
      setFolders(word, rest);
      report.detached++;
      continue;
    }
    setFolders(word, [fallback]);
    if (trash && !word.deletedAt) {
      word.deletedAt = now;
      report.trashed++;
    } else {
      report.moved++;
    }
  }
  return report;
}

/**
 * 由廢紙簍還原：回到它刪除前所在、現在還存在的詞單；一個都不在了就放進 fallbackId。
 * @param {Iterable<string>} knownIds 現在存在的詞單 id
 */
export function restoreToFolders(word, knownIds, fallbackId = DEFAULT_FOLDER_ID) {
  const known = knownIds instanceof Set ? knownIds : new Set(knownIds || []);
  const kept = folderIdsOf(word).filter((id) => known.has(id));
  setFolders(word, kept, fallbackId);
  delete word.deletedAt;
  return word;
}

/** 收藏中（不在廢紙簍）而且在這個詞單裡的詞；folderId 為 'all' 或空值時是全部收藏中的詞 */
export function wordsInFolder(words, folderId) {
  const live = (Array.isArray(words) ? words : []).filter((w) => w && !w.deletedAt);
  if (!folderId || folderId === 'all') return live;
  return live.filter((w) => isInFolder(w, folderId));
}

/** 每個詞單有幾個收藏中的詞：一個詞在幾個詞單裡，就在每一個都算一次（總數另外數，每個詞一次） */
export function countByFolder(words) {
  const counts = new Map();
  for (const w of Array.isArray(words) ? words : []) {
    if (!w || w.deletedAt) continue;
    for (const id of folderIdsOf(w)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

/**
 * 只在這個詞單、不在其他詞單的收藏中的詞（刪除詞單時只有它們要決定去哪裡）
 */
export function wordsOnlyInFolder(words, folderId) {
  return wordsInFolder(words, folderId).filter((w) => folderIdsOf(w).length === 1);
}
