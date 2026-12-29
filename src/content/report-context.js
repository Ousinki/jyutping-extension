/**
 * 反饋報告上下文句子提取（純函數，無 DOM 依賴，便於單元測試）。
 *
 * 目標：當段落包含多個句子（如維基百科長段）或同一詞在段內重複出現時，
 * 依游標命中的字符偏移精確提取「包含該目標詞的那一句」，並在兩行預覽中始終露出目標詞，
 * 避免誤截段落第一句而完全看不到報錯詞語。
 */

const SENTENCE_END_CHARS = new Set(['。', '！', '？', '!', '?', '；', ';', '\n', '\r']);

function isSentenceBoundary(text, idx) {
  const ch = text[idx];
  if (!ch) return true;
  if (SENTENCE_END_CHARS.has(ch)) return true;
  // 英文句號：後接空白或結尾（避免把 42.8 億 的小數點當句號）
  if (ch === '.') {
    const prev = text[idx - 1] || '';
    const next = text[idx + 1] || '';
    if (/\d/.test(prev) && /\d/.test(next)) return false;
    return !next || /\s/.test(next);
  }
  return false;
}

/**
 * @param {string} fullText 所在塊級元素的完整文字
 * @param {string} word 當前報錯詞語
 * @param {number} [charOffsetHint=-1] 目標詞在 fullText 中的近似字符偏移
 * @returns {{ fullSentence: string, previewParts: { before: string, match: string, after: string } | null }}
 */
export function extractReportSentence(fullText, word, charOffsetHint = -1) {
  const raw = typeof fullText === 'string' ? fullText : '';
  if (!raw.trim()) return { fullSentence: '', previewParts: null };

  const target = typeof word === 'string' ? word.trim() : '';
  if (!target) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    const clipped = clean.length > 90 ? clean.slice(0, 88) + '…' : clean;
    return {
      fullSentence: clean.slice(0, 300),
      previewParts: { before: clipped, match: '', after: '' },
    };
  }

  // 在原文中找出最接近 charOffsetHint 的目標詞出現位置
  let matchIdx = -1;
  if (charOffsetHint >= 0) {
    let bestDist = Infinity;
    let pos = raw.indexOf(target);
    while (pos !== -1) {
      const dist = Math.abs(pos - charOffsetHint);
      if (dist < bestDist) {
        bestDist = dist;
        matchIdx = pos;
      }
      pos = raw.indexOf(target, pos + 1);
    }
  } else {
    matchIdx = raw.indexOf(target);
  }

  if (matchIdx === -1) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    const clipped = clean.length > 90 ? clean.slice(0, 88) + '…' : clean;
    return {
      fullSentence: clean.slice(0, 300),
      previewParts: { before: clipped, match: '', after: '' },
    };
  }

  // 向左找句首（越過上一句的句末標點）
  let sentStart = matchIdx;
  while (sentStart > 0 && !isSentenceBoundary(raw, sentStart - 1)) {
    sentStart--;
  }

  // 向右找句尾（包含本句結尾標點，不含換行）
  let sentEnd = matchIdx + target.length;
  while (sentEnd < raw.length && !isSentenceBoundary(raw, sentEnd)) {
    sentEnd++;
  }
  if (sentEnd < raw.length && raw[sentEnd] !== '\n' && raw[sentEnd] !== '\r') {
    sentEnd++;
  }

  const rawBefore = raw.slice(sentStart, matchIdx).replace(/\s+/g, ' ').trimStart();
  const rawAfter = raw.slice(matchIdx + target.length, sentEnd).replace(/\s+/g, ' ').trimEnd();
  const fullSentence = `${rawBefore}${target}${rawAfter}`.trim();

  const beforeChars = Array.from(rawBefore);
  const afterChars = Array.from(rawAfter);
  const before = beforeChars.length > 34
    ? '…' + beforeChars.slice(-26).join('')
    : rawBefore;
  const after = afterChars.length > 56
    ? afterChars.slice(0, 52).join('') + '…'
    : rawAfter;

  return {
    fullSentence: fullSentence.length > 320 ? fullSentence.slice(0, 320) + '…' : fullSentence,
    previewParts: {
      before,
      match: target,
      after,
    },
  };
}
