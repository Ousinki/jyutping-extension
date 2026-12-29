// node --test test/sync-app-dictionary.test.mjs
// scripts/sync-app-dictionary.js：把 app 詞庫的改動帶到 dictionary.json 的各條規則。
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  syllableText, readingText, jyutpingToYale, clauseText, exampleLineText, convertDefs, convertWordshkEntry,
  mergeDefs, syncWordshk, fixMisfiledHeadwords, fixYueInEnglish, mandarinGlosses, addKaifangcidian,
  isThinEntry, stripRemovedIds, dropEmptied, refreshOldSpellings, dedupeEntryIds, flagMandarinNotes,
  KAIFANGCIDIAN_SOURCE, VARIANT_PAIRS, toWebVariant, applyVariantAliases, fixMandarinBridgeReadings,
} from '../scripts/sync-app-dictionary.js';

const syl = (i, n, c, t) => ({ S: { i, n, c, t: `T${t}` } });
const clone = (v) => JSON.parse(JSON.stringify(v));

describe('app 詞條格式 → 文字', () => {
  test('讀音', () => {
    assert.equal(syllableText(syl('Z', 'Ai', null, 3)), 'zai3');
    assert.equal(readingText([syl('M', 'U', 'K', 6), syl('S', 'Eoi', null, 3)]), 'muk6 seoi3');
    assert.equal(readingText([{ N: 'm4' }]), 'm4');
    assert.equal(jyutpingToYale('zai3 dou6'), 'zai dou');
    assert.equal(jyutpingToYale('sai2').normalize('NFC'), 'sái'.normalize('NFC'));
  });

  test('釋義：各行以 "; " 相接；粵語欄的連結包成 see-also-link，英文欄不包', () => {
    const clause = [[['T', '相對於'], ['L', '香港'], ['T', '嘅稱呼']], [['T', '第二行']]];
    assert.equal(clauseText(clause, true), '相對於<span class="see-also-link" data-word="香港">香港</span>嘅稱呼; 第二行');
    assert.equal(clauseText(clause), '相對於香港嘅稱呼; 第二行');
    assert.equal(clauseText(null), '');
  });

  test('例句的三種寫法', () => {
    const ruby = { R: [{ W: [[['N', '控']], ['hung3']] }, { L: [[[['N', '制']], ['zai3']], [[['B', '度']], ['dou6']]] }, { P: '。' }] };
    assert.equal(exampleLineText(ruby), '控制度。');
    assert.equal(exampleLineText({ T: [['T', [['N', '味道'], ['B', '甘香']]]] }), '味道甘香');
    assert.equal(exampleLineText([['T', 'to control'], ['L', 'x']]), 'to controlx');
    assert.equal(exampleLineText(null), '');
  });

  test('convertDefs：空白義項與空白例句不要', () => {
    const defs = convertDefs([
      { y: [[['T', '甲']]], e: [[['T', 'a']]], eg: [{ y: { T: [['T', '例']] }, e: [['T', 'eg']] }, { y: null, e: null }] },
      { y: [], e: null, eg: [] },
    ]);
    assert.deepEqual(defs, [{ yue: '甲', eng: 'a', egs: [{ yue: '例', eng: 'eg' }] }]);
  });
});

const wordshk = (id, word, simp, yue, eng) => ({
  i: id, v: [{ w: word, ws: simp, p: [[syl('N', 'Aai', null, 5)]] }], p: ['名詞'], l: [], s: [], a: [],
  d: [{ y: [[['T', yue]]], e: [[['T', eng]]], eg: [] }],
});

