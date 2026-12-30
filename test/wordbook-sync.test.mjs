// node --test test/
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { createWordbookSync, toStringList, isUuid, META_KEY, STATUS_KEY, WORDBOOK_KEY, FOLDERS_KEY, DEFAULT_FOLDER_KEY } from '../wordbook-sync.js';
import { createServer, memoryStorage, localWord, newUuid, words, word, folders, SUPA } from './helpers/fake-supabase.mjs';
import { detachFolder, replaceFolders, restoreToFolders, setFolders, addToFolders, removeFromFolder, folderIdsOf } from '../wordbook-membership.js';

/** 一個用戶端（瀏覽器）：自己的 storage、時鐘與同步引擎；storage 改動會像 background 一樣被記錄 */
function client(server, { initial = {}, user = 'u1', token = 'A1' } = {}) {
  const storage = memoryStorage(initial);
  const c = { storage, user, token, clockSkew: 0 };
  c.now = () => server.nowMs + c.clockSkew;
  c.engine = createWordbookSync({
    fetch: (...a) => server.fetch(...a),
    storage,
    getAuth: async ({ force } = {}) => {
      if (!c.user) return null;
      if (force && c.freshToken) c.token = c.freshToken;
      return { accessToken: c.token, userId: c.user };
    },
    supabaseUrl: SUPA,
    anonKey: 'anon',
    now: c.now,
    uuid: newUuid,
  });
  storage.onChanged((changes) => c.engine.recordLocalChange(changes));
  c.sync = (opts) => c.engine.sync(opts);
  c.status = () => storage.data[STATUS_KEY];
  c.meta = () => storage.data[META_KEY];
  // 模擬擴展頁面 / 內容腳本對生詞本的操作
  c.save = async (character, extra = {}) => {
    const list = [...words(storage)];
    const i = list.findIndex((w) => w.character === character);
    if (i !== -1) {
      if (!list[i].deletedAt) return; // 已收藏：重複收藏不做任何事
      const revived = { ...list[i], timestamp: c.now() };
      delete revived.deletedAt;
      list.splice(i, 1);
      list.unshift(revived);
    } else {
      const fresh = localWord(character, { id: `w_${c.now()}_x`, timestamp: c.now(), ...extra });
      setFolders(fresh, folderIdsOf(fresh)); // 與擴展一樣：folderIds 是真相，folderId 是它的第一個
      list.unshift(fresh);
    }
    await storage.set({ [WORDBOOK_KEY]: list });
  };
  c.edit = async (character, updates) => storage.set({ [WORDBOOK_KEY]: words(storage).map((w) => (w.character === character ? { ...w, ...updates } : w)) });
  c.trash = async (character) => storage.set({ [WORDBOOK_KEY]: words(storage).map((w) => (w.character === character && !w.deletedAt ? { ...w, deletedAt: c.now() } : w)) });
  c.emptyTrash = async () => storage.set({ [WORDBOOK_KEY]: words(storage).filter((w) => !w.deletedAt) });
  c.addFolder = async (id, name, color = 'default') => storage.set({ [FOLDERS_KEY]: [...folders(storage), { id, name, color, createdAt: c.now(), isDefault: false }] });
  // 與生詞本頁的 deleteFolder 一樣：由每個詞拿走這個資料夾；只在它裡面的詞搬到預設（或移到廢紙簍）
  c.removeFolder = async (id, { trash = false } = {}) => {
    await storage.set({ [FOLDERS_KEY]: folders(storage).filter((f) => f.id !== id) });
    const list = words(storage).map((w) => ({ ...w }));
    detachFolder(list, id, { fallbackId: 'default', trash, now: c.now() });
    await storage.set({ [WORDBOOK_KEY]: list });
  };
  /** 對一個詞做一個成員操作（fn 直接改那個詞的副本） */
  c.mutate = async (character, fn) => storage.set({ [WORDBOOK_KEY]: words(storage).map((w) => {
    if (w.character !== character) return w;
    const copy = { ...w };
    fn(copy);
    return copy;
  }) });
  c.setLists = (character, ids) => c.mutate(character, (w) => replaceFolders(w, ids, c.now()));
  c.addLists = (character, ids) => c.mutate(character, (w) => addToFolders(w, ids));
  c.removeFromList = (character, id) => c.mutate(character, (w) => removeFromFolder(w, id, c.now()));
  c.restore = (character) => c.mutate(character, (w) => restoreToFolders(w, folders(storage).map((f) => f.id), 'default'));
  return c;
}

/** 讓 storage 的改動記錄（recordLocalChange）先跑完 */
const tick = () => new Promise((r) => setTimeout(r, 5));

const active = (storage) => words(storage).filter((w) => !w.deletedAt).map((w) => w.character).sort();

describe('工具函數', () => {
  test('toStringList 容許舊版的字串編碼', () => {
    assert.deepEqual(toStringList(['a', 'b']), ['a', 'b']);
    assert.deepEqual(toStringList('["a","b"]'), ['a', 'b']);
    assert.deepEqual(toStringList('"[\\"a\\"]"'), ['a']);
    assert.deepEqual(toStringList('plain'), ['plain']);
    assert.deepEqual(toStringList(''), []);
    assert.deepEqual(toStringList(null), []);
    assert.deepEqual(toStringList('[broken'), ['[broken']);
  });
  test('isUuid', () => {
    assert.equal(isUuid('default'), false);
    assert.equal(isUuid('folder_1760000000000_ab12'), false);
    assert.equal(isUuid('3f2b8c1e-9d4a-4c1b-8e2f-0a1b2c3d4e5f'), true);
  });
});

describe('空狀態', () => {
  test('未登入：不發出任何請求，狀態為 signed_out', async () => {
    const server = createServer();
    const c = client(server, { user: null, initial: { [WORDBOOK_KEY]: [localWord('你好')] } });
    const r = await c.sync();
    assert.equal(r.ok, false);
    assert.equal(r.error, 'not_signed_in');
    assert.equal(server.calls.length, 0);
    assert.equal(c.status().state, 'signed_out');
  });

  test('本機與伺服器都是空的：只建立預設資料夾，沒有錯誤', async () => {
    const server = createServer();
    const c = client(server);
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 0);
    assert.equal(server.folders.length, 1);
    assert.equal(server.folders[0].is_default, true);
    assert.ok(isUuid(server.folders[0].id));
    assert.equal(c.status().state, 'idle');
    await c.sync();
    assert.equal(server.folders.length, 1, '重複同步不會再建立資料夾');
  });

  test('本機是空的、伺服器有詞：全部拉下來（已在廢紙簍的不放進本機）', async () => {
    const server = createServer();
    server.upsertItem({ character: '食飯', english: ['eat'], tags: ['food'], notes: 'n' });
    server.upsertItem({ character: '舊詞', deleted_at: server.stamp() });
    const c = client(server);
    await c.sync();
    assert.deepEqual(active(c.storage), ['食飯']);
    assert.equal(word(c.storage, '舊詞'), undefined);
    assert.deepEqual(word(c.storage, '食飯').english, ['eat']);
    assert.equal(word(c.storage, '食飯').folderId, 'default');
    assert.equal(server.countCalls('PATCH', 'wordbook_items'), 0, '沒有本機改動就不推送');
  });
});

