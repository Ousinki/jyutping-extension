/**
 * 雲端語音失敗後改用系統語音（Web Speech）的判斷。
 *
 * content script 向 background 發出雲端語音請求時記下 { sessionId, text }；background 取不到音頻
 * （逾時、離線、伺服器錯誤）會回傳 ttsFailed。只有仍然是「目前這一次朗讀」的失敗才改用系統語音：
 * 使用者已經點了另一個詞、或同一次失敗已經處理過，就不可以再出聲。
 */

/**
 * @param {{ sessionId?: number }} failure background 傳來的 ttsFailed 訊息
 * @param {{ sessionId: number, text: string } | null} pending 發出請求時記下的內容
 * @param {number} currentSessionId 目前的朗讀會話號
 * @returns {string} 要用系統語音讀出的文字；不應該出聲時為空字串
 */
export function resolveTtsFallbackText(failure, pending, currentSessionId) {
  if (!pending || !pending.text) return '';
  if (pending.sessionId !== currentSessionId) return '';
  const failedSession = failure && failure.sessionId;
  if (failedSession && failedSession !== pending.sessionId) return '';
  return pending.text;
}
