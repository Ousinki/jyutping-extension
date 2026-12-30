// node --test test/
// 1.5.7（商店上一個公開版本）→ 1.6.0 的升級：遷移儲存，然後登入並第一次同步。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { migrateStorage, migrateAzureTtsKey, MIGRATED_KEY, LEGACY_EDGE_TTS_URLS } from '../storage-migration.js';
import { createWordbookSync, isUuid, WORDBOOK_KEY, FOLDERS_KEY, DEFAULT_FOLDER_KEY, META_KEY } from '../wordbook-sync.js';
import { createServer, memoryStorage, newUuid, word, words, SUPA } from './helpers/fake-supabase.mjs';

/** 1.5.7 寫入 chrome.storage.local 的資料（依 jyutping-extension-v1.5.7.zip 的 content.js / wordbook.js） */
function v157Local() {
  return {
    uiLang: 'zh_TW',
    lastSeenVersion: '1.5.7',
    aiEnabled: true,
    aiApiKey: 'sk-user-own-key',
    wordbook_default_folder_id: 'folder_1755000000000_k3x9',
    wordbook_folders: [
      { id: 'default', name: '生詞本', nameI18nKey: 'folderDefault', color: 'default', createdAt: 0, isDefault: false },
      { id: 'folder_1755000000000_k3x9', name: '粵語歌', color: 'red', createdAt: 1755000000000, isDefault: true },
    ],
    wordbook: [
      { id: 'w_1756000000000_a1b2', character: '落雨', simplified: '落雨', jyutping: 'lok6 jyu5', yale: 'lohk yúh', english: ['to rain'], timestamp: 1756000000000, sourceUrl: 'https://example.com/a', sourceTitle: 'A', tags: ['天氣'], folderId: 'folder_1755000000000_k3x9', notes: '常用' },
      { id: 'w_1755500000000_c3d4', character: '食飯', simplified: '食饭', jyutping: 'sik6 faan6', yale: 'sihk faahn', english: ['to eat'], timestamp: 1755500000000, sourceUrl: '', sourceTitle: '', tags: [], folderId: 'default', notes: '' },
      // 更早版本留下的資料：沒有 folderId / tags
      { id: 'w_1740000000000_e5f6', character: '多謝', jyutping: 'do1 ze6', english: ['thanks'], timestamp: 1740000000000 },
      { id: 'w_1754000000000_g7h8', character: '舊詞', simplified: '旧词', jyutping: 'gau6 ci4', yale: '', english: [], timestamp: 1754000000000, sourceUrl: '', sourceTitle: '', tags: [], folderId: 'default', notes: '', deletedAt: 1756500000000 },
    ],
  };
}

const syncArea = (initial) => memoryStorage(initial);
const run = (local, sync, previousVersion = '1.5.7') => migrateStorage({ local, sync, previousVersion, version: '1.6.0' });
// 升級遷移也會把懸浮窗主題寫成書布版本（見 test/bookcloth-theme.test.mjs）；比對其他設定時排除這些鍵
const THEME_WRITTEN = ['popupTheme', 'popupSurface', 'popupThemeMode', 'popupThemeVersion'];
const withoutTheme = (data) => Object.fromEntries(Object.entries(data).filter(([k]) => !THEME_WRITTEN.includes(k)));

