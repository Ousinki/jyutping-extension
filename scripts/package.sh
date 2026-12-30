#!/bin/bash
# 打包粵語懸浮詞典 Chrome 擴展
# 用法: ./scripts/package.sh [版本號]
# 例如: ./scripts/package.sh 1.2.0

set -e

# 切換到項目根目錄
cd "$(dirname "$0")/.."

# 從 manifest.json 讀取版本號，或使用命令行參數
if [ -n "$1" ]; then
    VERSION="$1"
else
    VERSION=$(grep '"version"' manifest.json | sed 's/.*"version": *"\([^"]*\)".*/\1/')
fi

OUTPUT="jyutping-extension-v${VERSION}.zip"

echo "📦 正在打包粵語懸浮詞典 v${VERSION}..."

# 先進行代碼檢查與構建
echo "🔨 構建 content.js 與代碼檢查..."
npm run build
npm run lint

# 普通話離線釋義：缺檔時從 data/zho_trans.jsonl.gz 重新生成，然後校驗
if [ ! -f dictionary-zh.json ] || [ ! -f zh-hant-to-hans.json ]; then
    echo "🀄 生成普通話離線釋義（dictionary-zh.json / zh-hant-to-hans.json）..."
    npm run build:zh
fi
# 翡翠歌詞頁的 to-jyutping 讀音詞表：缺檔時從 node_modules/to-jyutping 取出
if [ ! -f vendor/to-jyutping/trie.txt ]; then
    echo "🔤 取出 to-jyutping 詞表（vendor/to-jyutping/trie.txt）..."
    npm run vendor:to-jyutping
fi
# 翡翠歌詞頁的單字讀音統計：缺檔時從 app 詞庫（../app/assets/dict.db.gz）生成
if [ ! -f char-readings.json ]; then
    echo "🔤 生成單字讀音統計（char-readings.json）..."
    npm run build:char-readings
fi
# 全網 Viterbi 分詞的對數詞頻代價表：缺檔時從上游開源語料生成
if [ ! -f word-costs.json ]; then
    echo "📊 生成對數詞頻代價表（word-costs.json）..."
    npm run build:word-costs
fi
echo "🔍 校驗普通話離線釋義..."
node --max-old-space-size=8192 --input-type=module -e '
import { readFileSync, existsSync, statSync } from "node:fs";
const fail = (m) => { console.error("  ❌ " + m); process.exit(1); };
for (const f of ["dictionary-zh.json", "zh-hant-to-hans.json", "zh-translations.js"]) if (!existsSync(f)) fail(f + " 不存在");
let zh, map;
try { zh = JSON.parse(readFileSync("dictionary-zh.json", "utf8")); } catch (e) { fail("dictionary-zh.json 不是合法 JSON：" + e.message); }
try { map = JSON.parse(readFileSync("zh-hant-to-hans.json", "utf8")); } catch (e) { fail("zh-hant-to-hans.json 不是合法 JSON：" + e.message); }
if (!zh || typeof zh !== "object" || Array.isArray(zh)) fail("dictionary-zh.json 應為 id 索引的對象");
const keys = Object.keys(zh);
const bad = keys.filter((k) => !/^[1-9][0-9]*$/.test(k));
if (bad.length) fail("dictionary-zh.json 有非數字 key：" + bad.slice(0, 5).join(", "));
if (typeof map.pairs !== "string" || Array.from(map.pairs).length % 2 !== 0) fail("zh-hant-to-hans.json 的 pairs 格式錯誤");
const dict = JSON.parse(readFileSync("dictionary.json", "utf8"));
const ids = new Set();
for (const v of Object.values(dict)) for (const e of (v && v.entries) || []) if (e && e.id > 0) ids.add(String(e.id));
const covered = keys.filter((k) => ids.has(k)).length;
console.log("  ✅ dictionary-zh.json：" + keys.length + " 個 id（" + statSync("dictionary-zh.json").size + " bytes），覆蓋 dictionary.json Words.hk id " + covered + "/" + ids.size + "（" + (covered / ids.size * 100).toFixed(2) + "%），孤立 id " + (keys.length - covered));
console.log("  ✅ zh-hant-to-hans.json：" + Array.from(map.pairs).length / 2 + " 個繁→簡字對（" + statSync("zh-hant-to-hans.json").size + " bytes）");
'

# 刪除舊的打包文件（如果存在）
rm -f "$OUTPUT"

