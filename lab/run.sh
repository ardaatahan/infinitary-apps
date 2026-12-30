#!/bin/bash
# Drives a released Mac build through each case in turn, each with a fresh data folder.
set -uo pipefail
version="$1"; driver="$2"; sum="$3"
lab="$HOME/lab"; mkdir -p "$lab/evidence" "$HOME/.local/bin"
here="$(cd "$(dirname "$0")" && pwd)"
# No model service, update feed or push relay is reached from the lab.
for host in openrouter.ai claude.com api.anthropic.com claude.ai console.anthropic.com platform.claude.com api.openai.com chatgpt.com auth.openai.com api.x.ai accounts.x.ai statsig.anthropic.com; do echo "0.0.0.0 $host"; done | sudo tee -a /etc/hosts >/dev/null
curl -sSfL --retry 4 -o "$lab/app.dmg" "https://github.com/infinitary-labs/infinitary-apps/releases/download/v$version/Infinitary-$version-mac-universal.dmg"
echo "$sum  $lab/app.dmg" | shasum -a 256 -c - || exit 1
hdiutil attach -nobrowse -quiet -mountpoint "$lab/mount" "$lab/app.dmg" && cp -R "$lab/mount/Infinitary.app" "$lab/" && hdiutil detach -quiet "$lab/mount"
mkdir -p "$lab/tools" && cd "$lab/tools" && echo '{"private":true}' > package.json
npm install --no-audit --no-fund --ignore-scripts playwright-core@1.62.1 @anthropic-ai/claude-agent-sdk-darwin-arm64@0.3.234 2>&1 | tail -1
echo "macOS $(sw_vers -productVersion) $(uname -m)"
export APP_EXE="$lab/Infinitary.app/Contents/MacOS/Infinitary" VERSION="$version" CLAUDE_DIR="$HOME/.local/bin" CLAUDE_REAL="$lab/tools/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude" PLAYWRIGHT="file://$lab/tools/node_modules/playwright-core/index.mjs" LAB_DATA="$HOME/Library/Application Support/infinitary"
for case in "pi none 3" "pi answers 3" "pi silent 4" "claude none 3" "claude silent 4"; do
  read -r runtime second watch <<< "$case"
  pkill -f "$lab/Infinitary.app" ; sleep 2
  rm -rf "$LAB_DATA" "$HOME"/.claude-infinitary-* "$HOME/.infinitary-claude-stub"
  mkdir -p "$LAB_DATA" && chmod 700 "$LAB_DATA"
  echo "::group::$runtime, second computer $second"
  RUNTIME="$runtime" SECOND="$second" WATCH_MIN="$watch" PRESS_STOP="" EVIDENCE="$lab/evidence/$runtime-$second" node "$here/$driver"
  echo "::endgroup::$runtime $second ended $?"
done
