#!/usr/bin/env bash
set -euo pipefail
for file in fpk/cmd/*; do bash -n "$file"; done
for file in fpk/app/server/*.mjs fpk/app/web/*.js; do node --check "$file"; done
for file in fpk/config/* fpk/wizard/* fpk/app/ui/config; do jq -e . "$file" >/dev/null; done
export TRIM_APPDEST="$GITHUB_WORKSPACE/fpk/app"
export TRIM_PKGVAR="$RUNNER_TEMP/data" TRIM_DATA_SHARE_PATHS="$RUNNER_TEMP/workspace"
mkdir -p "$TRIM_PKGVAR" "$TRIM_DATA_SHARE_PATHS/sample"
export wizard_cb_password="$(openssl rand -hex 18)"
echo "::add-mask::$wizard_cb_password"
# This runner is disposable. Reproduce the Node app layout expected by cmd/main.
sudo mkdir -p /var/apps/nodejs_v22
sudo ln -s "$(dirname "$(dirname "$(command -v node)")")" /var/apps/nodejs_v22/target
bash fpk/cmd/install_callback
trap 'bash fpk/cmd/main stop; tail -30 "$TRIM_PKGVAR/manager.log"' EXIT
bash fpk/cmd/main start
bash fpk/cmd/main status
sock="$TRIM_APPDEST/app.sock"
base="http://localhost/app/codebuddy"
jar="$RUNNER_TEMP/cookies"
for i in {1..40}; do
  [[ ! -S "$sock" ]] || break
  sleep 0.25
done
call() {
  curl -fsS --max-time 10 --unix-socket "$sock" -b "$jar" -c "$jar" -H 'X-Trim-Userid: 1000' \
    -H 'X-Trim-Isadmin: true' -H 'X-Fncb: 1' -H 'Content-Type: application/json' -H 'Sec-Fetch-Site: same-origin' "$@"
}
deny() {
  curl -sS --unix-socket "$sock" -o /dev/null -w '%{response_code}' "$@"
}
[[ $(deny "$base/status") == 403 ]]
[[ $(deny -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' "$base/status") == 401 ]]
call "$base/" | grep -q 'panel.js'
call "$base/login" -d "{\"password\":\"$wizard_cb_password\"}" | jq -e .ok
unset wizard_cb_password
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
call "$base/ide/" | grep -q '/app/codebuddy/ide/assets/'
call "$base/ide/api/v1/status" -H 'X-CodeBuddy-Request: 1' | jq -e 'type=="object"'
call "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$TRIM_DATA_SHARE_PATHS/sample\"}"
wait_ready
call "$base/status" | jq -e '.directory|endswith("/sample")'
ln -s "$TRIM_PKGVAR" "$TRIM_DATA_SHARE_PATHS/outside"
call "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$TRIM_DATA_SHARE_PATHS/outside\"}"
sleep 1
call "$base/status" | jq -e '.running and (.error != "") and (.directory|endswith("/sample"))'
[[ $(deny -b "$jar" -H 'X-Trim-Userid: 1001' -H 'X-Trim-Isadmin: true' "$base/status") == 401 ]]
[[ $(deny -b "$jar" -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: false' "$base/status") == 403 ]]
[[ $(deny -b "$jar" -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' -H 'Sec-Fetch-Site: cross-site' "$base/status") == 403 ]]
call "$base/action" -d '{"action":"logout"}'
[[ $(deny -b "$jar" -H 'X-Trim-Userid: 1000' -H 'X-Trim-Isadmin: true' "$base/ide/api/v1/status") == 401 ]]
bash fpk/cmd/main stop
if bash fpk/cmd/main status; then exit 1; fi
[[ ! -S "$sock" ]]