describe('資料夾 id 對照', () => {
  test("內建 'default' 與 'folder_…' 都以 UUID 上傳，詞條的 folder_id 也是 UUID", async () => {
    const server = createServer();
    const c = client(server, {
      initial: {
        [FOLDERS_KEY]: [
          { id: 'default', name: '生詞本', color: 'default', createdAt: 0, isDefault: true },
          { id: 'folder_1760000000000_ab12', name: 'HSK', color: 'red', createdAt: 1, isDefault: false },
        ],
        [WORDBOOK_KEY]: [localWord('你好'), localWord('多謝', { folderId: 'folder_1760000000000_ab12' })],
      },
    });
    const r = await c.sync();
    assert.equal(r.ok, true, JSON.stringify(r.status));
    assert.equal(server.folders.length, 2);
    for (const f of server.folders) assert.ok(isUuid(f.id));
    const def = server.folders.find((f) => f.is_default);
    const hsk = server.folders.find((f) => f.name === 'HSK');
    assert.equal(server.item('你好').folder_id, def.id);
    assert.equal(server.item('多謝').folder_id, hsk.id);
    // 本機 id 不變（UI 仍以 'default' 判斷內建資料夾），對照表持久化
    assert.equal(word(c.storage, '多謝').folderId, 'folder_1760000000000_ab12');
    assert.equal(c.meta().folderMap.default, def.id);
    assert.equal(c.meta().folderMap['folder_1760000000000_ab12'], hsk.id);
  });

  test('伺服器已有預設資料夾：對應到它，不另建', async () => {
    const server = createServer();
    const existing = newUuid();
    server.folders.push({ id: existing, owner_id: 'u1', name: '預設生詞', color: 'default', sort_order: 0, is_default: true, created_at: server.stamp(), updated_at: server.stamp() });
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好')] } });
    await c.sync();
    assert.equal(server.folders.length, 1);
    assert.equal(server.item('你好').folder_id, existing);
  });

  test('重複的預設「生詞本」：改對應最早的那個，不另建；App 合併刪除重複的之後詞條都還在', async () => {
    const server = createServer();
    const later = newUuid();
    server.folders.push({ id: later, owner_id: 'u1', name: '生詞本', color: 'default', sort_order: 0, is_default: true, created_at: server.stamp(), updated_at: server.stamp() });
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好')] } });
    await c.sync();
    assert.equal(c.meta().folderMap.default, later);

    // 另一部裝置更早建立的預設資料夾同步上來了（created_at 較早），裡面有詞
    const earliest = newUuid();
    server.folders.push({ id: earliest, owner_id: 'u1', name: '生詞本', color: 'default', sort_order: 0, is_default: true, created_at: '2020-01-01T00:00:00.000000+00:00', updated_at: server.stamp() });
    server.upsertItem({ character: '落雨', folder_id: earliest });
    server.advance(1000);
    await c.sync();
    assert.equal(server.folders.length, 2, '伺服器已有預設資料夾：不另建');
    assert.equal(c.meta().folderMap.default, earliest, '與 App 保留的一致：最早的那個');
    assert.deepEqual(folders(c.storage).map((f) => f.id).filter((id) => id !== 'default'), [], '重複的「生詞本」不會變成本機另一個資料夾');
    assert.equal(word(c.storage, '你好').folderId, 'default');
    assert.equal(word(c.storage, '落雨').folderId, 'default');

    // App 合併：詞移到最早的那個，刪除重複的
    for (const it of server.items) if (it.folder_id === later) Object.assign(it, { folder_id: earliest, updated_at: server.stamp() });
    server.folders = server.folders.filter((f) => f.id !== later);
    server.advance(1000);
    await c.sync();
    assert.equal(server.folders.length, 1, '不會把刪掉的預設資料夾建回來');
    assert.equal(server.folders[0].id, earliest);
    assert.equal(c.meta().folderMap.default, earliest);
    assert.deepEqual(active(c.storage), ['你好', '落雨']);
    assert.equal(word(c.storage, '你好').folderId, 'default');
    assert.equal(server.item('你好').folder_id, earliest);
    assert.equal(server.item('你好').deleted_at, null);
  });

  test('重複的預設資料夾被使用者改名、取消預設：變回普通資料夾，詞條留在裡面', async () => {
    const server = createServer();
    const mine = newUuid();
    server.folders.push({ id: mine, owner_id: 'u1', name: '生詞本', color: 'default', sort_order: 0, is_default: true, created_at: server.stamp(), updated_at: server.stamp() });
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好')] } });
    await c.sync();

    const earliest = newUuid();
    server.folders.push({ id: earliest, owner_id: 'u1', name: '生詞本', color: 'default', sort_order: 0, is_default: true, created_at: '2020-01-01T00:00:00.000000+00:00', updated_at: server.stamp() });
    Object.assign(server.folders.find((f) => f.id === mine), { name: '我的生字', is_default: false, updated_at: server.stamp() });
    server.advance(1000);
    await c.sync();

    assert.equal(c.meta().folderMap.default, earliest);
    assert.equal(server.folders.length, 2);
    const custom = folders(c.storage).find((f) => f.name === '我的生字');
    assert.ok(custom, '改名的資料夾出現在本機');
    assert.equal(c.meta().folderMap[custom.id], mine);
    assert.equal(word(c.storage, '你好').folderId, custom.id);
    assert.equal(server.item('你好').folder_id, mine);
  });

  test('伺服器的資料夾出現在本機；同名資料夾對應而不重複建立', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder('folder_1_aaaa', '歌詞', 'blue');
    await a.save('落雨', { folderId: 'folder_1_aaaa' });
    await a.sync();
    const b = client(server);
    await b.addFolder('folder_2_bbbb', '歌詞', 'green');
    await b.sync();
    assert.equal(server.folders.filter((f) => f.name === '歌詞').length, 1);
    assert.equal(word(b.storage, '落雨').folderId, 'folder_2_bbbb');
    const c = client(server);
    await c.sync();
    assert.equal(folders(c.storage).filter((f) => f.name === '歌詞').length, 1);
    assert.equal(word(c.storage, '落雨').folderId, folders(c.storage).find((f) => f.name === '歌詞').id);
  });

  test('刪除資料夾會傳到伺服器與另一個用戶端，詞條回到預設資料夾', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder('folder_1_aaaa', '臨時');
    await a.save('落雨', { folderId: 'folder_1_aaaa' });
    await a.sync();
    const b = client(server);
    await b.sync();
    assert.equal(folders(b.storage).length, 2);

    server.advance(1000);
    await a.removeFolder('folder_1_aaaa');
    await a.sync();
    assert.equal(server.folders.length, 1);
    server.advance(1000);
    await b.sync();
    assert.deepEqual(folders(b.storage).map((f) => f.id), ['default']);
    assert.equal(word(b.storage, '落雨').folderId, 'default');
    assert.equal(server.item('落雨').deleted_at, null);
  });
});

