/**
 * Edge 粵語語音請求（background、設定頁、生詞本、拼寫練習共用）。
 *
 * - 預設伺服器 jyut.hk/api/tts：GET，每次最多 200 字。Edge 合成約需 3 秒 + 每字 0.04 秒，
 *   伺服器 9 秒逾時，所以長文在標點處切成約 80 字一段，最多 3 段同時取得，再依序合併成一個音頻。
 *   語速（rate）由伺服器處理，不改變音高。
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
  async function fetchAudio({ text, baseUrl, rate = 1, jyutping, signal, fetchImpl }) {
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

  root.JyutEdgeTts = { DEFAULT_URL, VOICE, MAX_CHARS, CHUNK_CHARS, isJyutApi, splitText, fetchAudio };
})(globalThis);
