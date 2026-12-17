#!/usr/bin/env bash
set -euo pipefail
/opt/auin/setup-engine.sh
if [[ "${1:-}" != --worker ]]; then
  (sleep 2; xdg-open http://127.0.0.1:7272) &
fi
exec node /opt/auin/auin.mjs "$@"
