#!/usr/bin/env python3
"""Capture real Chrome Web Store screenshots from the unpacked extension.

Loads this repository's extension in Chromium (Playwright), drives the real UI and writes
raw/<locale>/<shot>.png at 2x. Nothing is mocked up: words are saved through the hover
popup (hover + S), the quiz is the real spelling page, and translation is a live request.

    python3 tools/store_screenshots/capture.py                 # all three locales
    python3 tools/store_screenshots/capture.py --locales en --only 01-hover

Slide 5 shows a signed-in wordbook. No account is used: after the words are saved the
script writes a placeholder session and an "idle, backing off" sync status into
chrome.storage.local, and the Supabase host is unresolvable for the whole run, so no
request can leave the browser.

Needs `pip install playwright`. Chromium comes from $CHROME_BIN or Playwright's cache
(the full build, not the headless shell: extensions need it).
"""
from __future__ import annotations

import argparse
import asyncio
import functools
import glob
import http.server
import json
import os
import shutil
import sys
import threading
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
EXT = HERE.parent.parent
RAW = HERE / "raw"
VIEW = {"width": 800, "height": 500}
SCALE = 2
SUPABASE_HOST = "gbgwypgyucttshxobyau.supabase.co"

# locale -> (extension UI language, browser locale)
LOCALES = {"zh-Hant": ("zh-HK", "zh-HK"), "zh-Hans": ("zh-CN", "zh-CN"), "en": ("en", "en-US")}

# The same 16 words, folders and ages as the iOS wordbook slide
# (app/integration_test/store_screenshots_test.dart), so the two volumes show one wordbook.
WORDS = [
    ("得閒", 0, "日常"), ("傾偈", 0, "日常"), ("飲茶", 1, "出街"), ("絲襪奶茶", 1, "飲食"),
    ("好彩", 2, "日常"), ("鍾意", 2, "日常"), ("執笠", 3, "俚語"), ("黐線", 3, "俚語"),
    ("行山", 4, "出街"), ("放工", 5, "出街"), ("茶餐廳", 5, "飲食"), ("巴閉", 6, "俚語"),
    ("醒目", 9, "日常"), ("孤寒", 12, "俚語"), ("論盡", 15, "俚語"), ("唔該", 20, "日常"),
]
FOLDER_NAMES = {
    "zh-Hant": {},
    "zh-Hans": {"飲食": "饮食", "俚語": "俚语"},
    "en": {"日常": "Daily", "飲食": "Food", "俚語": "Slang", "出街": "Out & About"},
}
SHOTS = ["01-hover", "02-ruby", "03-paragraph", "04-spelling", "05-wordbook"]


def find_chromium() -> str:
    env = os.environ.get("CHROME_BIN")
    if env:
        return env
    hits = sorted(glob.glob(str(Path.home() / "Library/Caches/ms-playwright/chromium-*/chrome-mac*/*.app/Contents/MacOS/*")))
    hits += sorted(glob.glob(str(Path.home() / ".cache/ms-playwright/chromium-*/chrome-linux*/chrome")))
    if not hits:
        sys.exit("No Chromium found. Set CHROME_BIN or run `playwright install chromium`.")
    return hits[-1]


def serve_fixtures() -> int:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(HERE / "fixtures"))
    handler.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]


async def storage(sw, area: str, values: dict) -> None:
    await sw.evaluate("([a, v]) => new Promise(r => chrome.storage[a].set(v, r))", [area, values])


async def wordbook_chars(sw) -> list[str]:
    return await sw.evaluate(
        "new Promise(r => chrome.storage.local.get('wordbook', v => r((v.wordbook || []).map(w => w.character))))")


async def hover_text(page, selector: str, dx: float = 0.5):
    """Move the pointer onto the text of `selector` the way a person would; returns its box."""
    box = await page.locator(selector).evaluate(
        "e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }")
    x, y = box[0] + min(box[2] * dx, 14 if dx < 0.5 else box[2] * dx), box[1] + box[3] / 2
    await page.mouse.move(x + 260, y - 60)
    await page.wait_for_timeout(300)
    await page.mouse.move(x, y, steps=8)
    return box


