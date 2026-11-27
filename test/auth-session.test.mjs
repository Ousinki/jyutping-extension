// node --test test/
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { createHmac, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createAuthSession, normalizePairingCode, SESSION_KEY, USER_KEY, DISPLAY_USER_KEY, DESKTOP_OFFER_KEY, PAIRING_KEY } from '../auth-session.js';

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
  return createAuthSession({ fetch, storage, supabaseUrl: SUPA, anonKey: 'anon', bridgeUrl: BRIDGE, now: () => NOW });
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

describe('session 續期不會互相踩到', () => {
  test('同時呼叫多次：只送出一個續期請求', async () => {
    const storage = memoryStorage(signedIn(NOW / 1000 + 60));
    let hits = 0;
    const fetch = fakeFetch({
      [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: async () => {
        hits++;
        await new Promise((r) => setTimeout(r, 5));
        return json(200, { access_token: 'A2', refresh_token: 'R2', expires_in: 3600, user: USER });
      },
    });
    const auth = make(fetch, storage);
    const all = await Promise.all([auth.refreshIfNeeded(), auth.refreshIfNeeded({ force: true }), auth.refreshIfNeeded()]);
    assert.equal(hits, 1);
    assert.ok(all.every((s) => s.access_token === 'A2'));
  });

  test('續期被拒，但期間 session 已換成新的：保留新的，不登出', async () => {
    const storage = memoryStorage(signedIn(NOW / 1000 + 60));
    const fetch = fakeFetch({
      [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: async () => {
        // 續期請求進行中，另一個流程（例如桌面 App 交接）寫入了新的 session
        storage.data[SESSION_KEY] = JSON.stringify({ access_token: 'NEW', refresh_token: 'RNEW', expires_at: NOW / 1000 + 3600 });
        return json(400, { error: 'invalid_grant' });
      },
    });
    const s = await make(fetch, storage).refreshIfNeeded();
    assert.equal(s.access_token, 'NEW');
    assert.ok(storage.data[SESSION_KEY]);
  });
});

describe('一次性 token 換取擴展自己的 session（redeemTokenHash）', () => {
  const verifyAs = (user, access = 'EA') => ({
    [`POST ${SUPA}/auth/v1/verify`]: json(200, { access_token: access, refresh_token: 'ER', expires_in: 3600, user }),
    [`POST ${SUPA}/auth/v1/logout?scope=local`]: json(204, {}),
  });

  test('未登入：一次性 token 換成擴展自己的 session', async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch(verifyAs(USER));
    assert.deepEqual(await make(fetch, storage).redeemTokenHash(TOKEN_HASH), { email: 'me@jyut.hk' });
    assert.deepEqual(fetch.calls[0].body, { type: 'magiclink', token_hash: TOKEN_HASH });
    assert.equal(JSON.parse(storage.data[SESSION_KEY]).refresh_token, 'ER');
  });

  test('已登入：換新的 session，並撤銷舊的', async () => {
    const storage = memoryStorage(signedIn());
    const fetch = fakeFetch(verifyAs(USER));
    await make(fetch, storage).redeemTokenHash(TOKEN_HASH);
    assert.equal(JSON.parse(storage.data[SESSION_KEY]).access_token, 'EA');
    const logout = fetch.calls.find((c) => c.key.includes('/logout'));
    assert.equal(logout.opts.headers.Authorization, 'Bearer A1', '撤銷的是舊 session');
  });

  test('格式不對的 token 不送到伺服器', async () => {
    const fetch = fakeFetch({});
    await assert.rejects(make(fetch, memoryStorage()).redeemTokenHash('<script>'), /invalid_token/);
    assert.equal(fetch.calls.length, 0);
  });
});

describe('1.6.0 不接受 jyut.hk 網站的登入交接', () => {
  test('auth session 不再提供網站交接 / 帳號切換 API', () => {
    const auth = make(fakeFetch({}), memoryStorage());
    for (const name of ['handleExternalMessage', 'pendingSwitchInfo', 'confirmSwitch', 'declineSwitch']) {
      assert.equal(auth[name], undefined, name);
    }
  });

  test('manifest 沒有 externally_connectable，background 不監聽外部訊息', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    assert.equal(manifest.externally_connectable, undefined);
    const background = readFileSync(new URL('../background.js', import.meta.url), 'utf8');
    assert.doesNotMatch(background, /onMessageExternal|onConnectExternal|account-switch\.html/);
  });
});

