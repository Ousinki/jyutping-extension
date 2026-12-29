# JHK 瀏覽器擴展「粵文（`yue`）」介面語言與智能目標語言解耦設計規格

- **日期**：2026-12-25
- **範圍**：`/Volumes/ExternalSSD/Projects/jyut/extension/`（Manifest V3 Chrome / Edge 擴展）
- **狀態**：待用戶確認（Design Review）

---

## 1. 背景與設計意圖（Intent & Why）

作為專注於粵語學習與日常查閱的詞典擴展，**JHK粵語詞典** 目前支援五種介面語言（`繁體中文`、`简体中文`、`English`、`日本語`、`한국어`），但尚未提供以地道香港粵語口語書寫的 **「粵文」（`yue`）** 介面。

新增「粵文」介面有兩層價值：

1. **母語者親切感與文化認同**：香港及粵語母語用戶可以用最自然、得體的日常粵文閱讀所有功能說明、按鈕與提示。
2. **學習者沉浸式環境**：進階粵語學習者可將擴展切換為全粵文介面，並由 AI 像香港本地老師一樣用廣東話口語拆解詞義與用法。

同時，現有架構將多處「翻譯 / AI 目標語言」直接硬綁定在右上角 `uiLang` 上。引入 `yue` 時若不解耦，會導致「把粵語段落再翻譯成粵語」或「點 `[粵]` 釋義徽章把粵語翻成粵語」的無效行為；若完全拆散讓用戶逐項手動設定，又會令普通用戶操作過於繁瑣。因此本設計採用 **「智能跟隨預設（`auto`）+ 按需單獨覆蓋」** 方案（方案 A）。

---

## 2. 目標、非目標與反目標（Goals, Non-Goals & Anti-Goals）

### 目標（Goals）

1. 在語言選單（排於 `繁體中文` 正下方）新增 **`粵文`（語言代碼 `yue`）**，覆蓋擴展內所有 UI 介面、右鍵選單、懸浮窗按鈕與提示、生詞本、練習頁、最新功能頁、學習導航頁、授權與私隱頁及書布主題名稱。
2. 在不觸犯 Chrome Web Store `_locales/` 目錄白名單限制的前提下，提供完整的粵文 JSON 詞庫載入與回退機制。
3. 在「AI 語境翻譯」區新增 **「AI 解說語言」（`aiExplainLang`）** 下拉選單（預設 `auto` 跟隨介面語言；`yue` 介面下預設以地道粵語口語講解，亦可單獨指定其他語言）。
4. 在「段落與全文翻譯」區新增 **「翻譯對照語言」（`contrastTargetLang`）** 下拉選單（預設 `auto`：其他介面跟隨介面語言，`yue` 介面下自動以 **繁體書面語 `zh-Hant`** 作為對照語言，絕不發生「粵譯粵」；亦可單獨指定簡體中文、英文、日文、韓文），並同步作用於段落雙向翻譯、Telegram 氣泡翻譯及詞典 `[粵]` 釋義機器翻譯。

### 非目標（Non-Goals）

- 本次不修改 `app/`（Flutter iOS/macOS 客戶端）與 `web/`（`jyut.hk` 官網）。
- 不更改 `manifest.json` 的 `default_locale`（維持 `zh_TW`）及 Chrome 商店安裝包元數據語言列表。

### 反目標（Anti-Goals）

- **嚴禁** 在 `_locales/` 下建立 `_locales/yue/` 或 `_locales/zh_HK/`（Chrome Web Store 與未封裝載入會因非標準 Chrome locale 代碼直接拒絕）。
- **嚴禁** 在任何翻譯路徑中出現源語言與目標語言同為粵語（`yue -> yue`）的無效請求。
- **嚴禁** 使用生硬機翻偽粵語或粗俗俚語；所有粵文 UI 文案須為自然、簡潔、得體的香港日常粵語（繁體粵字，如 `撳兩下 Shift`、`搵唔到讀音`、`已經加咗入生詞本`、`收起`、`唔該先填 API Key`）。

---

## 3. 方案比較與選定決策（Approaches）

