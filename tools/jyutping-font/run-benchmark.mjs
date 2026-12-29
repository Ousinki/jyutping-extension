#!/usr/bin/env node
/**
 * JHK 粵拼上標字體：真實數據庫（app/assets/dict.db.gz）全量 80/20 盲測與五組引擎對決。
 *
 * 執行：
 *   node --no-warnings=ExperimentalWarning --max-old-space-size=4096 tools/jyutping-font/run-benchmark.mjs [--export-model <path>] [--report-md <path>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createWordCostLookup,
  segmentTextForFullPageRuby,
} from '../../src/content/cantonese-segmenter.js';
import { createToJyutpingLexicon } from '../../src/content/to-jyutping-lite.js';
import {
  loadRealCorpusFromDb,
  countTrainCharReadings,
  evaluatePredictor,
  evaluateHeadwords,
} from './corpus.mjs';
import {
  compileGsubModel,
  simulateGsubShaping,
} from './gsub-compiler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, '../..');

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const pct = (n) => `${(n * 100).toFixed(2)}%`;

function buildViterbiPredictor({ dictionary, wordCostFn, charCountsMap, tjLexicon }) {
  return (text) => {
    const segs = segmentTextForFullPageRuby(text, {
      dictionary,
      getWordCost: wordCostFn,
      getCharReadingCounts: (ch) => charCountsMap.get(ch) || null,
      getContextDetails: (s) => tjLexicon.getWithPhraseFlags(s),
    });
    const out = [];
    for (const seg of segs) {
      if (seg.type === 'text') {
        for (const _ of Array.from(seg.text)) out.push(null);
      } else if (seg.type === 'ruby') {
        for (const c of seg.chars) out.push(c.jyutping || null);
      }
    }
    return out;
  };
}

function serializeGsubModel(model) {
  return {
    mode: model.mode,
    defaultReadings: Object.fromEntries(model.defaultReadings),
    polyphoneVariants: Object.fromEntries(model.polyphoneVariants),
    lockedChars: [...model.lockedChars].sort(),
    lookups: model.lookups.map((lk) => ({
      id: lk.id,
      rules: lk.rules.map((r) => ({
        backtrack: r.backtrack,
        target: r.target,
        lookahead: r.lookahead,
        replacement: r.replacement,
        isLock: !!r.isLock,
      })),
    })),
  };
}

async function main() {
  const t0 = Date.now();
  const dbPath = path.resolve(extRoot, '../app/assets/dict.db.gz');
  const dictPath = path.resolve(extRoot, 'dictionary.json');
  const wordCostsPath = path.resolve(extRoot, 'word-costs.json');
  const triePath = path.resolve(extRoot, 'vendor/to-jyutping/trie.txt');

  console.log('📖 正在從真實數據庫提取評測真值：', dbPath);
  const corpus = await loadRealCorpusFromDb(dbPath);
  const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
  const wordCostsData = JSON.parse(fs.readFileSync(wordCostsPath, 'utf8'));
  const trieText = fs.readFileSync(triePath, 'utf8');

  const wordCostFn = createWordCostLookup(wordCostsData);
  const tjLexicon = createToJyutpingLexicon(trieText);
  const trainCharCounts = countTrainCharReadings(corpus.spokenTrain, 2);

  console.log(
    `✅ 語料載入完成（耗時 ${((Date.now() - t0) / 1000).toFixed(2)}s）：` +
    `spokenTrain=${corpus.spokenTrain.length} 句, spokenTest(20%盲測)=${corpus.spokenTest.length} 句, ` +
    `writtenAll=${corpus.writtenAll.length} 句, headwords=${corpus.headwords.length} 詞`
  );

  // 編譯 4 組字體模型 + 1 組 JS Viterbi 動態規劃上限參照
  const tCompile = Date.now();
  const mDictFirst = compileGsubModel({ spokenTrain: corpus.spokenTrain, dictionary, mode: 'dict-first' });
  const mUnigram = compileGsubModel({ spokenTrain: corpus.spokenTrain, dictionary, mode: 'unigram' });
  const mUnpruned = compileGsubModel({ spokenTrain: corpus.spokenTrain, dictionary, wordCostFn, trieText, mode: 'unpruned' });
  const mPruned = compileGsubModel({ spokenTrain: corpus.spokenTrain, dictionary, wordCostFn, trieText, mode: 'pruned' });
  console.log(`⚙️  四組字體模型編譯完成（耗時 ${((Date.now() - tCompile) / 1000).toFixed(2)}s）`);

  const engines = [
    { name: '1. 傳統詞典首音字體（無口語字頻、無 GSUB）', fn: (s) => simulateGsubShaping(mDictFirst, s) },
    { name: '2. 純單字口語字頻字體（零 GSUB 規則）', fn: (s) => simulateGsubShaping(mUnigram, s) },
    { name: '3. 未剪枝全詞庫 GSUB 字體（無誤劫持防護）', fn: (s) => simulateGsubShaping(mUnpruned, s) },
    { name: '4. JHK 剪枝 + 保護鎖 GSUB 字體（本方案）', fn: (s) => simulateGsubShaping(mPruned, s), isTarget: true },
    {
      name: '5. JS Viterbi + 五級瀑布 <ruby>（動態規劃上限）',
      fn: buildViterbiPredictor({ dictionary, wordCostFn, charCountsMap: trainCharCounts, tjLexicon }),
    },
  ];

  const rows = [];
  let targetBlindReport = null;
  let targetWrittenReport = null;
  let targetHeadwordReport = null;

  for (const eng of engines) {
    const rTest = evaluatePredictor(corpus.spokenTest, eng.fn, 30);
    const rAll = evaluatePredictor(corpus.spokenAll, eng.fn, 10);
    const rWritten = evaluatePredictor(corpus.writtenAll, eng.fn, 20);
    const rHw = evaluateHeadwords(corpus.headwords, eng.fn);
    if (eng.isTarget) {
      targetBlindReport = rTest;
      targetWrittenReport = rWritten;
      targetHeadwordReport = rHw;
    }
    rows.push({
      name: eng.name,
      testExact: pct(rTest.exactAcc),
      testOnsetRime: pct(rTest.onsetRimeAcc),
      allExact: pct(rAll.exactAcc),
      writtenExact: pct(rWritten.exactAcc),
      writtenOnsetRime: pct(rWritten.onsetRimeAcc),
      hwUnambig: pct(rHw.unambiguousAcc),
      hwAll: pct(rHw.exactAcc),
    });
  }

  const totalRules = mPruned.lookups.reduce((acc, lk) => acc + lk.rules.length, 0);
  const totalVariants = [...mPruned.polyphoneVariants.values()].reduce((acc, arr) => acc + arr.length, 0);

  console.log('\n==================== 真實數據庫盲測成績單 ====================');
  console.table(rows);
  console.log(`📊 JHK 剪枝字體模型規模：預設漢字=${mPruned.defaultReadings.size}，破音複合字形=${totalVariants}，鎖定字形=${mPruned.lockedChars.size}，GSUB 總規則數=${totalRules}`);
  for (const lk of mPruned.lookups) {
    console.log(`   - ${lk.id}: ${lk.rules.length} 條規則`);
  }

  console.log('\n🔍 20% 封存盲測集（spokenTest）Top 25 剩餘誤差：');
  targetBlindReport.topErrors.slice(0, 25).forEach((err, idx) => {
    console.log(
      `  ${String(idx + 1).padStart(2, ' ')}. [${err.char}] 真值=${err.expected} vs 字體=${err.actual} (${err.count} 次) 例：${err.sample.slice(0, 34)}`
    );
  });

  const exportPath = argVal('--export-model');
  if (exportPath) {
    const absExport = path.resolve(exportPath);
    fs.mkdirSync(path.dirname(absExport), { recursive: true });
    fs.writeFileSync(absExport, JSON.stringify(serializeGsubModel(mPruned)), 'utf8');
    console.log(`\n💾 已匯出 GSUB 模型至 ${absExport}`);
  }

  const reportMdPath = argVal('--report-md');
  if (reportMdPath) {
    const mdLines = [
      '# JHK 粵拼 OpenType 字體：真實數據庫（`dict.db.gz`）盲測檢驗報告',
      '',
      `- **評測數據源**：\`app/assets/dict.db.gz\`（Words.hk 人工逐字標音真值，\`id < 200000\`）`,
      `- **20% 封存盲測口語集（\`spokenTest\`，未參與任何字頻或規則挑選）**：\`${corpus.spokenTest.length}\` 句（\`${targetBlindReport.totalAnnotated}\` 個標音漢字）`,
      `- **80% 訓練口語集（\`spokenTrain\`）**：\`${corpus.spokenTrain.length}\` 句`,
      `- **現代書面語集（\`eg.z\`）**：\`${corpus.writtenAll.length}\` 句（\`${targetWrittenReport.totalAnnotated}\` 個標音漢字）`,
      `- **《粵典》純漢字規範詞頭**：共 \`${targetHeadwordReport.total}\` 詞（其中單一讀音規範詞頭 \`${targetHeadwordReport.unambiguousTotal}\` 詞）`,
      '',
      '## 一、五組引擎同場盲測對比表',
      '',
      '| 引擎方案 | 口語 20% 盲測（帶調） | 口語 20% 盲測（聲韻） | 口語全集（帶調） | 書面集 `eg.z`（帶調） | 書面集 `eg.z`（聲韻） | 規範詞頭整詞準確率（單音詞頭 / 全部） |',
      '| :--- | :---: | :---: | :---: | :---: | :---: | :---: |',
      ...rows.map((r) => `| ${r.name} | **${r.testExact}** | **${r.testOnsetRime}** | ${r.allExact} | **${r.writtenExact}** | ${r.writtenOnsetRime} | **${r.hwUnambig}** / ${r.hwAll} |`),
      '',
      '## 二、字體 `GSUB` 規則表與字形規模',
      '',
      `- **預設帶音漢字數（\`cmap\` 直接映射）**：\`${mPruned.defaultReadings.size}\` 字`,
      `- **需額外合成的多音複合字形數（\`glyf\` Composite）**：\`${totalVariants}\` 個（加鎖別名字形 \`${mPruned.lockedChars.size}\` 個）`,
      `- **OpenType \`GSUB\` Lookup Type 6 總規則數**：\`${totalRules}\` 條`,
      ...mPruned.lookups.map((lk) => `  - \`${lk.id}\`：\`${lk.rules.length}\` 條`),
      '',
      '## 三、20% 封存盲測集 Top 25 剩餘誤差明細',
      '',
      '| # | 漢字 | 真值讀音 | 字體輸出 | 盲測出現次數 | 真實例句樣本 |',
      '| :---: | :---: | :---: | :---: | :---: | :--- |',
      ...targetBlindReport.topErrors.slice(0, 25).map((e, i) => `| ${i + 1} | \`${e.char}\` | \`${e.expected}\` | \`${e.actual}\` | ${e.count} | ${e.sample.replace(/\|/g, '\\|')} |`),
      '',
    ];
    fs.mkdirSync(path.dirname(path.resolve(reportMdPath)), { recursive: true });
    fs.writeFileSync(path.resolve(reportMdPath), mdLines.join('\n'), 'utf8');
    console.log(`📝 已輸出 Markdown 報告至 ${path.resolve(reportMdPath)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
