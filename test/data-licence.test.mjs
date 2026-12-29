// node --test
// 詞典與譯文數據的授權：告示隨套件分發，並且在已安裝的擴展內看得到。
// Words.hk 的授權協議要求分發時附上版權告示、免責聲明與特別鳴謝名單（Section 1(b)(i)）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const doc = read('DATA_LICENSE.md');

describe('打包', () => {
  const pkg = read('scripts/package.sh');
  test('LICENSE、DATA_LICENSE.md 與授權頁都放進擴展套件', () => {
    for (const file of ['LICENSE', 'DATA_LICENSE.md', 'data-licence.html', 'data-licence.js', 'marked.min.js']) {
      assert.match(pkg, new RegExp(`^    ${file.replace(/\./g, '\\.')} \\\\$`, 'm'), `${file} 沒有打包`);
    }
    // 告示所涵蓋的資料本身也在套件內
    for (const file of ['dictionary.json', 'dictionary-zh.json', 'zh-hant-to-hans.json', 'char-readings.json', 'word-costs.json', 'vendor/jieba/LICENSE', 'vendor/to-jyutping/trie.txt', 'vendor/to-jyutping/LICENSE', 'audio/']) {
      assert.match(pkg, new RegExp(`^    ${file.replace(/\./g, '\\.')} \\\\$`, 'm'), file);
    }
  });
});

describe('擴展內的授權頁', () => {
  const html = read('data-licence.html');
  const js = read('data-licence.js');
  test('顯示 DATA_LICENSE.md 的全文（單一來源），不使用內聯腳本', () => {
    assert.match(js, /fetch\('DATA_LICENSE\.md'\)/);
    assert.match(js, /marked\.parse\(markdown\)/);
    // 排版失敗時仍顯示全文
    assert.match(js, /pre\.textContent = text/);
    assert.match(html, /<script src="marked\.min\.js"><\/script>\s*<script src="data-licence\.js"><\/script>/);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'MV3 擴展頁面不允許內聯腳本');
    assert.match(html, /<a href="DATA_LICENSE\.md">/);
  });

  test('設定頁頁尾連到授權頁；CC-Canto 與 CC-CEDICT 的授權分開列出', () => {
    const options = read('options.html');
    assert.match(options, /<a href="data-licence\.html" target="_blank" data-i18n="optFooterDataLicense">/);
    assert.match(options, /licenses\/by-sa\/3\.0\/" target="_blank">CC-Canto \(CC BY-SA 3\.0\)<\/a>/);
    assert.match(options, /licenses\/by-sa\/4\.0\/" target="_blank">CC-CEDICT \(CC BY-SA 4\.0\)<\/a>/);
    assert.doesNotMatch(options, />CC BY-SA 3\.0<\/a>/, '不可以再用一條 3.0 連結同時代表兩個來源');
    for (const locale of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
      assert.ok(messages.optFooterDataLicense?.message, locale);
    }
    const yueMessages = JSON.parse(read('locales/yue/messages.json'));
    assert.ok(yueMessages.optFooterDataLicense?.message, 'yue');
  });

  test('uiLang 為 yue 時：data-licence.html 與 privacy-policy.html 顯示地道粵文導航，不會回退至英文', async () => {
    const markedSrc = read('marked.min.js');
    const themeInitSrc = read('theme-init.js');

    // 1. data-licence.html + data-licence.js
    const licenceDom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      url: 'chrome-extension://abc/data-licence.html',
    });
    licenceDom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
    licenceDom.window.chrome = {
      storage: {
        local: { get: (_keys, cb) => cb({ uiLang: 'yue' }) },
        sync: { get: (_keys, cb) => cb({}) },
        onChanged: { addListener() {} },
      },
    };
    licenceDom.window.fetch = async (url) => {
      if (String(url).endsWith('DATA_LICENSE.md')) {
        return { ok: true, status: 200, text: async () => doc };
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    licenceDom.window.eval(themeInitSrc);
    licenceDom.window.eval(markedSrc);
    licenceDom.window.eval(js);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(licenceDom.window.document.documentElement.lang, 'yue-Hant-HK');
    assert.equal(licenceDom.window.document.querySelector('.topbar-back')?.textContent.trim(), '← 返去設定');
    assert.match(licenceDom.window.document.title, /詞典同譯文資料授權/);
    assert.match(licenceDom.window.document.getElementById('licence')?.textContent || '', /Hong Kong Lexicography Limited/);

    // 2. privacy-policy.html + privacy-policy.js（無內聯腳本，且已列入 scripts/package.sh）
    const privacyHtml = read('privacy-policy.html');
    assert.doesNotMatch(privacyHtml, /<script(?![^>]*\bsrc=)[^>]*>/, 'MV3 擴展頁面不允許內聯腳本');
    assert.match(privacyHtml, /<script src="privacy-policy\.js"><\/script>/);
    const pkg = read('scripts/package.sh');
    assert.match(pkg, /^    privacy-policy\.js \\$/m, 'privacy-policy.js 必須納入打包清單');
    const privacyJs = read('privacy-policy.js');

    const privacyDom = new JSDOM(privacyHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      runScripts: 'outside-only',
      url: 'chrome-extension://abc/privacy-policy.html',
    });
    privacyDom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
    privacyDom.window.chrome = {
      storage: {
        local: { get: (_keys, cb) => cb({ uiLang: 'yue' }) },
        sync: { get: (_keys, cb) => cb({}) },
        onChanged: { addListener() {} },
      },
    };
    privacyDom.window.eval(themeInitSrc);
    privacyDom.window.eval(privacyJs);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(privacyDom.window.document.documentElement.lang, 'yue-Hant-HK');
    assert.equal(privacyDom.window.document.querySelector('.topbar-back')?.textContent.trim(), '← 返去設定');
    assert.equal(privacyDom.window.document.getElementById('lang-zh')?.checked, true);
    assert.equal(privacyDom.window.document.getElementById('lang-en')?.checked, false);
  });
});

