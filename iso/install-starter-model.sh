#!/usr/bin/env bash
set -euo pipefail
[[ -x /opt/auin-engine/bin/ollama ]] || exit 0
curl -fsS --max-time 4 http://127.0.0.1:11434/api/version >/dev/null || exit 0
/opt/auin-engine/bin/ollama pull qwen3:0.6b
touch /var/lib/auin-starter-model/ready
