#!/usr/bin/env python3
"""
JHK 粵拼上標 OpenType 字體二進制編譯器（Task 4）

輸入：
  - gsub-model.json（由 run-benchmark.mjs 匯出）
  - 基底漢字 TrueType 字體（預設本機 HanaMinA.ttf + extension/fonts/HanaMinB.ttf 覆蓋 BMP 與粵語擴展 B 區）
  - 基底拉丁無襯線字體（預設本機 NunitoSans / Montserrat OFL-1.1 實例化 SemiBold 650）

輸出：
  - tools/jyutping-font/out/JHKJyutpingSans.ttf
  - tools/jyutping-font/out/JHKJyutpingSans.woff2

核心架構：
  1. 零重複輪廓：僅儲存 ~13,250 個純漢字底圖（c<HEX>_plain）與 ~2,000 個微型粵拼音節母件（syl_<syl>）；
     所有預設漢字（c<HEX>）與破音變體（c<HEX>_<syl> / c<HEX>_lock）均為 1 層 TrueType Composite Glyph。
  2. GSUB Lookup Type 6 (Format 3 Coverage-based) 鏈式單字替換，包覆於 LookupType 7 ExtensionSubst 中徹底突破 64KB 偏移限制，
     並註冊於 calt / rclt（預設開啟）與 ss01（切換回無上標純漢字 c<HEX>_plain）。
"""

import argparse
import json
import math
import os
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from fontTools.ttLib.tables.otBase import ValueRecord
from fontTools.ttLib.tables._g_l_y_f import GlyphComponent, Glyph
from fontTools.varLib.instancer import instantiateVariableFont

CLAUSE_PUNCTS = [
    "？", "?", "。", "！", "!", "，", ",", "、", "；", ";", "：", ":",
    "」", "』", "）", ")", "】", "》", "…", "~", "～",
]


def cp_hex(ch: str) -> str:
    return f"{ord(ch):04X}"


def copy_flattened_glyph(src_glyph_set, glyph_name: str, scale: float = 1.0, dx: float = 0.0, dy: float = 0.0) -> Glyph:
    rec = DecomposingRecordingPen(src_glyph_set)
    src_glyph_set[glyph_name].draw(rec)
    tt_pen = TTGlyphPen(None)
    if scale != 1.0 or dx != 0.0 or dy != 0.0:
        t_pen = TransformPen(tt_pen, (scale, 0, 0, scale, dx, dy))
        rec.replay(t_pen)
    else:
        rec.replay(tt_pen)
    return tt_pen.glyph()


def make_composite_glyph(components: list[tuple[str, int, int]]) -> Glyph:
    g = Glyph()
    g.numberOfContours = -1
    g.components = []
    for comp_name, x, y in components:
        c = GlyphComponent()
        c.glyphName = comp_name
        c.x = int(round(x))
        c.y = int(round(y))
        c.flags = 0x0002 | 0x0004  # ARGS_ARE_XY_VALUES | ROUND_XY_TO_GRID
        g.components.append(c)
    return g


def build_syllable_glyph(
    syl: str,
    latin_gset,
    latin_cmap,
    latin_hmtx,
    tone_gset,
    tone_cmap,
    tone_hmtx,
    upm_scale: float,
    mode: str = "superscript",
    center_x: float = 0.0,
) -> tuple[Glyph, int]:
    """
    原生 <ruby> 式零壓縮音標母件繪製（scaleX = 1.0, scaleY = 1.0）＋ W3C ruby-overhang 懸挑借位：
      - 'superscript'（預設）：右上角標聲調（如 jyut⁶），統一 0.52em + 0.38em 角標；
      - 'toneless'（ss02）：隱藏聲調版（如 jyut），統一 0.56em；
      - 'inline'（ss03）：後方平排聲調（如 jyut6），統一 0.50em + 0.45em 數字。
    所有漢字保持統一基準 advanceWidth（1248 單位），長音節自然向兩側短音節上方懸挑借位（0 額外字距），
    僅在兩個長音節相鄰且真實墨跡間距不足詞距閾值時由 GPOS 按對微距避讓。
    """
    if mode == "toneless":
        letters = syl
        tone = ""
        letter_scale = 0.56 * upm_scale
        tone_scale = 0.0
        tone_raise = 0.0
        tracking = -7.0
        tone_gap = 0.0
        base_y = 972.0
    elif mode == "inline":
        letters = syl[:-1]
        tone = syl[-1]
        letter_scale = 0.50 * upm_scale
        tone_scale = 0.45 * upm_scale
        tone_raise = 0.0
        tracking = -8.0
        tone_gap = 8.0
        base_y = 968.0
    else:
        letters = syl[:-1]
        tone = syl[-1]
        letter_scale = 0.52 * upm_scale
        tone_scale = 0.38 * upm_scale
        tone_raise = 146.0
        tracking = -8.0
        tone_gap = 5.0
        base_y = 968.0

    items = []
    total_w = 0.0
    for idx, ch in enumerate(letters):
        gname = latin_cmap.get(ord(ch))
        if not gname:
            continue
        adv = latin_hmtx[gname][0] * letter_scale
        step_after = tracking if idx < len(letters) - 1 else 0.0
        items.append((latin_gset, gname, letter_scale, 0.0, adv, step_after))
        total_w += adv + step_after

    if tone:
        tgname = tone_cmap.get(ord(tone))
        if tgname:
            if items:
                items[-1] = (*items[-1][:5], tone_gap)
                total_w += tone_gap
            t_adv = tone_hmtx[tgname][0] * tone_scale
            items.append((tone_gset, tgname, tone_scale, tone_raise, t_adv, 0.0))
            total_w += t_adv

    cursor_x = center_x - total_w / 2.0

    tt_pen = TTGlyphPen(None)
    for src_gset, gname, sc, y_off, adv, step_after in items:
        rec = DecomposingRecordingPen(src_gset)
        src_gset[gname].draw(rec)
        t_pen = TransformPen(tt_pen, (sc, 0, 0, sc, cursor_x, base_y + y_off))
        rec.replay(t_pen)
        cursor_x += adv + step_after

    glyph_out = tt_pen.glyph()
    glyph_out.recalcBounds(None)
    ink_span = (glyph_out.xMax - glyph_out.xMin) if glyph_out.numberOfContours != 0 else int(round(total_w))
    return glyph_out, int(round(ink_span))


