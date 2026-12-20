# Changelog

All notable changes to NIM Agent are documented here.

## v1.6.0 — 2026-12-20

### 💎 Liquid Glass UI, Neural Voice TTS, Productivity Features & Full-Audit Hardening

- **Apple Liquid Glass UI & 4 Live Themes:** Redesigned frosted glass chrome, floating bottom 5+More Glass Dock with sliding spring pill, live theme switcher (**Aurora Emerald**, **Liquid Cyan**, **Iris Prism**, **Solar Amber**), and `prefers-reduced-transparency` / `prefers-contrast` support.
- **Left-Corner Dynamic Island Widget:** Closed Shadow DOM floating progress capsule (`#nim-ambient-pill`) isolated from host scripts, featuring progress ring, timer, expandable 5-step peek drawer, minimize chip, momentum-snapping drag, and instant Stop button.
- **Audio Command Mode & Free AI Neural TTS:**
  - `isVoiceInput` detection end-to-end across Chat, protocol, background, and ReAct loop — triggers concise 1–2 sentence plain-text replies (under 40 words) and automatic read-aloud with continuous mic pause/resume.
  - Added **Groq Orpheus (`canopylabs/orpheus-v1-english`, free tier)** & **OpenAI `tts-1`** neural speech synthesis (works simultaneously with Gemini or any text provider) plus ranked natural browser voices (`Online (Natural)` on Edge → Google/Enhanced → OS default), fixing robotic `en-IN` fallbacks and splitting sentences with natural prosody pauses.
  - 16 kHz bandpass-filtered VAD (220–3800 Hz), 600 ms PCM pre-roll ring buffer, Whisper hallucination cleanup, `runGeneration` guard, capped utterance PCM buffer (45s), `captionRestartTimer` cleanup, and a clean non-overlapping 2-row voice bar with **Test** preview button.
- **Unique Productivity Superpowers:** `nim` Omnibox launcher, `/` slash commands & `@tab`/`@file` context mentions, Zero-Token Live Macro Recorder (state persisted in `background.ts` + `chrome.storage.session` across sidepanel closes/navigations, with Liquid Glass masked replay modal), interactive CSV/JSON spreadsheet grid, Custom Workflow Cards, and Sentinel sound alert presets.
- **Full-Codebase Audit Fixes & Batch B MV3 Reliability:**
  - Enforced extension-origin checks on `HITL_RESPONSE`, `AGENT_RESUME`, `sidepanel-stream` ports, and macro control messages; tightened `BridgeConnectSchema` and `ConversationTurnSchema`.
  - Populated `scopeDomains` from starting tab hostname, resolved live hostname for `validateSensitiveWrite`, failed closed on autonomous guards (`press_key`, `fill_form`, `act_on_element`, `watch_page_changes auto_act`), removed sub-agent HITL bypass, fixed checkbox double-toggle.
  - Tightened CDP default ceiling to `T1` and opt-in `devtoolsEnabled !== true`; wired `expectedPayloadHash` across mutating CDP tools; added `Fetch.requestPaused` mock fulfillment; hardened `trusted_type` with live element + value classification; moved `editStyles` undo snapshot strictly after success.
  - Enforced CostGuard & `<untrusted_external_content>` quarantine across Swarm & Sub-Agent extraction; restricted Swarm/notification URLs to `http/https`; fixed `deep-research.ts` stateful `/g` regex.
  - Fixed incremental SSE streaming, EOF buffer flush, `reader.cancel()`, and 4xx non-retry; tightened `model-registry.ts` vision regexes; neutralized CWE-1236 CSV formulas; hardened VFS normalization/schema validation/`QuotaExceededError`, Zip-Slip protection, and Playwright export escaping.
  - Fixed Sentinel `stopAfterChange` audio chime premature teardown & scoped selector isolation; fixed `CodingSpacePanel` infinite seed recursion & added `srcDoc` CSP; normalized `www.` in `macro-executor.ts`.
  - Added MV3 `agentStartMutex`, `offscreen` keepalive document strictly during active runs, automatic port `onDisconnect` reconnect, task-ID step filtering, and checkpoint `originalTimestamp` + `StoredTask` pause sync.
