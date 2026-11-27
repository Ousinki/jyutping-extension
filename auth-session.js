/**
 * 擴展的帳號 session 管理（只由 background service worker 使用）。
 *
 * 設計原則：
 *  - 擴展有自己的 Supabase session，不與網站、桌面 App 共用 refresh token
 *    （共用會觸發 refresh token 輪換的重用偵測，整組 session 被撤銷）。
 *  - 桌面 App 交接登入時只傳一次性 token_hash（Edge Function session-handoff），
 *    擴展用它換取自己的 session。
 *  - access token 到期前自動續期；登出時在伺服器端撤銷 session。
 *  - 與桌面 App 的本機橋接（127.0.0.1:18989）必須先配對：使用者把 App 顯示的配對碼貼到擴展設定頁，
 *    之後每次交接前都先要求對方以配對碼證明自己（HMAC 質詢），通過才送出一次性 token。
 *    佔用該連接埠的其他程式沒有配對碼，拿不到任何東西；擴展也不再自動、定時向橋接推送。
 *  - 1.6.0 起不再接受 jyut.hk 網站的登入交接（JYUT_PING / JYUT_HANDOFF、externally_connectable、
 *    帳號切換確認頁）：網站 v1.0 不提供登入（web/src/lib/features.ts 的 WEB_ACCOUNTS_ENABLED）。
 *    封存的程式碼與還原步驟見 docs/dormant/website-handoff/README.md。
 *
 * 以 createAuthSession({ fetch, storage, ... }) 建立，方便在 Node 中以假的 fetch / storage 測試。
 */

export const SESSION_KEY = 'supabase_auth_session';
export const USER_KEY = 'supabase_user';
export const DISPLAY_USER_KEY = 'jyut_auth_user';
/** 1.5.8 開發版用過的「已提議過桌面登入」記錄；現在不再自動提議，只在清理時用到 */
export const DESKTOP_OFFER_KEY = 'desktop_handoff_offered_for';
/** 與桌面 App 配對後的共用密鑰（配對碼去掉分隔符後的 20 個字元） */
export const PAIRING_KEY = 'desktop_bridge_pairing';

/** 橋接協定版本：3 = 需要配對與 HMAC 質詢 */
export const BRIDGE_API = 3;
const BRIDGE_CONTEXT = 'jyut-bridge-v3';