describe('Words.hk 詞條以 app 為準', () => {
  test('新 id 整條加入並取代 id 0 的預設義項；簡體鍵一併加入', () => {
    const dict = { 內地: { traditional: '內地', simplified: '内地', pinyin: 'nei4 di4', jyutping: 'noi6 dei6', yale: '', english: ['inland'], examples: [], entries: [{ id: 0, pos: '', pronunciations: [], defs: [{ yue: '', eng: 'inland', egs: [] }] }] } };
    const out = syncWordshk(dict, [wordshk(101, '內地', '内地', '對中國大陸嘅稱呼', 'mainland China')]);
    assert.deepEqual(out.added, [101]);
    assert.deepEqual(dict.內地.entries.map((e) => e.id), [101]);
    assert.equal(dict.內地.pinyin, 'nei4 di4', '普通話拼音保留');
    assert.deepEqual(dict.內地.english, ['[粵] 對中國大陸嘅稱呼', 'mainland China']);
    assert.equal(dict.内地.traditional, '內地');
    assert.equal(dict.内地.simplified, '内地');
  });

  test('已有的 id 換釋義、詞性與讀音；例句只差空格時保留原有的一句', () => {
    const old = { id: 7, pos: '舊詞性', pronunciations: [{ jyutping: 'x1', yale: 'x' }], defs: [{ yue: '舊', eng: 'old', egs: [{ yue: '睇 facebook', eng: 'fb' }] }] };
    const next = [{ yue: '新', eng: 'new', egs: [{ yue: '睇facebook', eng: 'fb' }] }];
    assert.deepEqual(mergeDefs(old.defs, next), [{ yue: '新', eng: 'new', egs: [{ yue: '睇 facebook', eng: 'fb' }] }]);
    assert.equal(mergeDefs(old.defs, [...next, next[0]]).length, 2, '義項數目不同時整組換掉');
    assert.deepEqual(mergeDefs(old.defs, [{ yue: '新', eng: 'new', egs: [{ yue: '睇 instagram', eng: 'ig' }] }])[0].egs,
      [{ yue: '睇 instagram', eng: 'ig' }], '例句文字改了就用 app 的');

    const dict = { 陰德: { traditional: '陰德', simplified: '阴德', entries: [clone(old)], english: [], examples: [] } };
    const app = wordshk(7, '陰德', '阴德', '新', 'new');
    const out = syncWordshk(dict, [app]);
    assert.deepEqual(out.updated, [7]);
    assert.equal(dict.陰德.entries[0].pos, '名詞');
    assert.deepEqual(dict.陰德.entries[0].pronunciations.map((p) => p.jyutping), ['naai5']);
    assert.equal(dict.陰德.entries[0].defs[0].yue, '新');
  });

  test('再跑一次沒有任何改動', () => {
    const dict = {};
    const apps = [wordshk(101, '內地', '内地', '甲', 'a'), wordshk(102, '細路', '细路', '乙', 'b')];
    syncWordshk(dict, apps);
    const before = JSON.stringify(dict);
    const again = syncWordshk(dict, apps);
    assert.deepEqual([again.added, again.updated, again.keysAdded, again.keysChanged], [[], [], 0, 0]);
    assert.equal(JSON.stringify(dict), before);
  });

  test('一個詞條多個寫法：每個寫法各自成條，互為 see_also', () => {
    const app = { ...wordshk(5, '奶嘴糖', '奶嘴糖', '甲', 'ring pop'), v: [{ w: '奶嘴糖', ws: '奶嘴糖', p: [] }, { w: '奶咀糖', ws: '奶咀糖', p: [] }] };
    const [a, b] = convertWordshkEntry(app);
    assert.deepEqual([a.word, a.see_also, b.word, b.see_also], ['奶嘴糖', ['奶咀糖'], '奶咀糖', ['奶嘴糖']]);
  });
});