- **Verification:** `tsc=0`, `eslint=0`, **61/61 Vitest files (506/506 tests)**, **3/3 Playwright real-Chromium E2E tests**, `wxt build` **1.41 MB**.

### 🛡️ Phase 2 Consolidated Hardening: Sensitive-Data Guard, Memory Protection & Defense-in-Depth

- **Sensitive Field & Payment Guard (SG-01 — SG-05, SG-10):**
  - Unified multi-attribute input classifier for card numbers, CVVs, expiration dates, bank accounts, routing/sort codes, IBANs, SWIFT/BICs, UPI/VPA IDs, crypto wallets, PINs, OTP/2FA codes, and government IDs.
  - Mandatory Human-In-The-Loop approval before filling any sensitive field, displaying the classified field class and masked value (`•••• •••• •••• 1234`).
  - Value provenance tracking: distinguishes `USER_TYPED` from `UNKNOWN_EXTERNAL` sources. Enforces a mandatory secondary verification checkbox before filling unverified or external payment values.
  - End-to-end verified in real Chromium across full React sidepanel UI and checkout pages (`e2e/security/sensitive-ui-e2e.spec.ts`).
- **Capture-Channel Leak Elimination & Visual Masking (SG-06):**
  - Replaces filled sensitive values with `[REDACTED <class>, N chars]` across all text capture and perception tools (`read_page`, `dom_reader`, `state_inspector`, `form_filler`, `table_extractor`, compact AX-trees).
  - Injects high-contrast black overlay masks on sensitive DOM elements prior to taking screenshots (`captureViewport`, Set-of-Marks, visual diffs) and cleanly restores DOM state in a finally block.
- **Persisted User-Input Redaction & Chat Privacy Notice (SG-07):**
  - Redacts Luhn-valid card numbers, IBANs, and crypto wallet addresses in persisted tasks, checkpoints, and session stores.
  - Added chat input privacy warning: *"Do not paste passwords or real payment details into prompts."*
- **Persistent Sensitive Write Ledger & Submit Warning (SG-03, SG-09):**
  - Maintains a session-scoped write ledger in `chrome.storage.session` tracking all sensitive field writes across service worker lifecycles.
  - Double-confirms any destructive submission action (e.g. clicking "Pay Now" or "Submit Order") with an itemized summary of sensitive values entered during the session.
- **Macro Replay Protection (SG-11):**
  - Automatically parameterizes sensitive values as `{{SENSITIVE:<class>}}` tokens when persisting macros.
  - Pauses replay on sensitive steps, prompting the user interactively without persisting secrets to storage.
- **System Channel Quarantine & Rolling Memory Hardening (MEM-01):**
  - Completely isolated the LLM `role: 'system'` channel from untrusted dynamic memory, session summaries, and VFS file names.
  - Injected prior turn summaries and workspace context exclusively as subordinate `role: 'user'` messages quarantined within `<untrusted_external_content source="prior_conversation_summary">` tags with explicit instruction-subordination preambles.
  - Hardened the conversation summarizer to treat dialogue strictly as data, and added an injection pattern scanner gate that falls back to deterministic truncation if indirect injection patterns are detected.
- **Knowledge Graph Anti-Poisoning & Passive Extraction Governance (MEM-02):**
  - Set passive entity extraction to default **OFF**; added an explicit opt-in toggle and "Clear Graph" control in Settings.
  - Demarcated all web-extracted graph nodes as `[web-derived, unverified]` across graph query returns.
  - Added code-level validators to `knowledge_graph_add` and `knowledge_graph_relate` rejecting any attempt by the agent or LLM to write user preferences, security approvals, permissions, or payment routing destinations.
- **Incognito Hard Stop Across All Persistent Storage Writers (MEM-03):**
  - Enforced a hard stop across all persistent writers when active in an incognito tab: zero writes to `chrome.storage.local` or `chrome.storage.session` for tasks, macros, research notes, checkpoints, watch targets, DevTools audit logs, and cross-session recall.
  - Guaranteed that the Virtual File System (VFS) and Knowledge Graph operate strictly in ephemeral memory without touching IndexedDB.
  - Added an in-panel notification banner in `ChatPanel.tsx`: *"Incognito: Nothing is saved. Memory, notes, logs & file storage are disabled."*