describe('english / tags 是真正的 JSON 陣列', () => {
  test('上傳的是陣列，不是字串', async () => {
    const server = createServer();
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好', { english: ['hello', 'hi'], tags: ['greeting'] })] } });
    await c.sync();
    assert.deepEqual(server.item('你好').english, ['hello', 'hi']);
    assert.deepEqual(server.item('你好').tags, ['greeting']);
    assert.equal(server.sawStringJson, undefined);
  });

  test('伺服器上舊版寫入的字串：讀成陣列，並把那一列修正為陣列', async () => {
    const server = createServer();
    server.upsertItem({ character: '你好', english: '["hello","hi"]', tags: '["greeting"]' });
    const c = client(server);
    await c.sync();
    assert.deepEqual(word(c.storage, '你好').english, ['hello', 'hi']);
    assert.deepEqual(word(c.storage, '你好').tags, ['greeting']);
    assert.deepEqual(server.item('你好').english, ['hello', 'hi']);
    assert.deepEqual(server.item('你好').tags, ['greeting']);
  });

  test('本機舊資料的 english 是字串也能同步', async () => {
    const server = createServer();
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好', { english: 'hello', tags: undefined })] } });
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.deepEqual(server.item('你好').english, ['hello']);
    assert.deepEqual(server.item('你好').tags, []);
  });
});

describe('只推送改過的詞', () => {
  test('第二次同步沒有任何寫入；改一個詞只 PATCH 那一列', async () => {
    const server = createServer();
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('一'), localWord('二'), localWord('三')] } });
    await c.sync();
    assert.equal(server.items.length, 3);
    const before = server.calls.length;
    server.advance(60_000);
    await c.sync();
    const writes = server.calls.slice(before).filter((x) => x.method !== 'GET');
    assert.equal(writes.length, 0);

    await c.edit('二', { notes: '筆記' });
    server.advance(1000);
    const mark = server.calls.length;
    await c.sync();
    const patches = server.calls.slice(mark).filter((x) => x.method === 'PATCH' && x.table === 'wordbook_items');
    assert.equal(patches.length, 1);
    assert.equal(patches[0].body.character, '二');
    assert.equal(server.item('二').notes, '筆記');
    assert.equal(patches[0].body.updated_at, undefined, '不自己寫 updated_at，由伺服器決定');
  });

  test('重複收藏、重複刪除不會產生多餘的列或請求', async () => {
    const server = createServer();
    const c = client(server);
    await c.save('你好');
    await c.save('你好');
    await c.sync();
    await c.sync();
    assert.equal(server.items.length, 1);
    await c.trash('你好');
    await c.trash('你好');
    server.advance(1000);
    await c.sync();
    const mark = server.calls.length;
    await c.sync();
    assert.equal(server.calls.slice(mark).filter((x) => x.method !== 'GET').length, 0);
    assert.ok(server.item('你好').deleted_at);
    assert.equal(server.items.length, 1);
  });

  test('同時呼叫 sync 多次：只跑一輪再補一輪，不會重複插入', async () => {
    const server = createServer();
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('一'), localWord('二')] } });
    await Promise.all([c.sync(), c.sync(), c.sync()]);
    await c.sync();
    assert.equal(server.items.length, 2);
    assert.equal(server.countCalls('POST', 'wordbook_items'), 1);
  });
});

describe('兩個用戶端', () => {
  async function pair() {
    const server = createServer();
    const a = client(server);
    const b = client(server);
    await a.save('你好');
    await a.sync();
    await b.sync();
    assert.deepEqual(active(b.storage), ['你好']);
    return { server, a, b };
  }

  test('兩邊都編輯同一個詞：較新的贏，兩邊最後一致', async () => {
    const { server, a, b } = await pair();
    server.advance(10_000);
    await a.edit('你好', { notes: 'A 的筆記' });
    server.advance(10_000);
    await b.edit('你好', { notes: 'B 的筆記（較新）' });
    await a.sync(); // A 先推
    server.advance(1000);
    // B 的修改時間（T+20s）早於 A 推送到伺服器的時間（T+20s 之後）→ 伺服器較新
    await b.sync();
    await a.sync();
    assert.equal(word(a.storage, '你好').notes, word(b.storage, '你好').notes);
    assert.equal(server.item('你好').notes, word(a.storage, '你好').notes);

    // 反過來：B 在 A 推送之後才編輯 → B 贏
    server.advance(10_000);
    await a.edit('你好', { notes: 'A2' });
    await a.sync();
    server.advance(10_000);
    await b.edit('你好', { notes: 'B2' });
    await b.sync();
    server.advance(1000);
    await a.sync();
    assert.equal(server.item('你好').notes, 'B2');
    assert.equal(word(a.storage, '你好').notes, 'B2');
  });

  test('一邊刪除、另一邊編輯：刪除贏，不會復活', async () => {
    const { server, a, b } = await pair();
    server.advance(10_000);
    await a.trash('你好');
    await a.sync();
    server.advance(10_000);
    await b.edit('你好', { notes: '離線時寫的筆記' }); // B 還不知道已被刪除，而且編輯時間較晚
    await b.sync();
    assert.ok(server.item('你好').deleted_at, '伺服器仍是已刪除');
    assert.ok(word(b.storage, '你好').deletedAt, 'B 本機也進了廢紙簍');
    server.advance(1000);
    await a.sync();
    assert.ok(word(a.storage, '你好').deletedAt);
    assert.deepEqual(active(a.storage), []);
    assert.deepEqual(active(b.storage), []);
  });

  test('一邊編輯並已同步、另一邊之後刪除：刪除贏', async () => {
    const { server, a, b } = await pair();
    server.advance(10_000);
    await b.trash('你好'); // B 離線刪除
    server.advance(10_000);
    await a.edit('你好', { notes: '後來的編輯' });
    await a.sync();
    server.advance(1000);
    await b.sync();
    assert.ok(server.item('你好').deleted_at);
    server.advance(1000);
    await a.sync();
    assert.ok(word(a.storage, '你好').deletedAt);
  });

  test('刪除之後明確重新收藏：救回來，兩邊都看得到', async () => {
    const { server, a, b } = await pair();
    server.advance(10_000);
    await a.trash('你好');
    await a.sync();
    server.advance(1000);
    await b.sync();
    assert.deepEqual(active(b.storage), []);
    server.advance(10_000);
    await b.save('你好'); // 從廢紙簍還原
    await b.sync();
    assert.equal(server.item('你好').deleted_at, null);
    server.advance(1000);
    await a.sync();
    assert.deepEqual(active(a.storage), ['你好']);
    assert.equal(server.items.length, 1);
  });

  test('清空廢紙簍會刪除伺服器那一列，另一邊也消失，之後不再出現', async () => {
    const { server, a, b } = await pair();
    server.advance(1000);
    await a.trash('你好');
    await a.sync();
    server.advance(1000);
    await b.sync();
    await a.emptyTrash();
    server.advance(1000);
    await a.sync();
    assert.equal(server.items.length, 0);
    server.advance(1000);
    await b.sync({ full: true });
    assert.equal(word(b.storage, '你好'), undefined);
    await a.sync({ full: true });
    await b.sync({ full: true });
    assert.equal(server.items.length, 0, '兩邊都不會把它推回去');
  });

  test('App 在伺服器端永久刪除一個詞：下次全量同步時本機移除，不會推回去', async () => {
    const { server, a } = await pair();
    server.hardDelete('你好');
    server.advance(1000);
    await a.sync({ full: true });
    assert.equal(word(a.storage, '你好'), undefined);
    assert.equal(server.items.length, 0);
  });

  test('兩邊各自收藏同一個詞（首次登入合併）：只有一列，筆記與標籤互補', async () => {
    const server = createServer();
    server.upsertItem({ character: '你好', notes: 'App 的筆記', tags: [], english: ['hello'] });
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好', { tags: ['ext'], notes: '' })] } });
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 1);
    assert.equal(server.item('你好').notes, 'App 的筆記');
    assert.deepEqual(server.item('你好').tags, ['ext']);
    assert.equal(word(c.storage, '你好').notes, 'App 的筆記');
    assert.deepEqual(word(c.storage, '你好').tags, ['ext']);
  });

  test('伺服器上已刪除的詞，不會被升級前就存在的本機舊詞復活', async () => {
    const server = createServer();
    server.upsertItem({ character: '你好', deleted_at: server.stamp() }); // App 上個月刪除
    // 本機的收藏時間（2026-08）早於刪除時間（2026-11）
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('你好')] } });
    await c.sync();
    assert.ok(server.item('你好').deleted_at);
    assert.ok(word(c.storage, '你好').deletedAt);
  });

  test('拉取之後、推送之前伺服器那一列又被改了：不覆寫，下一輪合併', async () => {
    const { server, a } = await pair();
    server.advance(10_000);
    await a.edit('你好', { notes: 'A' });
    // 在 A 的 PATCH 之前插入 App 的寫入
    const realFetch = server.fetch;
    let injected = false;
    const c = a;
    c.engine = createWordbookSync({
      fetch: async (url, opts) => {
        if (!injected && opts.method === 'PATCH' && url.includes('wordbook_items')) {
          injected = true;
          server.advance(5000);
          server.upsertItem({ character: '你好', notes: 'App 剛剛寫的' });
        }
        return realFetch(url, opts);
      },
      storage: c.storage,
      getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }),
      supabaseUrl: SUPA,
      anonKey: 'anon',
      now: c.now,
      uuid: newUuid,
    });
    const r1 = await c.engine.sync();
    assert.equal(server.item('你好').notes, 'App 剛剛寫的', '條件更新沒有命中，不覆寫');
    assert.equal(r1.report.conflicts, 1);
    server.advance(1000);
    await c.engine.sync();
    assert.equal(word(c.storage, '你好').notes, 'App 剛剛寫的');
  });
});

