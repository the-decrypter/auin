#!/bin/sh
set -eu
target=${1:?Pass the Buildroot target directory}
asset=sd-master-7138cbe-bin-Linux-Ubuntu-24.04-x86_64.zip
workspace=$(mktemp -d)
trap 'rm -rf "$workspace"' EXIT
archive=${2:-$workspace/$asset}
if [ ! -r "$archive" ]; then
    curl -fsSL --retry 3 "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1265-7138cbe/$asset" -o "$archive"
fi
printf '%s  %s\n' fbef783a8ef2691d7c69be41697c1b7dbe50846a8b8daf5d2fdc0736832fb8e8 "$archive" | sha256sum -c -
unzip -q "$archive" -d "$workspace/engine"
destination=$target/usr/lib/auin/image-engine
mkdir -p "$destination"
install -m755 "$workspace/engine/sd-server" "$destination/"
cp -a "$workspace"/engine/lib*.so* "$workspace"/engine/*.txt "$destination/"
