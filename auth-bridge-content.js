/**
 * Auth Bridge Content Script
 * 
 * Only injected on http://127.0.0.1:18989/auth/* pages.
 * Modernized with pure SVG iconography and refined UI interactions.
 */
(function() {
  'use strict';

  // Signal to the bridge page's inline fallback that extension is present.
  // NOTE: Content scripts run in an "isolated world" — window properties are
  // NOT visible to page scripts. Use a shared DOM attribute instead.
  document.documentElement.dataset.extInjected = 'true';

  const BRIDGE_URL = 'http://127.0.0.1:18989';
  const SUPABASE_URL = 'https://gbgwypgyucttshxobyau.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiZ3d5cGd5dWN0dHNoeG9ieWF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzNzIwNjQsImV4cCI6MjEwNDk0ODA2NH0.2VcljL-INObbFc4zA1bBaRSHIywTlGb5Hve78cBozFQ';

  // Enforce official Dock app logo directly from extension assets (borderless squircle)
  const logoImg = document.getElementById('app-logo-img');
  if (logoImg) {
    logoImg.src = chrome.runtime.getURL('assets/app_logo.png');
    logoImg.alt = 'JYUTPING DICTIONARY';
    logoImg.style.borderRadius = '0';
    logoImg.style.boxShadow = 'none';
    logoImg.style.border = 'none';
    logoImg.style.outline = 'none';
    logoImg.style.background = 'transparent';
    logoImg.style.filter = 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.14))';
  }

  // Force suppress any red gradient stripe and apply official Cantonese Red theme
  const styleOverride = document.createElement('style');
  styleOverride.textContent = `
    .card::before { display: none !important; }
    body {
      background: radial-gradient(circle at 50% -10%, rgba(138, 28, 28, 0.08) 0%, rgba(248, 250, 252, 1) 70%), #f8fafc !important;
    }
    .card {
      border: 1px solid rgba(138, 28, 28, 0.14) !important;
      border-radius: 20px !important;
      box-shadow: 0 20px 40px -15px rgba(138, 28, 28, 0.07), 0 2px 8px 0 rgba(0, 0, 0, 0.02) !important;
    }
    .app-logo {
      border: none !important;
      outline: none !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      background: transparent !important;
      filter: drop-shadow(0 6px 16px rgba(0, 0, 0, 0.14)) !important;
    }
    .status-badge.loading,
    .status-badge.ready,
    .status-badge.email {
      background: #fdf2f2 !important;
      color: #8A1C1C !important;
      border: 1px solid #fecaca !important;
      font-weight: 600 !important;
    }
    .footer-secure {
      border-top: 1px solid rgba(138, 28, 28, 0.08) !important;
    }
    .otp-digit {
      width: 44px;
      height: 52px;
      border: 1.5px solid #cbd5e1;
      border-radius: 12px;
      font-size: 24px;
      font-weight: 700;
      text-align: center;
      color: #1e293b;
      background: #f8fafc;
      outline: none;
      transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
      box-sizing: border-box;
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
      caret-color: #8A1C1C;
    }
    .otp-digit:focus {
      border-color: #8A1C1C !important;
      background: #ffffff !important;
      box-shadow: 0 0 0 3px rgba(138, 28, 28, 0.12) !important;
      transform: translateY(-1px);
    }
    .otp-digit.filled {
      border-color: #8A1C1C;
      background: #ffffff;
    }
  `;
  document.head.appendChild(styleOverride);

  const statusEl = document.getElementById('auth-status');
  const detailEl = document.getElementById('auth-detail');
  const actionArea = document.getElementById('auth-action');

  const ICONS = {
    loading: `<svg class="status-spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A1C1C" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>`,
    ready: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A1C1C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="m9 12 2 2 4-4"></path></svg>`,
    email: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A1C1C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path></svg>`,
    success: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#15803d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
    error: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
  };

  function setStatus(type, text) {
    if (!statusEl) return;
    statusEl.className = `status-badge ${type}`;
    const iconSvg = ICONS[type] || ICONS.loading;
    statusEl.innerHTML = `${iconSvg}<span>${text}</span>`;
  }

  function setDetail(text) {
    if (detailEl) detailEl.textContent = text;
  }

  /**
   * Push a Supabase session to the bridge server.
   */
  async function pushSessionToBridge(session) {
    const res = await fetch(`${BRIDGE_URL}/api/auth/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: session.refresh_token,
        access_token: session.access_token,
      }),
    });
    if (!res.ok) throw new Error(`Push failed: ${res.status}`);
  }

  /**
   * Persist Supabase session + user to chrome.storage, then push to bridge.
   */
  async function persistAndPush(data) {
    // 1. Push to desktop bridge first so the desktop app is immediately logged in
    await pushSessionToBridge(data);

    // 2. Persist session and user to storage and notify any open extension pages
    const provider = data.user?.app_metadata?.provider || (data.user?.identities?.[0]?.provider) || 'email';
    const storageUpdates = {
      supabase_auth_session: JSON.stringify({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_at,
        expires_in: data.expires_in,
      }),
      supabase_user: JSON.stringify(data.user),
      desktop_bridge_synced_at: Date.now(),
    };

    if (data.user?.email) {
      const meta = data.user.user_metadata || {};
      const googleIdentity = data.user.identities?.find(i => i.provider === 'google');
      const googleMeta = googleIdentity?.identity_data || {};

      // Check existing stored user if email matches to preserve Google avatar/name
      const prevStored = await new Promise(r => chrome.storage.local.get(['jyut_auth_user'], res => r(res?.jyut_auth_user)));
      let prevUser = null;
      if (prevStored) {
        try { prevUser = typeof prevStored === 'string' ? JSON.parse(prevStored) : prevStored; } catch(_) {}
      }
      const isSameEmail = prevUser && prevUser.email?.toLowerCase() === data.user.email.toLowerCase();

      const name = meta.full_name || meta.name || googleMeta.full_name || googleMeta.name || (isSameEmail ? prevUser?.name : null) || data.user.email.split('@')[0];
      const avatar = meta.avatar_url || googleMeta.avatar_url || (isSameEmail ? prevUser?.avatar : '') || '';

      storageUpdates.jyut_auth_user = JSON.stringify({
        id: data.user.id,
        email: data.user.email,
        name: name,
        avatar: avatar,
        provider: provider,
      });
    }

    chrome.storage.local.set(storageUpdates);
  }

  /**
   * Show Google OAuth login button with optional OTP toggle
   */
  function showLoginOptions(emailHint = '') {
    if (!actionArea) return;
    setStatus('ready', '請點擊下方登入');
    setDetail('點擊使用 Google 帳號授權，授權成功後桌面客戶端將自動登入。');

    const redirectUrl = encodeURIComponent(window.location.origin + '/auth/verify');
    const googleAuthUrl = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${redirectUrl}`;

    actionArea.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; gap: 14px; margin-top: 10px;">
        <a href="${googleAuthUrl}" id="bridge-google-btn"
          style="display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%;
                 padding: 13px 20px; font-size: 14px; font-weight: 600; background: #ffffff;
                 color: #1e293b; border: 1.5px solid #e2e8f0; border-radius: 12px;
                 text-decoration: none; box-shadow: 0 2px 6px rgba(138, 28, 28, 0.04);
                 cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);"
          onmouseover="this.style.borderColor='#8A1C1C'; this.style.color='#8A1C1C'; this.style.transform='translateY(-1px)'; this.style.boxShadow='0 4px 14px rgba(138, 28, 28, 0.12)';"
          onmouseout="this.style.borderColor='#e2e8f0'; this.style.color='#1e293b'; this.style.transform='translateY(0)'; this.style.boxShadow='0 2px 6px rgba(138, 28, 28, 0.04)';">
          <svg width="18" height="18" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
          </svg>
          <span>使用 Google 帳號一鍵登入</span>
        </a>

        ${emailHint ? `
          <button id="bridge-toggle-otp"
            style="display: inline-flex; align-items: center; gap: 6px; background: none; border: none; font-size: 12.5px; font-weight: 500; color: #8A1C1C; cursor: pointer; padding: 6px 12px; border-radius: 8px; transition: all 0.2s;"
            onmouseover="this.style.background='#fdf2f2'; this.style.color='#741717';"
            onmouseout="this.style.background='none'; this.style.color='#8A1C1C';">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8A1C1C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="4" width="20" height="16" rx="2"></rect>
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
            </svg>
            <span>改用郵箱驗證碼登入 (${emailHint})</span>
          </button>
        ` : ''}
      </div>
    `;

    document.getElementById('bridge-toggle-otp')?.addEventListener('click', () => {
      sendAndShowOtp(emailHint);
    });
  }

  /**
   * Send and show OTP input
   */
  async function sendAndShowOtp(email) {
    if (!actionArea) return;
    setStatus('loading', '正在發送驗證碼…');
    setDetail(`正在向 ${email} 發送安全驗證碼…`);

    try {
      const otpRes = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
        body: JSON.stringify({ email, create_user: true }),
      });

      if (!otpRes.ok) {
        const err = await otpRes.json().catch(() => ({}));
        throw new Error(err.msg || err.message || `發送失敗 (${otpRes.status})`);
      }

      setStatus('email', '驗證碼已發送');
      setDetail(`請查收 ${email} 的收件匣並輸入 6 位驗證碼：`);

      actionArea.innerHTML = `
        <div style="margin-top: 14px; display: flex; flex-direction: column; align-items: center; gap: 18px; width: 100%;">
          <div id="bridge-otp-container" style="display: flex; gap: 8px; justify-content: center; width: 100%;">
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="0" autocomplete="one-time-code" />
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="1" />
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="2" />
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="3" />
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="4" />
            <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit" data-index="5" />
          </div>
          
          <div style="display: flex; gap: 10px; width: 100%;">
            <button id="bridge-otp-back"
              style="flex: 1; padding: 12px; font-size: 13px; font-weight: 600; background: #f1f5f9; color: #475569;
                     border: 1px solid #e2e8f0; border-radius: 10px; cursor: pointer; transition: background 0.2s;"
              onmouseover="this.style.background='#e2e8f0';"
              onmouseout="this.style.background='#f1f5f9';">
              返回
            </button>
            <button id="bridge-otp-submit"
              style="flex: 2; padding: 12px; font-size: 13px; font-weight: 600; background: #8A1C1C;
                     color: #fff; border: none; border-radius: 10px; cursor: pointer; transition: background 0.2s;
                     box-shadow: 0 2px 8px rgba(138, 28, 28, 0.25);"
              onmouseover="this.style.background='#741717';"
              onmouseout="this.style.background='#8A1C1C';">
              驗證並登入
            </button>
          </div>
          <p id="bridge-otp-error" style="color: #b91c1c; font-size: 12.5px; font-weight: 500; margin: 0; display: none;"></p>
        </div>
      `;

      const digitInputs = Array.from(document.querySelectorAll('.otp-digit'));
      const submitBtn = document.getElementById('bridge-otp-submit');
      const backBtn = document.getElementById('bridge-otp-back');
      const otpError = document.getElementById('bridge-otp-error');

      function getOtpValue() {
        return digitInputs.map(input => input.value).join('');
      }

      digitInputs.forEach((input, index) => {
        input.addEventListener('input', (e) => {
          const raw = input.value.replace(/\D/g, '');
          input.value = raw ? raw.slice(-1) : '';
          if (input.value) {
            input.classList.add('filled');
            if (index < digitInputs.length - 1) {
              digitInputs[index + 1].focus();
            }
          } else {
            input.classList.remove('filled');
          }

          if (getOtpValue().length === 6) {
            verifyOtp();
          }
        });

        input.addEventListener('keydown', (e) => {
          if (e.key === 'Backspace') {
            if (!input.value && index > 0) {
              digitInputs[index - 1].value = '';
              digitInputs[index - 1].classList.remove('filled');
              digitInputs[index - 1].focus();
            } else {
              input.value = '';
              input.classList.remove('filled');
            }
          } else if (e.key === 'ArrowLeft' && index > 0) {
            digitInputs[index - 1].focus();
          } else if (e.key === 'ArrowRight' && index < digitInputs.length - 1) {
            digitInputs[index + 1].focus();
          } else if (e.key === 'Enter') {
            verifyOtp();
          }
        });

        input.addEventListener('paste', (e) => {
          e.preventDefault();
          const pasteData = (e.clipboardData || window.clipboardData).getData('text');
          const digits = pasteData.replace(/\D/g, '').slice(0, 6);
          if (!digits) return;
          digits.split('').forEach((char, i) => {
            if (digitInputs[i]) {
              digitInputs[i].value = char;
              digitInputs[i].classList.add('filled');
            }
          });
          const nextFocus = Math.min(digits.length, digitInputs.length - 1);
          digitInputs[nextFocus].focus();
          if (digits.length === 6) {
            verifyOtp();
          }
        });

        input.addEventListener('focus', () => {
          input.select();
        });
      });

      digitInputs[0]?.focus();
      backBtn?.addEventListener('click', () => showLoginOptions(email));

      async function verifyOtp() {
        const token = getOtpValue();
        if (!token || token.length < 6) {
          if (otpError) { otpError.textContent = '請輸入完整的 6 位驗證碼'; otpError.style.display = 'block'; }
          return;
        }
        if (otpError) otpError.style.display = 'none';
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '驗證中…'; }

        try {
          let res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
            body: JSON.stringify({ email, token, type: 'email' }),
          });
          if (!res.ok) {
            // For brand-new signups, Supabase might expect type: 'signup'
            const retryRes = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
              body: JSON.stringify({ email, token, type: 'signup' }),
            });
            if (retryRes.ok) {
              res = retryRes;
            } else {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.msg || err.message || `驗證失敗 (${res.status})`);
            }
          }
          const data = await res.json();
          setStatus('success', '登入成功！');
          setDetail('桌面端已自動完成登入，此頁面將自動關閉。');
          if (actionArea) actionArea.innerHTML = '';

          await persistAndPush(data);
          setTimeout(() => window.close(), 2500);
        } catch (e) {
          if (otpError) { otpError.textContent = e.message; otpError.style.display = 'block'; }
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '驗證並登入'; }
        }
      }

      submitBtn?.addEventListener('click', verifyOtp);
    } catch (e) {
      setStatus('error', '發送失敗');
      setDetail(e.message || '請稍後再試');
      showLoginOptions(email);
    }
  }

  // ── Main Entry ──

  // 1. Check if redirected back with OAuth tokens in URL hash (#access_token=...&refresh_token=...)
  const hash = window.location.hash;
  if (hash && hash.includes('access_token=')) {
    const params = new URLSearchParams(hash.substring(1));
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    const expiresIn = parseInt(params.get('expires_in') || '3600', 10);

    if (accessToken && refreshToken) {
      setStatus('loading', '正在建立連線…');
      setDetail('Google 授權驗證成功，正在同步至桌面客戶端…');

      fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'apikey': SUPABASE_ANON_KEY
        }
      })
      .then(r => r.json())
      .then(async (user) => {
        const sessionData = {
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: expiresIn,
          expires_at: Math.floor(Date.now() / 1000) + expiresIn,
          user: user
        };

        setStatus('success', '登入成功！');
        setDetail(`歡迎回來，${user.user_metadata?.full_name || user.email}！桌面端已自動登入，即將自動關閉。`);
        if (actionArea) actionArea.innerHTML = '';

        await persistAndPush(sessionData);
        setTimeout(() => window.close(), 2500);
      })
      .catch((err) => {
        setStatus('error', '登入失敗');
        setDetail(err.message || '無法獲取用戶資料，請重試。');
        showLoginOptions();
      });

      return;
    }
  }

  // 2. Check storage for existing Supabase session or Jyut user
  chrome.storage.local.get(['supabase_auth_session', 'jyut_auth_user'], async (res) => {
    // Case A: Has active Supabase session → directly push and close
    if (res.supabase_auth_session) {
      try {
        const session = JSON.parse(res.supabase_auth_session);
        if (session?.access_token && session?.refresh_token) {
          const now = Date.now() / 1000;
          if (!session.expires_at || now < session.expires_at) {
            setStatus('loading', '正在同步至桌面端…');
            await pushSessionToBridge(session);
            setStatus('success', '登入成功！');
            setDetail('桌面客戶端已自動完成登入，此頁面將自動關閉。');
            setTimeout(() => window.close(), 2000);
            return;
          }
        }
      } catch {}
    }

    // Case B: No active session → show Google login button
    let emailHint = '';
    if (res.jyut_auth_user) {
      try {
        const user = typeof res.jyut_auth_user === 'string'
          ? JSON.parse(res.jyut_auth_user) : res.jyut_auth_user;
        if (user?.email) emailHint = user.email;
      } catch {}
    }

    showLoginOptions(emailHint);
  });
})();
