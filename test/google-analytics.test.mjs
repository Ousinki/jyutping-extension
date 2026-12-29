import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import GoogleAnalytics, { detectBrowserFromUA, sanitizeEventParams } from '../scripts/google-analytics.js';
import { installFakeChrome, settle } from './helpers/fake-chrome.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

function setupEnv({
  manifest = { version: '1.6.0' },
  local = {},
  sync = {},
  os = 'win',
  userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  brands = null,
} = {}) {
  const fetchCalls = [];
  const fake = installFakeChrome({ local, sync });
  const origGetManifest = fake.chrome.runtime.getManifest;
  const patchedRuntime = new Proxy(
    {
      ...fake.chrome.runtime,
      id: 'ext-test-id',
      getManifest: () => ({ ...origGetManifest(), ...manifest }),
      getPlatformInfo: async () => ({ os }),
      getURL: fake.chrome.runtime.getURL,
      onInstalled: fake.chrome.runtime.onInstalled,
      onStartup: fake.chrome.runtime.onStartup,
      onMessage: fake.chrome.runtime.onMessage,
      lastError: undefined,
    },
    { get: (t, p) => (p in t ? t[p] : fake.chrome.runtime[p]) }
  );
  globalThis.chrome = new Proxy(
    { runtime: patchedRuntime },
    { get: (t, p) => (p in t ? t[p] : fake.chrome[p]) }
  );
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent, userAgentData: brands ? { brands } : undefined },
    configurable: true,
  });
  const baseFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    if (u.startsWith('https://www.google-analytics.com/')) {
      fetchCalls.push({ url: u, options, body: options.body ? JSON.parse(options.body) : null });
      return { ok: true, status: 204, json: async () => ({}), text: async () => '' };
    }
    return baseFetch(url, options);
  };
  GoogleAnalytics._resetCacheForTests();
  return { ...fake, fetchCalls };
}

