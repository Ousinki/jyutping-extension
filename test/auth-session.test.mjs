// node --test test/
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { createAuthSession, SESSION_KEY, USER_KEY, DISPLAY_USER_KEY, DESKTOP_OFFER_KEY } from '../auth-session.js';

const SUPA = 'https://supa.test';
const BRIDGE = 'http://127.0.0.1:18989';
const NOW = 1_800_000_000_000; // ms
const TOKEN_HASH = 'a'.repeat(56);
const USER = { id: 'u1', email: 'me@jyut.hk', user_metadata: { full_name: 'Me' }, app_metadata: { provider: 'email' } };

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: async (keys) => Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])),
    set: async (items) => Object.assign(data, items),
    remove: async (keys) => keys.forEach((k) => delete data[k]),
  };
}

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** fetch 假物件：依 "METHOD url" 回應，並記錄所有呼叫 */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url}`;
    calls.push({ key, opts, body: opts.body ? JSON.parse(opts.body) : undefined });
    const handler = routes[key];
    if (!handler) throw new Error(`unexpected ${key}`);
    return typeof handler === 'function' ? handler(opts) : handler;
  };
  fn.calls = calls;
  return fn;
}

function signedIn(expiresAt = NOW / 1000 + 3600) {
  return {
    [SESSION_KEY]: JSON.stringify({ access_token: 'A1', refresh_token: 'R1', expires_at: expiresAt }),
    [USER_KEY]: JSON.stringify(USER),
  };
}

function make(fetch, storage) {
  return createAuthSession({ fetch, storage, supabaseUrl: SUPA, anonKey: 'anon', bridgeUrl: BRIDGE, version: '1.5.9', now: () => NOW });
}

describe('session 續期', () => {
  test('還沒到期：不呼叫伺服器', async () => {
    const fetch = fakeFetch({});
    const s = await make(fetch, memoryStorage(signedIn())).refreshIfNeeded();
    assert.equal(s.access_token, 'A1');
    assert.equal(fetch.calls.length, 0);
  });

  test('快到期：以 refresh token 續期並儲存新的 token', async () => {
    const storage = memoryStorage(signedIn(NOW / 1000 + 60));
    const fetch = fakeFetch({
      [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: json(200, { access_token: 'A2', refresh_token: 'R2', expires_in: 3600, user: USER }),
    });
    const s = await make(fetch, storage).refreshIfNeeded();
    assert.equal(s.access_token, 'A2');
    assert.equal(fetch.calls[0].body.refresh_token, 'R1');
    assert.equal(JSON.parse(storage.data[DISPLAY_USER_KEY]).name, 'Me');
  });

  test('refresh token 被拒（已撤銷）：清除 session', async () => {
    const storage = memoryStorage({ ...signedIn(NOW / 1000 - 10), [DESKTOP_OFFER_KEY]: 'u1' });
    const fetch = fakeFetch({ [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: json(400, { error: 'invalid_grant' }) });
    assert.equal(await make(fetch, storage).refreshIfNeeded(), null);
    assert.deepEqual(Object.keys(storage.data), []);
  });

  test('離線：保留現有 session，不登出', async () => {
    const storage = memoryStorage(signedIn(NOW / 1000 - 10));
    const fetch = fakeFetch({ [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: () => Promise.reject(new TypeError('offline')) });
    assert.equal((await make(fetch, storage).refreshIfNeeded()).access_token, 'A1');
    assert.ok(storage.data[SESSION_KEY]);
  });
});

test('登出：在伺服器端撤銷，再清除本機資料（撤銷失敗也清除）', async () => {
  const storage = memoryStorage(signedIn());
  const fetch = fakeFetch({ [`POST ${SUPA}/auth/v1/logout?scope=local`]: () => Promise.reject(new Error('down')) });
  await make(fetch, storage).logout();
  assert.equal(fetch.calls[0].opts.headers.Authorization, 'Bearer A1');
  assert.deepEqual(storage.data, {});
});

describe('網站交接（externally_connectable）', () => {
  test('只接受 jyut.hk', async () => {
    const auth = make(fakeFetch({}), memoryStorage());
    for (const origin of ['https://evil.example', 'https://jyut.hk.evil.example', 'http://jyut.hk', undefined]) {
      const res = await auth.handleExternalMessage({ type: 'JYUT_HANDOFF', token_hash: TOKEN_HASH }, { origin });
      assert.deepEqual(res, { ok: false, error: 'origin_not_allowed' }, String(origin));
    }
  });

  test('PING 回報安裝與登入狀態', async () => {
    const auth = make(fakeFetch({}), memoryStorage(signedIn()));
    const res = await auth.handleExternalMessage({ type: 'JYUT_PING' }, { origin: 'https://jyut.hk' });
    assert.deepEqual(res, { ok: true, installed: true, version: '1.5.9', signedIn: true, email: 'me@jyut.hk' });
  });

  test('HANDOFF：一次性 token 換成擴展自己的 session', async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch({
      [`POST ${SUPA}/auth/v1/verify`]: json(200, { access_token: 'EA', refresh_token: 'ER', expires_in: 3600, user: USER }),
    });
    const res = await make(fetch, storage).handleExternalMessage({ type: 'JYUT_HANDOFF', token_hash: TOKEN_HASH }, { origin: 'https://www.jyut.hk' });
    assert.deepEqual(res, { ok: true, email: 'me@jyut.hk' });
    assert.deepEqual(fetch.calls[0].body, { type: 'magiclink', token_hash: TOKEN_HASH });
    assert.equal(JSON.parse(storage.data[SESSION_KEY]).refresh_token, 'ER');
  });

  test('格式不對的 token 不送到伺服器', async () => {
    const fetch = fakeFetch({});
    const res = await make(fetch, memoryStorage()).handleExternalMessage({ type: 'JYUT_HANDOFF', token_hash: '<script>' }, { origin: 'https://jyut.hk' });
    assert.equal(res.ok, false);
    assert.equal(fetch.calls.length, 0);
  });
});

describe('桌面 App', () => {
  const status = (body) => ({ [`GET ${BRIDGE}/api/status`]: json(200, body) });

  test('提議 App 登入：只送一次性 token，不送 refresh token；同一帳號只提議一次', async () => {
    const storage = memoryStorage(signedIn());
    const fetch = fakeFetch({
      ...status({ bridge_api: 2, logged_in: false }),
      [`POST ${SUPA}/functions/v1/session-handoff`]: json(200, { token_hash: TOKEN_HASH }),
      [`POST ${BRIDGE}/api/auth/push`]: json(202, { status: 'pending_confirmation' }),
    });
    const auth = make(fetch, storage);
    assert.deepEqual(await auth.offerToDesktop(), { ok: true, pending: true });
    const push = fetch.calls.find((c) => c.key === `POST ${BRIDGE}/api/auth/push`);
    assert.deepEqual(push.body, { token_hash: TOKEN_HASH });
    assert.equal(JSON.stringify(fetch.calls.map((c) => c.body)).includes('R1'), false, '不外傳 refresh token');
    assert.equal(fetch.calls.find((c) => c.key.includes('session-handoff')).body.target, 'desktop');

    assert.equal((await auth.offerToDesktop()).error, 'already_offered');
    assert.equal((await auth.offerToDesktop({ force: true })).ok, true);
  });

  test('舊版 App（不支援交接）：什麼都不送', async () => {
    const fetch = fakeFetch(status({ logged_in: false }));
    assert.equal((await make(fetch, memoryStorage(signedIn())).offerToDesktop()).error, 'desktop_app_outdated');
    assert.deepEqual(fetch.calls.map((c) => c.key), [`GET ${BRIDGE}/api/status`]);
  });

  test('App 已登入或正在等待確認：不提議', async () => {
    assert.equal((await make(fakeFetch(status({ bridge_api: 2, logged_in: true })), memoryStorage(signedIn())).offerToDesktop()).error, 'desktop_app_signed_in');
    assert.equal(
      (await make(fakeFetch(status({ bridge_api: 2, logged_in: false, sign_in_pending: true })), memoryStorage(signedIn())).offerToDesktop()).error,
      'desktop_confirmation_pending',
    );
  });

  test('從 App 同步登入：取得交接 token 並換成自己的 session（不再讀取 App 的 session）', async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch({
      ...status({ bridge_api: 2, logged_in: true }),
      [`POST ${BRIDGE}/api/auth/handoff`]: json(200, { token_hash: TOKEN_HASH }),
      [`POST ${SUPA}/auth/v1/verify`]: json(200, { access_token: 'EA', refresh_token: 'ER', expires_in: 3600, user: USER }),
    });
    assert.deepEqual(await make(fetch, storage).pullFromDesktop(), { ok: true, email: 'me@jyut.hk' });
    assert.equal(fetch.calls.some((c) => c.key.includes('/api/auth/session')), false);
    assert.equal(fetch.calls.find((c) => c.key.endsWith('/api/auth/handoff')).opts.headers['Content-Type'], 'application/json');
  });

  test('App 未執行 / 舊版：清楚的錯誤', async () => {
    const down = fakeFetch({ [`GET ${BRIDGE}/api/status`]: () => Promise.reject(new TypeError('refused')) });
    assert.equal((await make(down, memoryStorage()).pullFromDesktop()).error, 'desktop_app_not_running');
    assert.equal((await make(fakeFetch(status({ logged_in: true })), memoryStorage()).pullFromDesktop()).error, 'desktop_app_outdated');
  });
});

test('桌面登入頁的 session：擴展另行交接出自己的 session', async () => {
  const storage = memoryStorage();
  const fetch = fakeFetch({
    [`POST ${SUPA}/functions/v1/session-handoff`]: json(200, { token_hash: TOKEN_HASH }),
    [`POST ${SUPA}/auth/v1/verify`]: json(200, { access_token: 'EA', refresh_token: 'ER', expires_in: 3600, user: USER }),
  });
  await make(fetch, storage).adoptFromAccessToken('PAGE_ACCESS');
  assert.equal(fetch.calls[0].opts.headers.Authorization, 'Bearer PAGE_ACCESS');
  assert.equal(fetch.calls[0].body.target, 'extension');
  assert.equal(JSON.parse(storage.data[SESSION_KEY]).refresh_token, 'ER');
});
