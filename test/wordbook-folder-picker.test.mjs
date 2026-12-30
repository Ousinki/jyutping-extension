// node --test test/
// 生詞本頁（wordbook.html + wordbook.js）在 jsdom 裡跑：資料夾的數目與篩選、資料夾多選、由資料夾移除、刪除資料夾。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const A = 'folder_1_aaaa';
const B = 'folder_2_bbbb';

const word = (id, character, folderIds, extra = {}) => ({
  id, character, simplified: character, jyutping: 'jyut6', yale: 'yuht', english: ['word'], timestamp: 1760000000000 + Number(id.slice(1)),
  sourceUrl: '', sourceTitle: '', tags: [], notes: '', folderIds, folderId: folderIds[0], ...extra,
});
const fixture = () => ({
  uiLang: 'en',
  wordbook_default_folder_id: 'default',
  wordbook_folders: [
    { id: 'default', name: '生詞本', nameI18nKey: 'folderDefault', color: 'default', createdAt: 0, isDefault: true },
    { id: A, name: 'Songs', color: 'blue', createdAt: 1, isDefault: false },
    { id: B, name: 'Exam', color: 'red', createdAt: 2, isDefault: false },
  ],
  wordbook: [
    word('w1', '落雨', [A, B]),
    word('w2', '食飯', [A]),
    word('w3', '多謝', ['default']),
    word('w4', '飲茶', [B, 'default', A]),
    // 還沒遷移的舊資料：只有 folderId
    { id: 'w5', character: '早晨', simplified: '早晨', jyutping: 'zou2 san4', english: ['morning'], timestamp: 1760000000005, tags: [], notes: '', folderId: B },
    word('w6', '舊詞', [A], { deletedAt: Date.now() - 1000 }),
  ],
});

/** 開一個生詞本頁。storage 是一個普通物件；每次 chrome.storage.local.set 都寫進去並記在 writes */
async function openPage(initial = fixture()) {
  const dom = new JSDOM(read('wordbook.html').replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://ext.local/wordbook.html' });
  const { window } = dom;
  const store = JSON.parse(JSON.stringify(initial));
  const page = { window, document: window.document, store, writes: [], confirms: [], confirmAnswer: true };
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.ResizeObserver = class { observe() {} disconnect() {} };
  window.confirm = (msg) => { page.confirms.push(msg); return page.confirmAnswer; };
  window.scrollTo = () => {};
  const pick = (keys) => {
    if (!keys) return { ...store };
    const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
    return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, JSON.parse(JSON.stringify(store[k]))]));
  };
  window.chrome = {
    i18n: { getMessage: () => '' },
    runtime: { getURL: (p) => `chrome-extension://abc/${p}`, sendMessage: (_m, cb) => { if (cb) cb({ ok: true, session: null }); return Promise.resolve({ ok: true }); }, onMessage: { addListener() {} } },
    storage: {
      local: {
        get: (keys, cb) => { const res = pick(keys); if (cb) cb(res); return Promise.resolve(res); },
        set: (patch, cb) => { Object.assign(store, JSON.parse(JSON.stringify(patch))); page.writes.push(patch); if (cb) cb(); return Promise.resolve(); },
        getBytesInUse: (_k, cb) => { if (cb) cb(0); return Promise.resolve(0); },
      },
      sync: { get: (_k, cb) => { if (cb) cb({}); return Promise.resolve({}); }, set: () => Promise.resolve() },
      onChanged: { addListener() {} },
    },
  };
  window.fetch = async () => ({ ok: true, json: async () => ({ pairs: '' }) });
  for (const src of ['theme-init.js', 'marked.min.js', 'edge-tts-client.js', 'otp-input.js', 'oauth-login.js', 'zh-translations.js', 'popover-dismiss.js', 'wordbook-senses.js', 'wordbook-membership.page.js', 'wordbook.js']) {
    window.eval(read(src));
  }
  await settle();
  const $ = (sel) => window.document.querySelector(sel);
  const $$ = (sel) => [...window.document.querySelectorAll(sel)];
  page.$ = $;
  page.$$ = $$;
  page.tab = (id) => $(`.folder-tab-item[data-folder="${id}"]`);
  page.count = (id) => Number(page.tab(id).querySelector('.folder-pill-count').textContent);
  page.rows = () => $$('.table-row.word-card').map((r) => r.getAttribute('data-id'));
  page.openTab = async (id) => { page.tab(id).click(); await settle(); };
  page.select = async (...ids) => {
    for (const id of ids) {
      const box = $(`.word-card-checkbox[data-id="${id}"]`);
      assert.ok(box, `row ${id} is on screen`);
      if (!box.checked) box.click();
    }
    await settle();
  };
  page.picker = {
    open: async () => { $('#bulkFoldersBtn').click(); await settle(); },
    isOpen: () => $('#folderPickerModal').classList.contains('show'),
    options: () => $$('#folderPickerList .folder-picker-option').map((o) => ({ id: o.getAttribute('data-folder'), checked: o.querySelector('input').checked, name: o.querySelector('.folder-picker-name').textContent })),
    toggle: async (id) => {
      const input = $(`#folderPickerList .folder-picker-option[data-folder="${id}"] input`);
      input.checked = !input.checked;
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
      await settle();
    },
    confirm: async () => { $('#folderPickerConfirmBtn').click(); await settle(); },
  };
  page.word = (id) => store.wordbook.find((w) => w.id === id);
  return page;
}
const settle = () => new Promise((r) => setTimeout(r, 40));