describe('1.5.7 → 1.6.0 儲存遷移', () => {
  test('生詞與資料夾一個都不少，使用者的設定不動', async () => {
    const local = memoryStorage(v157Local());
    const sync = syncArea({ ttsEngine: 'edge', edgeTtsMode: 'default', ttsRate: 1.2, uiTheme: 'dark' });
    const report = await run(local, sync);
    assert.equal(words(local).length, 4);
    assert.deepEqual(words(local).map((w) => w.character), ['落雨', '食飯', '多謝', '舊詞']);
    // 完整的詞條只多了 folderIds（由 folderId 得出），其他欄位原封不動
    assert.deepEqual(word(local, '落雨'), { ...v157Local().wordbook[0], folderIds: ['folder_1755000000000_k3x9'] }, '完整的詞條只多了 folderIds');
    assert.equal(local.data[FOLDERS_KEY].length, 2);
    assert.equal(local.data[DEFAULT_FOLDER_KEY], 'folder_1755000000000_k3x9');
    assert.equal(local.data.aiApiKey, 'sk-user-own-key');
    assert.equal(local.data.uiLang, 'zh_TW');
    assert.deepEqual(withoutTheme(sync.data), { ttsEngine: 'edge', edgeTtsMode: 'default', ttsRate: 1.2, uiTheme: 'dark' });
    // 沒有舊主題設定的使用者得到預設書布（酒紅 × 淺色紙面）
    assert.deepEqual([sync.data.popupTheme, sync.data.popupSurface, sync.data.popupThemeVersion], ['wine', 'light', 2]);
    assert.equal(local.data[MIGRATED_KEY], '1.6.0');
    assert.equal(report.ttsReset, false);
  });

  test('舊資料補上缺少的欄位', async () => {
    const local = memoryStorage(v157Local());
    await run(local, syncArea());
    const old = word(local, '多謝');
    assert.equal(old.folderId, 'default');
    assert.deepEqual(old.tags, []);
    assert.equal(old.notes, '');
    assert.equal(old.id, 'w_1740000000000_e5f6', '本機 id 不變');
    assert.ok(word(local, '舊詞').deletedAt, '廢紙簍的詞仍在廢紙簍');
  });

  test('可以重複執行（結果相同）', async () => {
    const local = memoryStorage(v157Local());
    const sync = syncArea({ edgeTtsMode: 'custom', edgeTtsUrl: 'http://114.55.243.162:8090/' });
    await run(local, sync);
    const once = JSON.stringify([local.data, sync.data]);
    const again = await run(local, sync);
    assert.equal(JSON.stringify([local.data, sync.data]), once);
    assert.equal(again.wordsFixed, 0);
    assert.equal(again.ttsReset, false);
  });

  test('Edge 語音：自訂網址填的是舊的明文 HTTP 預設 → 改回預設（HTTPS jyut.hk）', async () => {
    for (const url of [...LEGACY_EDGE_TTS_URLS, 'http://114.55.243.162:8090/', ' http://114.55.243.162:8090 ']) {
      const sync = syncArea({ edgeTtsMode: 'custom', edgeTtsUrl: url, ttsRate: 1.5 });
      const report = await run(memoryStorage(), sync);
      assert.deepEqual(withoutTheme(sync.data), { edgeTtsMode: 'default', ttsRate: 1.5 }, url);
      assert.equal(report.ttsReset, true);
    }
  });

  test('Edge 語音：使用者真正自訂的伺服器不動', async () => {
    const sync = syncArea({ edgeTtsMode: 'custom', edgeTtsUrl: 'https://tts.my-server.example' });
    await run(memoryStorage(), sync);
    assert.deepEqual(withoutTheme(sync.data), { edgeTtsMode: 'custom', edgeTtsUrl: 'https://tts.my-server.example' });
  });

  test('Edge 語音：選了自訂但沒填網址 → 預設', async () => {
    const sync = syncArea({ edgeTtsMode: 'custom' });
    await run(memoryStorage(), sync);
    assert.equal(sync.data.edgeTtsMode, 'default');
  });

  test('全新安裝後升級（沒有生詞本資料）：不建立空的鍵', async () => {
    const local = memoryStorage({ uiLang: 'en' });
    await run(local, syncArea());
    assert.equal(local.data[WORDBOOK_KEY], undefined);
    assert.equal(local.data[FOLDERS_KEY], undefined);
  });

  test('壞資料：重複的字合併、字串型的 english / tags 轉成陣列、指向不存在資料夾的詞回到預設', async () => {
    const data = v157Local();
    data.wordbook.push({ id: 'w_1757000000000_dup1', character: '食飯', jyutping: 'sik6 faan6', english: '["to eat","to have a meal"]', tags: 'meal', timestamp: 1757000000000, folderId: 'folder_gone', notes: '較新的一份' });
    data.wordbook.push({ id: 'w_bad', jyutping: 'x' });
    data.wordbook_default_folder_id = 'folder_gone';
    const local = memoryStorage(data);
    const report = await run(local, syncArea());
    assert.equal(words(local).filter((w) => w.character === '食飯').length, 1);
    const merged = word(local, '食飯');
    assert.deepEqual(merged.english, ['to eat', 'to have a meal']);
    assert.deepEqual(merged.tags, ['meal']);
    assert.equal(merged.notes, '較新的一份');
    assert.equal(merged.folderId, 'default');
    assert.equal(report.duplicatesMerged, 1);
    assert.equal(local.data[DEFAULT_FOLDER_KEY], 'default');
    assert.equal(words(local).length, 4);
  });

  test('清除開發版留下的鍵與預設資料夾缺失', async () => {
    const data = v157Local();
    data.desktop_handoff_offered_for = 'u1';
    data.desktop_bridge_synced_at = 123;
    data.wordbook_folders = data.wordbook_folders.filter((f) => f.id !== 'default');
    const local = memoryStorage(data);
    const report = await run(local, syncArea(), '1.5.8');
    assert.equal(local.data.desktop_handoff_offered_for, undefined);
    assert.equal(local.data.desktop_bridge_synced_at, undefined);
    assert.deepEqual(report.removedKeys.sort(), ['desktop_bridge_synced_at', 'desktop_handoff_offered_for']);
    assert.equal(local.data[FOLDERS_KEY][0].id, 'default');
  });
});