# 只打包擴展需要的文件
zip -r "$OUTPUT" \
    manifest.json \
    LICENSE \
    DATA_LICENSE.md \
    background.js \
    auth-session.js \
    wordbook-sync.js \
    storage-migration.js \
    wordbook-membership.js \
    wordbook-membership.page.js \
    bookcloth-editions.js \
    edge-tts-client.js \
    otp-input.js \
    otp-input.css \
    oauth-login.js \
    settings-sync.js \
    content.js \
    dictionary.json \
    dictionary-zh.json \
    zh-hant-to-hans.json \
    char-readings.json \
    word-costs.json \
    vendor/jieba/LICENSE \
    vendor/to-jyutping/trie.txt \
    vendor/to-jyutping/LICENSE \
    vendor/to-jyutping/VERSION \
    zh-translations.js \
    popover-dismiss.js \
    wordbook-senses.js \
    html-sanitizer.js \
    options.html \
    options.js \
    whats-new.html \
    whats-new.js \
    whats-new.css \
    install-notice.js \
    context-menus.js \
    lang-preferences.js \
    local-server-permission.js \
    font-catalog.js \
    wordbook.html \
    wordbook.js \
    spelling.html \
    spelling.js \
    jyutping-ime.js \
    marked.min.js \
    theme-init.js \
    popup.css \
    privacy-policy.html \
    privacy-policy.js \
    data-licence.html \
    data-licence.js \
    icon.svg \
    icon_favicon.svg \
    icon16.png \
    icon32.png \
    icon48.png \
    icon128.png \
    icon_action_16.png \
    icon_action_32.png \
    icon_action_48.png \
    icon_action_128.png \
    icon_action_gray_16.png \
    icon_action_gray_32.png \
    icon_action_gray_48.png \
    icon_action_gray_128.png \
    assets/logo-flower-badge.svg \
    assets/bookcloth/ \
    assets/app-icon-ios.png \
    _locales/ \
    locales/ \
    fonts/ \
    audio/ \
    scripts/google-analytics.js \
    -x "*.DS_Store"

# manifest.json 引用、但上面清單沒有列出的檔案（例如新增的 content script、assets/ 圖片）自動補進 zip
MANIFEST_FILES=$(node scripts/manifest-files.mjs)
EXTRA=()
for ref in $MANIFEST_FILES; do
    case "$ref" in *'*'*) continue ;; esac   # 萬用字元由目錄打包涵蓋，打包後再校驗
    if [ -f "$ref" ] && ! unzip -l "$OUTPUT" "$ref" >/dev/null 2>&1; then
        EXTRA+=("$ref")
    fi
