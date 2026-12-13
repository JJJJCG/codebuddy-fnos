#!/bin/bash
# Run both SSH names as an ordinary user with no sudo access, while the
# application's state.json is deliberately invalid and its directory private.
set -euo pipefail
root=/var/apps/codebuddy
sudo useradd --create-home --shell /bin/bash cbssh
sudo chmod 700 /home/cbssh
if [[ -d "$TRIM_DATA_SHARE_PATHS/codebuddy-offline" ]]; then
  sudo mkdir -p "$root/share/projects"
  sudo cp -a "$TRIM_DATA_SHARE_PATHS/codebuddy-offline" "$root/share/projects/"
  sudo chmod -R a+rX "$root/share/projects/codebuddy-offline"
fi
cd /
sudo -u cbssh -H /bin/bash <<'CHECK'
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
[[ "$(id -un)" == cbssh && "$HOME" == /home/cbssh ]]
[[ ! -r /var/apps/codebuddy/var/state.json ]]
mkdir -p "$HOME/个人项目 with spaces"
cd "$HOME/个人项目 with spaces"
info=$(codebuddy --as-me --fnos-info)
echo "$info"
grep -F '运行账号 cbssh' <<<"$info"
grep -F "配置目录 $HOME/.codebuddy" <<<"$info"
grep -F "工作目录 $PWD" <<<"$info"
[[ ! -e "$HOME/.local/share/codebuddy-fnos" ]]
actual=$(cbc --as-me --version)
echo "$actual"
[[ "$actual" == *2.191.0* ]]
export CODEBUDDY_FNOS_MODE=me
[[ "$(codebuddy --version)" == "$actual" ]]
bin="$HOME/.local/share/codebuddy-fnos/2.191.0-linux-$(/var/apps/nodejs_v22/target/bin/node -p process.arch)/node_modules/.bin"
[[ -O "$bin/codebuddy" && -x "$bin/codebuddy" ]]
# A disposable executable checks forwarding from an unrelated project.
cat > "$bin/check" <<'MOCK'
#!/bin/bash
set -eu
[[ "$(id -un)" == cbssh && "$HOME" == /home/cbssh ]]
[[ "$PWD" == "$HOME/个人项目 with spaces" && "$#" == 2 && "$1" == -p && "$2" == '保留参数 $HOME *' ]]
read -r input
[[ "$input" == 'stdin survives' ]]
echo 'personal forwarding ok'
MOCK
chmod 700 "$bin/check"
mv "$bin/check" "$bin/codebuddy"
printf 'stdin survives\n' | cbc -p '保留参数 $HOME *'
printf 'stdin survives\n' | CODEBUDDY_FNOS_MODE=app codebuddy --as-me -p '保留参数 $HOME *'
CHECK
if sudo /usr/local/bin/codebuddy --as-me --fnos-info; then exit 1; fi
echo 'SSH personal mode passed as an unprivileged account outside the Web workspace.'