// ------------------------------------------------------------------
// 桌面 App 橋接：配對 + HMAC 質詢
// ------------------------------------------------------------------
const CODE = 'ABCDE-FGHJK-MNPQR-STVWX';
const SECRET = 'ABCDEFGHJKMNPQRSTVWX';
const hmac = (secret, msg) => createHmac('sha256', secret).update(msg).digest('hex');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * 假的桌面 App（實作 bridge_api 3）。secret 為 null 表示 App 還沒有產生配對碼。
 * 也可以當成「佔用連接埠的其他程式」：honest = false 時對質詢亂答，並記錄收到的所有內容。
 */
function fakeDesktop({ secret = SECRET, honest = true, loggedIn = false, bridgeApi = 3, pushStatus = 202 } = {}) {
  const app = { received: [], nonces: new Set(), secret, loggedIn };
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  app.fetch = async (url, opts = {}) => {
    if (!url.startsWith(BRIDGE)) return null;
    const path = url.slice(BRIDGE.length);
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    app.received.push({ path, body, headers: opts.headers || {} });
    if (path === '/api/status') return reply(200, { app: 'JYUT.HK', version: '1.0.0', bridge_api: bridgeApi });
    if (bridgeApi < 3) return reply(404, { error: 'not_found' });
    if (path === '/api/pair/challenge') {
      if (!honest) return reply(200, { server_nonce: randomBytes(16).toString('hex'), proof: 'f'.repeat(64) });
      if (!app.secret) return reply(409, { error: 'not_paired' });
      const serverNonce = randomBytes(16).toString('hex');
      app.nonces.add(serverNonce);
      return reply(200, { server_nonce: serverNonce, proof: hmac(app.secret, `jyut-bridge-v3|server|${body.client_nonce}|${serverNonce}`) });
    }
    // 其餘路徑都要通過驗證
    const [clientNonce, serverNonce] = String(opts.headers['X-Jyut-Bridge-Nonce'] || '').split('.');
    const expected = app.secret && hmac(app.secret, `jyut-bridge-v3|client|${clientNonce}|${serverNonce}|POST|${path}|${sha256(opts.body || '')}`);
    if (!honest) return reply(200, { token_hash: 'x'.repeat(40) });
    if (!app.nonces.delete(serverNonce) || opts.headers['X-Jyut-Bridge-Auth'] !== expected) return reply(401, { error: 'pairing_required' });
    if (path === '/api/pair/confirm') return reply(200, { success: true });
    if (path === '/api/account') return reply(200, { logged_in: app.loggedIn, user_email: app.loggedIn ? 'me@jyut.hk' : null, sign_in_pending: false });
    if (path === '/api/auth/handoff') return app.loggedIn ? reply(200, { token_hash: TOKEN_HASH }) : reply(401, { error: 'app_not_logged_in' });
    if (path === '/api/auth/push') return reply(pushStatus, { status: 'pending_confirmation' });
    return reply(404, { error: 'not_found' });
  };
  return app;
}

/** 橋接請求交給假 App，其餘（Supabase）走 routes */
function withDesktop(app, routes = {}) {
  const supa = fakeFetch(routes);
  const fn = async (url, opts = {}) => {
    if (app === null && url.startsWith(BRIDGE)) throw new TypeError('connection refused');
    const fromApp = app ? await app.fetch(url, opts) : null;
    return fromApp || supa(url, opts);
  };
  fn.supa = supa;
  return fn;
}

const paired = (extra = {}) => ({ ...extra, [PAIRING_KEY]: SECRET });
const handoffRoute = { [`POST ${SUPA}/functions/v1/session-handoff`]: json(200, { token_hash: TOKEN_HASH }) };

