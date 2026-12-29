# JHK 浏览器扩展：分词、多音字消歧与悬停交互技术架构文档

本文档完整记录粤语悬浮词典浏览器扩展（`extension/`）在**全网全文注音**、**全网悬停划词**、**翡翠粤语歌词网专项适配**以及**词典悬浮窗定位**四套子系统中的核心算法、数据管线、设计不变量与基准评测数据，作为后续算法迭代与词库维护的唯一工程参照。

---

## 1. 核心设计哲学：两大范式分离

扩展面向两种截然不同的阅读场景，因此将底层词频引擎共用、上层决策目标严格解耦：

| 维度 | 范式 A：整句预分词与注音（Full-Sentence Pre-Segmentation） | 范式 B：光标锚定悬停查词（Cursor-Anchored Dictionary Lookup） |
| :--- | :--- | :--- |
| **适用入口** | 全网「全文注音」（`Alt+R` / 菜单开关）、翡翠歌词网「粤拼上标 / 悬停盲唱」、桥接词字面粤拼离线推导 | 全网普通网页鼠标悬停划词（含精简音标、内嵌注音、完整词典弹窗）、翡翠歌词网「原版」标签页 |
| **首要目标** | **整句分词边界与上下文多音字读音最高准确率**，输出互不重叠的 `<ruby>` 序列 | **粤语词典词条高召回与零误拆**：优先命中本地词库已收录词条（含普粤对照词），辅以左侧子词筛选栏下钻单字/子词 |
| **未收录词策略** | 全网版仅切分词库已收录词与单字（拒绝假词黏合）；翡翠版额外允许「繁简双跑 ICU 共识 + 非虚词过滤」聚合自然实词组（如 `口中`、`聲聲`） | 仅返回 `dictionary.json` 已收录词头，保证弹窗必有权威本地释义 |
| **普粤桥接词策略** | **严格剔除出分词词图（DAG）**，防止桥接词污染粤文分词或覆盖粤语本词 | **仅在光标起点 `k = 0` 作为查询覆盖层开放**，既支持直查 `冰淇淋 → 雪糕`、`怎麼會 → 點解/邊會`，又绝不作为后缀反客为主拆散前词（如 `宏大的主题` 保住 `宏大`） |
| **核心代码** | `src/content/cantonese-segmenter.js`（`segmentTextForFullPageRuby`）<br>`src/content/feitsui-enhancer.js`（`segmentLyricLineWithDictionary`） | `src/content/cantonese-segmenter.js`（`lookupWordAtCursor`、`extractSubwordCandidates`）<br>`src/content/dom.js`（`scanInlineText`、`getAccurateOffset`） |

---

## 2. 离线数据资产与构建管线

所有分词与消歧均在客户端本地完成（零第三方网络依赖、零推理延迟）。相关数据资产及其生成脚本如下：

```mermaid
flowchart TD
  AppDB["app/assets/dict.db.gz (Words.hk + 开放粤语词典)"] --> SyncScript["scripts/sync-app-dictionary.js"]
  AppDB --> CharScript["scripts/build-char-readings.js"]
  Rime["rime-cantonese essay-cantonese.txt (CC BY 4.0)"] --> CostScript["scripts/build-word-costs.js"]
  Jieba["jieba extra_dict/dict.txt.big (MIT)"] --> CostScript
  CanCLID["npm: to-jyutping (BSD-2-Clause)"] --> VendorScript["scripts/vendor-to-jyutping.js"]

  SyncScript --> DictJSON["dictionary.json (282,185 键, 含异体字别名与桥接词字面粤拼)"]
  CharScript --> CharJSON["char-readings.json (4,138 字残差条件口语字频, 79 KB)"]
  DictJSON --> CostScript
  DictJSON --> CharScript
  CostScript --> CostJSON["word-costs.json (108,627 词量化对数代价, 1.0 MB / 547 KB zip)"]
  CostJSON --> CharScript
  VendorScript --> TrieTXT["vendor/to-jyutping/trie.txt (Aho-Corasick 短语词表, 379 KB)"]
  TrieTXT --> CharScript
```

### 2.1 各资产职责与维护命令

