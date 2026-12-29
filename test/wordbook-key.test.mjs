// node --test test/wordbook-key.test.mjs
// 收藏時用哪個字作為生詞本的鍵（src/shared/wordbook-key.js）：簡體網頁上存繁體詞頭，與 App 相同。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe } from 'node:test';
import { wordbookCharacter } from '../src/shared/wordbook-key.js';

describe('生詞本的鍵', () => {
  const entry = { traditional: '學習', simplified: '学习' };

  test('簡體網頁上的寫法 → 詞典的繁體詞頭', () => {
    assert.equal(wordbookCharacter('学习', entry), '學習');
  });

  test('本來就是繁體：不變', () => {
    assert.equal(wordbookCharacter('學習', entry), '學習');
  });

  test('繁簡同形、沒有繁體欄位、詞典沒有這個詞：照原樣', () => {
    assert.equal(wordbookCharacter('你好', { traditional: '你好', simplified: '你好' }), '你好');
    assert.equal(wordbookCharacter('学习', { simplified: '学习' }), '学习');
    assert.equal(wordbookCharacter('生造詞', null), '生造詞');
    assert.equal(wordbookCharacter('', entry), '');
  });

  test('不是該條目的簡體寫法（異體字等）：不改成詞頭', () => {
    assert.equal(wordbookCharacter('裏面', { traditional: '裡面', simplified: '里面' }), '裏面');
  });

  test('真正的詞典資料：学习 / 说 的條目帶繁體詞頭', () => {
    const dictionary = JSON.parse(readFileSync(new URL('../dictionary.json', import.meta.url), 'utf8'));
    assert.equal(wordbookCharacter('学习', dictionary['学习']), '學習');
    assert.equal(wordbookCharacter('说', dictionary['说']), '說');
    assert.equal(wordbookCharacter('學習', dictionary['學習']), '學習');
  });

  test('內容腳本的每一個收藏入口都經這個函式決定 character', () => {
    const source = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
    const saves = source.match(/addWord\(\{\s*character: [^,]+,/g) || [];
    assert.equal(saves.length, 3);
    for (const call of saves) assert.match(call, /character: wordbookKeyOf\(/);
  });
});
