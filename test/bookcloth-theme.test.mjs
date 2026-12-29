// node --test test/bookcloth-theme.test.mjs
// 懸浮窗主題 = JHK 六款書布版本 × 淺 / 深紙面（bookcloth-editions.js）。
// 鎖定：與 app 的 bookcloth.dart 一致、每日輪換、6×2 全部 WCAG 對比度、生成的材質與資料同步、
// 舊主題設定遷移、內容腳本 / 選項頁 / 樣式表接線、五種語言文案。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import {
  EDITIONS, EDITION_IDS, DAILY, DAILY_EDITION_IDS, THEME_VERSION, IVORY, ON_CLOTH_ALPHA, LINEN_INK, onClothColor,
  editionById, editionForDate, resolveEdition, resolveSurface,
  paperPalette, buildThemeVars, contrastRatio, composite,
  renderClothSvg, renderPaperSvg, clothAssetPath, paperAssetPath,
  migrateLegacyThemeSettings, normalizeThemeSettings, LEGACY_THEME_MAP,
} from '../bookcloth-editions.js';
import { migrateStorage, migrateThemeSettings } from '../storage-migration.js';
import {
  RUBY_TAB_PALETTES,
  normalizeRubyRtBackground,
  resolveRubyTabPalette,
} from '../src/shared/ruby-tab-palette.js';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const SURFACES = ['light', 'dark'];

describe('六款書布版本', () => {
  test('次序與識別碼：app 的六款在前（次序不可改），淺色素麻附加在最後', () => {
    assert.deepEqual(EDITION_IDS, ['wine', 'harbour', 'pine', 'puerh', 'aubergine', 'ink', 'linen']);
    // 每日輪換只在 app 同款六款之間，與 Bookcloth.editions 次序一致
    assert.deepEqual(DAILY_EDITION_IDS, ['wine', 'harbour', 'pine', 'puerh', 'aubergine', 'ink']);
  });

  const dartPath = new URL('../../app/lib/ui/theme/bookcloth.dart', import.meta.url);
  test('顏色、花瓣排法與 app/lib/ui/theme/bookcloth.dart 完全一致', { skip: !existsSync(dartPath) && 'app 倉庫不在旁邊' }, () => {
    const dart = readFileSync(dartPath, 'utf8');
    // 素麻兩邊都有，但同樣不在每日輪換內（dailyEditions 是前六款）
    assert.match(dart, /static const List<Bookcloth> dailyEditions = \[\s*wine,\s*harbour,\s*pine,\s*puerh,\s*aubergine,\s*ink,?\s*\];/);
    for (const e of EDITIONS) {
      const start = dart.indexOf(`static const ${e.id} = Bookcloth(`);
      assert.ok(start > 0, e.id);
      const block = dart.slice(start, dart.indexOf('\n  );', start));
      const colors = [...block.matchAll(/Color\(0x([0-9A-F]{8})\)/g)].map((m) => m[1]);
      const toHex = (argb) => '#' + argb.slice(2);
      const alpha = (argb) => parseInt(argb.slice(0, 2), 16) / 255;
      const [le, lm, ld, lp, lg, de, dm, dd, dp, dg] = colors;
      assert.deepEqual([e.light.edge, e.light.mid, e.light.deep, e.light.petal, e.light.glow], [le, lm, ld, lp, lg].map(toHex), `${e.id} light`);
      assert.deepEqual([e.dark.edge, e.dark.mid, e.dark.deep, e.dark.petal, e.dark.glow], [de, dm, dd, dp, dg].map(toHex), `${e.id} dark`);
      // Dart 的 alpha 是 8 位元（0x13 = 0.0745 ≈ 0.075），容許半個位元的捨入
      const byteClose = (a, b) => Math.abs(a - b) <= 0.5 / 255 + 1e-9;
      for (const [js, argb, label] of [[e.light.petalAlpha, lp, 'light petal'], [e.light.glowAlpha, lg, 'light glow'], [e.dark.petalAlpha, dp, 'dark petal'], [e.dark.glowAlpha, dg, 'dark glow']]) {
        assert.ok(byteClose(js, alpha(argb)), `${e.id} ${label} alpha`);
      }
      const hub = block.match(/hub: Alignment\(([-\d.]+), ([-\d.]+)\)/);
      assert.deepEqual([e.hub.x, e.hub.y], hub ? [Number(hub[1]), Number(hub[2])] : [0.62, 0.30], `${e.id} hub`);
      const turn = block.match(/turn: ([\d.]+)/);
      assert.equal(e.turn, turn ? Number(turn[1]) : 0, `${e.id} turn`);
      assert.equal(e.mirrored, /mirrored: true/.test(block), `${e.id} mirrored`);
    }
  });

  test('每日輪換同 Bookcloth.forDate：2026-01-01 是酒紅，同一天任何時刻相同，相鄰兩天不同', () => {
    assert.equal(editionForDate(new Date(2026, 0, 1, 0, 1)).id, 'wine');
    assert.equal(editionForDate(new Date(2026, 0, 1, 23, 59)).id, 'wine');
    assert.equal(editionForDate(new Date(2026, 0, 2)).id, 'harbour');
    assert.equal(editionForDate(new Date(2025, 11, 31)).id, 'ink'); // 起點之前也正確取模
    // 素麻不在輪換內：任何一天都不會輪到
    for (let d = 0; d < 60; d++) assert.notEqual(editionForDate(new Date(2026, 0, 1 + d)).id, 'linen');
    assert.equal(editionForDate(new Date(2026, 0, 7)).id, 'wine', '六天一循環（與 app 一致）');
    for (let d = 0; d < 400; d++) {
      const a = editionForDate(new Date(2026, 2, 1 + d));
      const b = editionForDate(new Date(2026, 2, 2 + d));
      assert.notEqual(a.id, b.id);
    }
    assert.equal(resolveEdition(DAILY, new Date(2026, 0, 3)).id, 'pine');
    assert.equal(resolveEdition('bogus').id, 'wine');
  });
});