done
if [ ${#EXTRA[@]} -gt 0 ]; then
    echo "  ➕ 補入 manifest 引用的檔案：${EXTRA[*]}"
    zip "$OUTPUT" "${EXTRA[@]}" >/dev/null
fi

echo "✅ 打包完成: $OUTPUT ($(du -h "$OUTPUT" | cut -f1))"

# ── 打包後校驗 ──────────────────────────────────────────
echo ""
echo "🔍 正在校驗打包完整性..."

ERRORS=0
ZIP_LIST=$(unzip -l "$OUTPUT" | awk 'NR>3 && /^[[:space:]]*[0-9]/ {print $NF}')

# 1) 校驗 manifest.json 中聲明的所有圖標
echo "  📋 校驗 manifest.json 圖標引用..."
MANIFEST_ICONS=$(grep -oE '"[^"]+\.(png|svg)"' manifest.json | tr -d '"' | sort -u)
for icon in $MANIFEST_ICONS; do
    if ! echo "$ZIP_LIST" | grep -qx "$icon"; then
        echo "  ❌ manifest.json 引用的 $icon 不在 zip 中！"
        ERRORS=$((ERRORS + 1))
    fi
done

# 1b) 校驗 manifest.json 引用的每個檔案（content scripts、web_accessible_resources、背景、頁面…）
echo "  📋 校驗 manifest.json 檔案引用..."
for ref in $(node scripts/manifest-files.mjs); do
    MATCHED=0
    while IFS= read -r entry; do
        # shellcheck disable=SC2053 — 右側刻意不加引號，讓 * 作為萬用字元比對
        if [[ "$entry" == $ref ]]; then MATCHED=1; break; fi
    done <<< "$ZIP_LIST"
    if [ $MATCHED -eq 0 ]; then
        echo "  ❌ manifest.json 引用的 $ref 不在 zip 中！"
        ERRORS=$((ERRORS + 1))
    fi
done

# 2) 校驗 HTML 文件中的 src / href 本地資源引用
echo "  📋 校驗 HTML 資源引用..."
HTML_FILES=$(echo "$ZIP_LIST" | grep '\.html$')
for html in $HTML_FILES; do
    # 提取 src="..." 和 href="..." 中的本地路徑（排除 http/https/# 開頭）
    REFS=$(grep -oE '(src|href)="[^"#]+"' "$html" 2>/dev/null \
        | sed 's/.*="\(.*\)"/\1/' \
        | grep -vE '^(https?://|data:|chrome|mailto:)' \
        | sort -u)
    for ref in $REFS; do
        if ! echo "$ZIP_LIST" | grep -qx "$ref"; then
            echo "  ❌ $html 引用的 $ref 不在 zip 中！"
            ERRORS=$((ERRORS + 1))
        fi
    done
done

# 3) 校驗 _locales 目錄（i18n 必需）
if grep -q '__MSG_' manifest.json; then
    echo "  📋 校驗 i18n 支持..."
    DEFAULT_LOCALE=$(grep '"default_locale"' manifest.json | sed 's/.*: *"\([^"]*\)".*/\1/')
    if [ -n "$DEFAULT_LOCALE" ]; then
        EXPECTED="_locales/${DEFAULT_LOCALE}/messages.json"
        if ! echo "$ZIP_LIST" | grep -qx "$EXPECTED"; then
            echo "  ❌ 預設語言檔 $EXPECTED 不在 zip 中！"
            ERRORS=$((ERRORS + 1))
        fi
    fi
    if echo "$ZIP_LIST" | grep -q '^_locales/yue/'; then
        echo "  ❌ _locales/ 內不可包含非 Chrome 標準地區碼 yue（應放於 locales/yue/）！"
        ERRORS=$((ERRORS + 1))
    fi
    if ! echo "$ZIP_LIST" | grep -qx "locales/yue/messages.json"; then
        echo "  ❌ 粵文語言檔 locales/yue/messages.json 不在 zip 中！"
        ERRORS=$((ERRORS + 1))
    fi
fi

# 4) 校驗 background.js 中動態引用的圖標
echo "  📋 校驗 background.js 圖標引用..."
BG_ICONS=$(grep -oE '"[^"]+\.(png|svg)"' background.js 2>/dev/null | tr -d '"' | sort -u)
for icon in $BG_ICONS; do
    if ! echo "$ZIP_LIST" | grep -qx "$icon"; then
        echo "  ❌ background.js 引用的 $icon 不在 zip 中！"
        ERRORS=$((ERRORS + 1))
    fi
done

# 5) 校驗 JS 文件中的 import 模組引用
echo "  📋 校驗 JS 模組導入引用..."
JS_FILES=$(echo "$ZIP_LIST" | grep '\.js$')
for js in $JS_FILES; do
    IMPORTS=$(grep -E "import[[:space:]]+.*[[:space:]]+from[[:space:]]+['\"](\.[^'\"]+)['\"]" "$js" 2>/dev/null \
        | sed -E "s/.*from[[:space:]]+['\"](\.[^'\"]+)['\"].*/\1/" \
        | sed 's/^\.\///' \
        | sort -u)
    for imp in $IMPORTS; do
        if ! echo "$ZIP_LIST" | grep -qx "$imp"; then
            echo "  ❌ $js 導入的 $imp 不在 zip 中！"
            ERRORS=$((ERRORS + 1))
        fi
    done
done

echo ""
if [ $ERRORS -gt 0 ]; then
    echo "⛔ 發現 $ERRORS 個問題，請修復後重新打包！"
    exit 1
else
    echo "✅ 校驗通過，所有引用的資源均已包含在 zip 中。"
    
    # ── 自動部署到桌面 ──────────────────────────────────────────
    echo ""
    echo "🚀 正在將最新版本部署到桌面測試環境..."
    DESKTOP_DIR="$HOME/Desktop"
    
    # 清理桌面上舊版本的文件夾
    echo "  🧹 清理舊版本測試文件夾..."
    rm -rf "$DESKTOP_DIR"/jyutping-extension-v*
    rm -rf "$DESKTOP_DIR"/jyutping-extension
    
    TARGET_DIR="$DESKTOP_DIR/jyutping-extension-v${VERSION}"
    mkdir -p "$TARGET_DIR"
    
    echo "  📦 解壓 $OUTPUT 到桌面..."
    unzip -q -o "$OUTPUT" -d "$TARGET_DIR"
    
    echo "✅ 桌面測試環境已更新！可以在其他瀏覽器中加載 $TARGET_DIR 進行測試。"
fi