async def seed_words(ctx, sw, base: str, locale: str) -> None:
    """Save every word through the real popup: hover it, press S."""
    page = await ctx.new_page()
    html = "<!doctype html><meta charset=utf-8><title>seed</title><body style='font:17px/1.55 serif;margin:10px 40px'>" + "".join(
        f"<div id='w{i}'>{w}</div>" for i, (w, _, _) in enumerate(WORDS))
    (HERE / "fixtures" / "_seed.html").write_text(html, encoding="utf-8")
    await page.goto(f"{base}/_seed.html")
    await page.wait_for_timeout(1500)
    for i, (word, _, _) in enumerate(WORDS):
        for _ in range(3):
            await hover_text(page, f"#w{i}", 0.1)
            await page.wait_for_timeout(1100)
            await page.keyboard.press("s")
            await page.wait_for_timeout(450)
            if word in await wordbook_chars(sw):
                break
        else:
            print(f"    warning: {word} was not saved (saved so far: {await wordbook_chars(sw)})")
    await page.mouse.move(780, 6)
    names = FOLDER_NAMES[locale]
    await sw.evaluate("""async ([words, names]) => {
      const get = k => new Promise(r => chrome.storage.local.get(k, r));
      const set = v => new Promise(r => chrome.storage.local.set(v, r));
      const { wordbook = [] } = await get(['wordbook']);
      const day = 864e5, now = Date.now();
      const folders = [{ id: 'default', name: '生詞本', nameI18nKey: 'folderDefault', color: 'default', createdAt: 0, isDefault: true }];
      const ids = {};
      for (const [, , folder] of words) if (!ids[folder]) {
        ids[folder] = 'f_' + Object.keys(ids).length;
        folders.push({ id: ids[folder], name: names[folder] || folder, color: 'default', createdAt: now - 30 * day });
      }
      const order = new Map(words.map(([w, age, folder], i) => [w, { age, folder, i }]));
      for (const w of wordbook) {
        const m = order.get(w.character); if (!m) continue;
        w.folderId = ids[m.folder]; w.timestamp = now - m.age * day - m.i * 6e5; w.sourceUrl = ''; w.sourceTitle = '';
      }
      wordbook.sort((a, b) => b.timestamp - a.timestamp);
      await set({ wordbook, wordbook_folders: folders, wordbook_default_folder_id: 'default' });
    }""", [WORDS, names])
    await page.close()


async def sign_in_placeholder(sw) -> None:
    """Signed-in, synced state without an account. retryAt keeps background sync parked."""
    now = int(time.time())
    user = {"id": "00000000-0000-4000-8000-000000000001", "email": "reader@example.com", "user_metadata": {}}
    await storage(sw, "local", {
        "supabase_auth_session": json.dumps({"access_token": "screenshot-placeholder", "refresh_token": "screenshot-placeholder",
                                             "expires_at": now + 10 * 365 * 86400, "expires_in": 3600}),
        "supabase_user": json.dumps(user),
        "jyut_auth_user": json.dumps({"id": user["id"], "email": user["email"], "name": "reader", "avatar": "", "provider": "supabase"}),
        "wordbook_sync_status": {"state": "idle", "lastSyncAt": now * 1000, "lastError": None, "pending": 0, "rejected": [],
                                 "failures": 0, "retryAt": (now + 10 * 365 * 86400) * 1000},
    })


