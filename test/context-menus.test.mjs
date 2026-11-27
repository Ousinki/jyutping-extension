// node --test test/context-menus.test.mjs
// 右鍵選單：按擴展介面語言顯示文案（不跟隨瀏覽器語言）、工具列圖標選單頂層 6 項（不再包子選單）。
import assert from 'node:assert/strict';
import { test, describe, before } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  ACTION_MENU_LIMIT, ACTION_IDS, PAGE_IDS, PAGE_CONTEXTS,
  buildContextMenuItems, contextMenuUpdates, createTranslator, menuCommand, resolveUiLang,
} from '../context-menus.js';
import { installFakeChrome, settle } from './helpers/fake-chrome.mjs';

const messages = (folder) => JSON.parse(readFileSync(new URL(`../_locales/${folder}/messages.json`, import.meta.url), 'utf8'));
const tZh = createTranslator(messages('zh_TW'));
const state = { enabled: true, displayStyle: 'compact' };

describe('選單結構', () => {
  const items = buildContextMenuItems(tZh, state);
  const actionItems = items.filter((i) => i.contexts.includes('action'));
  const pageItems = items.filter((i) => !i.contexts.includes('action'));

  test('工具列圖標選單：4 個頂層項目、沒有分隔線，樣式單選放在「懸浮窗樣式」子選單', () => {
    const top = actionItems.filter((i) => !i.parentId);
    assert.ok(top.length <= ACTION_MENU_LIMIT);
    assert.deepEqual(top.map((i) => i.id), [ACTION_IDS.toggle, ACTION_IDS.popupStyle, ACTION_IDS.toggleRuby, ACTION_IDS.openWordbook]);
    assert.deepEqual(top.map((i) => i.title), ['暫停粵語懸浮詞典', '懸浮窗樣式', '全文粵語注音', '打開生詞本']);
    for (const i of actionItems) {
      assert.notEqual(i.type, 'separator');
      assert.deepEqual(i.contexts, ['action']);
    }
    // 頂層沒有單選項（Chrome 會在頂層單選組上下自動加分隔線）
    assert.ok(!top.some((i) => i.type === 'radio'));
    const radios = actionItems.filter((i) => i.type === 'radio');
    assert.deepEqual(radios.map((i) => i.id), [ACTION_IDS.modeFull, ACTION_IDS.modeCompact, ACTION_IDS.modeRuby]);
    assert.deepEqual(radios.map((i) => i.title), ['完整模式', '精簡音標', '網頁內嵌 Ruby']);
    for (const r of radios) assert.equal(r.parentId, ACTION_IDS.popupStyle);
  });

  test('工具列選單不放「設定」（Chrome 會自帶「選項」）', () => {
    assert.ok(!actionItems.some((i) => menuCommand(i.id) === 'open-settings'));
  });

  test('網頁右鍵：保留子選單，不出現在工具列，也不用 "all"', () => {
    for (const i of pageItems) {
      assert.ok(!i.contexts.includes('action') && !i.contexts.includes('all'), i.id);
    }
    const parent = pageItems.find((i) => i.id === PAGE_IDS.parent);
    assert.deepEqual(parent.contexts, PAGE_CONTEXTS);
    const styleIds = [PAGE_IDS.modeFull, PAGE_IDS.modeCompact, PAGE_IDS.modeRuby];
    for (const i of pageItems.filter((x) => x.id !== PAGE_IDS.parent)) {
      assert.equal(i.parentId, styleIds.includes(i.id) ? PAGE_IDS.popupStyle : PAGE_IDS.parent, i.id);
    }
    // 與工具列一致：樣式單選在「懸浮窗樣式」子選單；子選單內只在「設定」前有一條分隔線
    assert.equal(pageItems.find((i) => i.id === PAGE_IDS.popupStyle).title, '懸浮窗樣式');
    const direct = pageItems.filter((i) => i.parentId === PAGE_IDS.parent);
    assert.deepEqual(direct.map((i) => i.type === 'separator' ? '—' : menuCommand(i.id) || i.id), [
      'toggle', PAGE_IDS.popupStyle, 'toggle-ruby', 'add-to-wordbook', 'open-wordbook', '—', 'open-settings',
    ]);
    assert.deepEqual(pageItems.find((i) => i.id === PAGE_IDS.addToWordbook).contexts, ['selection']);
    assert.equal(pageItems.find((i) => i.id === PAGE_IDS.openSettings).title, '設定...');
  });

  test('id 全部唯一；兩組選單的模式單選與開關狀態一致', () => {
    const ids = items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const [a, p] of [[ACTION_IDS.modeFull, PAGE_IDS.modeFull], [ACTION_IDS.modeCompact, PAGE_IDS.modeCompact], [ACTION_IDS.modeRuby, PAGE_IDS.modeRuby]]) {
      assert.equal(items.find((i) => i.id === a).checked, items.find((i) => i.id === p).checked);
    }
    assert.equal(items.find((i) => i.id === ACTION_IDS.modeCompact).checked, true);
    const off = buildContextMenuItems(tZh, { enabled: false, displayStyle: 'full' });
    assert.equal(off.find((i) => i.id === ACTION_IDS.toggle).title, '開啟粵語懸浮詞典');
    assert.equal(off.find((i) => i.id === PAGE_IDS.toggle).title, '開啟粵語懸浮詞典');
  });

  test('兩組選單的項目對應到相同指令', () => {
    assert.equal(menuCommand(ACTION_IDS.toggle), menuCommand(PAGE_IDS.toggle));
    assert.equal(menuCommand(ACTION_IDS.modeRuby), 'mode-ruby');
    assert.equal(menuCommand(PAGE_IDS.addToWordbook), 'add-to-wordbook');
    assert.equal(menuCommand('unknown'), null);
  });

  test('contextMenuUpdates 涵蓋所有非分隔線項目，單選項帶 checked', () => {
    const updates = new Map(contextMenuUpdates(tZh, state));
    assert.equal(updates.size, buildContextMenuItems(tZh, state).filter((i) => i.type !== 'separator').length);
    assert.deepEqual(updates.get(ACTION_IDS.modeCompact), { title: '精簡音標', checked: true });
    assert.deepEqual(updates.get(PAGE_IDS.openWordbook), { title: '打開生詞本' });
  });
});

