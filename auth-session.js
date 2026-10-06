/**
 * 擴展的帳號 session 管理（只由 background service worker 使用）。
 *
 * 設計原則：
 *  - 擴展有自己的 Supabase session，不與網站、桌面 App 共用 refresh token
 *    （共用會觸發 refresh token 輪換的重用偵測，整組 session 被撤銷）。
 *  - 網站 / 桌面 App 交接登入時只傳一次性 token_hash（Edge Function session-handoff），
 *    擴展用它換取自己的 session。
 *  - access token 到期前自動續期；登出時在伺服器端撤銷 session。
 *
 * 以 createAuthSession({ fetch, storage, ... }) 建立，方便在 Node 中以假的 fetch / storage 測試。
 */

export const SESSION_KEY = 'supabase_auth_session';
export const USER_KEY = 'supabase_user';
export const DISPLAY_USER_KEY = 'jyut_auth_user';
export const DESKTOP_OFFER_KEY = 'desktop_handoff_offered_for';

/** 允許把登入交接給擴展的網站（Chrome 以 externally_connectable 驗證 sender.origin） */
export const HANDOFF_ORIGINS = ['https://jyut.hk', 'https://www.jyut.hk'];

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

export function createAuthSession({ fetch, storage, supabaseUrl, anonKey, bridgeUrl, version = '', now = () => Date.now() }) {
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
  async function refreshIfNeeded({ force = false } = {}) {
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

  /** 用一次性 token_hash 換取擴展自己的 session */
  async function redeemTokenHash(tokenHash) {
    if (typeof tokenHash !== 'string' || !/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) throw new Error('invalid_token');
    const res = await fetch(`${supabaseUrl}/auth/v1/verify`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
      signal: timeout(10000),
    });
    if (!res.ok) throw new Error('handoff_rejected');
    const user = await saveSession(await res.json());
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

  /**
   * 桌面登入頁剛建立的 session 屬於桌面 App；擴展用它的 access token 交接出自己的 session，
   * 兩者各自持有不同的 refresh token。
   */
  async function adoptFromAccessToken(accessToken) {
    if (typeof accessToken !== 'string' || !accessToken) throw new Error('invalid_token');
    return redeemTokenHash(await requestHandoff(accessToken, 'extension'));
  }

  async function bridgeStatus() {
    try {
      const res = await fetch(`${bridgeUrl}/api/status`, { signal: timeout(1500) });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  /** 桌面 App 已登入：取得交接 token，換成擴展自己的 session */
  async function pullFromDesktop() {
    const status = await bridgeStatus();
    if (!status) return { ok: false, error: 'desktop_app_not_running' };
    if (status.bridge_api !== 2) return { ok: false, error: 'desktop_app_outdated' };
    if (!status.logged_in) return { ok: false, error: 'desktop_app_not_signed_in' };
    const res = await fetch(`${bridgeUrl}/api/auth/handoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: timeout(10000),
    });
    if (!res.ok) return { ok: false, error: 'desktop_handoff_failed' };
    const data = await res.json();
    try {
      const { email } = await redeemTokenHash(data.token_hash);
      return { ok: true, email };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 擴展已登入、桌面 App 未登入：請 App 以同一帳號登入（App 會顯示確認對話框）。
   * 同一個帳號只主動提議一次，避免使用者拒絕後反覆跳出對話框；force 用於使用者明確點擊。
   */
  async function offerToDesktop({ force = false } = {}) {
    const session = await refreshIfNeeded();
    if (!session) return { ok: false, error: 'not_signed_in' };
    const user = await readUser();
    const status = await bridgeStatus();
    if (!status) return { ok: false, error: 'desktop_app_not_running' };
    if (status.bridge_api !== 2) return { ok: false, error: 'desktop_app_outdated' };
    if (status.logged_in) return { ok: false, error: 'desktop_app_signed_in' };
    if (status.sign_in_pending) return { ok: false, error: 'desktop_confirmation_pending' };
    const offered = (await storage.get([DESKTOP_OFFER_KEY]))[DESKTOP_OFFER_KEY];
    if (!force && user?.id && offered === user.id) return { ok: false, error: 'already_offered' };

    const tokenHash = await createHandoffToken('desktop');
    const res = await fetch(`${bridgeUrl}/api/auth/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token_hash: tokenHash }),
      signal: timeout(10000),
    });
    if (res.status !== 202) return { ok: false, error: 'desktop_push_failed' };
    if (user?.id) await storage.set({ [DESKTOP_OFFER_KEY]: user.id });
    return { ok: true, pending: true };
  }

  /** 處理 jyut.hk 經 externally_connectable 傳來的訊息 */
  async function handleExternalMessage(message, sender) {
    if (!HANDOFF_ORIGINS.includes(sender?.origin)) return { ok: false, error: 'origin_not_allowed' };
    if (message?.type === 'JYUT_PING') {
      const user = (await readSession()) ? await readUser() : null;
      return { ok: true, installed: true, version, signedIn: !!user, email: user?.email || null };
    }
    if (message?.type === 'JYUT_HANDOFF') {
      try {
        const { email } = await redeemTokenHash(message.token_hash);
        return { ok: true, email };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    return { ok: false, error: 'unknown_message' };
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
    adoptFromAccessToken,
    pullFromDesktop,
    offerToDesktop,
    handleExternalMessage,
  };
}
