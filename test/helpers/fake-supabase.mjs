// 測試用的假 Supabase REST（PostgREST）與假 chrome.storage。
// 只實作生詞本同步用到的部分，但行為盡量貼近真正的伺服器：
//   - id / folder_id 不是 UUID → 22P02（整批失敗）
//   - UNIQUE(owner_id, character)：一般 POST 重複 → 23505；Prefer: resolution=ignore-duplicates 時略過
//   - UPDATE 觸發器把 updated_at 設為伺服器時間
//   - 每次最多回傳 MAX_ROWS 列
//   - wordbook_items.folder_ids（app 的 20261231000000_wordbook_items_folder_ids.sql）：
//       觸發器 wordbook_items_sync_folders：folder_ids 只留這個帳號現有的資料夾、去重複、次序不變，
//       folder_id = 第一個（沒有就是 NULL）；只送 folder_id 的舊用戶端得到 folder_ids = [folder_id]。
//       觸發器 wordbook_folders_detach_items：刪除資料夾時把它由每個詞的 folder_ids 拿走。
//     createServer({ folderIds: false }) 是遷移還沒套用的伺服器：沒有這個欄位，寫入它回 PGRST204。
import { WORDBOOK_KEY, FOLDERS_KEY } from '../../wordbook-sync.js';

export const SUPA = 'https://supa.test';
export const MAX_ROWS = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let seq = 0;
export const newUuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

const res = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
  json: async () => body,
});