describe('離線與錯誤', () => {
  test('離線：狀態為 offline 並記錄錯誤；恢復後把離線期間的改動推上去', async () => {
    const server = createServer();
    const c = client(server);
    await c.save('一');
    await c.sync();
    server.offline = true;
    await c.save('二');
    await c.trash('一');
    const r = await c.sync();
    assert.equal(r.ok, false);
    assert.equal(c.status().state, 'offline');
    assert.equal(c.status().lastError.kind, 'network');
    assert.ok(c.status().retryAt > c.now());
    assert.equal(server.items.length, 1);

    // 退避期間自動同步略過；使用者手動同步不受限
    const skipped = await c.sync();
    assert.equal(skipped.skipped, 'backoff');
    server.offline = false;
    const ok = await c.sync({ manual: true });
    assert.equal(ok.ok, true);
    assert.equal(c.status().state, 'idle');
    assert.equal(c.status().lastError, null);
    assert.equal(c.status().retryAt, 0);
    assert.ok(server.item('一').deleted_at);
    assert.equal(server.item('二').deleted_at, null);
  });

  test('連續失敗時退避時間加倍，時間到了自動重試', async () => {
    const server = createServer();
    const c = client(server);
    await c.save('一');
    server.offline = true;
    await c.sync();
    const first = c.status().retryAt - c.now();
    server.advance(first + 1);
    await c.sync();
    const second = c.status().retryAt - c.now();
    assert.ok(second >= first * 2 - 1, `${second} vs ${first}`);
    server.offline = false;
    server.advance(second + 1);
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 1);
  });

  test('伺服器 5xx：不丟資料，之後重試成功', async () => {
    const server = createServer();
    const c = client(server);
    await c.save('一');
    server.failNext = { status: 503, body: { message: 'upstream' } };
    const r = await c.sync();
    assert.equal(r.ok, false);
    assert.equal(c.status().state, 'error');
    const ok = await c.sync({ manual: true });
    assert.equal(ok.ok, true);
    assert.equal(server.items.length, 1);
  });

  test('access token 過期：續期後重試一次', async () => {
    const server = createServer();
    const c = client(server, { token: 'expired' });
    c.freshToken = 'A2';
    await c.save('一');
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 1);
  });

  test('續期也失敗：狀態為 auth_error，本機資料保留', async () => {
    const server = createServer();
    const c = client(server, { token: 'expired' });
    await c.save('一');
    const r = await c.sync();
    assert.equal(r.ok, false);
    assert.equal(c.status().state, 'auth_error');
    assert.deepEqual(active(c.storage), ['一']);
  });

  test('一列被伺服器拒絕：其他詞照常上傳，被拒絕的詞顯示在狀態中', async () => {
    const server = createServer();
    const realFetch = server.fetch;
    const c = client(server);
    // 伺服器拒絕含有「壞」字的列（模擬 CHECK 限制）
    const rejecting = async (url, opts) => {
      const body = opts.body ? JSON.parse(opts.body) : null;
      const list = Array.isArray(body) ? body : body ? [body] : [];
      if (url.includes('wordbook_items') && opts.method !== 'GET' && list.some((r) => r.character === '壞')) {
        return { ok: false, status: 400, text: async () => JSON.stringify({ code: '23514', message: 'violates check constraint' }) };
      }
      return realFetch(url, opts);
    };
    c.engine = createWordbookSync({ fetch: rejecting, storage: c.storage, getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }), supabaseUrl: SUPA, anonKey: 'anon', now: c.now, uuid: newUuid });
    await c.storage.set({ [WORDBOOK_KEY]: [localWord('好'), localWord('壞'), localWord('靚')] });
    const r = await c.engine.sync();
    assert.equal(r.ok, false);
    assert.deepEqual(server.items.map((i) => i.character).sort(), ['好', '靚']);
    const status = c.status();
    assert.equal(status.state, 'error');
    assert.equal(status.rejected.length, 1);
    assert.equal(status.rejected[0].character, '壞');
    assert.equal(status.rejected[0].code, '23514');
    assert.equal(status.pending, 1);
    assert.deepEqual(active(c.storage), ['壞', '好', '靚'].sort(), '被拒絕的詞留在本機');

    // 自動同步不重複送出同一個被拒絕的內容
    const mark = server.calls.length;
    await c.engine.sync();
    assert.equal(server.calls.slice(mark).filter((x) => x.method === 'POST').length, 0);
  });
});

