/**
 * 生詞本以哪個字作為一個詞的鍵（`character`）。
 *
 * 伺服器上每個帳號每個字只有一列，App 一律存繁體詞頭。在簡體網頁上懸浮查到的是簡體寫法：
 * 照原樣存的話，App 之後會把那一列改名為繁體，兩邊就各有一個寫法。所以收藏時，
 * 如果查到的字正是詞典條目的簡體寫法，而條目有不同的繁體詞頭，就存繁體詞頭。
 * 其他情況（本來就是繁體、異體字、詞典沒有的詞）照原樣存。
 *
 * @param {string} word 網頁上的寫法
 * @param {{ traditional?: string, simplified?: string } | null | undefined} entry dictionary.json 的條目
 * @returns {string}
 */
export function wordbookCharacter(word, entry) {
  if (!word || !entry) return word;
  const traditional = typeof entry.traditional === 'string' ? entry.traditional.trim() : '';
  if (traditional && traditional !== word && entry.simplified === word) return traditional;
  return word;
}