1. **`dictionary.json`**（主词库，Git 忽略，打包进发布 ZIP）：
   - 由 `scripts/sync-app-dictionary.js` 维护，包含 8 个幂等步骤：
     - 步骤 1 至 4：同步 App 端《粤典》（`id < 200000`）与《开放粤语词典》（`id >= 400000`）词条、修复旧格式 `[粵]` 标记与错位词头。
     - 步骤 5：为「普通话词汇，对应地道粤语说法：…」桥接词条标记 `zh: true`。
     - 步骤 6：执行 `app/tools/dict_release/data/compliance_rules.json` 合规过滤。
     - 步骤 7（`applyVariantAliases`，可单独运行 `--variants-only`）：将《粤典》标准字形（`説`、`温`、`麪`、`衞`、`綫`、`裏`、`牀`、`揾` 等 20 组纯字形异体对）同步挂载到网页常用字形（`說`、`溫`、`麵`、`衛`、`線`、`裡`、`床`、`搵`）及其简体别名键下，排在 CC-Canto 补充义项之前。
     - 步骤 8（`fixMandarinBridgeReadings`，可单独运行 `--fix-bridge-readings`）：修复历史 21,060 条普粤桥接词条误填首个粤语对应词读音的问题（如 `怎麼會` 曾填 `邊度` 的 `bin1 dou6`、`看電影` 曾填 `睇戲` 的 `tai2 hei3`、`一杯` 曾填 `shot` 的 `sot1`），调用 `resolveLiteralJyutping` 重新推导字头本身的准确粤语字面读音（`怎麼會 / 怎么会 → zam2 mo1 wui5`），并将 `Wi-Fi`、`⋯得要死` 等非纯汉字模板的假读音清空。
   - 单独增量维护命令：

     ```bash
     node --max-old-space-size=8192 scripts/sync-app-dictionary.js --variants-only --fix-bridge-readings
     ```

2. **`word-costs.json`**（108,627 个词典规范词头的量化负对数概率表）：
   - 构建命令：`npm run build:word-costs`（执行 `scripts/build-word-costs.js`）。
   - 词频融合公式（归一至每 $10^8$ token 出现率 $r(w)$，粤语语料优先、通用繁体语料折算 `0.75` 权重）：
     $$r(w) = \max\left( \frac{c_{\text{rime}}(w)}{N_{\text{rime}}} \times 10^8,\; 0.75 \times \frac{c_{\text{jieba}}(w)}{N_{\text{jieba}}} \times 10^8 \right)$$
   - 量化负对数概率代价（整数存储，桶式倒排压缩）：
     $$\text{cost}(w) = \operatorname{clamp}\left(20,\; 220,\; \operatorname{round}\left(-10 \ln \frac{r(w)}{10^8}\right)\right)$$
   - 未命中语料时的三级先验基线（`defaults: [184, 150, 203]`）：
     - 单字默认代价：`184`（对应 $1.0 / 10^8$）
     - 《粤典》人工编纂多字词保底上限：`150`（对应 $30 / 10^8$，保证纯粤语口语词如 `抵到爛`、`走寶`、`𠺘口` 即使未出现在书面语料中也不会被单字拆散）
     - 零语料佐证的 `id = 0` 补充多字词代价：`203`（对应 $0.15 / 10^8$，天然抑制像 `中聲` 这样两个高频单字 `81 + 83 = 164 < 203` 拼凑出的低频生僻词条）

3. **`char-readings.json`**（4,138 个汉字在《粤典》例句中的**残差条件单字读音分布**，`79 KB`）：
   - 构建命令：`npm run build:char-readings`（执行 `scripts/build-char-readings.js`）。
   - **残差条件统计（Residual-Conditioned Counting）**：仅统计整句经 Viterbi 分词后确实落单（`len === 1`）且未被 `to-jyutping` 多字短语（`isPhrase === true`）覆盖的位置，并以 `0.05×` 全量边际字频做平滑与同分决胜（纯复合词字自动回退至边际字频）。彻底解决黏着复合词词素（如 `行為 hang4 wai4`、`生活 sang1`、`企業 kei2`）淹没独立单字口语真值（`行 haang4`、`為 wai6`、`生 saang1`、`企 kei5`、`請 ceng2`）的系统性偏差。
   - 仅收录出现至少 2 次的读音，自动合并异体字计数（如 `説 ↔ 說`）；运行时对简体字通过 `dictionary[ch].traditional` 自动回溯繁体字频。