/** 伺服器時間以微秒精度的 ISO 字串表示（PostgREST 的格式），每次寫入至少前進 1 微秒 */
export function createServer({ startMs = Date.parse('2026-11-01T00:00:00Z'), folderIds = true } = {}) {
  const server = {
    hasFolderIds: folderIds,
    nowMs: startMs,
    micro: 0,
    items: [],
    folders: [],
    offline: false,
    failNext: null, // { status, body } 下一個請求回傳這個錯誤
    calls: [],
    advance(ms) {
      server.nowMs += ms;
      server.micro = 0;
    },
    stamp() {
      server.micro += 1;
      if (server.micro > 999) {
        server.nowMs += 1;
        server.micro = 0;
      }
      const base = new Date(server.nowMs).toISOString().slice(0, -1); // 去掉 Z
      return `${base}${String(server.micro).padStart(3, '0')}+00:00`;
    },
    table(name) {
      if (name === 'wordbook_items') return server.items;
      if (name === 'wordbook_folders') return server.folders;
      return null;
    },
    item(character, owner = 'u1') {
      return server.items.find((r) => r.character === character && r.owner_id === owner);
    },
    /** 模擬另一個用戶端（App）直接寫入 */
    upsertItem(row) {
      const existing = server.item(row.character, row.owner_id || 'u1');
      if (existing) {
        const before = { folder_id: existing.folder_id, folder_ids: existing.folder_ids };
        Object.assign(existing, row, { updated_at: server.stamp() });
        syncFolders(existing, row, before);
        return existing;
      }
      const created = {
        id: newUuid(), owner_id: 'u1', folder_id: null, folder_ids: [], entry_id: null, simplified: row.character, jyutping: '', yale: '',
        english: [], notes: '', tags: [], source_url: '', source_title: '', deleted_at: null,
        created_at: server.stamp(), ...row,
      };
      created.updated_at = server.stamp();
      syncFolders(created, row, null);
      server.items.push(created);
      return created;
    },
    /** 遷移套用：加上欄位並回填（回填是 UPDATE，所以 updated_at 也會前進） */
    applyFolderIdsMigration() {
      server.hasFolderIds = true;
      for (const it of server.items) {
        it.folder_ids = it.folder_id ? [it.folder_id] : [];
        if (it.folder_id) it.updated_at = server.stamp();
      }
    },
    hardDelete(character) {
      server.items = server.items.filter((r) => r.character !== character);
    },
    countCalls(method, table) {
      return server.calls.filter((c) => c.method === method && c.table === table).length;
    },
  };

  /**
   * 觸發器 wordbook_items_sync_folders。sent：這次寫入送來的欄位；before：更新前的兩個欄位（新增時為 null）。
   */
  function syncFolders(row, sent, before) {
    if (!server.hasFolderIds) {
      delete row.folder_ids;
      return;
    }
    let ids = Array.isArray(row.folder_ids) ? row.folder_ids : [];
    const sentIds = sent && 'folder_ids' in sent;
    const sentSingle = sent && 'folder_id' in sent;
    if (before && !sentIds && sentSingle && sent.folder_id !== before.folder_id) ids = sent.folder_id ? [sent.folder_id] : [];
    else if (!ids.length && row.folder_id) ids = [row.folder_id];
    const owned = new Set(server.folders.filter((f) => f.owner_id === row.owner_id).map((f) => f.id));
    row.folder_ids = [...new Set(ids.map((id) => String(id).toLowerCase()))].filter((id) => owned.has(id));
    row.folder_id = row.folder_ids[0] ?? null;
  }

  const cmp = (a, b) => (Date.parse(a.slice(0, 23) + 'Z') - Date.parse(b.slice(0, 23) + 'Z')) || a.localeCompare(b);

  function matches(row, filters) {
    for (const [k, v] of filters) {
      const dot = v.indexOf('.');
      const op = v.slice(0, dot);
      const val = v.slice(dot + 1);
      if (op === 'eq' && String(row[k]) !== val) return false;
      if (op === 'gte' && cmp(row[k], val) < 0) return false;
      if (op === 'gt' && cmp(row[k], val) <= 0) return false;
    }
    return true;
  }

  function validate(tableName, row) {
    if (row.id !== undefined && !UUID_RE.test(String(row.id))) return { code: '22P02', message: `invalid input syntax for type uuid: "${row.id}"` };
    if (tableName === 'wordbook_items') {
      if (row.folder_id !== null && row.folder_id !== undefined && !UUID_RE.test(String(row.folder_id))) {
        return { code: '22P02', message: `invalid input syntax for type uuid: "${row.folder_id}"` };
      }
      if ('folder_ids' in row) {
        if (!server.hasFolderIds) return { code: 'PGRST204', message: "Could not find the 'folder_ids' column of 'wordbook_items' in the schema cache" };
        if (!Array.isArray(row.folder_ids)) return { code: '23514', message: 'violates check constraint "wordbook_items_folder_ids_is_array"' };
      }
      // 新伺服器：觸發器先把不存在的資料夾濾掉，所以不會走到外鍵檢查
      if (!server.hasFolderIds && row.folder_id && !server.folders.some((f) => f.id === row.folder_id)) return { code: '23503', message: 'violates foreign key constraint' };
      if ('character' in row && !row.character) return { code: '23502', message: 'null value in column "character"' };
      for (const k of ['english', 'tags']) {
        if (k in row && row[k] !== null && typeof row[k] === 'string') server.sawStringJson = true;
      }
    }
    return null;
  }

  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const tableName = u.pathname.replace('/rest/v1/', '');
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    const prefer = opts.headers?.Prefer || '';
    server.calls.push({ method, table: tableName, query: Object.fromEntries(u.searchParams), body, prefer });
    if (server.offline) throw new TypeError('Failed to fetch');
    if (server.failNext) {
      const f = server.failNext;
      server.failNext = null;
      return res(f.status, f.body);
    }
    if (!opts.headers?.Authorization || opts.headers.Authorization === 'Bearer expired') return res(401, { message: 'JWT expired' });
    const table = server.table(tableName);
    if (!table) return res(404, { message: 'not found' });

    const special = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);
    const filters = [...u.searchParams].filter(([k]) => !special.has(k));

    if (method === 'GET') {
      let rows = table.filter((r) => matches(r, filters));
      const order = u.searchParams.get('order');
      if (order) {
        const keys = order.split(',').map((k) => k.split('.')[0]);
        rows = [...rows].sort((a, b) => {
          for (const k of keys) {
            const d = k.endsWith('_at') ? cmp(a[k], b[k]) : String(a[k]).localeCompare(String(b[k]));
            if (d) return d;
          }
          return 0;
        });
      }
      const offset = Number(u.searchParams.get('offset') || 0);
      const limit = Math.min(Number(u.searchParams.get('limit') || MAX_ROWS), MAX_ROWS);
      return res(200, rows.slice(offset, offset + limit).map((r) => ({ ...r })));
    }

    if (method === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const ignore = prefer.includes('resolution=ignore-duplicates');
      for (const row of list) {
        const err = validate(tableName, row);
        if (err) return res(400, err);
      }
      const inserted = [];
      const staged = [];
      for (const row of list) {
        const dup = tableName === 'wordbook_items'
          ? [...table, ...staged].find((r) => r.owner_id === row.owner_id && r.character === row.character)
          : [...table, ...staged].find((r) => r.id === row.id);
        if (dup) {
          if (ignore) continue;
          return res(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
        }
        const created = tableName === 'wordbook_items'
          ? { id: newUuid(), folder_id: null, folder_ids: [], entry_id: null, english: [], tags: [], notes: '', deleted_at: null, created_at: server.stamp(), ...row }
          : { id: newUuid(), color: 'default', sort_order: 0, is_default: false, created_at: server.stamp(), ...row };
        created.updated_at = row.updated_at || server.stamp();
        if (tableName === 'wordbook_items') syncFolders(created, row, null);
        staged.push(created);
        inserted.push({ ...created });
      }
      table.push(...staged);
      return res(201, prefer.includes('return=representation') ? inserted : undefined);
    }

    if (method === 'PATCH') {
      const err = validate(tableName, body);
      if (err) return res(400, err);
      const out = [];
      for (const row of table) {
        if (!matches(row, filters)) continue;
        const before = { folder_id: row.folder_id, folder_ids: row.folder_ids };
        Object.assign(row, body, { updated_at: server.stamp() });
        if (tableName === 'wordbook_items') syncFolders(row, body, before);
        out.push({ ...row });
      }
      return res(200, prefer.includes('return=representation') ? out : undefined);
    }

    if (method === 'DELETE') {
      const gone = table.filter((r) => matches(r, filters));
      const keep = table.filter((r) => !matches(r, filters));
      if (tableName === 'wordbook_items') server.items = keep;
      else {
        server.folders = keep;
        for (const f of gone) {
          for (const it of server.items) {
            if (!server.hasFolderIds) {
              if (it.folder_id === f.id) it.folder_id = null; // 舊伺服器：ON DELETE SET NULL
              continue;
            }
            // 觸發器 wordbook_folders_detach_items（是一次 UPDATE，updated_at 也會前進）
            if (!(it.folder_ids || []).includes(f.id) && it.folder_id !== f.id) continue;
            it.folder_ids = (it.folder_ids || []).filter((id) => id !== f.id);
            it.folder_id = it.folder_ids[0] ?? null;
            it.updated_at = server.stamp();
          }
        }
      }
      return res(200, prefer.includes('return=representation') ? gone.map((r) => ({ ...r })) : undefined);
    }
    return res(405, { message: 'method not allowed' });
  }

  server.fetch = fetch;
  return server;
}