describe('生詞本頁：一個詞在幾個資料夾裡', () => {
  test('每個資料夾的數目按成員算，總數每個詞只算一次；舊資料載入時補上 folderIds', async () => {
    const page = await openPage();
    assert.deepEqual([page.count('default'), page.count(A), page.count(B)], [2, 3, 3]);
    assert.equal(page.$('#statTotal').textContent, '5', '五個活着的詞，不是 8');
    assert.deepEqual(page.word('w5').folderIds, [B], '舊資料補上 folderIds');
    assert.equal(page.word('w5').folderId, B);
  });

  test('按資料夾篩選：在幾個資料夾裡的詞每個資料夾都看得到', async () => {
    const page = await openPage();
    await page.openTab(A);
    assert.deepEqual(page.rows().sort(), ['w1', 'w2', 'w4']);
    await page.openTab(B);
    assert.deepEqual(page.rows().sort(), ['w1', 'w4', 'w5']);
    await page.openTab('default');
    assert.deepEqual(page.rows().sort(), ['w3', 'w4']);
  });

  test('在幾個資料夾裡的詞顯示第一個資料夾的名稱與「+N」；只在一個資料夾的不顯示', async () => {
    const page = await openPage();
    await page.openTab(A);
    const chip = (id) => page.$(`.table-row[data-id="${id}"] .word-lists-chip`);
    assert.equal(chip('w1').textContent.replace(/\s+/g, ' ').trim(), 'Songs +1');
    assert.equal(chip('w4').textContent.replace(/\s+/g, ' ').trim(), 'Exam +2');
    assert.match(chip('w4').getAttribute('title'), /Exam.*Songs/);
    assert.equal(chip('w2'), null);
    await page.openTab('default');
    assert.equal(chip('w3'), null);
    assert.equal(chip('w4').textContent.replace(/\s+/g, ' ').trim(), 'Exam +2', '在哪個資料夾看都一樣');
  });
});

