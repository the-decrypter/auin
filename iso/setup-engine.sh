#!/usr/bin/env bash
set -euo pipefail
if ! command -v ollama >/dev/null; then
  printf '%s\n' 'Download and install the official Ollama engine? [y/N]'
  read -r reply
  [[ "$reply" == [yY] ]] || exit 1
  setup="$(mktemp)"
  trap 'rm -f "$setup"' EXIT
  curl --fail --show-error --silent --location https://ollama.com/install.sh -o "$setup"
  sh "$setup"
fi
if ! curl -fsS http://127.0.0.1:11434/api/version >/dev/null; then
  mkdir -p "$HOME/.auin"
  ollama serve >"$HOME/.auin/ollama.log" 2>&1 &
fi
