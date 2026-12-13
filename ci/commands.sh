#!/usr/bin/env bash
# Simulate the fnOS package account, usr-local-linker and app data on a disposable runner.
set -euo pipefail
root=/var/apps/codebuddy
for file in fpk/app/bin/* fpk/app/server/ssh.sh; do bash -n "$file"; done
jq -e '.["usr-local-linker"].bin == ["bin/codebuddy","bin/cbc"]' fpk/config/resource
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin codebuddy
sudo install -d "$root/target/bin" "$root/target/server" "$root/var/home" "$root/projects"
sudo install -m 755 fpk/app/bin/{codebuddy,cbc} "$root/target/bin/"
sudo install -m 644 fpk/app/server/ssh.{mjs,sh} "$root/target/server/"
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

sudo chown -R codebuddy:codebuddy "$root/var" "$root/projects"
sudo chmod 700 "$root/var"
if sudo /usr/local/bin/cbc --version; then exit 1; fi