- **Macro Safety, Domain Allowlisting & Boundary Controls (MEM-04):**
  - Enforced domain allowlist extraction (`allowedDomains`) from recorded macro step URLs with active tab domain fallback.
  - Enforced that `macro-executor.ts` halts replay and requires Human-In-The-Loop approval whenever an action targets an unexpected off-domain URL.
  - Restricted self-healing (`validateSelfHealProposal`) strictly to DOM selector adaptation on the same domain; forbidden from mutating action tool types or navigating across domains.
- **Zero-Network Code Runner Sandbox (SEC-02):**
  - Strict Content Security Policy meta tag (`default-src 'none'`) and neutralized network primitives (`fetch`, `XHR`, `WebSocket`, `EventSource`, `Image`, `Worker`) in the sandbox iframe, verified against 31 exfiltration vectors in real Chromium.

## v1.5.0 — 2026-11-02

### 🛡️ Phase 2 Batch A: Security, Correctness, and Architectural Hardening

- **Code Runner CSP Sandbox (SEC-02):** Enforced a zero-network Content Security Policy meta tag (`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`) and neutralized network primitives (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `Image`, `Worker`) in the sandbox iframe.
- **XSS Elimination in Page Effects (SEC-03):** Eliminated all unescaped `innerHTML` assignments in the in-page floating status pill and ghost cursor intent badges; built all dynamic HUD elements with `document.createElement()` and `textContent`.
- **CDP Capability Tier & Scheme Lock (SEC-05):** Forbade `file:`, `javascript:`, `blob:`, and UNC paths from DevTools attachment; locked `Runtime.evaluate` tier bypass behind a strict `internalReadOnly` check restricted to known safe expressions so arbitrary agent or LLM expressions can never bypass T0/T1 restrictions.
- **Best-Effort Undo Snapshots (COR-01):** Implemented genuine CSS style rollbacks using `CSS.setStyleTexts` alongside existing `DOM.setOuterHTML` rollbacks, with honest diagnostic failure reporting.
- **CDP Result Size Cap & Truncation (COR-02):** Enforced 500 KB (`MAX_RESULT_BYTES`) truncation on DevTools Protocol results with informative agent truncation markers instead of throwing unexpected exceptions.
- **ESC Kill-Switch (COR-03):** Bound the Escape key in both the side panel and active page content script (active only during running agent tasks) to immediately abort active reasoning streams, cancel sub-agents, and detach the Chrome debugger (does not intercept while focus is in native browser chrome/omnibox).
- **Comprehensive XML Content Quarantine (SEC-04):** Verified and enforced `<untrusted_external_content>` demarcation across all 63 external/DOM tools. Added automated registry exhaustiveness tests and resolved inverted `(source, content)` parameters in `trimAndWrap` and `specialist-runner.ts`.
- **Dynamic CostGuard Token Pricing (COR-04):** Replaced static $0.50/M pricing with per-model dynamic rates separating input and output token pricing, with character-based fallback estimation for providers returning no token usage. Wired CostGuard budget checks and usage recording into Deep Research sessions and Specialist sub-agents.
- **Hard Action Loop Breaker (REL-03):** Enforced an automatic circuit breaker that halts the ReAct agent loop and returns an informative diagnostic message when 4 consecutive identical actions are dispatched without state progression.
- **Lint Cleanup & Code Hygiene (COD-02):** Resolved all `@typescript-eslint/ban-types` errors and pruned dead imports and variables across the test and production codebase.
- **Documentation & Claim Honesty (DOC-01 / DOC-02):** Synchronized version 1.5.0, updated passing test counts (364 tests across 45 files), clarified storage sandboxing in `chrome.storage.local`, and articulated the exact privacy and transit boundaries in the README.

## v1.4.1 — 2026-10-04

### 🛡️ Basic Features Reinforcement — Indestructible Browser Actuation

This release hardens every core browser-actuation primitive to match or exceed the reliability of
leading browser-automation frameworks (Stagehand, Skyvern, browser-use, Anthropic Computer Use).
No user-visible API changes — every improvement is backwards-compatible.

---

#### ⚡ Phase 1 — Indestructible Clicker (`clicker.ts`)