describe('桌面 App：配對', () => {
  test('配對碼格式', () => {
    assert.equal(normalizePairingCode(CODE), SECRET);
    assert.equal(normalizePairingCode('abcde fghjk mnpqr stvwx'), SECRET);
    assert.equal(normalizePairingCode('ABCDE-FGHJK'), null);
    assert.equal(normalizePairingCode('ABCDE-FGHJK-MNPQR-STVWU'), null, 'U 不在字元集中');
    assert.equal(normalizePairingCode(''), null);
  });

  test('配對碼正確：對方通過質詢後才儲存', async () => {
    const storage = memoryStorage();
    const app = fakeDesktop();
    const res = await make(withDesktop(app), storage).pairDesktop(CODE);
    assert.deepEqual(res, { ok: true });
    assert.equal(storage.data[PAIRING_KEY], SECRET);
    assert.equal(JSON.stringify(app.received).includes(SECRET), false, '配對碼本身從不傳出去');
  });

  test('配對碼錯誤、對方答不出質詢、App 未產生配對碼：都不儲存', async () => {
    const wrong = memoryStorage();
    assert.equal((await make(withDesktop(fakeDesktop({ secret: 'ZZZZZZZZZZZZZZZZZZZZ' })), wrong).pairDesktop(CODE)).error, 'pairing_code_mismatch');
    assert.equal(wrong.data[PAIRING_KEY], undefined);
    const squat = memoryStorage();
    assert.equal((await make(withDesktop(fakeDesktop({ honest: false })), squat).pairDesktop(CODE)).error, 'pairing_code_mismatch');
    assert.equal(squat.data[PAIRING_KEY], undefined);
    assert.equal((await make(withDesktop(fakeDesktop({ secret: null })), memoryStorage()).pairDesktop(CODE)).error, 'desktop_pairing_not_started');
    assert.equal((await make(withDesktop(fakeDesktop()), memoryStorage()).pairDesktop('nope')).error, 'invalid_pairing_code');
    assert.equal((await make(withDesktop(null), memoryStorage()).pairDesktop(CODE)).error, 'desktop_app_not_running');
    assert.equal((await make(withDesktop(fakeDesktop({ bridgeApi: 2 })), memoryStorage()).pairDesktop(CODE)).error, 'desktop_app_outdated');
  });
});