/**
 * 假的 chrome.storage.local。listener(changes) 模擬 chrome.storage.onChanged
 * （background 用它記錄本機改動）。
 */
export function memoryStorage(initial = {}) {
  const data = structuredClone(initial);
  const listeners = [];
  const storage = {
    data,
    onChanged: (fn) => listeners.push(fn),
    get: async (keys) => structuredClone(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
    set: async (items) => {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        const oldValue = data[k] === undefined ? undefined : structuredClone(data[k]);
        data[k] = structuredClone(v);
        if (JSON.stringify(oldValue) !== JSON.stringify(v)) changes[k] = { oldValue, newValue: structuredClone(v) };
      }
      if (Object.keys(changes).length) for (const fn of listeners) Promise.resolve(fn(changes)).catch(() => {});
    },
    remove: async (keys) => {
      const changes = {};
      for (const k of keys) {
        if (k in data) changes[k] = { oldValue: structuredClone(data[k]) };
        delete data[k];
      }
      if (Object.keys(changes).length) for (const fn of listeners) Promise.resolve(fn(changes)).catch(() => {});
    },
  };
  return storage;
}

/** 以 1.5.7 的格式建立一個本機詞條 */
export function localWord(character, extra = {}) {
  return {
    id: `w_${Date.parse('2026-08-01T00:00:00Z')}_${character}`,
    character,
    simplified: character,
    jyutping: 'jyut6',
    yale: 'yuht',
    english: ['word'],
    timestamp: Date.parse('2026-08-01T00:00:00Z'),
    sourceUrl: '',
    sourceTitle: '',
    tags: [],
    folderId: 'default',
    notes: '',
    ...extra,
  };
}

export const words = (storage) => storage.data[WORDBOOK_KEY] || [];
export const word = (storage, character) => words(storage).find((w) => w.character === character);
export const folders = (storage) => storage.data[FOLDERS_KEY] || [];