describe('Words.hk 新匯出檔的改動', () => {
  test('同一個寫法分列多行讀音：合成一條，讀音並列；幾個寫法共用的簡體鍵不會輪流被改寫', () => {
    const app = { i: 8, v: [{ w: '除名', ws: '除名', p: [[syl('C', 'Eoi', null, 4)]] }, { w: '除名', ws: '除名', p: [[syl('M', 'I', 'Ng', 4)]] }, { w: '賸', ws: '剩', p: [[syl('Z', 'I', 'Ng', 6)]] }, { w: '剩', ws: '剩', p: [[syl('S', 'I', 'Ng', 6)]] }], p: ['動詞'], l: [], s: [], a: [], d: [{ y: [[['T', '甲']]], e: null, eg: [] }] };
    const list = convertWordshkEntry(app);
    assert.deepEqual(list.map((v) => v.word), ['除名', '賸', '剩']);
    assert.deepEqual(list[0].entry.pronunciations.map((p) => p.jyutping), ['ceoi4', 'ming4']);
    const dict = {};
    syncWordshk(dict, [app]);
    assert.deepEqual(dict.剩.entries[0].pronunciations.map((p) => p.jyutping), ['sing6']);
    const before = JSON.stringify(dict);
    const again = syncWordshk(dict, [app]);
    assert.deepEqual([again.updated, again.keysChanged], [[], 0]);
    assert.equal(JSON.stringify(dict), before);
  });

  test('只有佔位符或「用於人名」的新詞條不取代原來的義項；有實質釋義的取代，並拿走來源標記', () => {
    assert.equal(isThinEntry({ defs: [{ yue: 'X（量詞：件）', eng: '' }] }), true);
    assert.equal(isThinEntry({ defs: [{ yue: '用於人名', eng: 'used in names' }] }), true);
    assert.equal(isThinEntry({ defs: [{ yue: '', eng: 'dawn' }] }), false);
    assert.equal(isThinEntry({ defs: [{ yue: '用於人名', eng: '' }, { yue: '曬乾', eng: '' }] }), false);
    const id0 = (eng, extra = {}) => ({ traditional: '甲', simplified: '甲', pinyin: 'x', english: [eng], examples: [], entries: [{ id: 0, pos: '', pronunciations: [], defs: [{ yue: '', eng, egs: [] }] }], ...extra });
    const dict = { 晞: { ...id0('dawn'), traditional: '晞', simplified: '晞' }, 衫袋: { ...id0('口袋', { source: KAIFANGCIDIAN_SOURCE }), traditional: '衫袋', simplified: '衫袋' } };
    syncWordshk(dict, [wordshk(11, '晞', '晞', '用於人名', 'used in names'), wordshk(12, '衫袋', '衫袋', '衫上面嘅袋', 'pocket')]);
    assert.deepEqual(dict.晞.entries.map((e) => e.id), [0, 11]);
    assert.deepEqual(dict.晞.english, ['dawn'], '平鋪欄位仍然來自原來的義項');
    assert.deepEqual(dict.衫袋.entries.map((e) => e.id), [12]);
    assert.equal('source' in dict.衫袋, false);
  });

  test('app 已沒有的 id 拿走；由別的詞條接手的鍵留下，沒有接手的刪除', () => {
    const rec = (word, ...ids) => ({ traditional: word, simplified: word, entries: ids.map((id) => ({ id, pos: '', pronunciations: [], defs: [{ yue: `舊${id}`, eng: '', egs: [] }] })), english: [], examples: [] });
    const dict = { 上頭: rec('上頭', 50, 51), 保你大: rec('保你大', 52), 洗地: rec('洗地', 0, 53), 人工: rec('人工', 0) };
    const headwords = new Map([[51, new Map([['上頭', '上头']])]]);
    const out = stripRemovedIds(dict, headwords);
    assert.deepEqual([out.entriesRemoved, out.emptied], [3, ['保你大']]);
    assert.deepEqual(dict.上頭.entries.map((e) => e.id), [51]);
    assert.deepEqual(dict.洗地.entries.map((e) => e.id), [0]);
    assert.deepEqual(dropEmptied(dict, out.emptied), ['保你大']);
    assert.equal('保你大' in dict, false);
    assert.deepEqual(stripRemovedIds(dict, headwords), { entriesRemoved: 0, emptied: [] });
    // 被拿空的鍵如果有詞條接手（syncWordshk 補了義項），就不刪
    const taken = { 力行雞: rec('力行雞', 60) };
    const emptied = stripRemovedIds(taken, new Map()).emptied;
    taken.力行雞.entries.push({ id: 61, defs: [] });
    assert.deepEqual(dropEmptied(taken, emptied), []);
  });

  test('Words.hk 改了字頭：舊寫法的鍵保留，釋義與詞性跟着更新', () => {
    const dict = { 風栗: { traditional: '風栗', simplified: '风栗', english: [], examples: [], entries: [{ id: 70, pos: '舊', pronunciations: [{ jyutping: 'fung1 leot2', yale: '' }], defs: [{ yue: '舊釋義', eng: 'old', egs: [] }] }] } };
    const headwords = new Map([[70, new Map([['楓栗', '枫栗']])]]);
    const current = new Map([[70, { pos: '名詞', defs: [{ yue: '栗子', eng: 'chestnut', egs: [] }] }]]);
    const out = refreshOldSpellings(dict, headwords, current);
    assert.deepEqual([out.entriesRefreshed, out.keys], [1, ['風栗']]);
    assert.deepEqual([dict.風栗.entries[0].pos, dict.風栗.entries[0].defs[0].yue, dict.風栗.entries[0].pronunciations[0].jyutping], ['名詞', '栗子', 'fung1 leot2']);
    assert.deepEqual(dict.風栗.english, ['[粵] 栗子', 'chestnut']);
    assert.equal(refreshOldSpellings(dict, headwords, current).entriesRefreshed, 0);
  });

  test('同一個鍵之下重複的 id 只留第一條', () => {
    const dict = { 除名: { entries: [{ id: 5, defs: [] }, { id: 5, defs: [] }, { id: 0, defs: [] }, { id: 0, defs: [] }, { id: 6, defs: [] }] } };
    assert.equal(dedupeEntryIds(dict), 1);
    assert.deepEqual(dict.除名.entries.map((e) => e.id), [5, 0, 0, 6]);
  });
});

