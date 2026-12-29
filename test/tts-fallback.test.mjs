// npm test
// 雲端語音失敗（background 的 ttsFailed）後是否改用系統語音。
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolveTtsFallbackText } from '../src/content/tts-fallback.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('TTS 失敗後備', () => {
  test('目前這一次朗讀失敗：用系統語音讀同一段文字', () => {
    assert.equal(resolveTtsFallbackText({ sessionId: 7 }, { sessionId: 7, text: '落雨' }, 7), '落雨');
    // 舊版 background 不帶 sessionId：以發出請求時記下的為準
    assert.equal(resolveTtsFallbackText({}, { sessionId: 7, text: '落雨' }, 7), '落雨');
  });

  test('已被新一次朗讀取代、或不是這個分頁發出的請求：不出聲', () => {
    assert.equal(resolveTtsFallbackText({ sessionId: 7 }, { sessionId: 7, text: '落雨' }, 8), '');
    assert.equal(resolveTtsFallbackText({ sessionId: 6 }, { sessionId: 7, text: '落雨' }, 7), '');
    assert.equal(resolveTtsFallbackText({ sessionId: 7 }, null, 7), '', '其他 frame 沒有待處理的請求');
    assert.equal(resolveTtsFallbackText({ sessionId: 7 }, { sessionId: 7, text: '' }, 7), '');
  });

  test('background 的三個雲端語音處理都會回報失敗，content script 會處理', () => {
    const background = read('background.js');
    for (const engine of ['edgeTts', 'googleTts', 'azureTts']) {
      assert.match(background, new RegExp(`notifyTtsFailed\\(tabId, '${engine}', sessionId, error\\)`), engine);
    }
    assert.match(background, /action: 'ttsFailed'/);
    assert.match(background, /timeoutMs: globalThis\.JyutEdgeTts\.DEFAULT_TIMEOUT_MS/);
    const content = read('src/content/index.js');
    assert.match(content, /request\.action === 'ttsFailed'/);
    assert.match(content, /resolveTtsFallbackText\(request, pendingTtsFallback, currentAudioSessionId\)/);
  });
});