4. **`vendor/to-jyutping/trie.txt`**（CanCLID 上下文多音字短语词表）：
   - 构建命令：`npm run vendor:to-jyutping`（执行 `scripts/vendor-to-jyutping.js`）。
   - 由轻量运行时 `src/content/to-jyutping-lite.js` 构建 Aho-Corasick 自动机，提供 `getWithPhraseFlags(text)` 接口，输出 `{ char, reading, isPhrase }`，严格区分**多字短语上下文命中**（`isPhrase: true`，如 `銀行 → hong4`、`開會 → wui2`）与**单字默认书面读音**（`isPhrase: false`，如单字 `坐 → zo6`、`嘩 → waa1`）。

---

## 3. 核心算法与关键不变量

### 3.1 连续汉字串 Viterbi 最小代价切分（`viterbiSegmentRun`）

对任意连续 CJK 码位序列 $c_0 c_1 \dots c_{n-1}$（使用 `Array.from` 按 Unicode 码位迭代，完整兼容 `U+20000` 至 `U+2FA1F` 扩展 B 区粤语字如 `𠺘`、`𠮶`、`𡃁`、`𠿪`、`𨋢`），自右向左动态规划求最小总代价路径（等价于最大联合概率 $\arg\max \prod P(w_i)$）：

$$\text{dp}[k] = \min_{1 \le L \le \min(8,\, n-k)} \Big( \text{wordCost}(c_{k..k+L}) + \text{dp}[k + L] \Big), \quad \text{dp}[n] = 0$$

- **词表隔离与伪复合词过滤不变量**：
  - `entryOf(w)` 遇到 `isMandarinBridgeEntry(raw) === true` 时一律返回 `null`，从根源杜绝 21,060 条普粤桥接词进入整句词图；
  - `isExcludedSentenceCompound(w, run, k)` 在整句预分词词图中排除高频组合型伪复合词 `嘅嘢`（词条记收缩变调 `ge2 je5`，句中绝大多数为 `嘅 ge3 + 嘢 je5`）以及非都市义的 `都會 / 都会`（词条仅记名词 `dou1 wui6`，仅在前后邻字为 `大都會`、`國際都會`、`新都會`、`都會區` 时保留复合词，其余切为 `都 dou1 + 會 wui5`）。悬停划词 `lookupWordAtCursor` 不启用此过滤，保持 `100.00%` 词头直查。
- **无语料降级兜底**：仅在 `word-costs.json` 尚未完成懒加载的极端瞬间，启用繁简双跑 `Intl.Segmenter` 词界撕裂惩罚（撕裂共识词界时，《粤典》词条 `+25`、补充词条 `+180`）。

### 3.2 多音字消歧五级瀑布（`segmentTextForFullPageRuby` & `chooseCharReading`）

切分出词块后，按以下优先级确定每个汉字的唯一粤拼（不再展示原站未消歧的多音斜杠或红点）：

1. **翡翠原站交叉校验（仅翡翠歌词页且存在原站罗马音时）**：
   - 多字词在词典多个读音中选取与原站音标吻合度最高的一组（`chooseWordReading`）；
   - 单字若原站音标落在本地合法候选集内则优先采纳（保留歌词押韵或文读传统，如《季候風》中 `聲 sing1`），若原站漏标声调（如 `wui`）则在同声韵候选中取最高频声调（`wui5`）。
2. **多字词词典读音与 `id = 0` 补充词条音节校准（`calibrateSupplementSyllables`）**：
   - 人工审校词条（`id > 0`：《粤典》与《开放粤语词典》）直接采用词典词组读音；存在多组词组读音时，以 `to-jyutping` 上下文读音做决胜投票；
   - 未经人工审校的 `id = 0` 补充多字词条（保留 `<ruby data-word="...">` 词组分组不拆散，如 `研究生院`、`微生態`），逐字校准罕见异调：若 `to-jyutping` 在该位命中多字短语（`isPhrase === true`）则采用短语读音（如 `成個 → seng4 go3`、`朝朝 → ziu1 ziu1`、`呢樣 → ni1 joeng6`），否则当残差字频表首选读音以 $\ge 8$ 倍（且 $\ge 10$ 次）压倒补充词条读音时校准为首选读音（自动修正 `㗎喇 → gaa3 laa3`、`唔會 → m4 wui5`、`嚟㗎 → lai4 gaa3`、`㗎啦 → gaa3 laa1`、`過嚟 → gwo3 lai4`、`畀佢 → bei2 keoi5`，同时绝不触碰差距 $< 8$ 倍的文白异读如 `生 sang1/saang1`、`行 hang4/haang4`）。