describe('放錯詞頭', () => {
  test('鍵「制」的 traditional 是「製」→ 改回鍵自己；不屬於這個義項的鍵（簡體別名）不動', () => {
    const dict = {
      制: { traditional: '製', simplified: '制', entries: [{ id: 9, defs: [] }] },
      製: { traditional: '製', simplified: '制', entries: [{ id: 10, defs: [] }] },
      内地: { traditional: '內地', simplified: '内地', entries: [{ id: 11, defs: [] }] },
      人工: { traditional: '人工', simplified: '人工', entries: [{ id: 0, defs: [] }] },
    };
    const headwords = new Map([[9, new Map([['制', '制']])], [10, new Map([['製', '制']])], [11, new Map([['內地', '内地']])]]);
    assert.deepEqual(fixMisfiledHeadwords(dict, headwords), ['制']);
    assert.deepEqual([dict.制.traditional, dict.制.simplified], ['制', '制']);
    assert.equal(dict.内地.traditional, '內地');
    assert.deepEqual(fixMisfiledHeadwords(dict, headwords), []);
  });
});

describe('id 0 義項的 "[粵] " 釋義', () => {
  test('移到 yue 並接回例句；英文義項與 Words.hk 義項不動', () => {
    const egs = [{ yue: '例', eng: 'eg' }];
    const dict = {
      甲: {
        english: ['[粵] 粵語釋義', 'english gloss'], examples: [egs, null],
        entries: [{ id: 0, defs: [{ yue: '', eng: '[粵] 粵語釋義', egs: [] }, { yue: '', eng: 'english gloss', egs: [] }] }],
      },
      乙: { english: ['[粵] x'], examples: [null], entries: [{ id: 3, defs: [{ yue: '', eng: '[粵] x', egs: [] }] }] },
    };
    const out = fixYueInEnglish(dict);
    assert.deepEqual([out.defsFixed, out.examplesAttached, out.keys], [1, 1, ['甲']]);
    assert.deepEqual(dict.甲.entries[0].defs, [{ yue: '粵語釋義', eng: '', egs }, { yue: '', eng: 'english gloss', egs: [] }]);
    assert.deepEqual(dict.甲.english, ['[粵] 粵語釋義', 'english gloss'], '平鋪欄位不變');
    assert.equal(dict.乙.entries[0].defs[0].eng, '[粵] x');
    assert.equal(fixYueInEnglish(dict).defsFixed, 0);
  });
});

