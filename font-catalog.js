/**
 * 本機可用字體探測與跨平台（macOS / Windows / Linux）字體目錄。
 *
 * 設計原則：
 *   1. 下拉選單只展示用戶當前設備／瀏覽器中「真實已安裝可用」的字體預設與本機字體，
 *      絕不在 Windows 顯示未安裝的蘋方、在 Mac 顯示未安裝的微軟雅黑、或把僅含 CJK Ext-B 生僻字的
 *      內置 HanaMinB 冒充為日常主字體選項。
 *   2. 每個命中的預設項以當前設備真實安裝的字體族名排在 CSS font-family 首位，並附帶同系跨平台回退與
 *      "HanaMinB" 生僻粵字兜底。
 *   3. 跨設備 Chrome Sync 相容：若從另一台系統同步來當前設備未安裝的已知預設項（如從 Mac 同步 PingFang 到 Windows），
 *      介面優雅回退顯示為「系統預設」，不誤彈裸 CSS 自定義輸入框。
 */

export const DEFAULT_ZH_FONT_STACK = [
  '-apple-system',
  'BlinkMacSystemFont',
  '"Segoe UI"',
  '"PingFang HK"',
  '"PingFang TC"',
  '"PingFang SC"',
  '"Microsoft JhengHei"',
  '"Microsoft JhengHei UI"',
  '"Microsoft YaHei"',
  '"Microsoft YaHei UI"',
  '"Noto Sans CJK HK"',
  '"Noto Sans CJK TC"',
  '"Noto Sans CJK SC"',
  '"Noto Sans HK"',
  '"Noto Sans TC"',
  '"Noto Sans SC"',
  '"Source Han Sans HC"',
  '"Source Han Sans TC"',
  '"WenQuanYi Micro Hei"',
  '"PMingLiU"',
  '"PMingLiU-ExtB"',
  '"MingLiU"',
  '"MingLiU-ExtB"',
  '"SimSun"',
  '"SimSun-ExtB"',
  '"HanaMinB"',
  '"HanaMinA"',
  'sans-serif',
].join(', ');

export const DEFAULT_EN_FONT_STACK = [
  'ui-monospace',
  'SFMono-Regular',
  '"SF Mono"',
  'Menlo',
  'Monaco',
  '"Cascadia Mono"',
  'Consolas',
  '"DejaVu Sans Mono"',
  '"Liberation Mono"',
  '"Ubuntu Mono"',
  'monospace',
].join(', ');

export const SYSTEM_SANS_EN_FONT_STACK = [
  'system-ui',
  '-apple-system',
  'BlinkMacSystemFont',
  '"Segoe UI"',
  'Roboto',
  '"Noto Sans"',
  'sans-serif',
].join(', ');

const EXCLUDED_SYMBOL_OR_EMOJI_FAMILIES = new Set([
  'apple color emoji',
  'apple symbols',
  'apple braille',
  'bookshelf symbol 7',
  'emojione mozilla',
  'gb18030 bitmap',
  'hololens mdl2 assets',
  'lastresort',
  'marlett',
  'ms outlook',
  'ms reference specialty',
  'mt extra',
  'noto color emoji',
  'noto emoji',
  'segoe fluent icons',
  'segoe mdl2 assets',
  'segoe ui emoji',
  'segoe ui symbol',
  'symbol',
  'twemoji mozilla',
  'webdings',
  'wingdings',
  'wingdings 2',
  'wingdings 3',
  'zapf dingbats',
]);

const SYSTEM_ZH_LABELS = {
  'zh-HK': '系統預設 (System UI)',
  yue: '跟系統預設 (System UI)',
  'zh-CN': '系统默认 (System UI)',
  en: 'System Default (System UI)',
  ja: 'システム標準 (System UI)',
  ko: '시스템 기본값 (System UI)',
};

const MODERN_MONO_LABELS = {
  'zh-HK': '現代等寬',
  yue: '現代等闊字',
  'zh-CN': '现代等宽',
  en: 'Modern Monospace',
  ja: 'モダン等幅',
  ko: '모던 고정폭',
};

