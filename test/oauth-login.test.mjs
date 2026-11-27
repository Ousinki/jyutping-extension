// node --test test/oauth-login.test.mjs
// Supabase Google OAuth 登入共用模組（oauth-login.js）：options.html 與 wordbook.html 共用。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const SOURCE = readFileSync(new URL('../oauth-login.js', import.meta.url), 'utf8');

function loadModule() {
  const { window } = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
  window.eval(SOURCE);
  return window.JyutOAuthLogin;
}

const plain = (v) => JSON.parse(JSON.stringify(v));

function createFakeChrome({
  redirectUrl = 'https://abcdefghijklmnop.chromiumapp.org/',
  callbackUrl = null,
  lastError = null,
  hasIdentity = true,
} = {}) {
  const stored = {};
  const authUrls = [];
  const chromeApi = {
    runtime: { lastError },
    storage: {
      local: {
        set(items, cb) {
          Object.assign(stored, items);
          if (typeof cb === 'function') cb();
        },
      },
    },
  };

  if (hasIdentity) {
    chromeApi.identity = {
      getRedirectURL: () => redirectUrl,
      launchWebAuthFlow: ({ url }, cb) => {
        authUrls.push(url);
        cb(callbackUrl);
      },
    };
  }

  return { chromeApi, stored, authUrls };
}

describe('擴展 Google OAuth 共用登入模組', () => {
  const SUPABASE_URL = 'https://gbgwypgyucttshxobyau.supabase.co';
  const ANON_KEY = 'anon-key-example';

  test('成功登入會完成授權、查詢用戶並寫入完整儲存鍵', async () => {
    const mod = loadModule();
    const { chromeApi, stored, authUrls } = createFakeChrome({
      callbackUrl: 'https://abcdefghijklmnop.chromiumapp.org/#access_token=atk_123&refresh_token=rtk_456&expires_in=7200',
    });

    const userPayload = {
      id: 'user-uuid-1',
      email: 'learner@jyut.hk',
      app_metadata: { provider: 'google' },
      user_metadata: {
        full_name: '粵語學習者',
        avatar_url: 'https://lh3.googleusercontent.com/avatar.png',
      },
      identities: [{ provider: 'google', identity_data: {} }],
    };

    const fetchCalls = [];
    const result = await mod.signInWithGoogle({
      supabaseUrl: SUPABASE_URL,
      anonKey: ANON_KEY,
      chromeApi,
      now: () => 1_700_000_000_000,
      fetchImpl: async (url, init) => {
        fetchCalls.push({ url, init });
        return {
          ok: true,
          status: 200,
          json: async () => userPayload,
        };
      },
    });

    assert.equal(authUrls.length, 1);
    const parsedAuth = new URL(authUrls[0]);
    assert.equal(`${parsedAuth.origin}${parsedAuth.pathname}`, `${SUPABASE_URL}/auth/v1/authorize`);
    assert.equal(parsedAuth.searchParams.get('provider'), 'google');
    assert.equal(parsedAuth.searchParams.get('prompt'), 'select_account');
    assert.equal(parsedAuth.searchParams.get('redirect_to'), 'https://abcdefghijklmnop.chromiumapp.org/');

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, `${SUPABASE_URL}/auth/v1/user`);
    assert.equal(fetchCalls[0].init.headers.Authorization, 'Bearer atk_123');
    assert.equal(fetchCalls[0].init.headers.apikey, ANON_KEY);

    assert.equal(result.ok, true);
    assert.equal(result.session.access_token, 'atk_123');
    assert.equal(result.session.refresh_token, 'rtk_456');
    assert.equal(result.session.expires_at, 1_700_000_000 + 7200);
    assert.equal(result.displayUser.email, 'learner@jyut.hk');
    assert.equal(result.displayUser.provider, 'google');

    assert.deepEqual(plain(JSON.parse(stored.supabase_user)), userPayload);
    assert.deepEqual(plain(JSON.parse(stored.supabase_auth_session)), plain(result.session));
    assert.deepEqual(plain(JSON.parse(stored.jyut_auth_user)), plain(result.displayUser));
  });

  test('使用者取消授權視窗會靜默回傳 cancelled 且不寫入儲存區', async () => {
    const mod = loadModule();
    for (const msg of ['The user did not approve access.', 'User cancelled login flow']) {
      const { chromeApi, stored } = createFakeChrome({
        callbackUrl: null,
        lastError: { message: msg },
      });
      const result = await mod.signInWithGoogle({
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        chromeApi,
        fetchImpl: async () => {
          throw new Error('fetch should not be called on cancel');
        },
      });
      assert.deepEqual(plain(result), { ok: false, cancelled: true });
      assert.deepEqual(stored, {});
    }
  });

  test('回調帶有 OAuth 錯誤參數時拋出可讀錯誤訊息', async () => {
    const mod = loadModule();
    const { chromeApi, stored } = createFakeChrome({
      callbackUrl: 'https://abcdefghijklmnop.chromiumapp.org/#error=access_denied&error_description=User+denied+access',
    });

    await assert.rejects(
      () => mod.signInWithGoogle({
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        chromeApi,
        fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
      }),
      /User denied access/
    );
    assert.deepEqual(stored, {});
  });

  test('瀏覽器不支援 chrome.identity 時提示改用電郵驗證碼', async () => {
    const mod = loadModule();
    const { chromeApi } = createFakeChrome({ hasIdentity: false });

    await assert.rejects(
      () => mod.signInWithGoogle({
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        chromeApi,
        fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
      }),
      /不支援在擴展內使用 Google 登入，請改用電郵驗證碼/
    );
  });

  test('讀取用戶資料失敗時不寫入損壞的工作階段', async () => {
    const mod = loadModule();
    const { chromeApi, stored } = createFakeChrome({
      callbackUrl: 'https://abcdefghijklmnop.chromiumapp.org/#access_token=atk_bad&refresh_token=rtk_bad',
    });

    await assert.rejects(
      () => mod.signInWithGoogle({
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON_KEY,
        chromeApi,
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          json: async () => ({ message: 'invalid token' }),
        }),
      }),
      /invalid token/
    );
    assert.deepEqual(stored, {});
  });
});
