/**
 * 生詞本雲端同步（只由 background service worker 執行；頁面與內容腳本以訊息請求同步）。
 *
 * 伺服器結構（app/supabase/migrations/20261003000000_baseline_user_data.sql）：
 *   wordbook_folders(id UUID, owner_id, name, color, sort_order, is_default, created_at, updated_at)
 *   wordbook_items(id UUID, owner_id, folder_id UUID?, folder_ids JSONB, entry_id, character, simplified, jyutping, yale,
 *                  english JSONB, notes, tags JSONB, source_url, source_title, created_at, updated_at, deleted_at)
 *   UNIQUE(owner_id, character)；更新時觸發器把 updated_at 設為 now()。
 *   folder_ids（20261231000000_wordbook_items_folder_ids.sql）：一個詞所在的全部詞單，folder_id 永遠是第一個。
 *   伺服器的觸發器（wordbook_items_sync_folders）會把不是這個帳號現有資料夾的 id 靜靜丟掉，
 *   所以每一輪同步一定先推資料夾、後推詞條（runSync：syncFolders 完成之後才 syncItems）。
 *
 * 做法：
 *  - 本機資料格式不變（chrome.storage.local 的 wordbook / wordbook_folders，與 1.5.7 相同）。
 *    同步狀態另存於 META_KEY：每個詞上次同步時的指紋（base）、本機修改時間（dirty）、
 *    本機永久刪除記錄（purged）、本機資料夾 id ↔ 伺服器 UUID 的對照（folderMap）。
 *  - 先拉後推。拉取以 updated_at 游標做增量並分頁（PostgREST 每次最多 1000 列）；
 *    定期全量拉取以發現伺服器端被永久刪除的列。
 *  - 只推送本機真正改過的詞（指紋與 base 不同）。更新以 `id + updated_at` 作條件（樂觀鎖），
 *    伺服器那一列在拉取後又被別人改過時不覆寫，留待下一輪合併。
 *  - 衝突：兩邊都改 → 較新的贏；一邊刪除、另一邊編輯 → 刪除贏（已刪的詞不會復活）；
 *    只有「刪除之後」明確還原 / 重新收藏才會把詞救回。
 *  - 詞單：本機詞條的 folderIds（本機資料夾 id）↔ 伺服器的 folder_ids（UUID），兩邊都寫 folder_id = 第一個。
 *    成員有變就算改動（指紋包含排序後的成員；只有次序不同不算）。整組以較新的為準，沒有逐個詞單合併。
 *    伺服器還沒有 folder_ids 欄位時（遷移未套用）自動退回只寫 folder_id。
 *  - english / tags 以真正的 JSON 陣列傳送；讀取時容許舊版寫入的字串（'["a","b"]'）並順手修正。
 *  - 錯誤不再只寫 console：狀態（STATUS_KEY）記錄最後錯誤、待同步數、被拒絕的詞與下次重試時間。
 *
 * 以 createWordbookSync({ fetch, storage, getAuth, ... }) 建立，方便在 Node 中以假的 fetch / storage 測試。
 */

import { folderIdsOf, setFolders, detachFolder } from './wordbook-membership.js';

export const META_KEY = 'wordbook_sync_meta';
export const STATUS_KEY = 'wordbook_sync_status';
export const WORDBOOK_KEY = 'wordbook';
export const FOLDERS_KEY = 'wordbook_folders';
export const DEFAULT_FOLDER_KEY = 'wordbook_default_folder_id';

/** 自動建立的預設資料夾名稱（繁／簡）；與 App 的 autoDefaultFolderNames 相同 */
const AUTO_DEFAULT_FOLDER_NAMES = new Set(['生詞本', '生词本']);

/** 內建預設資料夾的本機 id（1.5.7 起一直是這個字串；伺服器端對應 is_default = true 的那一列） */
export const LOCAL_DEFAULT_FOLDER = 'default';

const PAGE_SIZE = 500;
const PUSH_BATCH = 50;
const FULL_PULL_INTERVAL_MS = 6 * 60 * 60 * 1000;
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 30 * 60 * 1000;
const MAX_REJECTED_SHOWN = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

/** 容許舊資料：陣列、JSON 字串（'["a"]'）、普通字串、null */
export function toStringList(value) {
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined).map(String);
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return [];
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s);
        // 重複編碼（'"[\\"a\\"]"'）時再解一層
        return toStringList(parsed);
      } catch {
        return [s];
      }
    }
    if (s.startsWith('"')) {
      try {
        return toStringList(JSON.parse(s));
      } catch {
        return [s];
      }
    }
    return [s];
  }
  return [];
}

const SEE_ALSO_SPAN = /<span class="see-also-link" data-word="[^"<>]*">([^<]*)<\/span>/g;
const YUE_MARKER = '[粵]';

/**
 * 釋義清單 → 可以上傳的純文字：去掉詞典內部的 see-also 標記與 "[粵] " 記號
 * （與 src/shared/dict-text.js 的 cleanGlossList 相同；本檔由 service worker 直接載入，不經打包）。
 * 舊版把詞典的原始字串存進生詞本，這裡在同步時清理，伺服器與 App 不會收到標記。
 */
export function cleanGlossList(list) {
  const out = [];
  for (const raw of toStringList(list)) {
    let line = raw.replace(SEE_ALSO_SPAN, '$1').trimStart();
    if (line.startsWith(YUE_MARKER)) line = line.slice(YUE_MARKER.length);
    line = line.trim();
    if (line && out[out.length - 1] !== line) out.push(line);
  }
  return out;
}

/** 64 位元（兩個 32 位元 FNV-1a）指紋，只用來判斷「有沒有改過」 */
function fingerprint(obj) {
  const s = JSON.stringify(obj);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x811c9dc5) + 0x9e3779b9;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const folderFp = (name, color) => fingerprint({ name: name || '', color: color || 'default' });

const ms = (iso) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

function emptyMeta(userId) {
  return { v: 1, userId, cursor: null, lastFullAt: 0, needFull: true, folderMap: {}, base: {}, folderBase: {}, dirty: {}, purged: {}, folderDirty: {}, folderDeleted: {}, folderGone: {}, rejected: {}, legacyFolders: false };
}

function normalizeMeta(meta, userId) {
  if (!meta || typeof meta !== 'object' || meta.v !== 1 || meta.userId !== userId) return emptyMeta(userId);
  const base = emptyMeta(userId);
  for (const k of Object.keys(base)) {
    if (meta[k] === undefined || meta[k] === null) continue;
    base[k] = meta[k];
  }
  return base;
}

const uniq = (list) => [...new Set(list)];

