// Loaded synchronously in <head> by every themed extension page
// (options, wordbook, spelling, whats-new, data-licence, privacy-policy).
(function () {
  var root = document.documentElement;
  var SWITCHING_STYLE_ID = 'jyut-theme-switching';

  function resolveDark(theme) {
    theme = theme || 'auto';
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  // Keep the inline <html> background (set below to avoid a white flash before
  // CSS loads) in step with whatever the page's own CSS paints on <body>.
  function syncRootBackground() {
    if (!document.body) return;
    root.style.backgroundColor = '';
    var bg = getComputedStyle(document.body).backgroundColor;
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
      root.style.backgroundColor = bg;
    }
  }

  /**
   * Apply a UI theme ('light' | 'dark' | 'auto') atomically: every element
   * snaps to the new palette in the same frame. Transitions are suspended only
   * for the switch itself, so hover/focus/toggle animations are unaffected.
   * Returns whether the resolved theme is dark.
   */
  window.jyutApplyTheme = function (theme) {
    var isDark = resolveDark(theme);
    var wasDark = root.getAttribute('data-theme') === 'dark';
    if (isDark === wasDark) {
      syncRootBackground();
      return isDark;
    }

    var prev = document.getElementById(SWITCHING_STYLE_ID);
    if (prev) prev.remove();
    var style = document.createElement('style');
    style.id = SWITCHING_STYLE_ID;
    style.textContent = '*,*::before,*::after{transition:none!important}';
    (document.head || root).appendChild(style);

    if (isDark) root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    syncRootBackground();

    // Flush styles while transitions are off so the new colours become the
    // "before-change" values; re-enabling afterwards then animates nothing.
    if (document.body) void document.body.offsetHeight;
    var nextFrame = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    nextFrame(function () {
      nextFrame(function () {
        style.remove();
      });
    });
    return isDark;
  };

  try {
    var theme = localStorage.getItem('jyutping_ui_theme') || 'auto';
    if (resolveDark(theme)) {
      root.setAttribute('data-theme', 'dark');
      root.style.backgroundColor = '#121214';
    }
  } catch (e) {}
})();
