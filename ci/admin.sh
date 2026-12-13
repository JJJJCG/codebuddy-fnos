#!/usr/bin/env bash
set -euo pipefail
trap 'echo "Failed at ${BASH_SOURCE[0]}:$LINENO" >&2' ERR
root=/var/apps/codebuddy
dest="$root/target"
personal="$HOME/.local/share/codebuddy-fnos"
socket="$dest/app.sock"
base="http://localhost/app/codebuddy"
uid=$(id -u)
name=$(id -un)
sudo cp fpk/app/server/*.{mjs,json} "$dest/server/"
sudo cp -R fpk/app/web "$dest/"
sudo cp fpk/cmd/main "$root/main"
sudo chown codebuddy:codebuddy "$dest"
sudo cp fpk/cmd/{install_callback,upgrade_callback,uninstall_init,uninstall_callback} "$root/"
share="$root/shares/codebuddy/projects"
sudo install -d -o codebuddy -g codebuddy "$root/shares/codebuddy" "$share"
run_hook() {
  sudo -u codebuddy -- /usr/bin/env -i PATH=/usr/bin:/bin TRIM_APPDEST="$dest" TRIM_PKGVAR="$root/var" \
    TRIM_APPNAME=codebuddy TRIM_APP_STATUS="$2" TRIM_DATA_SHARE_PATHS="$share" \
    wizard_cb_projects="${3:-}" /bin/bash "$root/$1"
}
run_hook install_callback INSTALL
sudo -u codebuddy -- mkdir -p "$root/var/versions/old" "$root/var/npm-cache"
sudo -u codebuddy -- touch "$root/var/password.json" "$root/var/home/login" "$share/old-project"
run_hook upgrade_callback UPGRADE
sudo test ! -e "$root/var/versions"
sudo test ! -e "$root/var/password.json"
sudo test -f "$root/var/home/login"
[[ -f "$share/old-project" ]]
run_app() {
  sudo -u codebuddy -- /usr/bin/env -i TRIM_APPDEST="$dest" TRIM_PKGVAR="$root/var" \
    TRIM_DATA_SHARE_PATHS="$root/projects" TRIM_USERNAME=codebuddy \
    /bin/bash "$root/main" "$1"
}
finish() {
  run_app stop || true
  sudo tail -n 20 "$root/var/manager.log" || true
  tail -n 20 "$personal/manager.log" || true
}
trap finish EXIT
start_app() {
  run_app start
  sudo chgrp "$(id -gn)" "$socket"
}
api() {
  curl --max-time 10 -sS --unix-socket "$socket" -H "X-Trim-Userid: ${as_uid-$uid}" \
    -H "X-Trim-Isadmin: ${is_admin-true}" -H "X-Fncb: ${fncb-1}" -H 'Content-Type: application/json' "$@"
}
ready() {
  for i in {1..90}; do
    snapshot=$(api "$base/status")
    if jq -e --arg user "$1" '.identity.name==$user and .running and .busy==""' <<<"$snapshot" >/dev/null; then
      jq '.identity' <<<"$snapshot"
      return
    fi
    sleep 1
  done
  jq '{identity,error,running,busy}' <<<"$snapshot"
  exit 1
}
open_terminal() {
  local result
  result=$(api "$base/pty" -d '{"action":"open","cols":105,"rows":32}')
  if ! session=$(jq -er '.id' <<<"$result"); then echo "$result"; exit 1; fi
}
start_app
api "$base/status" | jq -e '.setup and (has("version")|not)'
api "$base/" | grep -q 'id="setup"'
[[ $(api "$base/pty" -d '{"action":"open"}' -o /dev/null -w '%{response_code}') == 403 ]]
[[ $(api "$base/action" -d '{"action":"start"}' -o /dev/null -w '%{response_code}') == 403 ]]
[[ $(api "$base/ide/" -o /dev/null -w '%{response_code}') == 403 ]]
sudo test ! -e "$root/var/versions"
if sudo /usr/local/bin/codebuddy --bind-admin; then echo 'Accepted root'; exit 1; fi
codebuddy --bind-admin
if codebuddy --version; then echo 'SSH should wait for gateway approval'; exit 1; fi
[[ $(is_admin=false api "$base/status" -o /dev/null -w '%{response_code}') == 403 ]]
if codebuddy --version; then exit 1; fi
project="$HOME/CodeBuddy"
mkdir -p "$project/sample" "$personal/npm-cache/_logs"
echo '88 error code EAI_AGAIN' > "$personal/npm-cache/_logs/2026-12-01T09_11_55_123Z-debug-0.log"
if [[ $(uname -m) == aarch64 ]]; then
  offline="$project/codebuddy-offline"
  mkdir -p "$offline"
  jq -r '.packages[].tarball' fpk/app/server/linux-arm64.json | while read -r p; do
    curl -fsSL --retry 3 --max-time 180 "https://registry.npmjs.org$p" -o "$offline/${p##*/}"
  done