describe('《開放粵語詞典》補充詞條', () => {
  const kf = (id, word, simp, senses = 1) => ({
    i: id, v: [{ w: word, ws: simp, p: [[syl('M', 'U', 'K', 6), syl('S', 'Eoi', null, 3)]] }],
    d: Array.from({ length: senses }, () => ({ y: [], e: null, eg: [] })),
  });

  test('只認「每個義項都只有普通話釋義」的補充詞條', () => {
    assert.deepEqual(mandarinGlosses(kf(400000, '木碎', '木碎'), [['鋸末', []]]), ['鋸末']);
    assert.equal(mandarinGlosses(kf(400000, '木碎', '木碎', 2), [['鋸末', []]]), null, '義項數目不合');
    assert.equal(mandarinGlosses(kf(400000, '木碎', '木碎'), undefined), null);
    assert.equal(mandarinGlosses(kf(400000, '木碎', '木碎'), [['', []]]), null);
    assert.equal(mandarinGlosses({ ...kf(500, '木碎', '木碎') }, [['鋸末', []]]), null, 'Words.hk 的 id');
    assert.equal(mandarinGlosses({ ...kf(400000, 'x', 'x'), d: [{ y: [], e: [[['T', 'en']]], eg: [] }] }, [['鋸末', []]]), null, '有英文');
  });

  test('詞條的形狀：普通話釋義帶 zh、來源標記、簡體鍵；已有的詞頭不覆蓋；可重跑', () => {
    const dict = { 人工: { traditional: '人工', source: undefined, entries: [] } };
    const apps = [kf(400000, '木碎', '木碎'), kf(400001, '鋸齒', '锯齿', 2), kf(400002, '人工', '人工'), wordshk(9, '甲', '甲', '甲', 'a')];
    const zho = new Map([[400000, [['鋸末', []]]], [400001, [['甲', []], ['乙', []]]], [400002, [['工資', []]]]]);
    const out = addKaifangcidian(dict, apps, zho);
    assert.deepEqual(out, { added: 2, aliases: 1, skipped: ['人工'] });
    assert.deepEqual(dict.木碎, {
      traditional: '木碎', simplified: '木碎', pinyin: '', jyutping: 'muk6 seoi3', yale: 'muk seoi', english: ['鋸末'],
      entries: [{ id: 0, pos: '', pronunciations: [{ jyutping: 'muk6 seoi3', yale: 'muk seoi' }], defs: [{ yue: '', eng: '鋸末', zh: true, egs: [] }] }],
      source: KAIFANGCIDIAN_SOURCE,
    });
    assert.deepEqual(dict.锯齿, dict.鋸齒);
    assert.equal(dict.鋸齒.entries[0].defs.length, 2);
    assert.equal(dict.人工.source, undefined);
    const before = JSON.stringify(dict);
    assert.deepEqual(addKaifangcidian(dict, apps, zho), { added: 0, aliases: 0, skipped: ['人工'] });
    assert.equal(JSON.stringify(dict), before);
  });
});

describe('普粵對照的中文說明', () => {
  test('eng 裡的「普通話詞彙…」加上 zh；英文釋義、粵語釋義與 Words.hk 詞條不動；重跑不再改', () => {
    const note = '普通話詞彙，對應地道粵語說法：遇溺';
    const dict = {
      淹溺: { english: [note], entries: [{ id: 0, defs: [{ yue: '', eng: note, egs: [] }] }] },
      溺水: { entries: [{ id: 0, defs: [{ yue: '', eng: 'to drown', egs: [] }] }, { id: 9, defs: [{ yue: '', eng: note, egs: [] }] }] },
      遇溺: { entries: [{ id: 0, defs: [{ yue: note, eng: note, egs: [] }] }] },
    };
    assert.deepEqual(flagMandarinNotes(dict), { defsFlagged: 1, keys: ['淹溺'] });
    assert.deepEqual(dict.淹溺.entries[0].defs[0], { yue: '', eng: note, zh: true, egs: [] });
    assert.deepEqual(dict.淹溺.english, [note]);
    assert.equal(dict.溺水.entries.some((e) => e.defs.some((d) => d.zh)), false);
    assert.equal('zh' in dict.遇溺.entries[0].defs[0], false);
    assert.deepEqual(flagMandarinNotes(dict), { defsFlagged: 0, keys: [] });
  });
});