/**
 * 詞條的指紋。成員（folders）以排序後的樣子計入，所以加進 / 拿出一個詞單一定算改動，只有次序不同不算。
 *
 * 只在一個詞單的詞，指紋與 1.6.0 之前（標準形狀只有單一的 `folder`）完全相同：升級後
 * 上次同步記下的指紋仍然對得上，不會把整本生詞本當成改過而重推一次（那會蓋掉別的裝置的改動）。
 */
function itemFp(c) {
  const sorted = [...c.folders].sort();
  return fingerprint({
    simplified: c.simplified,
    jyutping: c.jyutping,
    yale: c.yale,
    english: c.english,
    notes: c.notes,
    tags: c.tags,
    folder: sorted.length <= 1 ? (sorted[0] ?? null) : sorted,
    sourceUrl: c.sourceUrl,
    sourceTitle: c.sourceTitle,
    entryId: c.entryId,
    deleted: c.deleted,
  });
}

/**
 * 本機詞條 → 同步用的標準形狀。
 * folders：它所在的詞單，伺服器 UUID，次序照本機（第一個就是 folder_id）。
 * @param {(localIds: string[]) => string[]} foldersOf 本機資料夾 id → 伺服器 UUID
 */
function canonLocalItem(item, foldersOf) {
  return {
    simplified: item.simplified || item.character,
    jyutping: item.jyutping || '',
    yale: item.yale || '',
    english: cleanGlossList(item.english),
    notes: item.notes || '',
    tags: toStringList(item.tags),
    folders: foldersOf(folderIdsOf(item)),
    sourceUrl: item.sourceUrl || '',
    sourceTitle: item.sourceTitle || '',
    entryId: Number.isInteger(item.entry_id) ? item.entry_id : null,
    deleted: !!item.deletedAt,
  };
}

/**
 * 伺服器的列 → 標準形狀。
 * folders 取自 folder_ids；沒有這個欄位（遷移未套用）或是空的時退回 [folder_id]。
 * 只留本機認得的資料夾（resolveFolder 回傳 UUID，不認得的回傳 null）；一個都不剩就是預設資料夾。
 */
function canonRemoteItem(row, defaultFolderUuid, resolveFolder) {
  const listed = Array.isArray(row.folder_ids) ? row.folder_ids.filter((id) => typeof id === 'string' && id) : [];
  const raw = listed.length ? listed : row.folder_id ? [row.folder_id] : [];
  const folders = uniq(raw.map(resolveFolder).filter(Boolean));
  if (!folders.length && defaultFolderUuid) folders.push(defaultFolderUuid);
  return {
    simplified: row.simplified || row.character,
    jyutping: row.jyutping || '',
    yale: row.yale || '',
    english: toStringList(row.english),
    notes: row.notes || '',
    tags: toStringList(row.tags),
    folders,
    sourceUrl: row.source_url || '',
    sourceTitle: row.source_title || '',
    entryId: Number.isInteger(row.entry_id) ? row.entry_id : null,
    deleted: !!row.deleted_at,
  };
}

/** 舊版把陣列寫成 JSON 字串；這種列需要重寫一次 */
const isLegacyEncoded = (row) => typeof row.english === 'string' || typeof row.tags === 'string';

/** folder_ids 與 folder_id 一起寫：folder_id 永遠是第一個，沒有就是 null */
function rowBody(character, c, deletedAtMs) {
  return {
    character,
    simplified: c.simplified,
    jyutping: c.jyutping,
    yale: c.yale,
    english: c.english,
    notes: c.notes,
    tags: c.tags,
    folder_id: c.folders[0] || null,
    folder_ids: c.folders,
    source_url: c.sourceUrl,
    source_title: c.sourceTitle,
    entry_id: c.entryId,
    deleted_at: c.deleted ? new Date(deletedAtMs || Date.now()).toISOString() : null,
  };
}

/**
 * 本機資料夾 id → 伺服器 UUID（次序保留、不重複）。
 * 還沒有對照的（資料夾建立失敗，或 id 指向不存在的資料夾）與 skip 裡的（已被別的裝置刪除）拿走；
 * 一個都不剩就是預設資料夾，與只有單一 folderId 時的做法相同。
 */