| 方案 | 做法 | 取捨評估 | 結論 |
| :--- | :--- | :--- | :--- |
| **方案 A（選定）** | **智能跟隨 + 可單獨覆蓋**：新增 `aiExplainLang`（預設 `auto` 跟隨介面，`yue` 時用粵語口語解說）與 `contrastTargetLang`（預設 `auto`，`yue` 時自動轉繁體書面語對照），均可單獨覆蓋。 | 95% 用戶切右上角即開箱可用，徹底杜絕「粵翻粵」，同時保留沉浸式學習者指定英文 / 簡體對照的自由度；僅增加兩個預設為 `auto` 的下拉框。 | **採用** |
| **方案 B** | 純底層自動分流，不增加任何下拉框。 | 設定頁最簡，但英文 / 簡體母語學習者在開啟粵文介面時無法將翻譯對照或 AI 解說改回母語。 | 不採用 |
| **方案 C** | 右上角只管 UI 外殼，底下 4 處功能各自獨立選目標語言、互不跟隨。 | 控制最細，但普通用戶切換英文 / 日文介面後還需逐張卡片改設定，體驗割裂。 | 不採用 |

---

## 4. 架構與詳細設計（Architecture & Detailed Specification）

### 4.1 語言代碼、目錄結構與載入路由

- **支援介面語言有序列表**：`['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']`（未設定時預設仍為 `'zh-HK'`，保持向後兼容）。
- **檔案存放位置**：
  - 現有五語維持 `_locales/{zh_TW,zh_CN,en,ja,ko}/messages.json`。
  - 新增粵文詞條檔：`locales/yue/messages.json`（結構與 `_locales/zh_TW/messages.json` 完全一致：`{ "<key>": { "message": "..." } }`，涵蓋 `zh_TW` 全部 ~450 個鍵）。
- **統一 URL 解析規則 `localeMessagesPath(lang)`**：
  - `lang === 'yue'` → `'locales/yue/messages.json'`
  - `'zh-HK'` → `'_locales/zh_TW/messages.json'`
  - `'zh-CN'` → `'_locales/zh_CN/messages.json'`
  - `'en' | 'ja' | 'ko'` → `'_locales/<lang>/messages.json'`
  - 未知值回退至 `'_locales/zh_TW/messages.json'`；若 `yue` 個別新增鍵缺失，執行期回退至 `zh_TW` 對應鍵。
- **打包與資源暴露**：
  - `scripts/package.sh`：將 `locales/` 加入壓縮清單，並新增校驗確保 `locales/yue/messages.json` 存在且 JSON 合法，同時校驗 `_locales/` 下不含 `yue`。
  - `manifest.json`：`web_accessible_resources` 加入 `"locales/yue/messages.json"`（供需要動態讀取的頁面安全存取）。

### 4.2 全站 UI 表面粵文化清單

1. **設定頁（`options.html` + `options.js`）**：
   - 頂欄 `#langToggle` 在 `<option value="zh-HK">繁體中文</option>` 下方加入 `<option value="yue">粵文</option>`。
   - `options.js` 的 `loadLanguage(lang)` 改用 `localeMessagesPath(lang)`；內聯動態文案（帳號登入狀態、雲端同步提示、意見反饋表單、快捷鍵未設定提示、書布每日輪換提示等）補齊 `'yue'` 分支。
2. **書布版本名稱（`bookcloth-editions.js`）**：
   - 7 款書布的 `names` 物件補齊 `yue` 鍵（`酒紅`、`維港靛`、`松綠`、`普洱`、`茄紫`、`墨`、`素麻`），確保書布選擇器在 `yue` 下正確顯示繁體名稱而非回退英文 id。
3. **最新功能頁（`whats-new.html` + `whats-new.js`）**：
   - `SUPPORTED_LANGS` 加入 `'yue'`（排第二位），`HTML_LANG.yue = 'yue-Hant-HK'`，頂欄自訂語言下拉選單 `#langPanel` 加入 `粵文` 選項，`loadMessages('yue')` 指向 `locales/yue/messages.json`。
