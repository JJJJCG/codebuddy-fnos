#!/usr/bin/env bash
set -euo pipefail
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
mkdir -p -m 700 "$personal"
cp -a "$TRIM_PKGVAR/versions" "$personal/"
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
  curl --max-time 10 -sS --unix-socket "$socket" -H "X-Trim-Userid: $uid" \
    -H 'X-Trim-Isadmin: true' -H 'X-Fncb: 1' -H 'Content-Type: application/json' "$@"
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
ready codebuddy
open_terminal
old="$session"
if sudo /usr/local/bin/codebuddy --bind-admin; then echo 'Accepted root'; exit 1; fi
codebuddy --bind-admin
ready "$name"
api "$base/status" | jq -e --argjson uid "$uid" '.identity.admin and .identity.uid==$uid'
api "$base/ide/api/v1/status" -H 'X-CodeBuddy-Request: 1' | jq -e 'type=="object"'
cbc --fnos-info | grep -F "运行账号 $name"
if sudo -u codebuddy -- /usr/local/bin/cbc --fnos-info; then echo 'Shared command stayed enabled'; exit 1; fi
codebuddy --fnos-info | grep -F "配置目录 $HOME/.codebuddy"
codebuddy --version
for path in / /status /ide/ /terminal /pty /action; do
  [[ $(api "$base$path" -H "X-Trim-Userid: $((uid+1))" -o /dev/null -w '%{response_code}') == 403 ]]
done
[[ $(api "$base/pty" -H 'X-Trim-Isadmin: false' -d '{"action":"open"}' -o /dev/null -w '%{response_code}') == 403 ]]
[[ $(api "$base/pty" -d "{\"action\":\"poll\",\"id\":\"$old\",\"input\":\"\"}" -o /dev/null -w '%{response_code}') == 400 ]]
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
api "$base/pty" -d "{\"action\":\"close\",\"id\":\"$session\"}" | jq -e '.done'
if [[ $(uname -m) == x86_64 ]]; then
  node ci/browser.mjs
fi
run_app stop
start_app
[[ $(api "$base/status" -o /dev/null -w '%{response_code}') == 503 ]]
mkdir -p "$HOME/Admin project"
cbc --bind-admin "$HOME/Admin project"
ready "$name"
codebuddy --fnos-info | grep -F "工作目录 $HOME/Admin project"
codebuddy --unbind-admin
ready codebuddy
codebuddy --fnos-info | grep -F "运行账号 codebuddy"
echo 'Gateway, PTY, SSH, owner restart and unbinding passed.'
