/**
 * to-jyutping 詞表的輕量讀取器（翡翠歌詞頁按需載入）。
 *
 * 移植自 to-jyutping 3.1.1 的 src/Trie.ts 與 src/utils.ts 中的 decodeJyutping：
 *   Copyright (c) 2024 Cantonese Computational Linguistics Infrastructure Development Workgroup
 *   BSD 2-Clause License，全文見 vendor/to-jyutping/LICENSE。
 * 詞表（vendor/to-jyutping/trie.txt）由 scripts/vendor-to-jyutping.js 從套件取出，
 * 數據來自 rime-cantonese（CC BY 4.0），見 DATA_LICENSE.md。
 *
 * 與原套件的分別：
 *   * 不在 import 時建樹，由 createToJyutpingLexicon(text) 在需要時建立；
 *   * 另外提供 has(word) / readings(word)，讓歌詞分詞可以知道某個詞是否在粵語詞表裡。
 * get(s) 的結果與原套件 getJyutpingList(s) 相同（逐字讀音，前向最長匹配）。
 */

const ONSET = ['', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'ng', 'gw', 'kw', 'w', 'h', 'z', 'c', 's', 'j'];
const NUCLEUS = ['aa', 'a', 'e', 'i', 'o', 'u'];
const RHYME = ['oe', 'oen', 'oeng', 'oet', 'oek', 'eoi', 'eon', 'eot', 'yu', 'yun', 'yut', 'm', 'ng'];
const CODA = ['', 'i', 'u', 'm', 'n', 'ng', 'p', 't', 'k'];

export function decodeJyutping(id) {
  const final = Math.floor((id % 402) / 6);
  return (
    ONSET[Math.floor(id / 402)] +
    (final >= 54 ? RHYME[final - 54] : NUCLEUS[Math.floor(final / 9)] + CODA[final % 9]) +
    ((id % 6) + 1)
  );
}

function parseTrie(data) {
  const root = new Map();
  const s = Array.from(data);
  const nodes = [root];
  const depths = [0];
  for (let i = 1; nodes.length && i < s.length;) {
    let p = nodes[nodes.length - 1];
    let d = depths[depths.length - 1];
    while (i < s.length && s[i].codePointAt(0) >= 256) {
      const u = new Map();
      p.set(s[i++], u);
      p = u;
      d++;
    }
    const values = [];
    while (i < s.length && s[i].codePointAt(0) < 123) {
      const w = [];
      for (let c = 0; c < d;) {
        w.push(decodeJyutping((s[i++].charCodeAt(0) - 33) * 90 + (s[i++].charCodeAt(0) - 33)));
        if (s[i] === '~') i++;
        else c++;
      }
      values.push(w.join(' '));
    }
    if (values.length) p.v = values;
    if (s[i] === '{') {
      i++;
      nodes.push(p);
      depths.push(d);
    } else if (s[i] === '}') {
      i++;
      nodes.pop();
      depths.pop();
    }
  }
  return root;
}

/** 建立詞表；text 為 vendor/to-jyutping/trie.txt 的內容 */
export function createToJyutpingLexicon(text) {
  const root = parseTrie(String(text || ''));

  const nodeOf = (word) => {
    let t = root;
    for (const ch of Array.from(String(word || ''))) {
      t = t.get(ch);
      if (!t) return null;
    }
    return t === root ? null : t;
  };

  return {
    /** 逐字讀音（前向最長匹配），與 to-jyutping 的 getJyutpingList 相同：[[字, 讀音|null], …] */
    get(s) {
      const r = [];
      for (let a = Array.from(String(s || '')), i = 0; i < a.length;) {
        let t = root;
        let c = '';
        let k = i;
        for (let j = i; j < a.length; j++) {
          const u = t.get(a[j]);
          if (!u) break;
          t = u;
          if (u.v) {
            c = u.v[0];
            k = j;
          }
        }
        if (k === i) r.push([a[i++], c || null]);
        else for (const d = c.split(' '), n = i; i <= k; i++) r.push([a[i], d[i - n]]);
      }
      return r;
    },
    /**
     * 逐字讀音並標記是否命中多字上下文詞組：[{ char, reading, isPhrase }, …]。
     * 全網注音時僅在 isPhrase === true 時採納 to-jyutping 的語境消歧，避免單字書面預設音蓋過粵典口語高頻音。
     */
    getWithPhraseFlags(s) {
      const r = [];
      for (let a = Array.from(String(s || '')), i = 0; i < a.length;) {
        let t = root;
        let c = '';
        let k = i;
        for (let j = i; j < a.length; j++) {
          const u = t.get(a[j]);
          if (!u) break;
          t = u;
          if (u.v) {
            c = u.v[0];
            k = j;
          }
        }
        if (k === i) {
          r.push({ char: a[i++], reading: c || '', isPhrase: false });
        } else {
          for (const d = c.split(' '), n = i; i <= k; i++) {
            r.push({ char: a[i], reading: d[i - n] || '', isPhrase: true });
          }
        }
      }
      return r;
    },
    /** 這個詞（多字或單字）是否為詞表的詞條 */
    has(word) {
      const n = nodeOf(word);
      return !!(n && n.v);
    },
    /** 詞條的全部讀音（詞表次序，第一個為最常用），沒有則 [] */
    readings(word) {
      const n = nodeOf(word);
      return n && n.v ? n.v.slice() : [];
    },
  };
}
