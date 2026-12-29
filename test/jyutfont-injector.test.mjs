// node --test
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';

import {
  JYUTFONT_ASSET_PATH,
  JYUTFONT_FAMILY,
  JYUTFONT_SMALL_FAMILY,
  JYUTFONT_TINY_FAMILY,
  disableJyutfontAnnotations,
  enableJyutfontAnnotations,
  isJyutfontActive,
  isMonospaceStack,
  normalizeFullPageRubyEngine,
  parseFontStack,
  resolveJyutfontFamilyForElement,
  resolveJyutfontFeatureSettings,
  setJyutfontToneStyle,
} from '../src/content/jyutfont-injector.js';

const read = (relPath) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

describe('jyutfont-injector pure helpers', () => {
  test('parseFontStack preserves quoted family names and trims tokens', () => {
    assert.deepEqual(
      parseFontStack(' "Noto Sans HK", \'PingFang HK\', system-ui, sans-serif '),
      ['"Noto Sans HK"', "'PingFang HK'", 'system-ui', 'sans-serif'],
    );
  });

  test('isMonospaceStack detects generic and named monospace stacks while allowing proportional stacks', () => {
    assert.equal(isMonospaceStack(['"JetBrains Mono"', 'sans-serif']), true);
    assert.equal(isMonospaceStack(['SFMono-Regular', 'Menlo', 'monospace']), true);
    assert.equal(isMonospaceStack(['ui-monospace']), true);
    assert.equal(isMonospaceStack(['"Noto Sans HK"', 'system-ui', 'sans-serif']), false);
  });

  test('normalizeFullPageRubyEngine defaults safely to ruby', () => {
    assert.equal(normalizeFullPageRubyEngine('jyutfont'), 'jyutfont');
    assert.equal(normalizeFullPageRubyEngine('ruby'), 'ruby');
    assert.equal(normalizeFullPageRubyEngine(''), 'ruby');
    assert.equal(normalizeFullPageRubyEngine(undefined), 'ruby');
    assert.equal(normalizeFullPageRubyEngine('invalid'), 'ruby');
  });

  test('resolveJyutfontFeatureSettings maps superscript, hidden (ss02), and normal (ss03)', () => {
    assert.equal(resolveJyutfontFeatureSettings('superscript'), 'normal');
    assert.equal(resolveJyutfontFeatureSettings('hidden'), '"ss02"');
    assert.equal(resolveJyutfontFeatureSettings('normal'), '"ss03"');
    assert.equal(resolveJyutfontFeatureSettings(undefined), 'normal');
  });
});

