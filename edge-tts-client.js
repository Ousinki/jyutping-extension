/**
 * Edge 粵語語音請求（background、設定頁、生詞本、拼寫練習共用）。
 *
 * - 預設伺服器 jyut.hk/api/tts：GET，每次最多 200 字。Edge 合成約需 3 秒 + 每字 0.04 秒，
 *   伺服器 9 秒逾時，所以長文在標點處切成約 80 字一段，最多 3 段同時取得，再依序合併成一個音頻。
 *   語速（rate）由伺服器處理，不改變音高。
 * - 逾時：整個請求（所有分段）預設最多等 12 秒（與 App 相同），逾時即拋出錯誤，
 *   由呼叫端改用系統語音；呼叫端自己傳 signal 時以它為準，也可以用 timeoutMs 另加一個上限。
 * - 自訂伺服器：沿用 OpenAI 相容的 POST /v1/audio/speech（網址以 /api/tts 結尾的則視為 jyut.hk 同款 API）。
 *
 * 以普通 <script> 載入時掛在 globalThis.JyutEdgeTts；ES module（background、options）以 import 載入。
 */
(function (root) {
  const DEFAULT_URL = 'https://jyut.hk/api/tts';
  const VOICE = 'zh-HK-HiuMaanNeural';
  const MAX_CHARS = 200;
  const CHUNK_CHARS = 80;
  const PARALLEL = 3;
  const DEFAULT_TIMEOUT_MS = 12000;

  /** 把呼叫端的 signal 與逾時合成一個 signal；回傳 cancel() 用來清掉計時器 */
  function withTimeout(signal, timeoutMs) {
    if (!(timeoutMs > 0)) return { signal, cancel() {} };
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    const timer = setTimeout(() => {
      const err = new Error(`Edge TTS error: timed out after ${timeoutMs} ms`);
      err.name = 'TimeoutError';
      controller.abort(err);
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    return {
      signal: controller.signal,
      cancel() {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      },
    };
  }

  /** 網址是否為 jyut.hk 的 /api/tts（GET ?engine=&text=&rate=） */
  function isJyutApi(baseUrl) {
    try {
      return new URL(baseUrl).pathname.replace(/\/+$/, '').endsWith('/api/tts');
    } catch (e) {
      return false;
    }
  }

  /** 依字元（不是 UTF-16 單位）分段：優先在句末標點，其次在逗號等處，否則硬切 */
  function splitText(text, max = CHUNK_CHARS) {
    const chars = Array.from(String(text || '').trim());
    const out = [];
    let start = 0;
    while (chars.length - start > max) {
      let cut = -1;
      for (const marks of ['。！？；!?;\n', '，、,：: ']) {
        for (let i = start + max - 1; i > start; i--) {
          if (marks.includes(chars[i])) { cut = i + 1; break; }
        }
        if (cut !== -1) break;
      }
      if (cut === -1) cut = start + max;
      out.push(chars.slice(start, cut).join('').trim());
      start = cut;
    }
    out.push(chars.slice(start).join('').trim());
    return out.filter(Boolean);
  }

  /** 取得 MP3 音頻（Blob）；失敗時拋出錯誤，由呼叫端決定是否改用其他引擎 */
  async function fetchAudio({ text, baseUrl, rate = 1, jyutping, signal, timeoutMs, fetchImpl }) {
    // 沒有傳 signal 也沒有指定 timeoutMs 時用預設逾時：掛住的連線不會令朗讀永遠沒有結果
    const limit = timeoutMs === undefined ? (signal ? 0 : DEFAULT_TIMEOUT_MS) : Number(timeoutMs) || 0;
    const guard = withTimeout(signal, limit);
    try {
      return await requestAudio({ text, baseUrl, rate, jyutping, signal: guard.signal, fetchImpl });
    } catch (error) {
      // fetch 被中止時拋出的是 AbortError：換成真正的原因（逾時）方便呼叫端判斷與記錄
      const reason = guard.signal && guard.signal.aborted ? guard.signal.reason : null;
      throw reason instanceof Error ? reason : error;
    } finally {
      guard.cancel();
    }
  }

  async function requestAudio({ text, baseUrl, rate = 1, jyutping, signal, fetchImpl }) {
    const doFetch = fetchImpl || fetch;
    const url = String(baseUrl || DEFAULT_URL).trim().replace(/\/+$/, '');

    if (isJyutApi(url)) {
      const r = Math.min(2, Math.max(0.5, Math.round((Number(rate) || 1) * 10) / 10));
      const chunks = splitText(text);
      if (chunks.length === 0) throw new Error('Edge TTS error: empty text');
      const parts = new Array(chunks.length);
      let next = 0;
      const worker = async () => {
        while (next < chunks.length) {
          const i = next++;
          const q = new URLSearchParams({ engine: `edge-${VOICE}`, text: chunks[i], rate: String(r) });
          const res = await doFetch(`${url}?${q}`, { signal });
          if (!res.ok) throw new Error(`Edge TTS error: ${res.status}`);
          parts[i] = await res.arrayBuffer();
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, chunks.length) }, worker));
      return new Blob(parts, { type: 'audio/mpeg' });
    }

    const res = await doFetch(`${url}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: text, jyutping: jyutping || undefined, voice: VOICE, model: 'tts-1', speed: rate }),
      signal,
    });
    if (!res.ok) throw new Error(`Edge TTS error: ${res.status}`);
    return res.blob();
  }

  root.JyutEdgeTts = { DEFAULT_URL, VOICE, MAX_CHARS, CHUNK_CHARS, DEFAULT_TIMEOUT_MS, isJyutApi, splitText, fetchAudio };
})(globalThis);