describe('DATA_LICENSE.md', () => {
  test('Words.hk 的版權告示、免責聲明、授權協議與六項特別鳴謝', () => {
    assert.ok(doc.includes('Copyright (c) 2015-2025, Hong Kong Lexicography Limited. All rights reserved.'));
    assert.ok(doc.includes("THIS WORK IS PROVIDED BY THE AUTHORS AND/OR COPYRIGHT OWNERS ''AS IS''"));
    assert.ok(doc.includes('EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.'));
    assert.ok(doc.includes('The Non-Commercial Open Data License 1.0'));
    for (const section of ['Section 0. Definitions', 'Section 1. License Grant', 'Section 2. Meaning of "Commercial Use"', 'Section 3. Exceptions']) {
      assert.ok(doc.includes(section), section);
    }
    for (const credit of ['Hong Kong Cantonese Corpus (HKCanCor)', '香港大學語言學系', '林璃蝶女士', 'Can Cheng', '昭源字體 Chiron Fonts', '劉擇明博士']) {
      assert.ok(doc.includes(`- ${credit}`), credit);
    }
    assert.ok(doc.includes('https://words.hk/'));
  });

  test('GPL-3.0 只涵蓋程式碼；每一類資料都有自己的一節', () => {
    assert.match(doc, /applies \*\*only to the browser extension's source code\*\*/);
    for (const file of ['dictionary.json', 'data/zho_trans.jsonl.gz', 'dictionary-zh.json', 'zh-hant-to-hans.json', 'char-readings.json', 'word-costs.json', 'audio/jyutping_female/']) {
      assert.ok(doc.includes(`\`${file}\``), file);
    }
    const headings = [...doc.matchAll(/^## (\d)\. /gm)].map((m) => m[1]);
    assert.deepEqual(headings, ['1', '2', '3', '4', '5']);
  });

  test('dictionary.json 是彙編：Words.hk 與 CC 資料各按來源授權，[粵] 文字不論 id 都屬 Words.hk', () => {
    assert.match(doc, /It is a \*\*compilation\*\*/);
    assert.match(doc, /Words\.hk material is \*\*not\*\* offered under CC BY-SA/);
    assert.match(doc, /whose `id` is greater than 0/);
    assert.match(doc, /\*\*Any\*\* text that begins with `\[粵\]`/);
    assert.match(doc, /CC BY-SA 3\.0 \(CC-Canto\), CC BY-SA 4\.0 \(CC-CEDICT\)/);
  });

  test('《開放粵語詞典》：CC BY 3.0 的署名、連結與改動說明；設定頁、README 與商店說明都有列出', () => {
    assert.ok(doc.includes('© 2013 kaifangcidian.com'));
    assert.ok(doc.includes('http://www.kaifangcidian.com/'));
    assert.ok(doc.includes('https://creativecommons.org/licenses/by/3.0/'));
    assert.match(doc, /Records marked `"source": "kaifangcidian"`/);
    assert.match(doc, /Changes made by JYUT\.HK:/);
    assert.match(doc, /every `defs\[\]\.yue` \(Cantonese definition\)/, '粵語釋義欄不論 id 都屬 Words.hk');
    const options = read('options.html');
    assert.match(options, /<a href="http:\/\/www\.kaifangcidian\.com\/" target="_blank">Kaifangcidian<\/a>/);
    assert.match(options, /licenses\/by\/3\.0\/" target="_blank">© 2013 kaifangcidian\.com \(CC BY 3\.0\)<\/a>/);
    for (const path of ['README.md', 'README_EN.md', 'docs/store_description.txt', 'docs/store_description_zh_CN.txt', 'docs/store_description_en.txt', 'docs/store_description_ja.txt']) {
      const text = read(path);
      assert.match(text, /CC BY 3\.0/, path);
      assert.match(text, /kaifangcidian\.com/, path);
    }
  });

  test('普通話譯文：受 Words.hk 授權約束；JYUT.HK 的署名條件只適用於自己的貢獻', () => {
    assert.match(doc, /JYUT\.HK grants no licence to Words\.hk's work and adds no restriction to it/);
    assert.match(doc, /To the extent that JYUT\.HK's selection, cleaning, alignment and translation work is itself protected by copyright/);
    assert.match(doc, /This condition applies only to JYUT\.HK's contribution\./);
    assert.doesNotMatch(doc, /Dual Attribution/);
  });

  test('單音節錄音與 PyCantonese 的來源都有交代', () => {
    assert.match(doc, /## 4\. Single-Syllable Recordings \(`audio\/jyutping_female\/`\)/);
    assert.match(doc, /upstream `wordshk` app/);
    assert.match(doc, /HKCanCor/);
    assert.match(doc, /rime-cantonese/);
    assert.match(doc, /CC BY-SA 4\.0 \(CC BY-SA 4\.0\)|Creative Commons Attribution-ShareAlike 4\.0 \(CC BY-SA 4\.0\)/);
  });

  test('兩份 README 都連到 DATA_LICENSE.md，並分開列出 CC-Canto 3.0 與 CC-CEDICT 4.0', () => {
    for (const path of ['README.md', 'README_EN.md']) {
      const readme = read(path);
      assert.ok(readme.includes('(DATA_LICENSE.md)'), path);
      assert.match(readme, /CC BY-SA 3\.0/, path);
      assert.match(readme, /CC BY-SA 4\.0/, path);
      assert.match(readme, /audio\/jyutping_female\//, path);
    }
  });
});
