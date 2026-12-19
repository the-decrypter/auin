#!/bin/sh
# Invoke after normal AUIN post-build provisioning on a clean Buildroot target.
set -eu
target=${1:?Buildroot target path required}
install -Dm755 "$2" "$target/usr/lib/auin/image-engine/libggml-cuda.so"
src=$(cd "$(dirname "$0")" && pwd)
factory=$target/opt/auin/factory
mkdir -p "$factory" "$target/usr/bin" "$target/etc/init.d"
install -m755 "$src"/auin-image "$src"/auin-console "$src"/manage.mjs "$src"/recipe.mjs \
    "$src"/../../relay-worker.mjs "$src"/../../docs/image-models.json "$factory/"
printf '%s\n' 0.3.8 > "$factory/version"
ln -sfn factory "$target/opt/auin/current"
install -m644 "$src/update-public.key" "$src/update.mjs" "$target/opt/auin/"
install -m755 "$src/S92auin-relay" "$src/S93auin-image" "$target/etc/init.d/"
install -m755 "$src/auin-relay-start" "$target/usr/bin/"
for name in auin-console auin-image; do
    printf '#!/bin/sh\nexec /opt/auin/current/%s "$@"\n' "$name" > "$target/usr/bin/$name"
    chmod 755 "$target/usr/bin/$name"
done
sed -i 's/^VERSION_ID=.*/VERSION_ID="0.3.8"/' "$target/etc/os-release"