- **SVG / Icon Ladder** — `resolveInteractiveContainer()` climbs the DOM hierarchy from `path`, `svg`,
  `span`, or icon elements up to the nearest actionable ancestor (`button`, `a`, `[role="button"]`),
  eliminating silent click misses on icon-only buttons.
- **Disabled Guard** — `isElementDisabled()` checks both the native `disabled` attribute and
  `aria-disabled="true"` before every click; returns a descriptive error instead of silently failing.
- **Occlusion Detection & Bypass** — `isElementOccluded()` uses `document.elementFromPoint()` to
  detect sticky headers and modal overlays covering the target; automatically scrolls 90 px up and
  retries before reporting occlusion.
- **Coordinate Fallback** — New `clickAtCoordinates(x, y)` function enables canvas, map, and
  custom-widget clicks by screen position (pair with `screenshot` Set-of-Marks badges).
- **Checkbox Double-Toggle Fix** — Removed manual `checked` assignment; native `click()` now handles
  the toggle, with a single `input` event fired for framework listeners (React, Vue, Angular).
- **Return Type** — `clickElement()` now returns `{ success: boolean; error?: string }` instead of
  `void` for structured error propagation.

#### ⌨️ Phase 1 — Framework-Resilient Typer (`typer.ts`)

- **Full Keyboard Event Pipeline** — Every keystroke now dispatches `keydown → keypress → native
  value setter → InputEvent('input', { inputType: 'insertText' }) → keyup → change`, making React /
  Vue / Angular controlled-input state machines react correctly.
- **`TypeOptions` Interface** — New `mode: 'replace' | 'append' | 'prepend'` option to preserve or
  extend existing field values without clearing.
- **`submitWithEnter`** — Dispatches Enter key events and calls `form.requestSubmit()` (with
  `dispatchEvent` fallback) — ideal for Google / Bing / site-specific search bars that submit on Enter.

#### 🧭 Phase 2 — Safe Navigator (`navigator.ts`)

- **URL Normalization** — `normalizeNavigationUrl()` auto-prepends `https://` to bare domains, blocks
  `javascript:`, `data:`, `vbscript:`, and `file:` schemes, and validates with `new URL()`.
- **Replaced Fixed Timeout Settle** — Removed the 800 ms `setTimeout` fallback; navigation now waits
  for `waitForPageSettled()` (network idle gate).

#### 🎭 Phase 2 — Dual-Frame Settle Gate (`settle-gate.ts`)

- **Double `requestAnimationFrame` Finish** — The `finish()` callback in `waitForPageSettled` now
  waits through two animation frames, ensuring CSS transitions, layout reflows, and async state
  hydration have fully completed before the agent proceeds.

#### 👁️ Phase 3 — Occlusion-Aware Perception (`engine.ts` — `read_page`)

- **Viewport Annotations** — Every interactive element is now tagged with one of `[in-viewport]`,
  `[below-fold]`, or `[above-fold]` based on live `getBoundingClientRect()` measurements.
- **Occlusion Tags** — Elements covered by sticky headers or modals receive `[occluded]` via
  `elementFromPoint()` cross-check.
- **Disabled Tags** — Elements with `disabled` or `aria-disabled="true"` receive `[disabled]`.
- **Embedded Iframe Detection** — A new `EMBEDDED IFRAMES` section in `read_page` output lists all
  accessible iframe URLs so the agent can decide when to switch to `act_on_element` or
  `eval_page_script`.

#### 📋 Phase 3 — Form Filler Upgrade (`form-filler.ts`)

- **`setNativeValue()` Keyboard Pipeline** — Form filler now fires the same full keyboard event
  sequence as the typer, ensuring React-managed form fields register value changes correctly.

#### 🔧 Phase 3 — `act.ts` Primitive Upgrades

- **`ActOptions`** extended with `submitWithEnter` and `coordinates`.
- `click` branch: SVG container resolution, disabled check, and coordinate support added.
- `type` branch: native setter + full keyboard pipeline + `requestSubmit()` wired in.

#### 🗂️ Schema & Tool Declaration Alignment

- `ClickSchema`: new optional `coordinates: { x: number; y: number }` field.
- `TypeSchema`: new optional `submitWithEnter: boolean` and `mode: 'replace' | 'append' | 'prepend'`.
- `ActOnElementSchema`: new optional `submitWithEnter` and `coordinates`.
- `AGENT_TOOLS` (`index.ts`): `click_element`, `type_text`, and `act_on_element` declarations updated.

