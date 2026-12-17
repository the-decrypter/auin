#!/usr/bin/env bash
set -euo pipefail
[[ -x /opt/auin-engine/bin/ollama ]] && exit 0
url=https://github.com/ollama/ollama/releases/download/v0.40.23/ollama-linux-amd64.tar.zst
digest=fbf188459b018a528cfac8b6b0c084bf090999a4d68e7508d74cc714b30b5963
stage="$(mktemp -d /opt/auin-provision.XXXXXXXX)"
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/tree"
curl --proto '=https' --proto-redir '=https' --fail --show-error --silent --location --retry 3 \
  --connect-timeout 15 --max-time 2700 "$url" --output "$stage/engine.tar.zst"
printf '%s  %s\n' "$digest" "$stage/engine.tar.zst" | sha256sum --check
tar --extract --zstd --no-same-owner --no-same-permissions --file "$stage/engine.tar.zst" --directory "$stage/tree"
[[ -x "$stage/tree/bin/ollama" ]]
mv -T "$stage/tree" /opt/auin-engine
systemctl start --no-block auin-ollama.service
