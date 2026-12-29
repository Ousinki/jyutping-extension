// npm test
// 私隱政策寫明的行為，由原始碼掃描守住：改動程式時如果違反，這裡會失敗。
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { machineTranslateText } from '../src/shared/dict-text.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const count = (text, needle) => text.split(needle).length - 1;

describe('私隱守衛', () => {
  test('擴展頁面不載入遠端字體（Google Fonts）', () => {
    for (const page of ['options.html', 'wordbook.html', 'spelling.html', 'whats-new.html', 'data-licence.html', 'privacy-policy.html']) {
      const html = read(page);
      assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html), false, page);
      assert.equal(/<link[^>]+href="https?:\/\//.test(html), false, `${page} 不載入任何遠端樣式或字體`);
    }
    for (const css of ['popup.css']) {
      assert.equal(/@import\s+url\(["']?https?:/.test(read(css)), false, css);
    }
  });

  test('翡翠歌詞：未收錄的詞只在點擊「機器翻譯」後才送出', () => {
    const content = read('src/content/index.js');
    assert.equal(content.includes('fetchFeitsuiFallbackTranslation'), false, '舊的自動請求不可以回來');
    // 定義一處；呼叫只有兩處：懸浮窗按鈕的 click 處理、側欄按鈕（translateWord）
    assert.equal(count(content, 'requestFeitsuiFallbackTranslation('), 3);
    assert.match(content, /btn\.addEventListener\('click'[\s\S]{0,400}requestFeitsuiFallbackTranslation\(word\)/);
    assert.match(content, /translateWord: \(w\) => requestFeitsuiFallbackTranslation\(w\)/);
    // 建立詞條（懸停、打開側欄都會呼叫）不可以發出請求
    const build = content.slice(content.indexOf('function buildFeitsuiFallbackEntry'), content.indexOf('function requestFeitsuiFallbackTranslation'));
    assert.equal(/sendMessage|requestFeitsuiFallbackTranslation/.test(build), false);

    const enhancer = read('src/content/feitsui-enhancer.js');
    assert.equal(count(enhancer, 'translateWord('), 1, '側欄只在按鈕的 click 處理裡翻譯');
    assert.match(enhancer, /mtBtn\.addEventListener\('click'[\s\S]{0,300}translateWord\(word\)/);
  });

  test('「機器翻譯」按鈕有全部介面語言的文字', () => {
    for (const lang of ['zh-HK', 'zh-TW', 'yue', 'zh-CN', 'en', 'ja', 'ko']) {
      const text = machineTranslateText(lang);
      for (const key of ['prompt', 'action', 'busy', 'failed']) assert.ok(text[key], `${lang}.${key}`);
    }
    assert.equal(machineTranslateText('xx'), machineTranslateText('zh-HK'));
    assert.equal(machineTranslateText('en').action, 'Translate');
  });

  test('Azure 語音金鑰只讀寫 chrome.storage.local', () => {
    for (const file of ['options.js', 'wordbook.js', 'spelling.js', 'src/content/index.js', 'background.js']) {
      const source = read(file);
      // sync 的讀取清單、寫入與變更監聽都不可以出現這個鍵
      assert.equal(/storage\.sync\.(get|set)\([^)]*azureTtsKey/.test(source), false, `${file}: sync 讀寫`);
      assert.equal(/changes\.azureTtsKey/.test(source), false, `${file}: sync 變更監聽`);
      assert.equal(/result\.azureTtsKey/.test(source), false, `${file}: 由 sync 的結果取金鑰`);
    }
    assert.match(read('options.js'), /chrome\.storage\.local\.set\(\{ azureTtsKey: key \}\)/);
    assert.match(read('background.js'), /migrateAzureTtsKey\(\{ local: localStore, sync: syncArea \}\)/);
  });

  test('私隱政策（中、英）說明 Telegram Web 對話翻譯預設手動、開啟後才自動', () => {
    const policy = read('privacy-policy.html');
    const zh = policy.slice(policy.indexOf('<div class="zh"'), policy.indexOf('<div class="en"'));
    const en = policy.slice(policy.indexOf('<div class="en"'));
    assert.ok(zh.length > 1000 && en.length > 1000, '找到中、英兩個版本');
    assert.match(zh, /Telegram Web 對話翻譯/);
    assert.match(zh, /預設為手動/);
    assert.match(zh, /翡翠歌詞網/);
    assert.match(en, /Telegram Web chat translation/);
    assert.match(en, /manual by default/);
    assert.match(en, /feitsui\.com/);
    assert.equal(/fonts\.googleapis/.test(policy), false);
  });
});
