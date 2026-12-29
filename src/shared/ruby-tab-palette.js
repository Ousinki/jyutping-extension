/**
 * 內嵌注音「書籤色籤（Bookmark Tab）」色板與背景模式正規化（純函數，供 content script 與單元測試共用）。
 *
 * 設計規範（1:1 對齊 Rubi Japanese / Rubi Chinese Superscript Ruby）：
 * - 五款彩色圓點：上方連體色籤採用緊湊上圓下平（4px 4px 0 0，padding 2px 4px 1px 4px），
 *   以同色系半透明寶石底色（chipWash）疊於 #1a1a1a 炭黑底之上，配高對比亮色字（五款均達 WCAG AAA ≥ 7:1），
 *   下方詞組鋪同色系半透明底襯與底部雙細線（underline double 2px, offset 3px）；
 * - 虛線底線（ruby-underline）與虛線方框（ruby-border）：詞組中間完全不鋪背景高亮色（wash: 'transparent'），
 *   上方色籤改用無彩色中性炭灰底配灰白字（#37393B / #ECEEF2），下方僅繪製中性灰虛線底線或虛線方框。
 */

export const RUBY_NEUTRAL_TAB_PALETTE = Object.freeze({
  tabBg: '#37393B',
  tabFg: '#ECEEF2',
  chipWash: 'rgba(148, 154, 164, 0.24)',
  washLight: 'transparent',
  ruleLight: '#787C82',
  washDark: 'transparent',
  ruleDark: '#A8ADB5',
});

export const RUBY_TAB_PALETTES = Object.freeze({
  'ruby-red': Object.freeze({
    tabBg: '#4D2329',
    tabFg: '#FFB3C1',
    chipWash: 'rgba(224, 62, 82, 0.26)',
    washLight: 'rgba(224, 62, 82, 0.22)',
    ruleLight: '#E03E52',
    washDark: 'rgba(224, 62, 82, 0.28)',
    ruleDark: '#FF758F',
  }),
  'ruby-blue': Object.freeze({
    tabBg: '#233758',
    tabFg: '#A8CEFF',
    chipWash: 'rgba(59, 130, 246, 0.28)',
    washLight: 'rgba(59, 130, 246, 0.22)',
    ruleLight: '#3B82F6',
    washDark: 'rgba(59, 130, 246, 0.28)',
    ruleDark: '#60A5FA',
  }),
  'ruby-green': Object.freeze({
    tabBg: '#1B4835',
    tabFg: '#7CEAB9',
    chipWash: 'rgba(31, 191, 122, 0.28)',
    washLight: 'rgba(31, 191, 122, 0.22)',
    ruleLight: '#1FBF7A',
    washDark: 'rgba(31, 191, 122, 0.28)',
    ruleDark: '#5FE0A3',
  }),
  'ruby-orange': Object.freeze({
    tabBg: '#544515',
    tabFg: '#FDE047',
    chipWash: 'rgba(234, 179, 8, 0.28)',
    washLight: 'rgba(234, 179, 8, 0.24)',
    ruleLight: '#EAB308',
    washDark: 'rgba(234, 179, 8, 0.28)',
    ruleDark: '#FDE047',
  }),
  'ruby-purple': Object.freeze({
    tabBg: '#3A2C58',
    tabFg: '#D2C4FF',
    chipWash: 'rgba(139, 92, 246, 0.28)',
    washLight: 'rgba(139, 92, 246, 0.22)',
    ruleLight: '#8B5CF6',
    washDark: 'rgba(139, 92, 246, 0.28)',
    ruleDark: '#A78BFA',
  }),
});

/**
 * 將 storage 內的 rubyRtBackground 正規化為四種有效模式之一。
 * - 未設定（undefined / null / ''）或不認得的值預設為 'tab'（書籤色籤，排第 1 位）；
 * - 舊版布爾值 true -> 'solid'，false -> 'none'；
 * - 明確選擇 'none' / 'fade' / 'solid' / 'tab' 原樣保留。
 *
 * @param {unknown} val
 * @returns {'tab' | 'fade' | 'solid' | 'none'}
 */
export function normalizeRubyRtBackground(val) {
  if (val === true || val === 'solid') return 'solid';
  if (val === false || val === 'none') return 'none';
  if (val === 'fade') return 'fade';
  if (val === 'tab') return 'tab';
  return 'tab';
}

/**
 * 依選中的懸停色系與網頁明暗底色解析書籤色籤的色值與雙底線開關。
 *
 * @param {string} rubyHoverStyle
 * @param {boolean} isDark
 * @returns {{ tabBg: string, tabFg: string, chipWash: string, wash: string, rule: string, useDoubleRule: boolean }}
 */
export function resolveRubyTabPalette(rubyHoverStyle, isDark) {
  const isDashedVariant = rubyHoverStyle === 'ruby-underline' || rubyHoverStyle === 'ruby-border';
  const base = isDashedVariant
    ? RUBY_NEUTRAL_TAB_PALETTE
    : (RUBY_TAB_PALETTES[rubyHoverStyle] || RUBY_TAB_PALETTES['ruby-red']);
  return {
    tabBg: base.tabBg,
    tabFg: base.tabFg,
    chipWash: base.chipWash,
    wash: isDark ? base.washDark : base.washLight,
    rule: isDark ? base.ruleDark : base.ruleLight,
    useDoubleRule: !isDashedVariant,
  };
}
