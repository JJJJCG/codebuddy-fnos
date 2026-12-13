#!/bin/bash
# Called as the package user or the bound administrator. exec retains pipes, the controlling terminal
# and the CLI's exit status. Never evaluate shell text from state.json.
set -euo pipefail
umask 077
if [[ "$EUID" == 0 || ( "$(id -un)" != codebuddy && "${CB_OWNER_UID:-}" != "$EUID" ) ]]; then
  echo '运行账号不匹配。' >&2
  exit 1
fi
node=/var/apps/nodejs_v22/target/bin/node
if [[ ! -x "$node" ]]; then echo '请先在飞牛应用中心安装 Node.js 22。' >&2; exit 1; fi
start=$1
shift
mapfile -d '' -t result < <("$node" /var/apps/codebuddy/target/server/ssh.mjs "$start")
if [[ "${#result[@]}" != 3 ]]; then exit 1; fi
version=${result[0]}
bin=${result[1]}
directory=${result[2]}
export PATH="$bin:$PATH"
cd -P -- "$directory"
if [[ "${1:-}" == --fnos-info ]]; then
  printf 'CodeBuddy %s\nNode.js %s\n运行账号 %s\n工作目录 %s\n配置目录 %s\n' \
    "$version" "$("$node" --version)" "$USER" "$PWD" "$HOME/.codebuddy"
  exit 0
fi
if [[ "$start" != "$PWD" && -t 2 ]]; then printf '使用管理页的工作目录 %s\n' "$PWD" >&2; fi
exec "$bin/codebuddy" "$@"