3. **单字句法位置消歧（`resolvePositionalCharReading`）**：针对口语字频表与书面语结构分布相反的 5 类高频语法虚词与敬辞（仅当其被切分为独立单字时触发）：
   - 纯书面语境（`isWrittenChineseContext`）下的敬辞 `請 / 请`（支持句首与分句首）→ `cing2`（不影响粤语口语 `請你食飯 ceng2`）；
   - 分句末语气词 `吧`（前邻汉字、后非汉字）→ `baa6`（避免被口语例句中的 `酒吧 baa1` 主导）；
   - 分句末疑问词 `呢`（前邻汉字、后非汉字）→ `ne1`（避免被指示代词 `呢本 ni1` 主导）；
   - 纯书面语境下的分句末 `嗎` → `maa1`、动词后动态助词 `着 / 著` → `zoek6`（完全不影响粤语口语 `唔着鞋 zoek3`）。
4. **`to-jyutping` 真短语上下文（`isPhrase === true`）**：当该单字在原句中被 `to-jyutping` 的多字短语词条覆盖且读音属于本地合法候选时采信（解决词库未收录短语中的多音字，如 `什錦 → zaap6`）。
5. **《粤典》残差条件口语字频优先（`char-readings.json`）**：当 `isPhrase === false` 时**拒绝** `to-jyutping` 的单字书面默认音，优先采用 `char-readings.json` 中独立单字最高频口语读音（保护 `坐 co5`、`嘩 waa3`、`返 faan1`、`行 haang4`、`為 wai6`、`生 saang1`、`企 kei5`）。

### 3.3 全网悬停划词的「非自拆不变量」与跨节点 DOM 扫描

1. **跨碎片节点行内文本扫描（`scanInlineText` in `src/content/dom.js`）**：
   - AI 流式输出（Gemini、ChatGPT）与富文本网页常把同一个词拆在相邻 `Text` 节点或行内 `<span>` 中（如 `#text("...研究") + #text("者们...")`）。
   - `scanInlineText(startTextNode, startOffset, 24)` 在同一块级容器内向右跨越相邻文本节点与非块级行内元素（遇到 `<p>`、`<div>`、`<li>`、`<br>`、`<ruby>` 或插件自身 UI 立即停止），拼接连续文本并提供 `resolveEnd(charLen)` 精确反查终点 `{ node, offset }` 交由 `Range` / `CSS.highlights` 跨节点高亮。
2. **Zhongwen / Yomitan 非自拆不变量（`lookupWordAtCursor`）**：
   - 光标处候选前缀 $p = c_{0..L}$ 的总评分为 $\text{wordCost}(p) + \text{remCost}[L]$（其中普粤桥接词仅在 $k=0$ 赋予查询代价 `BRIDGE_CURSOR_COST = 110`）。
   - 从最长候选向下比较：若当前最长候选 $p$ 属于已编纂/有语料佐证词条（`isAttestedOrCurated`），**仅当更短候选 $q = c_{0..s}$ ($s < L$) 的后续最优路径真正跨越 $L$ 与后文组成重叠词**（`crossesBoundary(s, L) === true`，如 `研究|生命` 跨越 `研究生` 词尾、`好|冇癮` 跨越 `好冇` 词尾）时才让位，**绝不退化为 $p$ 自身的单字碎片**。

### 3.4 翡翠歌词网的「繁简双跑 ICU 共识 + 封闭类虚词过滤」