def wrap_gpos_extension(lookup_type: int, subtables: list) -> otTables.Lookup:
    lk = otTables.Lookup()
    lk.LookupType = 9
    lk.LookupFlag = 0
    ext_list = []
    for st in subtables:
        ext = otTables.ExtensionPos()
        ext.Format = 1
        ext.ExtensionLookupType = lookup_type
        ext.ExtSubTable = st
        ext_list.append(ext)
    lk.SubTable = ext_list
    lk.SubTableCount = len(ext_list)
    return lk


def wrap_extension(lookup_type: int, subtables: list) -> otTables.Lookup:
    lk = otTables.Lookup()
    lk.LookupType = 7
    lk.LookupFlag = 0
    ext_list = []
    for st in subtables:
        ext = otTables.ExtensionSubst()
        ext.Format = 1
        ext.ExtensionLookupType = lookup_type
        ext.ExtSubTable = st
        ext_list.append(ext)
    lk.SubTable = ext_list
    lk.SubTableCount = len(ext_list)
    return lk


def make_coverage(glyph_names: list[str], glyph_order_idx: dict[str, int]) -> otTables.Coverage:
    cov = otTables.Coverage()
    cov.glyphs = sorted(set(glyph_names), key=lambda g: glyph_order_idx[g])
    return cov


