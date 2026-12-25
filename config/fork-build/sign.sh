#!/bin/bash
# 本機簽章。鑰匙圈有簽章憑證就用它（和打包時簽內層元件用的是同一張），沒有才用 ad-hoc。
# 用法: sign.sh <Orca.app>
set -euo pipefail
APP=$1
REPO=$(cd "$(dirname "$0")/../.." && pwd)
found=$(security find-identity -v -p codesigning)
ID=-
# 順序和 config/electron-builder.config.cjs 挑憑證的順序相同
for kind in 'Developer ID Application' 'Apple Distribution' 'Apple Development'; do
  hash=$(awk -v k="\"$kind:" 'index($0,k){print $2; exit}' <<<"$found")
  if [ -n "$hash" ]; then ID=$hash; break; fi
done
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cp "$REPO/resources/build/entitlements.mac.plist" "$TMP/e.plist"
/usr/libexec/PlistBuddy -c 'Add :com.apple.security.cs.disable-library-validation bool true' "$TMP/e.plist"
sign() { codesign --force --sign "$ID" --timestamp=none "$@"; }
for f in "$APP"/Contents/Frameworks/*.framework; do
  while IFS= read -r -d '' bin; do sign "$bin"; done < <(find "$f/Versions/A" -type f \( -name '*.dylib' -o -path '*/Helpers/*' -o -path '*/Resources/ShipIt' \) -print0)
  sign "$f"
done
for h in "$APP"/Contents/Frameworks/*.app; do sign --options runtime --entitlements "$TMP/e.plist" "$h"; done
sign --options runtime --entitlements "$TMP/e.plist" "$APP"
codesign --verify --deep --strict "$APP"
echo '簽章通過'
# terminal host（Orca Agents.app）要符合主程式的 designated requirement，否則會退回由主程式直接啟動
requirement=$(codesign -d -r- "$APP" 2>/dev/null | sed -n 's/^#\{0,1\} *designated => //p')
if codesign --verify --strict -R "=$requirement" "$APP/Contents/Helpers/Orca Agents.app" 2>/dev/null; then
  echo 'terminal host 符合主程式的簽章要求'
else
  echo '警告：terminal host 不符合主程式的簽章要求（沒有簽章憑證時會這樣），終端機會改由主程式直接啟動'
fi