describe('jyutfont-injector DOM annotation & restoration', () => {
  test('marks CJK elements (including Extension B), skips code/UI/monospace, relaxes tight line-height, applies ss01 on native <ruby>, and restores cleanly', async () => {
    const dom = new JSDOM(`<!doctype html><html><head></head><body>
      <p id="p-tight" style="font-family: 'PingFang HK', sans-serif; font-size: 16px; line-height: 24px;">今日天氣好好，銀行唔開門。</p>
      <p id="p-loose" style="font-family: Georgia, serif; font-size: 16px; line-height: 36px;">𠺢晒氣，啲𡃁仔喺度玩。</p>
      <div id="hatnote-small" style="font-family: sans-serif; font-size: 13.5px; line-height: 20px;">關於與「生命」標題相近或相同的條目</div>
      <div id="caption-tiny" style="font-family: sans-serif; font-size: 12px; line-height: 18px;">維基百科，自由的百科全書</div>
      <button id="btn-small" style="font-family: sans-serif; font-size: 12px; line-height: 18px;">隱藏</button>
      <p id="p-latin" style="font-family: Inter, sans-serif; font-size: 16px; line-height: 22px;">Pure English paragraph 12345</p>
      <pre id="pre-code"><code>const msg = "唔好改代碼塊";</code></pre>
      <div id="mono-div" style="font-family: Menlo, monospace; font-size: 14px; line-height: 20px;">終端機輸出</div>
      <div id="jyutping-popup"><span id="own-ui">插件自身彈窗</span></div>
      <p id="p-ruby">外文與原生注音：<ruby id="native-ruby">粵語<rt>jyut6 jyu5</rt></ruby></p>
    </body></html>`);

    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevNode = globalThis.Node;
    const prevNodeFilter = globalThis.NodeFilter;
    const prevMutationObserver = globalThis.MutationObserver;
    const prevGetComputedStyle = globalThis.getComputedStyle;

    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.NodeFilter = dom.window.NodeFilter;
    globalThis.MutationObserver = dom.window.MutationObserver;
    globalThis.getComputedStyle = dom.window.getComputedStyle;

    try {
      assert.equal(isJyutfontActive(), false);
      await enableJyutfontAnnotations();
      assert.equal(isJyutfontActive(), true);

      const styleEl = dom.window.document.getElementById('jyutping-jyutfont-styles');
      assert.ok(styleEl, 'injects stylesheet #jyutping-jyutfont-styles');
      assert.match(styleEl.textContent, new RegExp(`"${JYUTFONT_FAMILY}"`));
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont-tight\]\{line-height:2\.15!important\}/);
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont-native-ruby\][\s\S]*font-feature-settings:"ss01"!important/);

      const pTight = dom.window.document.getElementById('p-tight');
      const pLoose = dom.window.document.getElementById('p-loose');
      const pLatin = dom.window.document.getElementById('p-latin');
      const preCode = dom.window.document.getElementById('pre-code');
      const monoDiv = dom.window.document.getElementById('mono-div');
      const ownUi = dom.window.document.getElementById('own-ui');
      const nativeRuby = dom.window.document.getElementById('native-ruby');

      assert.equal(pTight.hasAttribute('data-jhk-jyutfont'), true, 'marks BMP CJK paragraph');
      assert.equal(pTight.hasAttribute('data-jhk-jyutfont-tight'), true, 'marks tight line-height (< 1.95x)');

      assert.equal(pLoose.hasAttribute('data-jhk-jyutfont'), true, 'marks Extension B CJK paragraph');
      assert.equal(pLoose.hasAttribute('data-jhk-jyutfont-tight'), false, 'preserves already-loose line-height');

      const hatnoteSmall = dom.window.document.getElementById('hatnote-small');
      const captionTiny = dom.window.document.getElementById('caption-tiny');
      const btnSmall = dom.window.document.getElementById('btn-small');
      assert.equal(hatnoteSmall.hasAttribute('data-jhk-jyutfont-small'), true, 'marks 13.5px prose element for small-text boost');
      assert.equal(captionTiny.hasAttribute('data-jhk-jyutfont-tiny'), true, 'marks 12px prose element for tiny-text boost');
      assert.equal(btnSmall.hasAttribute('data-jhk-jyutfont-small'), false, 'does not inflate compact <button> UI control');
      assert.equal(btnSmall.hasAttribute('data-jhk-jyutfont-tiny'), false, 'does not inflate compact <button> UI control');
      assert.match(styleEl.textContent, new RegExp(`"${JYUTFONT_SMALL_FAMILY}"`));
      assert.match(styleEl.textContent, new RegExp(`"${JYUTFONT_TINY_FAMILY}"`));
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont-small\]\{line-height:2\.45!important\}/);
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont-tiny\]\{line-height:2\.65!important\}/);
      assert.equal(resolveJyutfontFamilyForElement(hatnoteSmall, 13.5), JYUTFONT_SMALL_FAMILY);
      assert.equal(resolveJyutfontFamilyForElement(captionTiny, 12), JYUTFONT_TINY_FAMILY);
      assert.equal(resolveJyutfontFamilyForElement(btnSmall, 12), JYUTFONT_FAMILY);

      assert.equal(pLatin.hasAttribute('data-jhk-jyutfont'), false, 'skips pure Latin element');
      assert.equal(preCode.querySelector('code').hasAttribute('data-jhk-jyutfont'), false, 'skips <code>/<pre>');
      assert.equal(monoDiv.hasAttribute('data-jhk-jyutfont'), false, 'skips monospace font-family element');
      assert.equal(ownUi.hasAttribute('data-jhk-jyutfont'), false, 'skips extension own popup UI');

      assert.equal(nativeRuby.hasAttribute('data-jhk-jyutfont-native-ruby'), true, 'marks native <ruby> with visible <rt> for ss01');
      assert.equal(nativeRuby.hasAttribute('data-jhk-jyutfont'), false, 'does not double-annotate native <ruby>');

      // Verify zero text-node mutation: copyable plain text remains 100% intact
      assert.equal(pTight.textContent, '今日天氣好好，銀行唔開門。');
      assert.equal(pTight.querySelectorAll('ruby, rt').length, 0);

      // Verify dynamic MutationObserver marks newly added CJK nodes
      const dyn = dom.window.document.createElement('div');
      dyn.id = 'dyn-cjk';
      dyn.style.cssText = 'font-family: sans-serif; font-size: 15px; line-height: 21px;';
      dyn.textContent = '新載入嘅粵語留言';
      dom.window.document.body.appendChild(dyn);
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(dyn.hasAttribute('data-jhk-jyutfont'), true, 'MutationObserver marks dynamically inserted CJK node');
      assert.equal(dyn.hasAttribute('data-jhk-jyutfont-small'), true, '15px dynamic CJK node receives small-text boost');

      // Verify dynamic tone style switching (ss02 hidden tone & ss03 inline tone)
      setJyutfontToneStyle('hidden');
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont\]\{font-feature-settings:"ss02"!important\}/);
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont-native-ruby\][\s\S]*font-feature-settings:"ss01"!important/);

      setJyutfontToneStyle('normal');
      assert.match(styleEl.textContent, /\[data-jhk-jyutfont\]\{font-feature-settings:"ss03"!important\}/);

      setJyutfontToneStyle('superscript');
      assert.doesNotMatch(styleEl.textContent, /ss02|ss03/);

      // Disable and verify full cleanup
      disableJyutfontAnnotations();
      assert.equal(isJyutfontActive(), false);
      assert.equal(dom.window.document.getElementById('jyutping-jyutfont-styles'), null);
      assert.equal(
        dom.window.document.querySelectorAll(
          '[data-jhk-jyutfont],[data-jhk-jyutfont-tight],[data-jhk-jyutfont-small],[data-jhk-jyutfont-tiny],[data-jhk-jyutfont-native-ruby]',
        ).length,
        0,
        'removes all data-jhk-jyutfont* attributes on disable',
      );
    } finally {
      disableJyutfontAnnotations();
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.Node = prevNode;
      globalThis.NodeFilter = prevNodeFilter;
      globalThis.MutationObserver = prevMutationObserver;
      globalThis.getComputedStyle = prevGetComputedStyle;
    }
  });
});