function mapLocalFolders(localIds, folderMap, defaultUuid, skip = null) {
  const out = [];
  for (const localId of localIds) {
    const id = localId || LOCAL_DEFAULT_FOLDER;
    if (skip && skip.has(id)) continue;
    const mapped = id === LOCAL_DEFAULT_FOLDER ? defaultUuid : folderMap[id];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  if (!out.length && defaultUuid) out.push(defaultUuid);
  return out;
}

class SyncError extends Error {
  constructor(kind, code, message, status = 0) {
    super(message || code || kind);
    this.kind = kind; // 'network' | 'server' | 'auth' | 'rejected'
    this.code = code || kind;
    this.status = status;
  }
}

export function createWordbookSync({
  fetch,
  storage,
  getAuth,
  supabaseUrl,
  anonKey,
  now = () => Date.now(),
  uuid = () => globalThis.crypto.randomUUID(),
  onStatus = () => {},
}) {
  const timeout = (t) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(t) : undefined);

  // ---- 串行佇列：記錄本機改動與同步不會同時改 meta ----
  let chain = Promise.resolve();
  const enqueue = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  async function readStatus() {
    const res = await storage.get([STATUS_KEY]);
    const s = res[STATUS_KEY];
    return s && typeof s === 'object' ? s : { state: 'idle', lastSyncAt: 0, lastError: null, pending: 0, rejected: [], failures: 0, retryAt: 0 };
  }

  async function writeStatus(patch) {
    const next = { ...(await readStatus()), ...patch };
    await storage.set({ [STATUS_KEY]: next });
    try {
      onStatus(next);
    } catch {
      // 狀態通知失敗不影響同步
    }
    return next;
  }

  async function rest(auth, method, table, { query = {}, body, prefer } = {}) {
    const qs = Object.entries(query)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    let res;
    try {
      res = await fetch(`${supabaseUrl}/rest/v1/${table}${qs ? `?${qs}` : ''}`, {
        method,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${auth.accessToken}`,
          'Content-Type': 'application/json',
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: timeout(20000),
      });
    } catch (e) {
      throw new SyncError('network', 'network_error', e?.message || 'network error');
    }
    if (res.ok) {
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    }
    let detail = {};
    try {
      detail = JSON.parse(await res.text()) || {};
    } catch {
      // 非 JSON 的錯誤內容
    }
    const message = detail.message || detail.error || `HTTP ${res.status}`;
    if (res.status === 401) throw new SyncError('auth', 'unauthorized', message, 401);
    if (res.status === 429 || res.status >= 500) throw new SyncError('server', detail.code || `http_${res.status}`, message, res.status);
    throw new SyncError('rejected', detail.code || `http_${res.status}`, message, res.status);
  }

  // 伺服器有沒有 folder_ids 欄位。遷移還沒套用的伺服器會以 PGRST204 拒絕帶這個欄位的寫入：
  // 那時退回只寫 folder_id（伺服器只記得第一個詞單，本機的 folderIds 不變），並在 meta 記下來，
  // 等伺服器有了這個欄位再把多於一個詞單的詞補推一次。
  let serverHasFolderIds = true;
  const withoutFolderIds = (body) => {
    const strip = ({ folder_ids: _dropped, ...rest }) => rest;
    return Array.isArray(body) ? body.map(strip) : strip(body);
  };
  async function writeItems(auth, meta, method, opts) {
    if (!serverHasFolderIds) return rest(auth, method, 'wordbook_items', { ...opts, body: withoutFolderIds(opts.body) });
    try {
      return await rest(auth, method, 'wordbook_items', opts);
    } catch (e) {
      const missingColumn = e.kind === 'rejected' && (e.code === 'PGRST204' || e.code === '42703') && /folder_ids/.test(e.message || '');
      if (!missingColumn) throw e;
      serverHasFolderIds = false;
      meta.legacyFolders = true;
      return rest(auth, method, 'wordbook_items', { ...opts, body: withoutFolderIds(opts.body) });
    }
  }

  /** 詞條推送之後：刪除本機已刪除的資料夾在伺服器上的那一列 */
  async function deleteGoneFolders(auth, meta, report) {
    for (const id of Object.keys(meta.folderGone)) {
      await rest(auth, 'DELETE', 'wordbook_folders', { query: { id: `eq.${id}`, owner_id: `eq.${auth.userId}` } });
      delete meta.folderGone[id];
      report.pushed++;
    }
  }

  /** 依 updated_at 增量（cursor 為 null 時全量），分頁取完 */
  async function pullItems(auth, cursor) {
    const rows = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const query = {
        select: '*',
        owner_id: `eq.${auth.userId}`,
        order: 'updated_at.asc,id.asc',
        limit: String(PAGE_SIZE),
        offset: String(offset),
      };
      if (cursor) query.updated_at = `gte.${cursor}`;
      const page = (await rest(auth, 'GET', 'wordbook_items', { query })) || [];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
    return rows;
  }

  // ------------------------------------------------------------------
  // 本機改動記錄（由 background 的 chrome.storage.onChanged 呼叫）
  // ------------------------------------------------------------------
  function recordLocalChange(changes) {
    return enqueue(async () => {
      const stored = (await storage.get([META_KEY]))[META_KEY];
      if (!stored || stored.v !== 1 || !stored.userId) return false; // 未登入過：首次同步時整批比對
      const meta = normalizeMeta(stored, stored.userId);
      const at = now();
      let touched = false;
      const foldersOf = (localIds) => mapLocalFolders(localIds, meta.folderMap, meta.folderMap[LOCAL_DEFAULT_FOLDER] || null);

      const items = changes[WORDBOOK_KEY];
      if (items) {
        const oldMap = new Map((Array.isArray(items.oldValue) ? items.oldValue : []).map((w) => [w.character, w]));
        const newMap = new Map((Array.isArray(items.newValue) ? items.newValue : []).map((w) => [w.character, w]));
        for (const [ch, w] of newMap) {
          if (!ch) continue;
          const fp = itemFp(canonLocalItem(w, foldersOf));
          const old = oldMap.get(ch);
          if (old && itemFp(canonLocalItem(old, foldersOf)) === fp) continue; // 沒有實質改動
          if (meta.base[ch] && meta.base[ch].fp === fp && !meta.base[ch].gone) continue; // 同步寫回的資料
          meta.dirty[ch] = at;
          delete meta.purged[ch];
          touched = true;
        }
        for (const ch of oldMap.keys()) {
          if (!ch || newMap.has(ch)) continue;
          meta.purged[ch] = at; // 永久刪除（清空廢紙簍 / 30 天自動清除）
          delete meta.dirty[ch];
          touched = true;
        }
      }

      const folders = changes[FOLDERS_KEY];
      if (folders) {
        const oldMap = new Map((Array.isArray(folders.oldValue) ? folders.oldValue : []).map((f) => [f.id, f]));
        const newMap = new Map((Array.isArray(folders.newValue) ? folders.newValue : []).map((f) => [f.id, f]));
        for (const [id, f] of newMap) {
          const old = oldMap.get(id);
          if (old && old.name === f.name && (old.color || 'default') === (f.color || 'default')) continue;
          const synced = meta.folderBase[meta.folderMap[id]];
          if (synced && synced.fp === folderFp(f.name, f.color)) continue; // 同步寫回的資料
          meta.folderDirty[id] = at;
          delete meta.folderDeleted[id];
          touched = true;
        }
        for (const id of oldMap.keys()) {
          if (newMap.has(id) || id === LOCAL_DEFAULT_FOLDER) continue;
          meta.folderDeleted[id] = at;
          delete meta.folderDirty[id];
          touched = true;
        }
      }

      if (touched) await storage.set({ [META_KEY]: meta });
      return touched;
    });
  }

  // ------------------------------------------------------------------
  // 資料夾：全量比對（數量少），建立本機 id ↔ UUID 對照
  // ------------------------------------------------------------------
  async function syncFolders(auth, meta, report) {
    const remote = (await rest(auth, 'GET', 'wordbook_folders', {
      query: { select: '*', owner_id: `eq.${auth.userId}`, order: 'created_at.asc,id.asc', limit: '1000' },
    })) || [];
    const remoteById = new Map(remote.map((r) => [r.id, r]));
    // 本機已刪除、伺服器那一列還沒刪的資料夾（上一輪在刪除之前中斷）：當作已經不在
    for (const id of Object.keys(meta.folderGone)) {
      if (remoteById.has(id)) remoteById.delete(id);
      else delete meta.folderGone[id];
    }

    const stored = await storage.get([FOLDERS_KEY, DEFAULT_FOLDER_KEY]);
    let local = Array.isArray(stored[FOLDERS_KEY]) ? stored[FOLDERS_KEY].map((f) => ({ ...f })) : [];
    if (!local.some((f) => f.id === LOCAL_DEFAULT_FOLDER)) {
      local.unshift({ id: LOCAL_DEFAULT_FOLDER, name: '生詞本', nameI18nKey: 'folderDefault', color: 'default', createdAt: 0, isDefault: true });
    }
    let localChanged = false;
    const removedLocalIds = new Set();

    const uuidToLocal = () => {
      const m = new Map();
      for (const [l, u] of Object.entries(meta.folderMap)) m.set(u, l);
      return m;
    };

    // 內建預設資料夾 ↔ 伺服器 is_default = true 的那一列。
    // 多於一列時取最早的（created_at.asc,id.asc；App 合併重複預設資料夾時保留的也是這一列），
    // 所以以前對應到的那列若已被刪除、取消預設，或不是最早的，一律改對應到它，各裝置才會一致。
    // 伺服器上已有預設資料夾時絕不另建，免得 App 剛合併完又多出一個。
    const serverDefault = remote.find((r) => r.is_default);
    const previousDefault = meta.folderMap[LOCAL_DEFAULT_FOLDER];
    let defaultUuid = previousDefault;
    const keepMapped = defaultUuid && remoteById.has(defaultUuid) && (!serverDefault || serverDefault.id === defaultUuid);
    if (!keepMapped) {
      if (serverDefault) {
        defaultUuid = serverDefault.id;
      } else {
        const def = local.find((f) => f.id === LOCAL_DEFAULT_FOLDER);
        const created = await rest(auth, 'POST', 'wordbook_folders', {
          body: { id: uuid(), owner_id: auth.userId, name: def?.name || '生詞本', color: def?.color || 'default', sort_order: 0, is_default: true },
          prefer: 'return=representation',
        });
        const row = created?.[0];
        if (!row) throw new SyncError('rejected', 'default_folder_failed', 'could not create default folder');
        remote.push(row);
        remoteById.set(row.id, row);
        defaultUuid = row.id;
        report.pushed++;
      }
      meta.folderMap[LOCAL_DEFAULT_FOLDER] = defaultUuid;
      meta.folderBase[defaultUuid] = { u: remoteById.get(defaultUuid).updated_at, fp: '' };
    }

    // 本機已刪除的資料夾：這裡只把它當作已經不在，伺服器那一列留到詞條推送之後才刪（deleteGoneFolders）。
    // 本機刪除時已經把它由每個詞拿走（detachFolder）；詞條先推上去，伺服器刪除資料夾時就沒有列要改。
    // 反過來先刪資料夾的話，伺服器的觸發器會改那些詞的列（updated_at 前進），接着的推送全部變成衝突。
    for (const localId of Object.keys(meta.folderDeleted)) {
      const id = meta.folderMap[localId];
      if (id && id !== defaultUuid && remoteById.has(id)) {
        meta.folderGone[id] = now();
        remoteById.delete(id);
      }
      if (id) delete meta.folderBase[id];
      delete meta.folderMap[localId];
      delete meta.folderDeleted[localId];
    }

    // 其他裝置在首次同步前自動建立的重複預設「生詞本」：App 會把詞移到 defaultUuid 並刪除它。
    // 在那之前視為預設資料夾的別名，不在本機多出一個「生詞本」，裡面的詞也歸入內建預設資料夾。
    const defaultAliases = new Set(
      remote.filter((r) => r.is_default && r.id !== defaultUuid && AUTO_DEFAULT_FOLDER_NAMES.has((r.name || '').trim())).map((r) => r.id),
    );
    for (const [l, u] of Object.entries(meta.folderMap)) {
      if (l !== LOCAL_DEFAULT_FOLDER && defaultAliases.has(u)) {
        // 以前把它當成普通資料夾拉下來過：本機那個資料夾併回內建預設資料夾
        removedLocalIds.add(l);
        local = local.filter((f) => f.id !== l);
        delete meta.folderMap[l];
        delete meta.folderBase[u];
        localChanged = true;
      }
    }

    const reverse = uuidToLocal();

    // 伺服器 → 本機
    for (const r of remoteById.values()) {
      if (r.id === defaultUuid || defaultAliases.has(r.id)) continue;
      const localId = reverse.get(r.id);
      const lf = localId ? local.find((f) => f.id === localId) : null;
      const base = meta.folderBase[r.id];
      const remoteFp = folderFp(r.name, r.color);
      if (!lf) {
        // 本機有同名、尚未對應的資料夾：對應起來，不另建一個
        const twin = !localId && local.find((f) => f.id !== LOCAL_DEFAULT_FOLDER && !meta.folderMap[f.id] && f.name === r.name);
        if (twin) {
          meta.folderMap[twin.id] = r.id;
          meta.folderBase[r.id] = { u: r.updated_at, fp: folderFp(twin.name, twin.color) };
          reverse.set(r.id, twin.id);
          continue;
        }
        const id = localId || r.id;
        local.push({ id, name: r.name, color: r.color || 'default', sortOrder: r.sort_order ?? 0, isDefault: false, createdAt: ms(r.created_at) || now() });
        meta.folderMap[id] = r.id;
        meta.folderBase[r.id] = { u: r.updated_at, fp: remoteFp };
        localChanged = true;
        report.pulled++;
        continue;
      }
      const localFp = folderFp(lf.name, lf.color);
      const remoteChanged = !base || base.u !== r.updated_at;
      const localDirty = !base || base.fp !== localFp;
      if (remoteChanged && (!localDirty || ms(r.updated_at) >= (meta.folderDirty[localId] || 0))) {
        if (localFp !== remoteFp) {
          lf.name = r.name;
          lf.color = r.color || 'default';
          localChanged = true;
          report.pulled++;
        }
        meta.folderBase[r.id] = { u: r.updated_at, fp: remoteFp };
        delete meta.folderDirty[localId];
      } else if (localDirty) {
        const updated = await rest(auth, 'PATCH', 'wordbook_folders', {
          query: { id: `eq.${r.id}`, owner_id: `eq.${auth.userId}` },
          body: { name: lf.name, color: lf.color || 'default' },
          prefer: 'return=representation',
        });
        const row = updated?.[0];
        if (row) {
          meta.folderBase[r.id] = { u: row.updated_at, fp: localFp };
          delete meta.folderDirty[localId];
          report.pushed++;
        }
      }
    }

    // 本機 → 伺服器（新資料夾，或伺服器端已刪除的資料夾）
    for (const lf of [...local]) {
      if (lf.id === LOCAL_DEFAULT_FOLDER) continue;
      const mapped = meta.folderMap[lf.id];
      if (mapped && remoteById.has(mapped)) continue;
      if (mapped && meta.folderBase[mapped] && !meta.folderDirty[lf.id]) {
        // 以前同步過、現在伺服器沒有、本機也沒再改：別的裝置刪除了它
        removedLocalIds.add(lf.id);
        local = local.filter((f) => f.id !== lf.id);
        delete meta.folderBase[mapped];
        delete meta.folderMap[lf.id];
        localChanged = true;
        report.pulled++;
        continue;
      }
      // 伺服器已有同名、尚未對應的資料夾（例如另一個瀏覽器建立的）：直接對應，不重複建立
      const mappedIds = new Set(Object.values(meta.folderMap));
      const sameName = [...remoteById.values()].find((r) => r.id !== defaultUuid && !defaultAliases.has(r.id) && !mappedIds.has(r.id) && r.name === lf.name);
      if (sameName) {
        meta.folderMap[lf.id] = sameName.id;
        meta.folderBase[sameName.id] = { u: sameName.updated_at, fp: folderFp(sameName.name, sameName.color) };
        if ((lf.color || 'default') !== (sameName.color || 'default')) {
          lf.color = sameName.color || 'default';
          localChanged = true;
        }
        delete meta.folderDirty[lf.id];
        continue;
      }
      const id = mapped || uuid();
      const created = await rest(auth, 'POST', 'wordbook_folders', {
        body: {
          id,
          owner_id: auth.userId,
          name: lf.name || '未命名',
          color: lf.color || 'default',
          sort_order: typeof lf.sortOrder === 'number' ? lf.sortOrder : local.indexOf(lf),
          is_default: false,
        },
        prefer: 'return=representation',
      });
      const row = created?.[0];
      if (!row) continue;
      meta.folderMap[lf.id] = row.id;
      meta.folderBase[row.id] = { u: row.updated_at, fp: folderFp(lf.name, lf.color) };
      remoteById.set(row.id, row);
      delete meta.folderDirty[lf.id];
      report.pushed++;
    }

    // 以前對應的預設資料夾還在、只是不再是預設（使用者改了名，App 合併時只取消預設）：
    // 它已在上面變成本機的普通資料夾。本機「生詞本」裡上次同步時就在它裡面、之後沒改過的詞跟着搬過去，
    // 不會因為改對應而被推到新的預設資料夾。
    let movedItems = null;
    if (previousDefault && previousDefault !== defaultUuid && remoteById.has(previousDefault) && !defaultAliases.has(previousDefault)) {
      const targetLocal = uuidToLocal().get(previousDefault);
      const list = (await storage.get([WORDBOOK_KEY]))[WORDBOOK_KEY];
      if (targetLocal && Array.isArray(list)) {
        let moved = false;
        const next = list.map((w) => {
          if (!w || !w.character) return w;
          const ids = folderIdsOf(w);
          if (ids.length !== 1 || ids[0] !== LOCAL_DEFAULT_FOLDER) return w; // 只在「生詞本」裡的詞
          const b = meta.base[w.character];
          if (!b || b.gone || meta.dirty[w.character]) return w;
          if (itemFp(canonLocalItem(w, () => [previousDefault])) !== b.fp) return w;
          moved = true;
          return setFolders({ ...w }, [targetLocal]);
        });
        if (moved) {
          movedItems = next;
          localChanged = true;
        }
      }
    }

    // 清掉已不存在的對照
    for (const [localId, id] of Object.entries(meta.folderMap)) {
      if (localId === LOCAL_DEFAULT_FOLDER) continue;
      if (!remoteById.has(id) || !local.some((f) => f.id === localId)) {
        delete meta.folderMap[localId];
        delete meta.folderBase[id];
      }
    }

    if (localChanged) {
      const patch = { [FOLDERS_KEY]: local };
      if (movedItems) patch[WORDBOOK_KEY] = movedItems;
      if (removedLocalIds.has(stored[DEFAULT_FOLDER_KEY])) patch[DEFAULT_FOLDER_KEY] = LOCAL_DEFAULT_FOLDER;
      await storage.set({ [META_KEY]: meta });
      await storage.set(patch);
    }
    // 別名資料夾不算已知資料夾：裡面的詞在本機歸入預設資料夾，不會因此把 folder_id 推回伺服器
    const knownRemote = new Set([...remoteById.keys()].filter((id) => !defaultAliases.has(id)));
    return { defaultUuid, removedLocalIds, knownRemote, defaultAliases };
  }

  // ------------------------------------------------------------------
  // 詞條
  // ------------------------------------------------------------------
  async function syncItems(auth, meta, folders, report, { full }) {
    const { defaultUuid, removedLocalIds, knownRemote, defaultAliases } = folders;
    const foldersOf = (localIds) => mapLocalFolders(localIds, meta.folderMap, defaultUuid, removedLocalIds);
    const localFolderOf = (folderUuid) => {
      if (!folderUuid || folderUuid === defaultUuid) return LOCAL_DEFAULT_FOLDER;
      for (const [l, u] of Object.entries(meta.folderMap)) if (u === folderUuid) return l;
      return LOCAL_DEFAULT_FOLDER;
    };
    // 伺服器的資料夾 id → 本機認得的 UUID：重複的預設資料夾（別名）算作預設資料夾，不認得的不要
    const resolveFolder = (id) => (knownRemote.has(id) ? id : defaultAliases.has(id) ? defaultUuid : null);

    const readLocal = async () => {
      const list = (await storage.get([WORDBOOK_KEY]))[WORDBOOK_KEY];
      return Array.isArray(list) ? list : [];
    };
    const localList = await readLocal();
    const local = new Map();
    for (const w of localList) if (w && w.character && !local.has(w.character)) local.set(w.character, w);

    // 本機沒有、又沒有刪除記錄的已同步詞（例如寫入被別的頁面覆蓋）：以伺服器為準補回，需要全量拉取
    for (const [ch, b] of Object.entries(meta.base)) {
      if (local.has(ch) || b.gone || meta.purged[ch]) continue;
      delete meta.base[ch];
      full = true;
    }
    for (const ch of Object.keys(meta.purged)) {
      if (local.has(ch) || !meta.base[ch]) delete meta.purged[ch]; // 又加回來了，或本來就沒同步過
    }

    const useFull = full || !meta.cursor || meta.needFull || now() - (meta.lastFullAt || 0) > FULL_PULL_INTERVAL_MS;
    const rows = await pullItems(auth, useFull ? null : meta.cursor);
    report.pulledRows = rows.length;
    report.full = useFull;

    // 伺服器的列帶着 folder_ids：欄位已經在了
    if (rows.some((r) => r && Array.isArray(r.folder_ids))) {
      serverHasFolderIds = true;
      if (meta.legacyFolders) {
        // 之前只寫得上 folder_id：在幾個詞單裡的詞當作本機剛改過，這一輪把完整的成員補推上去
        // （不這樣做的話，伺服器回填出來的 [folder_id] 會被當成較新的改動，把本機的其他詞單蓋掉）
        // 回填是一次 UPDATE，那些列的 updated_at 是遷移套用的時間：本機的改動要算得比它新
        let after = now();
        for (const r of rows) after = Math.max(after, ms(r.updated_at) + 1);
        for (const [ch, w] of local) {
          if (folderIdsOf(w).length > 1 && meta.base[ch]) {
            meta.base[ch] = { ...meta.base[ch], fp: '' };
            meta.dirty[ch] = after;
          }
        }
        meta.legacyFolders = false;
      }
    }

    // 伺服器的列 id → 本機上次同步時它在哪個字之下。同一列換了字（App 把簡體寫法改回繁體詞頭）時用來認出改名
    const baseCharsById = new Map();
    for (const [ch, b] of Object.entries(meta.base)) {
      if (!b || !b.id) continue;
      if (!baseCharsById.has(b.id)) baseCharsById.set(b.id, []);
      baseCharsById.get(b.id).push(ch);
    }

    const remoteChanged = new Map();
    const remoteIds = new Set();
    const renames = []; // { r, former: [舊的字…] }
    let cursor = meta.cursor;
    for (const r of rows) {
      if (!r || !r.character) continue;
      remoteIds.add(r.id);
      if (!cursor || ms(r.updated_at) > ms(cursor) || (ms(r.updated_at) === ms(cursor) && r.updated_at > cursor)) cursor = r.updated_at;
      const former = (baseCharsById.get(r.id) || []).filter((ch) => ch !== r.character);
      if (former.length) {
        renames.push({ r, former });
        remoteChanged.set(r.character, r);
        continue;
      }
      const b = meta.base[r.character];
      if (b && b.id === r.id && b.u === r.updated_at && !isLegacyEncoded(r)) continue;
      remoteChanged.set(r.character, r);
    }

    // 全量拉取才知道伺服器端哪些列被永久刪除（例如 App 清空廢紙簍）
    const remoteGone = new Set();
    if (useFull) {
      for (const [ch, b] of Object.entries(meta.base)) {
        if (b.id && !remoteIds.has(b.id) && !remoteChanged.has(ch)) remoteGone.add(ch);
      }
    }

    // ---- 決定每個詞的處理方式 ----
    const applyLocal = new Map(); // character → 詞條物件（寫回本機）或 null（從本機移除）
    const creates = []; // { ch, canon, item }
    const updates = []; // { ch, canon, item, id, u }
    const deletes = []; // { ch, id, u }
    const adoptBase = (ch, r, canon, extra = {}) => {
      meta.base[ch] = { id: r.id, u: r.updated_at, fp: itemFp(canon), ...(canon.deleted ? { del: 1 } : {}), ...extra };
      delete meta.dirty[ch];
      delete meta.rejected[ch];
    };
    const toLocalItem = (r, canon, existing) => {
      const item = {
        ...(existing || { id: r.id, timestamp: ms(r.created_at) || now() }),
        character: r.character,
        simplified: canon.simplified,
        jyutping: canon.jyutping,
        yale: canon.yale,
        english: canon.english,
        notes: canon.notes,
        tags: canon.tags,
        sourceUrl: canon.sourceUrl,
        sourceTitle: canon.sourceTitle,
        entry_id: canon.entryId,
      };
      // folderIds 與 folderId 一起寫（folderId 是第一個）
      setFolders(item, canon.folders.map(localFolderOf), LOCAL_DEFAULT_FOLDER);
      if (canon.deleted) item.deletedAt = ms(r.deleted_at) || now();
      else delete item.deletedAt;
      return item;
    };

    // ---- 改名：伺服器同一列（同一個 id）現在在另一個字之下 ----
    // 本機那個詞跟着改名（筆記、標籤、本機的 id 與收藏時間都留着），同步記錄也搬到新的字之下，
    // 之後照一般規則與伺服器那一列合併。不這樣做的話本機會同時有新舊兩個寫法，而舊的那個
    // 永遠對不上伺服器的列（每一輪都衝突）。
    for (const { r, former } of renames) {
      const to = r.character;
      for (const from of former) {
        const old = local.get(from);
        const oldBase = meta.base[from];
        const target = local.get(to);
        if (old && !target) {
          const moved = { ...old, character: to };
          local.set(to, moved);
          applyLocal.set(to, moved);
          if (meta.dirty[from]) meta.dirty[to] = meta.dirty[from];
        } else if (old && target) {
          // 兩個寫法本機都有（以前的版本留下的重複）：留新的那個，舊的筆記與標籤併進去
          const notes = target.notes || old.notes || '';
          const tags = [...new Set([...toStringList(target.tags), ...toStringList(old.tags)])];
          if (notes !== (target.notes || '') || tags.length !== toStringList(target.tags).length) {
            const merged = { ...target, notes, tags };
            local.set(to, merged);
            applyLocal.set(to, merged);
            meta.dirty[to] = now();
          }
        } else if (!old && !target && meta.purged[from]) {
          meta.purged[to] = meta.purged[from]; // 本機已永久刪除：刪除記錄跟着那一列
        }
        if (!meta.base[to] && oldBase) meta.base[to] = oldBase;
        if (old) {
          local.delete(from);
          applyLocal.set(from, null);
        }
        delete meta.base[from];
        delete meta.dirty[from];
        delete meta.purged[from];
        delete meta.rejected[from];
        report.pulled++;
      }
    }

    const chars = new Set([...local.keys(), ...remoteChanged.keys(), ...remoteGone, ...Object.keys(meta.purged)]);
    for (const ch of chars) {
      const l = local.get(ch);
      const r = remoteChanged.get(ch);
      const b = meta.base[ch];
      const lc = l ? canonLocalItem(l, foldersOf) : null;
      const lfp = lc ? itemFp(lc) : null;
      const rc = r ? canonRemoteItem(r, defaultUuid, resolveFolder) : null;

      // 伺服器端已永久刪除
      if (remoteGone.has(ch)) {
        const readded = l && !lc.deleted && (meta.dirty[ch] || 0) > ms(b.u) && (b.del || b.gone);
        delete meta.base[ch];
        delete meta.purged[ch];
        if (readded) {
          creates.push({ ch, canon: lc, item: l });
        } else {
          if (l) applyLocal.set(ch, null);
          delete meta.dirty[ch];
          report.pulled++;
        }
        continue;
      }

      // 本機已永久刪除
      if (!l) {
        const purgedAt = meta.purged[ch];
        if (purgedAt && b) {
          const cur = r || { id: b.id, updated_at: b.u };
          if (r && !rc.deleted && ms(r.updated_at) > purgedAt) {
            // 別的裝置在這之後還原了它：還原贏
            applyLocal.set(ch, toLocalItem(r, rc, null));
            adoptBase(ch, r, rc);
            delete meta.purged[ch];
            report.pulled++;
          } else {
            deletes.push({ ch, id: cur.id, u: cur.updated_at });
          }
          continue;
        }
        if (r) {
          // 伺服器有、本機沒有：新詞（已在廢紙簍的只記錄，不放進本機）
          if (rc.deleted) {
            adoptBase(ch, r, rc, { gone: 1 });
          } else {
            const item = toLocalItem(r, rc, null);
            applyLocal.set(ch, item);
            adoptBase(ch, r, rc);
            report.pulled++;
            if (isLegacyEncoded(r)) updates.push({ ch, canon: rc, item, id: r.id, u: r.updated_at, repair: true });
          }
        }
        continue;
      }

      const kind = !b ? 'create' : (b.del || b.gone) && !lc.deleted ? 'restore' : lfp === b.fp && !b.gone ? null : lc.deleted && !b.del ? 'delete' : 'edit';
      // 沒有記錄到修改時間的新詞用收藏時間（升級後第一次同步、登入時合併），其餘用現在
      const localAt = meta.dirty[ch] || (kind === 'create' ? l.timestamp || 0 : now());

      if (!r) {
        if (kind === 'create') creates.push({ ch, canon: lc, item: l });
        else if (kind) updates.push({ ch, canon: lc, item: l, id: b.id, u: b.u });
        continue;
      }

      const rfp = itemFp(rc);
      const remoteAt = ms(r.updated_at);
      if (!kind || lfp === rfp) {
        // 只有伺服器改過，或兩邊結果相同
        if (lfp !== rfp) {
          applyLocal.set(ch, toLocalItem(r, rc, l));
          report.pulled++;
        }
        adoptBase(ch, r, rc);
        if (isLegacyEncoded(r)) updates.push({ ch, canon: rc, item: toLocalItem(r, rc, l), id: r.id, u: r.updated_at, repair: true });
        continue;
      }

      let localWins;
      if (rc.deleted) {
        // 伺服器端是刪除：只有在那之後明確還原 / 重新收藏才救回
        localWins = (kind === 'restore' || kind === 'create') && !lc.deleted && localAt > remoteAt;
      } else if (kind === 'delete') {
        localWins = true; // 本機刪除、伺服器編輯：刪除贏
      } else {
        localWins = localAt > remoteAt;
      }

      if (localWins) {
        let canon = lc;
        if (kind === 'create' && !rc.deleted) {
          // 兩邊各自收藏了同一個詞：以較新的為主，空白欄位由另一邊補上
          // 兩邊所在的詞單都留着（較新那一邊的在前）
          const filled = { ...lc, notes: lc.notes || rc.notes, tags: lc.tags.length ? lc.tags : rc.tags, english: lc.english.length ? lc.english : rc.english, entryId: lc.entryId ?? rc.entryId, folders: uniq([...lc.folders, ...rc.folders]) };
          if (itemFp(filled) !== lfp) {
            canon = filled;
            const item = toLocalItem(r, canon, l);
            if (l.deletedAt) item.deletedAt = l.deletedAt;
            applyLocal.set(ch, item);
          }
        }
        updates.push({ ch, canon, item: l, id: r.id, u: r.updated_at });
      } else {
        let canon = rc;
        let merged = false;
        if (kind === 'create' && !rc.deleted) {
          const filled = { ...rc, notes: rc.notes || lc.notes, tags: rc.tags.length ? rc.tags : lc.tags, english: rc.english.length ? rc.english : lc.english, entryId: rc.entryId ?? lc.entryId, folders: uniq([...rc.folders, ...lc.folders]) };
          merged = itemFp(filled) !== rfp;
          canon = filled;
        }
        applyLocal.set(ch, toLocalItem(r, canon, l));
        adoptBase(ch, r, rc);
        if (merged) {
          meta.dirty[ch] = now();
          updates.push({ ch, canon, item: l, id: r.id, u: r.updated_at });
        }
        report.pulled++;
      }
    }

    // 所在資料夾已被別的裝置刪除的詞：只由那個詞單拿走，還在其他詞單的留在那裡；
    // 一個詞單都不剩的回到預設資料夾（伺服器的觸發器對那一列做的是同一件事）
    if (removedLocalIds.size) {
      const detach = (w) => {
        if (!folderIdsOf(w).some((id) => removedLocalIds.has(id))) return null;
        const next = { ...w };
        for (const id of removedLocalIds) detachFolder([next], id, { fallbackId: LOCAL_DEFAULT_FOLDER });
        return next;
      };
      for (const [ch, l] of local) {
        if (applyLocal.has(ch)) continue;
        const next = detach(l);
        if (next) applyLocal.set(ch, next);
      }
      for (const [ch, cur] of applyLocal) {
        const next = cur && detach(cur);
        if (next) applyLocal.set(ch, next);
      }
    }

    // ---- 先寫回本機（meta 先存，background 的改動記錄才會認得這是同步寫回的資料）----
    if (applyLocal.size) {
      await storage.set({ [META_KEY]: meta });
      const fresh = await readLocal(); // 重新讀取，盡量不蓋掉同步期間別的頁面寫入的詞
      const out = [];
      const seen = new Set();
      for (const w of fresh) {
        if (!w || !w.character) continue;
        if (applyLocal.has(w.character)) {
          const next = applyLocal.get(w.character);
          if (next && !seen.has(w.character)) out.push(next);
        } else {
          out.push(w);
        }
        seen.add(w.character);
      }
      const added = [];
      for (const [ch, next] of applyLocal) if (next && !seen.has(ch)) added.push(next);
      added.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      await storage.set({ [WORDBOOK_KEY]: [...added, ...out] });
    }

    // ---- 推送 ----
    const reject = (ch, fp, e) => {
      meta.rejected[ch] = { fp, code: e.code, message: String(e.message || '').slice(0, 200), at: now() };
      report.rejected++;
    };
    const skipRejected = (ch, fp) => meta.rejected[ch] && meta.rejected[ch].fp === fp && !report.retryRejected;

    const pendingCreates = creates.filter((c) => !skipRejected(c.ch, itemFp(c.canon)));
    const insertRow = (c) => ({
      id: uuid(),
      owner_id: auth.userId,
      ...rowBody(c.ch, c.canon, c.item.deletedAt),
      created_at: new Date(c.item.timestamp || now()).toISOString(),
    });
    const afterInsert = (c, row) => {
      meta.base[c.ch] = { id: row.id, u: row.updated_at, fp: itemFp(c.canon), ...(c.canon.deleted ? { del: 1 } : {}) };
      delete meta.dirty[c.ch];
      delete meta.rejected[c.ch];
      report.pushed++;
    };
    const insertOpts = { query: { on_conflict: 'owner_id,character' }, prefer: 'resolution=ignore-duplicates,return=representation' };
    for (let i = 0; i < pendingCreates.length; i += PUSH_BATCH) {
      const batch = pendingCreates.slice(i, i + PUSH_BATCH);
      let returned;
      try {
        returned = (await writeItems(auth, meta, 'POST', { ...insertOpts, body: batch.map(insertRow) })) || [];
      } catch (e) {
        if (e.kind !== 'rejected') throw e;
        // 整批被拒絕（其中一列有問題）：逐列重試，找出是哪一列
        returned = [];
        for (const c of batch) {
          try {
            const one = await writeItems(auth, meta, 'POST', { ...insertOpts, body: [insertRow(c)] });
            if (one?.[0]) returned.push(one[0]);
            else meta.needFull = true;
          } catch (e2) {
            if (e2.kind !== 'rejected') throw e2;
            reject(c.ch, itemFp(c.canon), e2);
          }
        }
      }
      const byChar = new Map(returned.map((row) => [row.character, row]));
      for (const c of batch) {
        const row = byChar.get(c.ch);
        if (row) afterInsert(c, row);
        else if (!meta.rejected[c.ch]) meta.needFull = true; // 伺服器已有這個詞（別的裝置剛加）：下一輪全量合併
      }
    }

    for (const u of updates) {
      const fp = itemFp(u.canon);
      if (skipRejected(u.ch, fp)) continue;
      try {
        const res = await writeItems(auth, meta, 'PATCH', {
          query: { id: `eq.${u.id}`, owner_id: `eq.${auth.userId}`, updated_at: `eq.${u.u}` },
          body: rowBody(u.ch, u.canon, u.item.deletedAt),
          prefer: 'return=representation',
        });
        const row = res?.[0];
        if (row) {
          meta.base[u.ch] = { id: row.id, u: row.updated_at, fp, ...(u.canon.deleted ? { del: 1 } : {}) };
          delete meta.dirty[u.ch];
          delete meta.rejected[u.ch];
          if (!u.repair) report.pushed++;
        } else {
          meta.needFull = true; // 伺服器那一列在拉取後又變了（或被刪除）：不覆寫，下一輪再合併
          report.conflicts++;
        }
      } catch (e) {
        if (e.kind !== 'rejected') throw e;
        reject(u.ch, fp, e);
      }
    }

    for (const d of deletes) {
      try {
        const res = await rest(auth, 'DELETE', 'wordbook_items', {
          query: { id: `eq.${d.id}`, owner_id: `eq.${auth.userId}`, updated_at: `eq.${d.u}` },
          prefer: 'return=representation',
        });
        if (res?.[0]) {
          delete meta.base[d.ch];
          delete meta.purged[d.ch];
          report.pushed++;
        } else {
          meta.needFull = true;
          report.conflicts++;
        }
      } catch (e) {
        if (e.kind !== 'rejected') throw e;
        reject(d.ch, 'purge', e);
      }
    }

    meta.cursor = cursor || meta.cursor;
    if (useFull) {
      meta.lastFullAt = now();
      if (!report.conflicts && !creates.some((c) => !meta.base[c.ch] && !meta.rejected[c.ch])) meta.needFull = false;
    }
    for (const ch of Object.keys(meta.rejected)) if (!local.has(ch) && !meta.purged[ch]) delete meta.rejected[ch];
    const waiting = new Set(Object.keys(meta.rejected));
    for (const c of creates) if (!meta.base[c.ch]) waiting.add(c.ch);
    for (const u of updates) if (!u.repair && meta.base[u.ch]?.fp !== itemFp(u.canon)) waiting.add(u.ch);
    for (const d of deletes) if (meta.base[d.ch]) waiting.add(d.ch);
    report.pending = waiting.size;
  }

  // ------------------------------------------------------------------
  // 對外介面
  // ------------------------------------------------------------------
  let running = null;
  let rerun = null;

  async function runSync(opts) {
    const status = await readStatus();
    if (!opts.manual && status.retryAt && now() < status.retryAt) return { ok: false, skipped: 'backoff', status };

    let auth = await getAuth({ force: false });
    if (!auth) {
      return { ok: false, error: 'not_signed_in', status: await writeStatus({ state: 'signed_out', pending: 0, rejected: [], lastError: null, retryAt: 0, failures: 0 }) };
    }
    await writeStatus({ state: 'syncing' });

    const report = { pulled: 0, pushed: 0, rejected: 0, conflicts: 0, pending: 0, pulledRows: 0, full: false, retryRejected: !!opts.manual };
    const attempt = async () => {
      const meta = normalizeMeta((await storage.get([META_KEY]))[META_KEY], auth.userId);
      try {
        const folders = await syncFolders(auth, meta, report);
        // 手動同步一律全量：增量只拉 updated_at 在游標之後的列，別的裝置遲上傳的詞要全量才拉得到
        await syncItems(auth, meta, folders, report, { full: !!(opts.full || opts.manual) });
        await deleteGoneFolders(auth, meta, report);
      } finally {
        await storage.set({ [META_KEY]: meta }); // 已完成的部分保留，下次從這裡繼續
      }
      return meta;
    };

    try {
      let meta;
      try {
        meta = await attempt();
      } catch (e) {
        if (e.kind !== 'auth') throw e;
        auth = await getAuth({ force: true }); // access token 過期：續期後重試一次
        if (!auth) throw e;
        meta = await attempt();
      }
      const rejected = Object.entries(meta.rejected)
        .slice(0, MAX_REJECTED_SHOWN)
        .map(([character, r]) => ({ character, code: r.code, message: r.message }));
      const lastError = rejected.length
        ? { kind: 'rejected', code: rejected[0].code, message: rejected[0].message, at: now(), count: Object.keys(meta.rejected).length }
        : null;
      const next = await writeStatus({
        state: rejected.length ? 'error' : 'idle',
        lastSyncAt: now(),
        lastError,
        pending: report.pending,
        rejected,
        failures: 0,
        retryAt: 0,
      });
      return { ok: !rejected.length, report, status: next };
    } catch (e) {
      const kind = e.kind || 'unknown';
      const failures = (status.failures || 0) + 1;
      const retryAt = kind === 'auth' ? 0 : now() + Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
      const next = await writeStatus({
        state: kind === 'network' ? 'offline' : kind === 'auth' ? 'auth_error' : 'error',
        lastError: { kind, code: e.code || 'sync_failed', message: String(e.message || e).slice(0, 200), at: now() },
        failures,
        retryAt,
      });
      return { ok: false, error: e.code || 'sync_failed', report, status: next };
    }
  }

  /**
   * 同步一次。同時只跑一個；執行中再被要求時，結束後補跑一次。
   * @param {{ manual?: boolean, full?: boolean }} opts manual：使用者按下「立即同步」（略過退避、重試被拒絕的詞）
   */
  function sync(opts = {}) {
    if (running) {
      rerun = { manual: !!(opts.manual || rerun?.manual), full: !!(opts.full || rerun?.full) };
      return running;
    }
    running = enqueue(() => runSync(opts)).finally(() => {
      running = null;
      if (rerun) {
        const next = rerun;
        rerun = null;
        sync(next).catch(() => {});
      }
    });
    return running;
  }

  /**
   * 登出時：本機生詞與同步記錄都保留（同一帳號再登入時接著增量同步，登出期間的改動照樣推送；
   * 換了帳號時 normalizeMeta 會重設記錄，本機生詞併入新帳號）。
   */
  function reset() {
    return enqueue(async () => {
      await writeStatus({ state: 'signed_out', lastSyncAt: 0, lastError: null, pending: 0, rejected: [], failures: 0, retryAt: 0 });
    });
  }

  return { sync, recordLocalChange, reset, status: readStatus };
}