#### 🗺️ Phase 4 — Tool Routing Decision Matrix (`prompts.ts`)

- Added **`### 🗺️ TOOL ROUTING PRIORITY MATRIX`** section to `AGENT_SYSTEM_PROMPT`:
  - Per-situation routing table for clicking, typing, page reading, navigation, and research.
  - Explains how to react to every `read_page` annotation tag (`[occluded]`, `[disabled]`,
    `[below-fold]`, `[in-viewport]`, `EMBEDDED IFRAMES`).
  - Establishes `knowledge_graph_query → web_search` priority chain.
  - Specifies `submitWithEnter` and `coordinates` usage patterns.

#### 🧪 Phase 5 — Verification

- **136 tests across 29 test files** — all passing (`npx vitest run`).
- **Zero TypeScript errors** (`npm run compile` → exit 0).
- **Production build** — `.output/nim-agent-1.4.1-chrome.zip` (1.44 MB).

---

## v1.4.0 — 2026-10-02

### 🗂️ In-Browser Virtual Workspace, Coding Space & Autonomous Agent Intelligence

- **🗂️ NIM Virtual Workspace (VFS):**
  - Built an IndexedDB-backed Virtual File System (`src/lib/workspace/vfs.ts`) providing private, persistent, offline-capable in-browser storage.
  - Full file & folder hierarchy with default directories: `/notes/`, `/research/`, `/code/`, `/data/`, and `/trash/`.
  - Added agent workspace tools: `workspace_create_file`, `workspace_append_file`, `workspace_read_file`, `workspace_list_files`, `workspace_delete_file`, and `workspace_search`.
  - New **WorkspacePanel** UI: folder navigator, markdown viewer, monospace editor, full-text search, file download, and full workspace JSON backup/restore.

- **🔬 Timed Deep Research Engine ("Unstoppable Web Crawler"):**
  - Autonomous multi-site web crawler (`src/lib/agent/deep-research.ts`) that explores the open web continuously until user's timer expires (e.g. 1m, 2m, 5m, 10m, 30m).
  - **Simultaneous Live Note-Taking:** Streams live findings and quotes into `/research/<topic>/live_notes.md` in real-time as pages are crawled.
  - Automatically synthesizes an **Executive Dossier** (`EXECUTIVE_REPORT.md`) with comparative matrix, deep-dive chapters, and citation index upon timer expiration.
  - Upgraded **ResearchPanel** into a Mission Control HUD with countdown timer, live status ticker, live notes stream, and workspace dossier browser.

- **💻 NIM Coding Space:**
  - Dedicated developer environment tab in the side panel (`CodingSpacePanel.tsx`).
  - Monospace code editor with line numbers, Tab key indentation, and syntax support for JS, HTML, Python, and JSON.
  - **In-Browser Sandboxed Runner:** Executes JavaScript in an isolated sandbox with console interception (`log`, `warn`, `error`, `return`) and execution timeout protection.
  - **Live Web App Preview:** Sandboxed `<iframe>` with instant live rendering for HTML/CSS/JS frontend prototypes.
  - **AI Coding Assistant:** Generate, refactor, and debug scripts saved directly into `/code/`.

- **🧠 Lifelong Conversational Session Memory & Auto-Summarizer:**
  - Built `src/lib/agent/session-memory.ts` to preserve dialogue context, discovered facts, and user preferences across turns.
  - Automatically compresses older conversation turns into high-density rolling memory while retaining recent dialogue verbatim, eliminating token explosion and amnesia.

- **⚡ Full Autonomous Proactivity (Upgraded System Prompts):**
  - Overhauled `AGENT_SYSTEM_PROMPT` in `src/lib/agent/prompts.ts` with autonomous decision-making heuristics.
  - The agent proactively saves research to `/research/`, scripts to `/code/`, notes to `/notes/`, and tables to `/data/` without requiring user micro-direction.
  - Connects seamlessly to earlier context across follow-up queries.

### 🚀 Pure Autonomous AI Browser Agent Transformation

