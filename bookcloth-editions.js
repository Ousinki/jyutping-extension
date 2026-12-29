/**
 * JHK 書布版本（懸浮窗主題的唯一來源）。
 *
 * 六款書布與 app/lib/ui/theme/bookcloth.dart 完全一致：每款有淺 / 深兩組 BookclothTone
 * （edge / mid / deep / petal / glow）與各自的洋紫荊花瓣排法（hub / turn / mirrored）。
 * 懸浮窗 = 書布標題帶（象牙白襯線詞頭）+ 紙面正文；紙面分淺色（暖象牙紙）與深色（暖曜石），
 * 與版本獨立組合：6 款 × 淺 / 深。
 *
 * 本模組不依賴 chrome.*：content script（esbuild 打包）、選項頁（ES module）、background 的儲存遷移、
 * build.mjs 的 SVG 生成與 node 測試共用。
 */

/** 布面上的象牙白（AppPalette.onBookcloth） */
export const IVORY = '#FFF7F3';

/** 布面上象牙白的透明度級別（同 Bookcloth.bodyAlpha 等，經對比度檢查） */
export const ON_CLOTH_ALPHA = Object.freeze({ body: 0.94, secondary: 0.88, graphic: 0.7, disc: 0.12, press: 0.06 });

const PETAL_ALPHA = 0x3d / 255; // ≈ 0.24
const GLOW_ALPHA_LIGHT = 0x24 / 255; // ≈ 0.14
const GLOW_ALPHA_DARK = 0x1f / 255; // ≈ 0.12

const tone = (edge, mid, deep, petal, glow, glowAlpha, petalAlpha = PETAL_ALPHA) => Object.freeze({ edge, mid, deep, petal, petalAlpha, glow, glowAlpha });

/** 淺色布面（素麻）上的前景：暖深炭墨，像亞麻布上的活版印刷 */
export const LINEN_INK = '#211A17';

/**
 * 全部版本，也是每日輪換的次序。只可以在尾端加新款（次序改了，輪換會跳）。
 * hub 是 Flutter Alignment（-1..1），turn 是整組花瓣的旋轉（一圈 = 1）。
 */
