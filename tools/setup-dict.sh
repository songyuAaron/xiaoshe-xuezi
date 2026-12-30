#!/bin/sh
# 安装新华字典中文词条数据（pwxcoo/chinese-xinhua，GitHub 上标注 MIT）。
# 全量下载约 53 MB，写入 server/data/xinhua-dict/（gitignore）；不提交大文件。
# 运行：sh tools/setup-dict.sh（已存在且校验通过会跳过；FORCE=1 重新下载）。
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DEST=${XIAOSHE_XINHUA_DIR:-"$ROOT/server/data/xinhua-dict"}
WORD_URL="https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/word.json"
CI_URL="https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/ci.json"
WORD_SHA="8ae3453eacc5b0f3fdfba47eac8bb686cd73914d278e8b851ae6ef81082f80e7"
CI_SHA="739e086d61dc9b95cd1df92095720e6391f952a41c476d3281ef95ebed869a09"

sha256_of() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}'; fi
}

need() {
  file=$1; url=$2; expected=$3
  if [ "${FORCE:-0}" != "1" ] && [ -f "$file" ] && [ "$(sha256_of "$file")" = "$expected" ]; then
    echo "✓ 已有 $(basename "$file")（校验通过，跳过）"
    return 0
  fi
  mkdir -p "$DEST"
  tmp="$file.tmp.$$"
  echo "↓ 下载 $(basename "$file") ← $url"
  if ! curl -fL --retry 3 --connect-timeout 20 --max-time 300 -o "$tmp" "$url"; then
    rm -f "$tmp"; echo "✗ 下载失败；请检查网络后重试或手动把 $(basename "$file") 放到 $DEST/。" >&2; exit 1
  fi
  got=$(sha256_of "$tmp")
  if [ "$got" != "$expected" ]; then
    mv "$tmp" "$file"
    echo "⚠ 下载的 $(basename "$file") 校验值与固定版本不同（$got）。可能是上游更新；请人工核对后再用。" >&2
    echo "  若确认可用，可 FORCE=1 sh tools/setup-dict.sh 重新下载，或自行更新 tools/setup-dict.sh 的校验值。" >&2
    exit 2
  fi
  mv "$tmp" "$file"
  echo "✓ $(basename "$file") 已安装（$(wc -c < "$file" | tr -d ' ') bytes）"
}

need "$DEST/word.json" "$WORD_URL" "$WORD_SHA"
need "$DEST/ci.json" "$CI_URL" "$CI_SHA"
echo "新华字典数据就绪：$DEST  （来源 pwxcoo/chinese-xinhua，许可见 docs/LEXICON.md；运行时由 server/xinhua.mjs 读取，重启仍可用）"
