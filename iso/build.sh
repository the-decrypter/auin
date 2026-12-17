#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
output="$(realpath -m "${1:-$root/dist}")"
build="$(mktemp -d "${TMPDIR:-/var/tmp}/auin-build.XXXXXXXX")"
mkdir -p "$output"
cd "$build"

# Run as root in a disposable Debian trixie VM or CI runner.
lb config --distribution trixie --architecture amd64 --binary-images iso-hybrid \
  --archive-areas 'main contrib non-free non-free-firmware' \
  --debian-installer live --debian-installer-gui true --apt-recommends true

app=config/includes.chroot/opt/auin
mkdir -p "$app" config/package-lists config/includes.chroot/etc/skel/Desktop config/includes.chroot/usr/share/applications config/includes.chroot/etc/xdg/autostart
cp "$root"/{auin,crypto,ledger,chain,relay-worker}.mjs "$app/"
cp -r "$root/public" "$app/"
mkdir -p "$app/chain"
cp "$root/chain/config.json" "$app/chain/"
install -m 755 "$root"/iso/{setup-engine,launch,kiosk,provision-engine,install-starter-model}.sh "$app/"
install -m 755 "$root/iso/AUIN.desktop" config/includes.chroot/etc/skel/Desktop/
install -m 755 "$root/iso/AUIN-Worker.desktop" config/includes.chroot/etc/skel/Desktop/
install -m 644 "$root"/iso/AUIN*.desktop config/includes.chroot/usr/share/applications/
install -m 644 "$root/iso/auin-kiosk.desktop" config/includes.chroot/etc/xdg/autostart/
install -m 644 "$root/iso/auin-engine.desktop" config/includes.chroot/usr/share/applications/
printf '%s\n' task-xfce-desktop firefox-esr nodejs curl ca-certificates zstd xdg-utils network-manager-gnome unattended-upgrades iw ethtool \
  firmware-linux-nonfree > config/package-lists/auin.list.chroot
if [[ "${AUIN_ISO_NVIDIA:-0}" == 1 ]]; then
  printf '%s\n' linux-headers-amd64 nvidia-driver nvidia-smi >> config/package-lists/auin.list.chroot
fi
system=config/includes.chroot/etc
mkdir -p "$system"/{apt/apt.conf.d,systemd/system/timers.target.wants,systemd/system/multi-user.target.wants}
install -m 644 "$root/iso/20auin-auto-upgrades" "$system/apt/apt.conf.d/20auin-auto-upgrades"
install -m 644 "$root"/iso/auin-{provision.service,provision.timer,ollama.service,relay.service,starter-model.service,starter-model.timer} "$system/systemd/system/"
ln -s ../auin-provision.timer "$system/systemd/system/timers.target.wants/auin-provision.timer"
ln -s ../auin-ollama.service "$system/systemd/system/multi-user.target.wants/auin-ollama.service"
ln -s ../auin-starter-model.timer "$system/systemd/system/timers.target.wants/auin-starter-model.timer"
ln -s ../auin-relay.service "$system/systemd/system/multi-user.target.wants/auin-relay.service"
lb build
install -m 644 live-image-amd64.hybrid.iso "$output/AUIN-boot-install-amd64.iso"
cd "$output"
sha256sum AUIN-boot-install-amd64.iso > AUIN-boot-install-amd64.iso.sha256
