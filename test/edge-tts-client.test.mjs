// npm test
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import '../edge-tts-client.js';

const { DEFAULT_URL, isJyutApi, splitText, fetchAudio } = globalThis.JyutEdgeTts;

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    return handler(url, opts);
  };
  fn.calls = calls;
  return fn;
}
const mp3 = (bytes) => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(bytes).buffer, blob: async () => new Blob([new Uint8Array(bytes)]) });

describe('Edge TTS client', () => {
  test('預設伺服器是 jyut.hk（HTTPS）', () => {
    assert.equal(DEFAULT_URL, 'https://jyut.hk/api/tts');
    assert.equal(isJyutApi(DEFAULT_URL), true);
    assert.equal(isJyutApi('http://localhost:3000/api/tts/'), true);
    assert.equal(isJyutApi('http://localhost:5050'), false);
    assert.equal(isJyutApi('not a url'), false);
  });

  test('長文在標點處分段（預設每段最多 80 字，以字元計）', () => {
    const sentence = '呢句係測試用嘅句子。'; // 10 字
    const parts = splitText(sentence.repeat(20)); // 200 字
    assert.deepEqual(parts.map((p) => Array.from(p).length), [80, 80, 40]);
    assert.ok(parts.every((p) => p.endsWith('。')));
    assert.deepEqual(splitText('短句'), ['短句']);
    const noPunct = splitText('字'.repeat(200));
    assert.deepEqual(noPunct.map((p) => p.length), [80, 80, 40]);
    const emoji = splitText('😀'.repeat(81));
    assert.deepEqual(emoji.map((p) => Array.from(p).length), [80, 1], 'emoji 不會被切開');
  });

  test('先找句末標點，找不到才用逗號', () => {
    assert.deepEqual(splitText('甲乙。丙，丁戊己', 6), ['甲乙。', '丙，丁戊己']);
    assert.deepEqual(splitText('甲乙丙，丁戊己庚', 6), ['甲乙丙，', '丁戊己庚']);
  });

  test('jyut.hk：GET，帶聲音與語速，長文分段取得後依原本順序合併', async () => {
    // 第一段故意最慢回應，確認合併順序不受完成先後影響
    const fetch = fakeFetch(async (url) => {
      const text = new URL(url).searchParams.get('text');
      const index = text.startsWith('甲') ? 0 : text.startsWith('乙') ? 1 : 2;
      await new Promise((r) => setTimeout(r, index === 0 ? 30 : 0));
      return mp3([index]);
    });
    const text = ['甲', '乙', '丙'].map((c) => c + '。'.repeat(79)).join('');
    const blob = await fetchAudio({ text, rate: 0.94, fetchImpl: fetch });
    assert.equal(fetch.calls.length, 3);
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0, 1, 2]);
    for (const { url, opts } of fetch.calls) {
      const u = new URL(url);
      assert.equal(u.origin + u.pathname, DEFAULT_URL);
      assert.equal(u.searchParams.get('engine'), 'edge-zh-HK-HiuMaanNeural');
      assert.equal(u.searchParams.get('rate'), '0.9');
      assert.ok(Array.from(u.searchParams.get('text')).length <= 200);
      assert.equal(opts.method, undefined);
    }
    assert.equal(blob.type, 'audio/mpeg');
  });

  test('語速超出範圍時夾在 0.5–2', async () => {
    const fetch = fakeFetch(() => mp3([1]));
    await fetchAudio({ text: '你好', rate: 5, fetchImpl: fetch });
    await fetchAudio({ text: '你好', rate: 0.1, fetchImpl: fetch });
    assert.deepEqual(fetch.calls.map((c) => new URL(c.url).searchParams.get('rate')), ['2', '0.5']);
  });

  test('伺服器錯誤時拋出，讓呼叫端改用其他引擎', async () => {
    const fetch = fakeFetch(() => ({ ok: false, status: 429 }));
    await assert.rejects(fetchAudio({ text: '你好', fetchImpl: fetch }), /429/);
  });

  test('自訂伺服器沿用 OpenAI 相容的 POST /v1/audio/speech', async () => {
    const fetch = fakeFetch(() => mp3([1, 2, 3]));
    const blob = await fetchAudio({ text: '你好', baseUrl: 'http://localhost:5050/', rate: 1.2, jyutping: 'nei5 hou2', fetchImpl: fetch });
    assert.equal(fetch.calls[0].url, 'http://localhost:5050/v1/audio/speech');
    assert.equal(fetch.calls[0].opts.method, 'POST');
    assert.deepEqual(JSON.parse(fetch.calls[0].opts.body), { input: '你好', jyutping: 'nei5 hou2', voice: 'zh-HK-HiuMaanNeural', model: 'tts-1', speed: 1.2 });
    assert.equal(blob.size, 3);
  });
});