describe('多個資料夾：每個詞都得到 folderIds（1.5.8 與 1.6.0 開發版都不丟資料）', () => {
  /** 1.5.8 寫入的資料：格式與 1.5.7 相同（一個詞一個 folderId），多了幾個資料夾與較多的詞 */
  function v158Local() {
    const base = v157Local();
    return {
      ...base,
      lastSeenVersion: '1.5.8',
      wordbook_folders: [...base.wordbook_folders, { id: 'folder_1757000000000_p0q1', name: '考試', color: 'blue', createdAt: 1757000000000, isDefault: false }],
      wordbook: [
        ...base.wordbook,
        { id: 'w_1757100000000_i9j0', character: '飲茶', simplified: '饮茶', jyutping: 'jam2 caa4', yale: 'yám chàh', english: ['to have tea'], timestamp: 1757100000000, sourceUrl: 'https://example.com/b', sourceTitle: 'B', tags: ['飲食', '日常'], folderId: 'folder_1757000000000_p0q1', notes: '一盅兩件', entry_id: 12345 },
        // 所屬的資料夾已經刪除（1.5.x 刪資料夾時沒搬走的詞）
        { id: 'w_1757200000000_k1l2', character: '孤兒', jyutping: 'gu1 ji4', english: ['orphan'], timestamp: 1757200000000, tags: [], folderId: 'folder_gone', notes: '留着' },
      ],
    };
  }
  const membership = (local) => Object.fromEntries(words(local).map((w) => [w.character, [w.folderIds, w.folderId]]));

  test('1.5.8：一個詞都不少，每個欄位原封不動，只多了 folderIds = [folderId]', async () => {
    const local = memoryStorage(v158Local());
    const report = await run(local, syncArea(), '1.5.8');
    const before = v158Local().wordbook;
    assert.deepEqual(words(local).map((w) => w.character), before.map((w) => w.character), '數目與次序不變');
    for (const old of before) {
      const now = word(local, old.character);
      for (const [key, value] of Object.entries(old)) {
        if (key === 'folderId' && old.character === '孤兒') continue; // 見下
        assert.deepEqual(now[key], value, `${old.character}.${key}`);
      }
      assert.ok(Array.isArray(now.folderIds) && now.folderIds.length >= 1, `${old.character} 有 folderIds`);
      assert.equal(now.folderId, now.folderIds[0], `${old.character} 的 folderId 是第一個`);
    }
    assert.deepEqual(membership(local), {
      落雨: [['folder_1755000000000_k3x9'], 'folder_1755000000000_k3x9'],
      食飯: [['default'], 'default'],
      多謝: [['default'], 'default'], // 更早的資料：沒有 folderId
      舊詞: [['default'], 'default'],
      飲茶: [['folder_1757000000000_p0q1'], 'folder_1757000000000_p0q1'],
      孤兒: [['default'], 'default'], // 資料夾已經不在：回到預設資料夾，詞與筆記都在
    });
    assert.equal(word(local, '孤兒').notes, '留着');
    assert.ok(word(local, '舊詞').deletedAt, '廢紙簍的詞仍在廢紙簍');
    assert.equal(word(local, '飲茶').entry_id, 12345);
    assert.equal(report.foldersAdded, 6);
    assert.equal(local.data[FOLDERS_KEY].length, 3, '資料夾一個都不少');
  });

  test('可以重複執行：第二次甚麼都不改', async () => {
    const local = memoryStorage(v158Local());
    await run(local, syncArea(), '1.5.8');
    const once = JSON.stringify(local.data);
    const again = await run(local, syncArea(), '1.5.8');
    assert.equal(JSON.stringify(local.data), once);
    assert.equal(again.foldersAdded, 0);
    assert.equal(again.wordsFixed, 0);
  });

  test('1.6.0 開發版（已經跑過舊的遷移、MIGRATED_KEY 已寫）：照樣補上 folderIds', async () => {
    const local = memoryStorage({ ...v158Local(), [MIGRATED_KEY]: '1.6.0' });
    await run(local, syncArea(), '1.6.0');
    assert.ok(words(local).every((w) => Array.isArray(w.folderIds) && w.folderId === w.folderIds[0]));
    assert.deepEqual(word(local, '飲茶').folderIds, ['folder_1757000000000_p0q1']);
  });

  test('已經在幾個資料夾裡的詞不動；已刪除的資料夾由成員拿走；folderId 與 folderIds 不一致時以 folderIds 為準', async () => {
    const data = v158Local();
    const A = 'folder_1755000000000_k3x9';
    const B = 'folder_1757000000000_p0q1';
    data.wordbook = [
      { id: 'w1', character: '落雨', jyutping: 'lok6 jyu5', english: ['rain'], timestamp: 3, tags: [], notes: '', folderIds: [B, A], folderId: B },
      { id: 'w2', character: '食飯', jyutping: 'sik6 faan6', english: ['eat'], timestamp: 2, tags: [], notes: '', folderIds: [A, 'folder_gone', B, A], folderId: A },
      { id: 'w3', character: '多謝', jyutping: 'do1 ze6', english: ['thanks'], timestamp: 1, tags: [], notes: '', folderIds: [A, B], folderId: B },
    ];
    const local = memoryStorage(data);
    await run(local, syncArea(), '1.6.0');
    assert.deepEqual(membership(local), { 落雨: [[B, A], B], 食飯: [[A, B], A], 多謝: [[A, B], A] });
  });

  test('重複的字合併時，兩邊所在的資料夾都留着', async () => {
    const data = v158Local();
    const A = 'folder_1755000000000_k3x9';
    const B = 'folder_1757000000000_p0q1';
    data.wordbook = [
      { id: 'w1', character: '落雨', jyutping: 'lok6 jyu5', english: ['rain'], timestamp: 3, tags: [], notes: '新', folderId: A },
      { id: 'w2', character: '落雨', jyutping: 'lok6 jyu5', english: ['rain'], timestamp: 2, tags: ['天氣'], notes: '', folderId: B },
    ];
    const local = memoryStorage(data);
    await run(local, syncArea(), '1.5.8');
    assert.equal(words(local).length, 1);
    assert.deepEqual([...word(local, '落雨').folderIds].sort(), [A, B].sort());
    assert.equal(word(local, '落雨').folderId, word(local, '落雨').folderIds[0]);
  });

  test('1.5.8 升級後第一次同步：每個詞的 folder_ids 與 folder_id 都上到伺服器', async () => {
    const server = createServer();
    const local = memoryStorage(v158Local());
    await run(local, syncArea(), '1.5.8');
    const engine = createWordbookSync({
      fetch: (...a) => server.fetch(...a), storage: local,
      getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }),
      supabaseUrl: SUPA, anonKey: 'anon', now: () => server.nowMs, uuid: newUuid,
    });
    const r = await engine.sync();
    assert.equal(r.ok, true);
    assert.equal(server.items.length, 6, '六個詞全部上傳');
    const uuid = (name) => server.folders.find((f) => f.name === name).id;
    assert.deepEqual(server.item('飲茶').folder_ids, [uuid('考試')]);
    assert.equal(server.item('飲茶').folder_id, uuid('考試'));
    assert.deepEqual(server.item('落雨').folder_ids, [uuid('粵語歌')]);
    assert.ok(server.items.every((row) => row.folder_ids.length === 1 && row.folder_id === row.folder_ids[0] && isUuid(row.folder_id)));
    assert.ok(server.item('舊詞').deleted_at, '廢紙簍狀態跟着上去');
    assert.equal(words(local).length, 6, '本機一個都不少');
  });
});