describe('WCAG 對比度：7 款 × 淺 / 深紙面', () => {
  for (const e of EDITIONS) {
    for (const surface of SURFACES) {
      test(`${e.id} · ${surface}`, () => {
        const p = paperPalette(e, surface);
        // 紙面文字（正文、次要、標籤、點綴：粵拼 / 交叉參照 / 展開序號）在紙面與例句底色上都 ≥ 4.5:1
        for (const k of ['text', 'muted', 'label', 'defColor', 'accent', 'accentHover']) {
          for (const bg of [p.bg, p.exampleBg]) {
            const c = contrastRatio(p[k], bg);
            assert.ok(c >= 4.5, `${k} on ${bg}: ${c.toFixed(2)}:1`);
          }
        }
        // 布面前景（深色布面為象牙白、素麻為暖深炭墨）在「最難讀的一點」上量度：
        //   深色布面：受光角疊淺色花瓣（最亮處）；淺色布面：暗角疊三片深色花瓣（最暗處）
        const t = surface === 'dark' ? e.dark : e.light;
        const fgBase = onClothColor(e);
        const worst = e.lightCloth
          ? composite(t.petal, t.petalAlpha, composite(t.petal, t.petalAlpha, composite(t.petal, t.petalAlpha, t.deep)))
          : composite(t.glow, t.glowAlpha, t.edge);
        assert.ok(contrastRatio(fgBase, e.lightCloth ? worst : t.edge) >= 7, 'headword ≥ 7:1');
        for (const [lvl, min] of [['body', 4.5], ['secondary', 4.5], ['graphic', 3]]) {
          const fg = composite(fgBase, ON_CLOTH_ALPHA[lvl], worst);
          assert.ok(contrastRatio(fg, worst) >= min, `${lvl} on worst-case cloth: ${contrastRatio(fg, worst).toFixed(2)}`);
        }
        // 半透明圓底上的圖示（報告 / 收藏鍵）≥ 4.5:1
        const discAlpha = e.lightCloth ? 0.08 : ON_CLOTH_ALPHA.disc;
        assert.ok(contrastRatio(fgBase, composite(fgBase, discAlpha, worst)) >= 4.5, 'glyph on disc');
        // 展開例句欄時，紙面上的設定齒輪（muted）≥ 3:1
        assert.ok(contrastRatio(p.muted, p.bg) >= 3);
      });
    }
  }

  test('深色紙面是暖曜石（暗），淺色紙面是暖象牙（亮）', () => {
    for (const e of EDITIONS) {
      assert.ok(contrastRatio(paperPalette(e, 'dark').bg, '#000000') < 1.6, e.id);
      assert.ok(contrastRatio(paperPalette(e, 'light').bg, '#FFFFFF') < 1.1, e.id);
    }
  });
});

