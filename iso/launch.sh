#!/usr/bin/env bash
set -euo pipefail
if grep -qE '(^| )boot=live( |$)' /proc/cmdline; then
  printf '%s\n' 'Live USB is for trials only. Install AUIN to an SSD for regular use.' \
    'The default live session loses model downloads and worker receipts when you reboot.'
fi
/opt/auin/setup-engine.sh
if [[ "${1:-}" != --worker ]]; then
  (sleep 2; xdg-open http://127.0.0.1:7272) &
fi
exec node /opt/auin/auin.mjs "$@"
