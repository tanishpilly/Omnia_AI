# OMNIA AI — One Intelligence. Every Model. Every Modality.

A unified, hackathon-ready multimodal AI portal inspired by the **PolyGen** problem statement. OMNIA AI brings multi-model chat, concurrent 3-model comparison, an explainable **Model Jury**, an explainable **SmartRoute** selector, precision word-limit summarisation, browser-native audio, and Gemini-powered image & video frame analysis into a single sleek dark SaaS workspace.

> **Integrity Guarantee:** OMNIA AI never fabricates AI answers, quality rankings, latency numbers, or cost figures. If a provider key is missing or pricing is unavailable, the UI states that explicitly.

---

## Problem Statement

Modern AI workflows are fragmented across isolated provider dashboards, incompatible APIs, and single-modality tools. Teams struggle to compare model answers objectively, choose the right model for speed vs. cost vs. capability, and combine text, audio, image, and video analysis in one secure interface without leaking API keys into client-side code.

## Solution

OMNIA AI provides a modular full-stack platform with:
- **Unified Provider Adapter Registry:** 12 cataloged providers behind one `BaseProviderAdapter` contract (add a new provider with a catalog entry + adapter class).
- **Model Arena & Model Jury:** Sends one prompt concurrently to three models (default: Groq), displays real latency, token usage, and known pricing estimates, and synthesizes similarities, disagreements, and a consolidated verdict.
- **Explainable SmartRoute:** Routes requests using **Cheapest**, **Fastest**, **Best Quality**, or **Balanced** strategies strictly across configured models, explaining every decision using known pricing, observed runtime latency, and catalog metadata.
- **Precision Summarisation:** Summarises text to any word limit from 25 to 500 words (default 100), aiming for within ±10% with one automatic refinement pass when needed.
- **Zero-Key Audio Studio:** Browser-native Web Speech API dictation, live captions, and SpeechSynthesis playback.
- **Multimodal Vision & Video Analysis:** Image Q&A and HTML5 canvas representative-frame extraction for video understanding via Google Gemini.

---

## Architecture

```mermaid
flowchart LR
    U[Browser / React + Vite + TS] -->|REST & SSE| API[Express Backend :3001]
    U -->|LocalStorage| LS[(History & Preferences)]
    U -->|Web Speech / SpeechSynthesis| AUD[Browser Audio APIs]
    U -->|HTML5 Canvas| VID[Video Frame Extractor]

    API --> MW[Security: Helmet, CORS, Rate Limit, Validation, Logger]
    MW --> SVC[Services Layer]

    SVC --> SR[SmartRoute Engine]
    SVC --> MJ[Model Jury Engine]
    SVC --> CS[Chat & Fallback Service]
    SVC --> SUM[Summarisation Service]
    SVC --> VIS[Vision & Frame Service]
    SVC --> TEL[(In-Memory Telemetry Store)]

    CS & SR & MJ --> REG[Adapter Registry]
    VIS --> REG

    REG --> GROQ[Groq Adapter]
    REG --> GEM[Gemini Adapter]
    REG --> OAI[OpenAI-Compatible Adapter]
    REG --> ANT[Anthropic Adapter]
    REG --> COH[Cohere Adapter]
    REG --> STUB[Catalog Stub Adapters]
```

### Key Directories