const SYSTEM_SANS_LABELS = {
  'zh-HK': '系統無襯線 (System UI)',
  yue: '系統黑體 (System UI)',
  'zh-CN': '系统无衬线 (System UI)',
  en: 'System Sans-Serif (System UI)',
  ja: 'システムゴシック (System UI)',
  ko: '시스템 산세리프 (System UI)',
};

export const LOCAL_FONT_GROUP_HEADERS = {
  'zh-HK': '--- 本地已安裝字體 ---',
  yue: '--- 本機裝咗嘅字款 ---',
  'zh-CN': '--- 本地已安装字体 ---',
  en: '--- Installed Local Fonts ---',
  ja: '--- インストール済みフォント ---',
  ko: '--- 로컬 설치 글꼴 ---',
};

function normalizeLangKey(uiLang) {
  const s = String(uiLang || 'zh-HK').trim();
  if (/^yue/i.test(s)) return 'yue';
  if (/^zh[-_](CN|Hans|SG)/i.test(s)) return 'zh-CN';
  if (/^zh/i.test(s)) return 'zh-HK';
  if (/^ja/i.test(s)) return 'ja';
  if (/^ko/i.test(s)) return 'ko';
  if (/^en/i.test(s)) return 'en';
  return 'zh-HK';
}

function escapeCssFontName(name) {
  return String(name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function normFontKey(str) {
  return String(str || '').trim().toLowerCase();
}

/**
 * 過濾系統內部點號字體（如 .AppleSystemUIFont）與純符號／Emoji／盲文字體。
 * @param {Array<{fontId: string, displayName?: string}>} fonts
 */
export function filterUsableLocalFonts(fonts) {
  if (!Array.isArray(fonts)) return [];
  const seen = new Set();
  const out = [];
  for (const f of fonts) {
    const fontId = String((f && f.fontId) || '').trim();
    if (!fontId || fontId.startsWith('.')) continue;
    const lowerId = fontId.toLowerCase();
    const displayName = String((f && f.displayName) || fontId).trim();
    const lowerDisp = displayName.toLowerCase();
    if (EXCLUDED_SYMBOL_OR_EMOJI_FAMILIES.has(lowerId) || EXCLUDED_SYMBOL_OR_EMOJI_FAMILIES.has(lowerDisp)) {
      continue;
    }
    if (seen.has(lowerId)) continue;
    seen.add(lowerId);
    const safe = escapeCssFontName(fontId);
    out.push({
      fontId,
      displayName: displayName || fontId,
      zhValue: `'${safe}', "HanaMinB", sans-serif`,
      enValue: `'${safe}', monospace`,
    });
  }
  return out;
}

const ZH_PRESET_DEFS = [
  {
    id: 'noto-sans',
    generic: 'sans-serif',
    candidatesDefault: [
      'Noto Sans CJK HK',
      'Noto Sans HK',
      'Source Han Sans HC',
      'Source Han Sans HK',
      'Noto Sans CJK TC',
      'Noto Sans TC',
      'Source Han Sans TC',
      'Noto Sans CJK SC',
      'Noto Sans SC',
      'Source Han Sans SC',
      'Noto Sans CJK JP',
      'Source Han Sans',
    ],
    candidatesCn: [
      'Noto Sans CJK SC',
      'Noto Sans SC',
      'Source Han Sans SC',
      'Noto Sans CJK HK',
      'Noto Sans HK',
      'Noto Sans CJK TC',
      'Noto Sans TC',
      'Source Han Sans TC',
    ],
    displayAliases: ['思源黑體', '思源黑体', '源ノ角ゴシック', '본고딕'],
    legacyValues: [
      "'Noto Sans TC', sans-serif",
      "'Noto Sans SC', sans-serif",
      "'Noto Sans CJK TC', sans-serif",
      "'Noto Sans CJK HK', sans-serif",
    ],
    formatLabel(primary, lang) {
      const names = {
        'zh-HK': `思源黑體 (${primary})`,
        yue: `思源黑體 (${primary})`,
        'zh-CN': `思源黑体 (${primary})`,
        en: `Noto Sans CJK (${primary})`,
        ja: `Noto Sans CJK (${primary})`,
        ko: `Noto Sans CJK (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
  {
    id: 'pingfang',
    generic: 'sans-serif',
    candidatesDefault: ['PingFang HK', 'PingFang TC', 'PingFang SC'],
    candidatesCn: ['PingFang SC', 'PingFang HK', 'PingFang TC'],
    displayAliases: ['蘋方-港', '蘋方-繁', '蘋方-簡', '苹方-简', '苹方-港', '苹方-繁'],
    legacyValues: [
      "'PingFang HK', sans-serif",
      "'PingFang TC', sans-serif",
      "'PingFang SC', sans-serif",
    ],
    formatLabel(primary, lang) {
      const isSc = /SC$/i.test(primary);
      const names = {
        'zh-HK': primary === 'PingFang HK' ? '蘋方-港 (PingFang HK)' : `蘋方 (${primary})`,
        yue: primary === 'PingFang HK' ? '蘋方-港 (PingFang HK)' : `蘋方 (${primary})`,
        'zh-CN': isSc ? '苹方-简 (PingFang SC)' : `苹方 (${primary})`,
        en: `PingFang (${primary})`,
        ja: `PingFang (${primary})`,
        ko: `PingFang (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
  {
    id: 'ms-hei',
    generic: 'sans-serif',
    candidatesDefault: ['Microsoft JhengHei', 'Microsoft JhengHei UI', 'Microsoft YaHei', 'Microsoft YaHei UI'],
    candidatesCn: ['Microsoft YaHei', 'Microsoft YaHei UI', 'Microsoft JhengHei', 'Microsoft JhengHei UI'],
    displayAliases: ['微軟正黑體', '微软雅黑', '微軟雅黑'],
    legacyValues: [
      "'Microsoft JhengHei', sans-serif",
      "'Microsoft YaHei', sans-serif",
    ],
    formatLabel(primary, lang) {
      const isYaHei = /YaHei/i.test(primary);
      if (isYaHei) {
        const yaHeiNames = {
          'zh-HK': `微軟雅黑 (${primary})`,
          yue: `微軟雅黑 (${primary})`,
          'zh-CN': `微软雅黑 (${primary})`,
          en: `Microsoft YaHei (${primary})`,
          ja: `Microsoft YaHei (${primary})`,
          ko: `Microsoft YaHei (${primary})`,
        };
        return yaHeiNames[lang] || yaHeiNames['zh-HK'];
      }
      const jhengHeiNames = {
        'zh-HK': `微軟正黑體 (${primary})`,
        yue: `微軟正黑體 (${primary})`,
        'zh-CN': `微软正黑体 (${primary})`,
        en: `Microsoft JhengHei (${primary})`,
        ja: `Microsoft JhengHei (${primary})`,
        ko: `Microsoft JhengHei (${primary})`,
      };
      return jhengHeiNames[lang] || jhengHeiNames['zh-HK'];
    },
  },
  {
    id: 'songti',
    generic: 'serif',
    candidatesDefault: [
      'Songti TC',
      'Songti SC',
      'STSong',
      'Apple LiSung',
      'LiSong Pro',
      'PMingLiU',
      'MingLiU',
      'Noto Serif CJK HK',
      'Noto Serif CJK TC',
      'Noto Serif HK',
      'Noto Serif TC',
      'Source Han Serif HC',
      'Source Han Serif TC',
      'AR PL UMing HK',
      'AR PL UMing TW',
      'TW-Sung',
      'SimSun',
      'NSimSun',
      'Noto Serif CJK SC',
      'Noto Serif SC',
      'Source Han Serif SC',
      'AR PL UMing CN',
    ],
    candidatesCn: [
      'SimSun',
      'NSimSun',
      'Songti SC',
      'STSong',
      'Noto Serif CJK SC',
      'Noto Serif SC',
      'Source Han Serif SC',
      'Songti TC',
      'PMingLiU',
      'MingLiU',
      'Noto Serif CJK TC',
      'AR PL UMing CN',
      'AR PL UMing HK',
    ],
    displayAliases: ['宋體-繁', '宋体-简', '華文宋體', '华文宋体', '新細明體', '細明體', '宋体', '思源宋體', '思源宋体'],
    legacyValues: ["'Songti TC', 'SimSun', serif"],
    formatLabel(primary, lang) {
      const names = {
        'zh-HK': `明體 / 宋體 (${primary})`,
        yue: `明體 / 宋體 (${primary})`,
        'zh-CN': `明体 / 宋体 (${primary})`,
        en: `Songti / Ming (${primary})`,
        ja: `明朝体 / 宋体 (${primary})`,
        ko: `명조 / 송체 (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
  {
    id: 'kaiti',
    generic: 'serif',
    candidatesDefault: [
      'Kaiti TC',
      'STKaiti',
      'BiauKaiTC',
      'BiauKaiHK',
      'BiauKai',
      'DFKai-SB',
      'TW-Kai',
      'AR PL UKai HK',
      'AR PL UKai TW',
      'Kaiti SC',
      'KaiTi',
      'KaiTi_GB2312',
      'FZKai-Z03S',
      'AR PL UKai CN',
    ],
    candidatesCn: [
      'KaiTi',
      'Kaiti SC',
      'STKaiti',
      'KaiTi_GB2312',
      'FZKai-Z03S',
      'Kaiti TC',
      'DFKai-SB',
      'BiauKaiTC',
      'AR PL UKai CN',
      'AR PL UKai HK',
    ],
    displayAliases: ['楷體-繁', '楷体-简', '華文楷體', '华文楷体', '標楷體', '楷体'],
    legacyValues: ["'Kaiti TC', 'KaiTi', serif"],
    formatLabel(primary, lang) {
      const names = {
        'zh-HK': `楷體 (${primary})`,
        yue: `楷書 (${primary})`,
        'zh-CN': `楷体 (${primary})`,
        en: `Kaiti (${primary})`,
        ja: `楷書体 (${primary})`,
        ko: `해서체 (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
  {
    id: 'hanamin',
    generic: 'serif',
    // 僅當本機真實安裝日常字區 HanaMinA 時才作為主字體列出；內置 HanaMinB 永遠在底層自動兜底生僻粵字
    candidatesDefault: ['HanaMinA', 'HanaMin'],
    candidatesCn: ['HanaMinA', 'HanaMin'],
    displayAliases: ['花園明朝A', '花園明朝', '花园明朝A'],
    legacyValues: ["'HanaMinA', 'HanaMinB', serif"],
    formatLabel(primary, lang) {
      const names = {
        'zh-HK': `花園明朝 (${primary})`,
        yue: `花園明朝 (${primary})`,
        'zh-CN': `花园明朝 (${primary})`,
        en: `HanaMin (${primary})`,
        ja: `花園明朝 (${primary})`,
        ko: `HanaMin (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
];

const EN_PRESET_DEFS = [
  {
    id: 'courier',
    generic: 'monospace',
    candidatesDefault: ['Courier New', 'Courier', 'Liberation Mono', 'Nimbus Mono PS'],
    candidatesCn: ['Courier New', 'Courier', 'Liberation Mono', 'Nimbus Mono PS'],
    displayAliases: [],
    legacyValues: ["'Courier New', Courier, monospace"],
    formatLabel(primary, lang) {
      const names = {
        'zh-HK': `經典等寬 (${primary})`,
        yue: `打字機等闊字 (${primary})`,
        'zh-CN': `经典等宽 (${primary})`,
        en: `Classic Monospace (${primary})`,
        ja: `クラシック等幅 (${primary})`,
        ko: `클래식 고정폭 (${primary})`,
      };
      return names[lang] || names['zh-HK'];
    },
  },
];

function matchInstalledCandidates(def, usableFonts, lang) {
  const byId = new Map();
  const byDisp = new Map();
  for (const f of usableFonts) {
    byId.set(normFontKey(f.fontId), f);
    byDisp.set(normFontKey(f.displayName), f);
  }

  const ordered = lang === 'zh-CN' ? def.candidatesCn : def.candidatesDefault;
  const matched = [];
  const seen = new Set();

  for (const cand of ordered) {
    const found = byId.get(normFontKey(cand)) || byDisp.get(normFontKey(cand));
    if (found && !seen.has(normFontKey(found.fontId))) {
      seen.add(normFontKey(found.fontId));
      matched.push(found.fontId);
    }
  }

  if (matched.length === 0 && Array.isArray(def.displayAliases)) {
    for (const alias of def.displayAliases) {
      const found = byDisp.get(normFontKey(alias)) || byId.get(normFontKey(alias));
      if (found && !seen.has(normFontKey(found.fontId))) {
        seen.add(normFontKey(found.fontId));
        matched.push(found.fontId);
      }
    }
  }

  return matched;
}

/**
 * 依據當前設備真實已安裝字體清單生成下拉預設項與本地字體清單。
 * @param {Array<{fontId: string, displayName?: string}>} rawFonts
 * @param {string} [uiLang='zh-HK']
 */
export function buildInstalledFontCatalog(rawFonts, uiLang = 'zh-HK') {
  const lang = normalizeLangKey(uiLang);
  const localFonts = filterUsableLocalFonts(rawFonts);

  const zhPresets = [
    {
      id: 'system',
      value: '',
      label: SYSTEM_ZH_LABELS[lang] || SYSTEM_ZH_LABELS['zh-HK'],
    },
  ];

  for (const def of ZH_PRESET_DEFS) {
    const matched = matchInstalledCandidates(def, localFonts, lang);
    if (matched.length === 0) continue;
    const primary = matched[0];
    const stackParts = matched.map((f) => `'${escapeCssFontName(f)}'`);
    stackParts.push('"HanaMinB"', def.generic);
    zhPresets.push({
      id: def.id,
      primaryFontId: primary,
      value: stackParts.join(', '),
      label: def.formatLabel(primary, lang),
    });
  }

  const enPresets = [
    {
      id: 'modern-mono',
      value: '',
      label: MODERN_MONO_LABELS[lang] || MODERN_MONO_LABELS['zh-HK'],
    },
  ];

  for (const def of EN_PRESET_DEFS) {
    const matched = matchInstalledCandidates(def, localFonts, lang);
    if (matched.length === 0) continue;
    const primary = matched[0];
    const stackParts = matched.map((f) => `'${escapeCssFontName(f)}'`);
    stackParts.push(def.generic);
    enPresets.push({
      id: def.id,
      primaryFontId: primary,
      value: stackParts.join(', '),
      label: def.formatLabel(primary, lang),
    });
  }

  enPresets.push({
    id: 'system-sans',
    value: SYSTEM_SANS_EN_FONT_STACK,
    label: SYSTEM_SANS_LABELS[lang] || SYSTEM_SANS_LABELS['zh-HK'],
  });

  return {
    zhPresets,
    enPresets,
    localFonts,
    localGroupLabel: LOCAL_FONT_GROUP_HEADERS[lang] || LOCAL_FONT_GROUP_HEADERS['zh-HK'],
  };
}

/**
 * 當瀏覽器環境不支援 chrome.fontSettings.getFontList 時，透過 Canvas 2D 字寬比對探測候選字體是否真實存在。
 * @param {Document} doc
 */
export function probeInstalledFontsViaCanvas(doc) {
  if (!doc || typeof doc.createElement !== 'function') return [];
  let ctx = null;
  try {
    const canvas = doc.createElement('canvas');
    ctx = canvas.getContext && canvas.getContext('2d');
  } catch (_) {
    ctx = null;
  }
  if (!ctx || typeof ctx.measureText !== 'function') return [];

  const sample = '漢語粵拼測試 agMW01Il';
  const bases = ['monospace', 'sans-serif', 'serif'];
  const baseWidths = new Map();
  for (const base of bases) {
    ctx.font = `32px ${base}`;
    baseWidths.set(base, ctx.measureText(sample).width);
  }

  const allCandidates = new Set();
  for (const def of [...ZH_PRESET_DEFS, ...EN_PRESET_DEFS]) {
    for (const c of def.candidatesDefault) allCandidates.add(c);
  }

  const detected = [];
  for (const family of allCandidates) {
    const safe = family.replace(/"/g, '\\"');
    const available = bases.some((base) => {
      ctx.font = `32px "${safe}", ${base}`;
      return ctx.measureText(sample).width !== baseWidths.get(base);
    });
    if (available) {
      detected.push({ fontId: family, displayName: family });
    }
  }
  return detected;
}

const DEFAULT_EN_ALIASES = new Set([
  '',
  DEFAULT_EN_FONT_STACK,
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace',
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  'Consolas, "SF Mono", ui-monospace, monospace',
]);

const DEFAULT_ZH_ALIASES = new Set([
  '',
  DEFAULT_ZH_FONT_STACK,
  'system-ui',
  'sans-serif',
  'system-ui, -apple-system, sans-serif',
]);

const SYSTEM_SANS_EN_ALIASES = new Set([
  SYSTEM_SANS_EN_FONT_STACK,
  'system-ui, -apple-system, sans-serif',
]);

function extractFirstFamilyName(cssFontValue) {
  const first = String(cssFontValue || '').split(',')[0] || '';
  return first.trim().replace(/^['"]|['"]$/g, '').trim();
}

function findKnownPresetDefBySavedValue(trimmed, kind) {
  const defs = kind === 'en' ? EN_PRESET_DEFS : ZH_PRESET_DEFS;
  const firstFam = normFontKey(extractFirstFamilyName(trimmed));
  for (const def of defs) {
    if (def.legacyValues && def.legacyValues.some((v) => normFontKey(v) === normFontKey(trimmed))) {
      return def;
    }
    if (firstFam && def.candidatesDefault.some((c) => normFontKey(c) === firstFam)) {
      // 僅當該字串屬於擴展自動生成的預設棧（帶 HanaMinB 或純單字體+generic），才視為已知預設項；
      // 若用戶自己手寫多字體組合且不在候選內，保留為 custom
      const parts = trimmed.split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, ''));
      const allKnownInPreset = parts.every(
        (p) =>
          p.toLowerCase() === 'hanaminb' ||
          p.toLowerCase() === def.generic ||
          def.candidatesDefault.some((c) => normFontKey(c) === normFontKey(p))
      );
      if (allKnownInPreset) return def;
    }
  }
  return null;
}

/**
 * 將已儲存的 customZhFont / customEnFont 解析為當前設備下拉選單的最佳狀態。
 * @param {string|undefined} savedValue
 * @param {Array<{id: string, value: string}>} activePresets
 * @param {Array<string>} allAvailableValues
 * @param {'zh'|'en'} [kind='zh']
 * @returns {{ mode: 'preset'|'fallback-default'|'custom', value: string }}
 */
export function resolveSavedFontSelection(savedValue, activePresets, allAvailableValues, kind = 'zh') {
  const trimmed = String(savedValue || '').trim();
  if (kind === 'en' && DEFAULT_EN_ALIASES.has(trimmed)) {
    return { mode: 'preset', value: '' };
  }
  if (kind === 'zh' && DEFAULT_ZH_ALIASES.has(trimmed)) {
    return { mode: 'preset', value: '' };
  }
  if (kind === 'en' && SYSTEM_SANS_EN_ALIASES.has(trimmed)) {
    const sysPreset = activePresets.find((p) => p.id === 'system-sans');
    return { mode: 'preset', value: sysPreset ? sysPreset.value : SYSTEM_SANS_EN_FONT_STACK };
  }

  if (Array.isArray(allAvailableValues) && allAvailableValues.includes(trimmed)) {
    return { mode: 'preset', value: trimmed };
  }

  // 檢查是否對應某個已知預設組（如舊版儲存值或從另一台電腦同步來的預設）
  const matchedDef = findKnownPresetDefBySavedValue(trimmed, kind);
  if (matchedDef) {
    const active = Array.isArray(activePresets) ? activePresets.find((p) => p.id === matchedDef.id) : null;
    if (active) {
      return { mode: 'preset', value: active.value };
    }
    // 另一系統專屬預設在當前設備未安裝：UI 優雅回退顯示「系統預設」，不彈出裸 CSS 自定義輸入框
    return { mode: 'fallback-default', value: '' };
  }

  // 檢查首個字體名是否命中本機某個單一字體項
  const firstFam = normFontKey(extractFirstFamilyName(trimmed));
  if (firstFam && Array.isArray(allAvailableValues)) {
    const localHit = allAvailableValues.find((v) => normFontKey(extractFirstFamilyName(v)) === firstFam);
    if (localHit && trimmed.split(',').length <= 3) {
      return { mode: 'preset', value: localHit };
    }
  }

  return { mode: 'custom', value: trimmed };
}

const GENERIC_CSS_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
  '-apple-system',
  'blinkmacsystemfont',
]);

/**
 * 將用戶在「自定義輸入」填寫的字體名稱（支援免引號直填中文/英文名、全角逗號分隔多字體回退鏈）
 * 正規化為安全 CSS font-family 字串，並對照本機字體庫回報命中與未命中清單。
 *
 * @param {string} rawInput
 * @param {'zh'|'en'} [kind='zh']
 * @param {Array<{fontId: string, displayName?: string}>} [rawInstalledFonts=[]]
 */
export function normalizeCustomFontInput(rawInput, kind = 'zh', rawInstalledFonts = []) {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return { cssValue: '', matched: [], unmatched: [], isEmpty: true };
  }

  const usable = filterUsableLocalFonts(rawInstalledFonts);
  const byId = new Map();
  const byDisp = new Map();
  for (const f of usable) {
    byId.set(normFontKey(f.fontId), f);
    byDisp.set(normFontKey(f.displayName), f);
  }

  const tokens = raw
    .split(/[,，、;；]+/)
    .map((s) => s.trim().replace(/^['"]+|['"]+$/g, '').trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { cssValue: '', matched: [], unmatched: [], isEmpty: true };
  }

  const stackParts = [];
  const seenStack = new Set();
  const matched = [];
  const unmatched = [];
  let hasGeneric = false;
  let hasHanaMinB = false;

  const pushUniqueStack = (expr, key) => {
    const k = normFontKey(key);
    if (seenStack.has(k)) return;
    seenStack.add(k);
    stackParts.push(expr);
  };

  for (const token of tokens) {
    const lower = normFontKey(token);
    if (GENERIC_CSS_FAMILIES.has(lower)) {
      hasGeneric = true;
      pushUniqueStack(lower, lower);
      continue;
    }
    if (lower === 'hanaminb') {
      hasHanaMinB = true;
      pushUniqueStack('"HanaMinB"', 'hanaminb');
      continue;
    }

    const found = byId.get(lower) || byDisp.get(lower);
    if (found) {
      pushUniqueStack(`'${escapeCssFontName(found.fontId)}'`, found.fontId);
      if (normFontKey(found.displayName) !== normFontKey(found.fontId)) {
        pushUniqueStack(`'${escapeCssFontName(found.displayName)}'`, found.displayName);
      }
      const label = found.displayName || found.fontId;
      if (!matched.includes(label)) matched.push(label);
    } else {
      pushUniqueStack(`'${escapeCssFontName(token)}'`, token);
      if (!unmatched.includes(token)) unmatched.push(token);
    }
  }

  if (kind === 'zh') {
    if (!hasHanaMinB) pushUniqueStack('"HanaMinB"', 'hanaminb');
    if (!hasGeneric) pushUniqueStack('sans-serif', 'sans-serif');
  } else if (!hasGeneric) {
    pushUniqueStack('monospace', 'monospace');
  }

  return {
    cssValue: stackParts.join(', '),
    matched,
    unmatched,
    isEmpty: false,
  };
}

/**
 * 將儲存的 CSS font-family 字串還原為乾淨易讀的輸入框回顯文字（隱藏底層自動附加的 HanaMinB 與末尾通用族名）。
 * @param {string} savedCssValue
 * @param {'zh'|'en'} [kind='zh']
 */
export function formatCustomFontForInput(savedCssValue, kind = 'zh') {
  const raw = String(savedCssValue || '').trim();
  if (!raw) return '';
  const parts = raw
    .split(',')
    .map((s) => s.trim().replace(/^['"]+|['"]+$/g, '').trim())
    .filter(Boolean);

  const defaultGeneric = kind === 'zh' ? 'sans-serif' : 'monospace';
  while (parts.length > 0) {
    const tail = parts[parts.length - 1].toLowerCase();
    if (tail === defaultGeneric || (kind === 'zh' && tail === 'hanaminb')) {
      parts.pop();
    } else {
      break;
    }
  }
  return parts.join(', ');
}

export function getCustomFontPlaceholder(kind = 'zh', uiLang = 'zh-HK') {
  const lang = normalizeLangKey(uiLang);
  if (kind === 'en') {
    const enMap = {
      'zh-HK': '如：JetBrains Mono, Fira Code',
      yue: '例如：JetBrains Mono, Fira Code',
      'zh-CN': '如：JetBrains Mono, Fira Code',
      en: 'e.g. JetBrains Mono, Fira Code',
      ja: '例: JetBrains Mono, Fira Code',
      ko: '예: JetBrains Mono, Fira Code',
    };
    return enMap[lang] || enMap['zh-HK'];
  }
  const zhMap = {
    'zh-HK': '如：霞鶩文楷, Noto Serif HK',
    yue: '例如：霞鶩文楷, Noto Serif HK',
    'zh-CN': '如：霞鹜文楷, Microsoft YaHei',
    en: 'e.g. LXGW WenKai, Noto Sans TC',
    ja: '例: LXGW WenKai, Noto Sans TC',
    ko: '예: LXGW WenKai, Noto Sans TC',
  };
  return zhMap[lang] || zhMap['zh-HK'];
}

export function formatCustomFontStatus(parsed, uiLang = 'zh-HK') {
  const lang = normalizeLangKey(uiLang);
  if (!parsed || parsed.isEmpty) {
    const idle = {
      'zh-HK': '直接輸入字體名稱即可（支援多個，以逗號分隔）',
      yue: '直接打字款名就得（支援多個，用逗號隔開）',
      'zh-CN': '直接输入字体名称即可（支持多个，以逗号分隔）',
      en: 'Enter font name(s), comma-separated (no quotes needed)',
      ja: 'フォント名を直接入力（カンマ区切りで複数可）',
      ko: '글꼴 이름을 직접 입력 (쉼표로 여러 개 지정 가능)',
    };
    return { state: 'idle', text: idle[lang] || idle['zh-HK'] };
  }

  const mList = parsed.matched.join('、');
  const uList = parsed.unmatched.join('、');

  if (parsed.matched.length > 0 && parsed.unmatched.length === 0) {
    const ok = {
      'zh-HK': `✓ 已套用本機字體：${mList}`,
      yue: `✓ 已套用本機字款：${mList}`,
      'zh-CN': `✓ 已套用本机字体：${mList}`,
      en: `✓ Active local font: ${parsed.matched.join(', ')}`,
      ja: `✓ ローカルフォント適用済: ${parsed.matched.join(', ')}`,
      ko: `✓ 로컬 글꼴 적용됨: ${parsed.matched.join(', ')}`,
    };
    return { state: 'matched', text: ok[lang] || ok['zh-HK'] };
  }

  if (parsed.matched.length > 0 && parsed.unmatched.length > 0) {
    const partial = {
      'zh-HK': `✓ 本機已套用「${mList}」（未安裝：${uList}）`,
      yue: `✓ 本機已用緊「${mList}」（未裝：${uList}）`,
      'zh-CN': `✓ 本机已套用「${mList}」（未安装：${uList}）`,
      en: `✓ Active: ${parsed.matched.join(', ')} (${parsed.unmatched.join(', ')} not installed)`,
      ja: `✓ 適用中: ${parsed.matched.join(', ')}（未検出: ${parsed.unmatched.join(', ')}）`,
      ko: `✓ 적용됨: ${parsed.matched.join(', ')} (미설치: ${parsed.unmatched.join(', ')})`,
    };
    return { state: 'matched', text: partial[lang] || partial['zh-HK'] };
  }

  const miss = {
    'zh-HK': `本機未檢測到「${uList}」，當前自動回退至預設字體`,
    yue: `呢部機搵唔到「${uList}」，會自動退返去預設字款`,
    'zh-CN': `本机未检测到「${uList}」，当前自动回退至默认字体`,
    en: `"${parsed.unmatched.join(', ')}" not found locally; using fallback`,
    ja: `「${parsed.unmatched.join(', ')}」が未検出のため標準フォントにフォールバックします`,
    ko: `"${parsed.unmatched.join(', ')}" 미검출 — 기본 글꼴로 대체됩니다`,
  };
  return { state: 'unmatched', text: miss[lang] || miss['zh-HK'] };
}