export const EDITIONS = Object.freeze([
  Object.freeze({
    id: 'wine',
    names: { 'zh-HK': '酒紅', yue: '酒紅', 'zh-CN': '酒红', en: 'Wine', ja: 'ワイン', ko: '와인' },
    light: tone('#8A333E', '#6E2831', '#541D23', '#2A0A10', '#F0B8BC', GLOW_ALPHA_LIGHT),
    dark: tone('#7C2D38', '#61222B', '#46171D', '#1C0509', '#F0B8BC', GLOW_ALPHA_DARK),
    hub: { x: 0.62, y: 0.30 }, turn: 0, mirrored: false,
  }),
  Object.freeze({
    id: 'harbour',
    names: { 'zh-HK': '維港靛', yue: '維港靛', 'zh-CN': '维港靛', en: 'Harbour', ja: 'ハーバー', ko: '하버' },
    light: tone('#394C70', '#2C3C5C', '#1E2A44', '#0B1224', '#B9C8EA', GLOW_ALPHA_LIGHT),
    dark: tone('#314263', '#263450', '#19233A', '#070C1A', '#B9C8EA', GLOW_ALPHA_DARK),
    hub: { x: 0.70, y: 0.55 }, turn: 0.08, mirrored: false,
  }),
  Object.freeze({
    id: 'pine',
    names: { 'zh-HK': '松綠', yue: '松綠', 'zh-CN': '松绿', en: 'Pine', ja: 'パイン', ko: '파인' },
    light: tone('#2F4F44', '#2A463C', '#1C322A', '#0A1C15', '#BFE0D0', GLOW_ALPHA_LIGHT),
    dark: tone('#2E4C41', '#233B32', '#172A23', '#06140F', '#BFE0D0', GLOW_ALPHA_DARK),
    hub: { x: 0.56, y: 0.10 }, turn: 0.31, mirrored: true,
  }),
  Object.freeze({
    id: 'puerh',
    names: { 'zh-HK': '普洱', yue: '普洱', 'zh-CN': '普洱', en: 'Pu-erh', ja: 'プーアル', ko: '보이차' },
    light: tone('#684128', '#5A3823', '#402616', '#200F06', '#ECCFA8', GLOW_ALPHA_LIGHT),
    dark: tone('#664028', '#4E301E', '#372012', '#170A04', '#ECCFA8', GLOW_ALPHA_DARK),
    hub: { x: 0.74, y: 0.02 }, turn: 0.55, mirrored: false,
  }),
  Object.freeze({
    id: 'aubergine',
    names: { 'zh-HK': '茄紫', yue: '茄紫', 'zh-CN': '茄紫', en: 'Aubergine', ja: 'オーベルジーヌ', ko: '가지색' },
    light: tone('#5E3A5C', '#482B48', '#331C34', '#180A1A', '#E2C2E0', GLOW_ALPHA_LIGHT),
    dark: tone('#53324F', '#3F253D', '#2B172B', '#110613', '#E2C2E0', GLOW_ALPHA_DARK),
    hub: { x: 0.52, y: 0.62 }, turn: 0.72, mirrored: true,
  }),
  Object.freeze({
    id: 'ink',
    names: { 'zh-HK': '墨', yue: '墨', 'zh-CN': '墨', en: 'Ink', ja: '墨', ko: '먹' },
    light: tone('#4C4245', '#3A3134', '#282023', '#0E090B', '#E6D6D8', GLOW_ALPHA_LIGHT),
    dark: tone('#453B3E', '#342B2E', '#231B1E', '#080405', '#E6D6D8', GLOW_ALPHA_DARK),
    hub: { x: 0.80, y: 0.40 }, turn: 0.90, mirrored: false,
  }),
  // 素麻：未漂白的檔案亞麻布面。唯一的淺色布面——前景改用暖深炭墨（onCloth），花瓣是極淡的暖褐「素壓」，
  // 白色花瓣像布面受光；細紙紋加上一層橫向的麻紗紋理。點綴色用克制的 JHK 深紅。
  // app 的 bookcloth.dart 與 ios/JyutShared/Bookcloth.swift 也有這一款（色值相同）；三處都不加入每日輪換（見 DAILY_EDITION_IDS）。
  Object.freeze({
    id: 'linen',
    names: { 'zh-HK': '素麻', yue: '素麻', 'zh-CN': '素麻', en: 'Linen', ja: 'リネン', ko: '리넨' },
    light: tone('#F1EBDF', '#E7DECF', '#DCD1BE', '#5E4C38', '#FFFFFF', 0.40, 0.075),
    dark: tone('#E6DDCD', '#DBD0BD', '#CFC2AB', '#56442F', '#FFFFFF', 0.32, 0.075),
    hub: { x: 0.58, y: 0.48 }, turn: 0.42, mirrored: true,
    lightCloth: true,
    onCloth: LINEN_INK,
    // 淺布在白色網頁上需要清楚的邊：標題帶下緣 / 精簡標籤邊框（line）與選區浮窗書脊（spine）用麻線色
    line: '#B3A186',
    spine: '#8F7C63',
    speck: '#7A6650',
    accent: { light: '#8A1C1C', lightHover: '#A82626', dark: '#E8A39B', darkHover: '#F2C2BB' },
  }),
]);

export const EDITION_IDS = Object.freeze(EDITIONS.map((e) => e.id));
/**
 * 每日輪換只在 app 同款的六款之間（同 Bookcloth.forDate，與 app 同一天顯示同一款）；
 * 素麻是淺色布面（app 也有這一款，同樣不輪換），需手動選擇。
 */
export const DAILY_EDITION_IDS = Object.freeze(['wine', 'harbour', 'pine', 'puerh', 'aubergine', 'ink']);
export const DEFAULT_EDITION = 'wine';
/** 「每日輪換」設定值 */
export const DAILY = 'daily';
/** 已遷移到書布主題系統的標記（chrome.storage.sync.popupThemeVersion） */
export const THEME_VERSION = 2;

export function editionById(id) {
  return EDITIONS.find((e) => e.id === id) || null;
}

/** 每日輪換（同 Bookcloth.forDate）：同一天永遠是同一款，相鄰兩天一定不同；只看本地年月日 */
export function editionForDate(date = new Date()) {
  const day = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 0, 1)) / 86400000);
  const n = DAILY_EDITION_IDS.length;
  return editionById(DAILY_EDITION_IDS[((day % n) + n) % n]);
}

