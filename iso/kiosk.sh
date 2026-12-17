#!/usr/bin/env bash
set -euo pipefail
export AUIN_KIOSK=1
if curl -fsS http://127.0.0.1:7272/ >/dev/null; then
  exit 0
fi
if command -v ollama >/dev/null && ! curl -fsS http://127.0.0.1:11434/api/version >/dev/null; then
  mkdir -p "$HOME/.auin"
  ollama serve >"$HOME/.auin/ollama.log" 2>&1 &
fi
node /opt/auin/auin.mjs &
app=$!
relay=
if ! grep -qE '(^| )boot=live( |$)' /proc/cmdline; then
  mkdir -p "$HOME/.auin"
  node /opt/auin/relay-worker.mjs >"$HOME/.auin/relay.log" 2>&1 &
  relay=$!
fi
cleanup() {
  kill "$app" 2>/dev/null || true
  if [[ -n "$relay" ]]; then kill "$relay" 2>/dev/null || true; fi
}
trap cleanup EXIT
for attempt in {1..30}; do
  if curl -fsS http://127.0.0.1:7272/ >/dev/null; then
    mkdir -p "$HOME/.auin/kiosk-profile"
    firefox-esr --no-remote --profile "$HOME/.auin/kiosk-profile" --kiosk http://127.0.0.1:7272/
    exit 0
  fi
  sleep 1
done
printf '%s\n' 'AUIN could not start.' >&2
exit 1