- 浏览器内置 `Intl.Segmenter('zh', { granularity: 'word' })` 词表偏重简体（单独跑繁体会把 `分開` 误拆成 `分 / 開`），且会按排版习惯把语法虚词黏合成非词块（如 `還說`、`誰能`、`的是`、`都在`、`就有`、`笑了`）。
- `feitsui-enhancer.js` 采用双重过滤：
  1. **繁简共识（`getAgreedIcuSegmentation`）**：原句按繁体跑一次 ICU、逐字转简体再跑一次 ICU，仅保留两边完全一致的多字区间 `agreedSpans`。
  2. **封闭类虚词拦截（`ICU_UNRECORDED_GRAMMAR_CHAR_RE`）**：对词库未收录（`!entry`）的 ICU 多字区间，若包含 `的/了/得/着/過/是/在/有/都/就/又/還/我/你/他/誰/能/會/要/想` 等封闭类语法虚词/代词/助动词则一律拒绝合成，仅允许纯实词自然词组与叠字（如 `口中`、`聲聲`、`情動`）以 `charSum - 8` 的微弱优势聚合（绝不抢夺真实词典词条如 `走寶`），悬停时由 `buildFeitsuiFallbackEntry` 按需异步请求英文翻译兜底。

### 3.5 悬浮窗同行方向一致性与渐隐折叠（`popup-placement.js`）

- **按行选边（与单词内容长度解耦）**：在 `computeAnchoredPlacement` 中引入舒适折叠阅读高度 `comfortableHeight = 240`（可容纳书布词头 + 粤拼 + 约 3 条释义）。只要当前行下方可用空间 $\ge 240\text{px}$，整行所有词条（无论短词 `纏綿` 还是多义长词 `要`）统一置于下方，长词条以 `maxHeight = min(ceiling, spaceBelow)` 收折并启用 `.jy-more-below` 底部 `48px` 多段光学渐隐遮罩与 `.jy-col-more-below::after` 居中向下折叠微标；当该行靠近视口底缘（下方 $< 240\text{px}$ 且上方 $\ge 240\text{px}$）时，整行短词与长词统一翻至上方。
- **同行迟滞锁定（`resolveSameLineLock` + `lockMinHeight = 180`）**：记录最近一次完整弹窗所在行的文档垂直中心 `docMidY`；在同一视觉行横向扫词（含跨空格短暂收起 `2200ms` 宽限期内）时传入 `lockSide`，在 `180px` 至 `240px` 迟滞带内锁定方向，彻底消除同行字框微差引起的上下跳动。

### 3.6 全文注音无损复制渲染与多语种 DOM 卫生（借鉴 `CanCLID/inject-jyutping`）

- **伪元素无损复制（`data-rt` + `::after`）**：`injectRubyAnnotations` 生成 `<rt lang="yue-Latn" data-raw-jp="..." data-rt="...">` 且保持 `rt.textContent` 为空，由宿主样式表与 `popup.css` 中的 `ruby.jyutping-ruby-injected > rt::after { content: attr(data-rt); }` 渲染注音。用户在开启全文注音的网页上框选复制（`Cmd+C` / `Ctrl+C`）时，剪贴板仅包含纯净汉字原文，绝不夹杂拼音字母；同时切换粤拼/耶鲁或声调样式时可通过 `data-raw-jp` 原地即时刷新 `data-rt`。
- **日韩越汉字与矢量图形隔离（`shouldSkipFullPageRubyElement` in `src/content/dom.js`）**：`TreeWalker` 与 `MutationObserver` 统一跳过 `<svg>`、`<math>` 子树，并向上查找最近一层非空 `[lang]` 祖先——若主语言子标签为 `ja`、`ko`、`vi`（或 `jpn`、`kor`、`vie`）则自动跳过，防止在 X 时间线、维基百科等多语页面误给日语汉字、韩语汉字或越南语字喃注粤拼；若外语容器内部显式嵌套了 `lang="yue"` 或 `lang="zh-*"` 引用块，则照常注音。
- **扩展 B 区动态监听**：`startRubyObserver` 统一采用含代理对范围的 `CJK_CHAR_RE` 检测新增与变更文本节点，兼容 `𠺘`、`𠮶`、`𡃁`、`𨋢` 等粤语扩展汉字。

---

## 4. 大规模实测基准数据（56,135 句 / 50.1 万字人工标注真值）

评测语料提取自 `app/assets/dict.db.gz` 中《粤典》全部带人工逐字粤拼标注的去重例句：

