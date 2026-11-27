// node --test test/install-notice.test.mjs
// 安裝 / 更新後開啟哪個頁面（background.js 的 onInstalled 使用）。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { installNoticeAction, WHATS_NEW_PAGE, OPTIONS_PAGE } from '../install-notice.js';

describe('installNoticeAction', () => {
  test('首次安裝：開啟設定頁，不替公告板預先記為已看過', () => {
    assert.deepEqual(installNoticeAction({ reason: 'install' }, '1.6.0'), { page: OPTIONS_PAGE });
  });

  test('install-notice.js 與 background.js 都不寫 lastSeenVersion（只由公告板關閉鍵寫入）', () => {
    for (const f of ['install-notice.js', 'background.js']) {
      const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(src, /lastSeenVersion\s*:/, f);
    }
  });

  test('版本升級：開啟「最新功能」介紹頁', () => {
    assert.deepEqual(installNoticeAction({ reason: 'update', previousVersion: '1.5.7' }, '1.6.0'), { page: WHATS_NEW_PAGE });
    assert.equal(WHATS_NEW_PAGE, 'whats-new.html');
  });

  test('同版本重新載入或缺少 previousVersion：不開頁面', () => {
    assert.deepEqual(installNoticeAction({ reason: 'update', previousVersion: '1.6.0' }, '1.6.0'), { page: null });
    assert.deepEqual(installNoticeAction({ reason: 'update' }, '1.6.0'), { page: null });
  });

  test('瀏覽器更新、共享模組更新或沒有參數：不開頁面', () => {
    assert.deepEqual(installNoticeAction({ reason: 'chrome_update' }, '1.6.0'), { page: null });
    assert.deepEqual(installNoticeAction({ reason: 'shared_module_update' }, '1.6.0'), { page: null });
    assert.deepEqual(installNoticeAction(undefined, '1.6.0'), { page: null });
  });
});