describe('異體字別名（Words.hk 字形 → 網頁字形）', () => {
  const wh = (id, jyutping, yue) => ({ id, pos: '動詞', pronunciations: [{ jyutping, yale: '' }], defs: [{ yue, eng: '', egs: [] }] });
  const cc = (jyutping, eng) => ({ id: 0, pos: '', pronunciations: [{ jyutping, yale: '' }], defs: [{ yue: '', eng, egs: [] }] });

  test('逐字換字形；字對都是單字，而且兩邊不同', () => {
    assert.equal(toWebVariant('小説'), '小說');
    assert.equal(toWebVariant('温暖'), '溫暖');
    assert.equal(toWebVariant('車仔麪'), '車仔麵');
    assert.equal(toWebVariant('講嘢'), '講嘢');
    for (const [a, b] of VARIANT_PAIRS) {
      assert.equal(Array.from(a).length, 1);
      assert.equal(Array.from(b).length, 1);
      assert.notEqual(a, b);
    }
  });

  test('說：Words.hk 的 syut3 / seoi3 義項排在 CC-Canto 之前，原有義項保留；簡體鍵一併補上；重跑不再改', () => {
    const dict = {
      // 實際數據：Words.hk 詞條的 simplified 就是字頭本身，簡體鍵要從網頁字形鍵的 simplified 找
      説: { traditional: '説', simplified: '説', jyutping: 'seoi3', entries: [wh(60006, 'seoi3', '說服'), wh(61772, 'syut3', '講；話')] },
      說: { traditional: '說', simplified: '说', jyutping: 'seoi3', english: ['to persuade'], entries: [cc('seoi3', 'to persuade')] },
      说: { traditional: '說', simplified: '说', jyutping: 'seoi3', entries: [cc('seoi3', '')], cantonese: ['講'] },
    };
    const result = applyVariantAliases(dict);
    assert.deepEqual(result, { keysAdded: 0, keysMerged: ['說', '说'] });
    assert.deepEqual(dict.說.entries.map((e) => e.id), [60006, 61772, 0]);
    assert.deepEqual(dict.說.entries.flatMap((e) => e.pronunciations.map((p) => p.jyutping)), ['seoi3', 'syut3', 'seoi3']);
    assert.equal(dict.說.traditional, '說');
    assert.deepEqual(dict.说.entries.map((e) => e.id), [60006, 61772, 0]);
    assert.deepEqual(dict.说.cantonese, ['講']);
    // Words.hk 原鍵不動
    assert.deepEqual(dict.説.entries.map((e) => e.id), [60006, 61772]);
    const before = JSON.stringify(dict);
    assert.deepEqual(applyVariantAliases(dict), { keysAdded: 0, keysMerged: [] });
    assert.equal(JSON.stringify(dict), before);
  });

  test('網頁字形的鍵不存在：整條複製，traditional 改成網頁字形', () => {
    const dict = { 温書: { traditional: '温書', simplified: '温书', jyutping: 'wan1 syu1', entries: [wh(123, 'wan1 syu1', '溫習')] } };
    assert.deepEqual(applyVariantAliases(dict), { keysAdded: 1, keysMerged: [] });
    assert.equal(dict.溫書.traditional, '溫書');
    assert.equal(dict.溫書.simplified, '温书');
    assert.deepEqual(dict.溫書.entries.map((e) => e.id), [123]);
  });

  test('簡體別名鍵（traditional 不是鍵本身）與沒有 Words.hk 義項的詞不處理；已有 Words.hk 義項的網頁鍵只補缺少的', () => {
    const dict = {
      内线: { traditional: '內綫', simplified: '内线', entries: [wh(5, 'noi6 sin3', 'x')] },
      説明書: { traditional: '説明書', entries: [cc('syut3 ming4 syu1', 'manual')] },
      脱: { traditional: '脱', entries: [wh(2921, 'tyut3', '甩'), wh(103965, 'tyut3', '除')] },
      脫: { traditional: '脫', entries: [wh(2921, 'tyut3', '甩'), cc('tyut3', 'to shed')] },
    };
    const result = applyVariantAliases(dict);
    assert.deepEqual(result.keysMerged, ['脫']);
    assert.equal(dict.内線, undefined);
    assert.equal(dict.說明書, undefined);
    assert.deepEqual(dict.脫.entries.map((e) => e.id), [2921, 103965, 0]);
  });
});

