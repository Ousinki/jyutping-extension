/**
 * 擴展頁面的 Supabase Google OAuth 登入共用模組（options.html 與 wordbook.html 共用）。
 *
 * 透過 chrome.identity.launchWebAuthFlow 完成 OAuth 授權，並將回傳的
 * access_token / refresh_token 與用戶資料寫入 chrome.storage.local，與 background.js
 * 的 auth-session.js 使用完全一致的儲存鍵名。
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'supabase_auth_session';
  const USER_KEY = 'supabase_user';
  const DISPLAY_USER_KEY = 'jyut_auth_user';

  /** 判斷 chrome.identity 錯誤是否為使用者主動取消或關閉視窗。 */
  function isCancellationError(message) {
    const lower = String(message || '').toLowerCase();
    return (
      lower.includes('cancel') ||
      lower.includes('closed') ||
      lower.includes('did not approve')
    );
  }

  /** 從 OAuth 回調 URL 的 hash / query 解析權杖與授權錯誤。 */
  function parseOAuthCallback(callbackUrl) {
    if (!callbackUrl || typeof callbackUrl !== 'string') {
      throw new Error('未收到登入授權回應');
    }

    let hashStr = '';
    let searchStr = '';
    try {
      const parsed = new URL(callbackUrl);
      hashStr = parsed.hash.replace(/^#/, '');
      searchStr = parsed.search.replace(/^\?/, '');
    } catch {
      const hashIdx = callbackUrl.indexOf('#');
      if (hashIdx !== -1) hashStr = callbackUrl.slice(hashIdx + 1);
      const qIdx = callbackUrl.indexOf('?');
      if (qIdx !== -1) {
        const end = hashIdx !== -1 && hashIdx > qIdx ? hashIdx : callbackUrl.length;
        searchStr = callbackUrl.slice(qIdx + 1, end);
      }
    }

    if (!hashStr && !searchStr) {
      throw new Error('未收到登入授權回應');
    }

    const hashParams = new URLSearchParams(hashStr);
    const queryParams = new URLSearchParams(searchStr);
    const getParam = (key) => hashParams.get(key) ?? queryParams.get(key);

    const oauthErrDesc = getParam('error_description');
    const oauthErr = getParam('error');
    if (oauthErrDesc || oauthErr) {
      throw new Error(oauthErrDesc || oauthErr);
    }

    const accessToken = getParam('access_token');
    const refreshToken = getParam('refresh_token');
    const expiresInRaw = parseInt(getParam('expires_in') || '3600', 10);
    const expiresIn = Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;

    if (!accessToken || !refreshToken) {
      throw new Error('授權憑證無效');
    }

    return { accessToken, refreshToken, expiresIn };
  }

  /** 建立供設定頁與生詞本顯示的精簡用戶物件（對齊 auth-session.js 的 displayUserOf）。 */
  function buildDisplayUser(user, fallbackProvider = 'google') {
    if (!user || !user.id) return null;
    const meta = user.user_metadata || {};
    const identities = Array.isArray(user.identities) ? user.identities : [];
    const matched =
      identities.find((i) => i?.provider === fallbackProvider) ||
      identities.find((i) => i?.provider === 'google');
    const idMeta = matched?.identity_data || {};
    const email = user.email || '';
    return {
      id: user.id,
      email,
      name:
        meta.full_name ||
        meta.name ||
        idMeta.full_name ||
        idMeta.name ||
        (email ? email.split('@')[0] : ''),
      avatar: meta.avatar_url || idMeta.avatar_url || '',
      provider: user.app_metadata?.provider || matched?.provider || fallbackProvider,
    };
  }

  function launchWebAuthFlowAsync(chromeApi, authUrl) {
    return new Promise((resolve, reject) => {
      try {
        chromeApi.identity.launchWebAuthFlow(
          { url: authUrl, interactive: true },
          (callbackUrl) => {
            const errMsg = chromeApi.runtime?.lastError?.message;
            if (errMsg) {
              if (isCancellationError(errMsg)) {
                resolve({ cancelled: true, callbackUrl: null });
              } else {
                reject(new Error(errMsg));
              }
              return;
            }
            if (!callbackUrl) {
              resolve({ cancelled: true, callbackUrl: null });
              return;
            }
            resolve({ cancelled: false, callbackUrl });
          }
        );
      } catch (e) {
        reject(e);
      }
    });
  }

  function setLocalStorageAsync(localStorageArea, items) {
    return new Promise((resolve, reject) => {
      try {
        let settled = false;
        const done = (err) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve();
        };
        const maybePromise = localStorageArea.set(items, () => done());
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(() => done(), (err) => done(err));
        } else if (localStorageArea.set.length < 2) {
          done();
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  /**
   * 發起 Google 一鍵登入，完成授權、讀取用戶資料並寫入本機擴展儲存區。
   * 回傳 `{ ok: true, session, user, displayUser }` 或 `{ ok: false, cancelled: true }`。
   */
  async function signInWithGoogle({
    supabaseUrl,
    anonKey,
    chromeApi = globalThis.chrome,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
  }) {
    const redirectUrl = chromeApi?.identity?.getRedirectURL
      ? chromeApi.identity.getRedirectURL()
      : '';
    if (!chromeApi?.identity?.launchWebAuthFlow || !redirectUrl) {
      throw new Error('這個瀏覽器不支援在擴展內使用 Google 登入，請改用電郵驗證碼。');
    }

    const authUrl = `${supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectUrl)}&prompt=select_account`;
    const flow = await launchWebAuthFlowAsync(chromeApi, authUrl);
    if (flow.cancelled) {
      return { ok: false, cancelled: true };
    }

    const { accessToken, refreshToken, expiresIn } = parseOAuthCallback(flow.callbackUrl);

    const userRes = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
      },
    });
    if (!userRes || !userRes.ok) {
      let msg = `無法取得用戶資料（${userRes?.status || 'network'}）`;
      try {
        const errBody = await userRes.json();
        if (errBody?.msg || errBody?.message) {
          msg = errBody.msg || errBody.message;
        }
      } catch {}
      throw new Error(msg);
    }

    const user = await userRes.json();
    if (!user?.id) {
      throw new Error('無法取得用戶資料，請稍後重試');
    }

    const nowSec = Math.floor(now() / 1000);
    const session = {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: nowSec + expiresIn,
      expires_in: expiresIn,
    };
    const displayUser = buildDisplayUser(user, 'google');

    await setLocalStorageAsync(chromeApi.storage.local, {
      [SESSION_KEY]: JSON.stringify(session),
      [USER_KEY]: JSON.stringify(user),
      [DISPLAY_USER_KEY]: JSON.stringify(displayUser),
    });

    return { ok: true, session, user, displayUser };
  }

  root.JyutOAuthLogin = {
    isCancellationError,
    parseOAuthCallback,
    buildDisplayUser,
    signInWithGoogle,
  };
})(globalThis);