/** 布面上的前景色（深色布面為象牙白，素麻為暖深炭墨） */
export function onClothColor(edition) {
  return (edition && edition.onCloth) || IVORY;
}

/** 設定值（版本 id 或 'daily'）→ 實際使用的版本 */
export function resolveEdition(setting, date = new Date()) {
  if (setting === DAILY) return editionForDate(date);
  return editionById(setting) || editionById(DEFAULT_EDITION);
}

// ───────────────────────── 顏色工具 ─────────────────────────

function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function rgbToHex(rgb) {
  return '#' + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
}

/** a 與 b 混合（t = b 的比例） */
export function mix(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A.map((c, i) => c + (B[i] - c) * t));
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${+alpha.toFixed(3)})`;
}

export function luminance(hex) {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** fg 以 alpha 疊在 bg 上的實際顏色 */
export function composite(fg, alpha, bg) {
  const F = hexToRgb(fg);
  const B = hexToRgb(bg);
  return rgbToHex(F.map((c, i) => c * alpha + B[i] * (1 - alpha)));
}

// ───────────────────────── 紙面調色 ─────────────────────────

const LIGHT_PAPER = '#FBF7F1';
const LIGHT_INK = '#2A2224';
const DARK_PAPER = '#1C1A1A';
const DARK_INK = '#ECE6E1';

/**
 * 某版本在淺 / 深紙面上的調色。點綴色（粵拼、交叉參照、展開中的序號、網頁高亮下劃線）取自該版本：
 *   淺紙面：版本淺色 mid（深而沉穩的布色墨）；深紙面：版本的受光花瓣色 glow（粉 / 靛藍 / 薄荷 / 茶 / 藕紫 / 灰），在暗底上清晰可讀。
 * 所有文字色都在測試中檢查 ≥ 4.5:1。
 */
export function paperPalette(edition, surface) {
  const e = edition || editionById(DEFAULT_EDITION);
  if (surface === 'dark') {
    // 暖曜石紙面略帶版本色；淺色布面（素麻）的 deep 是淺色，改用麻線色極輕微地調色，避免紙面變灰
    const bg = e.lightCloth ? mix(DARK_PAPER, e.spine || e.dark.deep, 0.06) : mix(DARK_PAPER, e.dark.deep, 0.18);
    // 深紙面點綴：版本自己的受光花瓣色（glow），略加布色使其不至於粉白；素麻用淺深紅
    const accent = e.accent ? e.accent.dark : mix(e.light.glow, e.light.edge, 0.15);
    return {
      surface: 'dark',
      bg,
      text: DARK_INK,
      muted: mix(DARK_INK, bg, 0.3),
      label: mix(DARK_INK, bg, 0.42),
      accent,
      accentHover: e.accent ? e.accent.darkHover : mix(accent, IVORY, 0.35),
      defColor: mix(DARK_INK, bg, 0.3),
      exampleBg: mix(bg, IVORY, 0.03),
      border: rgba(IVORY, 0.13),
      divider: rgba(IVORY, 0.08),
      dividerStrong: rgba(IVORY, 0.12),
      btnBg: rgba(IVORY, 0.07),
      btnHover: rgba(IVORY, 0.12),
      activeBg: rgba(accent, 0.12),
      highlightUnderline: rgba(accent, 0.8),
    };
  }
  const accent = e.accent ? e.accent.light : e.light.mid;
  return {
    surface: 'light',
    bg: LIGHT_PAPER,
    text: LIGHT_INK,
    muted: mix(LIGHT_INK, LIGHT_PAPER, 0.28),
    label: mix(LIGHT_INK, LIGHT_PAPER, 0.32),
    accent,
    accentHover: e.accent ? e.accent.lightHover : e.light.edge,
    defColor: mix(LIGHT_INK, LIGHT_PAPER, 0.28),
    exampleBg: mix(LIGHT_PAPER, e.light.edge, 0.035),
    border: rgba(e.spine || e.light.deep, e.spine ? 0.4 : 0.26),
    divider: rgba(e.spine || e.light.deep, 0.09),
    dividerStrong: rgba(e.spine || e.light.deep, 0.14),
    btnBg: rgba(e.spine || e.light.deep, 0.06),
    btnHover: rgba(e.spine || e.light.deep, 0.1),
    activeBg: rgba(accent, 0.07),
    highlightUnderline: rgba(accent, 0.6),
  };
}

/**
 * 套用到彈窗元素的 CSS 變量（--popup-* 供既有樣式使用，--jy-cloth-* 供書布材質使用）。
 * @param {object} edition
 * @param {'light'|'dark'} surface
 */
export function buildThemeVars(edition, surface) {
  const e = edition || editionById(DEFAULT_EDITION);
  const p = paperPalette(e, surface);
  const t = surface === 'dark' ? e.dark : e.light;
  return {
    '--popup-bg': p.bg,
    '--popup-border': p.border,
    '--popup-text': p.text,
    '--popup-text-muted': p.muted,
    '--popup-text-label': p.label,
    '--popup-accent': p.accent,
    '--popup-accent-hover': p.accentHover,
    '--popup-word-color': onClothColor(e),
    '--popup-def-color': p.defColor,
    '--popup-def-yue': p.text,
    '--popup-divider': p.divider,
    '--popup-divider-strong': p.dividerStrong,
    '--popup-example-bg': p.exampleBg,
    '--popup-btn-bg': p.btnBg,
    '--popup-btn-hover': p.btnHover,
    '--popup-btn-speaking': p.accent,
    '--popup-btn-speaking-text': surface === 'dark' ? p.bg : IVORY,
    '--popup-active-bg': p.activeBg,
    '--jy-cloth-edge': t.edge,
    '--jy-cloth-mid': t.mid,
    '--jy-cloth-deep': t.deep,
    // 箭頭接在布面受光的上緣：取 edge 與 mid 之間
    '--jy-cloth-arrow': mix(t.edge, t.mid, 0.4),
    // 布面前景（標題詞頭、齒輪、精簡標籤拼音）與其透明度級別
    '--jy-on-cloth': onClothColor(e),
    '--jy-on-cloth-secondary': rgba(onClothColor(e), ON_CLOTH_ALPHA.secondary),
    '--jy-on-cloth-graphic': rgba(onClothColor(e), ON_CLOTH_ALPHA.graphic),
    '--jy-on-cloth-disc': rgba(onClothColor(e), e.lightCloth ? 0.08 : ON_CLOTH_ALPHA.disc),
    // 布面邊線（標題帶下緣、精簡標籤邊框、箭頭描邊）與選區浮窗書脊
    '--jy-cloth-line': e.line || t.deep,
    '--jy-cloth-spine': e.spine || t.mid,
  };
}

// ───────────────────────── 布面 SVG ─────────────────────────

/** 一片花瓣：由花心出發的不對稱水滴形（同 bookcloth_surface.dart 的 _petal，單位長度） */
const PETAL_PATH = 'M0 0 C.42 -.30 .94 -.24 1 .10 C.90 .54 .36 .52 0 0 Z';
const DARK_TURNS = [-0.04, 0.17, 0.39, 0.60, 0.80];
const DARK_REACH = [1.00, 0.86, 0.96, 0.82, 0.92];
const n4 = (v) => +v.toFixed(2);

/** 書布 SVG 的檔名（相對擴展根目錄） */
export function clothAssetPath(id, surface) {
  return `assets/bookcloth/${id}-${surface === 'dark' ? 'dark' : 'light'}.svg`;
}

export function paperAssetPath(surface) {
  return `assets/bookcloth/paper-${surface === 'dark' ? 'dark' : 'light'}.svg`;
}

/**
 * 生成某版本的書布面 SVG：三段漸層布面 + 五片深色花瓣（重疊處自然加深）+ 兩片受光花瓣 + 固定種子細紙紋。
 * 尺寸對應懸浮窗標題帶（以 cover 裁切顯示）。
 */
export function renderClothSvg(edition, surface, { width = 360, height = 64 } = {}) {
  const t = surface === 'dark' ? edition.dark : edition.light;
  const cx = n4(((edition.hub.x + 1) / 2) * width);
  const cy = n4(((edition.hub.y + 1) / 2) * height);
  const r = Math.max(height * 0.95, width * 0.46);
  const petal = (turnFrac, reach) => {
    const deg = n4((turnFrac + edition.turn) * 360);
    const mirror = edition.mirrored ? ' scale(-1 1)' : '';
    return `<use href="#p" transform="translate(${cx} ${cy})${mirror} rotate(${deg}) scale(${n4(r * reach)})"/>`;
  };
  const [dr, dg, db] = hexToRgb(edition.speck || t.deep).map((c) => +(c / 255).toFixed(3));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice">
  <!-- JHK 書布「${edition.names['zh-HK']}」（${surface === 'dark' ? '深' : '淺'}）：由 bookcloth-editions.js 生成，請勿手改（npm run build） -->
  <defs>
    <linearGradient id="c" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${t.edge}"/>
      <stop offset=".52" stop-color="${t.mid}"/>
      <stop offset="1" stop-color="${t.deep}"/>
    </linearGradient>
    <path id="p" d="${PETAL_PATH}"/>
    <filter id="gl" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="7" stitchTiles="stitch"/>
      <feColorMatrix values="0 0 0 0 1  0 0 0 0 .97  0 0 0 0 .95  9 0 0 0 -5.5"/>
    </filter>
    <filter id="gd" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="23" stitchTiles="stitch"/>
      <feColorMatrix values="0 0 0 0 ${dr}  0 0 0 0 ${dg}  0 0 0 0 ${db}  9 0 0 0 -5.5"/>
    </filter>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#c)"/>
  <g fill="${t.petal}" fill-opacity="${n4(t.petalAlpha)}">
    ${DARK_TURNS.map((tf, i) => petal(tf, DARK_REACH[i])).join('\n    ')}
  </g>
  <g fill="${t.glow}" fill-opacity="${n4(t.glowAlpha)}">
    ${petal(0.50, 0.74)}
    ${petal(0.71, 0.58)}
  </g>
  <rect width="${width}" height="${height}" filter="url(#gl)" opacity=".3"/>
  <rect width="${width}" height="${height}" filter="url(#gd)" opacity="${edition.lightCloth ? '.22' : '.3'}"/>${edition.lightCloth ? `
  <!-- 麻紗：橫向拉長的噪點，像未漂白亞麻的粗細紗線 -->
  <filter id="w" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9 0.06" numOctaves="2" seed="41" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 ${dr}  0 0 0 0 ${dg}  0 0 0 0 ${db}  6 0 0 0 -3.6"/>
  </filter>
  <rect width="${width}" height="${height}" filter="url(#w)" opacity=".14"/>` : ''}
</svg>
`;
}

