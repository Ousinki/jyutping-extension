# 封存：jyut.hk 網站 → 擴展的登入交接

1.6.0 移除。網站 v1.0 不提供登入（`web/src/lib/features.ts` 的 `WEB_ACCOUNTS_ENABLED = false`），
這條路徑在擴展中只剩下無人使用、但仍對 jyut.hk 開放的攻擊面，所以不隨擴展發佈。
本目錄不會被打包（`scripts/package.sh` 逐一列出檔案）也不會被 lint。

## 為甚麼移除而不是保留

- **沒有相容性成本**：Chrome 線上應用程式商店會自動更新擴展，舊版本很快被取代；新增
  `externally_connectable` 不會觸發新的權限警告，日後加回來不會讓使用者需要重新授權。
  網站的 `extension-bridge.ts` 在擴展不回應時視為「未安裝」，不會出錯。
- **安全**：保留時，jyut.hk 上執行的任何腳本（包括第三方腳本或 XSS）都能以 `JYUT_PING`
  讀到擴展登入的電郵，並在擴展未登入時以 `JYUT_HANDOFF` 把擴展靜默登入到另一個帳號
  （其後生詞本和 AI 設定中的 API Key 會同步到該帳號）。網站沒有用到這些功能，就不應開放。
- **審核與私隱政策一致**：網站已不提供登入，政策不應再描述「連接擴展」的交接流程。

## 重新啟用時

1. `manifest.json` 加回：
   ```json
   "externally_connectable": { "matches": ["https://jyut.hk/*", "https://www.jyut.hk/*"] }
   ```
2. 把 `auth-session-handoff.js` 的片段放回 `auth-session.js`（`createAuthSession` 參數加回
   `sessionStorage`、`version`、`onConfirmSwitch`，並在回傳物件匯出
   `pendingSwitchInfo`、`confirmSwitch`、`declineSwitch`、`handleExternalMessage`；`clearSession()` 末尾加回
   `await declineSwitch();`，登出時一併撤銷等待確認的切換）。
3. `background.js`：同一檔案底部列出的 `createAuthSession` 參數、`JYUT_AUTH_SWITCH_*` 訊息與
   `onMessageExternal` 監聽器。
4. `account-switch.html`、`account-switch.js` 搬回擴展根目錄，並加回 `scripts/package.sh`、
   `package.json` 的 lint 清單和 `eslint.config.js`；`theme-init.js` 註解中的頁面清單也加回。
5. 測試：`test/auth-session.test.mjs` 的「網站交接（externally_connectable）」測試組可從 git 歷史還原
   （`git log -S handleExternalMessage -- test/auth-session.test.mjs`）。
6. 先發佈擴展，再把網站的 `WEB_ACCOUNTS_ENABLED` 改為 `true`；同步更新
   `privacy-policy.html` 第 6 節和 `web/src/content/privacy.tsx`。
