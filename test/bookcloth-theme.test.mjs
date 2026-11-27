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
});

