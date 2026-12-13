#!/usr/bin/env bash
set -euo pipefail
prefix="$RUNNER_TEMP/fncb-web"
npm install --prefix "$prefix" --ignore-scripts --no-fund --no-audit @xterm/xterm@5.5.0 @xterm/addon-fit@0.10.0
web="$GITHUB_WORKSPACE/fpk/app/web"
src="$prefix/node_modules/@xterm"
cp "$src/xterm/lib/xterm.js" "$src/xterm/css/xterm.css" "$src/addon-fit/lib/addon-fit.js" "$web/"
cp "$src/xterm/LICENSE" "$web/LICENSE-xterm"
cp "$src/addon-fit/LICENSE" "$web/LICENSE-addon-fit"
