#!/bin/bash
set -euo pipefail
buildroot=$(realpath "${1:?Pass the already-built AUIN Buildroot directory}")
workspace=$(realpath "${2:?Pass an NVIDIA module build directory}")
kernel=$buildroot/output/build/linux-6.12.122
compiler=$buildroot/output/host/bin/x86_64-linux
destination=$buildroot/output/target/usr/lib/auin/nvidia-modules
source_commit=f6913565e860631c94879f463d0f3e0a7e7da9e2
source_sha=9080b037628855914531017babc5e66d04ce77cf32383fd11ce20de7c53daecb
test -s "$kernel/Module.symvers"
cd "$workspace"
if [ ! -s modules.tar.gz ]; then
  curl -fLsS --retry 3 "https://codeload.github.com/NVIDIA/open-gpu-kernel-modules/tar.gz/$source_commit" -o modules.tar.gz.tmp
  mv modules.tar.gz.tmp modules.tar.gz
fi
printf '%s  %s\n' "$source_sha" modules.tar.gz | sha256sum -c -
mkdir -p source
tar -xf modules.tar.gz -C source --strip-components=1
make -C source -j"$(nproc)" modules TARGET_ARCH=x86_64 SYSSRC="$kernel" SYSOUT="$kernel" \
  CC="$compiler-gcc" LD="$compiler-ld" AR="$compiler-ar" CXX="$compiler-g++" OBJCOPY="$compiler-objcopy"
install -Dm644 source/kernel-open/nvidia.ko "$destination/nvidia.ko"
install -Dm644 source/kernel-open/nvidia-uvm.ko "$destination/nvidia-uvm.ko"