describe('分頁', () => {
  test('伺服器超過 1000 列：全部拉到本機', async () => {
    const server = createServer();
    for (let i = 0; i < 2345; i++) server.upsertItem({ character: `詞${i}` });
    const c = client(server);
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(words(c.storage).length, 2345);
    const gets = server.calls.filter((x) => x.method === 'GET' && x.table === 'wordbook_items');
    assert.ok(gets.length >= 5, `分 ${gets.length} 頁`);
    assert.ok(gets.every((g) => Number(g.query.limit) <= 1000));
  });

  test('之後的同步是增量的：只拉游標之後的列', async () => {
    const server = createServer();
    for (let i = 0; i < 1200; i++) server.upsertItem({ character: `詞${i}` });
    const c = client(server);
    await c.sync();
    server.advance(60_000);
    server.upsertItem({ character: '新詞' });
    const mark = server.calls.length;
    const r = await c.sync();
    const gets = server.calls.slice(mark).filter((x) => x.method === 'GET' && x.table === 'wordbook_items');
    assert.equal(gets.length, 1);
    assert.ok(gets[0].query.updated_at.startsWith('gte.'));
    assert.ok(r.report.pulledRows < 10, `拉了 ${r.report.pulledRows} 列`);
    assert.ok(word(c.storage, '新詞'));
  });

  test('本機 1200 個新詞：分批上傳，全部成功', async () => {
    const server = createServer();
    const list = [];
    for (let i = 0; i < 1200; i++) list.push(localWord(`詞${i}`));
    const c = client(server, { initial: { [WORDBOOK_KEY]: list } });
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 1200);
    assert.equal(r.status.pending, 0);
  });
});

describe('帳號切換與資料安全', () => {
  test('換了帳號：同步記錄重設，本機生詞併入新帳號，資料夾取得新的 UUID', async () => {
    const server = createServer();
    const c = client(server);
    await c.addFolder('folder_1_aaaa', '歌詞');
    await c.save('你好', { folderId: 'folder_1_aaaa' });
    await c.sync();
    const firstFolderId = c.meta().folderMap['folder_1_aaaa'];
    c.user = 'u2';
    const r = await c.sync();
    assert.equal(r.ok, true, JSON.stringify(r.status));
    assert.equal(c.meta().userId, 'u2');
    assert.ok(server.item('你好', 'u2'));
    assert.ok(server.item('你好', 'u1'), '原帳號的資料不受影響');
    assert.notEqual(c.meta().folderMap['folder_1_aaaa'], firstFolderId);
  });

  test('本機生詞本意外變成空的（沒有刪除記錄）：不會把伺服器資料刪掉，而是補回來', async () => {
    const server = createServer();
    const c = client(server, { initial: { [WORDBOOK_KEY]: [localWord('一'), localWord('二')] } });
    await c.sync();
    // 繞過 onChanged（模擬 background 沒收到事件就被寫壞）
    c.storage.data[WORDBOOK_KEY] = [];
    await c.sync();
    assert.equal(server.items.length, 2);
    assert.deepEqual(active(c.storage), ['一', '二']);
  });

  test('同步寫回本機的資料不會被當成本機改動再推一次', async () => {
    const server = createServer();
    server.upsertItem({ character: '你好', notes: 'x' });
    const c = client(server);
    await c.sync();
    server.advance(1000);
    const mark = server.calls.length;
    await c.sync();
    assert.equal(server.calls.slice(mark).filter((x) => x.method !== 'GET').length, 0);
    assert.deepEqual(c.meta().dirty, {});
  });

  test('預設資料夾指向已被刪除的資料夾時，改回內建預設', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder('folder_1_aaaa', '臨時');
    await a.sync();
    const b = client(server);
    await b.sync();
    const bFolder = folders(b.storage).find((f) => f.name === '臨時').id;
    await b.storage.set({ [DEFAULT_FOLDER_KEY]: bFolder });
    server.advance(1000);
    await a.removeFolder('folder_1_aaaa');
    await a.sync();
    server.advance(1000);
    await b.sync();
    assert.equal(b.storage.data[DEFAULT_FOLDER_KEY], 'default');
  });
});

describe('App 把同一列改了字（簡體寫法 → 繁體詞頭）', () => {
  const rename = (server, from, to) => Object.assign(server.item(from), { character: to, updated_at: server.stamp() });

  test('本機那個詞跟着改名：只有一個，筆記、標籤與收藏時間都在，沒有衝突', async () => {
    const server = createServer();
    const c = client(server);
    await c.sync();
    await c.save('学习', { simplified: '学习', notes: '我的筆記', tags: ['hsk'], entry_id: 75664 });
    await tick();
    await c.sync();
    const savedAt = word(c.storage, '学习').timestamp;
    const rowId = server.item('学习').id;

    server.advance(60_000);
    rename(server, '学习', '學習');
    const r = await c.sync();
    assert.equal(r.ok, true);
    assert.equal(r.report.conflicts, 0);
    assert.equal(r.report.pending, 0);
    assert.deepEqual(words(c.storage).map((w) => w.character), ['學習']);
    const w = word(c.storage, '學習');
    assert.equal(w.notes, '我的筆記');
    assert.deepEqual(w.tags, ['hsk']);
    assert.equal(w.simplified, '学习');
    assert.equal(w.timestamp, savedAt);
    assert.equal(c.meta().base['學習'].id, rowId);
    assert.equal(c.meta().base['学习'], undefined);
    assert.equal(server.items.length, 1);

    // 之後沒有東西要寫；再刪除也照常傳到伺服器（以前：每一輪 conflicts=1、pending=1）
    await tick();
    const mark = server.calls.length;
    server.advance(60_000);
    const again = await c.sync({ full: true });
    assert.equal(again.report.pending, 0);
    assert.deepEqual(server.calls.slice(mark).filter((x) => x.method !== 'GET'), []);
    await c.trash('學習');
    await tick();
    const del = await c.sync();
    assert.equal(del.report.conflicts, 0);
    assert.equal(del.report.pending, 0);
    assert.ok(server.item('學習').deleted_at);
  });

  test('改名的同時本機改過筆記：改名與筆記都保留，並推上伺服器', async () => {
    const server = createServer();
    const c = client(server);
    await c.sync();
    await c.save('说', { simplified: '说' });
    await tick();
    await c.sync();
    server.advance(60_000);
    rename(server, '说', '說');
    server.advance(60_000);
    await c.edit('说', { notes: '改名之後才寫的' });
    await tick();
    const r = await c.sync();
    assert.equal(r.report.conflicts, 0);
    assert.deepEqual(words(c.storage).map((w) => w.character), ['說']);
    assert.equal(word(c.storage, '說').notes, '改名之後才寫的');
    assert.equal(server.item('說').notes, '改名之後才寫的');
    assert.equal(server.items.length, 1);
  });

  test('以前的版本留下的新舊兩個寫法：合成一個，舊的那個的筆記不丟', async () => {
    const server = createServer();
    const c = client(server);
    await c.sync();
    await c.save('学习', { simplified: '学习' });
    await tick();
    await c.sync();
    server.advance(60_000);
    rename(server, '学习', '學習');
    // 模擬舊版同步之後的狀態：兩個寫法都在本機，同步記錄指向同一列
    const meta = structuredClone(c.meta());
    const old = word(c.storage, '学习');
    meta.base['學習'] = { ...meta.base['学习'], u: server.item('學習').updated_at };
    c.storage.data[META_KEY] = meta;
    c.storage.data[WORDBOOK_KEY] = [{ ...old, id: 'w_new', character: '學習' }, { ...old, notes: '寫在舊的那個上' }];

    server.advance(60_000);
    const r = await c.sync({ full: true });
    assert.equal(r.report.conflicts, 0);
    assert.deepEqual(words(c.storage).map((w) => w.character), ['學習']);
    assert.equal(word(c.storage, '學習').notes, '寫在舊的那個上');
    await tick();
    const next = await c.sync();
    assert.equal(next.report.pending, 0);
    assert.equal(server.item('學習').notes, '寫在舊的那個上');
  });
});

