// node --test test/zh-translations.test.mjs
// 普通話離線釋義：設定解析、繁→簡逐字轉換、查找與回退、懶加載。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  resolveZhSimplified,
  normalizeZhScript,
  resolveDefTranslationLang,
  isChineseUiLang,
  wantsSimplified,
  noDefinitionText,
  createCharConverter,
  getZhRow,
  localizeEntryDefs,
  localizeLegacyEntry,
  buildLegacyLists,
  createZhTranslationLoader,
} from '../src/content/zh-translations.js';

describe('resolveDefTranslationLang', () => {
  test('用戶設定優先', () => {
    assert.equal(resolveDefTranslationLang('en', 'zh-HK'), 'en');
    assert.equal(resolveDefTranslationLang('zh', 'en'), 'zh');
  });
  test('未設定時跟隨 UI 語言：中文及粵文介面 → 普通話（繁體字形），其他 → 英文', () => {
    for (const ui of ['zh-HK', 'yue', 'yue-Hant-HK', 'zh-CN', 'zh-TW', 'zh_CN']) {
      assert.equal(isChineseUiLang(ui), true, ui);
      assert.equal(resolveDefTranslationLang(undefined, ui), 'zh', ui);
    }
    for (const ui of ['en', 'ja', 'ko']) assert.equal(resolveDefTranslationLang(undefined, ui), 'en', ui);
    assert.equal(resolveDefTranslationLang('bogus', 'ja'), 'en');
    assert.equal(noDefinitionText('yue'), '暫時未有解釋，可以查讀音');
  });
  test('只有簡體介面需要轉簡體（粵文介面保持繁體）', () => {
    assert.equal(wantsSimplified('zh-CN'), true);
    assert.equal(wantsSimplified('zh-HK'), false);
    assert.equal(wantsSimplified('yue'), false);
    assert.equal(wantsSimplified('en'), false);
  });
});

describe('resolveZhSimplified（普通話字形：跟隨介面 / 簡 / 繁）', () => {
  test('未設定或 auto：跟隨介面語言（只有簡體中文介面用簡體）', () => {
    for (const v of [undefined, null, 'auto', 'bogus']) {
      assert.equal(resolveZhSimplified(v, 'zh-CN'), true);
      assert.equal(resolveZhSimplified(v, 'zh-HK'), false);
      assert.equal(resolveZhSimplified(v, 'en'), false);
    }
  });

  test('明確選擇簡體：任何介面都用簡體（繁體 / 英文介面的用戶也能看簡體）', () => {
    for (const ui of ['zh-HK', 'en', 'ja', 'ko', 'zh-CN']) assert.equal(resolveZhSimplified('hans', ui), true);
  });

  test('明確選擇繁體：簡體中文介面也顯示繁體', () => {
    for (const ui of ['zh-CN', 'zh-HK', 'en']) assert.equal(resolveZhSimplified('hant', ui), false);
  });

  test('normalizeZhScript 只接受 auto / hans / hant', () => {
    assert.equal(normalizeZhScript('hans'), 'hans');
    assert.equal(normalizeZhScript('hant'), 'hant');
    assert.equal(normalizeZhScript(undefined), 'auto');
    assert.equal(normalizeZhScript('zh-Hans'), 'auto');
  });
});

describe('普通話字形設定接線', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

  test('content 腳本：以 zhScript 設定決定簡繁，設定變更時即時重繪；懸浮窗內不放切換按鈕（只在設定頁）', () => {
    const src = read('src/content/index.js');
    assert.doesNotMatch(src, /wantsSimplified\(currentLang\)/);
    assert.match(src, /resolveZhSimplified\(zhScriptSetting, currentLang\)/);
    assert.match(src, /if \(changes\.zhScript\)/);
    assert.doesNotMatch(src, /zh-script-toggle|zh-script-opt/);
    assert.doesNotMatch(read('popup.css'), /zh-script-toggle/);
  });

  test('選項頁、生詞本、默寫頁使用同一設定', () => {
    assert.match(read('options.html'), /<select id="zhScript"/);
    assert.match(read('options.js'), /chrome\.storage\.sync\.set\(\{ zhScript: v \}\)/);
    for (const f of ['wordbook.js', 'spelling.js']) {
      assert.match(read(f), /ZhT\.resolveZhSimplified\(zhScriptSetting, currentLang\)/, f);
    }
  });

  test('五種介面語言都有選項文案', () => {
    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      for (const k of ['optZhScript', 'optZhScriptDesc', 'optZhScriptAuto', 'optZhScriptHans', 'optZhScriptHant']) {
        assert.ok(msgs[k] && msgs[k].message, `${loc}.${k}`);
      }
    }
  });
});

