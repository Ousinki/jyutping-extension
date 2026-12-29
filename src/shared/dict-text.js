// 詞典文字的顯示與清理（彈窗、生詞本、拼寫練習、匯出與同步共用）。
//
// dictionary.json 的釋義是純文字，只有一種標記是建置時加的：
//   <span class="see-also-link" data-word="詞">詞</span>     可以點擊的相關詞
// 其餘出現的 < > &（例如 唔使本 的「<action>-happy」）都是文字本身，必須轉義後才可以放進 innerHTML，
// 否則瀏覽器會把它當成標籤吃掉。
//
// 舊式平鋪的 english[] 以 "[粵] " 開頭標示粵語釋義；這個記號與 see-also 標記都只屬於詞典內部，
// 不可以流到生詞本的儲存、匯出（CSV / Markdown / TXT）、雲端同步或 AI 提示裡。
//
// 本模組不依賴 DOM 與 chrome.*：content script、擴展頁面（經 zh-translations.js 的全域
// JyutZhTranslations）與 node 測試共用。

export const YUE_MARKER = '[粵]';

const SEE_ALSO = /<span class="see-also-link" data-word="([^"<>]*)">([^<]*)<\/span>/g;

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 釋義 → 可以放進 innerHTML 的 HTML：只保留 see-also 連結，其餘全部轉義 */
export function dictHtml(text) {
  const source = String(text == null ? '' : text);
  let out = '';
  let last = 0;
  for (const m of source.matchAll(SEE_ALSO)) {
    out += escapeHtml(source.slice(last, m.index));
    out += `<span class="see-also-link" data-word="${escapeHtml(m[1])}">${escapeHtml(m[2])}</span>`;
    last = m.index + m[0].length;
  }
  return out + escapeHtml(source.slice(last));
}

/** 釋義 → 純文字：see-also 連結只留文字，其餘原樣（「<action>-happy」是文字，不刪） */
export function plainDictText(text) {
  return String(text == null ? '' : text).replace(SEE_ALSO, '$2');
}

/** "[粵] 釋義" → { yue: true, text: "釋義" }；沒有記號 → { yue: false, text } */
export function splitYueMarker(line) {
  const text = String(line == null ? '' : line);
  const trimmed = text.trimStart();
  return trimmed.startsWith(YUE_MARKER)
    ? { yue: true, text: trimmed.slice(YUE_MARKER.length).trim() }
    : { yue: false, text };
}

/** 一行釋義 → 可以儲存、匯出、同步的純文字：去掉 see-also 標記與 "[粵] " 記號 */
export function cleanGloss(line) {
  return splitYueMarker(plainDictText(line)).text.trim();
}

/** english[] → 乾淨的清單（空行不要；相鄰重複的不要） */
export function cleanGlossList(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : (list == null || list === '' ? [] : [list])) {
    const line = cleanGloss(typeof raw === 'string' ? raw : '');
    if (line && out[out.length - 1] !== line) out.push(line);
  }
  return out;
}

/**
 * 義項的規範形狀。資料若仍把粵語釋義放在 eng（"[粵] …"），在這裡歸位；
 * 只有普通話釋義的義項（《開放粵語詞典》，zh: true）保留在 eng 並帶 zh 標記。
 * @returns {{ yue: string, eng: string, zh: boolean, egs: Array }}
 */
export function normalizeDef(def) {
  const d = def || {};
  let yue = typeof d.yue === 'string' ? d.yue.trim() : '';
  let eng = typeof d.eng === 'string' ? d.eng.trim() : '';
  if (!yue && eng) {
    const split = splitYueMarker(eng);
    if (split.yue) {
      yue = split.text;
      eng = '';
    }
  }
  return { ...d, yue, eng, zh: !!d.zh && !!eng, egs: Array.isArray(d.egs) ? d.egs : [] };
}

/** 這個義項有沒有任何釋義文字 */
export const hasDefText = (def) => {
  const d = normalizeDef(def);
  return !!(d.yue || d.eng);
};

/** 詞條的義項（entries[i]）全部沒有釋義：只有字頭與讀音，介面顯示「暫無釋義」 */
export function isDefinitionless(entryObj) {
  const defs = entryObj && Array.isArray(entryObj.defs) ? entryObj.defs : [];
  return !defs.some(hasDefText);
}

/** CSV 的一格：包在雙引號裡，內文的雙引號寫兩次；換行改成空格 */
export function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
}

/** Markdown 表格的一格：| 要轉義，換行改成空格 */
export function markdownCell(value) {
  return String(value == null ? '' : value).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/** 以 Tab 分隔的純文字的一格 */
export function tsvCell(value) {
  return String(value == null ? '' : value).replace(/[\t\r\n]+/g, ' ');
}

/** 生詞本匯出用的釋義欄：乾淨的各行以 "; " 相接 */
export function exportGloss(english) {
  return cleanGlossList(english).join('; ');
}

const NO_DEFINITION = {
  'zh-HK': '暫無釋義，可查讀音',
  'zh-TW': '暫無釋義，可查讀音',
  yue: '暫時未有解釋，可以查讀音',
  'zh-CN': '暂无释义，可查读音',
  en: 'No definition yet. Pronunciation only.',
  ja: '語釈はまだありません。発音のみ。',
  ko: '아직 뜻풀이가 없습니다. 발음만 제공됩니다.',
};

const MACHINE_TRANSLATE = {
  'zh-HK': { prompt: '詞典未收錄此詞。', action: '機器翻譯', busy: '翻譯中…', failed: '翻譯失敗，請再試' },
  'zh-TW': { prompt: '詞典未收錄此詞。', action: '機器翻譯', busy: '翻譯中…', failed: '翻譯失敗，請再試' },
  yue: { prompt: '詞典未收呢個詞。', action: '機器翻譯', busy: '翻譯緊…', failed: '翻譯唔到，再試下' },
  'zh-CN': { prompt: '词典未收录此词。', action: '机器翻译', busy: '翻译中…', failed: '翻译失败，请再试' },
  en: { prompt: 'Not in the dictionary.', action: 'Translate', busy: 'Translating…', failed: 'Translation failed. Try again.' },
  ja: { prompt: '辞書に未収録の語です。', action: '機械翻訳', busy: '翻訳中…', failed: '翻訳に失敗しました。もう一度お試しください' },
  ko: { prompt: '사전에 없는 단어입니다.', action: '기계 번역', busy: '번역 중…', failed: '번역에 실패했습니다. 다시 시도하세요' },
};

/**
 * 詞典未收錄的詞（翡翠歌詞的自然詞組）：提示文字與「機器翻譯」按鈕的字。
 * 翻譯要把詞語送到外部服務，所以只在使用者點擊按鈕時才請求，懸停不會送出任何資料。
 */
export function machineTranslateText(uiLang) {
  return MACHINE_TRANSLATE[uiLang] || MACHINE_TRANSLATE['zh-HK'];
}

/** 沒有釋義的詞條顯示的一行字（與 app 的 EntryNoDefinition 相同） */
export function noDefinitionText(uiLang) {
  return NO_DEFINITION[uiLang] || NO_DEFINITION['zh-HK'];
}
