// 對本地 Supabase（含 supabase functions serve）的端對端測試，預設略過：
//   IT_SUPABASE_URL=http://127.0.0.1:54321 IT_SUPABASE_ANON_KEY=<anon key> node --test test/auth-session.integration.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthSession, SESSION_KEY } from '../auth-session.js';

const URL_ = process.env.IT_SUPABASE_URL;
const KEY = process.env.IT_SUPABASE_ANON_KEY;

function memoryStorage() {
  const data = {};
  return {
    data,
    get: async (keys) => Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])),
    set: async (items) => Object.assign(data, items),
    remove: async (keys) => keys.forEach((k) => delete data[k]),
  };
}

const post = (path, body, bearer) =>
  fetch(`${URL_}${path}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
  });

test('擴展 session：續期、網站交接、桌面登入頁交接、伺服器端登出', { skip: !URL_ && '未提供 IT_SUPABASE_URL' }, async () => {
  const make = () => createAuthSession({ fetch, storage: memoryStorage(), supabaseUrl: URL_, anonKey: KEY, bridgeUrl: 'http://127.0.0.1:1' });

  // 網站（已登入）用 session-handoff 交接給擴展
  const website = await (await post('/auth/v1/token?grant_type=password', { email: 'user@local.test', password: 'password123' })).json();
  const handoff = await (await post('/functions/v1/session-handoff', { target: 'extension' }, website.access_token)).json();
  const ext = make();
  const res = await ext.handleExternalMessage({ type: 'JYUT_HANDOFF', token_hash: handoff.token_hash }, { origin: 'https://jyut.hk' });
  assert.deepEqual(res, { ok: true, email: 'user@local.test' });
  const extSession = await ext.readSession();
  assert.notEqual(extSession.refresh_token, website.refresh_token, '擴展有自己的 session');

  // 強制續期
  const refreshed = await ext.refreshIfNeeded({ force: true });
  assert.notEqual(refreshed.refresh_token, extSession.refresh_token);
  assert.equal((await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: website.refresh_token })).status, 200, '網站的 session 不受影響');

  // 桌面登入頁剛建立的 session → 擴展另行交接出自己的
  const page = await (await post('/auth/v1/token?grant_type=password', { email: 'user@local.test', password: 'password123' })).json();
  const ext2 = make();
  await ext2.adoptFromAccessToken(page.access_token);
  assert.notEqual((await ext2.readSession()).refresh_token, page.refresh_token);

  // 給桌面 App 的交接 token
  assert.match(await ext.createHandoffToken('desktop'), /^[0-9a-f]{40,}$/);

  // 登出：伺服器端撤銷
  const before = (await ext.readSession()).refresh_token;
  await ext.logout();
  assert.equal(await ext.readSession(), null);
  assert.notEqual((await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: before })).status, 200, '已撤銷');
});
