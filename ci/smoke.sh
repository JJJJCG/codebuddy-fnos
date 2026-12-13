#!/usr/bin/env bash
set -euo pipefail
node --test ci/download.test.mjs
for file in fpk/cmd/*; do bash -n "$file"; done
for file in fpk/app/server/*.mjs fpk/app/web/*.js; do node --check "$file"; done
for file in fpk/config/* fpk/wizard/* fpk/app/ui/config; do jq -e . "$file" >/dev/null; done
sudo mkdir -p /var/apps/nodejs_v22
sudo ln -s "$(dirname "$(dirname "$(command -v node)")")" /var/apps/nodejs_v22/target
bash ci/commands.sh
bash ci/admin.sh
