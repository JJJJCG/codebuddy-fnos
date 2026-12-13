#!/usr/bin/env bash
# Simulate the fnOS package account, usr-local-linker and app data on a disposable runner.
set -euo pipefail
root=/var/apps/codebuddy
project="$root/projects/测试 project"
version=$(jq -er '.version' "$TRIM_PKGVAR/state.json")
for file in fpk/app/bin/* fpk/app/server/ssh.sh; do bash -n "$file"; done
jq -e '.["usr-local-linker"].bin == ["bin/codebuddy","bin/cbc"]' fpk/config/resource
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin codebuddy
sudo install -d "$root/target/bin" "$root/target/server" "$root/var/home" "$project/sub dir"
sudo install -m 755 fpk/app/bin/{codebuddy,cbc} "$root/target/bin/"
sudo install -m 644 fpk/app/server/ssh.{mjs,sh} "$root/target/server/"
sudo install -m 644 fpk/app/server/{personal,release,diagnostics,bootstrap}.mjs fpk/app/server/linux-*.json "$root/target/server/"
bash fpk/cmd/install_init
sudo ln -s /unrelated/cbc /usr/local/bin/cbc
if bash fpk/cmd/upgrade_init; then echo 'Undetected name collision'; exit 1; fi
[[ $(readlink /usr/local/bin/cbc) == /unrelated/cbc ]]
sudo unlink /usr/local/bin/cbc
for name in codebuddy cbc; do
  sudo ln -s "$root/target/bin/$name" "/usr/local/bin/$name"
done
bash fpk/cmd/upgrade_init
export PATH="/usr/local/bin:/usr/bin:/bin"
[[ $(command -v codebuddy) == /usr/local/bin/codebuddy ]]
[[ $(command -v cbc) == /usr/local/bin/cbc ]]
if codebuddy --version; then echo 'Missing state should not launch'; exit 1; fi
sudo cp -a "$TRIM_PKGVAR/versions" "$root/var/"
set_version() {
  jq -n --arg directory "$project" --arg version "$1" '{directory:$directory,version:$version}' |
    sudo tee "$root/var/state.json" >/dev/null
}
set_version "$version"
sudo chown -R codebuddy:codebuddy "$root/var" "$root/projects"
sudo chmod 700 "$root/var"
# Exercise both public names against the real CLI installed by the manager.
codebuddy --version | grep -F "$version"
cbc --version | grep -F "$version"
codebuddy --fnos-info | grep -F "工作目录 $project"
(
  cd "$project/sub dir"
  cbc --fnos-info | grep -F "工作目录 $project/sub dir"
)
# Switch to a tiny fixture to check tty-independent forwarding without model calls.
mock="$root/var/versions/9.8.7/node_modules/.bin"
sudo mkdir -p "$mock"
sudo tee "$mock/codebuddy" >/dev/null <<'SH'
#!/bin/bash
set -eu
[[ $(id -un) == codebuddy && "$HOME" == /var/apps/codebuddy/var/home ]]
[[ "$DISABLE_AUTOUPDATER" == 1 && -z "${CODEBUDDY_GATEWAY_PASSWORD:-}" ]]
[[ $(command -v node) == /var/apps/nodejs_v22/target/bin/node ]]
[[ "$#" == 2 && "$1" == -p && "$2" == '保持 空格 $HOME *' ]]
read -r line
[[ "$line" == 'input for stdin' ]]
echo 'forwarding ok'
exit 37
SH
sudo chmod 755 "$mock/codebuddy"
set_version 9.8.7
set +e
printf 'input for stdin\n' | CODEBUDDY_GATEWAY_PASSWORD=fixture cbc -p '保持 空格 $HOME *'
rc=$?
set -e
[[ "$rc" == 37 ]]
set_version '../../unexpected'
if codebuddy --version; then echo 'Malformed version should not launch'; exit 1; fi
echo 'Both SSH names passed version, account, cwd, argument, stdin and exit-code checks.'
bash ci/personal.sh