describe('升級後第一次登入同步', () => {
  test('1.5.7 的生詞本整本上傳：UUID 資料夾、JSON 陣列、廢紙簍狀態，本機資料不變', async () => {
    const local = memoryStorage(v157Local());
    await run(local, syncArea());
    const before = structuredClone(words(local));
    const server = createServer();
    const engine = createWordbookSync({ fetch: server.fetch, storage: local, getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }), supabaseUrl: SUPA, anonKey: 'anon', now: () => server.nowMs, uuid: newUuid });
    const res = await engine.sync();
    assert.equal(res.ok, true, JSON.stringify(res.status));
    assert.equal(server.items.length, 4);
    assert.equal(server.folders.length, 2);
    assert.ok(server.folders.every((f) => isUuid(f.id)));
    const songs = server.folders.find((f) => f.name === '粵語歌');
    const def = server.folders.find((f) => f.is_default);
    assert.equal(server.item('落雨').folder_id, songs.id);
    assert.equal(server.item('多謝').folder_id, def.id);
    assert.deepEqual(server.item('落雨').tags, ['天氣']);
    assert.deepEqual(server.item('落雨').english, ['to rain']);
    assert.equal(server.item('落雨').created_at, new Date(1756000000000).toISOString(), '保留原本的收藏時間');
    assert.ok(server.item('舊詞').deleted_at);
    assert.equal(server.sawStringJson, undefined);
    assert.deepEqual(words(local), before, '第一次同步不改動本機生詞');
    assert.equal(local.data[META_KEY].folderMap['folder_1755000000000_k3x9'], songs.id);
    assert.equal(res.status.pending, 0);
  });

  test('App 帳號裡已有資料：合併而不是覆蓋', async () => {
    const local = memoryStorage(v157Local());
    await run(local, syncArea());
    const server = createServer();
    server.upsertItem({ character: '食飯', notes: 'App 裡的筆記', tags: ['app'], english: ['to eat'] });
    server.upsertItem({ character: '飲茶', english: ['yum cha'] });
    const engine = createWordbookSync({ fetch: server.fetch, storage: local, getAuth: async () => ({ accessToken: 'A1', userId: 'u1' }), supabaseUrl: SUPA, anonKey: 'anon', now: () => server.nowMs, uuid: newUuid });
    const res = await engine.sync();
    assert.equal(res.ok, true);
    assert.equal(server.items.length, 5);
    assert.equal(word(local, '食飯').notes, 'App 裡的筆記');
    assert.ok(word(local, '飲茶'));
    assert.equal(word(local, '落雨').notes, '常用');
  });
});