4. **工具列與網頁右鍵選單（`context-menus.js` + `background.js`）**：
   - `SUPPORTED_UI_LANGS` / `resolveUiLang` 支援 `'yue'`，`loadMenuTranslator('yue')` 讀取 `locales/yue/messages.json`（如 `暫停 JHK粵語詞典`、`懸浮窗樣式`、`成頁粵語注音`、`成頁自動翻譯`、`加落生詞本`、`打開生詞本`、`設定...`）。
5. **網頁查詞懸浮窗與內聯提示（`src/content/index.js`、`src/shared/dict-text.js`、`src/content/zh-translations.js`、`src/content/feitsui-enhancer.js`、`src/content/telegram-enhancer.js`）**：
   - `normalizeUiLang` 保留 `'yue'`（不再歸併成 `'zh-HK'`）。
   - `popupI18n.yue`、`toastI18n.yue`、`POS_TRANSLATIONS[*].yue`、`NO_DEFINITION.yue`（`'暫時未有解釋，可以查讀音'`）補齊地道粵文。
   - `isChineseUiLang(uiLang)`：對 `'yue'` 回傳 `true`；`wantsSimplified('yue')` 回傳 `false`。因此在未手動改動離線釋義設定時，離線雙語對譯維持繁體中文（不會誤跳成英文或簡體）。
   - Feitsui 歌詞工具列與 Telegram 頂欄按鈕跟隨 `yue` 顯示繁體粵文提示。
6. **生詞本與練習頁（`wordbook.js`、`spelling.js`）及其他獨立頁（`roadmap.js`、`data-licence.html`、`privacy-policy.html`）**：
   - `wordbook.js` 與 `spelling.js` 的 `normalizeLang` 支援 `'yue'`，並在 `i18nStrings` / `I18N` 補齊完整 `'yue'` 詞典（缺鍵自動回退 `'zh-HK'`）。
   - `roadmap.js` 載入 `locales/yue/messages.json`，資源卡片標題/簡介若無獨立 `yue` 欄位則平滑回退 `zh-HK`。
   - `data-licence.html` 與 `privacy-policy.html` 識別 `uiLang === 'yue'` 時套用粵文介面標題與導航文案（法務條款正文保持嚴謹繁體書面語或提供清晰粵文導言，避免曲解法例原意）。

### 4.3 智能目標語言解耦（方案 A 核心邏輯）

抽離共用純函式模組 `src/shared/target-lang-Preferences.js`（或 `src/shared/lang-preferences.js`，供 `options.js`、`background.js`、`src/content/`、`wordbook.js` 與單元測試共用）：

#### A. 翻譯對照語言 `contrastTargetLang`（儲存於 `chrome.storage.sync.contrastTargetLang`，預設 `'auto'`）

- **UI 位置**：置於 `options.html`「段落與全文翻譯」（`#sec-paragraph`）卡片內，下拉選項為：
  - `auto`：自動跟隨介面（粵文介面預設繁體書面語）
  - `zh-Hant`：繁體中文（書面語）
  - `zh-Hans`：簡體中文
  - `en`：英文（English）
  - `ja`：日文（日本語）
  - `ko`：韓文（한국어）
- **解析規則（兼顧現有 `zh-HK` 向下兼容與顯式覆蓋一致性）**：
  1. 若 `contrastTargetLang` 為用戶顯式選擇的語言（`'zh-Hant' | 'zh-Hans' | 'en' | 'ja' | 'ko'`），所有對照翻譯場景（段落雙向翻譯、Telegram 氣泡翻譯、`[粵]` 釋義機器翻譯）統一直接回傳該值（其中 `'zh-Hant'` 對應 `[書]` 繁體書面語徽章，`'zh-Hans'` 對應 `[普]` 簡體中文徽章）。
  2. 若 `contrastTargetLang === 'auto'`：
     - `uiLang` 為 `'en' | 'ja' | 'ko'` → 回傳 `'en' | 'ja' | 'ko'`。
     - **詞典 `[粵]` 釋義機器翻譯**（`resolveYueDefTargetLang`，我的技術決策：保持現有 `zh-HK` 預設 `[書]` 繁體書面語不變）：
       - `uiLang === 'zh-HK'` 或 `'yue'` → `zhScript === 'hans' ? 'zh-Hans' : 'zh-Hant'`（預設繁體書面語 `[書]`，絕不輸出 `'yue'`）。
       - `uiLang === 'zh-CN'` → `zhScript === 'hant' ? 'zh-Hant' : 'zh-Hans'`。
     - **段落雙向翻譯與 Telegram 氣泡翻譯**（`resolveContrastTargetLang`，我的技術決策：保持現有 `zh-HK` 單元測試契約不變，`yue` 介面預設繁體書面語）：
       - `uiLang === 'yue'` → `zhScript === 'hans' ? 'zh-Hans' : 'zh-Hant'`（預設繁體現代標準漢語書面語，絕不輸出 `'yue'`）。
       - `uiLang === 'zh-HK'` 或 `'zh-CN'` → 維持既有行為（`zhScript === 'hant' ? 'zh-Hant' : 'zh-Hans'`）。
