#!/bin/bash
# 用「官方正式版 tag + 本 fork 的 commit」編出 Orca.app（macOS Apple Silicon）。
# 用法: bash config/fork-build/build.sh [tag]
set -euo pipefail
TAG=${1:-v1.4.322}
COMMIT=877deb870
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(git -C "$HERE" rev-parse --show-toplevel)
WORK=${ORCA_FORK_WORK:-$REPO-build}
CACHE=$WORK-cache
APP=$WORK/dist/mac-arm64/Orca.app

for tool in node corepack git cargo codesign python3; do
  command -v "$tool" >/dev/null || [ -x "$HOME/.cargo/bin/$tool" ] || { echo "缺少 $tool"; exit 1; }
done
[ "$(node -p 'process.versions.node.split(".")[0]')" = 24 ] || { echo '需要 Node 24'; exit 1; }

mkdir -p "$CACHE/bin"
corepack enable --install-directory "$CACHE/bin" pnpm
export PATH="$CACHE/bin:$HOME/.cargo/bin:$PATH"

git -C "$REPO" remote get-url upstream >/dev/null 2>&1 || git -C "$REPO" remote add upstream https://github.com/stablyai/orca.git
git -C "$REPO" fetch upstream tag "$TAG" --no-tags
if [ -e "$WORK/.git" ]; then
  git -C "$WORK" checkout -B "build-$TAG" "$TAG"
else
  git -C "$REPO" worktree add -B "build-$TAG" "$WORK" "$TAG"
fi
# 有這個 tag 專用的 patch 就用它（cherry-pick 在這個版本會衝突），否則 cherry-pick
PATCH=$HERE/patches/$TAG.patch
if [ -f "$PATCH" ]; then
  apply=(am "$PATCH") abort=(am --abort)
else
  apply=(cherry-pick "$COMMIT") abort=(cherry-pick --abort)
fi
if ! git -C "$WORK" "${apply[@]}"; then
  git -C "$WORK" "${abort[@]}"
  echo "我們的改動套不上 ${TAG}，停止。不要硬解衝突。"
  exit 1
fi

cd "$WORK"
# build:cli 會自己建 /usr/local/bin/orca-dev，指向這個編譯資料夾；只移除指向這裡的那一個
cleanup() {
  if [ "$(readlink /usr/local/bin/orca-dev 2>/dev/null)" = "$WORK/config/scripts/development/launch/orca-dev.mjs" ]; then
    rm -f /usr/local/bin/orca-dev
  fi
  if [ -n "${MOUNT:-}" ]; then hdiutil detach -quiet "$MOUNT" || true; fi
}
trap cleanup EXIT
export CSC_IDENTITY_AUTO_DISCOVERY=false
ORCA_LOCAL_BUILD_VERSION=$(node -p 'require("./package.json").version')
export ORCA_LOCAL_BUILD_VERSION
rm -rf dist
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm run build:desktop:bun-aot
export ORCA_BUNDLED_BUN_AOT_RUNTIME="$WORK/out/desktop-bun-aot/orca-runtime"
export ORCA_REQUIRE_BUNDLED_BUN_AOT_RUNTIME=1
pnpm run build:mac --dir --arm64

# orcad-template 單一台 Mac 編不出來，取自同版本的官方版
OFFICIAL=${ORCA_OFFICIAL_APP:-}
if [ -z "$OFFICIAL" ]; then
  DMG="$CACHE/orca-$TAG.dmg"
  if [ ! -f "$DMG" ]; then
    curl -fL -o "$DMG.part" "https://github.com/stablyai/orca/releases/download/$TAG/orca-macos-arm64.dmg"
    mv "$DMG.part" "$DMG"
  fi
  MOUNT=$(mktemp -d)
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$MOUNT" "$DMG"
  OFFICIAL=$MOUNT/Orca.app
  codesign --verify --deep --strict "$OFFICIAL"
fi
python3 "$HERE/bundle-orcad-template.py" "$APP" "$OFFICIAL"
bash "$HERE/sign.sh" "$APP"
echo "完成：$APP"
