/* eslint-disable */
// 封存（1.6.0 移除，未打包、未 lint）：jyut.hk → 擴展的登入交接。還原步驟見同目錄 README.md。
// 以下片段原本位於 auth-session.js 的 createAuthSession() 內，依賴其中的
// readSession / readUser / replaceSession / exchangeTokenHash / revoke / now。

// ---- 模組層級 ----
/** 等待使用者確認的帳號切換（存於 chrome.storage.session，瀏覽器關閉即消失） */
export const PENDING_SWITCH_KEY = 'pending_account_switch';
const PENDING_SWITCH_TTL_MS = 5 * 60 * 1000;
/** 允許把登入交接給擴展的網站（Chrome 以 externally_connectable 驗證 sender.origin） */
export const HANDOFF_ORIGINS = ['https://jyut.hk', 'https://www.jyut.hk'];

// ---- createAuthSession({ ..., sessionStorage, version = '', onConfirmSwitch = () => {} }) ----
// 沒有 chrome.storage.session 時（測試）退回記憶體
const volatile = sessionStorage || (() => {
  const mem = {};
  return {
    get: async (keys) => Object.fromEntries(keys.filter((k) => k in mem).map((k) => [k, mem[k]])),
    set: async (items) => Object.assign(mem, items),
    remove: async (keys) => keys.forEach((k) => delete mem[k]),
  };
})();

async function readPendingSwitch() {
  const pending = (await volatile.get([PENDING_SWITCH_KEY]))[PENDING_SWITCH_KEY];
  if (!pending) return null;
  if (now() - pending.at > PENDING_SWITCH_TTL_MS) {
    await volatile.remove([PENDING_SWITCH_KEY]);
    await revoke(pending.session?.access_token);
    return null;
  }
  return pending;
}

/** 確認頁顯示用（不含 token） */
async function pendingSwitchInfo() {
  const pending = await readPendingSwitch();
  if (!pending) return { ok: true, pending: false };
  return { ok: true, pending: true, email: pending.email, currentEmail: pending.currentEmail, origin: pending.origin };
}

async function confirmSwitch() {
  const pending = await readPendingSwitch();
  if (!pending) return { ok: false, error: 'nothing_pending' };
  await volatile.remove([PENDING_SWITCH_KEY]);
  const user = await replaceSession(pending.session);
  return { ok: true, email: user?.email || '' };
}

async function declineSwitch() {
  const pending = (await volatile.get([PENDING_SWITCH_KEY]))[PENDING_SWITCH_KEY];
  await volatile.remove([PENDING_SWITCH_KEY]);
  if (pending) await revoke(pending.session?.access_token);
  return { ok: true };
}

/** 處理 jyut.hk 經 externally_connectable 傳來的訊息 */
async function handleExternalMessage(message, sender) {
  if (!HANDOFF_ORIGINS.includes(sender?.origin)) return { ok: false, error: 'origin_not_allowed' };
  if (message?.type === 'JYUT_PING') {
    // email 只回給 jyut.hk（Chrome 已驗證來源）：網站用它判斷擴展登入的是不是同一個帳號
    const user = (await readSession()) ? await readUser() : null;
    return { ok: true, installed: true, version, signedIn: !!user, email: user?.email || null };
  }
  if (message?.type === 'JYUT_HANDOFF') {
    try {
      const data = await exchangeTokenHash(message.token_hash);
      const current = (await readSession()) ? await readUser() : null;
      if (!current?.id || current.id === data.user.id) {
        const user = await replaceSession(data);
        return { ok: true, email: user?.email || '' };
      }
      // 擴展已登入另一個帳號：不直接取代，由使用者在擴展自己的頁面確認
      const previous = (await volatile.get([PENDING_SWITCH_KEY]))[PENDING_SWITCH_KEY];
      if (previous) await revoke(previous.session?.access_token);
      await volatile.set({
        [PENDING_SWITCH_KEY]: {
          session: { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at, expires_in: data.expires_in, user: data.user },
          email: data.user.email || '',
          currentEmail: current.email || '',
          origin: sender.origin,
          at: now(),
        },
      });
      try {
        onConfirmSwitch({ email: data.user.email || '', currentEmail: current.email || '' });
      } catch {
        // 開啟確認頁失敗時，使用者仍可從設定頁處理
      }
      return { ok: false, error: 'confirmation_required', pending: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'unknown_message' };
}

// ---- background.js ----
// createAuthSession({
//   ...,
//   sessionStorage: chrome.storage.session ? { get, set, remove } : undefined,
//   version: chrome.runtime.getManifest().version,
//   onConfirmSwitch: () => chrome.tabs.create({ url: chrome.runtime.getURL('account-switch.html') }),
// });
//
// chrome.runtime.onMessage（pageOnly）:
//   JYUT_AUTH_SWITCH_INFO: () => pageOnly(() => authSession.pendingSwitchInfo()),
//   JYUT_AUTH_SWITCH_CONFIRM: () => pageOnly(() => authSession.confirmSwitch()),
//   JYUT_AUTH_SWITCH_DECLINE: () => pageOnly(() => authSession.declineSwitch()),
//
// // jyut.hk 網站：偵測擴展、交接登入（Chrome 依 manifest externally_connectable 限制來源，這裡再檢查一次）
// chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
//   authSession.handleExternalMessage(message, sender).then(sendResponse).catch(() => sendResponse({ ok: false, error: 'failed' }));
//   return true;
// });
