#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
output="$(realpath -m "${1:-$root/dist}")"
build="$(mktemp -d)"
mkdir -p "$output"
cd "$build"

# Run as root in a disposable Debian trixie VM or CI runner.
lb config --distribution trixie --architecture amd64 --binary-images iso-hybrid \
  --archive-areas 'main contrib non-free non-free-firmware' \
  --debian-installer live --debian-installer-gui true --apt-recommends true

app=config/includes.chroot/opt/auin
mkdir -p "$app" config/package-lists config/includes.chroot/etc/skel/Desktop config/includes.chroot/usr/share/applications config/includes.chroot/etc/xdg/autostart
cp "$root"/{auin,crypto,ledger,chain}.mjs "$app/"
cp -r "$root/public" "$app/"
mkdir -p "$app/chain"
cp "$root/chain/config.json" "$app/chain/"
install -m 755 "$root"/iso/{setup-engine,launch,kiosk}.sh "$app/"
install -m 755 "$root/iso/AUIN.desktop" config/includes.chroot/etc/skel/Desktop/
install -m 755 "$root/iso/AUIN-Worker.desktop" config/includes.chroot/etc/skel/Desktop/
install -m 644 "$root"/iso/AUIN*.desktop config/includes.chroot/usr/share/applications/
install -m 644 "$root/iso/auin-kiosk.desktop" config/includes.chroot/etc/xdg/autostart/
install -m 644 "$root/iso/auin-engine.desktop" config/includes.chroot/usr/share/applications/
printf '%s\n' task-xfce-desktop firefox-esr nodejs curl ca-certificates zstd xdg-utils network-manager-gnome \
  firmware-linux-nonfree > config/package-lists/auin.list.chroot
if [[ "${AUIN_ISO_NVIDIA:-0}" == 1 ]]; then
  printf '%s\n' linux-headers-amd64 nvidia-driver nvidia-smi >> config/package-lists/auin.list.chroot
fi
lb build
install -m 644 live-image-amd64.hybrid.iso "$output/AUIN-boot-install-amd64.iso"
cd "$output"
sha256sum AUIN-boot-install-amd64.iso > AUIN-boot-install-amd64.iso.sha256
