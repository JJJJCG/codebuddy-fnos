#!/usr/bin/env bash
set -euo pipefail
node --test ci/download.test.mjs
for file in fpk/cmd/*; do bash -n "$file"; done
for file in fpk/app/server/*.mjs fpk/app/web/*.js; do node --check "$file"; done
for file in fpk/config/* fpk/wizard/* fpk/app/ui/config; do jq -e . "$file" >/dev/null; done
export TRIM_APPDEST="$GITHUB_WORKSPACE/fpk/app"
export TRIM_PKGVAR="$RUNNER_TEMP/data" TRIM_DATA_SHARE_PATHS="$RUNNER_TEMP/workspace"
mkdir -p "$TRIM_PKGVAR" "$TRIM_DATA_SHARE_PATHS/sample"
mkdir -p "$TRIM_PKGVAR/npm-cache/_logs"
echo '88 error code EAI_AGAIN' > "$TRIM_PKGVAR/npm-cache/_logs/2026-12-01T09_11_55_123Z-debug-0.log"
if [[ $(uname -m) == aarch64 ]]; then
  # Only allow the offline input on this runner. No usable registry or npm is needed at runtime.
  offline="$TRIM_DATA_SHARE_PATHS/codebuddy-offline"
  mkdir -p "$offline"
  jq -r '.packages[].tarball' fpk/app/server/linux-arm64.json | while read -r p; do
    curl -fsSL --retry 3 --max-time 180 "https://registry.npmjs.org$p" -o "$offline/${p##*/}"
  done
  cat > "$RUNNER_TEMP/offline.mjs" <<'JS'
const request = globalThis.fetch
globalThis.fetch = (url, ...opts) => {
  if (new URL(url).hostname !== '127.0.0.1') throw new Error('Offline installation tried to access the network')
  return request(url, ...opts)
}
JS
  export NODE_OPTIONS="--import=$RUNNER_TEMP/offline.mjs"
fi
# This runner is disposable. Reproduce the Node app layout expected by cmd/main.
sudo mkdir -p /var/apps/nodejs_v22
sudo ln -s "$(dirname "$(dirname "$(command -v node)")")" /var/apps/nodejs_v22/target
bash fpk/cmd/install_callback
[[ ! -f "$TRIM_PKGVAR/password.json" ]]
mkdir -p "$TRIM_PKGVAR/home/.codebuddy"
echo keep > "$TRIM_PKGVAR/home/.codebuddy/fixture"
echo legacy > "$TRIM_PKGVAR/password.json"
bash fpk/cmd/upgrade_callback
[[ ! -f "$TRIM_PKGVAR/password.json" && -f "$TRIM_PKGVAR/home/.codebuddy/fixture" ]]
trap 'bash fpk/cmd/main stop; tail -30 "$TRIM_PKGVAR/manager.log"' EXIT
bash fpk/cmd/main start
bash fpk/cmd/main status
sock="$TRIM_APPDEST/app.sock"
base="http://localhost/app/codebuddy"
for i in {1..40}; do
  [[ ! -S "$sock" ]] || break
  sleep 0.25
done
call() {
  curl -fsS --max-time 10 --unix-socket "$sock" -H 'X-Trim-Userid: 1000' \
    -H 'X-Trim-Isadmin: true' -H 'X-Fncb: 1' -H 'Content-Type: application/json' -H 'Origin: http://192.168.1.50:5666' "$@"
}
deny() {
  curl -sS --unix-socket "$sock" -o /dev/null -w '%{response_code}' "$@"
}
[[ $(deny "$base/status") == 403 ]]
# No cookies, no Sec-Fetch-Site. The public LAN address differs from the proxy's Host.
call "$base/" > "$RUNNER_TEMP/panel.html"
grep -q 'panel.js' "$RUNNER_TEMP/panel.html"
grep -q 'id="exportList"' "$RUNNER_TEMP/panel.html"
call "$base/status" | jq -e 'has("running")'
[[ $(deny -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' "$base/login" -d '{}') == 404 ]]
[[ $(deny -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' "$base/action" -d '{}') == 400 ]]
wait_ready() {
  for i in {1..150}; do
    snapshot=$(call "$base/status")
    if jq -e '.busy == ""' <<<"$snapshot" >/dev/null; then
      jq '{version, node, arch, running, error}' <<<"$snapshot"
      jq -e '.running and .error == ""' <<<"$snapshot" >/dev/null
      return
    fi
    sleep 2
  done
  exit 1
}
wait_ready
call "$base/status" | jq -e '(.archives|length>0) and (.events|any(.message | contains("EAI_AGAIN"))) and (.events|any(.message | contains("清单安装")))'
call "$base/action" -d '{"action":"source","source":"mirror"}'
call "$base/status" | jq -e '.source=="mirror"'
call "$base/action" -d '{"action":"source","source":"official"}'
call "$base/status" | jq -e '.source=="official"'
call "$base/ide/" > "$RUNNER_TEMP/ide.html"
grep -q '/app/codebuddy/ide/assets/' "$RUNNER_TEMP/ide.html"
call "$base/ide/api/v1/status" -H 'X-CodeBuddy-Request: 1' | jq -e 'type=="object"'
call "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$TRIM_DATA_SHARE_PATHS/sample\"}"
wait_ready
call "$base/status" | jq -e '.directory|endswith("/sample")'
ln -s "$TRIM_PKGVAR" "$TRIM_DATA_SHARE_PATHS/outside"
call "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$TRIM_DATA_SHARE_PATHS/outside\"}"
sleep 1
call "$base/status" | jq -e '.running and (.error != "") and (.directory|endswith("/sample"))'
# Every administrator can use the shared gateway without a second sign-in.
[[ $(deny -H 'X-Trim-Userid: 1001' -H 'X-Trim-Isadmin: true' -H 'Sec-Fetch-Site: same-origin' "$base/status") == 200 ]]
for path in / /status /ide/ /ide/api/v1/status /action; do
  [[ $(deny -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: false' "$base$path") == 403 ]]
  [[ $(deny -H 'X-Trim-Isadmin: true' "$base$path") == 403 ]]
done
[[ $(deny -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' -H 'Sec-Fetch-Site: cross-site' "$base/status") == 403 ]]
bash fpk/cmd/main stop
if bash fpk/cmd/main status; then exit 1; fi
[[ ! -S "$sock" ]]
bash ci/commands.sh
unset NODE_OPTIONS
bash ci/admin.sh