describe('createCharConverter（逐字繁→簡）', () => {
  const convert = createCharConverter({ pairs: '這这個个隻只們们麼么' });
  test('逐字轉換，保留未收錄字與大陸用詞', () => {
    assert.equal(convert('這個傻瓜（量詞：隻）'), '这个傻瓜（量詞：只）');
    assert.equal(convert('他們吃飯'), '他们吃飯');
  });
  test('支援擴展區（代理對）字元', () => {
    const c = createCharConverter({ pairs: '𠝹X' });
    assert.equal(c('a𠝹b'), 'aXb');
  });
  test('空字表 / 空字串原樣回傳', () => {
    assert.equal(createCharConverter(null)('這個'), '這個');
    assert.equal(convert(''), '');
  });
  test('實際字表檔（若已生成）：逐字而非詞組轉換', async () => {
    const { readFileSync, existsSync } = await import('node:fs');
    const file = new URL('../zh-hant-to-hans.json', import.meta.url);
    if (!existsSync(file)) return;
    const real = createCharConverter(JSON.parse(readFileSync(file, 'utf8')));
    assert.equal(real('這隻貓摔了一跤，嚇得說不出話'), '这只猫摔了一跤，吓得说不出话');
    // 逐字：不做 OpenCC 詞組替換（例如 滑鼠 不會變 鼠标）
    assert.equal(real('滑鼠'), '滑鼠');
    assert.equal(real('什麼'), '什么');
  });
});

const zhData = {
  77: [
    ['在街上摔倒', ['今天早上摔了一跤。', null]],
    [null, ['你去死吧！']],
    ['遇到大麻煩', null],
  ],
  88: [['只有一個釋義', []]],
};

const entry77 = {
  id: 77,
  pos: '動詞',
  defs: [
    { yue: '喺街度跌親', eng: 'to fall over in the street', egs: [{ yue: '今朝跌咗一跤。', eng: 'I fell this morning.' }, { yue: '小心啲。', eng: 'Be careful.' }] },
    { yue: '橫屍街頭', eng: 'to die in the street', egs: [{ yue: '你去死啦！', eng: 'Go to hell!' }] },
    { yue: '撞板', eng: '', egs: [{ yue: '今次佢死梗！', eng: '' }] },
  ],
};

describe('localizeEntryDefs（查找與回退）', () => {
  test('有普通話時替代 eng，並標記 zh', () => {
    const out = localizeEntryDefs(entry77, zhData);
    assert.notEqual(out, entry77);
    assert.equal(out.defs[0].eng, '在街上摔倒');
    assert.equal(out.defs[0].zh, true);
    assert.equal(out.defs[0].egs[0].eng, '今天早上摔了一跤。');
    assert.equal(out.defs[0].egs[0].zh, true);
  });
  test('個別例句為 null → 保留英文', () => {
    const out = localizeEntryDefs(entry77, zhData);
    assert.equal(out.defs[0].egs[1].eng, 'Be careful.');
    assert.equal(out.defs[0].egs[1].zh, undefined);
  });
  test('釋義為 null → 保留英文釋義，但例句仍可替代', () => {
    const out = localizeEntryDefs(entry77, zhData);
    assert.equal(out.defs[1].eng, 'to die in the street');
    assert.equal(out.defs[1].zh, undefined);
    assert.equal(out.defs[1].egs[0].eng, '你去死吧！');
  });
  test('沒有英文的釋義也能顯示普通話；例句行為 null → 例句不變（仍只有粵語）', () => {
    const out = localizeEntryDefs(entry77, zhData);
    assert.equal(out.defs[2].eng, '遇到大麻煩');
    assert.deepEqual(out.defs[2].egs, entry77.defs[2].egs);
  });
  test('不修改原始條目', () => {
    const before = JSON.stringify(entry77);
    localizeEntryDefs(entry77, zhData, (s) => s + '!');
    assert.equal(JSON.stringify(entry77), before);
  });
  test('套用繁→簡轉換', () => {
    const convert = createCharConverter({ pairs: '麻麻煩烦' });
    assert.equal(localizeEntryDefs(entry77, zhData, convert).defs[2].eng, '遇到大麻烦');
  });
  test('id 0 / 缺 id / 無數據 / def 數量不一致 → 原樣回傳（英文，再無則粵語）', () => {
    const id0 = { ...entry77, id: 0 };
    assert.equal(localizeEntryDefs(id0, zhData), id0);
    const missing = { ...entry77, id: 999 };
    assert.equal(localizeEntryDefs(missing, zhData), missing);
    assert.equal(localizeEntryDefs(entry77, null), entry77);
    const mismatch = { ...entry77, defs: entry77.defs.slice(0, 2) };
    assert.equal(getZhRow(zhData, mismatch), null);
    assert.equal(localizeEntryDefs(mismatch, zhData), mismatch);
  });
  test('例句數量不一致 → 該 def 的例句不替代', () => {
    const e = { id: 88, defs: [{ yue: 'x', eng: 'only one', egs: [{ yue: 'a', eng: 'A' }] }] };
    const out = localizeEntryDefs(e, zhData);
    assert.equal(out.defs[0].eng, '只有一個釋義');
    assert.equal(out.defs[0].egs[0].eng, 'A');
  });
});

