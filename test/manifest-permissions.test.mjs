// node --test test/manifest-permissions.test.mjs
// R15：manifest.json 的主機權限只列實際用到的來源。
// 新增網絡端點時，先確認它是否真的需要主機權限（有 CORS 標頭的 API 不需要），再更新這裡的清單。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { LOCAL_SERVER_ORIGINS, localServerOriginPattern, requestLocalServerAccess } from '../local-server-permission.js';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const hosts = manifest.host_permissions;
const optionalHosts = manifest.optional_host_permissions;

// 預設授予的來源，以及用到它的地方
const EXPECTED_HOSTS = [
  'https://www.bing.com/*', // background.js：Bing 翻譯（/translator 取 token、/ttranslatev3）
  'https://cn.bing.com/*', // 中國大陸用戶的 www.bing.com 會轉址到 cn.bing.com
  'https://translate.google.com/*', // Google 語音 translate_tts（沒有 CORS 標頭）
  'https://clients5.google.com/*', // background.js：Google 詞典翻譯後備
  'https://*.jyut.hk/*', // 官網子網域
  'https://jyut.hk/*', // 反饋、預設 Edge 語音（/api/tts）
  'http://127.0.0.1:18989/*', // 桌面 App 本機橋接（auth-session.js）
  'https://gbgwypgyucttshxobyau.supabase.co/*', // 登入與生詞本同步
];

describe('manifest.json 主機權限', () => {
  test('host_permissions 與已審核清單完全一致', () => {
    assert.deepEqual([...hosts].sort(), [...EXPECTED_HOSTS].sort());
  });

  test('沒有 <all_urls>、萬用 scheme 或萬用主機', () => {
    for (const p of [...hosts, ...optionalHosts]) {
      assert.notEqual(p, '<all_urls>');
      assert.doesNotMatch(p, /^\*:\/\//, `${p}：不可用 *:// 萬用 scheme`);
      assert.doesNotMatch(p, /^[a-z]+:\/\/\*\//, `${p}：不可用萬用主機`);
      assert.match(p, /^https?:\/\/[^/]+\/\*$/, p);
    }
  });

  test('http:// 只限本機，預設只有桌面 App 橋接的連接埠', () => {
    const http = hosts.filter((p) => p.startsWith('http://'));
    assert.deepEqual(http, ['http://127.0.0.1:18989/*']);
    for (const p of optionalHosts.filter((x) => x.startsWith('http://'))) {
      assert.match(p, /^http:\/\/(localhost|127\.0\.0\.1)\/\*$/, p);
    }
  });

  test('子網域萬用字元只用於自家網域', () => {
    for (const p of [...hosts, ...optionalHosts]) {
      if (p.includes('*.')) assert.match(p, /^https:\/\/\*\.jyut\.hk\/\*$/, p);
    }
  });

  test('每個預設來源都確實有程式碼用到', () => {
    const background = read('background.js');
    assert.match(background, /https:\/\/www\.bing\.com\/translator/);
    assert.match(background, /https:\/\/translate\.google\.com\/translate_tts/);
    assert.match(background, /https:\/\/clients5\.google\.com\/translate_a/);
    assert.match(background, /https:\/\/jyut\.hk\/api\/feedback/);
    assert.match(background, /bridgeUrl: 'http:\/\/127\.0\.0\.1:18989'/);
    assert.match(background, /https:\/\/gbgwypgyucttshxobyau\.supabase\.co/);
  });

  test('桌面 App 橋接內容腳本只注入本機橋接頁', () => {
    const bridge = manifest.content_scripts.find((c) => c.js.includes('auth-bridge-content.js'));
    assert.deepEqual(bridge.matches, ['http://127.0.0.1:18989/auth/*']);
  });
});

describe('本機伺服器權限（選用）', () => {
  test('optional_host_permissions 與 LOCAL_SERVER_ORIGINS 一致，且不在預設權限內', () => {
    assert.deepEqual(optionalHosts, [...LOCAL_SERVER_ORIGINS]);
    for (const p of LOCAL_SERVER_ORIGINS) assert.ok(!hosts.includes(p));
  });

  test('localServerOriginPattern 只認 localhost / 127.0.0.1 的 http', () => {
    assert.equal(localServerOriginPattern('http://localhost:11434/v1'), 'http://localhost/*');
    assert.equal(localServerOriginPattern(' http://LOCALHOST:5050 '), 'http://localhost/*');
    assert.equal(localServerOriginPattern('http://127.0.0.1:1234/v1'), 'http://127.0.0.1/*');
    for (const url of [null, undefined, '', 'not a url', 'https://localhost:8443/v1', 'https://api.openai.com/v1', 'http://192.168.1.10:11434/v1', 'http://localhost.evil.example/v1', 'http://evil.example/?http://localhost/', 'http://127.0.0.1.evil.example/', 'file:///etc/hosts']) {
      assert.equal(localServerOriginPattern(url), null, String(url));
    }
  });

  test('requestLocalServerAccess：非本機網址不請求；本機網址只請求對應來源；拒絕或出錯都回傳 false', async () => {
    const calls = [];
    const api = (result) => ({ request: (arg) => { calls.push(arg); return result(); } });

    assert.equal(await requestLocalServerAccess('https://api.openai.com/v1', api(() => Promise.resolve(true))), true);
    assert.equal(calls.length, 0);

    assert.equal(await requestLocalServerAccess('http://localhost:11434/v1', api(() => Promise.resolve(true))), true);
    assert.deepEqual(calls, [{ origins: ['http://localhost/*'] }]);

    assert.equal(await requestLocalServerAccess('http://127.0.0.1:5050', api(() => Promise.resolve(false))), false);
    assert.equal(await requestLocalServerAccess('http://localhost:1', api(() => Promise.reject(new Error('no gesture')))), false);
    assert.equal(await requestLocalServerAccess('http://localhost:1', api(() => { throw new Error('sync'); })), false);
    assert.equal(await requestLocalServerAccess('http://localhost:1', null), false);
  });

  test('設定頁在儲存 / 測試本機地址時請求權限，並列入打包清單', () => {
    const options = read('options.js');
    assert.match(options, /import \{ requestLocalServerAccess \} from '\.\/local-server-permission\.js';/);
    assert.equal(options.split('requestLocalServerAccess(').length - 1, 4);
    assert.match(read('scripts/package.sh'), /^ {4}local-server-permission\.js \\$/m);
  });

  test('隱私政策的權限表與 manifest 一致', () => {
    const policy = read('privacy-policy.html');
    assert.match(policy, /127\.0\.0\.1:18989/);
    assert.doesNotMatch(policy, /<td>bing\.com[、,] ?google\.com<\/td>/);
    assert.match(policy, /requested only when you enter a local address/);
  });
});
