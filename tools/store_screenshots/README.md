# Store screenshots (Chrome Web Store / Edge Add-ons)

Reproducible store visuals for the extension, built to match the iOS App Store set in
`app/tools/store_screenshots/`: the same grounds, ink, folio and bookcloth card, laid out
landscape around a drawn browser window.

Everything inside the browser window is a real capture of this repository's extension.
Only the frame, the copy and the cloth are drawn.

## What it makes

| Output | Size | Notes |
|---|---|---|
| `out/<locale>/01-hover.png` … `05-wordbook.png` | 1280×800 | `zh-Hant`, `zh-Hans`, `en` (15 files) |
| `out/promo/promo_small.png` | 440×280 | one global tile |
| `out/promo/promo_marquee.png` | 1400×560 | one global tile |
| `out/overview/<locale>.png`, `promo.png` | — | contact sheets for review, not for upload |

All store files are 24-bit RGB PNG without alpha; `compose.py` checks size and colour type
and fails otherwise. `raw/`, `out/` and `.build/` are gitignored.

## Run

```sh
pip install playwright                      # once; Chromium comes from Playwright's cache
python3 tools/store_screenshots/capture.py  # real captures -> raw/<locale>/*.png (+ .json)
python3 tools/store_screenshots/compose.py  # slides, promo tiles, overview sheets -> out/
```

For the website heroes (`web/scripts/sync-store-slides.mjs`), `compose.py --web` writes a
variant to `out/web/`: every slide on the white paper ground, so each lifts off the site's
rose-stone hero as a white card, at 2560×1600 (the raw captures are already 2x, so this is
real detail). Those files are not for the stores, and the store files are not touched.

Useful flags: `--locales en`, `--only 03-paragraph` (both scripts), `--promo-only`
(`compose.py`). Set `CHROME_BIN` to use a specific Chromium; `capture.py` needs a full
build (extensions do not load in the headless shell), `compose.py` works with either.

Slide 5 pairs the browser wordbook with the real iPhone capture from the app pipeline, so
`../app/tools/store_screenshots/raw/iphone-69/<locale>/05-wordbook.png` must exist (run
that pipeline's `capture.py` first).

## How the captures are made

- **Reading pages** (`fixtures/`) are our own text and public-domain Tang poems, served
  from `127.0.0.1`. No third-party site appears in a screenshot.
- **01 hover**: the pointer moves onto 得閒 in `essay.html` and the real popup opens.
- **02 ruby**: the background worker sends the page the same `toggleRuby` message that
  the ⌘⇧X / Ctrl+Shift+X command sends.
- **03 paragraph**: the pointer rests on a paragraph of `diary.html` and Shift is pressed.
  This is a **live Bing translation request**, so the wording can change between runs and
  the capture needs a network connection.
- **04 spelling / 05 wordbook**: the 16 words of the iOS wordbook slide are saved through
  the popup (hover, press S), then filed into the same folders with the same ages. The quiz
  draws a random question; the script reloads until it gets one with a short definition.
- **Signed-in state for 05**: no account is used. After the words are saved the script
  writes a placeholder session and an idle sync status (with a far-future `retryAt`, so
  background sync stays parked) into `chrome.storage.local`, and maps the Supabase host to
  `0.0.0.0` for the whole run, so nothing can be sent.

## Editing

- Copy, cloth edition, motif and ground per slide: `storyboard.toml`.
- Layout and type: `slide.html`, `promo.html` (open a generated file from `.build/` in a
  browser to tune by hand).
- Cloth and paper painters: `cloth.js`, the same port as the app tool. Colours are read
  from `bookcloth-editions.js` at compose time, so the palette cannot drift.
- Capture viewport is 800×500 at 2x (800×605 for the spelling page, so its answer buttons
  fit); the browser window on the slide is 800 px wide, so text is shown at its real size.