describe('手動「立即同步」', () => {
  /** App 上傳的詞帶着手機上收藏的時間（伺服器只在 UPDATE 時改 updated_at） */
  const lateInsert = (server, character, atMs) => {
    const at = new Date(atMs).toISOString().replace('Z', '000+00:00');
    server.items.push({ id: newUuid(), owner_id: 'u1', folder_id: null, entry_id: 1, character, simplified: character, jyutping: '', yale: '', english: [], notes: '', tags: [], source_url: '', source_title: '', deleted_at: null, created_at: at, updated_at: at });
  };

  test('全量拉取：時間戳比游標早的詞（遲上傳）也馬上拉得到', async () => {
    const server = createServer();
    const c = client(server);
    await c.sync();
    server.advance(5 * 60_000);
    const savedOnPhoneAt = server.nowMs - 3 * 60_000;
    await c.save('擴展詞');
    await tick();
    await c.sync();
    await c.sync(); // 游標到了「擴展詞」
    server.advance(60_000);
    lateInsert(server, '手機詞', savedOnPhoneAt);

    const auto = await c.sync();
    assert.equal(auto.report.full, false);
    assert.equal(word(c.storage, '手機詞'), undefined, '增量同步看不到比游標早的列');

    const manual = await c.sync({ manual: true });
    assert.equal(manual.report.full, true);
    assert.ok(word(c.storage, '手機詞'));
  });

  test('設定頁與生詞本頁的「立即同步」都要求全量', () => {
    const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(read('options.js'), /authMessage\('JYUT_WORDBOOK_SYNC', \{ manual: true, full: true \}\)/);
    assert.match(read('wordbook.js'), /authMessage\('JYUT_WORDBOOK_SYNC', \{ manual, full: manual \}\)/);
    assert.match(read('background.js'), /wordbookSync\.sync\(\{ manual: !!request\.manual, full: !!request\.full \}\)/);
  });
});

// ==================== 一個詞在幾個資料夾裡（wordbook_items.folder_ids） ====================

const FA = 'folder_1_aaaa';
const FB = 'folder_2_bbbb';
/** 伺服器上那個名稱的資料夾的 UUID */
const uuidOf = (server, name) => server.folders.find((f) => f.name === name).id;
const defaultUuid = (server) => server.folders.find((f) => f.is_default).id;
/** 一個用戶端把自己的資料夾 id 換成名稱（各個用戶端的本機 id 不一樣） */
const listNames = (c, character) => folderIdsOf(word(c.storage, character)).map((id) => folders(c.storage).find((f) => f.id === id)?.name ?? id);
const itemWrites = (server) => server.countCalls('POST', 'wordbook_items') + server.countCalls('PATCH', 'wordbook_items');

async function twoLists(server) {
  const a = client(server);
  await a.addFolder(FA, '歌詞', 'blue');
  await a.addFolder(FB, '考試', 'red');
  return a;
}

describe('一個詞在幾個資料夾裡', () => {
  test('推送：folder_ids 是全部資料夾的 UUID，folder_id 是第一個；另一個用戶端拉到同樣的成員', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FB, FA] });
    await a.save('食飯', { folderId: FA });
    await a.sync();
    const row = server.item('落雨');
    assert.deepEqual(row.folder_ids, [uuidOf(server, '考試'), uuidOf(server, '歌詞')], '次序與本機一樣');
    assert.equal(row.folder_id, uuidOf(server, '考試'), 'folder_id 是第一個');
    assert.deepEqual(server.item('食飯').folder_ids, [uuidOf(server, '歌詞')]);
    const sent = server.calls.find((c) => c.method === 'POST' && c.table === 'wordbook_items').body.find((r) => r.character === '落雨');
    assert.deepEqual(sent.folder_ids, row.folder_ids, '上傳的就是 UUID 陣列');
    assert.equal(sent.folder_id, row.folder_id);

    const b = client(server);
    await b.sync();
    assert.deepEqual(listNames(b, '落雨'), ['考試', '歌詞']);
    assert.equal(word(b.storage, '落雨').folderId, word(b.storage, '落雨').folderIds[0], 'folderId 是 folderIds 的第一個');
    assert.deepEqual(listNames(b, '食飯'), ['歌詞']);
    assert.equal(itemWrites(server), 1, '另一個用戶端只拉不推');
  });

  test('成員改了才推送：加進另一個資料夾是一次 PATCH；只是次序不同不算改動', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderId: FA });
    await a.sync();
    const before = server.calls.length;
    await a.sync();
    assert.equal(server.calls.slice(before).filter((c) => c.table === 'wordbook_items' && c.method !== 'GET').length, 0, '沒有改動就不寫');

    await a.addLists('落雨', [FB]);
    await tick();
    await a.sync();
    assert.equal(server.countCalls('PATCH', 'wordbook_items'), 1);
    const patch = server.calls.filter((c) => c.method === 'PATCH' && c.table === 'wordbook_items').at(-1).body;
    assert.deepEqual(patch.folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')]);
    assert.equal(patch.folder_id, uuidOf(server, '歌詞'));
    assert.deepEqual(server.item('落雨').folder_ids, patch.folder_ids);

    // 同一組資料夾、次序不同：指紋相同，不產生寫入
    await a.mutate('落雨', (w) => setFolders(w, [FB, FA]));
    await tick();
    await a.sync();
    assert.equal(server.countCalls('PATCH', 'wordbook_items'), 1, '次序不是成員的改動');

    await a.removeFromList('落雨', FA);
    await tick();
    await a.sync();
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '考試')]);
    assert.equal(server.item('落雨').folder_id, uuidOf(server, '考試'));
    assert.equal(server.item('落雨').deleted_at, null, '還在另一個資料夾，不進廢紙簍');
  });

  test('拉取：App 改了 folder_ids，本機跟着改；只有 folder_id 的舊列當作只在那一個資料夾', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderId: FA });
    await a.sync();
    // App 把這個詞加進第二個資料夾
    server.upsertItem({ character: '落雨', folder_ids: [uuidOf(server, '歌詞'), uuidOf(server, '考試')] });
    // App 新收藏的一個詞，還帶着一個伺服器已經沒有的資料夾（觸發器會濾掉）
    server.upsertItem({ character: '多謝', folder_ids: ['00000000-0000-4000-8000-999999999999', uuidOf(server, '考試')] });
    await a.sync();
    assert.deepEqual(listNames(a, '落雨'), ['歌詞', '考試']);
    assert.deepEqual(listNames(a, '多謝'), ['考試']);
    assert.equal(itemWrites(server), 1, '拉下來的改動不會再推回去');

    // 遷移還沒套用的伺服器：列上只有 folder_id
    const old = createServer({ folderIds: false });
    const c = client(old);
    await c.addFolder(FA, '歌詞');
    await c.sync();
    old.upsertItem({ character: '食飯', folder_id: uuidOf(old, '歌詞') });
    old.upsertItem({ character: '飲茶', folder_id: null });
    await c.sync();
    assert.deepEqual(word(c.storage, '食飯').folderIds, [FA]);
    assert.deepEqual(word(c.storage, '飲茶').folderIds, ['default'], '沒有資料夾的列放進預設資料夾');
  });

  test('兩邊同時改同一個詞的資料夾：較新的那一邊整組勝出，兩邊最後一致', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderId: FA });
    await a.sync();
    const b = client(server);
    await b.sync();
    const bList = (name) => folders(b.storage).find((f) => f.name === name).id;
    await a.addLists('落雨', [FB]);
    await tick();
    server.nowMs += 5000;
    await b.setLists('落雨', [bList('考試')]);
    await tick();
    await a.sync();
    server.nowMs += 5000;
    await b.sync();
    await a.sync();
    assert.deepEqual(listNames(a, '落雨'), listNames(b, '落雨'));
    assert.deepEqual(server.item('落雨').folder_ids.length, listNames(a, '落雨').length);
  });
});

