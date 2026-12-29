/**
 * Lightweight analytics relay helper for content scripts.
 * Never makes direct external fetch requests (avoids host-page CSP blocks,
 * missing chrome.storage.session, and tab-close aborts).
 */
export function trackContentEvent(name, params = {}) {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
      const res = chrome.runtime.sendMessage({ action: 'trackEvent', name, params });
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    }
  } catch (e) {}
}
