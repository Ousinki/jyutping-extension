// node --test test/
// 一個詞可以同時在幾個資料夾裡：成員規則（wordbook-membership.js）、生詞本頁與默寫的範圍、六個語言的字串。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  DEFAULT_FOLDER_ID, normalizeFolderIds, folderIdsOf, isInFolder, setFolders, hasCanonicalFolders,
  addToFolders, removeFromFolder, replaceFolders, detachFolder, restoreToFolders,
  wordsInFolder, countByFolder, wordsOnlyInFolder,
} from '../wordbook-membership.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const multi = (character, ids, extra = {}) => setFolders({ id: `w_${character}`, character, ...extra }, ids);

describe('成員規則', () => {
  test('folderIdsOf：folderIds 優先，舊資料退回 folderId，再退回預設資料夾', () => {
    assert.deepEqual(folderIdsOf({ folderIds: ['a', 'b'], folderId: 'a' }), ['a', 'b']);
    assert.deepEqual(folderIdsOf({ folderId: 'a' }), ['a']);
    assert.deepEqual(folderIdsOf({}), [DEFAULT_FOLDER_ID]);
    assert.deepEqual(folderIdsOf({ folderIds: [] }), [DEFAULT_FOLDER_ID]);
    assert.deepEqual(folderIdsOf({ folderIds: [], folderId: 'a' }), ['a']);
    assert.deepEqual(folderIdsOf(null), [DEFAULT_FOLDER_ID]);
  });

  test('normalizeFolderIds：去重複、去空值、保留次序', () => {
    assert.deepEqual(normalizeFolderIds(['b', 'a', 'b', '', null, undefined, 'a', 3]), ['b', 'a']);
    assert.deepEqual(normalizeFolderIds('a'), []);
    assert.deepEqual(normalizeFolderIds(undefined), []);
  });

  test('setFolders：folderId 永遠是 folderIds 的第一個；空的退回預設', () => {
    const word = setFolders({ character: '落雨' }, ['b', 'a', 'b']);
    assert.deepEqual(word.folderIds, ['b', 'a']);
    assert.equal(word.folderId, 'b');
    assert.equal(hasCanonicalFolders(word), true);
    setFolders(word, [], 'fallback');
    assert.deepEqual([word.folderIds, word.folderId], [['fallback'], 'fallback']);
    setFolders(word, []);
    assert.deepEqual(word.folderIds, [DEFAULT_FOLDER_ID]);
    assert.equal(hasCanonicalFolders({ folderId: 'a' }), false, '舊資料：沒有 folderIds');
    assert.equal(hasCanonicalFolders({ folderIds: ['a', 'b'], folderId: 'b' }), false, 'folderId 不是第一個');
    assert.equal(hasCanonicalFolders({ folderIds: ['a', 'a'], folderId: 'a' }), false, '有重複');
  });

  test('addToFolders 只會加；已經在裡面就沒有改動', () => {
    const word = multi('落雨', ['a']);
    assert.equal(addToFolders(word, ['a']), false);
    assert.equal(addToFolders(word, ['b', 'a', 'c']), true);
    assert.deepEqual(word.folderIds, ['a', 'b', 'c']);
    assert.equal(word.folderId, 'a', '原來的第一個不變');
  });

  test('removeFromFolder：還在其他資料夾就只拿走這一個；是最後一個就進廢紙簍並記得它', () => {
    const word = multi('落雨', ['a', 'b']);
    assert.equal(removeFromFolder(word, 'x', 5), 'unchanged');
    assert.equal(removeFromFolder(word, 'a', 5), 'detached');
    assert.deepEqual([word.folderIds, word.folderId, word.deletedAt], [['b'], 'b', undefined]);
    assert.equal(removeFromFolder(word, 'b', 7), 'trashed');
    assert.equal(word.deletedAt, 7);
    assert.deepEqual(word.folderIds, ['b'], '刪除前所在的資料夾留着，還原時回去');
  });

  test('replaceFolders：一個都不選＝進廢紙簍（不清掉原來的資料夾）', () => {
    const word = multi('落雨', ['a', 'b']);
    assert.equal(replaceFolders(word, ['a', 'b', 'a'], 1), 'unchanged', '同一組、同一次序');
    assert.equal(replaceFolders(word, ['c'], 1), 'changed');
    assert.deepEqual(word.folderIds, ['c']);
    assert.equal(replaceFolders(word, [], 9), 'trashed');
    assert.deepEqual([word.deletedAt, word.folderIds], [9, ['c']]);
  });

  test('detachFolder：刪除資料夾時由每個詞拿走；只在它裡面的詞搬到預設或進廢紙簍', () => {
    const make = () => [multi('兩個', ['a', 'b']), multi('只有', ['a']), multi('無關', ['b']), multi('已刪', ['a'], { deletedAt: 3 }), { id: 'w_舊', character: '舊', folderId: 'a' }];
    const keep = make();
    assert.deepEqual(detachFolder(keep, 'a', { fallbackId: 'default', now: 10 }), { detached: 1, moved: 3, trashed: 0 });
    assert.deepEqual(keep.map((x) => x.folderIds), [['b'], ['default'], ['b'], ['default'], ['default']]);
    assert.deepEqual(keep.map((x) => x.deletedAt), [undefined, undefined, undefined, 3, undefined]);
    assert.ok(keep.every((x) => x.folderId === x.folderIds[0]));

    const trash = make();
    const report = detachFolder(trash, 'a', { fallbackId: 'default', trash: true, now: 10 });
    assert.equal(report.trashed, 2, '只在這個資料夾的兩個詞（已經在廢紙簍的不重算）');
    assert.deepEqual(trash.map((x) => x.deletedAt), [undefined, 10, undefined, 3, 10]);
    assert.equal(trash[0].deletedAt, undefined, '還在另一個資料夾的詞不進廢紙簍');
    assert.ok(trash.every((x) => !x.folderIds.includes('a')), '沒有一個詞還指着已刪除的資料夾');
  });

  test('restoreToFolders：回到還存在的資料夾，都不在了就放進預設', () => {
    const word = multi('落雨', ['a', 'b'], { deletedAt: 5 });
    restoreToFolders(word, ['b', 'c', 'default'], 'default');
    assert.deepEqual([word.folderIds, word.folderId, 'deletedAt' in word], [['b'], 'b', false]);
    const gone = multi('食飯', ['x'], { deletedAt: 5 });
    restoreToFolders(gone, new Set(['default']), 'default');
    assert.deepEqual(gone.folderIds, ['default']);
  });
});