describe('Azure 語音金鑰：sync → local', () => {
  test('升級時把金鑰搬到本機並從 sync 刪除，其他設定不動', async () => {
    const local = memoryStorage(v157Local());
    const sync = syncArea({ ttsEngine: 'azureTts', azureTtsKey: ' azure-user-key ', azureTtsRegion: 'eastasia', azureTtsVoice: 'zh-HK-WanLungNeural' });
    const report = await run(local, sync);
    assert.equal(report.azureKeyMoved, true);
    assert.equal(local.data.azureTtsKey, 'azure-user-key');
    assert.equal('azureTtsKey' in sync.data, false, '金鑰不再留在 sync');
    assert.equal(sync.data.azureTtsRegion, 'eastasia');
    assert.equal(sync.data.azureTtsVoice, 'zh-HK-WanLungNeural');
    assert.equal(sync.data.ttsEngine, 'azureTts');
  });

  test('可重複執行；沒有金鑰的使用者不受影響', async () => {
    const local = memoryStorage({});
    const sync = syncArea({ azureTtsKey: 'k1', ttsRate: 1 });
    assert.equal(await migrateAzureTtsKey({ local, sync }), true);
    assert.equal(await migrateAzureTtsKey({ local, sync }), false);
    assert.equal(local.data.azureTtsKey, 'k1');
    assert.deepEqual(sync.data, { ttsRate: 1 });

    const local2 = memoryStorage({ uiLang: 'en' });
    const sync2 = syncArea({ ttsRate: 1 });
    assert.equal(await migrateAzureTtsKey({ local: local2, sync: sync2 }), false);
    assert.deepEqual(local2.data, { uiLang: 'en' });
    assert.deepEqual(sync2.data, { ttsRate: 1 });
  });

  test('本機已有金鑰時以本機為準；sync 裡的空值也會清掉', async () => {
    const local = memoryStorage({ azureTtsKey: 'local-key' });
    const sync = syncArea({ azureTtsKey: 'older-synced-key' });
    assert.equal(await migrateAzureTtsKey({ local, sync }), true);
    assert.equal(local.data.azureTtsKey, 'local-key');
    assert.equal('azureTtsKey' in sync.data, false);

    const local2 = memoryStorage({});
    const sync2 = syncArea({ azureTtsKey: '' });
    assert.equal(await migrateAzureTtsKey({ local: local2, sync: sync2 }), true);
    assert.equal('azureTtsKey' in local2.data, false, '空字串不寫入本機');
    assert.equal('azureTtsKey' in sync2.data, false);
  });
});