def main():
    out_dir_default = Path(__file__).resolve().parent / "out"
    default_cascade = [
        str(out_dir_default / "NotoSansHK-VF.ttf"),
        str(out_dir_default / "NotoSansSC-VF.ttf"),
        "/Volumes/ExternalSSD/Projects/jyut/extension/fonts/HanaMinB.ttf",
        "/Users/ousin/Library/Fonts/HanaMinA.ttf",
    ]
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, help="Path to gsub-model.json")
    parser.add_argument("--base-cjk", nargs="+", default=None, help="Ordered CJK base font cascade")
    parser.add_argument("--base-cjk-a", default=None, help="Legacy primary CJK font override")
    parser.add_argument("--base-cjk-b", default=None, help="Legacy secondary CJK font override")
    parser.add_argument("--base-latin", default="/Users/ousin/Library/Fonts/NunitoSans-VariableFont_YTLC,opsz,wdth,wght.ttf")
    parser.add_argument("--out-dir", default=str(out_dir_default))
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ttf_out = out_dir / "JHKJyutpingSans.ttf"
    woff2_out = out_dir / "JHKJyutpingSans.woff2"

    print("📦 載入 GSUB 模型與基底字體...")
    with open(args.model, "r", encoding="utf-8") as f:
        model = json.load(f)

    default_readings: dict[str, str] = model["defaultReadings"]
    poly_variants: dict[str, list[str]] = model["polyphoneVariants"]
    locked_chars: set[str] = set(model["lockedChars"])
    lookups_spec: list[dict] = model["lookups"]

    if args.base_cjk:
        cjk_paths = args.base_cjk
    elif args.base_cjk_a or args.base_cjk_b:
        cjk_paths = [p for p in [args.base_cjk_a, args.base_cjk_b, *default_cascade] if p]
    else:
        cjk_paths = default_cascade

    cjk_sources = []
    seen_paths = set()
    for cpath in cjk_paths:
        if cpath in seen_paths or not Path(cpath).exists():
            continue
        seen_paths.add(cpath)
        ft = TTFont(cpath)
        if "fvar" in ft:
            axes = {ax.axisTag: 420.0 for ax in ft["fvar"].axes if ax.axisTag == "wght"}
            if axes:
                ft = instantiateVariableFont(ft, axes, inplace=False)
        cjk_sources.append((
            ft.getBestCmap(),
            ft.getGlyphSet(),
            ft["hmtx"].metrics,
            1024.0 / ft["head"].unitsPerEm,
            Path(cpath).name,
        ))
    if not cjk_sources:
        raise RuntimeError("No valid CJK base fonts found in cascade")
    print("📚 漢字基底字庫級聯順序:", " -> ".join(src[4] for src in cjk_sources))

    latin_raw = TTFont(args.base_latin)
    if "fvar" in latin_raw:
        avail_tags = {ax.axisTag for ax in latin_raw["fvar"].axes}
        letter_axes = {
            k: v
            for k, v in {"wght": 545.0, "wdth": 75.0, "opsz": 6.0, "YTLC": 540.0}.items()
            if k in avail_tags
        }
        tone_axes = {
            k: v
            for k, v in {"wght": 630.0, "wdth": 78.0, "opsz": 6.0, "YTLC": 540.0}.items()
            if k in avail_tags
        }
        latin_tt = instantiateVariableFont(latin_raw, letter_axes, inplace=False) if letter_axes else latin_raw
        tone_tt = instantiateVariableFont(latin_raw, tone_axes, inplace=False) if tone_axes else latin_tt
    else:
        latin_tt = latin_raw
        tone_tt = latin_raw
    latin_cmap = latin_tt.getBestCmap()
    latin_gset = latin_tt.getGlyphSet()
    latin_hmtx = latin_tt["hmtx"].metrics
    tone_cmap = tone_tt.getBestCmap()
    tone_gset = tone_tt.getGlyphSet()
    tone_hmtx = tone_tt["hmtx"].metrics
    latin_upm_scale = 1024.0 / latin_tt["head"].unitsPerEm

    # 收集所有被引用到的漢字與標點（必須存在於基底字庫）
    needed_cjk_chars = set(default_readings.keys())
    for lk in lookups_spec:
        for r in lk["rules"]:
            needed_cjk_chars.add(r["target"])
            for tok in r["backtrack"] + r["lookahead"]:
                if not tok.startswith("@"):
                    needed_cjk_chars.add(tok)

    def resolve_src_cjk(ch: str):
        cp = ord(ch)
        for s_cmap, s_gset, s_hmtx, s_scale, _ in cjk_sources:
            if cp in s_cmap:
                gname = s_cmap[cp]
                return s_gset, gname, int(round(s_hmtx[gname][0] * s_scale)), s_scale
        return None

    avail_chars: set[str] = set()
    glyf_dict: dict[str, Glyph] = {".notdef": Glyph(), "space": Glyph()}
    metrics_dict: dict[str, tuple[int, int]] = {".notdef": (512, 0), "space": (320, 0)}
    cmap_dict: dict[int, str] = {0x0020: "space", 0x00A0: "space"}

    # 1. 提取標點字形
    punct_glyph_names: list[str] = []
    for pch in CLAUSE_PUNCTS:
        cp = ord(pch)
        if cp in cmap_dict:
            continue
        gname_out = f"p{cp_hex(pch)}"
        src = resolve_src_cjk(pch)
        if src:
            s_gset, s_name, adv, sc = src
            glyf_dict[gname_out] = copy_flattened_glyph(s_gset, s_name, scale=sc)
            metrics_dict[gname_out] = (adv, 0)
        elif cp in latin_cmap:
            ln = latin_cmap[cp]
            adv = int(round(latin_hmtx[ln][0] * latin_upm_scale))
            glyf_dict[gname_out] = copy_flattened_glyph(latin_gset, ln, scale=latin_upm_scale)
            metrics_dict[gname_out] = (adv, 0)
        else:
            glyf_dict[gname_out] = Glyph()
            metrics_dict[gname_out] = (512, 0)
        cmap_dict[cp] = gname_out
        punct_glyph_names.append(gname_out)

    # 2. 收集全部需要的粵拼音節並生成微型音節母件 syl_<syl>
    all_syllables: set[str] = set()
    for ch in sorted(needed_cjk_chars):
        if resolve_src_cjk(ch) is None:
            continue
        avail_chars.add(ch)
        syl = default_readings.get(ch)
        if syl:
            all_syllables.add(syl)
        for vsyl in poly_variants.get(ch, []):
            all_syllables.add(vsyl)

    BASE_ANNOT_ADV = 1248  # 1.21875em 統一等寬漢字基準格（整除 32）
    ANNOT_CJK_DY = -32
    MIN_PAIR_INK_GAP = 120 # 相鄰兩音節真實墨跡間距至少保留 120 單位（約 2px 清晰拉丁詞距），避免音節黏連成單一英文長詞
    KERN_QUANT_BIN = 16    # 16 單位分桶量化（1024 UPM 下約 0.2px 精度）
    OVERLAY_CENTER_X = -float(BASE_ANNOT_ADV) / 2.0  # -624.0

    def quantize_ceil(val: float) -> int:
        return int(math.ceil(val / KERN_QUANT_BIN) * KERN_QUANT_BIN)

    def compute_pair_kern(half_w1: int, half_w2: int) -> int:
        need = half_w1 + half_w2 + MIN_PAIR_INK_GAP - BASE_ANNOT_ADV
        return quantize_ceil(need) if need > 0 else 0

    all_toneless: set[str] = {s[:-1] for s in all_syllables if len(s) > 1}
    mark_overlay_glyphs: set[str] = set()
    sup_half_ext: dict[str, int] = {}
    mark_half_ext: dict[str, int] = {}

    print(
        f"🔤 合成零壓縮懸挑音標母件：{len(all_syllables)} 個角標、{len(all_toneless)} 個無調 (ss02)、"
        f"{len(all_syllables)} 個平排 (ss03) 與 {len(avail_chars)} 個統一字格漢字基底..."
    )
    for syl in sorted(all_syllables):
        sname = f"syl_{syl}"
        sg, s_ink_w = build_syllable_glyph(
            syl,
            latin_gset,
            latin_cmap,
            latin_hmtx,
            tone_gset,
            tone_cmap,
            tone_hmtx,
            latin_upm_scale,
            mode="superscript",
            center_x=0.0,
        )
        glyf_dict[sname] = sg
        metrics_dict[sname] = (0, 0)
        sup_half_ext[syl] = quantize_ceil(s_ink_w / 2.0)

        iname = f"syli_{syl}"
        ig, i_ink_w = build_syllable_glyph(
            syl,
            latin_gset,
            latin_cmap,
            latin_hmtx,
            tone_gset,
            tone_cmap,
            tone_hmtx,
            latin_upm_scale,
            mode="inline",
            center_x=OVERLAY_CENTER_X,
        )
        glyf_dict[iname] = ig
        metrics_dict[iname] = (0, 0)
        mark_overlay_glyphs.add(iname)
        # 平排數字與字母同基線，額外補償 +8/側（等效最小詞距 136 單位）
        mark_half_ext[iname] = quantize_ceil(i_ink_w / 2.0 + 8.0)

    for tsyl in sorted(all_toneless):
        tname = f"syl0_{tsyl}"
        tg, t_ink_w = build_syllable_glyph(
            tsyl,
            latin_gset,
            latin_cmap,
            latin_hmtx,
            tone_gset,
            tone_cmap,
            tone_hmtx,
            latin_upm_scale,
            mode="toneless",
            center_x=OVERLAY_CENTER_X,
        )
        glyf_dict[tname] = tg
        metrics_dict[tname] = (0, 0)
        mark_overlay_glyphs.add(tname)
        # 無聲調模式沒有角標數字作視覺分隔，額外補償 +16/側（等效最小拉丁詞距 152 單位，徹底杜絕 pinghang / mougung 黏連）
        mark_half_ext[tname] = quantize_ceil(t_ink_w / 2.0 + 16.0)

    # 3. 建立純漢字 c<HEX>_plain、共用基準襯墊 c<HEX>_pad 與統一基準字寬 (BASE_ANNOT_ADV) 複合字形
    char_all_glyphs: dict[str, list[str]] = {}
    all_cjk_glyph_names: list[str] = []
    all_pad_glyph_names: list[str] = []
    cjk_glyph_half_ext: dict[str, int] = {}
    ss01_mapping: dict[str, str] = {}
    ss02_mapping: dict[str, list[str]] = {}
    ss03_mapping: dict[str, list[str]] = {}

    for ch in sorted(avail_chars, key=ord):
        hx = cp_hex(ch)
        plain_name = f"c{hx}_plain"
        pad_name = f"c{hx}_pad"
        base_name = f"c{hx}"
        s_gset, s_name, adv, sc = resolve_src_cjk(ch)
        glyf_dict[plain_name] = copy_flattened_glyph(s_gset, s_name, scale=sc)
        metrics_dict[plain_name] = (adv, 0)

        base_pad_x = int(round((BASE_ANNOT_ADV - adv) / 2.0))
        glyf_dict[pad_name] = make_composite_glyph([(plain_name, base_pad_x, ANNOT_CJK_DY)])
        metrics_dict[pad_name] = (BASE_ANNOT_ADV, 0)
        all_pad_glyph_names.append(pad_name)

        def_syl = default_readings.get(ch)
        if def_syl:
            glyf_dict[base_name] = make_composite_glyph([
                (plain_name, base_pad_x, ANNOT_CJK_DY),
                (f"syl_{def_syl}", BASE_ANNOT_ADV // 2, 0),
            ])
            metrics_dict[base_name] = (BASE_ANNOT_ADV, 0)
            cjk_glyph_half_ext[base_name] = sup_half_ext.get(def_syl, 0)
            ss02_mapping[base_name] = [pad_name, f"syl0_{def_syl[:-1]}"]
            ss03_mapping[base_name] = [pad_name, f"syli_{def_syl}"]
        else:
            glyf_dict[base_name] = make_composite_glyph([(plain_name, base_pad_x, ANNOT_CJK_DY)])
            metrics_dict[base_name] = (BASE_ANNOT_ADV, 0)
        cmap_dict[ord(ch)] = base_name
        ss01_mapping[base_name] = plain_name

        variants_for_char = [base_name]
        for vsyl in poly_variants.get(ch, []):
            vname = f"c{hx}_{vsyl}"
            glyf_dict[vname] = make_composite_glyph([
                (plain_name, base_pad_x, ANNOT_CJK_DY),
                (f"syl_{vsyl}", BASE_ANNOT_ADV // 2, 0),
            ])
            metrics_dict[vname] = (BASE_ANNOT_ADV, 0)
            cjk_glyph_half_ext[vname] = sup_half_ext.get(vsyl, 0)
            variants_for_char.append(vname)
            ss01_mapping[vname] = plain_name
            ss02_mapping[vname] = [pad_name, f"syl0_{vsyl[:-1]}"]
            ss03_mapping[vname] = [pad_name, f"syli_{vsyl}"]

        if ch in locked_chars and def_syl:
            lname = f"c{hx}_lock"
            glyf_dict[lname] = make_composite_glyph([
                (plain_name, base_pad_x, ANNOT_CJK_DY),
                (f"syl_{def_syl}", BASE_ANNOT_ADV // 2, 0),
            ])
            metrics_dict[lname] = (BASE_ANNOT_ADV, 0)
            cjk_glyph_half_ext[lname] = sup_half_ext.get(def_syl, 0)
            variants_for_char.append(lname)
            ss01_mapping[lname] = plain_name
            ss02_mapping[lname] = [pad_name, f"syl0_{def_syl[:-1]}"]
            ss03_mapping[lname] = [pad_name, f"syli_{def_syl}"]

        char_all_glyphs[ch] = variants_for_char
        all_cjk_glyph_names.extend(variants_for_char)

    # 重要：將所有參與 calt Coverage / ClassDef 匹配的字形（標點與 c<HEX>[_<syl>|_lock]，共 ~16,420 個）
    # 排在 GlyphID 0..16500（嚴格 < 32768），避免觸發上游 HarfBuzz C++ 15-bit hb_cache_t<15,...> 覆蓋率快取折返碰撞；
    # 同時將 all_pad_glyph_names 與 mark_overlay_glyphs 各自連續排列，使 GPOS Coverage / InputClassDef 壓縮為單一 RangeRecord（僅 10 bytes）。
    front_glyphs = [".notdef", "space", *punct_glyph_names, *all_cjk_glyph_names]
    sorted_marks = sorted(mark_overlay_glyphs)
    ordered_known = set(front_glyphs) | set(all_pad_glyph_names) | set(sorted_marks)
    remaining_back = [g for g in glyf_dict.keys() if g not in ordered_known]
    glyph_order = front_glyphs + all_pad_glyph_names + sorted_marks + remaining_back
    glyph_order_idx = {g: i for i, g in enumerate(glyph_order)}

    fb = FontBuilder(1024, isTTF=True)
    fb.setupGlyphOrder(glyph_order)
    fb.setupCharacterMap(cmap_dict)
    fb.setupGlyf(glyf_dict)
    # 重新計算所有字形真實 xMin 作為 hmtx LSB，避免窄字（如「日」「口」「！」）因 lsb=0 被左移而在右側留下空白
    glyf_table = fb.font["glyf"]
    for gname, (adv, _) in list(metrics_dict.items()):
        g_obj = glyf_table[gname]
        g_obj.recalcBounds(glyf_table)
        lsb = getattr(g_obj, "xMin", 0) if g_obj.numberOfContours != 0 else 0
        metrics_dict[gname] = (adv, lsb)
    fb.setupHorizontalMetrics(metrics_dict)
    fb.setupHorizontalHeader(ascent=1500, descent=-220, lineGap=80)
    fb.setupNameTable({
        "copyright": "Copyright (c) 2026 JHK (jyut.hk). Base glyphs derived from Noto Sans HK / Noto Sans SC (c) Adobe & Google (SIL OFL 1.1), Nunito Sans (c) The Nunito Project Authors (SIL OFL 1.1), and GlyphWiki HanaMin B.",
        "familyName": "JHK Jyutping Sans",
        "styleName": "Regular",
        "uniqueFontIdentifier": "JHKJyutpingSans-Regular",
        "fullName": "JHK Jyutping Sans Regular",
        "psName": "JHKJyutpingSans-Regular",
        "version": "Version 1.1.0",
        "licenseDescription": "This Font Software is licensed under the SIL Open Font License, Version 1.1 (https://scripts.sil.org/OFL).",
        "licenseInfoURL": "https://scripts.sil.org/OFL",
    })
    fb.setupOS2(
        version=4,
        sTypoAscender=1500,
        sTypoDescender=-220,
        sTypoLineGap=80,
        usWinAscent=1520,
        usWinDescent=240,
        fsSelection=0x0040 | 0x0080,  # REGULAR | USE_TYPO_METRICS
    )
    fb.setupPost(keepGlyphNames=True)

    # 4. 構建二進制 GSUB 表（Helper SingleSubst 按 slot 分組 + Extension ChainContextSubst + ss01）
    print("⚙️  編譯二進制 GSUB 上下文替換表...")
    max_slots = max((len(v) for v in poly_variants.values()), default=0)
    lookup_list: list[otTables.Lookup] = []

    # Helper Lookups: slot 0 .. max_slots-1 + lock
    slot_lookup_indices: dict[int, int] = {}
    for slot_idx in range(max_slots):
        mapping = {}
        for ch, vlist in poly_variants.items():
            if ch in avail_chars and slot_idx < len(vlist):
                hx = cp_hex(ch)
                mapping[f"c{hx}"] = f"c{hx}_{vlist[slot_idx]}"
        st = otTables.SingleSubst()
        st.mapping = mapping
        slot_lookup_indices[slot_idx] = len(lookup_list)
        lookup_list.append(wrap_extension(1, [st]))

    lock_mapping = {}
    for ch in locked_chars:
        if ch in avail_chars and default_readings.get(ch):
            hx = cp_hex(ch)
            lock_mapping[f"c{hx}"] = f"c{hx}_lock"
    lock_lookup_idx = None
    if lock_mapping:
        st_lock = otTables.SingleSubst()
        st_lock.mapping = lock_mapping
        lock_lookup_idx = len(lookup_list)
        lookup_list.append(wrap_extension(1, [st_lock]))

    # 為所有可用漢字建立統一上下文 Class ID（1..N）：同一漢字的 base / alt / lock 共享同一個 Class ID
    sorted_avail_chars = sorted(avail_chars, key=ord)
    char_ctx_class_id: dict[str, int] = {ch: idx + 1 for idx, ch in enumerate(sorted_avail_chars)}
    shared_ctx_class_map: dict[str, int] = {}
    for ch, cid in char_ctx_class_id.items():
        for gname in char_all_glyphs[ch]:
            shared_ctx_class_map[gname] = cid

    cov_cache: dict[str, otTables.Coverage] = {
        "@ANY_CJK": make_coverage(all_cjk_glyph_names, glyph_order_idx),
        "@CLAUSE_PUNCT": make_coverage(punct_glyph_names, glyph_order_idx),
    }
    calt_lookup_indices: list[int] = []
    compiled_rule_count = 0

    def build_format2_subtable(chunk_targets: list[tuple[str, list[otTables.ChainSubClassRule]]]) -> otTables.ChainContextSubst:
        st = otTables.ChainContextSubst()
        st.Format = 2
        input_cov_glyphs = []
        input_class_map = {}
        # Class 0 留給未匹配的 glyph（ChainSubClassSet[0] = None）
        chain_class_sets = [None]

        # 只把本 SubTable 實際用到的前後文字元放進 Backtrack/LookAhead ClassDef，大幅縮減每個 SubTable 體積
        used_bt_cids: set[int] = set()
        used_la_cids: set[int] = set()
        for _, crules in chunk_targets:
            for cr in crules:
                used_bt_cids.update(cr.Backtrack)
                used_la_cids.update(cr.LookAhead)

        bt_remap = {old_cid: new_idx + 1 for new_idx, old_cid in enumerate(sorted(used_bt_cids))}
        la_remap = {old_cid: new_idx + 1 for new_idx, old_cid in enumerate(sorted(used_la_cids))}

        for cls_idx, (tch, crules) in enumerate(chunk_targets, start=1):
            base_g = f"c{cp_hex(tch)}"
            input_cov_glyphs.append(base_g)
            input_class_map[base_g] = cls_idx
            for cr in crules:
                cr.Backtrack = [bt_remap[c] for c in cr.Backtrack]
                cr.LookAhead = [la_remap[c] for c in cr.LookAhead]
            ccs = otTables.ChainSubClassSet()
            ccs.ChainSubClassRule = crules
            ccs.ChainSubClassRuleCount = len(crules)
            chain_class_sets.append(ccs)

        st.Coverage = make_coverage(input_cov_glyphs, glyph_order_idx)

        bt_cd = otTables.ClassDef()
        bt_cd.classDefs = {
            g: bt_remap[cid]
            for cid in used_bt_cids
            for g in char_all_glyphs[sorted_avail_chars[cid - 1]]
        }
        st.BacktrackClassDef = bt_cd

        in_cd = otTables.ClassDef()
        in_cd.classDefs = input_class_map
        st.InputClassDef = in_cd

        la_cd = otTables.ClassDef()
        la_cd.classDefs = {
            g: la_remap[cid]
            for cid in used_la_cids
            for g in char_all_glyphs[sorted_avail_chars[cid - 1]]
        }
        st.LookAheadClassDef = la_cd

        st.ChainSubClassSet = chain_class_sets
        st.ChainSubClassSetCount = len(chain_class_sets)
        return st

    # L1..L4 採用緊湊的 Format 2 Class-based ChainContextSubst（每批最多 1200 條規則，徹底杜絕 64KB SubTable 與 LookupList 溢位）；
    # L5（含 @ANY_CJK / @CLAUSE_PUNCT 的 2 條標點規則）採用 Format 3 Coverage-based。
    MAX_RULES_PER_FMT2_SUBTABLE = 1200
    for stage in lookups_spec:
        has_macro = any(
            any(tok.startswith("@") for tok in r["backtrack"] + r["lookahead"])
            for r in stage["rules"]
        )

        if has_macro:
            fmt3_sts = []
            for r in stage["rules"]:
                target_ch = r["target"]
                if target_ch not in avail_chars:
                    continue
                vlist = poly_variants.get(target_ch, [])
                if r["isLock"]:
                    if lock_lookup_idx is None or f"c{cp_hex(target_ch)}" not in lock_mapping:
                        continue
                    helper_idx = lock_lookup_idx
                else:
                    if r["replacement"] not in vlist:
                        continue
                    helper_idx = slot_lookup_indices[vlist.index(r["replacement"])]

                bt_covs = [cov_cache[tok] if tok in cov_cache else make_coverage(char_all_glyphs[tok], glyph_order_idx) for tok in reversed(r["backtrack"]) if tok in cov_cache or tok in avail_chars]
                la_covs = [cov_cache[tok] if tok in cov_cache else make_coverage(char_all_glyphs[tok], glyph_order_idx) for tok in r["lookahead"] if tok in cov_cache or tok in avail_chars]
                if len(bt_covs) != len(r["backtrack"]) or len(la_covs) != len(r["lookahead"]):
                    continue

                st = otTables.ChainContextSubst()
                st.Format = 3
                st.BacktrackCoverage = bt_covs
                st.BacktrackGlyphCount = len(bt_covs)
                st.InputCoverage = [make_coverage([f"c{cp_hex(target_ch)}"], glyph_order_idx)]
                st.InputGlyphCount = 1
                st.LookAheadCoverage = la_covs
                st.LookAheadGlyphCount = len(la_covs)
                rec = otTables.SubstLookupRecord()
                rec.SequenceIndex = 0
                rec.LookupListIndex = helper_idx
                st.SubstLookupRecord = [rec]
                st.SubstCount = 1
                fmt3_sts.append(st)
                compiled_rule_count += 1

            if fmt3_sts:
                calt_lookup_indices.append(len(lookup_list))
                lookup_list.append(wrap_extension(6, fmt3_sts))
            continue

        by_target: dict[str, list[dict]] = {}
        for r in stage["rules"]:
            by_target.setdefault(r["target"], []).append(r)

        stage_subtables = []
        chunk_targets: list[tuple[str, list[otTables.ChainSubClassRule]]] = []
        chunk_rule_count = 0

        for target_ch, trules in by_target.items():
            if target_ch not in avail_chars:
                continue
            vlist = poly_variants.get(target_ch, [])
            crules = []
            for r in trules:
                if r["isLock"]:
                    if lock_lookup_idx is None or f"c{cp_hex(target_ch)}" not in lock_mapping:
                        continue
                    helper_idx = lock_lookup_idx
                else:
                    rep = r["replacement"]
                    if rep not in vlist:
                        continue
                    helper_idx = slot_lookup_indices[vlist.index(rep)]

                if any(tok not in char_ctx_class_id for tok in r["backtrack"] + r["lookahead"]):
                    continue

                cr = otTables.ChainSubClassRule()
                cr.Backtrack = [char_ctx_class_id[tok] for tok in reversed(r["backtrack"])]
                cr.BacktrackGlyphCount = len(cr.Backtrack)
                cr.Input = []
                cr.InputGlyphCount = 1
                cr.LookAhead = [char_ctx_class_id[tok] for tok in r["lookahead"]]
                cr.LookAheadGlyphCount = len(cr.LookAhead)
                rec = otTables.SubstLookupRecord()
                rec.SequenceIndex = 0
                rec.LookupListIndex = helper_idx
                cr.SubstLookupRecord = [rec]
                cr.SubstCount = 1
                crules.append(cr)

            if not crules:
                continue

            if chunk_targets and chunk_rule_count + len(crules) > MAX_RULES_PER_FMT2_SUBTABLE:
                stage_subtables.append(build_format2_subtable(chunk_targets))
                chunk_targets = []
                chunk_rule_count = 0

            chunk_targets.append((target_ch, crules))
            chunk_rule_count += len(crules)
            compiled_rule_count += len(crules)

        if chunk_targets:
            stage_subtables.append(build_format2_subtable(chunk_targets))

        if stage_subtables:
            calt_lookup_indices.append(len(lookup_list))
            lookup_list.append(wrap_extension(6, stage_subtables))

    # ss01 Lookup：將所有帶上標漢字還原為純漢字 c<HEX>_plain
    st_ss01 = otTables.SingleSubst()
    st_ss01.mapping = ss01_mapping
    ss01_lookup_idx = len(lookup_list)
    lookup_list.append(wrap_extension(1, [st_ss01]))

    def build_chunked_multiple_subst_lookup(mapping: dict[str, list[str]], chunk_size: int = 2800) -> int:
        sorted_items = sorted(mapping.items(), key=lambda kv: glyph_order_idx[kv[0]])
        subtables = []
        for i in range(0, len(sorted_items), chunk_size):
            st = otTables.MultipleSubst()
            st.mapping = dict(sorted_items[i : i + chunk_size])
            subtables.append(st)
        idx = len(lookup_list)
        lookup_list.append(wrap_extension(2, subtables))
        return idx

    # ss02 Lookup：無聲調放大版（c<HEX>[_<syl>] -> [c<HEX>_pad, syl0_<toneless>]）
    ss02_lookup_idx = build_chunked_multiple_subst_lookup(ss02_mapping)
    # ss03 Lookup：後方平排數字版（c<HEX>[_<syl>] -> [c<HEX>_pad, syli_<syl>]）
    ss03_lookup_idx = build_chunked_multiple_subst_lookup(ss03_mapping)

    from fontTools.ttLib import newTable

    # GDEF 表：將零字寬覆疊音標（syl0_* / syli_*）標記為 Class 3 (Mark)，確保在網頁 letter-spacing 下仍 100% 精準置中不偏移
    gdef_wrapper = newTable("GDEF")
    gdef = otTables.GDEF()
    gdef.Version = 0x00010000
    gdef_cd = otTables.ClassDef()
    gdef_cd.classDefs = {g: (3 if g in mark_overlay_glyphs else 1) for g in glyph_order if g != ".notdef"}
    gdef.GlyphClassDef = gdef_cd
    gdef.AttachList = None
    gdef.LigCaretList = None
    gdef.MarkAttachClassDef = None
    gdef_wrapper.table = gdef
    fb.font["GDEF"] = gdef_wrapper

    gsub_wrapper = newTable("GSUB")
    gsub = otTables.GSUB()
    gsub.Version = 0x00010000

    ll = otTables.LookupList()
    ll.Lookup = lookup_list
    ll.LookupCount = len(lookup_list)
    gsub.LookupList = ll

    # Features: calt (idx 0), rclt (idx 1), ss01 (idx 2), ss02 (idx 3), ss03 (idx 4)
    def make_feat_rec(tag: str, indices: list[int]) -> otTables.FeatureRecord:
        fr = otTables.FeatureRecord()
        fr.FeatureTag = tag
        feat = otTables.Feature()
        feat.FeatureParams = None
        feat.LookupListIndex = list(indices)
        feat.LookupCount = len(indices)
        fr.Feature = feat
        return fr

    fl = otTables.FeatureList()
    fl.FeatureRecord = [
        make_feat_rec("calt", calt_lookup_indices),
        make_feat_rec("rclt", calt_lookup_indices),
        make_feat_rec("ss01", [ss01_lookup_idx]),
        make_feat_rec("ss02", [ss02_lookup_idx]),
        make_feat_rec("ss03", [ss03_lookup_idx]),
    ]
    fl.FeatureCount = len(fl.FeatureRecord)
    gsub.FeatureList = fl

    def make_lang_sys() -> otTables.LangSys:
        ls = otTables.LangSys()
        ls.LookupOrder = None
        ls.ReqFeatureIndex = 0xFFFF
        ls.FeatureIndex = [0, 1, 2, 3, 4]
        ls.FeatureCount = 5
        return ls

    sl = otTables.ScriptList()
    sl.ScriptRecord = []
    for stag, langs in [("DFLT", []), ("hani", ["HKG ", "ZHH ", "ZHT ", "ZHS "]), ("latn", [])]:
        sr = otTables.ScriptRecord()
        sr.ScriptTag = stag
        sc = otTables.Script()
        sc.DefaultLangSys = make_lang_sys()
        sc.LangSysRecord = []
        for ltag in langs:
            lsr = otTables.LangSysRecord()
            lsr.LangSysTag = ltag
            lsr.LangSys = make_lang_sys()
            sc.LangSysRecord.append(lsr)
        sc.LangSysCount = len(sc.LangSysRecord)
        sr.Script = sc
        sl.ScriptRecord.append(sr)
    sl.ScriptCount = len(sl.ScriptRecord)
    gsub.ScriptList = sl

    gsub_wrapper.table = gsub
    fb.font["GSUB"] = gsub_wrapper

    # 5. 構建 GPOS 僅碰撞對微距避讓表（kern 預設啟用）：
    #    - 預設角標模式（1-glyph 複合字形）：PairPos Format 2 僅在 compute_pair_kern(h1, h2) > 0 時加大左側字 advance；
    #    - ss02 / ss03 模式（[c<HEX>_pad, mark] 雙字形序列）：ChainContextPos Format 2 在 Backtrack=[mark_1], Input=[pad_2],
    #      LookAhead=[mark_2] 碰撞時對 pad_2 施加 SinglePos(XPlacement=+k, XAdvance=+k)，確保漢字與零寬音標同步右移避讓。
    gpos_lookups: list[otTables.Lookup] = []
    kern_feature_indices: list[int] = []

    max_mark_half = max(mark_half_ext.values(), default=0)
    active_mark_halves = sorted({
        hw for hw in mark_half_ext.values() if compute_pair_kern(hw, max_mark_half) > 0
    })
    if active_mark_halves and all_pad_glyph_names:
        mark_hw_to_cls = {hw: idx + 1 for idx, hw in enumerate(active_mark_halves)}
        pad_cov = make_coverage(all_pad_glyph_names, glyph_order_idx)

        needed_mark_kerns = sorted({
            compute_pair_kern(h1, h2)
            for h1 in active_mark_halves
            for h2 in active_mark_halves
            if compute_pair_kern(h1, h2) > 0
        })
        kern_to_helper_idx: dict[int, int] = {}
        for kval in needed_mark_kerns:
            sp = otTables.SinglePos()
            sp.Format = 1
            sp.Coverage = pad_cov
            sp.ValueFormat = 0x0001 | 0x0004  # XPlacement | XAdvance
            v = ValueRecord()
            v.XPlacement = kval
            v.XAdvance = kval
            sp.Value = v
            kern_to_helper_idx[kval] = len(gpos_lookups)
            gpos_lookups.append(wrap_gpos_extension(1, [sp]))

        chain_rules: list[otTables.ChainPosClassRule] = []
        for h1 in active_mark_halves:
            c1 = mark_hw_to_cls[h1]
            for h2 in active_mark_halves:
                kval = compute_pair_kern(h1, h2)
                if kval <= 0:
                    continue
                c2 = mark_hw_to_cls[h2]
                rule = otTables.ChainPosClassRule()
                rule.Backtrack = [c1]
                rule.BacktrackGlyphCount = 1
                rule.Input = []
                rule.InputGlyphCount = 1
                rule.LookAhead = [c2]
                rule.LookAheadGlyphCount = 1
                prec = otTables.PosLookupRecord()
                prec.SequenceIndex = 0
                prec.LookupListIndex = kern_to_helper_idx[kval]
                rule.PosLookupRecord = [prec]
                rule.PosCount = 1
                chain_rules.append(rule)

        if chain_rules:
            mark_cd = otTables.ClassDef()
            mark_cd.classDefs = {
                g: mark_hw_to_cls[hw]
                for g, hw in mark_half_ext.items()
                if hw in mark_hw_to_cls
            }
            in_cd = otTables.ClassDef()
            in_cd.classDefs = {g: 1 for g in all_pad_glyph_names}

            ccp_subtables: list[otTables.ChainContextPos] = []
            CHUNK_POS_RULES = 800
            for r_start in range(0, len(chain_rules), CHUNK_POS_RULES):
                r_slice = chain_rules[r_start : r_start + CHUNK_POS_RULES]
                ccp = otTables.ChainContextPos()
                ccp.Format = 2
                ccp.Coverage = pad_cov
                ccp.BacktrackClassDef = mark_cd
                ccp.InputClassDef = in_cd
                ccp.LookAheadClassDef = mark_cd
                pcs = otTables.ChainPosClassSet()
                pcs.ChainPosClassRule = r_slice
                pcs.ChainPosClassRuleCount = len(r_slice)
                ccp.ChainPosClassSet = [None, pcs]
                ccp.ChainPosClassSetCount = 2
                ccp_subtables.append(ccp)

            chain_lookup_idx = len(gpos_lookups)
            gpos_lookups.append(wrap_gpos_extension(8, ccp_subtables))
            kern_feature_indices.append(chain_lookup_idx)

    max_sup_half = max(cjk_glyph_half_ext.values(), default=0)
    active_sup_halves = sorted({
        hw for hw in cjk_glyph_half_ext.values() if compute_pair_kern(hw, max_sup_half) > 0
    })
    if active_sup_halves and all_cjk_glyph_names:
        sup_hw_to_cls = {hw: idx + 1 for idx, hw in enumerate(active_sup_halves)}
        pp = otTables.PairPos()
        pp.Format = 2
        # all_cjk_glyph_names 在 glyph_order 中連續排列，編譯為單一 RangeRecord（僅 10 bytes）
        pp.Coverage = make_coverage(all_cjk_glyph_names, glyph_order_idx)
        pp.ValueFormat1 = 0x0004  # XAdvance
        pp.ValueFormat2 = 0

        sup_cd = otTables.ClassDef()
        sup_cd.classDefs = {
            g: sup_hw_to_cls[hw]
            for g, hw in cjk_glyph_half_ext.items()
            if hw in sup_hw_to_cls
        }
        pp.ClassDef1 = sup_cd
        pp.ClassDef2 = sup_cd

        cls_count = len(active_sup_halves) + 1
        pp.Class1Count = cls_count
        pp.Class2Count = cls_count

        def make_sup_c2_rec(kval: int) -> otTables.Class2Record:
            rec2 = otTables.Class2Record()
            v1 = ValueRecord()
            v1.XAdvance = kval
            rec2.Value1 = v1
            rec2.Value2 = None
            return rec2

        class1_records: list[otTables.Class1Record] = []
        c1_zero = otTables.Class1Record()
        c1_zero.Class2Record = [make_sup_c2_rec(0) for _ in range(cls_count)]
        class1_records.append(c1_zero)

        for h1 in active_sup_halves:
            c1_rec = otTables.Class1Record()
            row = [make_sup_c2_rec(0)]
            for h2 in active_sup_halves:
                row.append(make_sup_c2_rec(compute_pair_kern(h1, h2)))
            c1_rec.Class2Record = row
            class1_records.append(c1_rec)
        pp.Class1Record = class1_records

        gpos_pair_lk = otTables.Lookup()
        gpos_pair_lk.LookupType = 2
        gpos_pair_lk.LookupFlag = 0
        gpos_pair_lk.SubTable = [pp]
        gpos_pair_lk.SubTableCount = 1

        pair_lookup_idx = len(gpos_lookups)
        gpos_lookups.append(gpos_pair_lk)
        kern_feature_indices.insert(0, pair_lookup_idx)

    if gpos_lookups and kern_feature_indices:
        gpos_wrapper = newTable("GPOS")
        gpos = otTables.GPOS()
        gpos.Version = 0x00010000

        gpos_ll = otTables.LookupList()
        gpos_ll.Lookup = gpos_lookups
        gpos_ll.LookupCount = len(gpos_lookups)
        gpos.LookupList = gpos_ll

        gpos_fl = otTables.FeatureList()
        gpos_fl.FeatureRecord = [make_feat_rec("kern", kern_feature_indices)]
        gpos_fl.FeatureCount = 1
        gpos.FeatureList = gpos_fl

        def make_gpos_lang_sys() -> otTables.LangSys:
            ls = otTables.LangSys()
            ls.LookupOrder = None
            ls.ReqFeatureIndex = 0xFFFF
            ls.FeatureIndex = [0]
            ls.FeatureCount = 1
            return ls

        gpos_sl = otTables.ScriptList()
        gpos_sl.ScriptRecord = []
        for stag, langs in [("DFLT", []), ("hani", ["HKG ", "ZHH ", "ZHT ", "ZHS "]), ("latn", [])]:
            sr = otTables.ScriptRecord()
            sr.ScriptTag = stag
            sc = otTables.Script()
            sc.DefaultLangSys = make_gpos_lang_sys()
            sc.LangSysRecord = []
            for ltag in langs:
                lsr = otTables.LangSysRecord()
                lsr.LangSysTag = ltag
                lsr.LangSys = make_gpos_lang_sys()
                sc.LangSysRecord.append(lsr)
            sc.LangSysCount = len(sc.LangSysRecord)
            sr.Script = sc
            gpos_sl.ScriptRecord.append(sr)
        gpos_sl.ScriptCount = len(gpos_sl.ScriptRecord)
        gpos.ScriptList = gpos_sl

        gpos_wrapper.table = gpos
        fb.font["GPOS"] = gpos_wrapper

    print(f"💾 寫入 TTF（共 {len(glyph_order)} 個字形，{compiled_rule_count} 條 GSUB 規則，{len(calt_lookup_indices)} 個分段 Lookup）...")
    fb.save(str(ttf_out))

    print("🗜️  壓縮生成 WOFF2...")
    woff_font = TTFont(str(ttf_out))
    woff_font.flavor = "woff2"
    woff_font.save(str(woff2_out))

    ttf_mb = ttf_out.stat().st_size / (1024 * 1024)
    woff2_mb = woff2_out.stat().st_size / (1024 * 1024)
    print(f"✅ 編譯完成！TTF = {ttf_mb:.2f} MB ({ttf_out}) | WOFF2 = {woff2_mb:.2f} MB ({woff2_out})")


if __name__ == "__main__":
    main()