/** 配對碼：20 個 Crockford Base32 字元（100 位元），顯示為 XXXXX-XXXXX-XXXXX-XXXXX */
export function normalizePairingCode(input) {
  const code = String(input || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(code) ? code : null;
}

/** 到期前多少秒開始續期 */
const REFRESH_MARGIN_SEC = 300;

export function displayUserOf(user) {
  if (!user || !user.id) return null;
  const meta = user.user_metadata || {};
  const google = (user.identities || []).find((i) => i.provider === 'google');
  const gMeta = google?.identity_data || {};
  const email = user.email || '';
  return {
    id: user.id,
    email,
    name: meta.full_name || meta.name || gMeta.full_name || gMeta.name || (email ? email.split('@')[0] : ''),
    avatar: meta.avatar_url || gMeta.avatar_url || '',
    provider: user.app_metadata?.provider || google?.provider || 'email',
  };
}

export function createAuthSession({
  fetch,
  storage,
  supabaseUrl,
  anonKey,
  bridgeUrl,
  now = () => Date.now(),
  crypto = globalThis.crypto,
}) {
  const nowSec = () => Math.floor(now() / 1000);
  const headers = (bearer) => ({
    apikey: anonKey,
    'Content-Type': 'application/json',
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
  });
  const timeout = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

  async function readSession() {
    const res = await storage.get([SESSION_KEY]);
    try {
      const s = typeof res[SESSION_KEY] === 'string' ? JSON.parse(res[SESSION_KEY]) : res[SESSION_KEY];
      return s && s.access_token && s.refresh_token ? s : null;
    } catch {
      return null;
    }
  }

  async function readUser() {
    const res = await storage.get([USER_KEY]);
    try {
      return typeof res[USER_KEY] === 'string' ? JSON.parse(res[USER_KEY]) : res[USER_KEY] || null;
    } catch {
      return null;
    }
  }

  /** 儲存 Supabase 回傳的 session（/token 或 /verify 的回應格式） */
  async function saveSession(data) {
    if (!data?.access_token || !data?.refresh_token) throw new Error('invalid_session');
    const expiresAt = data.expires_at || nowSec() + (data.expires_in || 3600);
    const update = {
      [SESSION_KEY]: JSON.stringify({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: expiresAt,
        expires_in: data.expires_in || expiresAt - nowSec(),
      }),
    };
    if (data.user) {
      update[USER_KEY] = JSON.stringify(data.user);
      update[DISPLAY_USER_KEY] = JSON.stringify(displayUserOf(data.user));
    }
    await storage.set(update);
    return data.user || (await readUser());
  }

  async function clearSession() {
    await storage.remove([SESSION_KEY, USER_KEY, DISPLAY_USER_KEY, DESKTOP_OFFER_KEY]);
  }

  /**
   * 需要時續期。refresh token 被伺服器拒絕（已撤銷 / 已過期）時清除 session；
   * 網路錯誤時保留現有 session（離線時不登出）。
   */
  let refreshing = null;

  /** 同時只續期一次：並行的呼叫共用同一個請求，不會因 refresh token 被用過兩次而登出 */
  function refreshIfNeeded(opts = {}) {
    if (refreshing) return refreshing;
    refreshing = doRefresh(opts).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function doRefresh({ force = false } = {}) {
    const session = await readSession();
    if (!session) return null;
    if (!force && session.expires_at && session.expires_at - nowSec() > REFRESH_MARGIN_SEC) return session;
    let res;
    try {
      res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ refresh_token: session.refresh_token }),
        signal: timeout(10000),
      });
    } catch {
      return session;
    }
    if (res.ok) {
      await saveSession(await res.json());
      return readSession();
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      // 期間 session 已被換成新的（例如剛完成交接登入）：保留新的，不登出
      const latest = await readSession();
      if (latest && latest.refresh_token !== session.refresh_token) return latest;
      await clearSession();
      return null;
    }
    return session; // 5xx 等：稍後再試
  }

  async function logout() {
    const session = await readSession();
    if (session) {
      try {
        await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: 'POST',
          headers: headers(session.access_token),
          signal: timeout(5000),
        });
      } catch {
        // 撤銷失敗仍清除本機 session
      }
    }
    await clearSession();
  }

  /** 用一次性 token_hash 換取一個新的 session（尚未儲存） */
  async function exchangeTokenHash(tokenHash) {
    if (typeof tokenHash !== 'string' || !/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) throw new Error('invalid_token');
    const res = await fetch(`${supabaseUrl}/auth/v1/verify`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
      signal: timeout(10000),
    });
    if (!res.ok) throw new Error('handoff_rejected');
    const data = await res.json();
    if (!data?.access_token || !data?.refresh_token || !data?.user?.id) throw new Error('handoff_rejected');
    return data;
  }

  /** 在伺服器端撤銷某個 session（只撤銷那一個，不影響同帳號的其他裝置） */
  async function revoke(accessToken) {
    if (!accessToken) return;
    try {
      await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, { method: 'POST', headers: headers(accessToken), signal: timeout(5000) });
    } catch {
      // 撤銷失敗不影響流程；access token 最多一小時後過期
    }
  }

  /** 以新的 session 取代目前的，並撤銷舊的那一個 */
  async function replaceSession(data) {
    const old = await readSession();
    const user = await saveSession(data);
    if (old && old.access_token !== data.access_token) await revoke(old.access_token);
    return user;
  }

  /** 用一次性 token_hash 換取擴展自己的 session（使用者在擴展內明確操作時使用） */
  async function redeemTokenHash(tokenHash) {
    const user = await replaceSession(await exchangeTokenHash(tokenHash));
    return { email: user?.email || '' };
  }

  async function requestHandoff(accessToken, target) {
    const res = await fetch(`${supabaseUrl}/functions/v1/session-handoff`, {
      method: 'POST',
      headers: headers(accessToken),
      body: JSON.stringify({ target }),
      signal: timeout(10000),
    });
    if (!res.ok) throw new Error(res.status === 429 ? 'rate_limited' : 'handoff_failed');
    const data = await res.json();
    if (!data.token_hash) throw new Error('handoff_failed');
    return data.token_hash;
  }

  /** 以擴展目前的 session 取得一次性交接 token（交給桌面 App） */
  async function createHandoffToken(target) {
    const session = await refreshIfNeeded();
    if (!session) throw new Error('not_signed_in');
    return requestHandoff(session.access_token, target);
  }

  // ------------------------------------------------------------------
  // 桌面 App 本機橋接（127.0.0.1:18989）：配對 + HMAC 質詢
  // ------------------------------------------------------------------
  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

  async function hmacHex(secret, message) {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  }

  async function sha256Hex(text) {
    return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  }

  function randomNonce() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return hex(bytes);
  }

  /** 不因比對位置提早結束而洩漏資訊 */
  function sameString(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  async function readPairing() {
    const value = (await storage.get([PAIRING_KEY]))[PAIRING_KEY];
    return typeof value === 'string' && normalizePairingCode(value) ? value : null;
  }

  async function bridgeStatus() {
    try {
      const res = await fetch(`${bridgeUrl}/api/status`, { signal: timeout(1500) });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  /**
   * 要求對方證明持有配對碼。通過才回傳本次請求用的 nonce；
   * 對方答不出來（不是我們的 App，或 App 已重設配對）就拋出錯誤，之後不會送出任何東西。
   */
  async function challenge(secret) {
    const clientNonce = randomNonce();
    let res;
    try {
      res = await fetch(`${bridgeUrl}/api/pair/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_nonce: clientNonce }),
        signal: timeout(5000),
      });
    } catch {
      throw new Error('desktop_app_not_running');
    }
    if (res.status === 404) throw new Error('desktop_app_outdated');
    if (res.status === 409) throw new Error('desktop_pairing_not_started');
    if (!res.ok) throw new Error('desktop_untrusted');
    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error('desktop_untrusted');
    }
    const serverNonce = data?.server_nonce;
    if (typeof serverNonce !== 'string' || !/^[0-9a-f]{32,64}$/.test(serverNonce)) throw new Error('desktop_untrusted');
    const expected = await hmacHex(secret, `${BRIDGE_CONTEXT}|server|${clientNonce}|${serverNonce}`);
    if (!sameString(expected, data.proof)) throw new Error('desktop_untrusted');
    return { clientNonce, serverNonce };
  }

  /**
   * 向已配對的 App 發出一個經過驗證的請求。makeBody 在對方通過質詢「之後」才執行，
   * 所以一次性 token 只會在確認對方是我們的 App 之後才產生與送出。
   */
  async function bridgeCall(path, makeBody = async () => ({})) {
    const secret = await readPairing();
    if (!secret) throw new Error('desktop_not_paired');
    const { clientNonce, serverNonce } = await challenge(secret);
    const body = JSON.stringify(await makeBody());
    const auth = await hmacHex(secret, `${BRIDGE_CONTEXT}|client|${clientNonce}|${serverNonce}|POST|${path}|${await sha256Hex(body)}`);
    let res;
    try {
      res = await fetch(`${bridgeUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Jyut-Bridge-Nonce': `${clientNonce}.${serverNonce}`, 'X-Jyut-Bridge-Auth': auth },
        body,
        signal: timeout(10000),
      });
    } catch {
      throw new Error('desktop_app_not_running');
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      // 沒有 JSON 內容
    }
    return { status: res.status, ok: res.ok, data };
  }

  /** 使用者在擴展設定頁輸入 App 顯示的配對碼 */
  async function pairDesktop(code) {
    const secret = normalizePairingCode(code);
    if (!secret) return { ok: false, error: 'invalid_pairing_code' };
    const status = await bridgeStatus();
    if (!status) return { ok: false, error: 'desktop_app_not_running' };
    if (!(status.bridge_api >= BRIDGE_API)) return { ok: false, error: 'desktop_app_outdated' };
    try {
      await challenge(secret);
    } catch (e) {
      return { ok: false, error: e.message === 'desktop_untrusted' ? 'pairing_code_mismatch' : e.message };
    }
    await storage.set({ [PAIRING_KEY]: secret });
    try {
      await bridgeCall('/api/pair/confirm'); // 讓 App 顯示「已配對」
    } catch {
      // 確認失敗不影響配對本身
    }
    return { ok: true };
  }

  async function unpairDesktop() {
    await storage.remove([PAIRING_KEY, DESKTOP_OFFER_KEY]);
    return { ok: true };
  }

  /** 設定頁 / 生詞本頁顯示用：App 是否在執行、是否已配對、（配對後）App 登入的帳號 */
  async function desktopStatus() {
    const status = await bridgeStatus();
    const paired = !!(await readPairing());
    if (!status) return { ok: true, running: false, paired };
    const out = { ok: true, running: true, paired, outdated: !(status.bridge_api >= BRIDGE_API), appVersion: status.version || '' };
    if (!paired || out.outdated) return out;
    try {
      const res = await bridgeCall('/api/account');
      if (!res.ok) return { ...out, verified: false };
      return { ...out, verified: true, loggedIn: !!res.data?.logged_in, email: res.data?.user_email || null, signInPending: !!res.data?.sign_in_pending };
    } catch (e) {
      return { ...out, verified: false, error: e.message };
    }
  }

  /** 桌面 App 已登入：取得交接 token，換成擴展自己的 session（使用者在擴展內點擊） */
  async function pullFromDesktop() {
    let res;
    try {
      res = await bridgeCall('/api/auth/handoff');
    } catch (e) {
      return { ok: false, error: e.message };
    }
    if (res.status === 401) return { ok: false, error: res.data?.error === 'pairing_required' ? 'desktop_not_paired' : 'desktop_app_not_signed_in' };
    if (!res.ok || !res.data?.token_hash) return { ok: false, error: 'desktop_handoff_failed' };
    try {
      const { email } = await redeemTokenHash(res.data.token_hash);
      return { ok: true, email };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 擴展已登入、使用者點擊「讓桌面 App 也登入」：對方通過配對質詢後才產生並送出一次性 token，
   * App 另會顯示確認對話框。不再自動或定時提議。
   */
  async function offerToDesktop() {
    const session = await refreshIfNeeded();
    if (!session) return { ok: false, error: 'not_signed_in' };
    let res;
    try {
      res = await bridgeCall('/api/auth/push', async () => ({ token_hash: await requestHandoff(session.access_token, 'desktop') }));
    } catch (e) {
      return { ok: false, error: e.message };
    }
    if (res.status === 409) return { ok: false, error: 'desktop_confirmation_pending' };
    if (res.status === 401) return { ok: false, error: 'desktop_not_paired' };
    if (res.status !== 202) return { ok: false, error: 'desktop_push_failed' };
    return { ok: true, pending: true };
  }

  return {
    readSession,
    readUser,
    saveSession,
    clearSession,
    refreshIfNeeded,
    logout,
    redeemTokenHash,
    createHandoffToken,
    pairDesktop,
    unpairDesktop,
    desktopStatus,
    pullFromDesktop,
    offerToDesktop,
  };
}
