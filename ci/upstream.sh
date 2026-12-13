#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"
export HOME="$RUNNER_TEMP/demo-home" DISABLE_AUTOUPDATER=1
mkdir -p "$HOME" demo
npm install --prefix demo --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/ @tencent-ai/codebuddy-code@2.191.0
cli="$RUNNER_TEMP/demo/node_modules/.bin/codebuddy"
"$cli" --version
export CODEBUDDY_GATEWAY_PASSWORD="$(openssl rand -hex 24)"
echo "::add-mask::$CODEBUDDY_GATEWAY_PASSWORD"
base=/app/codebuddy/ide
origin=http://127.0.0.1:29438
"$cli" --serve --auth password --host 127.0.0.1 --port 29438 --base-path "$base" >cli.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..60}; do
  if curl -fsS "$origin$base/" -o index.html 2>/dev/null; then break; fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
if [[ ! -s index.html ]]; then tail -40 cli.log; exit 1; fi
for path in "$base/" "$base/api/v1/instances" "$base/api/v1/jobs" "$base/api/openapi.json" "$base/api/v1/status" /; do
  for mode in guest bearer; do
    args=()
    if [[ $mode == bearer ]]; then args=(-H "Authorization: Bearer $CODEBUDDY_GATEWAY_PASSWORD"); fi
    curl -sS "$origin$path" "${args[@]}" -H 'X-CodeBuddy-Request: 1' -w "$mode $path %{response_code} %{size_download} %{content_type}\n" -o /dev/null
  done
done
grep -Eo '(href|src)="[^"]+"' index.html | head -12 || true