describe('資料夾一定比生詞先上傳', () => {
  /** 第一個符合條件的請求在 server.calls 的位置 */
  const firstCall = (server, pred, from = 0) => server.calls.findIndex((c, i) => i >= from && pred(c));

  test('新資料夾與放進它的新詞在同一輪同步：先 POST 資料夾，詞條帶着它的 UUID', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder(FA, '歌詞');
    await a.addFolder(FB, '考試');
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.sync();
    const lastFolderPost = server.calls.map((c, i) => (c.method === 'POST' && c.table === 'wordbook_folders' ? i : -1)).filter((i) => i >= 0).at(-1);
    const firstItemPost = firstCall(server, (c) => c.method === 'POST' && c.table === 'wordbook_items');
    assert.ok(lastFolderPost >= 0 && firstItemPost >= 0);
    assert.ok(lastFolderPost < firstItemPost, '所有資料夾都在第一個詞條之前上傳');
    const sent = server.calls[firstItemPost].body[0];
    assert.deepEqual(sent.folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')]);
    assert.ok(!sent.folder_ids.includes(defaultUuid(server)), '沒有因為資料夾還沒上傳而退回預設資料夾');
    for (const id of sent.folder_ids) assert.ok(isUuid(id));
  });

  test('已同步的詞加進一個剛建立的資料夾：同一輪裡資料夾先 POST，詞條後 PATCH', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder(FA, '歌詞');
    await a.save('落雨', { folderId: FA });
    await a.sync();
    const mark = server.calls.length;
    await a.addFolder(FB, '考試');
    await a.addLists('落雨', [FB]);
    await tick();
    await a.sync();
    const folderPost = firstCall(server, (c) => c.method === 'POST' && c.table === 'wordbook_folders', mark);
    const itemPatch = firstCall(server, (c) => c.method === 'PATCH' && c.table === 'wordbook_items', mark);
    assert.ok(folderPost >= mark && itemPatch >= mark, '兩個請求都在這一輪');
    assert.ok(folderPost < itemPatch);
    assert.deepEqual(server.calls[itemPatch].body.folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')]);
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')], '伺服器沒有濾掉任何一個');
  });

  test('1000 個以上的新詞分批上傳時也一樣：每一批都在資料夾之後', async () => {
    const server = createServer();
    const a = client(server);
    await a.addFolder(FA, '歌詞');
    const list = Array.from({ length: 1100 }, (_, i) => {
      const w = localWord(`詞${i}`, { id: `w_${i}`, timestamp: 1000 + i });
      setFolders(w, [FA, 'default']);
      return w;
    });
    await a.storage.set({ [WORDBOOK_KEY]: list });
    await tick();
    await a.sync();
    const lastFolderPost = server.calls.map((c, i) => (c.method === 'POST' && c.table === 'wordbook_folders' ? i : -1)).filter((i) => i >= 0).at(-1);
    const itemPosts = server.calls.map((c, i) => (c.method === 'POST' && c.table === 'wordbook_items' ? i : -1)).filter((i) => i >= 0);
    assert.ok(itemPosts.length >= 2, '分批');
    assert.ok(itemPosts.every((i) => i > lastFolderPost));
    assert.equal(server.items.length, 1100);
    assert.ok(server.items.every((r) => r.folder_ids.length === 2 && r.folder_id === uuidOf(server, '歌詞')));
  });
});