/** 紙面紋理（可無縫平鋪）：淺紙面用暖墨細點，深紙面用象牙白細點；只求「不平」，不搶文字 */
export function renderPaperSvg(surface) {
  const dark = surface === 'dark';
  const speck = dark ? '0 0 0 0 1  0 0 0 0 .97  0 0 0 0 .95' : '0 0 0 0 .33  0 0 0 0 .11  0 0 0 0 .14';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <!-- 書布主題${dark ? '深' : '淺'}紙面紋理：由 bookcloth-editions.js 生成，請勿手改（npm run build） -->
  <filter id="s" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="11" stitchTiles="stitch"/>
    <feColorMatrix values="${speck}  9 0 0 0 -5.6"/>
  </filter>
  <filter id="m" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="5" stitchTiles="stitch"/>
    <feColorMatrix values="${dark ? '0 0 0 0 1  0 0 0 0 .96  0 0 0 0 .92' : '0 0 0 0 .55  0 0 0 0 .32  0 0 0 0 .28'}  0 0 0 .9 -.35"/>
  </filter>
  <rect width="128" height="128" filter="url(#m)" opacity="${dark ? '.04' : '.05'}"/>
  <rect width="128" height="128" filter="url(#s)" opacity="${dark ? '.10' : '.16'}"/>
</svg>
`;
}

// ───────────────────────── 外觀（淺 / 深紙面） ─────────────────────────

/** popupThemeMode：'manual'（用 popupSurface）| 'follow_system' | 'follow_page' | 'auto_time' */
export const THEME_MODES = Object.freeze(['manual', 'follow_system', 'follow_page', 'auto_time']);

function parseHm(v, fallback) {
  const [h, m] = String(v || fallback).split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * 決定紙面明暗。
 * @param {object} p
 * @param {string} p.mode popupThemeMode
 * @param {string} [p.surface] popupSurface（manual 模式）
 * @param {Date} [p.now]
 * @param {string} [p.dayStart] '07:00'
 * @param {string} [p.nightStart] '19:00'
 * @param {boolean} [p.systemDark]
 * @param {boolean} [p.pageDark]
 * @returns {'light'|'dark'}
 */
export function resolveSurface({ mode, surface, now = new Date(), dayStart = '07:00', nightStart = '19:00', systemDark = false, pageDark = false }) {
  if (mode === 'follow_system') return systemDark ? 'dark' : 'light';
  if (mode === 'follow_page') return pageDark ? 'dark' : 'light';
  if (mode === 'auto_time') {
    const cur = now.getHours() * 60 + now.getMinutes();
    const d = parseHm(dayStart, '07:00');
    const n = parseHm(nightStart, '19:00');
    const isDay = d < n ? cur >= d && cur < n : cur >= d || cur < n;
    return isDay ? 'light' : 'dark';
  }
  return surface === 'dark' ? 'dark' : 'light';
}

// ───────────────────────── 舊主題遷移 ─────────────────────────

/** 舊主題鍵 → [版本, 紙面] */
export const LEGACY_THEME_MAP = Object.freeze({
  classic: ['wine', 'light'],
  academic: ['wine', 'light'], // 香港紅
  hk_red: ['wine', 'light'],
  bookcloth: ['wine', 'light'],
  ocean: ['harbour', 'light'],
  mint: ['pine', 'light'],
  warm: ['puerh', 'light'],
  dark: ['ink', 'dark'],
  night: ['ink', 'dark'], // 深邃夜色
  ink: ['ink', 'dark'], // 墨韻（舊版深灰主題）
  glass: ['ink', 'dark'], // 毛玻璃
});

/**
 * 把舊版主題設定轉成書布主題設定（純函數，可重複執行）。
 * 已標記 popupThemeVersion = 2 的設定原樣返回 null（不需修改）。
 * @param {object} stored chrome.storage.sync 的 popupTheme / popupThemeMode / popupThemeDay / popupThemeNight / popupSurface / popupThemeVersion
 * @returns {{ set: object, remove: string[] } | null}
 */
export function migrateLegacyThemeSettings(stored = {}) {
  if (Number(stored.popupThemeVersion) >= THEME_VERSION) return null;
  const mode = THEME_MODES.includes(stored.popupThemeMode) ? stored.popupThemeMode : 'manual';
  const map = (key) => {
    if (key === DAILY || EDITION_IDS.includes(key)) {
      // 新版 id 與舊 ink（墨韻）同名：未標記版本時一律視為舊設定
      if (key in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[key];
      return [key, 'light'];
    }
    return LEGACY_THEME_MAP[key] || null;
  };
  let edition;
  let surface;
  if (mode === 'manual') {
    [edition, surface] = map(stored.popupTheme) || [DEFAULT_EDITION, 'light'];
  } else {
    // 跟隨模式：明暗由模式決定，版本取白天主題（其次夜間、固定主題）
    const picked = map(stored.popupThemeDay) || map(stored.popupThemeNight) || map(stored.popupTheme) || [DEFAULT_EDITION, 'light'];
    edition = picked[0];
    surface = stored.popupSurface === 'dark' ? 'dark' : 'light';
  }
  return {
    set: { popupTheme: edition, popupSurface: surface, popupThemeMode: mode, popupThemeVersion: THEME_VERSION },
    remove: ['popupThemeDay', 'popupThemeNight'],
  };
}

/** 讀取用：把儲存值（可能未遷移）解析成有效設定，不寫回 */
export function normalizeThemeSettings(stored = {}) {
  const migrated = migrateLegacyThemeSettings(stored);
  const s = migrated ? { ...stored, ...migrated.set } : stored;
  const popupTheme = s.popupTheme === DAILY || EDITION_IDS.includes(s.popupTheme) ? s.popupTheme : DEFAULT_EDITION;
  return {
    popupTheme,
    popupSurface: s.popupSurface === 'dark' ? 'dark' : 'light',
    popupThemeMode: THEME_MODES.includes(s.popupThemeMode) ? s.popupThemeMode : 'manual',
    popupThemeDayStart: s.popupThemeDayStart || '07:00',
    popupThemeNightStart: s.popupThemeNightStart || '19:00',
  };
}