describe('平鋪格式（生詞本）', () => {
  test('buildLegacyLists 與詞典構建腳本格式一致', () => {
    const { english, examples } = buildLegacyLists(entry77);
    assert.deepEqual(english, [
      '[粵] 喺街度跌親', 'to fall over in the street',
      '[粵] 橫屍街頭', 'to die in the street',
      '[粵] 撞板',
    ]);
    assert.equal(examples.length, english.length);
    assert.equal(examples[1], null);
    assert.equal(examples[0].length, 2);
  });
  test('localizeLegacyEntry 以普通話重建 english / examples', () => {
    const dictEntry = { traditional: '仆街', english: ['[粵] 喺街度跌親', 'to fall over in the street'], examples: [[], null], entries: [entry77] };
    const out = localizeLegacyEntry(dictEntry, zhData);
    assert.equal(out.english[1], '在街上摔倒');
    assert.equal(out.examples[0][0].eng, '今天早上摔了一跤。');
    assert.equal(out.entries[0].defs[0].eng, '在街上摔倒');
    assert.equal(dictEntry.english[1], 'to fall over in the street');
  });
  test('CC-Canto（id 0）條目原樣回傳', () => {
    const dictEntry = { english: ['to eat'], entries: [{ id: 0, defs: [{ yue: '', eng: 'to eat', egs: [] }] }] };
    assert.equal(localizeLegacyEntry(dictEntry, zhData), dictEntry);
  });
});

describe('createZhTranslationLoader（懶加載、只載一次）', () => {
  function fakeFetch(files) {
    const calls = [];
    const fn = async (url) => {
      calls.push(url);
      const body = files[url];
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => JSON.parse(body) };
    };
    return { fn, calls };
  }

  test('ensure 只 fetch 一次；繁體介面不載入字表', async () => {
    const { fn, calls } = fakeFetch({ 'x/dictionary-zh.json': JSON.stringify(zhData), 'x/zh-hant-to-hans.json': '{"pairs":"煩烦"}' });
    const loader = createZhTranslationLoader({ getUrl: (f) => 'x/' + f, fetchImpl: fn });
    assert.equal(loader.isReady(false), false);
    assert.equal(calls.length, 0);
    await Promise.all([loader.ensure(false), loader.ensure(false)]);
    assert.equal(calls.length, 1);
    assert.equal(loader.isReady(false), true);
    assert.equal(loader.isReady(true), false);
    await loader.ensure(true);
    assert.deepEqual(calls, ['x/dictionary-zh.json', 'x/zh-hant-to-hans.json']);
    assert.equal(loader.getConverter(true)('麻煩'), '麻烦');
    assert.equal(loader.getConverter(false)('麻煩'), '麻煩');
    assert.equal(loader.getData()[77][0][0], '在街上摔倒');
  });

  test('載入失敗可重試', async () => {
    const files = {};
    const { fn, calls } = fakeFetch(files);
    const loader = createZhTranslationLoader({ getUrl: (f) => f, fetchImpl: fn });
    await assert.rejects(loader.ensure(false));
    files['dictionary-zh.json'] = '{}';
    await loader.ensure(false);
    assert.equal(calls.length, 2);
    assert.equal(loader.isReady(false), true);
  });
});