async def shot(page, locale: str, name: str, meta: dict | None = None) -> None:
    out = RAW / locale / f"{name}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    await page.screenshot(path=str(out))
    info = {"title": await page.title(), "viewport": page.viewport_size, **(meta or {})}
    out.with_suffix(".json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"    raw/{locale}/{name}.png")


async def capture_locale(p, locale: str, only: set[str], base: str, chromium: str) -> None:
    ui, browser_locale = LOCALES[locale]
    profile = HERE / ".profile" / locale
    shutil.rmtree(profile, ignore_errors=True)
    ctx = await p.chromium.launch_persistent_context(
        str(profile), headless=False, executable_path=chromium,
        args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}",
              f"--host-resolver-rules=MAP {SUPABASE_HOST} 0.0.0.0", "--hide-scrollbars"],
        viewport=VIEW, device_scale_factor=SCALE, locale=browser_locale, color_scheme="light")
    try:
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")
        ext_id = sw.url.split("/")[2]
        await asyncio.sleep(2)
        await storage(sw, "local", {"uiLang": ui, "extensionLang": ui})
        await storage(sw, "sync", {"uiTheme": "light"})
        for page in ctx.pages[1:]:
            await page.close()  # the onboarding tab the extension opens on install

        want = lambda s: not only or s in only

        if want("01-hover"):
            page = await ctx.new_page()
            await page.goto(f"{base}/essay.html")
            await page.wait_for_timeout(1500)
            box = await hover_text(page, "#target", 0.3)
            await page.wait_for_timeout(1800)
            await shot(page, locale, "01-hover", {"word": box})
            await page.close()

        if want("02-ruby"):
            page = await ctx.new_page()
            await page.goto(f"{base}/poems.html")
            await page.wait_for_timeout(1500)
            await sw.evaluate("""async (url) => {
              const [tab] = await chrome.tabs.query({ url });
              await chrome.tabs.sendMessage(tab.id, { action: 'toggleRuby' });  // what ⌘⇧X does
            }""", f"{base}/poems.html")
            await page.wait_for_timeout(3500)  # annotations in, toast gone
            await page.mouse.move(790, 494)
            await shot(page, locale, "02-ruby")
            await page.close()

        if want("03-paragraph"):
            page = await ctx.new_page()
            await page.goto(f"{base}/diary.html")
            await page.wait_for_timeout(1500)
            await page.mouse.move(300, 480)
            box = await page.locator("#target").bounding_box()
            await page.mouse.move(box["x"] + 200, box["y"] + box["height"] / 2, steps=6)
            await page.wait_for_timeout(600)
            before = await page.evaluate("document.body.innerText")
            await page.keyboard.press("Shift")
            for _ in range(60):  # wait for the result, not just the "translating" placeholder
                await page.wait_for_timeout(500)
                text = await page.evaluate("document.body.innerText")
                if len(text) > len(before) + 12 and "Bing" not in text:
                    break
            else:
                print("    warning: no paragraph translation appeared (network?)")
            await page.wait_for_timeout(1200)
            await page.mouse.move(790, 494)
            await page.wait_for_timeout(400)
            await shot(page, locale, "03-paragraph")
            await page.close()

        if want("04-spelling") or want("05-wordbook"):
            await seed_words(ctx, sw, base, locale)
            saved = await wordbook_chars(sw)
            print(f"    saved {len(saved)}/{len(WORDS)} words through the popup")

        if want("04-spelling"):
            # The quiz draws a random question; reload until it is one with a short definition.
            page = await ctx.new_page()
            await page.set_viewport_size({"width": VIEW["width"], "height": 605})  # room for the answer buttons
            for _ in range(40):
                await page.goto(f"chrome-extension://{ext_id}/spelling.html")
                await page.wait_for_timeout(1500)
                n = await page.evaluate("(document.querySelector('.sq-definition')?.innerText.length ?? 999) + (document.querySelector('.sq-sentence') ? 0 : 999)")
                if n < 60:
                    break
            await page.mouse.move(5, 300)
            await shot(page, locale, "04-spelling")
            await page.close()

        if want("05-wordbook"):
            await sign_in_placeholder(sw)
            page = await ctx.new_page()
            await page.goto(f"chrome-extension://{ext_id}/wordbook.html")
            await page.wait_for_timeout(2500)
            await page.locator(".folder-tab-item", has_text=FOLDER_NAMES[locale].get("日常", "日常")).first.click()
            await page.wait_for_timeout(600)
            status = await sw.evaluate("new Promise(r => chrome.storage.local.get('wordbook_sync_status', v => r(v.wordbook_sync_status.state)))")
            if status != "idle":
                print(f"    warning: sync status is {status!r}, expected 'idle'")
            await page.mouse.move(5, 300)
            await shot(page, locale, "05-wordbook")
            await page.close()
    finally:
        await ctx.close()


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--locales", default=",".join(LOCALES))
    parser.add_argument("--only", default="", help="comma-separated shot names: " + ", ".join(SHOTS))
    args = parser.parse_args()
    only = {s.strip() for s in args.only.split(",") if s.strip()}
    base = f"http://127.0.0.1:{serve_fixtures()}"
    chromium = find_chromium()
    async with async_playwright() as p:
        for locale in [l.strip() for l in args.locales.split(",") if l.strip()]:
            if locale not in LOCALES:
                sys.exit(f"Unknown locale {locale!r}; use one of {', '.join(LOCALES)}")
            print(f"  {locale}")
            await capture_locale(p, locale, only, base, chromium)
    shutil.rmtree(HERE / ".profile", ignore_errors=True)


if __name__ == "__main__":
    asyncio.run(main())