describe('主題變量與材質', () => {
  test('buildThemeVars 提供 --popup-* 與布面 --jy-cloth-*，布面色隨明暗切換', () => {
    const wine = editionById('wine');
    const light = buildThemeVars(wine, 'light');
    const dark = buildThemeVars(wine, 'dark');
    assert.equal(light['--jy-cloth-edge'], wine.light.edge);
    assert.equal(dark['--jy-cloth-edge'], wine.dark.edge);
    assert.equal(light['--popup-word-color'], IVORY);
    for (const k of ['--popup-bg', '--popup-text', '--popup-accent', '--jy-cloth-mid', '--jy-cloth-deep', '--jy-cloth-arrow']) assert.ok(light[k] && dark[k], k);
  });

  test('assets/bookcloth/* 與 bookcloth-editions.js 同步（npm run build 生成）', () => {
    for (const e of EDITIONS) {
      for (const s of SURFACES) assert.equal(read(clothAssetPath(e.id, s)), renderClothSvg(e, s), `${e.id}-${s}`);
    }
    for (const s of SURFACES) assert.equal(read(paperAssetPath(s)), renderPaperSvg(s));
  });

  test('每款布面使用各自的花瓣排法（花心位置 / 旋轉 / 鏡像不同）', () => {
    const svgs = EDITIONS.map((e) => renderClothSvg(e, 'light').replace(/#[0-9A-Fa-f]{6}/g, ''));
    assert.equal(new Set(svgs).size, EDITIONS.length);
    assert.match(renderClothSvg(editionById('pine'), 'light'), /scale\(-1 1\)/);
    assert.doesNotMatch(renderClothSvg(editionById('wine'), 'light'), /scale\(-1 1\)/);
  });

  test('材質列入 web_accessible_resources 並打包', () => {
    const war = JSON.parse(read('manifest.json')).web_accessible_resources[0].resources;
    assert.ok(war.includes('assets/bookcloth/*'));
    const pkg = read('scripts/package.sh');
    assert.match(pkg, /assets\/bookcloth\/ \\/);
    assert.match(pkg, /bookcloth-editions\.js \\/);
  });
});

describe('紙面明暗', () => {
  const at = (h, m = 0) => new Date(2026, 5, 1, h, m);
  test('固定 / 跟隨系統 / 跟隨網頁', () => {
    assert.equal(resolveSurface({ mode: 'manual', surface: 'dark' }), 'dark');
    assert.equal(resolveSurface({ mode: 'manual' }), 'light');
    assert.equal(resolveSurface({ mode: 'follow_system', systemDark: true }), 'dark');
    assert.equal(resolveSurface({ mode: 'follow_page', pageDark: false, surface: 'dark' }), 'light');
  });
  test('日夜時段（含跨午夜設定）', () => {
    assert.equal(resolveSurface({ mode: 'auto_time', now: at(12) }), 'light');
    assert.equal(resolveSurface({ mode: 'auto_time', now: at(22) }), 'dark');
    assert.equal(resolveSurface({ mode: 'auto_time', now: at(6, 59) }), 'dark');
    assert.equal(resolveSurface({ mode: 'auto_time', now: at(23), dayStart: '22:00', nightStart: '06:00' }), 'light');
  });
});

describe('舊主題設定遷移', () => {
  test('對照表：經典 / 香港紅 / 書布 → 酒紅；海洋 → 維港靛；薄荷 → 松綠；暖陽 → 普洱；深色 / 夜色 / 墨韻 / 毛玻璃 → 墨 + 深色紙面', () => {
    const cases = {
      classic: ['wine', 'light'], academic: ['wine', 'light'], hk_red: ['wine', 'light'], bookcloth: ['wine', 'light'],
      ocean: ['harbour', 'light'], mint: ['pine', 'light'], warm: ['puerh', 'light'],
      dark: ['ink', 'dark'], night: ['ink', 'dark'], ink: ['ink', 'dark'], glass: ['ink', 'dark'],
    };
    for (const [legacy, [edition, surface]] of Object.entries(cases)) {
      const r = migrateLegacyThemeSettings({ popupTheme: legacy });
      assert.deepEqual([r.set.popupTheme, r.set.popupSurface, r.set.popupThemeMode], [edition, surface, 'manual'], legacy);
      assert.equal(r.set.popupThemeVersion, THEME_VERSION);
    }
    assert.deepEqual(Object.keys(LEGACY_THEME_MAP).sort(), Object.keys(cases).sort());
  });

  test('沒有設定 / 不認得的值 → 酒紅 + 淺色紙面', () => {
    assert.deepEqual(migrateLegacyThemeSettings({}).set, { popupTheme: 'wine', popupSurface: 'light', popupThemeMode: 'manual', popupThemeVersion: THEME_VERSION });
    assert.equal(migrateLegacyThemeSettings({ popupTheme: 'neon' }).set.popupTheme, 'wine');
  });

  test('跟隨模式：明暗交給模式，版本取白天主題；並移除 popupThemeDay / popupThemeNight', () => {
    const r = migrateLegacyThemeSettings({ popupThemeMode: 'follow_system', popupThemeDay: 'ocean', popupThemeNight: 'night', popupTheme: 'classic' });
    assert.equal(r.set.popupTheme, 'harbour');
    assert.equal(r.set.popupThemeMode, 'follow_system');
    assert.deepEqual(r.remove, ['popupThemeDay', 'popupThemeNight']);
  });

  test('已遷移（版本標記）後不再改寫；新版「墨」淺色不會被當成舊「墨韻」', () => {
    assert.equal(migrateLegacyThemeSettings({ popupTheme: 'ink', popupSurface: 'light', popupThemeVersion: 2 }), null);
    assert.deepEqual(normalizeThemeSettings({ popupTheme: 'ink', popupSurface: 'light', popupThemeVersion: 2 }).popupSurface, 'light');
    assert.equal(normalizeThemeSettings({ popupTheme: DAILY, popupThemeVersion: 2 }).popupTheme, DAILY);
  });

  test('migrateThemeSettings 寫回 chrome.storage.sync 且可重複執行；migrateStorage 一併執行', async () => {
    const store = { popupTheme: 'glass', popupThemeDay: 'classic' };
    const sync = {
      get: async (keys) => Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]])),
      set: async (items) => Object.assign(store, items),
      remove: async (keys) => keys.forEach((k) => delete store[k]),
    };
    const first = await migrateThemeSettings({ sync });
    assert.ok(first);
    assert.deepEqual([store.popupTheme, store.popupSurface, store.popupThemeVersion], ['ink', 'dark', THEME_VERSION]);
    assert.equal('popupThemeDay' in store, false);
    assert.equal(await migrateThemeSettings({ sync }), null);

    const store2 = { popupTheme: 'mint' };
    const sync2 = {
      get: async (keys) => Object.fromEntries(keys.filter((k) => k in store2).map((k) => [k, store2[k]])),
      set: async (items) => Object.assign(store2, items),
      remove: async (keys) => keys.forEach((k) => delete store2[k]),
    };
    const local = { get: async () => ({}), set: async () => {}, remove: async () => {} };
    const report = await migrateStorage({ local, sync: sync2, previousVersion: '1.5.7', version: '1.6.0' });
    assert.equal(report.theme.popupTheme, 'pine');
    assert.equal(store2.popupTheme, 'pine');
  });
});