describe('刪除資料夾、取消最後一個資料夾', () => {
  test('刪除資料夾：只由每個詞拿走它；只在它裡面的詞回到預設資料夾', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.save('食飯', { folderId: FA });
    await a.sync();
    const b = client(server);
    await b.sync();

    await a.removeFolder(FA);
    await tick();
    await a.sync();
    assert.equal(server.folders.some((f) => f.name === '歌詞'), false, '資料夾在伺服器刪除了');
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '考試')]);
    assert.equal(server.item('落雨').folder_id, uuidOf(server, '考試'));
    assert.deepEqual(server.item('食飯').folder_ids, [defaultUuid(server)]);
    assert.equal(server.item('落雨').deleted_at, null);
    assert.equal(server.item('食飯').deleted_at, null);

    server.nowMs += 1000;
    await b.sync();
    assert.equal(folders(b.storage).some((f) => f.name === '歌詞'), false);
    assert.deepEqual(listNames(b, '落雨'), ['考試']);
    assert.deepEqual(word(b.storage, '食飯').folderIds, ['default']);
    assert.deepEqual(active(b.storage), ['落雨', '食飯'], '一個詞都沒有少');
    // 穩定：之後的同步不再寫
    const mark = server.calls.length;
    await a.sync();
    await b.sync();
    assert.equal(server.calls.slice(mark).filter((c) => c.method !== 'GET').length, 0);
  });

  test('刪除資料夾並把詞移到廢紙簍：只在它裡面的詞才進廢紙簍，還原時回到預設資料夾', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.save('食飯', { folderId: FA });
    await a.sync();
    await a.removeFolder(FA, { trash: true });
    await tick();
    await a.sync();
    assert.equal(server.item('落雨').deleted_at, null, '還在另一個資料夾的詞不受影響');
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '考試')]);
    assert.ok(server.item('食飯').deleted_at, '只在這個資料夾的詞進廢紙簍');
    await a.restore('食飯');
    await tick();
    await a.sync();
    assert.equal(server.item('食飯').deleted_at, null);
    assert.deepEqual(server.item('食飯').folder_ids, [defaultUuid(server)]);
    assert.deepEqual(word(a.storage, '食飯').folderIds, ['default']);
  });

  test('另一個用戶端（App）刪除了資料夾：本機的詞只少了那一個資料夾', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.save('食飯', { folderId: FA });
    await a.sync();
    const b = client(server);
    await b.sync();
    await b.removeFolder(folders(b.storage).find((f) => f.name === '歌詞').id);
    await tick();
    await b.sync();
    server.nowMs += 1000;
    await a.sync();
    assert.equal(folders(a.storage).some((f) => f.id === FA), false);
    assert.deepEqual(word(a.storage, '落雨').folderIds, [FB]);
    assert.equal(word(a.storage, '落雨').folderId, FB);
    assert.deepEqual(word(a.storage, '食飯').folderIds, ['default']);
    assert.deepEqual(active(a.storage), ['落雨', '食飯']);
  });

  test('取消最後一個資料夾：進廢紙簍並記得原來的資料夾；還原後回到原來的資料夾，另一邊也一樣', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.sync();
    const b = client(server);
    await b.sync();

    // 資料夾多選一個都不勾
    await a.setLists('落雨', []);
    await tick();
    const trashed = word(a.storage, '落雨');
    assert.ok(trashed.deletedAt, '進了廢紙簍');
    assert.deepEqual(trashed.folderIds, [FA, FB], '記得刪除前所在的資料夾');
    await a.sync();
    assert.ok(server.item('落雨').deleted_at);
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')], '伺服器上的成員也留着');
    server.nowMs += 1000;
    await b.sync();
    assert.deepEqual(active(b.storage), []);

    await a.restore('落雨');
    await tick();
    assert.equal(word(a.storage, '落雨').deletedAt, undefined);
    assert.deepEqual(word(a.storage, '落雨').folderIds, [FA, FB]);
    await a.sync();
    assert.equal(server.item('落雨').deleted_at, null);
    server.nowMs += 1000;
    await b.sync();
    assert.deepEqual(active(b.storage), ['落雨']);
    assert.deepEqual(listNames(b, '落雨'), ['歌詞', '考試']);
  });

  test('由一個資料夾移除只在那裡的詞：進廢紙簍；期間那個資料夾被刪除，還原時回到預設資料夾', async () => {
    const server = createServer();
    const a = await twoLists(server);
    await a.save('落雨', { folderId: FA });
    await a.sync();
    await a.removeFromList('落雨', FA);
    await tick();
    assert.ok(word(a.storage, '落雨').deletedAt);
    await a.removeFolder(FA);
    await tick();
    await a.sync();
    await a.restore('落雨');
    await tick();
    await a.sync();
    assert.deepEqual(word(a.storage, '落雨').folderIds, ['default']);
    assert.deepEqual(server.item('落雨').folder_ids, [defaultUuid(server)]);
    assert.equal(server.item('落雨').deleted_at, null);
  });
});

describe('升級與伺服器遷移的先後', () => {
  const legacyClient = async (server, storage) => {
    const { createWordbookSync: createOld } = await import('./fixtures/wordbook-sync-before-multilist.mjs');
    const c = { storage };
    c.engine = createOld({
      fetch: (...a) => server.fetch(...a), storage,
      getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }),
      supabaseUrl: SUPA, anonKey: 'anon', now: () => server.nowMs, uuid: newUuid,
    });
    return c;
  };
  const legacyStorage = () => memoryStorage({
    [FOLDERS_KEY]: [
      { id: 'default', name: '生詞本', color: 'default', createdAt: 0, isDefault: true },
      { id: FA, name: '歌詞', color: 'blue', createdAt: 1, isDefault: false },
    ],
    [WORDBOOK_KEY]: [
      localWord('落雨', { folderId: FA, notes: '常用', tags: ['天氣'] }),
      localWord('食飯'),
      localWord('舊詞', { deletedAt: Date.parse('2026-10-01T00:00:00Z') }),
    ],
  });

  for (const folderIds of [true, false]) {
    test(`升級前已同步的生詞本（伺服器${folderIds ? '已有' : '還沒有'} folder_ids）：升級後第一次同步一個詞都不重推`, async () => {
      const server = createServer({ folderIds });
      const storage = legacyStorage();
      const old = await legacyClient(server, storage);
      await old.engine.sync();
      assert.equal(server.items.length, 3);
      const stamps = server.items.map((r) => r.updated_at);
      if (!folderIds) server.applyFolderIdsMigration(); // 遷移在擴展更新之前套用（回填會讓 updated_at 前進）

      // 擴展更新：儲存遷移補上 folderIds，然後新的引擎接手同一份同步記錄
      const { migrateStorage } = await import('../storage-migration.js');
      await migrateStorage({ local: storage, sync: memoryStorage(), previousVersion: '1.5.8', version: '1.6.0' });
      assert.deepEqual(word(storage, '落雨').folderIds, [FA]);
      const upgraded = client(server, { initial: storage.data });
      const mark = server.calls.length;
      const r = await upgraded.sync();
      assert.equal(r.ok, true);
      const writes = server.calls.slice(mark).filter((c) => c.method !== 'GET');
      assert.deepEqual(writes.map((c) => `${c.method} ${c.table}`), [], '指紋與升級前相同：沒有任何寫入');
      if (folderIds) assert.deepEqual(server.items.map((r) => r.updated_at), stamps);
      assert.deepEqual(word(upgraded.storage, '落雨').folderIds, [FA]);
      assert.equal(word(upgraded.storage, '落雨').notes, '常用');
      assert.ok(word(upgraded.storage, '舊詞').deletedAt);
    });
  }

  test('伺服器還沒有 folder_ids 欄位：退回只寫 folder_id，本機的資料夾不丟；欄位出現後補推完整的成員', async () => {
    const server = createServer({ folderIds: false });
    const a = await twoLists(server);
    await a.save('落雨', { folderIds: [FA, FB] });
    await a.save('食飯', { folderId: FB });
    const r = await a.sync();
    assert.equal(r.ok, true, '同步沒有失敗');
    assert.equal(a.status().state, 'idle');
    assert.equal(server.item('落雨').folder_id, uuidOf(server, '歌詞'), '舊伺服器只記得第一個資料夾');
    assert.equal('folder_ids' in server.item('落雨'), false);
    assert.deepEqual(word(a.storage, '落雨').folderIds, [FA, FB], '本機的成員不變');
    assert.equal(a.meta().legacyFolders, true);
    // 之後的同步、其他改動都照常，本機的成員一直留着
    await a.edit('落雨', { notes: '筆記' });
    await tick();
    await a.sync();
    assert.equal(server.item('落雨').notes, '筆記');
    assert.deepEqual(word(a.storage, '落雨').folderIds, [FA, FB]);

    // 開發者套用遷移：回填 folder_ids = [folder_id]
    server.applyFolderIdsMigration();
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '歌詞')]);
    await a.sync();
    assert.deepEqual(server.item('落雨').folder_ids, [uuidOf(server, '歌詞'), uuidOf(server, '考試')], '完整的成員補推上去');
    assert.deepEqual(word(a.storage, '落雨').folderIds, [FA, FB], '沒有被回填的單一資料夾蓋掉');
    assert.deepEqual(server.item('食飯').folder_ids, [uuidOf(server, '考試')]);
    assert.equal(a.meta().legacyFolders, false);
    const mark = server.calls.length;
    await a.sync();
    assert.equal(server.calls.slice(mark).filter((c) => c.method !== 'GET').length, 0, '補推一次就夠');
  });
});
