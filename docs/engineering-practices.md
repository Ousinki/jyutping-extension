# 瀏覽器擴充功能工程化實踐：GA4 整合與多商店發布流程

這份文件記錄了「粵語懸浮詞典」擴充功能在 **Manifest V3 下安全可維護的 GA4 數據分析架構**，以及 **本地白名單打包與多商店發布流程**。發版前完整檢查清單請參閱工作區根目錄 `../RELEASE_CHECKLIST.md`。

---

## 1. Google Analytics 4 (GA4) 整合（v1.6.0 架構）

### 1.1 背景與挑戰
Manifest V3 (MV3) 禁止載入遠端執行的腳本，無法像一般網頁一樣引入 `gtag.js`。因此擴充功能採用 **GA4 Measurement Protocol**，由背景 Service Worker 透過標準 `fetch` POST 將匿名事件送至 `https://www.google-analytics.com/mp/collect`（依官方建議省略 `Content-Type` header，避免觸發多餘 CORS 預檢）。

### 1.2 核心實作 (`scripts/google-analytics.js` + `background.js`)
1. **開發環境隔離與使用者退訂**：
   - 僅當 `manifest.update_url` 存在（商店正式安裝版）或 `chrome.storage.local` 設有 `ga_debug: true` 時才送出請求，未打包的本地測試環境不會污染正式報表。
   - 支援使用者隨時於設定頁底部切換 `#analyticsEnabled`（`chrome.storage.sync.analyticsEnabled`，預設開啟；關閉即完全停止傳送）。
2. **自動環境維度補充**：
   - 每次事件自動附帶 `ext_version`、`ext_os`（`win` / `mac` / `linux` 等）、`ext_browser`（`edge` / `chrome` / `firefox` 等）與 `ui_lang`，解決 Measurement Protocol 無法自動解析作業系統與瀏覽器的問題。
   - 新工作階段的首條事件同包附帶 `session_start`（`chrome.storage.session` 管理 30 分鐘過期）。
3. **集中式白名單轉發與隱私脫敏**：
   - `content.js` 與非模組擴展頁面透過 `src/content/analytics-client.js` / `trackEvent` 發訊息給 `background.js`（校驗 `sender.id === chrome.runtime.id` 與 `ALLOWED_TRACK_EVENTS` 白名單），統一由後台發送，避免宿主網頁 CSP 攔截或分頁關閉中斷請求。
   - `sanitizeEventParams` 強制攔截含密鑰/URL/提示詞的 `change_setting`、限制 `page_location` 僅接受 `/` 開頭的內部路徑、自動脫敏並截斷字串（≤ 80 字元）。
   - **懸停查詞（Hover Lookup）維持 100% 離線零請求**。
4. **本地即時驗收（DebugView）**：
   - 無需修改程式碼：在擴充功能 Service Worker 主控台執行：
     ```js
     chrome.storage.local.set({ ga_debug: true });
     ```
   - 前往 GA4 **`Admin → Data display → DebugView`** 即可即時查看帶 `debug_mode: 1` 的事件與 16 項自訂維度；測畢執行 `chrome.storage.local.remove('ga_debug')`。

---

## 2. 打包與多商店發布流程

### 2.1 為什麼不再由 Tag 自動發布
`dictionary.json` 未納入 Git 版控（`.gitignore`），CI 單靠 checkout 無法打出完整可用的套件。因此 `.github/workflows/upload-extension.yml` 已調整為僅支援 `workflow_dispatch` 手動觸發，且只上傳為草稿（`publish: false`）。

### 2.2 標準本地打包與上架步驟
1. 對照 `../RELEASE_CHECKLIST.md`（或執行 `release-check` 技能）完成 **§1 – §7** 檢查與 `npm run build && npm run lint && npm test`。
2. 執行官方白名單打包腳本（內建 5 項完整性校驗並自動部署解壓資料夾到 `~/Desktop/jyutping-extension-v<版本號>`）：
   ```bash
   sh scripts/package.sh <版本號>
   ```
3. 在 **macOS** 與 **Windows** 雙平台的 **Chrome** / **Edge** 載入桌面測試資料夾，完成核心冒煙測試（`RELEASE_CHECKLIST.md` §8）。
4. 經開發者審閱 `git diff` 並下達指令後提交與打標，將同一個驗證過的 `jyutping-extension-v<版本號>.zip` 同步上傳至 **Chrome Web Store**、**Microsoft Edge Add-ons** 及其他目標主流瀏覽器商店。
