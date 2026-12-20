# NIM AGENT — Autonomous AI Browser Assistant

[![CI](https://github.com/mohammedila812-NIM/NIM_AGENT/actions/workflows/ci.yml/badge.svg)](https://github.com/mohammedila812-NIM/NIM_AGENT/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.6.0-10b981?style=flat-square)](https://github.com/mohammedila812-NIM/NIM_AGENT/releases)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=flat-square&logo=google-chrome)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Tests Passing](https://img.shields.io/badge/Vitest-506%2F506%20Passing%20(61%20Files)-brightgreen?style=flat-square&logo=vitest)](https://vitest.dev)
[![E2E Tests](https://img.shields.io/badge/Playwright-3%2F3%20UI%20E2E%20Passing-45ba4b?style=flat-square&logo=playwright)](https://playwright.dev)
[![TypeScript](https://img.shields.io/badge/typescript-5.5%2B-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Zero Telemetry](https://img.shields.io/badge/Privacy-Zero%20Telemetry%20%7C%20Local%20First-success?style=flat-square&logo=shield)](LICENSE)
[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-black?style=flat-square)](LICENSE)

> **The zero-backend, multi-model autonomous AI browser agent extension for Chrome, Edge, and Brave.**  
> Powered by **NVIDIA NIM, Google Gemini, OpenAI, Groq, Custom OpenAI-compatible endpoints, and local Ollama**.  
> Built with an **Apple Liquid Glass UI (4 live themes)**, **Hands-Free Voice & Neural TTS (Groq Orpheus Free AI / OpenAI `tts-1`)**, **Security-First CDP Control**, **Payment & Sensitive-Data Guards**, **Zero-Token Live Macro Recording**, **Sentinel Sound Alerts**, and an **IndexedDB Virtual Workspace**.

---

## 🎬 Feature Demo Video

[![Watch the NIM Agent v1.6.0 Launch Video](docs/media/nim-agent-promo-poster.png)](https://mohammedila812-nim.github.io/NIM_AGENT/#showcase)

<p align="center">
  <a href="https://mohammedila812-nim.github.io/NIM_AGENT/#showcase"><strong>▶ Watch on the Landing Page</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/media/nim-agent-promo.mp4"><strong>⬇ Download MP4 (1080p)</strong></a>
</p>

> *Tip: GitHub README strips inline `<video>` tags pointing at relative repo files — click the poster above to watch directly on the live landing page, or download [`docs/media/nim-agent-promo.mp4`](docs/media/nim-agent-promo.mp4).*

---

## ⚡ What Makes NIM Agent Different?

Unlike Python-heavy frameworks or cloud-hosted agent services that require external daemon processes, CDP proxies, or monthly SaaS fees, **NIM Agent runs 100% inside your real browser as a Manifest V3 extension**:

- 💎 **Apple Liquid Glass UI & 4 Live Themes:** Frosted glass chrome, floating bottom **5 + More Glass Dock** with sliding spring indicator, smooth view transitions, and 4 instant themes in the header (**Aurora Emerald**, **Liquid Cyan**, **Iris Prism**, **Solar Amber**). Respects `prefers-reduced-transparency` and `prefers-contrast`.
- 🪐 **Left-Corner Dynamic Island Widget:** Closed Shadow DOM floating progress capsule (`#nim-ambient-pill`) that stays isolated from webpage scripts — shows live progress ring, timer, expandable 5-step peek drawer, minimize chip, momentum-snapping drag, and instant Stop button.
- 🎙️ **Hands-Free AI Voice & Expressive Neural TTS:**
  - **16 kHz Bandpass-Filtered VAD (220–3800 Hz)** with a **600 ms PCM pre-roll ring buffer** (never clips opening words!), peak normalization, Whisper hallucination cleanup, language & end-pause selectors, and auto-pause/resume while tasks run or TTS speaks.
  - **Audio Command Mode:** Spoken commands automatically set `isVoiceInput: true` so the agent returns **concise 1–2 sentence plain-text replies (under 40 words)** and **automatically turns on read-aloud**.
  - **Free Neural TTS:** Defaults to **Auto (AI Neural → Natural Browser)** — automatically uses **Groq Orpheus (`canopylabs/orpheus-v1-english`, free tier: 100 req/day)** or **OpenAI `tts-1`** when a key is saved (even simultaneously alongside Gemini or another text model!), with sentence-pause prosody and smart browser-voice ranking fallback (`Online (Natural)` on Edge → Enhanced/Google → OS default).
- ⌨️ **Omnibox, `/` Slash Commands & `@` Context Mentions:**
  - Type **`nim <task>`** directly in the Chrome address bar to launch tasks from anywhere.
  - Use **`/` slash commands** and **`@tab[...]` / `@file[...]`** mentions inside Chat (incognito tabs are filtered out unless the active tab is incognito).
- ⏺️ **Zero-Token Live Workflow Recorder & Spreadsheet Workspace:**
  - Click **Record Workflow** in Tasks to record real clicks and inputs into deterministic 0-token macros (state persists in `background.ts` + `chrome.storage.session` across sidepanel closes and navigations; sensitive fields are masked as `{{SENSITIVE:<class>}}` placeholders and prompted via a **Liquid Glass masked password modal** on replay).
  - View/edit CSV & JSON datasets in an interactive spreadsheet grid inside **Files**, with CWE-1236 CSV formula neutralization and Zip-Slip-safe ZIP export.
- 🔧 **Security-First DevTools (CDP) Control:** Single chokepoint (`cdp-session.ts`) with strict opt-in `devtoolsEnabled` toggle, default `T1` ceiling, Capability Tiers `T0–T3`, TOCTOU `expectedPayloadHash` binding on mutations, `Fetch.requestPaused` mock fulfillment, automatic undo snapshots (recorded strictly after success), and HITL diff approvals.
- 🤖 **Specialist Sub-Agents, Swarms & Deep Research:** Delegate coding/debugging/analysis to dedicated models with tab mutating locks, CostGuard budget enforcement, and `<untrusted_external_content>` quarantine.
- 🎭 **Prompt-to-Playwright Generator:** Export any trace into hardened **TypeScript** or **Python** Playwright tests in 1 click (safe escaping, allowlisted wait states, clamped pixels, sensitive value redaction).
- 🔔 **Sentinel Change Detector with Sound Alerts:** Zero-token page monitoring with customizable chime presets (`chime`, `double`, `muted`), delayed audio close so chimes finish on `stopAfterChange`, scoped selector isolation, and sensitive input redaction.
- 🚀 **Universal Multi-Provider LLM Support:** Switch seamlessly between **NVIDIA NIM**, **Google Gemini**, **OpenAI**, **Groq**, **Custom OpenAI-compatible** endpoints, and offline **local Ollama** (`http://localhost:11434`).

---

## 📊 Competitive Matrix: How NIM Agent Compares

| Feature / Capability | **NIM Agent** (v1.6.0) | **Browser-Use** | **Stagehand** | **MultiOn** |
| :--- | :---: | :---: | :---: | :---: |
| **Runtime Architecture** | **In-Browser MV3 Extension** (Zero Backend) | Python CLI / Local Daemon | Node.js / Playwright SDK | Cloud Service / SaaS API |
| **Direct Session Reuse** | ✅ **Uses your existing cookies & logins** | ❌ Blank browser profile | ❌ Blank browser context | ❌ Remote cloud proxy |
| **Hands-Free Voice + Neural TTS** | ✅ **Bandpass VAD + Groq Orpheus Free TTS** | ❌ None | ❌ None | ❌ None |
| **Sensitive/Payment Field Guard** | ✅ **Masked HITL + Provenance + Ledger** | ❌ None | ❌ None | ⚠️ Cloud policy |
| **Zero-Token Macro Recorder** | ✅ **Live recorder + Domain bounds** | ❌ No | ❌ No | ❌ No |
| **Prompt-to-Playwright Export** | ✅ **Built-in (1-Click TS & Python)** | ❌ No | ❌ No | ❌ No |
| **In-Browser Virtual Workspace** | ✅ **IndexedDB VFS + CSV Grid + ZIP** | ❌ Host OS writes | ❌ None | ❌ Cloud dashboard |
| **Prompt Injection Defense** | ✅ **XML Structural Quarantine** | ⚠️ Basic prompt | ⚠️ Basic prompt | ⚠️ Cloud moderation |
| **Local Offline LLMs** | ✅ **Ollama (`localhost:11434`)** | ✅ Ollama supported | ⚠️ Manual config | ❌ Cloud only |
| **Telemetry & Privacy** | 🔒 **Zero Telemetry / Local First** | 🔒 Local | 🔒 Local | ❌ Transmitted to cloud |

---

## 🚀 Quickstart Guide

### Option 1: 1-Click Install from GitHub Releases (Fastest)
1. Download the latest pre-built `nim-agent-1.6.0-chrome.zip` from [**Releases**](https://github.com/mohammedila812-NIM/NIM_AGENT/releases).
2. Unzip it into any folder on your computer.
3. Open Chrome, Edge, or Brave and go to `chrome://extensions`.
4. Enable **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select the unzipped folder.
6. Press **`Alt + Shift + N`** on any webpage to open the NIM Agent Side Panel.

### Option 2: Build from Source
**Prerequisites:** Node.js 18+ and npm.

```bash
git clone https://github.com/mohammedila812-NIM/NIM_AGENT.git
cd NIM_AGENT
npm install

# Build Chrome MV3 extension -> .output/chrome-mv3
npm run build

# Run checks & tests
npm run type-check
npm run lint
npm test
npm run test:e2e -- e2e/security/sensitive-ui-e2e.spec.ts
```

Load `.output/chrome-mv3` into `chrome://extensions` via **Load unpacked**.

---

## 📖 How to Use Every Feature

### 1. Connect LLM & Optional Free AI Voice (Works Simultaneously!)
Open **Settings** (gear icon):
- Pick your primary text/reasoning provider: **NVIDIA NIM**, **Google Gemini**, **OpenAI**, **Groq**, **Custom** (base URL strictly isolated to custom mode), or **Ollama** (`http://localhost:11434`).
- **Pro tip — Gemini for reasoning + Groq Free for human voice:** Text generation and TTS are decoupled. Save your Gemini key under **Google Gemini** (active provider) and save a free Groq key under **Groq** — NIM Agent will use Gemini for tasks and automatically speak replies with **Groq Orpheus (`canopylabs/orpheus-v1-english`)**!

### 2. Hands-Free Voice Mode
1. Click the **Microphone button** in Chat to start continuous listening.
2. Adjust **Lang**, **Pause** (`0.9s` / `1.2s` / `2.0s`), and **Voice** (`Auto (AI Neural → Natural)`, Groq Orpheus voices, OpenAI `tts-1`, or ranked browser voices) right inside the clean 2-row voice bar.
3. Click **Test** to preview your voice instantly.
4. Speak a command — NIM Agent detects it as an audio command, executes full browser actions underneath, keeps the final reply short (**1–2 sentences, under 40 words**), and automatically reads it aloud (pausing the mic while speaking and resuming once finished).
   - *Best free unlimited browser-only voice:* Run in **Microsoft Edge** where built-in **Online (Natural)** voices (marked with `★`) need no API key or quota.

### 3. Omnibox, Slash Commands & Context Mentions
- Address bar: type `nim` + `Tab` + your instruction (opens the side panel synchronously and runs on the active tab).
- In Chat: type `/` for quick workflow templates, or `@` to attach open tab context or VFS workspace files.

### 4. Zero-Token Live Macros & Custom Workflow Cards
- Open **Tasks → Record Workflow**, perform your steps on any webpage, click **Stop**, review every step and its **Allowed Domains**, and click **Confirm & Save**.
- Replay runs deterministically with **0 LLM tokens**. Sensitive fields store `{{SENSITIVE:<class>}}` placeholders and pop up a **Liquid Glass masked password modal** on replay without ever saving secrets back to storage.
- Save any frequently used prompt as a **Custom Workflow Card** on the Chat home screen.

### 5. Sentinel Watch Alerts
- Open **Watch** (or ask the agent *"watch this page for price drops / new messages"*).
- Choose alert sound presets (`chime`, `double`, or `muted`) and test the sound directly.
- Autonomous `auto_act` watches require explicit HITL approval on creation and fail closed without it.

### 6. Virtual Workspace, Spreadsheet Grid & Coding Space
- Open **Files** to browse `/notes`, `/research`, `/code`, and `/data`, inspect CSV/JSON files as interactive spreadsheets, or export a **ZIP archive** / **Markdown dossier** / **GitHub Gist**.
- Open **Coding Space** to write/generate and run JavaScript in a zero-network CSP sandbox or preview HTML safely inside a CSP-isolated `srcDoc` iframe.

### 7. Prompt-to-Playwright Export & DevTools (CDP)
- Open **Trace → Export Playwright** after any run to download hardened **TypeScript** or **Python** E2E scripts.
- Toggle **DevTools (CDP) Control** explicitly in Settings (default ceiling `T1`, max `T3`) for live DOM/CSS/network inspection and hash-bound edits with undo rollback.

### Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + N` | Open / focus the NIM Agent Side Panel |
| `nim <prompt>` (Address bar) | Launch task directly via Omnibox |
| `Escape` | Immediate kill-switch (aborts stream, sub-agents, CDP) |
| `Enter` / `Shift + Enter` | Send prompt / newline (finishes active utterance in voice mode) |

---

## 🔒 Privacy & Security Model

NIM Agent is built around fail-closed boundaries, process isolation, and honest local-first disclosures:

- **Zero Extension Telemetry:** No analytics, beacons, or third-party event tracking.
- **Data Transit Boundary:** Cloud LLM requests (NIM, Gemini, OpenAI, Groq, Custom) send only the text/DOM/images needed for your task directly over HTTPS. With local **Ollama**, reasoning stays 100% on-device. When using Groq/OpenAI neural TTS, only the spoken reply text is sent to that audio endpoint.
- **Local Storage (Unencrypted):** API keys, tasks, VFS files, macros, audit logs, and knowledge graph data reside unencrypted inside your local Chromium extension profile (`chrome.storage.local` / IndexedDB), protected by Chromium's OS profile & extension sandbox.
- **Sensitive-Field & Payment Guard (SG-01–SG-11):** Multi-attribute classifier covers cards, CVV/expiry, bank/routing numbers, IBAN/SWIFT, UPI/VPA, crypto wallets, PIN/OTP, government IDs, and passwords. Every write requires HITL approval with masked display and deterministic provenance (`USER_TYPED` vs `UNKNOWN_EXTERNAL`, requiring double confirmation for unverified sources). Capture channels redact values and mask sensitive inputs before screenshots.
- **Prompt-Injection Defense:** Strict XML `<untrusted_external_content>` isolation (with attribute escaping and internal delimiter tag stripping), system-channel quarantine (`MEM-01`), fail-closed JSON parse quarantine handling, and passive entity extraction **OFF by default** (`MEM-02`).
- **Incognito Hard Stop (`MEM-03`):** Blocks persistent writes to `chrome.storage.local`, `chrome.storage.session`, and IndexedDB across all writers in incognito windows (failing closed on detection errors).
- **Origin & Protocol Hardening:** Extension-origin verification on `HITL_RESPONSE`, `AGENT_RESUME`, `sidepanel-stream` ports, and macro recording controls; `ws:`/`wss:` + auth-token checks on bridge schemas; `http/https`-only Swarm/notification URLs; `www.`-normalized domain allowlisting; strict `devtoolsEnabled !== true` opt-in.
- **CSV, VFS, ZIP & Sandbox Hardening:** CWE-1236 CSV formula neutralization; VFS path normalization (`..`, `\0`, `//`), backup schema/size limits (5,000 files / 10 MB), and explicit `QuotaExceededError` surfacing; Zip-Slip prevention; zero-network JS sandbox + CSP-isolated HTML preview.
- **MV3 Reliability:** `agentStartMutex` preventing concurrent task races, offscreen keepalive document strictly during active runs, automatic port `onDisconnect` reconnect, task-ID filtering on step updates, and checkpoint `originalTimestamp` + `StoredTask` pause sync.

---

## 🧪 Testing & Verification

Latest verified suite results:

```bash
# TypeScript type check — 0 errors
npx tsc --noEmit

# ESLint check — 0 errors, 0 warnings
npm run lint

# Vitest unit & integration suite — 61/61 files, 506/506 tests passed
npm test

# Production MV3 build — .output/chrome-mv3 (1.41 MB, includes offscreen keepalive)
npm run build

# Playwright real-Chromium E2E (Payment Guard, HITL, Masked Macro Modal) — 3/3 passed
npm run test:e2e -- e2e/security/sensitive-ui-e2e.spec.ts
```

---

## 📋 Release History

### v1.6.0 — Liquid Glass UI, Voice Neural TTS, Security Hardening & Batch B Reliability *(Current)*
- **Apple Liquid Glass UI & 4 Live Themes:** Redesigned frosted glass chat/cards, 5+More floating Glass Dock, sliding spring indicator, live theme switcher (**Emerald / Cyan / Iris / Amber**), and `prefers-reduced-transparency` / `prefers-contrast` support.
- **Dynamic Island Widget:** Closed Shadow DOM floating progress capsule (`#nim-ambient-pill`) with progress ring, timer, 5-step peek drawer, drag-snap momentum, and Stop button.
- **Audio Command Mode & Free Neural TTS:** `isVoiceInput` end-to-end detection for concise 1–2 sentence spoken replies, automatic read-aloud with mic pause/resume, **Groq Orpheus (free tier)** & **OpenAI `tts-1`** neural speech with sentence-pause prosody, smart English voice ranking (fixing `en-IN` robotic fallbacks), and a clean non-overlapping 2-row voice bar.
- **Unique Productivity Features:** `nim` Omnibox launcher, `/` slash commands & `@tab`/`@file` context mentions, Zero-Token Live Macro Recorder (background session persistence + Liquid Glass masked replay modal), CSV/JSON spreadsheet grid, Custom Workflow Cards, and Sentinel sound presets.
- **Full-Codebase Audit Fixes & MV3 Hardening:** Fixed 60+ verified audit findings across `background.ts`, `port-manager.ts`, `protocol.ts`, `SettingsPanel.tsx`, `ResearchPanel.tsx`, `subagent-runner.ts`, `tool-dispatcher.ts`, `react-loop.ts`, `prompts.ts`, `quarantine.ts`, `cdp-session.ts`, `devtools/tools.ts`, `screenshot.ts`, `specialist-registry.ts`, `swarm/coordinator.ts`, `deep-research.ts`, `streaming.ts`, `client.ts`, `model-registry.ts`, `speech.ts`, `vfs.ts`, `exporter.ts`, `playwright-generator.ts`, `table-parser.ts`, `table-extractor.ts`, `change-detector.ts`, `CodingSpacePanel.tsx`, `macro-executor.ts`, `checkpoint.ts`, and `App.tsx`; added MV3 `agentStartMutex` and `offscreen` keepalive document.
- **Sensitive-Data & Memory Protections (SG-01–SG-11, MEM-01–MEM-04):** Multi-class sensitive input detection, masked HITL with value provenance and double-confirmation, capture-channel redaction & screenshot masking, persistent write ledger, system-channel quarantine, passive entity extraction OFF by default, incognito hard stop, and macro domain allowlisting.

### v1.5.0 — Security Hardening, Honesty & Reliability
- Zero-network code runner CSP sandbox, XSS-free page telemetry, CDP scheme lockdown, CSS undo snapshots, 100 KB–500 KB CDP result caps, ESC kill-switch, XML quarantine across 63 tools, dynamic CostGuard pricing, and 4-repeat loop breaker.

### v1.4.2 — Open-Source Superpowers & Architectural Decomposition
- Prompt-to-Playwright generator, Whisper dictation, Reels autopilot, Mind2Act salience ranking, ambient pill, Action Gallery, ZIP/Gist exporter, Ghost Cursor, and modular `ReActLoopController` / `ToolDispatcher` / `TriadCoordinator` architecture.

### v1.4.1 — Indestructible Browser Actuation
- SVG/icon click ladder traversal, occlusion detection, framework-resilient synthetic typing, and dual-frame settle gate.

### v1.4.0 — Virtual Workspace & Deep Research
- IndexedDB Virtual File System, Timed Deep Research sessions, and Sandboxed Coding Space.

---

## 👥 Community & Contributions

Contributions, bug reports, and feature ideas are welcome!
- **Issues & Discussions:** [GitHub Issues](https://github.com/mohammedila812-NIM/NIM_AGENT/issues)
- **Author:** **Mohammed Ali** ([@mahamadali210](https://instagram.com/mahamadali210))
- **Repository:** [https://github.com/mohammedila812-NIM/NIM_AGENT](https://github.com/mohammedila812-NIM/NIM_AGENT)

---

## 📄 License

Distributed under the [PolyForm Noncommercial License 1.0.0](LICENSE).  
For commercial licensing inquiries, please contact the maintainer.