```
omnia-ai/
├── .env.example              # Placeholder env configuration
├── scripts/dev.mjs           # Starts backend & frontend concurrently
├── server/
│   ├── src/
│   │   ├── config/           # Safe env loader + 12-provider catalog
│   │   ├── middleware/       # Logger (redacts secrets), rate limit, error handler
│   │   ├── adapters/         # BaseProviderAdapter, registry & provider adapters
│   │   ├── services/         # SmartRoute, Model Jury, telemetry, chat, compare, summarise, vision
│   │   ├── utils/            # Timeout fetch wrapper, validation, text similarity helpers
│   │   ├── app.js            # Express app factory
│   │   └── index.js          # Server entry point
│   └── tests/                # Node built-in unit & API integration tests
└── client/
    └── src/
        ├── components/       # Layout shell & reusable dark glass UI kit
        ├── hooks/            # Provider polling, history & preference hooks
        ├── lib/              # Typed API client, SSE streaming, localStorage, frame extractor
        ├── types/            # Shared TypeScript interfaces
        └── pages/            # Dashboard, Chat, Arena, Summarise, Audio, Image, Video, SmartRoute, Provider Hub, History
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript, Vite 6, Tailwind CSS 3, Lucide Icons |
| **Backend** | Node.js (ESM), Express 4, Helmet, CORS, Multer, dotenv |
| **AI Providers** | Groq API (primary text & arena), Google Gemini API (image & video frame analysis), modular adapters for OpenAI, Anthropic, xAI, Mistral, Cohere, DeepSeek, OpenRouter |
| **Browser APIs** | Web Speech API (STT), SpeechSynthesis (TTS), HTML5 Canvas (video frame extraction), `localStorage` |
| **Testing** | Node.js built-in test runner (`node:test`) with unit + HTTP integration tests |

---

## How Model Jury & SmartRoute Work

### Model Jury
1. Broadcasts the user prompt concurrently (`Promise.all`) to 3 models on Groq (or across configured text providers if Groq is absent).
2. Computes **deterministic lexical metrics** across real outputs: pairwise Jaccard term overlap, shared high-agreement terms, and uniquely emphasized terms per model.
3. Calls a configured judge model (temperature `0.2`) to produce a structured JSON verdict with `commonConclusions`, `disagreements`, and a clearly labelled `consolidatedAnswer`.
4. If fewer than 2 models respond or the judge call fails, gracefully falls back to the deterministic lexical report and states why.

### SmartRoute
SmartRoute filters strictly to **configured text providers**, then applies transparent rules:
- **Cheapest:** Picks the lowest known average token price (`(input + output) / 2` per 1M tokens) and explicitly notes how many unpriced models were excluded.
- **Fastest:** Picks the lowest real observed average latency from the in-memory `TelemetryStore`. If no samples exist yet in the session, it transparently falls back to catalog tier metadata (`fast` → `balanced` → `flagship`).
- **Best Quality:** Selects the highest catalog capability tier and largest context window. It never invents benchmark scores.
- **Balanced:** Evaluates available signals (declared tier, known pricing, observed latency) transparently and lists every factor used.

---

## Provider & Modality Support Matrix

| Provider | Env Variable | Text Chat | Streaming | Vision | Video Frames | Adapter Status | Live Model Sync |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Groq** | `GROQ_API_KEY` | Yes | Yes | No | No | Active (Primary Arena) | Yes |
| **Google Gemini** | `GEMINI_API_KEY` | Yes | Via SSE wrap | Yes | Yes | Active (Multimodal) | Yes |
| **OpenAI** | `OPENAI_API_KEY` | Yes | Yes | No | No | Active (OpenAI-compat) | Yes |
| **Anthropic** | `ANTHROPIC_API_KEY` | Yes | Via SSE wrap | No | No | Active (Messages API) | No |
| **xAI** | `XAI_API_KEY` | Yes | Yes | No | No | Active (OpenAI-compat) | Yes |
| **Mistral** | `MISTRAL_API_KEY` | Yes | Yes | No | No | Active (OpenAI-compat) | Yes |
| **Cohere** | `COHERE_API_KEY` | Yes | Via SSE wrap | No | No | Active (Chat v2) | No |
| **DeepSeek** | `DEEPSEEK_API_KEY` | Yes | Yes | No | No | Active (OpenAI-compat) | Yes |
| **OpenRouter** | `OPENROUTER_API_KEY` | Yes | Yes | No | No | Active (OpenAI-compat) | Yes |
| **Hugging Face** | `HUGGINGFACE_API_KEY` | — | — | — | — | Catalog Stub | No |
| **ElevenLabs** | `ELEVENLABS_API_KEY` | — | — | — | — | Catalog Stub (Browser TTS used) | No |
| **Runway** | `RUNWAY_API_KEY` | — | — | — | — | Catalog Stub (No video gen) | No |

---

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, uptime, configured providers, capability flags & limits |
| `GET` | `/api/providers?live=true` | All 12 providers, configured flags, modalities, pricing & optional live model sync |
| `GET` | `/api/models?provider=groq` | Catalog or live model list per provider |
| `GET` | `/api/telemetry` | Real observed runtime latency, token counts, errors & known costs |
| `POST` | `/api/smart-route/recommend` | Explainable model selection for `cheapest`, `fastest`, `best_quality`, or `balanced` |
| `POST` | `/api/chat` | Text chat with optional SmartRoute selection & automatic fallback reporting |
| `POST` | `/api/chat/stream` | Server-Sent Events (SSE) streaming chat endpoint |
| `POST` | `/api/compare` | Concurrent 3-model comparison + Model Jury synthesis |
| `POST` | `/api/summarise` | Word-limit summarisation (`25–500`, default `100`, ±10% target + 1 refinement pass) |
| `POST` | `/api/vision/image` | Multipart image upload + prompt routed to Gemini Vision |
| `POST` | `/api/vision/video` | Representative video frames JSON + prompt routed to Gemini Vision |

---

## Local Setup

1. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Add `GROQ_API_KEY` (for Chat, Model Arena, Summarisation) and `GEMINI_API_KEY` (for Image & Video Studios). Optional keys activate additional providers automatically.

2. **Install dependencies:**
   ```bash
   npm run install:all
   ```

3. **Run development servers (Backend `:3001` + Frontend `:5173`):**
   ```bash
   npm run dev
   ```
   Open **http://localhost:5173** in your browser.

4. **Run automated tests & production build:**
   ```bash
   npm test
   npm run build
   ```

---

## Security Practices

- API keys are loaded exclusively on the Express backend via `dotenv` and never sent to the browser.
- Secret values are automatically redacted from logs and error messages.
- `.env` is ignored by Git (`.gitignore`).
- Request timeouts (`REQUEST_TIMEOUT_MS`), upload size caps (`MAX_UPLOAD_MB`), MIME validation, Helmet security headers, CORS origin restriction, and sliding-window rate limiting are enabled.

## Known Limitations

- Video Studio analyzes up to 6 browser-extracted representative frames rather than uploading full raw video streams; it does **not** generate videos.
- Speech recognition (Web Speech API) availability varies by browser (best supported in Chrome and Edge).
- Telemetry (`observedAvgLatencyMs`) is stored in memory and resets when the backend restarts.
- Known pricing is only stored where publicly documented; unknown models display `Unknown` / `n/a` rather than estimated figures.
- Hugging Face, ElevenLabs, and Runway are registered as modular catalog stubs for future expansion.
