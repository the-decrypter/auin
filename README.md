# AUIN

AUIN is a lightweight chat app for running open-weight language models with Ollama. Run a small model on a low-memory PC, or use the AI Network to stream chat from a faster computer you pair with.

## Windows quick start

1. Install [Node.js 22 or newer](https://nodejs.org/) and [Ollama](https://ollama.com/download/windows).
2. Extract AUIN and double-click **Start-AUIN.cmd**. If your browser opens before the server starts, reload [AUIN](http://127.0.0.1:7272).
3. Open **Download a local model** and choose a preset. For an 8 GB laptop, start with Qwen3 0.6B at 1,024–2,048 context tokens, then try 1.7B if you want better answers. Select the installed model and send a message.

A computer that only uses a remote worker needs Node.js and AUIN. Its local model engine can remain absent.

## AI Network

1. On the faster PC, install Ollama and pull a model with `ollama pull qwen3:8b`. Open **Start-Worker.cmd** and copy the pairing code from its terminal.
2. On the other PC, open AUIN and select the worker under **AI Network**. AUIN scans automatically on startup. **Scan** retries discovery. You can also type the IPv4 address shown in the worker terminal.
3. Enter the pairing code and select a worker model. Keep the worker terminal open while serving. Close it to stop sharing.

Both PCs should be on the same trusted home network. If discovery fails, check for guest Wi-Fi isolation and allow Node on the worker's private Windows network. Discovery uses UDP 7274 and chat uses TCP 7273. Leave Ollama itself on loopback port 11434. Share the pairing code privately. Restarting the worker generates a new code unless you supply a strong 32-byte base64url code in `AUIN_PAIR_CODE`.

You can volunteer a worker to friends over an existing private VPN. Exchange the VPN IPv4 address and pairing code privately and limit TCP 7273 to trusted VPN peers with your firewall. Broadcast discovery covers the local subnet. Keep the worker port off the public internet. The worker operator can access prompts processed on that computer. AUIN encrypts requests and reply frames between paired computers; discovery exposes the worker's hostname and address on the LAN.

## Model choices

| Computer | Model | Starting context | Tradeoff |
| --- | --- | --- | --- |
| 8 GB laptop, CPU | `qwen3:0.6b` or `qwen3:1.7b` | 1,024–2,048 | Small downloads and lower memory pressure. Best for simple tasks. |
| RTX 3070 8 GB, 24 GB system RAM | `qwen3:4b-instruct` | 2,048–4,096 | Fast everyday starting point. |
| Same RTX 3070 | `qwen3:8b` | 2,048 | Better starting point for demanding tasks. Check placement with `ollama ps`. |
| Same RTX 3070, more demanding tasks | `qwen3:14b` | 2,048 | About 9.3 GB in Ollama's default variant. Expect RAM/CPU offload and slower generation. |

Model download sizes and working memory are different. Context, display usage and other apps affect available VRAM. AUIN starts supported Qwen3 presets with reasoning disabled for shorter replies. Turn on **Enable model reasoning** when you want the model to spend more time on difficult questions. The AUIN chat shows generation tokens per second after each reply, including reasoning tokens. Compare the same model, prompt, and context, and account for the first reply's model load. Every chat runs on a single selected computer. [Ollama model tags](https://ollama.com/library/qwen3/tags) · [GPU support](https://docs.ollama.com/gpu) · [Ollama FAQ](https://docs.ollama.com/faq)

## Contribution receipts

Each volunteer worker maintains an append-only sequence of SHA-256-linked receipts signed with its Ed25519 identity. Receipts record completed remote jobs, timestamps, and generated token counts. The local ledger is verified at worker startup. A paired client can see the worker's totals. Prompts and replies are left out of the ledger.

This is a worker-local ledger. Public discovery, distributed consensus, a transferable coin, and independent proof of work are outside this prototype. A worker can sign its own claims.

## Live USB image

The repository contains a Debian Live ISO recipe and a GitHub Actions workflow, **Build AUIN Live ISO**. Run it manually and download the **AUIN-live-amd64** artifact after a successful build. The NVIDIA workflow option adds Debian's NVIDIA driver packages. You can also build in a disposable amd64 Debian trixie VM:

```sh
sudo apt-get update
sudo apt-get install live-build debootstrap ca-certificates
sudo env AUIN_ISO_NVIDIA=1 bash iso/build.sh ./dist
```

Compare the ISO's SHA-256 with the accompanying checksum. Write the hybrid ISO to an empty USB drive with a tool that supports raw disk images. Flashing erases the selected USB drive. Boot it using the PC's one-time boot menu. Start **AUIN Chat** or **AUIN AI Network Worker** from the live desktop. The launcher asks to install Ollama from the official source on first use, and models require a separate download. The image is a live environment, so plan for an external persistent volume or a regular Windows install if you need model files and receipts to survive reboots. GPU use depends on the NVIDIA driver loading in the live system. Verify with `nvidia-smi` and use the regular Windows setup if the live driver does not load. [Debian Live Manual](https://live-team.pages.debian.net/live-manual/html/live-manual/index.en.html)

## Development

Run `node auin.mjs` for chat, `node auin.mjs --worker` for sharing and `node --test` for the automated integration test. The test starts a simulated Ollama server and checks model listing and downloads, streaming on both routes, discovery, rejected authentication and replay, and signed receipt verification.