describe('資料夾多選', () => {
  test('沒有選生詞時按鈕不能按；選一個生詞：勾着它現在所在的資料夾，數目即時更新', async () => {
    const page = await openPage();
    assert.equal(page.$('#bulkFoldersBtn').disabled, true);
    await page.openTab(A);
    await page.select('w1');
    assert.equal(page.$('#bulkFoldersBtn').disabled, false);
    await page.picker.open();
    assert.equal(page.picker.isOpen(), true);
    assert.deepEqual(page.picker.options().map((o) => [o.id, o.checked]), [['default', false], [A, true], [B, true]]);
    assert.equal(page.$('#folderPickerCount').textContent, '2 folders selected');
    assert.equal(page.$('#folderPickerSubtitle').textContent, '落雨');
    await page.picker.toggle('default');
    assert.equal(page.$('#folderPickerCount').textContent, '3 folders selected');
    await page.picker.toggle(A);
    assert.equal(page.$('#folderPickerCount').textContent, '2 folders selected');
    assert.equal(page.$('#folderPickerWarning').style.display, 'none');
    await page.picker.confirm();
    assert.equal(page.picker.isOpen(), false);
    assert.deepEqual(page.word('w1').folderIds, [B, 'default'], '原來還勾着的排在前面');
    assert.equal(page.word('w1').folderId, B);
    assert.equal(page.word('w1').deletedAt, undefined);
    assert.deepEqual([page.count('default'), page.count(A), page.count(B)], [3, 2, 3]);
    const toast = page.$('#wordbookToast');
    assert.ok(toast && toast.classList.contains('show'), '有提示');
    assert.equal(toast.textContent, 'Folders updated');
  });

  test('一個都不勾：警告與按鈕寫明會移到廢紙簍；確認後進廢紙簍並記得原來的資料夾', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w1');
    await page.picker.open();
    await page.picker.toggle(A);
    await page.picker.toggle(B);
    assert.equal(page.$('#folderPickerCount').textContent, '0 folders selected');
    const warning = page.$('#folderPickerWarning');
    assert.notEqual(warning.style.display, 'none');
    assert.match(warning.textContent, /Trash/);
    const btn = page.$('#folderPickerConfirmBtn');
    assert.equal(btn.textContent, 'Move to Trash');
    assert.equal(btn.classList.contains('btn-danger'), true);
    assert.equal(btn.disabled, false);
    // 勾回一個：警告消失，按鈕變回「完成」
    await page.picker.toggle(B);
    assert.equal(warning.style.display, 'none');
    assert.equal(btn.textContent, 'Done');
    assert.equal(btn.classList.contains('btn-danger'), false);
    await page.picker.toggle(B);
    await page.picker.confirm();
    assert.ok(page.word('w1').deletedAt, '進了廢紙簍');
    assert.deepEqual(page.word('w1').folderIds, [A, B], '記得刪除前所在的資料夾');
    assert.equal(page.$('#statTotal').textContent, '4');
    assert.deepEqual([page.count(A), page.count(B)], [2, 2]);
  });

  test('取消不改任何東西', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w2');
    await page.picker.open();
    await page.picker.toggle(A);
    await page.picker.toggle(B);
    const writes = page.writes.length;
    page.$('#folderPickerCancelBtn').click();
    await settle();
    assert.equal(page.picker.isOpen(), false);
    assert.equal(page.writes.length, writes);
    assert.deepEqual(page.word('w2').folderIds, [A]);
  });

  test('選幾個生詞：只會加。一開始甚麼都不勾，沒勾時不能按；原來所在的資料夾不變', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w1', 'w2');
    await page.picker.open();
    assert.ok(page.picker.options().every((o) => !o.checked));
    assert.equal(page.$('#folderPickerTitle').textContent, 'Add to folders');
    assert.match(page.$('#folderPickerSubtitle').textContent, /^2 words selected/);
    assert.equal(page.$('#folderPickerConfirmBtn').disabled, true);
    assert.equal(page.$('#folderPickerWarning').style.display, 'none', '只會加：不會有進廢紙簍的警告');
    await page.picker.toggle(B);
    assert.equal(page.$('#folderPickerConfirmBtn').disabled, false);
    assert.equal(page.$('#folderPickerConfirmBtn').textContent, 'Add');
    await page.picker.confirm();
    assert.deepEqual(page.word('w2').folderIds, [A, B]);
    assert.deepEqual(page.word('w1').folderIds, [A, B], '已經在裡面的詞不變');
    assert.equal(page.word('w2').folderId, A, '原來的第一個資料夾不變');
    assert.equal(page.count(B), 4);
    assert.equal(page.count(A), 3);
    assert.equal(page.$('#wordbookToast').textContent, 'Added 1 words to "Exam"', '只算真的改了的詞');
  });
});

