#!/usr/bin/env python3
"""Compose Chrome Web Store / Edge Add-ons visuals from raw captures.

    python3 tools/store_screenshots/compose.py                  # everything
    python3 tools/store_screenshots/compose.py --locales en --only 03-paragraph
    python3 tools/store_screenshots/compose.py --promo-only

Reads storyboard.toml and raw/<locale>/<shot>.png (+ .json) written by capture.py, and the
bookcloth palette straight from bookcloth-editions.js. Slide 5 also needs the iPhone
wordbook capture from the app pipeline (../app/tools/store_screenshots/raw/iphone-69/).

Output (all 24-bit RGB PNG, no alpha; the script checks size and colour type):
    out/<locale>/<NN-slide>.png          1280x800
    out/promo/promo_small.png            440x280
    out/promo/promo_marquee.png          1400x560
    out/overview/<locale>.png, promo.png contact sheets for review
    out/web/<locale>/<NN-slide>.png      2560x1600, all on the paper ground; only with --web

Only the Python standard library is used. Chromium is found in $CHROME_BIN, Playwright's
cache, or an installed Chrome / Edge / Chromium.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import struct
import subprocess
import sys
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXT = HERE.parent.parent
APP_RAW = EXT.parent / "app/tools/store_screenshots/raw/iphone-69"
LOCALES = ["zh-Hant", "zh-Hans", "en"]
HTML_LANG = {"zh-Hant": "zh-Hant-HK", "zh-Hans": "zh-Hans", "en": "en"}
APP_LOCALE = {"zh-Hant": "zh-Hant", "zh-Hans": "zh-Hans", "en": "en-US"}
SLIDE = (1280, 800)
PETAL_ALPHA, GLOW_ALPHA = round(0x3D / 255, 4), round(0x24 / 255, 4)


def rgb(hex6: str) -> list[int]:
    v = int(hex6.lstrip("#"), 16)
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255]


def load_editions() -> dict[str, dict]:
    """The light tone of every edition, from the extension's own palette module."""
    src = (EXT / "bookcloth-editions.js").read_text(encoding="utf-8")
    ivory = rgb(re.search(r"IVORY = '(#[0-9A-Fa-f]{6})'", src).group(1))
    out = {}
    for m in re.finditer(r"id: '(\w+)',.*?light: tone\(([^)]*)\).*?hub: \{ x: ([-\d.]+), y: ([-\d.]+) \}, turn: ([-\d.]+), mirrored: (\w+)", src, re.S):
        ident, args = m.group(1), [a.strip() for a in m.group(2).split(",")]
        edge, mid, deep, petal, glow = (rgb(a.strip("'")) for a in args[:5])
        if "lightCloth" in src[m.end():m.end() + 80]:
            continue  # linen is the one pale cloth; it is not used for store visuals
        out[ident] = {
            "edge": edge + [1], "mid": mid + [1], "deep": deep + [1],
            "petal": petal + [PETAL_ALPHA], "glow": glow + [GLOW_ALPHA],
            "hub": [float(m.group(3)), float(m.group(4))], "turn": float(m.group(5)), "mirrored": m.group(6) == "true",
            "speck": ivory, "grainDark": deep, "grainDarkAlpha": 0.22,
        }
    if not out:
        sys.exit("Could not read any edition from bookcloth-editions.js")
    return out


def find_chromium() -> str:
    home = Path.home()
    candidates = [os.environ.get("CHROME_BIN", "")]
    for cache in (home / "Library/Caches/ms-playwright", home / ".cache/ms-playwright"):
        candidates += sorted(glob.glob(str(cache / "chromium_headless_shell-*/*/chrome-headless-shell")), reverse=True)
    candidates += [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ]
    for c in candidates:
        if c and Path(c).is_file() and os.access(c, os.X_OK):
            return c
    sys.exit("No Chromium found. Set CHROME_BIN, install Chrome, or run `npx playwright install chromium`.")


def png_info(path: Path) -> tuple[int, int, int, int]:
    """(width, height, bit depth, colour type). Colour type 2 = RGB, 6 = RGBA."""
    head = path.read_bytes()[:26]
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        sys.exit(f"{path} is not a PNG")
    return struct.unpack(">IIBB", head[16:26])