- **粤语口语集（`eg.y`）**：全量 **55,292 句（494,015 字）**；长句集（$\ge 3$ 汉字）**47,867 句（479,214 字）**
- **现代书面语集（`eg.z`）**：全量 **843 句（7,090 字）**；长句集（$\ge 3$ 汉字）**795 句（6,994 字）**

| 评测引擎（无原站音标纯算法盲测，长句集 $\ge 3$ 字） | 口语集 `eg.y` 精确带调 | 口语集 `eg.y` 声韵无调 | 书面集 `eg.z` 精确带调 | 书面集 `eg.z` 声韵无调 |
| :--- | :---: | :---: | :---: | :---: |
| 旧版贪婪最长匹配基线（升级前） | `94.81%` | `97.22%` | `90.63%` | `93.90%` |
| 开源对照：`CanCLID/inject-jyutping`（`to-jyutping@3.1.2`） | `96.92%` | `98.86%` | `95.81%` | `98.65%` |
| 第一代 Viterbi 引擎（未做残差字频与 `id=0` 校准前） | `97.16%` | `99.07%` | `96.01%` | `98.84%` |
| **全网「全文注音」（`cantonese-segmenter.js` 当前生产版）** | **`97.79%`**（468,622 字） | **`99.22%`** | **`95.91%`**（6,708 字） | **`98.74%`** |
| **翡翠歌词逻辑（`feitsui-enhancer.js` 当前生产版盲测）** | **`97.79%`**（468,648 字） | **`99.22%`** | **`95.90%`**（6,707 字） | **`98.73%`** |

- **全量 501,105 字集（含 1–2 字短句）表现**：口语集 `eg.y` 精确带调同样达 **`97.79%`**（`483,084 / 494,015` 字，声韵无调 **`99.22%`**），较升级前累计消除超过 **3,000 处**口语声调误标（总错误率下降约 `22%`）。
- **词典直查保留率（`lookupWordAtCursor`）**：
  - 《粤典》52,988 个纯汉字规范词头直查命中率：**`100.00%`**（`52,988 / 52,988`）
  - 普粤对照 20,502 个纯汉字桥接词头直查命中率：**`100.00%`**（`20,502 / 20,502`）
- **单页性能与体积**：
  - 48,702 句全量分词+消歧总耗时约 `2.4s`（平均单句 `< 0.05ms`）；
  - `word-costs.json` + `char-readings.json` + `trie.txt` 均按需懒加载，未开启全文注音的后台标签页零额外请求。

---

## 5. 剩余误差分布与后续迭代路线图

目前口语集剩余约 `2.84%` 声调误差（声韵准确率已达 `99.07%`，即 99% 以上声母韵母完全正确，差异主要在声调）主要集中在以下三类高阶语言现象，可作为下一阶段迭代方向：

1. **粤语名词化与熟语口语高升变调（Pinjam 变调，约占剩余误差 45%）**：
   - 同一词素在特定搭配中读第 2 声变调、在字面义读本调（如 `啃骨頭 hang2` vs `你啃啦 kang2`、`砸死 zaak3` vs `砸住痛 zaak6`、`出面 min2` vs `見面 min6`）。
   - *迭代方向*：从《粤典》4.8 万句 `eg.y` 中自动挖掘高频 `2-gram / 3-gram` 变调搭配小表（预计 `< 30 KB`）注入 `to-jyutping` 短语层。
2. **同形异义单字动词/量词（约占剩余误差 30%）**：
   - 如 `烘麪包 hong3` vs `暖爐烘乾 hung3`、`一擔柴 daam3` vs `擔水 daam1`，需依赖前后宾语/量词搭配消歧。
   - *迭代方向*：引入轻量级左右邻字互信息（PMI collocation table）对 Top 50 高频多音单字做上下文窗口打分。
3. **App 端 SQLite 词库同步异体字映射（跨端一致性）**：
   - 目前扩展端已通过 `sync-app-dictionary.js` 第 7 步支持 `說→説`、`溫→温`、`麵→麪` 等 20 组异体字查询；后续可在 `app/` 端 `dict.db` 构建管线中同步建立 `variant_map_trad`，实现 Flutter App、Web 与 Extension 三端异体字检索完全对齐。