- **Decommissioned Desktop Subsystems:** Removed all legacy Python desktop subsystems, root runners (`run.py`, `run.bat`), and temporary runner scripts.
- **Removed Local WebSocket Bridge:** Completely decoupled the browser extension from the local `ws://127.0.0.1:7432` bridge and removed `'http://127.0.0.1:7432/*'` from host permissions in `wxt.config.ts`.
- **Pure Browser Extension Architecture:** Clean standalone Manifest V3 extension for Chrome, Edge, Brave, Opera, and Firefox Add-on.
- **Autonomous In-Browser ReAct Loop:** Enhanced DOM reader, numeric element tagging, multi-field form filling (`fill_form`), and download exports.
- **Background Watch Engine:** Alarm-driven background monitors with native browser notifications for price drops and stock changes.
- **Privacy & Security:** All API keys and session memories remain strictly sandboxed in local browser extension storage with zero telemetry.
- **Refreshed Documentation & Portal:** Replaced all hybrid desktop references across `README.md`, `USER_GUIDE.md`, `website/index.html`, and `website/js/app.js` with pure browser agent documentation and simulators.


### 🎙️ Voice & Speech System (Feature 6 — Privacy-First STT with True Barge-In)

- **TTS Audio Fix:** Replaced broken PowerShell COM `wmplayer.ocx` subprocess with in-process **`pygame.mixer`** playback — sub-10ms startup, zero subprocess overhead. Voice now actually speaks.
- **New `src/voice/vad.py`:** Continuous 16kHz real-time Voice Activity Detection using `sounddevice` + `webrtcvad`. Auto-calibrates ambient room noise floor on startup (first 600ms) and debounces speech onset across multiple frames to eliminate false triggers from keyboard clicks and background noise.
- **New `src/voice/stt.py`:** Privacy-first local Speech-to-Text engine transcribing raw 16kHz PCM audio buffers to text using `SpeechRecognition` with async executor delivery.
- **Upgraded `src/voice/barge_in.py`:** Coordinated `BargeInController` links VAD, STT, TTS, and `AgentOrchestrator`. When you speak mid-response: (1) TTS audio cuts in < 15ms, (2) running LLM stream and tools cancelled if and only if a task is active, (3) your speech is transcribed and routed as the new goal.
- **New voice CLI commands:** `/mic on` / `/mic off` (ambient listening), `/listen` (single-phrase capture), `/persona <name>` (switch neural voice), `/voice <text>` (speak).
- **New voice tools registered in agent:** `speak_text`, `listen_voice`, `toggle_voice_input`, `set_voice_persona`.
- **Voice personas:** JARVIS (`en-US-GuyNeural`), FRIDAY (`en-US-AriaNeural`), Christopher, Jenny, Sonia, Ryan.

### 🖥️ Desktop HUD Redesign (Stitch Cyberpunk Acrylic Design System)

- **New 5-part modular layout** based on StitchMCP-generated cyberpunk glassmorphic design:
  - **Top Telemetry Header:** Animated reactor orb, `NIM_AGENT_OS // v1.1_STABLE` brand, `GEMINI FLASH [ONLINE]` provider badge, live `SYS_RES: CPU % | RAM MB` (polled via `psutil`), and prominent red **`⏻ ESC CANCEL`** kill-switch button.
  - **Left Subsystem Quick-Dock:** One-click icons for Actuation, Process Baseline, Scheduler, File Converter, Outlook Email, and Atomic Undo.
  - **Center Reasoning Stream (`LOG_STRM`):** Live goal banner, active tool telemetry, timestamped execution log with auto-scroll.
  - **Proactive Ambient Drawer:** Slide-in contextual cards for Downloads watcher and Clipboard classifier with `Approve`/`Dismiss` actions.
  - **Bottom Command Prompt:** Terminal cursor `⌘ What should I execute? █`, real-time Edge-TTS audio waveform visualizer, `[Ctrl + Space]` hotkey pill, and `RUN ⚡` button.
- **Updated `theme.py`:** Full Stitch Design System color tokens — Deep Cyber Navy `#071425`, Neon Sage `#8fb7ab`, Bright Coral `#df6b48`, Departure Mono font.
- **Updated `acrylic.py`:** Enhanced Windows DWM `SetWindowCompositionAttribute` with Deep Navy tint and robust fallback.

