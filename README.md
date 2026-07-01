<div align="center">

# G2 Reply Assist — Backend

**Self-hosted WebSocket server for the [G2 Reply Assist](https://github.com/Harbl/g2-reply-assist) glasses app.**

Stream Japanese speech from your Even Realities G2 to a speech-to-text engine,
get three casual-polite reply suggestions back in seconds — all on your own hardware.

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

## What it does

The glasses app captures PCM audio from the G2 mic and streams it to this server over WebSocket.
The server transcribes the audio (Japanese), calls an LLM to generate three short reply suggestions
with romaji and an English gloss, and sends them back to the glasses display — all within a couple
of seconds.

**Your API keys and credentials never touch the glasses.**

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Even Realities G2                               │
│   ┌─────────────────────────────────────────────────────────────────┐   │
│   │  G2 Reply Assist app                                             │   │
│   │  mic PCM ──▶ binary WebSocket frames ───────────────────────┐   │   │
│   │  ┌──────────────────────────────────── JSON replies ◀────────┘   │   │
│   │  │  glasses display: "Listening…" / reply suggestions        │   │   │
│   └──┴───────────────────────────────────────────────────────────┘   │
└──────────────────────────────────┬──────────────────────────────────-─┘
                                   │  wss:// (Cloudflare Tunnel or direct)
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│           g2-reply-assist-backend   (this repo, port 8787)              │
│                                                                         │
│  PCM audio stream                                                       │
│    ├─ STT_PROVIDER=local  ──▶ faster-whisper-server (Whisper large-v3) │
│    └─ STT_PROVIDER=google ──▶ Google Cloud Speech-to-Text (ja-JP)      │
│                                                                         │
│  Japanese transcript                                                    │
│    ├─ LLM_PROVIDER=openai    ──▶ Ollama / OpenAI / any OAI endpoint   │
│    └─ LLM_PROVIDER=anthropic ──▶ Anthropic Claude                      │
│                                                                         │
│  ──▶ 3 Japanese replies · romaji · English gloss                        │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Provider options

Mix and match STT and LLM independently:

| `STT_PROVIDER` | `LLM_PROVIDER` | Use case |
|---|---|---|
| `local` | `openai` | **Fully local** — Whisper + Ollama. Zero ongoing cost. |
| `google` | `anthropic` | **Fully cloud** — Google STT + Claude. No GPU required. |
| `local` | `anthropic` | Whisper locally, Claude for suggestions. |
| `google` | `openai` | Google STT, any OpenAI-compatible LLM. |

`LLM_PROVIDER=openai` works with Ollama, LM Studio, real OpenAI, or any other
OpenAI-compatible API — just set `OPENAI_BASE_URL` and `OPENAI_MODEL`.

---

## Prerequisites

**All setups:**
- Node.js 18 or later
- A machine reachable from the internet (or a Cloudflare Tunnel — see [Internet access](#internet-access-cloudflare-tunnel))

**For local STT (`STT_PROVIDER=local`):**
- Docker + [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html)
  (any modern NVIDIA GPU works; a 3080 / 4080 / A100 / DGX Spark all run Whisper large-v3 well)

**For cloud STT (`STT_PROVIDER=google`):**
- A [Google Cloud](https://console.cloud.google.com) project with Speech-to-Text API enabled
- A service account JSON key **or** Application Default Credentials

**For local LLM (`LLM_PROVIDER=openai` + Ollama):**
- [Ollama](https://ollama.com) installed and running
- A model pulled (`ollama pull gemma3:27b` or similar — see [LLM setup](#local-llm-ollama))
- At least 16 GB VRAM (or unified memory) for a 27B model at full precision

**For cloud LLM (`LLM_PROVIDER=anthropic`):**
- An [Anthropic](https://console.anthropic.com) API key

---

## Quick start — fully local (Whisper + Ollama)

This gets you running with zero cloud accounts and zero per-use cost.

### 1. Start faster-whisper-server

```bash
docker run -d \
  --name whisper \
  --gpus all \
  --restart unless-stopped \
  -p 8000:8000 \
  -e WHISPER__MODEL=large-v3 \
  fedirz/faster-whisper-server:latest-cuda
```

Verify it's up (allow ~60 s on first run for model download):

```bash
curl http://localhost:8000/health
# → {"status":"ok"}
```

### 2. Start Ollama and pull a model

```bash
# Install (Linux)
curl -fsSL https://ollama.com/install.sh | sh

# Pull a model — gemma3:27b is a strong choice for Japanese
ollama pull gemma3:27b

# Verify
ollama list
```

> [!TIP]
> Any model that supports JSON-mode output works. On smaller GPUs try
> `gemma3:12b` or `qwen2.5:14b`. On a DGX Spark or A100 you can run 70B+ models.

### 3. Clone and configure

```bash
git clone https://github.com/Harbl/g2-reply-assist-backend.git
cd g2-reply-assist-backend
npm install
cp .env.example .env
```

Open `.env` and fill in the three required values:

```env
WS_TOKEN=<generate one — see comment in .env.example>
STT_PROVIDER=local
LLM_PROVIDER=openai
OPENAI_MODEL=gemma3:27b   # must match what you pulled in Ollama
```

Everything else defaults to `localhost` so no further changes are needed for local dev.

### 4. Run

```bash
npm start
```

You should see:

```
STT:  local Whisper  (http://localhost:8000, model: Systran/faster-whisper-large-v3)
LLM:  OpenAI-compatible (http://localhost:11434/v1, model: gemma3:27b)
g2-reply-assist backend listening on ws://0.0.0.0:8787
```

---

## Configuration reference

All options are set in `.env`. Copy `.env.example` to get started.

### Auth

| Variable | Required | Default | Description |
|---|---|---|---|
| `WS_TOKEN` | **Yes** | — | Shared secret. Must match the token entered in the glasses app setup screen. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PORT` | No | `8787` | WebSocket server port. |

### STT provider

| Variable | Required | Default | Description |
|---|---|---|---|
| `STT_PROVIDER` | No | `local` | `local` or `google` |

**`local` — faster-whisper-server:**

| Variable | Default | Description |
|---|---|---|
| `WHISPER_URL` | `http://localhost:8000` | URL of the faster-whisper-server instance. |
| `WHISPER_MODEL` | `Systran/faster-whisper-large-v3` | Model name to pass in the transcription request. |

**`google` — Google Cloud Speech-to-Text:**

No extra variables. Authentication is handled automatically via
[Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials)
(`gcloud auth application-default login`) or the `GOOGLE_APPLICATION_CREDENTIALS` env var
pointing to a service account JSON file.

### LLM provider

| Variable | Required | Default | Description |
|---|---|---|---|
| `LLM_PROVIDER` | No | `openai` | `openai` or `anthropic` |

**`openai` — any OpenAI-compatible endpoint:**

| Variable | Default | Description |
|---|---|---|
| `OPENAI_BASE_URL` | `http://localhost:11434/v1` | API base URL. Change to `https://api.openai.com/v1` for real OpenAI. |
| `OPENAI_API_KEY` | `ollama` | API key. Ollama ignores this; real OpenAI requires a valid key (`sk-...`). |
| `OPENAI_MODEL` | `gemma3:27b` | Model name. Must match what's available at your endpoint. |

**`anthropic` — Anthropic Claude:**

| Variable | Required | Default | Description |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | **Yes** | — | Your Anthropic API key (`sk-ant-...`). |
| `ANTHROPIC_MODEL` | No | `claude-haiku-4-5-20251001` | Model to use. Haiku is fast and cheap; Sonnet is higher quality. |

---

## Provider setup

### Local STT — faster-whisper-server

[faster-whisper-server](https://github.com/fedirz/faster-whisper-server) wraps
[Whisper large-v3](https://huggingface.co/Systran/faster-whisper-large-v3) with an
OpenAI-compatible REST API. It runs well on any NVIDIA GPU with 4 GB+ VRAM.

**Docker (recommended):**

```bash
docker run -d \
  --name whisper \
  --gpus all \
  --restart unless-stopped \
  -p 8000:8000 \
  -e WHISPER__MODEL=large-v3 \
  fedirz/faster-whisper-server:latest-cuda
```

**pip (no Docker):**

```bash
pip install faster-whisper-server
uvicorn faster_whisper_server.app:app --host 0.0.0.0 --port 8000
```

**Verify:**

```bash
curl http://localhost:8000/health
```

> [!NOTE]
> First inference after startup takes ~5 s while the model loads into GPU memory.
> Subsequent calls are typically under 1 s for a short utterance.

**Tuning:**

If the server triggers on background noise, increase `SPEECH_THRESHOLD_RMS` in
`src/localStt.ts` (default `600`). Typical Japanese speech in a quiet indoor
environment reads around 1 000–3 000 on a 16-bit 16 kHz stream.

If the end of sentences gets cut off, increase `SILENCE_DURATION_MS` (default `1200` ms).

---

### Cloud STT — Google Cloud Speech-to-Text

#### Step 1 — Create a project

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project.
2. Navigate to **APIs & Services → Library** and enable **Cloud Speech-to-Text API**.

#### Step 2 — Authenticate

**Option A — Application Default Credentials (easiest for personal machines):**

```bash
gcloud auth application-default login \
  --scopes=https://www.googleapis.com/auth/cloud-platform
gcloud auth application-default set-quota-project YOUR_PROJECT_ID
```

**Option B — Service account key (for servers / Docker):**

1. Go to **IAM & Admin → Service Accounts** and create a service account.
2. Grant the role **Cloud Speech Client** (`roles/speech.client`).
3. Under **Keys**, create a JSON key and download it.
4. Move the file to the repo root as `service-account.json` (it is gitignored).
5. Add to `.env`:

```env
GOOGLE_APPLICATION_CREDENTIALS=./service-account.json
```

> [!WARNING]
> Never commit service account JSON files. `service-account.json` is in `.gitignore`
> but double-check before pushing.

---

### Local LLM — Ollama

[Ollama](https://ollama.com) runs large language models locally with a single command.

```bash
# Install (Linux/macOS)
curl -fsSL https://ollama.com/install.sh | sh

# Windows: download the installer from https://ollama.com/download
```

Pull a model. Higher parameter count = better Japanese, but needs more VRAM:

| Model | VRAM needed | Quality |
|---|---|---|
| `gemma3:12b` | ~8 GB | Good |
| `gemma3:27b` | ~18 GB | Very good |
| `qwen2.5:32b` | ~22 GB | Very good |
| `gemma3:27b` (BF16) | ~54 GB | Excellent (DGX Spark / A100) |

```bash
ollama pull gemma3:27b
```

Set in `.env`:

```env
LLM_PROVIDER=openai
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=gemma3:27b
```

Ollama starts automatically on login after installation. To start it manually:

```bash
ollama serve
```

---

### Cloud LLM — Anthropic Claude

1. Get an API key at [console.anthropic.com](https://console.anthropic.com).
2. Set in `.env`:

```env
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-haiku-4-5-20251001
```

`claude-haiku-4-5-20251001` is the fastest and cheapest option (roughly $0.25 / 1 M input tokens).
Switch to `claude-sonnet-4-6` for higher quality at roughly 5× the cost.

---

### Cloud LLM — OpenAI

```env
LLM_PROVIDER=openai
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
```

Any OpenAI-compatible endpoint (LM Studio, vLLM, Together AI, Groq, etc.) works
the same way — just change `OPENAI_BASE_URL` and `OPENAI_MODEL`.

---

## Internet access — Cloudflare Tunnel

The glasses connect over mobile data, so the backend needs to be reachable on the
internet with a valid TLS certificate (WSS). The easiest way is a
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).

### Install cloudflared

```bash
# Debian/Ubuntu
wget https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared-linux-amd64.deb

# macOS
brew install cloudflared
```

### Create and configure the tunnel

```bash
# Log in (opens a browser)
cloudflared tunnel login

# Create a named tunnel
cloudflared tunnel create g2-reply-assist

# The command prints a UUID — use it below
```

Create `~/.cloudflared/config.yml`:

```yaml
tunnel: <YOUR-TUNNEL-UUID>
credentials-file: /home/<YOUR-USER>/.cloudflared/<YOUR-TUNNEL-UUID>.json

ingress:
  - hostname: g2.yourdomain.com
    service: ws://localhost:8787
  - service: http_status:404
```

```bash
# Point your DNS record at the tunnel
cloudflared tunnel route dns g2-reply-assist g2.yourdomain.com

# Test it
cloudflared tunnel run g2-reply-assist

# Install as a system service
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

Your backend is now reachable at `wss://g2.yourdomain.com`.

---

## Running as a service — PM2

For a persistent background process on Linux:

```bash
npm install -g pm2

# Start
pm2 start npm --name g2-backend -- start

# Save process list so it survives reboots
pm2 save

# Generate and run the startup script
pm2 startup
# Follow the printed command (it starts with `sudo env PATH=...`)
```

Useful PM2 commands:

```bash
pm2 logs g2-backend      # tail logs
pm2 restart g2-backend   # restart after .env changes
pm2 stop g2-backend      # stop
pm2 delete g2-backend    # remove from process list
```

---

## Connecting the glasses app

Install the **G2 Reply Assist** glasses app from the
[main repo](https://github.com/Harbl/g2-reply-assist).

On first launch the app shows a setup screen in the Even Hub phone companion:

```
╔═════════════════════════════════════════════╗
║  G2 Reply Assist                            ║
║  First-time setup · use your phone          ║
║                                             ║
║  Backend server URL                         ║
║  ┌─────────────────────────────────────┐    ║
║  │  wss://g2.yourdomain.com            │    ║
║  └─────────────────────────────────────┘    ║
║  WebSocket URL of your backend              ║
║                                             ║
║  Auth token                                 ║
║  ┌─────────────────────────────────────┐    ║
║  │  ●●●●●●●●●●●●●●●●●●●●●●●●●●●●●●●●● │    ║
║  └─────────────────────────────────────┘    ║
║  Matches WS_TOKEN in your backend .env      ║
║                                             ║
║  ┌─────────────────────────────────────┐    ║
║  │          Save & Connect             │    ║
║  └─────────────────────────────────────┘    ║
╚═════════════════════════════════════════════╝
```

Enter:
- **Backend server URL**: `wss://g2.yourdomain.com` (or `ws://192.168.x.x:8787` on LAN)
- **Auth token**: the value of `WS_TOKEN` from your `.env`

Tap **Save & Connect**. The app stores these in localStorage and reconnects automatically.
If you ever change your server or token, the "Change server settings" button appears on
any connection error.

---

## WebSocket protocol

The glasses app sends raw **binary** frames — each frame is a chunk of PCM s16le,
16 kHz, mono audio from the mic.

The server sends **JSON text** frames:

| `type` | Fields | When sent |
|---|---|---|
| `listening` | — | As soon as any utterance finalizes. Clears the glasses display so stale suggestions never linger. |
| `transcript` | `finalText`, `interimText`, `finished` | Live transcript updates (Google STT only; local Whisper sends final-only). |
| `suggestions` | `heard`, `heardEnglish`, `options: [{japanese, romaji, gloss}]` | Three reply suggestions for the most recent utterance. |
| `error` | `message` | STT or LLM call failed. |

Authentication is via `?token=<WS_TOKEN>` in the WebSocket URL, checked on handshake.
Connections without a valid token receive HTTP 401 before the WebSocket upgrade completes.

---

## License

MIT — do whatever you want, attribution appreciated.
