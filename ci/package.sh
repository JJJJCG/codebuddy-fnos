#!/usr/bin/env bash
set -euo pipefail
cd "$GITHUB_WORKSPACE/fpk"
for arch in x64 arm64; do
  jq -e --arg arch "$arch" '.arch == $arch and (.packages | length > 0)' "app/server/linux-$arch.json" >/dev/null
done
version=$(sed -n 's/^version=//p' manifest)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if [[ "$GITHUB_REF_TYPE" == tag && "$GITHUB_REF_NAME" != "v$version" ]]; then
  echo "Tag does not match manifest"; exit 1
fi
mkdir -p app/ui/images ../dist
for size in 64 256; do
  rsvg-convert -w "$size" -h "$size" -o "app/ui/images/icon_$size.png" app/web/mark.svg
done
cp app/ui/images/icon_64.png ICON.PNG
cp app/ui/images/icon_256.png ICON_256.PNG
chmod 755 cmd/* app/bin/codebuddy app/bin/cbc
"$RUNNER_TEMP/fnpack" build --nosign
file="codebuddy-fnos-${version}-all.fpk"
mv codebuddy.fpk "../dist/$file"
cd ../dist
test -s "$file"
sha256sum "$file" | tee SHA256SUMS