- **生效範圍**：
  1. **段落與全文雙向翻譯**（`resolveParagraphTranslationPlan`）：當原文識別為粵語（`register === 'cantonese'`）時，翻譯為 `resolveContrastTargetLang(...)`；當原文為外語 / 普通話 / 書面語時，照常翻譯為地道粵語（`targetLang: 'yue'`）。
  2. **Telegram 氣泡內聯翻譯**（`resolveTelegramTargetLang`）：接受 `contrastTargetLang` 參數並委託上述規則。
  3. **詞典 `[粵]` 釋義機器翻譯**（`background.js` `translateYueDefinitions` / `handleContextualDefinitionTranslation`）：目標語言統一使用 `resolveContrastTargetLang(...)`，設定頁 `#yueDefsTargetLangHint` 動態提示當前實際生效的對照語言。

#### B. AI 解說語言 `aiExplainLang`（儲存於 `chrome.storage.sync.aiExplainLang`，預設 `'auto'`）

- **UI 位置**：置於 `options.html`「AI 語境翻譯」（`#sec-ai`）卡片頂部，下拉選項為：
  - `auto`：自動跟隨介面語言
  - `yue`：粵文（廣東話口語）
  - `zh-HK`：繁體中文（書面語）
  - `zh-CN`：簡體中文
  - `en`：英文（English）
  - `ja`：日文（日本語）
  - `ko`：韓文（한국어）
- **解析規則 `resolveAiExplainLang({ aiExplainLang = 'auto', uiLang = 'zh-HK' })`**：
  - 若 `aiExplainLang` 為明確語言代碼（`'yue' | 'zh-HK' | 'zh-CN' | 'en' | 'ja' | 'ko'`），回傳該值；否則回傳正規化後的 `uiLang`。
- **生效範圍**：
  1. **懸浮窗 AI 語境詞義解析**（`background.js` AI 翻譯 / 解析 Prompt）：當解析結果為 `'yue'` 時，System Prompt 明確指示 AI 使用 **地道、自然嘅香港廣東話口語（繁體粵字）** 解釋詞義、語氣同用法（保留粵拼標音）。
  2. **懸浮窗 AI 隨身問答 & 生詞本 AI 問答 / AI 筆記生成**（`background.js` `handleAiChatQuery`、`wordbook.js`）：同樣跟隨 `resolveAiExplainLang(...)`，選 `'yue'` 時全程以廣東話口語作答。

---

## 5. 交由實作者決定的細節（Left to the Builder）

- 具體粵文詞條的措辭潤色（遵循香港日常應用軟件慣用粵語：親切自然、簡明易讀、專有名詞如 `Jyutping` / `粵拼` / `API Key` / `Shift` 保持清晰一致）。
- `wordbook.js` 與 `spelling.js` 內聯 `yue` 字典的模組化組織方式（可直接內聯或抽離共用常數，以不影響現有腳本載入順序與打包體積為準）。
- 設定頁兩個新下拉框（`#contrastTargetLang`、`#aiExplainLang`）在各自設定卡片內的具體插入行位與無障礙屬性，保持與現有 `.setting-item` / `initCustomSelects()` 完全一致。