describe('普粵對照橋接詞條的字面粵拼修正（fixMandarinBridgeReadings）', () => {
  test('把橋接詞條誤填的首個粵語對應詞讀音（如「怎麼會」的 bin1 dou6）修正為字頭本身的粵語字面讀音（zam2 mo1 wui5）', () => {
    const note = '普通話詞彙，對應地道粵語說法：邊度、點解、冇理由、邊會';
    const dict = {
      怎麼會: {
        traditional: '怎麼會',
        simplified: '怎么会',
        jyutping: 'bin1 dou6',
        yale: 'bīn dou',
        cantonese: ['邊度', '點解'],
        english: [note],
        entries: [{ id: 0, pos: '', pronunciations: [{ jyutping: 'bin1 dou6', yale: 'bīn dou' }], defs: [{ yue: '', eng: note, zh: true, egs: [] }] }],
      },
      怎么会: {
        traditional: '怎麼會',
        simplified: '怎么会',
        jyutping: 'bin1 dou6',
        yale: 'bīn dou',
        cantonese: ['邊度', '點解'],
        english: [note],
        entries: [{ id: 0, pos: '', pronunciations: [{ jyutping: 'bin1 dou6', yale: 'bīn dou' }], defs: [{ yue: '', eng: note, zh: true, egs: [] }] }],
      },
      怎麼: {
        traditional: '怎麼',
        jyutping: 'zam2 mo1',
        entries: [{ id: 87421, pos: '代詞', pronunciations: [{ jyutping: 'zam2 mo1', yale: 'zám mō' }], defs: [{ yue: '即係點樣', eng: 'how', egs: [] }] }],
      },
      會: {
        traditional: '會',
        jyutping: 'wui5',
        entries: [{ id: 60001, pos: '動詞', pronunciations: [{ jyutping: 'wui5', yale: 'wúih' }], defs: [{ yue: '可能', eng: 'will', egs: [] }] }],
      },
      'Wi-Fi': {
        traditional: 'Wi-Fi',
        simplified: 'Wi-Fi',
        jyutping: 'mou4 sin3 soeng5 mong5',
        yale: 'mòuh sin séung móhng',
        english: ['普通話詞彙，對應地道粵語說法：無線上網'],
        entries: [{ id: 0, pos: '', pronunciations: [{ jyutping: 'mou4 sin3 soeng5 mong5', yale: 'mòuh sin séung móhng' }], defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：無線上網', zh: true, egs: [] }] }],
      },
    };
    const res = fixMandarinBridgeReadings(dict);
    assert.equal(res.updated, 3);
    assert.equal(dict.怎麼會.jyutping, 'zam2 mo1 wui5');
    assert.equal(dict.怎麼會.entries[0].pronunciations[0].jyutping, 'zam2 mo1 wui5');
    assert.equal(dict.怎麼會.yale, jyutpingToYale('zam2 mo1 wui5'));
    assert.equal(dict.怎么会.jyutping, 'zam2 mo1 wui5');
    // 純西文／省略號模板清空誤填的對應詞讀音
    assert.equal(dict['Wi-Fi'].jyutping, '');
    assert.deepEqual(dict['Wi-Fi'].entries[0].pronunciations, []);
    // 非橋接詞不動，且重跑冪等
    assert.equal(dict.怎麼.jyutping, 'zam2 mo1');
    assert.equal(fixMandarinBridgeReadings(dict).updated, 0);
  });
});