describe('桌面 App：登入交接只給已配對、通過質詢的 App', () => {
  test('未配對：不產生 token，也不向連接埠送出任何登入資料', async () => {
    const app = fakeDesktop();
    const fetch = withDesktop(app, handoffRoute);
    const res = await make(fetch, memoryStorage(signedIn())).offerToDesktop();
    assert.deepEqual(res, { ok: false, error: 'desktop_not_paired' });
    assert.equal(fetch.supa.calls.length, 0, '沒有呼叫 session-handoff');
    assert.equal(app.received.length, 0);
  });

  test('佔用連接埠的程式（答不出質詢）：拿不到 token', async () => {
    const squatter = fakeDesktop({ honest: false });
    const fetch = withDesktop(squatter, handoffRoute);
    const res = await make(fetch, memoryStorage(paired(signedIn()))).offerToDesktop();
    assert.deepEqual(res, { ok: false, error: 'desktop_untrusted' });
    assert.equal(fetch.supa.calls.length, 0, '質詢失敗就不產生 token');
    assert.deepEqual(squatter.received.map((r) => r.path), ['/api/pair/challenge']);
    const leaked = JSON.stringify(squatter.received);
    for (const secret of [TOKEN_HASH, 'A1', 'R1', SECRET]) assert.equal(leaked.includes(secret), false, `洩漏了 ${secret}`);
  });

  test('App 重設了配對（密鑰不同）：同樣拒絕', async () => {
    const fetch = withDesktop(fakeDesktop({ secret: 'ZZZZZZZZZZZZZZZZZZZZ' }), handoffRoute);
    assert.equal((await make(fetch, memoryStorage(paired(signedIn()))).offerToDesktop()).error, 'desktop_untrusted');
    assert.equal(fetch.supa.calls.length, 0);
  });

  test('已配對的 App：通過質詢後送出一次性 token（不含 refresh token），請求帶 HMAC', async () => {
    const app = fakeDesktop();
    const fetch = withDesktop(app, handoffRoute);
    const res = await make(fetch, memoryStorage(paired(signedIn()))).offerToDesktop();
    assert.deepEqual(res, { ok: true, pending: true });
    const push = app.received.find((r) => r.path === '/api/auth/push');
    assert.deepEqual(push.body, { token_hash: TOKEN_HASH });
    assert.match(push.headers['X-Jyut-Bridge-Auth'], /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(app.received).includes('R1'), false, '不外傳 refresh token');
    assert.equal(fetch.supa.calls[0].body.target, 'desktop');
    // 質詢在前、產生 token 在後
    assert.deepEqual(app.received.map((r) => r.path), ['/api/pair/challenge', '/api/auth/push']);
  });

  test('沒有自動提議：只續期不會碰橋接', async () => {
    const app = fakeDesktop();
    const fetch = withDesktop(app, {
      [`POST ${SUPA}/auth/v1/token?grant_type=refresh_token`]: json(200, { access_token: 'A2', refresh_token: 'R2', expires_in: 3600, user: USER }),
    });
    const auth = make(fetch, memoryStorage(paired(signedIn(NOW / 1000 + 60))));
    await auth.refreshIfNeeded();
    assert.equal(app.received.length, 0);
    assert.equal(typeof auth.adoptFromAccessToken, 'undefined', '橋接登入頁不再能替擴展登入');
  });

  test('App 正在等待確認 / 拒絕：清楚的錯誤', async () => {
    const pending = withDesktop(fakeDesktop({ pushStatus: 409 }), handoffRoute);
    assert.equal((await make(pending, memoryStorage(paired(signedIn()))).offerToDesktop()).error, 'desktop_confirmation_pending');
    const refused = withDesktop(fakeDesktop({ pushStatus: 400 }), handoffRoute);
    assert.equal((await make(refused, memoryStorage(paired(signedIn()))).offerToDesktop()).error, 'desktop_push_failed');
    assert.equal((await make(withDesktop(fakeDesktop()), memoryStorage(paired())).offerToDesktop()).error, 'not_signed_in');
  });

  test('從 App 登入擴展：已配對才取得交接 token，並換成自己的 session', async () => {
    const storage = memoryStorage(paired());
    const fetch = withDesktop(fakeDesktop({ loggedIn: true }), {
      [`POST ${SUPA}/auth/v1/verify`]: json(200, { access_token: 'EA', refresh_token: 'ER', expires_in: 3600, user: USER }),
    });
    assert.deepEqual(await make(fetch, storage).pullFromDesktop(), { ok: true, email: 'me@jyut.hk' });
    assert.equal(JSON.parse(storage.data[SESSION_KEY]).refresh_token, 'ER');
  });

  test('從 App 登入擴展：未配對 / 冒充者 / App 未登入 / 未執行', async () => {
    assert.equal((await make(withDesktop(fakeDesktop({ loggedIn: true })), memoryStorage()).pullFromDesktop()).error, 'desktop_not_paired');
    const squatter = fakeDesktop({ honest: false });
    const storage = memoryStorage(paired());
    assert.equal((await make(withDesktop(squatter), storage).pullFromDesktop()).error, 'desktop_untrusted');
    assert.equal(storage.data[SESSION_KEY], undefined, '冒充者給的 token 不會被兌換');
    assert.equal((await make(withDesktop(fakeDesktop()), memoryStorage(paired())).pullFromDesktop()).error, 'desktop_app_not_signed_in');
    assert.equal((await make(withDesktop(null), memoryStorage(paired())).pullFromDesktop()).error, 'desktop_app_not_running');
  });

  test('desktopStatus：帳號資訊只在通過驗證後取得', async () => {
    const unpairedStatus = await make(withDesktop(fakeDesktop({ loggedIn: true })), memoryStorage()).desktopStatus();
    assert.deepEqual(unpairedStatus, { ok: true, running: true, paired: false, outdated: false, appVersion: '1.0.0' });
    const ok = await make(withDesktop(fakeDesktop({ loggedIn: true })), memoryStorage(paired())).desktopStatus();
    assert.equal(ok.verified, true);
    assert.equal(ok.email, 'me@jyut.hk');
    const bad = await make(withDesktop(fakeDesktop({ honest: false })), memoryStorage(paired())).desktopStatus();
    assert.equal(bad.verified, false);
    assert.equal(bad.email, undefined);
    assert.deepEqual(await make(withDesktop(null), memoryStorage()).desktopStatus(), { ok: true, running: false, paired: false });
    assert.equal((await make(withDesktop(fakeDesktop({ bridgeApi: 2 })), memoryStorage(paired())).desktopStatus()).outdated, true);
  });

  test('解除配對：清除密鑰', async () => {
    const storage = memoryStorage(paired());
    await make(withDesktop(fakeDesktop()), storage).unpairDesktop();
    assert.equal(storage.data[PAIRING_KEY], undefined);
  });
});

test('登出：伺服器端撤銷（scope=local）並清除本機資料，配對保留', async () => {
  const storage = memoryStorage(paired(signedIn()));
  const fetch = fakeFetch({ [`POST ${SUPA}/auth/v1/logout?scope=local`]: json(204, {}) });
  await make(fetch, storage).logout();
  assert.equal(fetch.calls[0].opts.headers.Authorization, 'Bearer A1');
  for (const k of [SESSION_KEY, USER_KEY, DISPLAY_USER_KEY]) assert.equal(storage.data[k], undefined);
  assert.equal(storage.data[PAIRING_KEY], SECRET);
});