describe('資料夾的範圍與數目（生詞本頁、默寫、內容腳本共用）', () => {
  const book = [
    multi('落雨', ['a', 'b']),
    multi('食飯', ['a']),
    multi('多謝', ['default']),
    { id: 'w_old', character: '早晨', folderId: 'b' }, // 還沒有 folderIds 的舊資料
    { id: 'w_older', character: '唔該' }, // 連 folderId 都沒有
    multi('舊詞', ['a', 'b'], { deletedAt: 1 }),
  ];
  const chars = (list) => list.map((x) => x.character);

  test('wordsInFolder：在幾個資料夾裡的詞每個資料夾都找得到；廢紙簍不算', () => {
    assert.deepEqual(chars(wordsInFolder(book, 'a')), ['落雨', '食飯']);
    assert.deepEqual(chars(wordsInFolder(book, 'b')), ['落雨', '早晨']);
    assert.deepEqual(chars(wordsInFolder(book, 'default')), ['多謝', '唔該']);
    assert.deepEqual(chars(wordsInFolder(book, 'all')), ['落雨', '食飯', '多謝', '早晨', '唔該'], '全部：每個詞一次');
    assert.deepEqual(chars(wordsInFolder(book, '')), chars(wordsInFolder(book, 'all')));
    assert.deepEqual(wordsInFolder(book, 'nope'), []);
    assert.equal(isInFolder(book[0], 'b'), true);
    assert.equal(isInFolder(book[1], 'b'), false);
  });

  test('countByFolder：一個詞在每個所在的資料夾各算一次；總數另外算，每個詞一次', () => {
    const counts = countByFolder(book);
    assert.deepEqual([counts.get('a'), counts.get('b'), counts.get('default')], [2, 2, 2]);
    const total = wordsInFolder(book, 'all').length;
    assert.equal(total, 5);
    assert.ok([...counts.values()].reduce((x, y) => x + y, 0) > total, '各資料夾的數目加起來多於總數是正常的');
  });

  test('wordsOnlyInFolder：刪除資料夾時要決定去向的只是只在它裡面的詞', () => {
    assert.deepEqual(chars(wordsOnlyInFolder(book, 'a')), ['食飯']);
    assert.deepEqual(chars(wordsOnlyInFolder(book, 'b')), ['早晨']);
  });

  test('頁面用的 wordbook-membership.page.js 與模組是同一份規則', () => {
    const dom = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
    dom.window.eval(read('wordbook-membership.page.js'));
    const M = dom.window.JyutWordbookMembership;
    assert.ok(M, '全域 JyutWordbookMembership');
    for (const name of ['folderIdsOf', 'isInFolder', 'setFolders', 'addToFolders', 'removeFromFolder', 'replaceFolders', 'detachFolder', 'restoreToFolders', 'wordsInFolder', 'countByFolder', 'wordsOnlyInFolder', 'hasCanonicalFolders']) {
      assert.equal(typeof M[name], 'function', name);
    }
    assert.deepEqual(M.wordsInFolder(book, 'b').map((x) => x.character), ['落雨', '早晨']);
    assert.equal(M.countByFolder(book).get('a'), 2);
  });

  test('默寫（spelling.js）的出題範圍與各資料夾的數目用成員判斷', () => {
    const src = read('spelling.js');
    assert.equal((src.match(/JyutWordbookMembership\.wordsInFolder\(/g) || []).length, 2, '出題與開始默寫');
    assert.match(src, /JyutWordbookMembership\.countByFolder\(/);
    assert.doesNotMatch(src, /w\.folderId\s*\|\|\s*'default'/, '沒有只看 folderId 的比較');
    const html = read('spelling.html');
    assert.ok(html.indexOf('wordbook-membership.page.js') !== -1 && html.indexOf('wordbook-membership.page.js') < html.indexOf('src="spelling.js"'), '先載入成員模組');
  });

  test('默寫實際出題：選了資料夾，在幾個資料夾裡的詞也出現；選另一個資料夾時不漏', async () => {
    const src = read('spelling.js');
    const start = src.indexOf('  function generateQuizQuestions(');
    assert.ok(start !== -1);
    // generateQuizQuestions 開頭的範圍篩選，直到 activeWords 為空的判斷
    const head = src.slice(start, src.indexOf('if (activeWords.length === 0) return [];', start));
    const dom = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
    dom.window.eval(read('wordbook-membership.page.js'));
    const scope = dom.window.eval(`(function () { const quizSettings = { folderId: 'all' };\n${head}\n return activeWords; }\n return generateQuizQuestions; })()`);
    const pick = (folderId) => scope(book, {}, { folderId }).map((x) => x.character);
    assert.deepEqual(pick('a'), ['落雨', '食飯']);
    assert.deepEqual(pick('b'), ['落雨', '早晨']);
    assert.deepEqual(pick('all'), ['落雨', '食飯', '多謝', '早晨', '唔該']);
  });

  test('生詞本頁（wordbook.js）與內容腳本不再只看 folderId', () => {
    const page = read('wordbook.js');
    assert.doesNotMatch(page, /w\.folderId\s*\|\|\s*'default'\)\s*[!=]==/, '沒有只看 folderId 的比較');
    assert.doesNotMatch(page, /\.folderId\s*=\s*(?!=)/, 'folderId 只經 Membership 寫');
    assert.equal((page.match(/Membership\.isInFolder\(w, currentFolderId\)/g) || []).length, 2, '列表與搜尋範圍');
    assert.match(page, /Membership\.countByFolder\(activeWords\)/, '每個資料夾的數目');
    assert.match(page, /Membership\.detachFolder\(wordbook, id, \{ fallbackId: nextDef, trash: !moveToDefault \}\)/, '刪除資料夾');
    assert.match(page, /Membership\.removeFromFolder\(w, inFolder\.id, now\)/, '在資料夾裡刪除＝只由這個資料夾移除');
    assert.match(page, /Membership\.restoreToFolders\(w, folders\.map/, '還原');
    const html = read('wordbook.html');
    assert.ok(html.indexOf('wordbook-membership.page.js') < html.indexOf('src="wordbook.js"'));
    for (const id of ['bulkFoldersBtn', 'folderPickerModal', 'folderPickerList', 'folderPickerCount', 'folderPickerWarning', 'folderPickerConfirmBtn']) {
      assert.ok(html.includes(`id="${id}"`), id);
    }
    const storage = read('src/content/wordbook-storage.js');
    assert.match(storage, /from '\.\.\/\.\.\/wordbook-membership\.js'/);
    assert.doesNotMatch(storage, /\.folderId\s*=\s*(?!=)/, '內容腳本的 folderId 也只經成員函式寫');
    assert.match(storage, /detachFolder\(wordbook, id, \{ fallbackId: nextDefaultId, trash: !moveToDefault \}\)/);
    assert.ok(read('scripts/package.sh').includes('wordbook-membership.page.js') && read('scripts/package.sh').includes('wordbook-membership.js'), '兩個檔案都打包');
  });
});

describe('資料夾多選的字串：六個語言齊全', () => {
  const KEYS = [
    'folderDeleteSharedNote', 'folderPickerButton', 'folderPickerTitleEdit', 'folderPickerTitleAdd', 'folderPickerWordsSelected',
    'folderPickerCount', 'folderPickerAddHint', 'folderPickerTrashWarning', 'folderPickerDone', 'folderPickerAdd', 'folderPickerMoveToTrash',
    'folderPickerSaved', 'folderPickerTrashed', 'folderAddedToLists', 'folderRemoveConfirm', 'folderRemoveConfirmTrash',
    'folderRemoveConfirmKeep', 'folderRemovedToast', 'folderRemovedTrashToast', 'folderAlsoIn',
  ];
  const FILES = ['_locales/zh_TW/messages.json', '_locales/zh_CN/messages.json', '_locales/en/messages.json', '_locales/ja/messages.json', '_locales/ko/messages.json', 'locales/yue/messages.json'];
  const placeholders = (s) => (s.match(/\$\d/g) || []).sort().join(',');

  test('六個 messages.json 都有每一個鍵，佔位符一致', () => {
    const tw = JSON.parse(read(FILES[0]));
    for (const file of FILES) {
      const msgs = JSON.parse(read(file));
      for (const key of KEYS) {
        assert.ok(msgs[key] && msgs[key].message, `${file} 缺 ${key}`);
        assert.equal(placeholders(msgs[key].message), placeholders(tw[key].message), `${file} ${key} 的佔位符`);
      }
    }
  });

  test('wordbook.js 內建的六個語言表也都有，而且與 messages.json 相同', () => {
    const page = read('wordbook.js');
    for (const key of KEYS) {
      assert.equal((page.match(new RegExp(`^\\s+${key}: '`, 'gm')) || []).length, 6, key);
    }
    const en = JSON.parse(read('_locales/en/messages.json'));
    for (const key of KEYS) assert.ok(page.includes(`${key}: '${en[key].message.replace(/'/g, "\\'")}'`), `en ${key}`);
  });

  test('一個都不選時的警告與按鈕寫明會進廢紙簍；「加入這裡」不再寫成移動', () => {
    const en = JSON.parse(read('_locales/en/messages.json'));
    assert.match(en.folderPickerTrashWarning.message, /Trash/);
    assert.match(en.folderPickerMoveToTrash.message, /Trash/);
    assert.match(en.folderMoveHere.message, /^Add /);
    assert.match(en.folderMovedSuccess.message, /^Added /);
    const page = read('wordbook.js');
    assert.match(page, /const willTrash = mode === 'edit' && selected === 0;/);
    assert.match(page, /confirmBtn\.classList\.toggle\('btn-danger', willTrash\)/);
  });
});