describe('接線', () => {
  const content = read('src/content/index.js');
  const options = read('options.js');
  const html = read('options.html');
  const css = read('popup.css');

  test('內容腳本以書布版本設定主題，不再有舊主題表', () => {
    assert.doesNotMatch(content, /POPUP_THEMES|popup-theme-glass/);
    assert.match(content, /buildThemeVars\(edition, surface\)/);
    assert.match(content, /clothAssetPath\(edition\.id, surface\)/);
    assert.match(content, /normalizeThemeSettings\(result\)/);
    assert.match(content, /el\.classList\.toggle\('jy-surface-dark', surface === 'dark'\)/);
    // 網頁高亮下劃線跟隨版本點綴色
    assert.match(content, /applyHighlightEditionColor\(edition\)/);
  });

  test('樣式表：布面顏色由變量驅動，舊主題 CSS 已移除', () => {
    assert.doesNotMatch(css, /popup-theme-glass|#1890ff/);
    assert.match(css, /--jy-cloth: linear-gradient\(135deg, var\(--jy-cloth-edge/);
    assert.match(css, /\.popup-theme-bookcloth\.jy-surface-dark/);
    assert.match(css, /#cantonese-popup-dict\.popup-theme-bookcloth\.compact-mode \.popup-inner/);
    assert.match(css, /#cantonese-translate-popup\.popup-theme-bookcloth \.popup-inner/);
  });

  test('選項頁：書布色樣 + 紙面明暗，沒有舊主題下拉', () => {
    assert.match(html, /id="bookclothEditionPicker"/);
    assert.doesNotMatch(html, /id="popupThemeDay"|id="popupThemeNight"|value="glass"|value="classic"/);
    for (const v of ['light', 'dark', 'follow_system', 'follow_page']) assert.match(html, new RegExp(`<option value="${v}"`));
    assert.match(options, /from '\.\/bookcloth-editions\.js'/);
    assert.match(options, /function renderEditionPicker\(/);
    assert.doesNotMatch(options, /POPUP_THEMES/);
  });

  test('選項頁預覽與真實彈窗結構一致：只有一個設定齒輪、正文在 .popup-main-body 內、沒有 ◂ / ▽ 舊字形', () => {
    const start = html.indexOf('id="cantonese-popup-dict"');
    const end = html.indexOf('<!-- 詞頭相關子詞懸停浮動面板開關 -->', start);
    const preview = html.slice(start, end);
    assert.equal((preview.match(/<circle cx="12" cy="12" r="3">/g) || []).length, 1, '只有右上角一個齒輪');
    assert.match(preview, /<div class="popup-main-body">\s*<div class="pronunciation-section">/);
    assert.doesNotMatch(preview, /◂|▽|▷/);
    assert.doesNotMatch(options, /arrowIcon\.textContent/);
  });

  test('示範句與書布色樣固定靠左：子詞面板開關只移動懸浮窗預覽，不移動上方色樣', () => {
    assert.match(html, /class="theme-preview-wrapper" style="[^"]*padding-left: 0;/);
    const fn = options.slice(options.indexOf('function updatePreviewSubwordsHint()'));
    const body = fn.slice(0, fn.indexOf('\n  }\n'));
    assert.match(body, /wrapper\.style\.paddingLeft = '0px'/);
    assert.match(body, /previewBox\.style\.setProperty\('margin-left'/);
    assert.doesNotMatch(body, /paddingLeft = enabled/);
  });

  test('翻譯小地球圖示：彈窗、選項頁預覽、生詞本使用同一個為 12px 繪製的圖示，沒有殘缺的舊路徑', () => {
    const globe = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"></circle><path d="M1.75 8h12.5"></path><ellipse cx="8" cy="8" rx="2.6" ry="6.25"></ellipse></svg>';
    for (const [f, n] of [['src/content/index.js', 2], ['options.html', 1], ['wordbook.js', 2]]) {
      const src = read(f);
      assert.equal(src.split(globe).length - 1, n, f);
      // 舊版選項頁預覽的路徑重複了一段弧線（經線畫到地球外面）
      assert.doesNotMatch(src, /0 0 1-4-10 15\.3 15\.3 0 0 1-4-10/, f);
    }
  });

  test('選項頁預覽：色樣在示範句之上，懸浮窗緊接示範句；箭頭動態對準「你好」；高亮跟隨書布版本', () => {
    const picker = html.indexOf('id="bookclothEditionPicker"');
    const sentence = html.indexOf('id="previewSentenceRow"');
    const box = html.indexOf('id="cantonese-popup-dict"');
    assert.ok(picker > 0 && picker < sentence && sentence < box, '色樣 → 示範句 → 懸浮窗');
    assert.doesNotMatch(html, /class="preview-hl-word" style="background: rgba\(254, 240, 138/);
    assert.match(options, /function alignPreviewArrow\(\)/);
    assert.match(options, /const center = w\.left \+ w\.width \/ 2 - b\.left;/);
    assert.match(options, /function applyPreviewHighlight\(\)/);
    assert.match(options, /paperPalette\(edition, pageDark \? 'dark' : 'light'\)\.highlightUnderline/);
    // 子詞面板開啟時示範句與懸浮窗一起右移，箭頭重新對齊
    const fn = options.slice(options.indexOf('function updatePreviewSubwordsHint()'));
    const body = fn.slice(0, fn.indexOf('\n  }\n'));
    assert.match(body, /sentenceRow\.style\.marginLeft/);
    assert.match(body, /alignPreviewArrow\(\)/);
  });

  test('選項頁預覽不攔截滾輪：預覽以自然高度顯示、內部不滾動（只限 .popup-preview-box）', () => {
    assert.match(html, /#cantonese-popup-dict\.popup-preview-box:not\(\.compact-mode\):not\(\.popup-ruby-mode\) > \.popup-inner \{\s*max-height: none !important;/);
    assert.match(html, /\.popup-preview-box \.popup-main-body,\s*#cantonese-popup-dict\.popup-preview-box \.popup-examples \{\s*overflow: visible !important;\s*overscroll-behavior: auto !important;/);
    // 真實網頁懸浮窗的滾動設定不變
    assert.match(css, /overscroll-behavior: contain;/);
  });

  test('五種介面語言都有書布選項文案；舊主題名稱鍵已移除', () => {
    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      for (const k of ['optThemeEdition', 'optEditionDaily', 'optSurfaceLight', 'optSurfaceDark', 'optThemeModeFollowSystem', 'optThemeModeFollowPage']) {
        assert.ok(msgs[k] && msgs[k].message, `${loc}.${k}`);
      }
      for (const k of ['optThemeClassic', 'optThemeGlass', 'optThemeOcean']) assert.equal(msgs[k], undefined, `${loc}.${k}`);
    }
    for (const e of EDITIONS) for (const l of ['zh-HK', 'zh-CN', 'en', 'ja', 'ko']) assert.ok(e.names[l], `${e.id}.${l}`);
  });
});

describe('素麻（淺色布面）', () => {
  const linen = editionById('linen');

  test('暖亞麻三段漸層（非純白），布面前景改為暖深炭墨，點綴用克制深紅', () => {
    assert.ok(linen.lightCloth);
    for (const s of ['light', 'dark']) {
      const t = linen[s];
      for (const c of [t.edge, t.mid, t.deep]) assert.notEqual(c.toUpperCase(), '#FFFFFF');
      // 由受光角到暗角逐漸加深（同一材質在燈下）
      assert.ok(contrastRatio(t.edge, '#FFFFFF') < contrastRatio(t.mid, '#FFFFFF') && contrastRatio(t.mid, '#FFFFFF') < contrastRatio(t.deep, '#FFFFFF'), s);
    }
    assert.equal(onClothColor(linen), LINEN_INK);
    assert.equal(buildThemeVars(linen, 'light')['--jy-on-cloth'], LINEN_INK);
    assert.equal(buildThemeVars(linen, 'light')['--popup-word-color'], LINEN_INK);
    assert.equal(buildThemeVars(editionById('wine'), 'light')['--jy-on-cloth'], IVORY);
    assert.equal(paperPalette(linen, 'light').accent, '#8A1C1C');
  });

  test('白色與深色網頁上都有清楚的邊：標題帶下緣 / 精簡標籤邊框 / 選區書脊 ≥ 3:1', () => {
    const v = buildThemeVars(linen, 'light');
    for (const page of ['#FFFFFF', '#16161A']) {
      assert.ok(contrastRatio(v['--jy-cloth-spine'], page) >= 3, `spine on ${page}`);
    }
    assert.ok(contrastRatio(v['--jy-cloth-spine'], linen.light.edge) >= 3, 'spine vs cloth');
    // 標題帶下緣與紙面分得開
    assert.ok(contrastRatio(v['--jy-cloth-line'], linen.light.edge) >= 1.6);
  });

  test('布面材質：素麻有麻紗紋理層與自己的花瓣排法', () => {
    const svg = renderClothSvg(linen, 'light');
    assert.match(svg, /baseFrequency="0\.9 0\.06"/);
    assert.match(svg, /scale\(-1 1\)/);
    assert.doesNotMatch(renderClothSvg(editionById('wine'), 'light'), /baseFrequency="0\.9 0\.06"/);
  });

  test('樣式表的布面前景、邊線、書脊都改由版本變量提供', () => {
    const css = read('popup.css');
    assert.match(css, /--jy-ivory: var\(--jy-on-cloth, #fff7f3\);/);
    assert.match(css, /border-bottom: 1px solid var\(--jy-cloth-line,/);
    assert.match(css, /inset 0 3px 0 var\(--jy-cloth-spine,/);
  });

  test('選項頁：每日輪換色樣只含參與輪換的六款', () => {
    assert.match(read('options.js'), /DAILY_EDITION_IDS\.map\(editionById\)/);
  });

  test('內嵌注音懸停色板與預覽：淺 / 深模式皆符合 WCAG AA ≥ 4.5:1，無藍色選中光暈與 Ruby 殘留術語', () => {
    const optHtml = read('options.html');
    const indexSrc = read('src/content/index.js');
    const zhTw = JSON.parse(read('_locales/zh_TW/messages.json'));
    const zhCn = JSON.parse(read('_locales/zh_CN/messages.json'));

    assert.doesNotMatch(zhTw.optRubyHoverStyleDesc.message, /Ruby/i);
    assert.doesNotMatch(zhCn.optRubyHoverStyleDesc.message, /Ruby/i);
    assert.doesNotMatch(zhTw.optRubyRtBgToggle.message, /Ruby/i);
    assert.doesNotMatch(zhCn.optRubyRtBgToggle.message, /Ruby/i);

    assert.doesNotMatch(optHtml, /rgba\(24,\s*144,\s*255/, '移除舊版藍色選中光暈');
    assert.equal((optHtml.match(/class="ruby-color-dot"/g) || []).length, 10, '高亮樣式與懸停字體樣式共 10 枚純色選項均採用無文字圓點色卡');
    assert.equal((optHtml.match(/class="ruby-deco-chip"/g) || []).length, 4, '兩組選擇器的虛線底線與虛線外框均採用無文字幾何 SVG 圖標');
    assert.match(optHtml, /<label id="rubyRtBgLabel"/, '保留 label 結構以維持注音背景下拉選單緊湊寬度');
    assert.match(optHtml, /#rubyDemo\.fade-bg\s+\.demo-ruby-rt/, '消散背景在預覽中有獨立視覺呈現');

    const rootBlock = optHtml.match(/:root\s*\{([\s\S]*?)\n      \}/);
    const darkBlock = optHtml.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n      \}/);
    assert.ok(rootBlock && darkBlock);

    for (const token of ['--ink-ruby-red', '--ink-ruby-blue', '--ink-ruby-green', '--ink-ruby-orange', '--ink-ruby-purple']) {
      const lMatch = rootBlock[1].match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
      const dMatch = darkBlock[1].match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
      assert.ok(lMatch, `light ${token} defined`);
      assert.ok(dMatch, `dark ${token} defined`);
      assert.ok(contrastRatio(lMatch[1], '#F0E9DE') >= 4.5, `light ${token} (${lMatch[1]}) >= 4.5:1 on #F0E9DE`);
      assert.ok(contrastRatio(lMatch[1], '#FFFDF9') >= 4.5, `light ${token} (${lMatch[1]}) >= 4.5:1 on solid #FFFDF9`);
      assert.ok(contrastRatio(dMatch[1], '#262223') >= 4.5, `dark ${token} (${dMatch[1]}) >= 4.5:1 on #262223`);
      assert.ok(contrastRatio(dMatch[1], '#322C2D') >= 4.5, `dark ${token} (${dMatch[1]}) >= 4.5:1 on solid #322C2D`);
    }

    assert.match(indexSrc, /#EA8085/i, '真實暗色網頁亦按用戶所選色系提供高對比亮色墨水');
  });

  test('高亮樣式與內嵌注音預覽框：1:1 還原真實網頁半透明高亮與平直虛線，並以雙行文字演示注音防重疊效果', () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');

    // 1. 移除舊版 0.9 不透明粉白底與寫死深色字 #1e293b，改用與真實 ::highlight 一致的半透明底與 inherit 字色
    assert.doesNotMatch(optJs, /rgba\(254,\s*205,\s*211,\s*0\.9\)/);
    assert.doesNotMatch(optJs, /el\.style\.color\s*=\s*'#1e293b'/);

    // 2. 虛線底線改用真實 text-decoration: underline dashed（平直無圓角彎鉤），移除舊的假背景盒 .demo-compact-highlight
    assert.doesNotMatch(optHtml, /class="demo-compact-highlight"/);
    assert.match(optJs, /underline dashed #888/);
    assert.doesNotMatch(optHtml, /id="demoCompactText"[^>]*#1890ff/, '精簡預覽籤改用真實書布樣式而非舊版亮藍字白框');

    // 3. 內嵌注音預覽框包含上方前一行文字（.demo-ruby-upper-line），直觀呈現無背景重疊 vs 消散羽化遮罩 vs 實色膠囊遮擋
    assert.match(optHtml, /class="demo-ruby-upper-line"/);
  });

  test('精簡音標模式同樣開放外觀主題與書布色樣選擇，並即時同步預覽與真實網頁精簡籤', () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const indexSrc = read('src/content/index.js');

    // 1. 設定頁：書布色樣（#bookclothEditionPicker）位於 #compactDemo 之上，精簡模式與完整模式皆顯示 #themeSection
    const pickerIdx = optHtml.indexOf('id="bookclothEditionPicker"');
    const compactIdx = optHtml.indexOf('id="compactDemo"');
    assert.ok(pickerIdx > 0 && pickerIdx < compactIdx, '書布色樣位於精簡音標預覽框上方');
    assert.match(optJs, /themeSection\.style\.display\s*=\s*\(isFull\s*\|\|\s*isCompact\)\s*\?\s*'block'\s*:\s*'none'/);
    assert.match(optHtml, /id="fullPopupPreviewGroup"/);
    assert.match(optHtml, /id="subwordsFlyoutSettingGroup"/);

    // 2. #compactDemo 小籤跟隨 updateThemePreview 寫入的 --jy-bookcloth-img / --jy-cloth / --jy-on-cloth，且點擊預覽框不再誤切回完整模式
    assert.match(optHtml, /var\(--jy-bookcloth-img/);
    assert.match(optHtml, /var\(--jy-on-cloth/);
    assert.doesNotMatch(optJs, /popupDisplayStyleSelect\.value\s*=\s*'full'/);

    // 3. 真實網頁 content script：在進入 showCompactPopup 前先執行 applyPopupTheme，確保書布顏色與跟隨網頁明暗即時生效
    const applyThemeIdx = indexSrc.indexOf('applyPopupTheme(null, parentElem);');
    const showCompactIdx = indexSrc.indexOf('showCompactPopup(result, entry, pronunciation, rect);');
    assert.ok(applyThemeIdx > 0 && showCompactIdx > applyThemeIdx, '精簡模式渲染前先套用最新書布主題與明暗度');

    // 4. 精簡音標模式無紙面區域：隱藏右側「淺色紙面 / 深色紙面」下拉選單，並切換為精簡音標專屬副標題
    assert.match(optHtml, /id="popupThemeModeWrapper"/);
    assert.match(optHtml, /id="themeCompactDesc"[^>]*data-i18n="optThemeCompactDesc"/);
    assert.match(optJs, /popupThemeModeWrapper\.style\.display\s*=\s*isFull\s*\?\s*''\s*:\s*'none'/);
    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      assert.ok(msgs.optThemeCompactDesc && msgs.optThemeCompactDesc.message, `${loc}.optThemeCompactDesc`);
    }

    // 5. 外觀主題標題與下方書布色樣屬同一設定項，中間不顯示分隔線；虛線底線與虛線方框圖示與顏色圓點並列為普通選項（無中間豎向分隔線），並加高灰色文本佔位塊高度（≥ 8px）使比例更貼近真實文字
    assert.match(optHtml, /id="themeSection">\s*<div[^>]*class="setting-item"[^>]*border-bottom:\s*none/);
    assert.match(optHtml, /\.ruby-deco-chip\s*\{[\s\S]*?background:\s*transparent;\s*border:\s*none;/);
    assert.doesNotMatch(optHtml, /class="ruby-picker-sep"/);
    const barHeights = [...optHtml.matchAll(/<rect class="deco-text-bar"[^>]*height="([0-9.]+)"/g)].map((m) => parseFloat(m[1]));
    assert.equal(barHeights.length, 4, '四枚虛線標記圖示均採用灰色文本佔位塊');
    for (const h of barHeights) {
      assert.ok(h >= 8, `灰色文本佔位塊高度應加高至 ≥ 8px（實際 ${h}px）`);
    }
  });

  test('「最新更新」小火箭徽章：深色模式下中間圓形舷窗以雙版套印（plate1 底 + plate2 柔光疊印、無黑噪點）呈現，淺色模式維持透明透出紙面', () => {
    const optHtml = read('options.html');
    assert.match(optHtml, /\.changelog-rocket-porthole\s*\{\s*display:\s*none;\s*\}/);
    assert.match(optHtml, /:root\[data-theme="dark"\]\s+\.changelog-rocket-porthole\s*\{\s*display:\s*inline;\s*\}/);
    assert.match(
      optHtml,
      /id="p-sec-changelog"[\s\S]{0,1600}<g class="changelog-rocket-porthole"><circle cx="50" cy="36" r="8" fill="var\(--emblem-plate1\)" fill-opacity="\.92"\/><circle cx="50" cy="36" r="8" fill="var\(--emblem-plate2\)" fill-opacity="\.56"\/><\/g>/
    );
  });

  test('帳號區塊標題精簡為「帳號與同步」，且五種介面語言均提供 optAccountSettings 翻譯', () => {
    const optHtml = read('options.html');
    assert.doesNotMatch(optHtml, /用戶帳號與雲端同步/);
    assert.match(optHtml, /id="sec-account"[\s\S]{0,1500}<span data-i18n="optAccountSettings">帳號與同步<\/span>/);
    const expected = {
      zh_TW: '帳號與同步',
      zh_CN: '账号与同步',
      en: 'Account & Sync',
      ja: 'アカウントと同期',
      ko: '계정 및 동기화',
    };
    for (const [loc, val] of Object.entries(expected)) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      assert.equal(msgs.optAccountSettings?.message, val, `${loc}.optAccountSettings`);
    }
  });

  test('精簡彈窗與內嵌注音外觀預覽框採用無假游標的常駐靜態預覽：零等待即時呈現配色切換，不顯示易誤認卡頓的假游標', () => {
    const optHtml = read('options.html');

    // 移除所有移入移出與週期隱藏的 @keyframes 動畫以及假游標 DOM/CSS
    assert.doesNotMatch(
      optHtml,
      /@keyframes\s+(?:compactCursorMove|compactWordHighlight|compactPopupShow|rubyCursorMove|rubyCharColor|rubyHoverEffects|rubyRtShow)\b/,
      '精簡與內嵌注音預覽不再使用週期隱藏的循環動畫'
    );
    assert.doesNotMatch(
      optHtml,
      /demo-compact-cursor|demo-ruby-cursor/,
      '精簡與內嵌注音靜態預覽與完整彈窗一致，不顯示靜止假游標以免被誤認為動畫卡住'
    );

    const compactStart = optHtml.indexOf('id="compactDemo"');
    const rubyStart = optHtml.indexOf('id="rubyDemo"');
    const settingsStart = optHtml.indexOf('id="compactSettingsContainer"');
    assert.ok(compactStart > 0 && rubyStart > compactStart && settingsStart > rubyStart);

    const compactBlock = optHtml.slice(compactStart, rubyStart);
    const rubyBlock = optHtml.slice(rubyStart, settingsStart);

    assert.doesNotMatch(compactBlock, /\banimation\s*:/, '#compactDemo 內無 CSS 動畫');
    assert.doesNotMatch(rubyBlock, /\banimation\s*:/, '#rubyDemo 內無 CSS 動畫');

    assert.match(compactBlock, /\.demo-compact-popup\s*\{[\s\S]*?opacity:\s*1;/, '精簡彈窗常駐可見');
    assert.match(compactBlock, /#compactDemo\s+\.demo-word-target\s*\{[\s\S]*?background-color:\s*var\(--compact-hl-bg\);/, '目標詞高亮常駐生效');
    assert.match(compactBlock, /:root\[data-theme="dark"\]\s+#compactDemo:not\(\[data-hl-style\]\)/, '深色模式琥珀底色不因選擇器權重覆蓋虛線方框等其他高亮樣式');

    assert.match(rubyBlock, /\.demo-ruby-word-target\s*\{[\s\S]*?color:\s*var\(--demo-ruby-color\);/, '內嵌注音目標詞墨色常駐生效');
    assert.match(rubyBlock, /\.demo-ruby-rt-target\s*\{[\s\S]*?opacity:\s*var\(--demo-rt-opacity,\s*0\.96\)/, '內嵌注音音標常駐可見');
  });

  test('七款書布版本均提供 yue（粵文）版本名稱', () => {
    for (const edition of EDITIONS) {
      assert.ok(edition.names.yue && edition.names.yue.length > 0, `${edition.id}.names.yue`);
    }
  });

  test('內嵌注音「書籤色籤（tab）」色板與設定正規化：預設為 tab、舊版布爾值與無背景精確兼容，且五款色籤皆達 WCAG AAA ≥ 7:1', () => {
    assert.equal(normalizeRubyRtBackground(undefined), 'tab');
    assert.equal(normalizeRubyRtBackground(null), 'tab');
    assert.equal(normalizeRubyRtBackground(''), 'tab');
    assert.equal(normalizeRubyRtBackground('unknown-style'), 'tab');
    assert.equal(normalizeRubyRtBackground('tab'), 'tab');
    assert.equal(normalizeRubyRtBackground('fade'), 'fade');
    assert.equal(normalizeRubyRtBackground('solid'), 'solid');
    assert.equal(normalizeRubyRtBackground(true), 'solid');
    assert.equal(normalizeRubyRtBackground('none'), 'none');
    assert.equal(normalizeRubyRtBackground(false), 'none');

    const styleIds = ['ruby-red', 'ruby-blue', 'ruby-green', 'ruby-orange', 'ruby-purple'];
    for (const id of styleIds) {
      assert.ok(RUBY_TAB_PALETTES[id], `palette exists for ${id}`);
      const light = resolveRubyTabPalette(id, false);
      const dark = resolveRubyTabPalette(id, true);
      assert.ok(contrastRatio(light.tabBg, light.tabFg) >= 7.0, `${id} cap AAA contrast >= 7:1`);
      assert.equal(light.useDoubleRule, true, `${id} light uses double rule`);
      assert.equal(dark.useDoubleRule, true, `${id} dark uses double rule`);
      assert.notEqual(light.wash, dark.wash, `${id} adapts wash alpha for dark pages`);
    }

    const ul = resolveRubyTabPalette('ruby-underline', false);
    const ulDark = resolveRubyTabPalette('ruby-underline', true);
    const bd = resolveRubyTabPalette('ruby-border', false);
    const bdDark = resolveRubyTabPalette('ruby-border', true);
    assert.equal(ul.useDoubleRule, false, 'ruby-underline keeps dashed underline without double rule');
    assert.equal(bdDark.useDoubleRule, false, 'ruby-border keeps dashed box without double rule');
    assert.notEqual(ul.tabBg, RUBY_TAB_PALETTES['ruby-red'].tabBg, '虛線模式色籤不使用酒紅，改用無彩色灰白中性色籤');
    assert.equal(ul.tabBg, bd.tabBg, '虛線底線與虛線方框共用一致的中性灰白色籤');
    assert.ok(contrastRatio(ul.tabBg, ul.tabFg) >= 7.0, '中性灰白色籤同樣達 WCAG AAA ≥ 7:1');
    assert.equal(ul.wash, 'transparent', '虛線底線（淺色頁）不顯示中間背景高亮色');
    assert.equal(ulDark.wash, 'transparent', '虛線底線（深色頁）不顯示中間背景高亮色');
    assert.equal(bd.wash, 'transparent', '虛線方框（淺色頁）不顯示中間背景高亮色');
    assert.equal(bdDark.wash, 'transparent', '虛線方框（深色頁）不顯示中間背景高亮色');
  });

  test('設定頁注音背景樣式選單與預覽框：「書籤色籤（tab）」排第 1 位並為預設，「無背景（none）」排最後，虛線模式為透明底配中性灰白色籤，且文案齊全', () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const indexSrc = read('src/content/index.js');

    const expectedLabels = {
      zh_TW: '書籤色籤',
      zh_CN: '书签色签',
      en: 'Bookmark Tab',
      ja: 'しおりタブ',
      ko: '책갈피 탭',
    };
    for (const [loc, label] of Object.entries(expectedLabels)) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      assert.equal(msgs.optRubyBgTab?.message, label, `${loc}.optRubyBgTab`);
    }
    const yueMsgs = JSON.parse(read('locales/yue/messages.json'));
    assert.match(yueMsgs.optRubyBgTab?.message || '', /^書籤色[籤牌]$/, 'yue.optRubyBgTab');

    // 選單次序：tab -> fade -> solid -> none
    const selectMatch = optHtml.match(/<select id="rubyRtBackgroundSelect"[\s\S]*?<\/select>/);
    assert.ok(selectMatch, '#rubyRtBackgroundSelect exists');
    const optionValues = [...selectMatch[0].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(optionValues, ['tab', 'fade', 'solid', 'none']);

    // 預覽框 #rubyDemo.tab-bg：1:1 對齊 Rubi 緊湊上圓下平色籤（4px 4px 0 0 + 2px 4px 1px 4px + #1a1a1a 疊色底）與 underline double 2px
    assert.match(optHtml, /#rubyDemo\.tab-bg\s+\.demo-ruby-rt-target\s*\{[\s\S]*?border-radius:\s*4px 4px 0 0;/);
    assert.match(optHtml, /#rubyDemo\.tab-bg\s+\.demo-ruby-word-target\s*\{[\s\S]*?color:\s*inherit/);
    assert.match(optHtml, /underline double var\(--demo-tab-main\)\s*2px/);

    // 虛線底線與虛線方框：選擇器圖標無紅色光暈、預覽與真實網頁皆無中間高亮底色（transparent）並採用灰白中性色籤
    assert.doesNotMatch(optHtml, /data-value="ruby-(?:underline|border)"[^>]*--ink-ruby-red/);
    assert.match(optHtml, /#rubyDemo\[data-style="ruby-underline"\][\s\S]{0,320}--demo-tab-wash:\s*transparent/);
    assert.match(optHtml, /#rubyDemo\[data-style="ruby-border"\][\s\S]{0,320}--demo-tab-wash:\s*transparent/);
    assert.match(indexSrc, /::highlight\(jyutping-ruby-tab-underline\)\s*\{\s*background-color:\s*transparent\s*!important/);
    assert.match(indexSrc, /::highlight\(jyutping-ruby-tab-border\)\s*\{\s*background-color:\s*transparent\s*!important/);

    // options.js：未設定時預設 'tab'，切換時同步預覽並通知開啟中的分頁
    assert.match(optJs, /rubyDemo\.classList\.remove\('with-bg',\s*'fade-bg',\s*'tab-bg'\)/);
    assert.match(optJs, /bgVal\s*===\s*'tab'[\s\S]{0,120}rubyDemo\.classList\.add\('tab-bg'\)/);
    assert.match(optJs, /action:\s*'changeRubyRtBackground'/);
  });

  test('真實網頁內嵌注音 1:1 對齊 Rubi 架構：全程使用 CSS.highlights 零 DOM 注入零抖動，並徹底隔離 .popup-inner 圓角裁切與書布投影', () => {
    const indexSrc = read('src/content/index.js');
    const popupCss = read('popup.css');

    // 1. content script 引入 normalizeRubyRtBackground 與 resolveRubyTabPalette，預設值為 'tab'
    assert.match(indexSrc, /normalizeRubyRtBackground/);
    assert.match(indexSrc, /resolveRubyTabPalette/);
    assert.match(indexSrc, /let\s+rubyRtBackground\s*=\s*'tab'/);

    // 2. 零文字抖動：現代瀏覽器下內嵌注音走 CSS.highlights（::highlight(jyutping-ruby-...)），不插入 <ruby> 也不加左右 padding
    assert.match(indexSrc, /::highlight\(jyutping-ruby-tab-red\)/);
    assert.match(indexSrc, /text-decoration:\s*underline double\s+#[0-9A-Fa-f]{6}\s+2px\s*!important/);
    assert.doesNotMatch(indexSrc, /ruby\.jyutping-hover-ruby\.tab-bg[\s\S]{0,200}padding:\s*1px 1px/, '絕不對行內元素加左右 padding 以免推擠文字造成抖動');

    // 3. 浮動色籤：首段 clientRect 錨定、0px 頂貼（anchorRect.top - tabHeight）及視口頂端反轉 tab-below
    assert.match(indexSrc, /getClientRects\(\)/);
    assert.match(indexSrc, /classList\.(?:add|toggle)\('tab-below'/);

    // 4. popup.css：在檔案後段（覆蓋 .popup-theme-bookcloth 與 #cantonese-popup-dict .popup-inner 9px 圓角）徹底清除裁切與陰影，
    //    並採用與 Rubi PronounceBadge.vue 完全一致的 4px 4px 0 0、padding 2px 4px 1px 4px 與 #1a1a1a 疊色公式
    const bookclothRuleIdx = popupCss.indexOf('#cantonese-popup-dict.popup-theme-bookcloth .popup-inner');
    const rubyInnerOverrideIdx = popupCss.lastIndexOf('#cantonese-popup-dict.popup-ruby-mode .popup-inner');
    assert.ok(bookclothRuleIdx > 0 && rubyInnerOverrideIdx > bookclothRuleIdx, '.popup-ruby-mode .popup-inner 覆寫必須位於書布規則之後，防止被 9px 圓角裁成膠囊');
    assert.match(popupCss, /#cantonese-popup-dict\.popup-ruby-mode\s*\{[\s\S]*?filter:\s*none\s*!important/);
    assert.match(popupCss, /#cantonese-popup-dict\.popup-ruby-mode\s+\.popup-inner\s*\{[\s\S]*?border-radius:\s*0\s*!important[\s\S]*?overflow:\s*visible\s*!important/);
    assert.match(popupCss, /#cantonese-popup-dict\.popup-ruby-mode\.tab-bg\s+\.ruby-floating-text\s*\{[\s\S]*?linear-gradient\(#1a1a1a,\s*#1a1a1a\)[\s\S]*?padding:\s*2px 4px 1px 4px\s*!important[\s\S]*?border-radius:\s*4px 4px 0 0\s*!important/);
    assert.match(popupCss, /#cantonese-popup-dict\.popup-ruby-mode\.tab-bg\.tab-below\s+\.ruby-floating-text[\s\S]{0,120}?\{[\s\S]*?border-radius:\s*0 0 4px 4px\s*!important/);
  });
});

