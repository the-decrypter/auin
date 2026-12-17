# AUIN — AI Utility and Inference Network

[Website](https://skinteractive.online/)

AUIN is a lightweight chat app for running open-weight language models with Ollama. Run a small model on a low-memory PC, or use the AI Network to stream chat from a faster computer you pair with.

## Windows quick start

1. Install [Node.js 22 or newer](https://nodejs.org/) and [Ollama](https://ollama.com/download/windows).
2. Extract AUIN and double-click **Start-AUIN.cmd**. If your browser opens before the server starts, reload [AUIN](http://127.0.0.1:7272).
3. Open **Download a local model** and choose a preset. For an 8 GB laptop, start with Qwen3 0.6B at 1,024–2,048 context tokens, then try 1.7B if you want better answers. Select the installed model and send a message.

A computer that only uses a remote worker needs Node.js and AUIN. Its local model engine can remain absent.

The Windows launchers check the latest published stable GitHub release on startup. When it includes the official AUIN-Windows.zip asset, the launcher verifies its GitHub SHA-256 digest and starts a versioned local copy. Active sessions keep running their current version until restart. Set AUIN_NO_UPDATE=1 for an offline launch. The release workflow packages the asset when a stable release is published.

## AI Network

1. On the faster PC, install Ollama and pull a model with `ollama pull qwen3:8b`. Open **Start-Worker.cmd** and copy the pairing code from its terminal.
2. On the other PC, open AUIN and select the worker under **AI Network**. AUIN scans automatically on startup. **Scan** retries discovery. You can also type the IPv4 address shown in the worker terminal.
3. Enter the pairing code and select a worker model. Keep the worker terminal open while serving. Close it to stop sharing.

Both PCs should be on the same trusted home network. If discovery fails, check for guest Wi-Fi isolation and allow Node on the worker's private Windows network. Discovery uses UDP 7274 and chat uses TCP 7273. Leave Ollama itself on loopback port 11434. Share the pairing code privately. Restarting the worker generates a new code unless you supply a strong 32-byte base64url code in `AUIN_PAIR_CODE`.

You can volunteer a worker to friends over an existing private VPN. Exchange the VPN IPv4 address and pairing code privately and limit TCP 7273 to trusted VPN peers with your firewall. Broadcast discovery covers the local subnet. Keep the worker port off the public internet. The worker operator can access prompts processed on that computer. AUIN encrypts requests and reply frames between paired computers; discovery exposes the worker's hostname and address on the LAN.

## Internet workers

1. Connect the worker and the client device to the same private Tailscale network. Start Ollama on the worker and install a model.
2. Run `node auin.mjs --web-worker` in the extracted AUIN directory. It listens on loopback and prints the pairing code.
3. Use [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) to provide a private HTTPS proxy for `http://127.0.0.1:7273`. Share the resulting HTTPS address and pairing code with authorized users.
4. Open [AUIN Online](https://skinteractive.online/online.html), enter both values, and select one of the worker's models. Approve the browser's local network permission if prompted. The Windows `AUIN.exe` launcher can open the same online chat.

The website is static, and inference and prompts go to the paired PC. Access is controlled by the Tailscale network and the worker's pairing code. This path is separate from public enrollment. The Windows launcher is unsigned.

## Model choices

| Computer | Model | Starting context | Tradeoff |
| --- | --- | --- | --- |
| 8 GB laptop, CPU | `qwen3:0.6b` or `qwen3:1.7b` | 1,024–2,048 | Small downloads and lower memory pressure. Best for simple tasks. |
| RTX 3070 8 GB, 24 GB system RAM | `qwen3:4b-instruct` | 2,048–4,096 | Fast everyday starting point. |
| Same RTX 3070 | `qwen3:8b` | 2,048 | Better starting point for demanding tasks. Check placement with `ollama ps`. |
| Same RTX 3070, more demanding tasks | `qwen3:14b` | 2,048 | About 9.3 GB in Ollama's default variant. Expect RAM/CPU offload and slower generation. |

Model download sizes and working memory are different. Context, display usage and other apps affect available VRAM. AUIN starts supported Qwen3 presets with reasoning disabled for shorter replies. Turn on **Enable model reasoning** when you want the model to spend more time on difficult questions. The AUIN chat shows generation tokens per second after each reply, including reasoning tokens. Compare the same model, prompt, and context, and account for the first reply's model load. Every chat runs on a single selected computer. [Ollama model tags](https://ollama.com/library/qwen3/tags) · [GPU support](https://docs.ollama.com/gpu) · [Ollama FAQ](https://docs.ollama.com/faq)

## Public blockchain membership

Adding a PC to the public service requires joining the [AUIN registry](chain/README.md) from an EVM wallet and verifying the confirmed transaction in Settings. The configured target is Base Sepolia, a public testnet. Deployment is required before public enrollment is available. Private sharing and local inference are available independently.

## Contribution receipts

Each volunteer worker maintains an append-only sequence of SHA-256-linked receipts signed with its Ed25519 identity. Receipts record completed remote jobs, timestamps, and generated token counts. The local ledger is verified at worker startup. A paired client can see the worker's totals. Prompts and replies are left out of the ledger.

This is a worker-local ledger. The separate public membership registry uses an existing public blockchain for consensus. It requires a deployed contract and a confirmed Join transaction before AUIN starts public sharing. Public discovery of reachable inference endpoints, a transferable coin, and independent proof of work are outside this prototype. A worker can sign its own claims. Contribution totals are informational and do not unlock a plan. AUIN lists locally installed Ollama models so you can choose the model and license that suit you. Only the private inference endpoints are exposed; website accounts and remote desktop or shell access are outside the current app.

## Install to an SSD or try from USB

Open **Download AUIN installer ISO** in the Windows launcher. It downloads the latest published OS release, reconstructs the image, and verifies SHA-256. Then use Rufus to write it to a USB drive and verify the selected device before allowing it to be erased. You can also build in a disposable amd64 Debian trixie VM:

```sh
sudo apt-get update
sudo apt-get install live-build debootstrap ca-certificates
sudo env AUIN_ISO_NVIDIA=1 bash iso/build.sh ./dist
```

Compare the ISO's SHA-256 with the accompanying checksum. Flash it to an empty USB drive using a tool that supports raw disk images. Flashing erases the selected USB drive. Boot from the USB using your PC's one-time boot menu, then choose:

- **Graphical install (recommended for a dedicated worker).** Install Debian and AUIN to an internal SSD or spare drive. The installer copies the AUIN environment to the selected drive. Back up existing data and verify the destination and partitioning before confirming. Remove the USB after installation and reboot from the installed drive.
- **Live mode (strongly discouraged for daily use).** Use this for a quick hardware check. The default session discards model downloads and worker receipts on reboot. A typical USB flash drive is also slower than an SSD for loading models.

The AUIN console starts fullscreen with a black screen after XFCE signs in. Press any key to open **Settings**. Choose **Open chat**, **Start private sharing**, or **Join public blockchain** under **Become an AI Sourcer**. **Hide console** returns to the black screen while any worker started from that console stays active. Settings reveals the private address and pairing code only on demand. On an installed system, first boot downloads and verifies Ollama automatically once the PC is online. Ethernet usually comes up with DHCP. Wi-Fi requires connecting to your network. Refresh models after the download finishes. Debian security updates run automatically on an installed drive. The system does not reboot itself for updates. Models are a separate download. Check the NVIDIA driver with `nvidia-smi` before benchmarking. If you already use Windows on this PC and want to keep it, you can install Node and Ollama and run AUIN directly in Windows. [Debian Live installer](https://live-team.pages.debian.net/live-manual/html/live-manual/customizing-installer.en.html)

The [interface design notes](Design-notes.md) describe the visual references and usability decisions. The project website source lives in docs/. It can be served by GitHub Pages or imported into Vercel as a static site. It contains download links and setup guidance.

## Installed OS troubleshooting

Use `systemctl status auin-provision.service auin-ollama.service` and `journalctl -u auin-provision.service -b` to see the engine setup state. The installer retries a failed initial download. A normal desktop user can download compatible model tags through AUIN. The model engine runs with its own service identity and stores downloads on the installed drive.

Wake on wireless requires a supported Wi-Fi adapter, Linux driver and firmware settings. It generally wakes a device from a supported sleep state. Waking from another network also needs a reachable sender on the worker's network. [Linux Wake on Wireless LAN](https://wireless.docs.kernel.org/en/latest/en/users/documentation/wowlan.html)

The installed system does not appear on the public website automatically. Remote inference currently uses the private pairing flow described above.

## Development

Run `node auin.mjs` for chat, `node auin.mjs --worker` for sharing and `node --test` for the automated integration test. The test starts a simulated Ollama server and checks model listing and downloads, streaming on both routes, discovery, rejected authentication and replay, and signed receipt verification.