describe('extension fullPageRubyEngine wiring & assets', () => {
  test('bundled WOFF2 and OFL.txt exist and manifest exposes WOFF2 in web_accessible_resources', () => {
    const woffUrl = new URL(`../${JYUTFONT_ASSET_PATH}`, import.meta.url);
    const oflUrl = new URL('../fonts/jyutfont/OFL.txt', import.meta.url);
    assert.equal(existsSync(woffUrl), true, `${JYUTFONT_ASSET_PATH} exists`);
    assert.ok(statSync(woffUrl).size > 1_000_000, 'WOFF2 binary is non-trivial');
    assert.equal(existsSync(oflUrl), true, 'fonts/jyutfont/OFL.txt exists');

    const manifest = JSON.parse(read('manifest.json'));
    const resources = manifest.web_accessible_resources?.[0]?.resources || [];
    assert.ok(resources.includes(JYUTFONT_ASSET_PATH), 'manifest web_accessible_resources includes JHKJyutpingSans.woff2');
  });

  test('bundled JHKJyutpingSans.woff2 superscript glyphs meet 14-16px body legibility height and non-collision thresholds', () => {
    const venvPy = new URL('../tools/jyutping-font/.venv/bin/python', import.meta.url);
    if (!existsSync(venvPy)) return;
    const woffPath = new URL(`../${JYUTFONT_ASSET_PATH}`, import.meta.url).pathname;
    const out = execFileSync(
      venvPy.pathname,
      [
        '-c',
        `
import json, sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
glyf = f["glyf"]
hmtx = f["hmtx"].metrics
cmap = f.getBestCmap()

def bounds(gname):
    g = glyf[gname]
    g.recalcBounds(glyf)
    return (g.xMin, g.yMin, g.xMax, g.yMax, hmtx[gname][0])

aa = bounds("syl_aa1")
sang = bounds("syl_sang1")
gwong = bounds("syl_gwong2")
c_sang = glyf[cmap[ord("生")]]
c_ming = glyf[cmap[ord("命")]]
adv_sang = hmtx[cmap[ord("生")]][0]
adv_gwong = hmtx[cmap[ord("廣")]][0]

# Compute actual superscript span inside composite glyphs
def comp_syl_span(ch):
    gn = cmap[ord(ch)]
    g = glyf[gn]
    adv = hmtx[gn][0]
    for c in g.components:
        if c.glyphName.startswith("syl_"):
            sg = glyf[c.glyphName]
            sg.recalcBounds(glyf)
            return (c.x + sg.xMin, adv - (c.x + sg.xMax), sg.yMax - sg.yMin)
    return (0, 0, 0)

def gpos_pair_kern(gn1, gn2):
    if "GPOS" not in f:
        return 0
    for lk in f["GPOS"].table.LookupList.Lookup:
        if lk.LookupType != 2:
            continue
        for st in lk.SubTable:
            if getattr(st, "Format", 0) == 2 and gn1 in st.Coverage.glyphs:
                c1 = st.ClassDef1.classDefs.get(gn1, 0)
                c2 = st.ClassDef2.classDefs.get(gn2, 0)
                rec = st.Class1Record[c1].Class2Record[c2]
                if rec and rec.Value1 and getattr(rec.Value1, "XAdvance", 0):
                    return rec.Value1.XAdvance
    return 0

sang_l, sang_r, sang_h = comp_syl_span("生")
ming_l, ming_r, ming_h = comp_syl_span("命")
gwong_l, gwong_r, _ = comp_syl_span("廣")
dung_l, dung_r, _ = comp_syl_span("東")
kern_sang_ming = gpos_pair_kern(cmap[ord("生")], cmap[ord("命")])
kern_gwong_dung = gpos_pair_kern(cmap[ord("廣")], cmap[ord("東")])

print(json.dumps({
    "aa_height": aa[3] - aa[1],
    "sang_height": sang_h,
    "gap_sang_ming": sang_r + ming_l + kern_sang_ming,
    "gap_gwong_dung": gwong_r + dung_l + kern_gwong_dung,
    "adv_ji": hmtx[cmap[ord("義")]][0],
    "adv_gwaan": hmtx[cmap[ord("關")]][0],
    "has_gpos": "GPOS" in f,
    "aa_ymax": aa[3],
    "gwaan_ymax": bounds("syl_gwaan1")[3],
}))
`,
        woffPath,
      ],
      { encoding: 'utf8' },
    );
    const metrics = JSON.parse(out.trim());
    assert.ok(
      metrics.aa_height >= 400,
      `expected syl_aa1 total height >= 400 units (1024 UPM) for clear 14-16px reading, got ${metrics.aa_height}`,
    );
    assert.ok(
      metrics.sang_height >= 500,
      `expected syl_sang1 total height (with descender g + superscript 1) >= 500 units, got ${metrics.sang_height}`,
    );
    assert.ok(
      Math.abs(metrics.gwaan_ymax - metrics.aa_ymax) <= 2,
      `expected zero vertical shrinking on 6-char syl_gwaan1 yMax (${metrics.gwaan_ymax}) vs syl_aa1 yMax (${metrics.aa_ymax})`,
    );
    assert.equal(
      metrics.adv_gwaan,
      metrics.adv_ji,
      `expected uniform CJK base advanceWidth with W3C ruby-overhang (關=${metrics.adv_gwaan} vs 義=${metrics.adv_ji})`,
    );
    assert.equal(metrics.has_gpos, true, 'includes GPOS table for pairwise overhang collision-only kerning');

    const ttfUrl = new URL('../tools/jyutping-font/out/JHKJyutpingSans.ttf', import.meta.url);
    const hbShape = '/opt/homebrew/bin/hb-shape';
    if (existsSync(ttfUrl) && existsSync(hbShape)) {
      const wikiPos = execFileSync(hbShape, [ttfUrl.pathname], { input: '維基百科\n', encoding: 'utf8' }).trim();
      const wikiAdvs = [...wikiPos.matchAll(/\+(\d+)/g)].map((m) => Number(m[1]));
      assert.equal(
        new Set(wikiAdvs).size,
        1,
        `expected 100% uniform monospaced advances on "維基百科" via overhang (${wikiPos})`,
      );

      const collidePos = execFileSync(hbShape, [ttfUrl.pathname], { input: '生命是\n', encoding: 'utf8' }).trim();
      const collideAdvs = [...collidePos.matchAll(/\+(\d+)/g)].map((m) => Number(m[1]));
      assert.ok(
        collideAdvs[0] > collideAdvs[1] && collideAdvs[1] === collideAdvs[2],
        `expected GPOS collision-only kerning between adjacent wide "生命" but uniform spacing on "命是" (${collidePos})`,
      );

      const ss02CollidePos = execFileSync(hbShape, ['--features=ss02', ttfUrl.pathname], {
        input: '維基百科\n生命是\n',
        encoding: 'utf8',
      })
        .trim()
        .split('\n');
      const ss02WikiPadAdvs = [...ss02CollidePos[0].matchAll(/c[0-9A-F]+_pad=\d+(?:@-?\d+,0)?\+(\d+)/g)].map((m) =>
        Number(m[1]),
      );
      assert.equal(
        new Set(ss02WikiPadAdvs).size,
        1,
        `expected 100% uniform ss02 advances on "維基百科" (${ss02CollidePos[0]})`,
      );
      assert.match(
        ss02CollidePos[1],
        /c547D_pad=1@\d+,0\+\d+/,
        `expected ss02 GPOS collision-only shift on second wide char of "生命是" (${ss02CollidePos[1]})`,
      );
    }
    assert.ok(
      metrics.gap_sang_ming >= 115,
      `expected >= 115 units crisp word-space gap between adjacent "生命" superscripts, got ${metrics.gap_sang_ming}`,
    );
    assert.ok(
      metrics.gap_gwong_dung >= 115,
      `expected >= 115 units crisp word-space gap between adjacent "廣東" superscripts, got ${metrics.gap_gwong_dung}`,
    );
  });

  test('bundled JHKJyutpingSans.woff2 supports ss02 (enlarged toneless) and ss03 (flat inline tone) while preserving calt polyphones', () => {
    const venvPy = new URL('../tools/jyutping-font/.venv/bin/python', import.meta.url);
    if (!existsSync(venvPy)) return;
    const woffPath = new URL(`../${JYUTFONT_ASSET_PATH}`, import.meta.url).pathname;
    const ttfUrl = new URL('../tools/jyutping-font/out/JHKJyutpingSans.ttf', import.meta.url);
    const hbShape = '/opt/homebrew/bin/hb-shape';

    if (existsSync(ttfUrl) && existsSync(hbShape)) {
      const ttfPath = ttfUrl.pathname;
      const shapeDefault = execFileSync(hbShape, ['--no-positions', ttfPath], { input: '銀行行街\n', encoding: 'utf8' }).trim();
      const shapeSs02 = execFileSync(hbShape, ['--no-positions', '--features=ss02', ttfPath], { input: '銀行行街\n', encoding: 'utf8' }).trim();
      const shapeSs03 = execFileSync(hbShape, ['--no-positions', '--features=ss03', ttfPath], { input: '銀行行街\n', encoding: 'utf8' }).trim();
      const shapeSs01 = execFileSync(hbShape, ['--no-positions', '--features=ss01', ttfPath], { input: '銀行\n', encoding: 'utf8' }).trim();

      assert.match(shapeDefault, /c884C_hong4/, 'default calt disambiguates 銀行 -> hong4');
      assert.match(shapeSs02, /syl0_ngan.*syl0_hong.*syl0_haang.*syl0_gaai/, 'ss02 preserves calt disambiguation and renders toneless glyphs');
      assert.match(shapeSs03, /syli_ngan4.*syli_hong4.*syli_haang4.*syli_gaai1/, 'ss03 preserves calt disambiguation and renders inline-tone glyphs');
      assert.match(shapeSs01, /c9280_plain.*c884C_plain/, 'ss01 restores plain unannotated CJK');
    }

    // Verify WOFF2 GSUB features, GDEF Mark classification, and enlarged ss02 toneless letter height
    const heightsJson = execFileSync(
      venvPy.pathname,
      [
        '-c',
        `
import json, sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
glyf = f["glyf"]
g_man0 = glyf["syl0_man"]; g_man0.recalcBounds(glyf)
g_man4_i = glyf["syli_man4"]
# Measure lowercase "m" contour height in syli_man4 vs syl0_man
end0 = g_man4_i.endPtsOfContours[0]
ys_m_inline = [p[1] for p in list(g_man4_i.coordinates)[:end0 + 1]]
inline_xh = max(ys_m_inline) - min(ys_m_inline)
feats = [r.FeatureTag for r in f["GSUB"].table.FeatureList.FeatureRecord]
print(json.dumps({
    "man0_xh": g_man0.yMax - g_man0.yMin,
    "inline_xh": inline_xh,
    "has_gdef": "GDEF" in f,
    "features": feats,
}))
`,
        woffPath,
      ],
      { encoding: 'utf8' },
    );
    const h = JSON.parse(heightsJson.trim());
    assert.equal(h.has_gdef, true, 'includes GDEF table classifying overlay syllables as zero-advance Mark glyphs');
    assert.deepEqual(h.features, ['calt', 'rclt', 'ss01', 'ss02', 'ss03']);
    assert.ok(h.man0_xh > h.inline_xh, `expected toneless lowercase x-height (${h.man0_xh}) > inline lowercase x-height (${h.inline_xh})`);
    assert.ok(h.man0_xh >= 285, `expected toneless lowercase x-height syl0_man (${h.man0_xh}) >= 285 units`);
  });

  test('bundled JHKJyutpingSans.woff2 maintains uniform vertical stem weight across short (ji/dik) and long (ding/ping/ming6) syllables', () => {
    const venvPy = new URL('../tools/jyutping-font/.venv/bin/python', import.meta.url);
    if (!existsSync(venvPy)) return;
    const woffPath = new URL(`../${JYUTFONT_ASSET_PATH}`, import.meta.url).pathname;

    const stemsJson = execFileSync(
      venvPy.pathname,
      [
        '-c',
        `
import json, sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
glyf = f["glyf"]

def find_i_stem_width(gname):
    g = glyf[gname]
    coords = list(g.coordinates)
    ends = list(g.endPtsOfContours)
    start = 0
    # Lowercase "i" stem is a 4-point (or narrow vertical rectangle) contour spanning ~x-height without wide horizontal span
    candidates = []
    for end in ends:
        pts = coords[start:end + 1]
        start = end + 1
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        w = max(xs) - min(xs)
        h = max(ys) - min(ys)
        if 180 <= h <= 420 and 25 <= w <= 120:
            candidates.append(w)
    return min(candidates) if candidates else 0

toneless_stems = {k: find_i_stem_width(k) for k in ["syl0_ji", "syl0_dik", "syl0_ding", "syl0_ping", "syl0_gwing"]}
toned_stems = {k: find_i_stem_width(k) for k in ["syl_ji6", "syl_dik1", "syl_ding6", "syl_ming6", "syl_gwing2"]}
print(json.dumps({"toneless": toneless_stems, "toned": toned_stems}))
`,
        woffPath,
      ],
      { encoding: 'utf8' },
    );
    const { toneless, toned } = JSON.parse(stemsJson.trim());
    const tlVals = Object.values(toneless);
    const tdVals = Object.values(toned);
    assert.ok(tlVals.every((v) => v > 0), `found 'i' vertical stems in toneless glyphs: ${JSON.stringify(toneless)}`);
    assert.ok(tdVals.every((v) => v > 0), `found 'i' vertical stems in toned glyphs: ${JSON.stringify(toned)}`);

    const tlRatio = Math.min(...tlVals) / Math.max(...tlVals);
    const tdRatio = Math.min(...tdVals) / Math.max(...tdVals);
    assert.ok(
      tlRatio >= 0.92,
      `expected toneless short vs long syllable stem-width ratio >= 0.92 (uniform visual weight), got ${tlRatio.toFixed(3)} (${JSON.stringify(toneless)})`,
    );
    assert.ok(
      tdRatio >= 0.92,
      `expected toned short vs long syllable stem-width ratio >= 0.92 (uniform visual weight), got ${tdRatio.toFixed(3)} (${JSON.stringify(toned)})`,
    );
  });

  test('options.html, options.js, content/index.js, and all 6 locales wire fullPageRubyEngine', () => {
    const optionsHtml = read('options.html');
    assert.match(optionsHtml, /id="fullPageRubyEngine"/);
    assert.match(optionsHtml, /<option value="ruby"[^>]*data-i18n="optInspectEngineRuby"/);
    assert.match(optionsHtml, /<option value="jyutfont"[^>]*data-i18n="optInspectEngineJyutfont"/);

    const optionsJs = read('options.js');
    assert.match(optionsJs, /fullPageRubyEngine/);
    assert.match(optionsJs, /changeFullPageRubyEngine/);

    const contentIndex = read('src/content/index.js');
    assert.match(contentIndex, /enableJyutfontAnnotations/);
    assert.match(contentIndex, /disableJyutfontAnnotations/);
    assert.match(contentIndex, /fullPageRubyEngine/);

    const requiredKeys = [
      'optInspectEngineTitle',
      'optInspectEngineDesc',
      'optInspectEngineRuby',
      'optInspectEngineJyutfont',
      'optInspectEngineHintRuby',
      'optInspectEngineHintJyutfont',
    ];
    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msg = JSON.parse(read(`_locales/${loc}/messages.json`));
      for (const k of requiredKeys) {
        assert.ok(msg[k]?.message, `_locales/${loc}/messages.json defines ${k}`);
      }
      assert.doesNotMatch(msg.optInspectEngineRuby.message, /[()（）]/, `${loc} optInspectEngineRuby has no parenthetical clutter`);
      assert.doesNotMatch(msg.optInspectEngineJyutfont.message, /[()（）]/, `${loc} optInspectEngineJyutfont has no parenthetical clutter`);
    }
    const yueMsg = JSON.parse(read('locales/yue/messages.json'));
    for (const k of requiredKeys) {
      assert.ok(yueMsg[k]?.message, `locales/yue/messages.json defines ${k}`);
    }
    assert.doesNotMatch(yueMsg.optInspectEngineRuby.message, /[()（）]/, 'yue optInspectEngineRuby has no parenthetical clutter');
    assert.doesNotMatch(yueMsg.optInspectEngineJyutfont.message, /[()（）]/, 'yue optInspectEngineJyutfont has no parenthetical clutter');
  });
});