fi
ready "$name"
api "$base/status" | jq -e '(.archives|length>0) and (.events|any(.message | contains("EAI_AGAIN")))'
api "$base/action" -d '{"action":"source","source":"mirror"}' | jq -e '.ok'
api "$base/status" | jq -e '.source=="mirror"'
api "$base/action" -d '{"action":"source","source":"official"}' | jq -e '.ok'
api "$base/ide/" > "$RUNNER_TEMP/ide.html"
grep -q '/app/codebuddy/ide/assets/' "$RUNNER_TEMP/ide.html"
api "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$project/sample\"}" | jq -e '.ok'
ready "$name"
api "$base/status" | jq -e '.directory|endswith("/sample")'
ln -s "$personal" "$project/outside"
api "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$project/outside\"}" | jq -e '.ok'
sleep 1
api "$base/status" | jq -e '.running and (.error != "") and (.directory|endswith("/sample"))'
api "$base/action" -d "{\"action\":\"directory\",\"directory\":\"$project\"}" | jq -e '.ok'
ready "$name"
[[ $(api "$base/status" -H 'Sec-Fetch-Site: cross-site' -o /dev/null -w '%{response_code}') == 403 ]]
[[ $(fncb='' api "$base/action" -d '{}' -o /dev/null -w '%{response_code}') == 400 ]]
[[ $(as_uid='' api "$base/status" -o /dev/null -w '%{response_code}') == 403 ]]
api "$base/status" -H 'Origin: http://192.168.1.50:5666' | jq -e '.running'
(cd "$project/sample" && cbc --fnos-info | grep -F "工作目录 $project/sample")
api "$base/status" | jq -e --argjson uid "$uid" '.identity.admin and .identity.uid==$uid'
api "$base/ide/api/v1/status" -H 'X-CodeBuddy-Request: 1' | jq -e 'type=="object"'
cbc --fnos-info | grep -F "运行账号 $name"
if sudo -u codebuddy -- /usr/local/bin/cbc --fnos-info; then echo 'Shared command stayed enabled'; exit 1; fi
codebuddy --fnos-info | grep -F "配置目录 $HOME/.codebuddy"
codebuddy --version
for path in / /status /ide/ /terminal /pty /action; do
  [[ $(as_uid=$((uid+1)) api "$base$path" -o /dev/null -w '%{response_code}') == 403 ]]
done
[[ $(is_admin=false api "$base/pty" -d '{"action":"open"}' -o /dev/null -w '%{response_code}') == 403 ]]

worker=$(sudo jq -er '.socket' "$root/var/administrator.json")
[[ $(curl -sS --unix-socket "$worker" -H "X-Trim-Userid: $uid" -H 'X-Trim-Isadmin: true' "$base/status" -o /dev/null -w '%{response_code}') == 403 ]]
open_terminal
poll() {
  local payload response
  payload=$(jq -nc --arg id "$session" --arg input "$1" '{id:$id,action:"poll",input:$input,cols:105,rows:32}')
  response=$(api "$base/pty" -d "$payload")
  if ! jq -e '.output|type=="string"' <<<"$response" >/dev/null; then echo "$response"; exit 1; fi
  jq -j '.output' <<<"$response" >> "$RUNNER_TEMP/pty.raw"
  # Bash toggles bracketed paste around each command. Reassemble chunks before stripping CSI.
  sed -E $'s/\033\\[[0-9;?]*[ -/]*[@-~]//g' "$RUNNER_TEMP/pty.raw" | tr -d '\r' > "$RUNNER_TEMP/terminal.txt"
}
for i in {1..50}; do
  poll ''
  if grep -Fq '$ ' "$RUNNER_TEMP/terminal.txt"; then break; fi
  sleep 0.1
done
poll $'whoami\rpwd\r'
for i in {1..50}; do
  poll ''
  if grep -Fxq "$HOME/CodeBuddy" "$RUNNER_TEMP/terminal.txt"; then break; fi
  sleep 0.1
done
cat "$RUNNER_TEMP/terminal.txt"
grep -Fx "$name" "$RUNNER_TEMP/terminal.txt"
grep -Fx "$HOME/CodeBuddy" "$RUNNER_TEMP/terminal.txt"
closed=$(api "$base/pty" -d "{\"action\":\"close\",\"id\":\"$session\"}")
if ! jq -e '.done' <<<"$closed"; then echo "$closed"; exit 1; fi
if [[ $(uname -m) == x86_64 ]]; then
  node ci/browser.mjs
fi
open_terminal
old=$session
run_app stop
start_app
[[ $(api "$base/status" -o /dev/null -w '%{response_code}') == 503 ]]
mkdir -p "$HOME/Admin project"
cbc --bind-admin "$HOME/Admin project"
ready "$name"
codebuddy --fnos-info | grep -F "工作目录 $HOME/Admin project"
[[ $(api "$base/pty" -d "{\"action\":\"poll\",\"id\":\"$old\",\"input\":\"\"}" -o /dev/null -w '%{response_code}') == 400 ]]
codebuddy --unbind-admin
api "$base/status" | jq -e '.setup'
if codebuddy --version; then exit 1; fi
sudo test ! -e "$root/var/versions"
codebuddy --bind-admin
ready "$name"
echo 'Administrator-only gateway, PTY, SSH, restart and unbinding passed.'
source ci/uninstall.sh