### 👁️ Vision Tool Fix

- **Fixed `vision_describe_image` returning "Tool execution failed":** Default vision provider changed from broken NVIDIA NIM endpoint to **Gemini** (`models/gemini-flash-lite-latest`) which is already configured and works instantly.
- **Provider fallback chain:** Gemini → NVIDIA NIM (corrected model path `meta/llama-3.2-90b-vision-instruct`) → OpenAI → Ollama.
- **Error surfacing:** Vision failures now include the actual error reason and a fix hint in the agent's observation, instead of a blank "Tool execution failed".

### 🧠 Agent Loop

- **`is_busy` state on `AgentOrchestrator`:** Tracks whether a task is actively executing. `cancel_current_task()` now returns `bool` indicating if a task was actually aborted. Prevents spurious `⛔ Task cancelled` spam when the agent is idle and ambient mic picks up sound.

### 🧪 Tests

- **60 automated tests** passing across all desktop subsystems (up from 55 in v1.0.0).
- **5 new voice tests** in `desktop/tests/test_voice.py`: TTS engine, VAD energy calibration, STT PCM→WAV, BargeInController coordination, and all 4 voice tools.

---

## v1.0.0 — 2026-08-29


### 🚀 Major Release: Unified Windows Desktop Automation & Browser Copilot

#### Windows Desktop Automation Suite (`desktop/`)
- **Actuation & Mouse/Keyboard Control:** Windows UI Automation (UIA) tree target grounding, vision LLM fallback, Bézier smooth mouse curves, and closed-loop visual dHash verification.
- **Application & Multi-Window Management:** Friendly application alias launcher, focus stealing bypass, multi-monitor movement, workspace spatial snapshots, and layout restorer.
- **Context-Aware Scheduler:** Natural language & cron-based scheduling (`"every weekday at 9am"`), meeting gatekeeper, and missed-job recovery.
- **Memory-Aware Email Integration:** Microsoft Outlook COM and SMTP/IMAP client, automated follow-up tracking, sensitive information redactor, and mass-send risk guards.
- **Adaptive Process & Resource Monitor:** SQLite per-app baseline learning, resource anomaly scoring, deep file/socket inspection, and safe undoable kill with state checkpointing.
- **Vision-Verified File & Format Converter:** Bidirectional conversion across CSV, XLSX, DOCX, Markdown, PDF, images, and archives (`zip`, `tar.gz`) with closed-loop perceptual spot-checks.
- **Global `ESC` Key Kill-Switch:** Press `ESC` at any time to instantly sever the LLM SSE stream, abort running tool operations, silence TTS audio, and reset the HUD.
- **Rate-Limit Resilient Routing:** Primary brain set to Google AI Studio Gemini Flash with dynamic 35s rate-limit cooldown recovery + NVIDIA NIM Vision (Llama-3.2-90B).
- **Floating Acrylic HUD:** Tkinter acrylic overlay (`Ctrl+Space`), SSE reasoning logs, and Edge-TTS neural speech (`JARVIS`/`FRIDAY`).
- **Comprehensive Test Suite:** 55 automated tests covering all desktop automation subsystems in `desktop/tests/`.

#### Browser Extension Integration
- **WebSocket Bridge:** Live bidirectional bridge connecting desktop Python runtime and Chromium extension on `ws://127.0.0.1:7432`.
- **Multi-Browser Compatibility:** Support for Chrome, Microsoft Edge, Brave, and Chromium browsers.

---

## v0.4.0 — 2026-08-28

### Added

- Deterministic saved-macro replay, including step-by-step status in the Tasks panel.
- Semantic target resolution and a budget-checked model fallback to self-heal replay steps when page elements change.
- Optional saved-macro execution when a Watch Mode condition matches.
- Markdown rendering for assistant replies: headings, ordered and unordered lists, code blocks, and tables.
- Tests for macro replay, Markdown parsing, and retry-delay extraction.

### Improved

- LLM request and streaming retries now interpret provider quota delays and `Retry-After`, retry transient failures up to five times, and surface retry status.
- Navigation tracks the newly opened tab, waits for document completion, and allows time for SPA hydration before the next tool action.
- Macro traces retain target labels and reasoning, and macro/watch outcomes are captured in the security audit log.
