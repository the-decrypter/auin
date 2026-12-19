# AUIN setup and standalone OS

AUIN turns a spare PC into a public AI endpoint that people can use from the website. The owner activates the device once and chooses which services it offers.

## Interface direction

Quiet, precise, tactile. Use a shortwave receiver as the reference. Charcoal is the enclosure, warm white is the lettering, and amber is the signal lamp. Use Georgia for a desktop heading and Segoe UI for Windows controls. On the device use the console's fixed-width lettering. A single amber light means a state can be acted on. Use native focus cues, text labels for state, and progress based on bytes transferred. Keep the Windows screen in the order people use it. Download, then write. Display the selected USB name, disk number, and capacity before the erase confirmation. The device console stays dark after boot and returns to black from the Hide console action.

[Principles of good design](https://www.vitsoe.com/eu/about/good-design) · [Windows progress guidance](https://learn.microsoft.com/en-us/windows/apps/design/controls/progress-controls) · [Writing for user interfaces](https://www.gov.uk/service-manual/design/writing-for-user-interfaces)

## Standalone setup

Buildroot builds the AUIN root filesystem and Linux kernel directly from source, with BusyBox, eudev, ConnMan, common firmware, and GRUB for x86-64 UEFI. The GitHub workflow boots the image in QEMU and uploads an installer image and checksum.

The installer recognizes the standard layout with EFI, system, and AUINMODELS partitions on the same disk. The upgrade checks the payload checksum, confirms that both system images fit, and requires typing `upgrade <drive>`. It writes the system and EFI partitions, restores pairing and network settings from the old system, and sets the system partition UUID used by GRUB. Installation leaves the model partition entry and contents untouched. A detected model volume prevents the installer from taking the fresh-install path.

The upgrade requires 512-byte logical sectors and enough space in the existing system and EFI partitions. Power loss during a full system write can still require recovery media. Keep a backup of important data before replacing the system.

[Buildroot manual](https://buildroot.org/downloads/manual/manual.html) · [Linux firmware interface](https://docs.kernel.org/driver-api/firmware/request_firmware.html)

## Installation and activation acceptance checks

1. The Windows setup writes a verified release image to the selected USB. The new internal installer must identify the boot USB and exclude it from the target list. Require an explicit confirmation before writing an internal disk.
2. First boot must support Ethernet before it tries to obtain anything online. An offline or unsupported Wi-Fi adapter needs a clear recovery state. Match optional firmware and GPU drivers to PCI or USB identifiers using a signed, kernel-versioned catalog. Provide a CPU inference fallback.
3. Issue a short-lived activation code. Pair it with the owner's account and automatically submit public enrollment. Display **Connected to the public blockchain** only after transaction confirmation. Display **Ready for chat** only once a public model is healthy.
4. Periodic updates must verify a signature before installation. Boot the new system in a second slot and roll back if it never reports healthy. Keep activation and models on a separate data partition.

[RAUC update bundles and signatures](https://rauc.readthedocs.io/en/latest/basic.html)

## Public services and owner controls

The site can host the chat interface, public model inventory, and device controls. Inference executes on opted-in PCs. Public registry records can contain participant identifiers and service availability. Activation codes, owner credentials, remote-control keys, and prompts stay off-chain. Use an outbound authenticated device connection so activation doesn't require opening inbound ports. Public visitors can select a model and send a prompt. An activated owner can independently pause public inference, manage models, and request shutdown. A powered-off device can't receive an internet command. Show available acoustic or power controls only for supported hardware and keep firmware temperature protection in effect.

Evaluate hosted virtual machines and Community Browser independently of model access. A VM service needs disposable guests with isolated storage, network access, and resource limits. Community Browser needs its own isolated session, outbound controls that prevent access to private addresses, and per-session quotas. These services need isolation and abuse testing before they appear as public options.

## Signed AUIN software updates from 0.3.8

Use install-image-engine.sh and stage-managed.sh on the Buildroot target after normal provisioning, before creating the installed image and the installer. The updater, trust key and startup wrappers live outside the managed directory. The release package only includes the relay, console, image scripts and catalog. It never contains credentials or model weights.

For each release, pass the release signing key as base64 PKCS8 DER through stdin to `node os/buildroot/sign-update.mjs X.Y.Z auin-update.json`. Publish that exact file on the latest stable GitHub release. The public key is pinned at build time. Keep a protected backup of the signing key. Losing it requires replacing the trust key via installation media.

The signed package must target auin-x64-038 and have a higher numeric version. A staged folder and atomic symlink replacement keep the last working release available. Menu 11 offers local manual checks and rollback. The boot watchdog rolls back on a missed relay check-in and turns automatic updates off. This recovery covers AUIN user-space updates only. It cannot repair damaged hardware or an unbootable disk.