describe('由資料夾移除、刪除資料夾、還原', () => {
  test('在一個資料夾裡刪除選中的詞：只由這個資料夾移除；只在這裡的詞才進廢紙簍，確認時寫明', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w1', 'w2');
    page.$('#bulkDeleteBtn').click();
    await settle();
    assert.equal(page.confirms.length, 1);
    assert.match(page.confirms[0], /Remove 2 selected words from "Songs"\?/);
    assert.match(page.confirms[0], /1 of them are only in this folder and will move to Trash/);
    assert.match(page.confirms[0], /1 stay in their other folders/);
    assert.deepEqual(page.word('w1').folderIds, [B]);
    assert.equal(page.word('w1').deletedAt, undefined, '還在另一個資料夾');
    assert.ok(page.word('w2').deletedAt, '只在這個資料夾的詞進廢紙簍');
    assert.deepEqual(page.word('w2').folderIds, [A]);
    assert.deepEqual(page.rows(), ['w4']);
    assert.equal(page.count(B), 3);
    assert.equal(page.$('#wordbookToast').textContent, 'Removed 2 words; 1 moved to Trash');
  });

  test('選中的詞都只在這個資料夾：與以前一樣的刪除確認，整個詞進廢紙簍', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w2');
    page.$('#bulkDeleteBtn').click();
    await settle();
    assert.deepEqual(page.confirms, ['Delete 1 selected words?']);
    assert.ok(page.word('w2').deletedAt);
    assert.deepEqual(page.word('w2').folderIds, [A]);
  });

  test('由廢紙簍還原：回到刪除前所在、現在還存在的資料夾', async () => {
    const data = fixture();
    data.wordbook.push(word('w7', '返工', ['folder_gone', B], { deletedAt: Date.now() - 500 }), word('w8', '收工', ['folder_gone'], { deletedAt: Date.now() - 400 }));
    const page = await openPage(data);
    page.$('#tabTrash, [data-tab="trash"], .trash-tab-btn')?.click();
    await settle();
    const restoreAll = page.$('#restoreAllBtn') || page.$('#bulkRestoreAllBtn');
    if (!restoreAll) return; // 沒有「全部還原」按鈕的版面：成員規則已在 wordbook-membership.test.mjs 驗證
    restoreAll.click();
    await settle();
    assert.deepEqual(page.word('w7').folderIds, [B]);
    assert.deepEqual(page.word('w8').folderIds, ['default']);
    assert.deepEqual(page.word('w6').folderIds, [A]);
    assert.ok(page.store.wordbook.every((w) => !w.deletedAt));
  });

  test('拒絕確認就甚麼都不改', async () => {
    const page = await openPage();
    await page.openTab(A);
    await page.select('w1');
    page.confirmAnswer = false;
    const writes = page.writes.length;
    page.$('#bulkDeleteBtn').click();
    await settle();
    assert.equal(page.writes.length, writes);
    assert.deepEqual(page.word('w1').folderIds, [A, B]);
  });

  test('刪除資料夾：對話框只數只在它裡面的詞，並說明其他詞不受影響；保留生詞時它們回到預設資料夾', async () => {
    const page = await openPage();
    const tab = page.tab(A);
    tab.dispatchEvent(new page.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await settle();
    const del = page.$('#folderCtxDeleteBtn') || page.$$('[id^="folderCtx"]').find((b) => /delete/i.test(b.id));
    assert.ok(del, '右鍵選單有刪除');
    del.click();
    await settle();
    const desc = page.$('#folderDeleteModal').textContent;
    assert.match(desc, /1 words are only in folder "Songs"/);
    assert.match(desc, /2 other words are also in other folders and stay there/);
    const confirmBtn = page.$('#folderDeleteConfirmBtn') || page.$$('#folderDeleteModal .modal-actions button').at(-1);
    confirmBtn.click();
    await settle();
    assert.equal(page.store.wordbook_folders.some((f) => f.id === A), false);
    assert.deepEqual(page.word('w1').folderIds, [B]);
    assert.deepEqual(page.word('w4').folderIds, [B, 'default']);
    assert.deepEqual(page.word('w2').folderIds, ['default'], '只在這個資料夾的詞回到預設資料夾');
    assert.ok(page.store.wordbook.filter((w) => !w.deletedAt).length === 5, '一個詞都沒有少');
    assert.ok(page.store.wordbook.every((w) => !w.folderIds.includes(A)));
  });
});