def render(chromium: str, html: Path, out: Path, size: tuple[int, int], store_asset: bool = True, scale: int = 1) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.unlink(missing_ok=True)
    cmd = [
        chromium, "--headless", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
        f"--force-device-scale-factor={scale}", "--allow-file-access-from-files",
        f"--window-size={size[0]},{size[1]}", "--virtual-time-budget=5000",
        f"--screenshot={out}", html.as_uri(),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if not out.exists():
        sys.exit(f"Chromium failed to render {html.name}:\n{result.stderr[-2000:]}")
    w, h, depth, colour = png_info(out)
    if (w, h) != (size[0] * scale, size[1] * scale):
        sys.exit(f"{out} is {w}x{h}, expected {size[0] * scale}x{size[1] * scale}")
    if store_asset and (depth, colour) != (8, 2):
        sys.exit(f"{out} is not 24-bit RGB (bit depth {depth}, colour type {colour})")


def page(template: str, config: dict) -> str:
    return (template.replace("__CLOTH_JS__", (HERE / "cloth.js").as_uri())
            .replace("/*__CONFIG__*/null", json.dumps(config, ensure_ascii=False)))


def overview(chromium: str, name: str, images: list[tuple[Path, int, int]], columns: int) -> Path:
    cells = "".join(
        f'<figure><img src="{p.as_uri()}" width="{w}" height="{h}"><figcaption>{p.parent.name}/{p.name}</figcaption></figure>'
        for p, w, h in images)
    cw = max(w for _, w, _ in images)
    width = columns * cw + (columns + 1) * 28
    rows = -(-len(images) // columns)
    height = rows * (max(h for _, _, h in images) + 40) + 56
    html = HERE / ".build" / "overview" / f"{name}.html"
    html.parent.mkdir(parents=True, exist_ok=True)
    html.write_text(f"""<!doctype html><meta charset=utf-8><style>
      body{{margin:0;padding:28px;background:#2a2526;display:grid;grid-template-columns:repeat({columns},{cw}px);gap:12px 28px}}
      figure{{margin:0}} img{{display:block;border-radius:4px}}
      figcaption{{font:12px/2.2 -apple-system,sans-serif;color:#cdbfbd;letter-spacing:.04em}}</style>{cells}""", encoding="utf-8")
    out = HERE / "out" / "overview" / f"{name}.png"
    render(chromium, html, out, (width, height), store_asset=False)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--locales", default=",".join(LOCALES), help="comma-separated")
    parser.add_argument("--only", default="", help="comma-separated slide ids")
    parser.add_argument("--promo-only", action="store_true")
    parser.add_argument("--web", action="store_true",
                        help="website variant: every slide on the paper ground at 2560x1600, written to "
                             "out/web/ (the store files in out/<locale>/ are not touched)")
    args = parser.parse_args()

    board = tomllib.loads((HERE / "storyboard.toml").read_text(encoding="utf-8"))
    slides, editions = board["slide"], load_editions()
    chromium = find_chromium()
    slide_tpl = (HERE / "slide.html").read_text(encoding="utf-8")
    promo_tpl = (HERE / "promo.html").read_text(encoding="utf-8")
    mark = (EXT / "assets/logo-flower-badge.svg").as_uri()
    locales = [l.strip() for l in args.locales.split(",") if l.strip()]
    only = {s.strip() for s in args.only.split(",") if s.strip()}
    build, missing = HERE / ".build", []
    scale = 2 if args.web else 1
    out_root = HERE / "out" / "web" if args.web else HERE / "out"
    if args.web:
        build = build / "web"

    for locale in ([] if args.promo_only else locales):
        made = []
        for index, slide in enumerate(slides, 1):
            out = out_root / locale / f"{slide['id']}.png"
            if only and slide["id"] not in only:
                if out.exists():
                    made.append(out)
                continue
            if slide["edition"] not in editions:
                sys.exit(f"Slide {slide['id']}: unknown bookcloth edition {slide['edition']!r}")
            shot = HERE / "raw" / locale / f"{slide.get('shot', slide['id'])}.png"
            if not shot.exists():
                missing.append(str(shot.relative_to(HERE)))
                continue
            meta = json.loads(shot.with_suffix(".json").read_text(encoding="utf-8"))
            w, h, _, _ = png_info(shot)
            phone = None
            if slide.get("phone"):
                phone_path = APP_RAW / APP_LOCALE[locale] / f"{slide['phone']}.png"
                if not phone_path.exists():
                    missing.append(str(phone_path))
                    continue
                phone = phone_path.as_uri()
            copy = slide["copy"][locale]
            config = {
                "lang": HTML_LANG[locale], "ground": "paper" if args.web else slide.get("ground", "stone"),
                "edition": editions[slide["edition"]], "motif": slide.get("motif", "bauhinia"),
                "index": index, "total": len(slides),
                "headline": copy["headline"], "sub": copy["sub"],
                "series": board["series"][locale], "mark": mark,
                "shot": shot.as_uri(), "aspect": h / w, "title": meta.get("title", ""), "phone": phone,
            }
            html = build / locale / f"{slide['id']}.html"
            html.parent.mkdir(parents=True, exist_ok=True)
            html.write_text(page(slide_tpl, config), encoding="utf-8")
            render(chromium, html, out, SLIDE, scale=scale)
            made.append(out)
            print(f"  {out.relative_to(HERE)}")
        if made and not args.web:
            sheet = overview(chromium, locale, [(p, 640, 400) for p in made], 3)
            print(f"  {sheet.relative_to(HERE)}")

    if not only and not args.web:
        promo = board["promo"]
        shot = HERE / "raw" / "zh-Hant" / f"{promo['shot']}.png"
        if not shot.exists():
            missing.append(str(shot.relative_to(HERE)))
        else:
            meta = json.loads(shot.with_suffix(".json").read_text(encoding="utf-8"))
            # Crop from just above the article's eyebrow line (fixtures/reader.css: body padding
            # 34px), so the eyebrow and title show in full, down past the popup.
            top = 12
            base = {
                "edition": editions[promo["edition"]], "title": promo["title"], "latin": promo["latin"],
                "tagline": promo["tagline"], "taglineLatin": promo["tagline_latin"], "shot": shot.as_uri(),
                "viewport": [meta["viewport"]["width"], meta["viewport"]["height"]],
                "crop": [52, top, 696, min(464, meta["viewport"]["height"] - top - 8)],
            }
            tiles = []
            for kind, size in (("small", (440, 280)), ("marquee", (1400, 560))):
                html = build / "promo" / f"promo_{kind}.html"
                html.parent.mkdir(parents=True, exist_ok=True)
                html.write_text(page(promo_tpl, {**base, "kind": kind, "size": list(size)}), encoding="utf-8")
                out = HERE / "out" / "promo" / f"promo_{kind}.png"
                render(chromium, html, out, size)
                tiles.append((out, *size))
                print(f"  {out.relative_to(HERE)}")
            overview(chromium, "promo", [(tiles[1][0], 1400, 560), (tiles[0][0], 440, 280)], 1)

    if missing:
        print("\nMissing captures (run capture.py; slide 5 also needs the app pipeline's iPhone capture):")
        for m in missing:
            print(f"  {m}")
        sys.exit(1)


if __name__ == "__main__":
    main()