describe('語言', () => {
  test('與 options.js / whats-new.js 一致：uiLang → extensionLang → zh-HK', () => {
    assert.equal(resolveUiLang('ja', 'en'), 'ja');
    assert.equal(resolveUiLang(undefined, 'ko'), 'ko');
    assert.equal(resolveUiLang(undefined, undefined), 'zh-HK');
    assert.equal(resolveUiLang('fr', null), 'zh-HK');
  });

  test('每種語言都有全部選單文案', () => {
    for (const folder of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const m = messages(folder);
      for (const key of ['extName', 'ctxMenuDisable', 'ctxMenuEnable', 'optPopupStyle', 'optStyleFull', 'optStyleCompact', 'optStyleRuby', 'ctxMenuToggleRuby', 'ctxAddWord', 'ctxOpenWordbook', 'ctxMenuSettings']) {
        assert.ok(m[key]?.message, `${folder}.${key}`);
      }
    }
  });
});

describe('background.js 整合（以 chrome 替身載入真實背景腳本）', () => {
  let h;
  const titles = () => [...h.menus.values()];
  const byId = (id) => h.menus.get(id);

  before(async () => {
    // 瀏覽器介面是英文，但擴展未設定語言（預設 zh-HK）
    h = installFakeChrome({ sync: { enabled: true, popupDisplayStyle: 'full' } });
    await import('../background.js');
    await h.fire('runtime.onInstalled', { reason: 'update', previousVersion: '1.6.0' });
    await settle();
  });

  test('英文瀏覽器 + 預設語言：選單用繁體中文，不用 chrome.i18n 的瀏覽器語言', () => {
    assert.ok(!titles().some((m) => m.title === 'BROWSER-LOCALE-TITLE'));
    assert.equal(byId(ACTION_IDS.toggle).title, '暫停粵語懸浮詞典');
    assert.equal(byId(PAGE_IDS.parent).title, '粵語懸浮詞典');
    assert.equal(byId(ACTION_IDS.modeFull).checked, true);
  });

  test('工具列頂層恰好 4 項，樣式在子選單內', () => {
    const top = titles().filter((m) => m.contexts.includes('action') && !m.parentId);
    assert.equal(top.length, 4);
    assert.equal(byId(ACTION_IDS.modeFull).parentId, ACTION_IDS.popupStyle);
  });

  test('切換 uiLang 時即時更新兩組選單文案', async () => {
    await h.setLocal({ uiLang: 'en', extensionLang: 'en' });
    await settle();
    assert.equal(byId(ACTION_IDS.toggle).title, 'Disable Jyutping Dictionary');
    assert.equal(byId(PAGE_IDS.openSettings).title, 'Settings...');
    await h.setLocal({ uiLang: 'ja' });
    await settle();
    assert.equal(byId(ACTION_IDS.openWordbook).title, '単語帳を開く');
    assert.equal(byId(PAGE_IDS.addToWordbook).title, '単語帳に追加');
    assert.equal(byId(ACTION_IDS.popupStyle).title, 'ポップアップスタイル');
    assert.equal(byId(PAGE_IDS.popupStyle).title, 'ポップアップスタイル');
    assert.equal(byId(ACTION_IDS.modeCompact).title, 'コンパクト（発音記号のみ）');
  });

  test('開關與樣式改變時，兩組選單同步（文案按目前語言）', async () => {
    await h.setLocal({ uiLang: 'zh-CN' });
    await h.setSync({ enabled: false, popupDisplayStyle: 'ruby' });
    await settle();
    assert.equal(byId(ACTION_IDS.toggle).title, '开启粤语悬浮词典');
    assert.equal(byId(PAGE_IDS.toggle).title, '开启粤语悬浮词典');
    assert.equal(byId(ACTION_IDS.modeRuby).checked, true);
    assert.equal(byId(PAGE_IDS.modeRuby).checked, true);
    assert.equal(byId(ACTION_IDS.modeFull).checked, false);
  });

  test('再次安裝 / 啟動時先清空再建立，不會出現重複 id 錯誤', async () => {
    await h.fire('runtime.onStartup');
    await h.fire('runtime.onInstalled', { reason: 'update', previousVersion: '1.5.7' });
    await settle();
    const ids = titles().map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids.length, buildContextMenuItems(tZh, state).length);
    assert.equal(byId(ACTION_IDS.toggle).title, '开启粤语悬浮词典');
  });

  test('點擊工具列選單項目執行對應指令', async () => {
    await h.fire('contextMenus.onClicked', { menuItemId: ACTION_IDS.modeCompact }, undefined);
    await settle();
    assert.equal(h.stores.sync.popupDisplayStyle, 'compact');
    assert.equal(byId(ACTION_IDS.modeCompact).checked, true);
    assert.equal(byId(PAGE_IDS.modeCompact).checked, true);
  });
});
