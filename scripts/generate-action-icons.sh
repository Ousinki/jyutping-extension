#!/bin/bash
# 由 assets/logo-flower-badge.svg（紫荊實心徽章）生成工具列 action 圖標
#   icon_action_{16,32,48,128}.png       — 開啟（ON）：深紅花瓣 + 白色描邊
#   icon_action_gray_{16,32,48,128}.png  — 關閉（OFF）：灰色花瓣 + 白色描邊（暗色工具列仍清晰）
#
# 16/32px 使用「小尺寸」變體：去掉柔光濾鏡、放大花形並加粗描邊，避免小圖標發糊；
# 48/128px 保留原 SVG 的柔光。
#
# 依賴：Google Chrome（headless 渲染 SVG）、ImageMagick（magick，縮放）
# 用法：sh scripts/generate-action-icons.sh

set -e
cd "$(dirname "$0")/.."

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
if [ ! -x "$CHROME" ]; then echo "❌ 找不到 Chrome：$CHROME（可用 CHROME=... 指定）"; exit 1; fi
command -v magick >/dev/null || { echo "❌ 需要 ImageMagick（brew install imagemagick）"; exit 1; }

SRC=assets/logo-flower-badge.svg
# 從原 SVG 取出花瓣路徑，確保與品牌圖形一致
PETAL=$(grep -oE '<path d="[^"]+"' "$SRC" | head -1 | sed -E 's/<path d="([^"]+)"/\1/')
[ -n "$PETAL" ] || { echo "❌ 無法從 $SRC 讀取花瓣路徑"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
RENDER=1024

# $1=名稱 $2=花瓣色 $3=柔光色 $4=柔光不透明度 $5=縮放 $6=描邊寬 $7=是否使用柔光(1/0)
make_svg() {
  local filter_attr=""
  [ "$7" = "1" ] && filter_attr='filter="url(#glow)"'
  cat > "$WORK/$1.svg" <<EOF
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="$RENDER" height="$RENDER">
  <defs>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="6" flood-color="#000000" flood-opacity="0.25" />
      <feDropShadow dx="0" dy="0" stdDeviation="8" flood-color="$3" flood-opacity="$4" />
    </filter>
    <path id="petal" d="$PETAL" />
    <g id="flower">
      <use href="#petal" transform="rotate(0 450 300)"/>
      <use href="#petal" transform="rotate(72 450 300)"/>
      <use href="#petal" transform="rotate(144 450 300)"/>
      <use href="#petal" transform="rotate(216 450 300)"/>
      <use href="#petal" transform="rotate(288 450 300)"/>
    </g>
  </defs>
  <g transform="translate(256, 256) scale($5) translate(-450, -300)" $filter_attr>
    <use href="#flower" fill="$2" stroke="#FFFFFF" stroke-width="$6" stroke-linejoin="round" stroke-linecap="round" />
  </g>
</svg>
EOF
  cat > "$WORK/$1.html" <<EOF
<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block}</style></head>
<body>$(cat "$WORK/$1.svg")</body></html>
EOF
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --default-background-color=00000000 --window-size=$RENDER,$RENDER \
    --screenshot="$WORK/$1.png" "file://$WORK/$1.html" >/dev/null 2>&1
  [ -s "$WORK/$1.png" ] || { echo "❌ Chrome 渲染 $1 失敗"; exit 1; }
}

#        名稱        花瓣色    柔光色    透明度 縮放  描邊 柔光
make_svg on-large   "#EA283B" "#EA283B" 0.85  1.24  20   1
make_svg on-small   "#E0182C" "#EA283B" 0     1.32  14   0
make_svg off-large  "#8E8E93" "#000000" 0.35  1.24  20   1
make_svg off-small  "#7C7C82" "#000000" 0     1.32  14   0

resize() { # $1=來源 $2=尺寸 $3=輸出
  magick "$WORK/$1.png" -filter Lanczos -define filter:blur=0.9 -resize "$2x$2" \
    -define png:color-type=6 -strip "$3"
}

for size in 16 32; do
  resize on-small  $size "icon_action_${size}.png"
  resize off-small $size "icon_action_gray_${size}.png"
done
for size in 48 128; do
  resize on-large  $size "icon_action_${size}.png"
  resize off-large $size "icon_action_gray_${size}.png"
done

echo "✅ 已生成：icon_action_{16,32,48,128}.png / icon_action_gray_{16,32,48,128}.png"
