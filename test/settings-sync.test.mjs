// node --test test/settings-sync.test.mjs
// 設定頁把翻譯 / AI 設定上傳到帳號（settings-sync.js）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe } from 'node:test';
import '../settings-sync.js';

const { readAuth, buildRows, uploadSettings, LOCAL_ONLY_KEYS } = globalThis.JyutSettingsSync;
const USER = '11111111-1111-4111-8111-111111111111';

/** 各登入途徑實際寫入 chrome.storage.local 的形狀：session 只有 token，user 另存 */
const signedIn = () => ({
  supabase_auth_session: JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_at: 1, expires_in: 3600 }),
  supabase_user: JSON.stringify({ id: USER, email: 'someone@example.com' }),
});
const storageOf = (data) => ({ get: async (keys) => Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])) });

function recorder(status = 201) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: status < 300, status };
  };
  return { calls, fetch };
}

describe('設定上傳到帳號', () => {
  test('帳號 id 來自 supabase_user（session 裡沒有 user）', async () => {
    assert.deepEqual(await readAuth(storageOf(signedIn())), { accessToken: 'AT', userId: USER });
    assert.equal(await readAuth(storageOf({})), null);
    assert.equal(await readAuth(storageOf({ supabase_auth_session: signedIn().supabase_auth_session })), null, '只有 token、沒有 user：不上傳');
    assert.equal(await readAuth(storageOf({ ...signedIn(), supabase_user: '{broken' })), null);
  });

  test('已登入：四項設定以登入者的 owner_id 上傳', async () => {
    const { calls, fetch } = recorder();
    const result = await uploadSettings({
      fetch,
      storage: storageOf(signedIn()),
      supabaseUrl: 'https://supa.test',
      anonKey: 'anon',
      settings: { translate_engine: 'ai', translate_ai_base_url: ' https://api.example.com/v1 ', translate_ai_model: 'some-model', translate_ai_prompt: 'Translate.' },
    });
    assert.deepEqual(result, { ok: true, sent: 4 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://supa.test/rest/v1/user_settings?on_conflict=owner_id,key');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer AT');
    assert.equal(calls[0].opts.headers.Prefer, 'resolution=merge-duplicates');
    assert.deepEqual(calls[0].body, [
      { owner_id: USER, key: 'translate_engine', value: 'ai' },
      { owner_id: USER, key: 'translate_ai_base_url', value: 'https://api.example.com/v1' },
      { owner_id: USER, key: 'translate_ai_model', value: 'some-model' },
      { owner_id: USER, key: 'translate_ai_prompt', value: 'Translate.' },
    ]);
  });

  test('API Key 永不上傳：混在設定裡也會被濾掉，只有它時不發任何請求', async () => {
    assert.deepEqual(LOCAL_ONLY_KEYS, ['translate_ai_api_key']);
    const mixed = recorder();
    await uploadSettings({ fetch: mixed.fetch, storage: storageOf(signedIn()), supabaseUrl: 'https://supa.test', anonKey: 'anon', settings: { translate_ai_api_key: 'sk-user-own-key', translate_ai_model: 'm' } });
    assert.equal(mixed.calls.length, 1);
    assert.deepEqual(mixed.calls[0].body.map((r) => r.key), ['translate_ai_model']);
    assert.ok(!mixed.calls[0].opts.body.includes('sk-user-own-key'));

    const only = recorder();
    const result = await uploadSettings({ fetch: only.fetch, storage: storageOf(signedIn()), supabaseUrl: 'https://supa.test', anonKey: 'anon', settings: { translate_ai_api_key: 'sk-user-own-key' } });
    assert.deepEqual(result, { ok: true, sent: 0 });
    assert.equal(only.calls.length, 0);
  });

  test('不認識的鍵與空白值不上傳', () => {
    assert.deepEqual(buildRows(USER, { translate_ai_model: '  ', something_else: 'x', translate_ai_prompt: null }), []);
  });

  test('未登入：不發任何請求', async () => {
    const { calls, fetch } = recorder();
    const result = await uploadSettings({ fetch, storage: storageOf({}), supabaseUrl: 'https://supa.test', anonKey: 'anon', settings: { translate_ai_model: 'm' } });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'not_signed_in');
    assert.equal(calls.length, 0);
  });

  test('伺服器拒絕：回報失敗', async () => {
    const { fetch } = recorder(401);
    const result = await uploadSettings({ fetch, storage: storageOf(signedIn()), supabaseUrl: 'https://supa.test', anonKey: 'anon', settings: { translate_ai_model: 'm' } });
    assert.deepEqual(result, { ok: false, sent: 0, reason: 'http_error', status: 401 });
  });

  test('設定頁經這個模組上傳，不再由 session 讀 user.id；模組已載入並打包', () => {
    const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const options = read('options.js');
    assert.ok(!/session\.user\??\.id/.test(options), 'supabase_auth_session 裡沒有 user');
    assert.ok(options.includes('JyutSettingsSync.uploadSettings'));
    const html = read('options.html');
    assert.ok(html.indexOf('settings-sync.js') > 0 && html.indexOf('settings-sync.js') < html.indexOf('src="options.js"'), '要在 options.js 之前載入');
    assert.ok(read('scripts/package.sh').includes('settings-sync.js'));
  });
});

describe('登入說明與同步文案（六個語言）', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const LOCALES = ['_locales/zh_TW', '_locales/zh_CN', '_locales/en', '_locales/ja', '_locales/ko', 'locales/yue'];

  test('每個語言都有 Apple 登入的電郵提示，兩個登入視窗都顯示', () => {
    for (const loc of LOCALES) {
      const msgs = JSON.parse(read(`${loc}/messages.json`));
      assert.ok(msgs.loginAppleEmailHint?.message?.includes('Apple'), loc);
    }
    assert.match(read('options.html'), /id="optLoginAppleHint" data-i18n="loginAppleEmailHint"/);
    assert.match(read('wordbook.html'), /id="loginAppleHint" data-i18n="loginAppleEmailHint"/);
    // 生詞本頁用自己的字串表（不讀 messages.json）：六個語言都要有
    assert.equal((read('wordbook.js').match(/^\s+loginAppleEmailHint: '/gm) || []).length, 6);
  });

  test('不再聲稱與 iOS App 自動雙向同步：說明瀏覽器收藏的詞是備份、在 iPhone 登入時還原', () => {
    const restore = { '_locales/zh_TW': '還原', '_locales/zh_CN': '恢复', '_locales/en': 'restored', '_locales/ja': '復元', '_locales/ko': '복원', 'locales/yue': '還原' };
    for (const loc of LOCALES) {
      const msgs = JSON.parse(read(`${loc}/messages.json`));
      for (const key of ['clItem21', 'wnSyncBody']) {
        const text = msgs[key].message;
        assert.ok(text.includes(restore[loc]), `${loc} ${key}`);
        assert.ok(!/iOS App 及|iOS アプリ・|iOS 앱, |the iOS app and|syncs automatically with|自動與 iPhone|自动与 iPhone|自動同 iPhone/.test(text), `${loc} ${key}`);
      }
    }
  });
});