describe('GoogleAnalytics v1.6.0', () => {
  beforeEach(() => {
    GoogleAnalytics._resetCacheForTests();
  });

  test('detectBrowserFromUA distinguishes Edge, Chrome, Opera, Brave, Firefox, Safari', () => {
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'edge');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36'), 'chrome');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0'), 'opera');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 rv:132.0 Firefox/132.0'), 'firefox');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Chrome/131.0.0.0', [{ brand: 'Microsoft Edge' }]), 'edge');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Chrome/131.0.0.0', [{ brand: 'Brave' }]), 'brave');
    assert.equal(detectBrowserFromUA('Mozilla/5.0 Version/18.0 Safari/605.1.15'), 'safari');
  });

  test('unpacked build without update_url and without ga_debug makes 0 requests', async () => {
    const { fetchCalls } = setupEnv({ manifest: { version: '1.6.0' } });
    await GoogleAnalytics.fireEvent('tts_play', { engine: 'edgeTts', source: 'popup' });
    assert.equal(fetchCalls.length, 0);
  });

  test('ga_debug: true allows sending on unpacked build with debug_mode: 1', async () => {
    const { fetchCalls } = setupEnv({
      manifest: { version: '1.6.0' },
      local: { ga_debug: true, uiLang: 'yue' },
      os: 'mac',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36',
    });
    await GoogleAnalytics.fireEvent('full_page_ruby', { engine: 'jyutfont', trigger: 'shortcut' });
    assert.equal(fetchCalls.length, 1);
    const call = fetchCalls[0];
    assert.equal(call.options.headers, undefined, 'must omit Content-Type header to avoid CORS preflight');
    assert.ok(call.url.startsWith('https://www.google-analytics.com/mp/collect?'));
    const evt = call.body.events.find((e) => e.name === 'full_page_ruby');
    assert.ok(evt);
    assert.equal(evt.params.debug_mode, 1);
    assert.equal(evt.params.ext_version, '1.6.0');
    assert.equal(evt.params.ext_os, 'mac');
    assert.equal(evt.params.ext_browser, 'chrome');
    assert.equal(evt.params.ui_lang, 'yue');
  });

  test('analyticsEnabled: false suppresses all requests even on store build with ga_debug', async () => {
    const { fetchCalls } = setupEnv({
      manifest: { version: '1.6.0', update_url: 'https://clients2.google.com/service/update2/crx' },
      local: { ga_debug: true },
      sync: { analyticsEnabled: false },
    });
    await GoogleAnalytics.fireEvent('tts_play', { engine: 'edgeTts' });
    assert.equal(fetchCalls.length, 0);
  });

  test('store build (Chrome & Edge update_url) enriches common dimensions and emits session_start once per session', async () => {
    const { fetchCalls } = setupEnv({
      manifest: { version: '1.6.0', update_url: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx' },
      local: { uiLang: 'zh-CN' },
      os: 'win',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    });
    await GoogleAnalytics.fireEvent('tts_play', { engine: 'edgeTts', source: 'popup' });
    await GoogleAnalytics.fireEvent('translate', { type: 'telegram_batch', engine: 'bing' });
    assert.equal(fetchCalls.length, 2);

    assert.deepEqual(fetchCalls[0].body.events.map((e) => e.name), ['session_start', 'tts_play']);
    assert.deepEqual(fetchCalls[1].body.events.map((e) => e.name), ['translate']);

    const p1 = fetchCalls[0].body.events[1].params;
    assert.equal(p1.ext_version, '1.6.0');
    assert.equal(p1.ext_os, 'win');
    assert.equal(p1.ext_browser, 'edge');
    assert.equal(p1.ui_lang, 'zh-CN');
    assert.equal(fetchCalls[0].options.headers, undefined);
  });

  test('sanitizeEventParams drops sensitive settings, scrubs URLs/emails, truncates strings, and restricts page_location', async () => {
    for (const s of ['aiApiKey', 'aiBaseUrl', 'aiPrompt', 'azureTtsKey', 'edgeTtsUrl']) {
      assert.equal(sanitizeEventParams('change_setting', { setting: s, value: 'secret' }), null);
    }

    const cleaned = sanitizeEventParams('extension_error', {
      message: 'Failed fetching https://secret.example.com/path?a=1 for user@example.com ' + 'x'.repeat(120),
      apiKey: 'should-drop',
      page_location: '/wordbook.html',
      ok: true,
    });
    assert.ok(!('apiKey' in cleaned));
    assert.equal(cleaned.page_location, '/wordbook.html');
    assert.equal(cleaned.ok, 'true');
    assert.ok(cleaned.message.includes('[url]'));
    assert.ok(cleaned.message.includes('[email]'));
    assert.ok(!cleaned.message.includes('secret.example.com'));
    assert.ok(!cleaned.message.includes('user@example.com'));
    assert.ok(cleaned.message.length <= 80);

    const badLoc = sanitizeEventParams('page_view', {
      page_title: 'Test',
      page_location: 'https://example.com/private',
    });
    assert.ok(!('page_location' in badLoc));
  });

  test('background.js trackEvent relay accepts allowlisted internal events and rejects external or unknown events', async () => {
    const { fetchCalls, fire } = setupEnv({
      manifest: { version: '1.6.0', update_url: 'https://clients2.google.com/service/update2/crx' },
      local: { ga_lastActiveDate: new Date().toISOString().slice(0, 10) },
      os: 'win',
    });

    await import(`../background.js?gaTest=${Date.now()}`);

    const responses = [];
    await fire('runtime.onMessage', { action: 'trackEvent', name: 'whats_new_cta', params: { target: 'ios_hero' } }, { id: 'ext-test-id' }, (r) => responses.push(r));
    await fire('runtime.onMessage', { action: 'trackEvent', name: 'arbitrary_event', params: {} }, { id: 'ext-test-id' }, (r) => responses.push(r));
    await fire('runtime.onMessage', { action: 'trackEvent', name: 'whats_new_cta', params: { target: 'ios_hero' } }, { id: 'evil-ext-id' }, (r) => responses.push(r));
    await settle(25);

    assert.deepEqual(responses, [{ ok: true }, { ok: false }, { ok: false }]);
    assert.equal(fetchCalls.length, 1);
    const evt = fetchCalls[0].body.events.find((e) => e.name === 'whats_new_cta');
    assert.ok(evt);
    assert.equal(evt.params.target, 'ios_hero');
  });

  test('options.html, all 6 locales, and privacy-policy.html reflect analytics opt-out', () => {
    const optionsHtml = read('options.html');
    assert.match(optionsHtml, /id="analyticsEnabled"/);
    assert.match(optionsHtml, /data-i18n="optAnalyticsTitle"/);
    assert.match(optionsHtml, /data-i18n="optAnalyticsDesc"/);

    for (const file of [
      '_locales/zh_TW/messages.json',
      '_locales/zh_CN/messages.json',
      '_locales/en/messages.json',
      '_locales/ja/messages.json',
      '_locales/ko/messages.json',
      'locales/yue/messages.json',
    ]) {
      const msg = JSON.parse(read(file));
      assert.ok(msg.optAnalyticsTitle?.message, `${file} missing optAnalyticsTitle`);
      assert.ok(msg.optAnalyticsDesc?.message, `${file} missing optAnalyticsDesc`);
    }

    const privacyHtml = read('privacy-policy.html');
    assert.doesNotMatch(privacyHtml, /<script(?![^>]*\bsrc=)[^>]*>/);
    assert.match(privacyHtml, /2026年12月29日/);
    assert.match(privacyHtml, /December 29, 2026/);
    assert.match(privacyHtml, /匿名使用統計/);
    assert.match(privacyHtml, /Anonymous Usage Statistics/);
  });
});
