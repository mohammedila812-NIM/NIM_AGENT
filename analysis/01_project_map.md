# NIM AGENT (v1.5.0) — Architectural Project Map

## 1. Executive Directory Tree & Component Inventory

Below is the directory map of the active codebase (`src/`), detailing each primary module and its architectural purpose.

```
NIM_AGENT/
├── src/
│   ├── entrypoints/                      # Browser extension entry points (Manifest V3)
│   │   ├── background.ts                 # Service worker: agent lifecycle, port streaming, alarms, commands
│   │   ├── content.ts                    # Content script: DOM inspection, action actuation, in-page HUD & marks
│   │   ├── options/                      # Dedicated settings & first-run onboarding UI
│   │   │   ├── index.html                # Standalone options page HTML harness
│   │   │   ├── main.tsx                  # React mounting for options page
│   │   │   └── FirstRunDisclosure.tsx    # Privacy and security disclosure modal
│   │   └── sidepanel/                    # Primary user interface (Chrome sidePanel API)
│   │       ├── index.html                # Side panel root HTML harness
│   │       ├── main.tsx                  # React DOM mount point
│   │       ├── App.tsx                   # Master shell: tab router, streaming keepalive, task state
│   │       └── components/               # React HUD & feature view panels
│   │           ├── ChatPanel.tsx         # Streaming ReAct conversation HUD, voice dictation, action cards
│   │           ├── CodingSpacePanel.tsx  # Sandboxed JS runner UI with HTML live preview and console
│   │           ├── MarkdownMessage.tsx   # AST-based Markdown & table renderer (XSS-safe React nodes)
│   │           ├── ResearchPanel.tsx     # Autonomous deep-research HUD, stream log, Markdown dossier export
│   │           ├── SecurityLog.tsx       # Live security audit event table (injections, policy violations)
│   │           ├── SettingsPanel.tsx     # Provider keys, model discovery, CDP tiers, CostGuard budgets
│   │           ├── TaskPanel.tsx         # Deterministic macro list, execution status, and task replay
│   │           ├── TracePanel.tsx        # Step-by-step reasoning tree & Playwright test script generator
│   │           ├── WatchPanel.tsx        # Sentinel background page monitor manager & trigger config
│   │           └── WorkspacePanel.tsx    # IndexedDB virtual file manager, editor, and zero-dependency ZIP export
│   │
│   ├── lib/
│   │   ├── agent/                        # Core agent reasoning & actuation engine
│   │   │   ├── action-validator.ts       # Pre-execution intent & domain risk analyzer (safe/warn/block)
│   │   │   ├── blackboard.ts             # Shared in-memory inter-subagent blackboard
│   │   │   ├── checkpoint.ts             # MV3 task serialization to chrome.storage.local for wake recovery
│   │   │   ├── context-menu.ts           # Browser right-click context menu integration
│   │   │   ├── cost-guard.ts             # Token & dollar tracking, daily ceilings, worker budgets
│   │   │   ├── deep-research.ts          # Multi-tab research coordinator with iterative search and report synthesis
│   │   │   ├── engine.ts                 # Facade class wrapping ReActLoopController for backward compatibility
│   │   │   ├── macro-executor.ts         # Deterministic saved-macro replay engine with self-healing fallback
│   │   │   ├── memory.ts                 # Sliding context window token estimator and summarization compressor
│   │   │   ├── page-effects.ts           # Synthetic ghost cursor, action intent badges, and floating in-page HUD
│   │   │   ├── planner.ts                # High-level task decomposer and goal classifier
│   │   │   ├── prompts.ts                # System prompts, instruction hierarchy, and XML quarantine wrapper
│   │   │   ├── quarantine.ts             # Indirect prompt injection scanner and structural XML demarcation
│   │   │   ├── scratchpad.ts             # Ephemeral task scratchpad for agent working memory
│   │   │   ├── security-patterns.ts      # Regex patterns for sensitive form inputs, passwords, and destructive actions
│   │   │   ├── session-memory.ts         # Long-term preference store and prompt-history limiter
│   │   │   ├── session-store.ts          # Per-task turn history logger in chrome.storage.local
│   │   │   ├── subagent-runner.ts        # Standalone worker agent execution harness
│   │   │   ├── watch-engine.ts           # Background price drop & stock watcher orchestrator
│   │   │   │
│   │   │   ├── core/                     # Decomposed ReAct loop core (v1.4.2+)
│   │   │   │   ├── element-resolver.ts   # Robust DOM element locator (ID, CSS, XPath, Text)
│   │   │   │   ├── react-loop.ts         # Central ReAct loop controller: prompt assembly, LLM calls, HITL
│   │   │   │   ├── tool-dispatcher.ts    # 2,276-line god-module: handles execution of 40+ agent tools
│   │   │   │   └── triad-coordinator.ts  # Planner-Spotlight-Reflector verification subsystem
│   │   │   │
│   │   │   ├── devtools/                 # Chrome DevTools Protocol (CDP) subsystem
│   │   │   │   ├── annoyance-bypass.ts   # CDP/DOM cookie banner and modal dismisser
│   │   │   │   ├── audit-log.ts          # CDP command audit trail logger in chrome.storage.local
│   │   │   │   ├── cdp-session.ts        # Central chokepoint wrapping chrome.debugger with tiers & rate limiting
│   │   │   │   ├── policy.ts             # Capability tiers (T0–T3), forbidden method regexes, blocked domains
│   │   │   │   └── tools.ts              # Curated high-level CDP tools (inspect, edit, network, storage, evaluate)
│   │   │   │
│   │   │   ├── primitives/               # Grounded browser action primitives
│   │   │   │   ├── act.ts                # Atomic click, type, select, press primitives
│   │   │   │   ├── extract.ts            # Text and attribute extractors
│   │   │   │   ├── observe.ts            # Two-stage Mind2Act accessibility tree builder and salience ranker
│   │   │   │   ├── settle-gate.ts        # Double requestAnimationFrame + network settle stabilization gate
│   │   │   │   └── shadow-piercer.ts     # Deep recursive shadow-root and iframe DOM traverser
│   │   │   │
│   │   │   ├── sentinel/                 # Zero-token in-page DOM monitoring
│   │   │   │   ├── change-detector.ts    # Injected MutationObserver & DOM fingerprint change watcher
│   │   │   │   ├── host-matcher.ts       # Domain matching with wildcard and dot-suffix support
│   │   │   │   ├── predicates.ts         # Pure predicate functions for price, stock, and unread badges
│   │   │   │   └── sentinel-registry.ts  # Active in-page sentinel registration and state persistence
│   │   │   │
│   │   │   ├── specialist/               # Sub-agent delegation subsystem
│   │   │   │   ├── json-action-protocol.ts # Strict JSON tool call grammar parser for non-tool-calling SLMs
│   │   │   │   ├── prompts.ts            # Specialized system prompts for Analyst, Coder, and Auditor roles
│   │   │   │   ├── specialist-registry.ts# Sub-agent job queue, lifecycle state, and report buffering
│   │   │   │   ├── specialist-runner.ts  # Multi-step execution harness for specialist sub-agents
│   │   │   │   ├── tab-lock.ts           # Mutex tab locking preventing concurrent page mutation
│   │   │   │   ├── tools.ts              # Restricted tool allowlists per specialist role
│   │   │   │   └── types.ts              # Role definitions, job statuses, and specialist configuration schemas
│   │   │   │
│   │   │   ├── swarm/                    # Experimental multi-agent swarm
│   │   │   │   └── coordinator.ts        # Fan-out parallel web research across multiple tabs
│   │   │   │
│   │   │   ├── tools/                    # Tool implementations
│   │   │   │   ├── clicker.ts            # Indestructible clicker: SVG ladders, occlusion checks, coordinate fallbacks
│   │   │   │   ├── data-exporter.ts      # CSV and JSON file generator
│   │   │   │   ├── dom-reader.ts         # Numeric tag injection and accessibility tree condenser
│   │   │   │   ├── form-filler.ts        # Multi-input form filler with synthetic React keyboard event dispatch
│   │   │   │   ├── index.ts              # Agent tool manifest (OpenAI tool schemas for 40+ functions)
│   │   │   │   ├── interaction-policy.ts # Human-in-the-loop sensitivity classification
│   │   │   │   ├── navigator.ts          # URL navigation and protocol validation
│   │   │   │   ├── page-extractor.ts     # Semantic article and main-content reader
│   │   │   │   ├── schemas.ts            # Zod validation schemas for all tool input parameters
│   │   │   │   ├── screenshot.ts         # Viewport capture via chrome.tabs.captureVisibleTab
│   │   │   │   ├── scroller.ts           # Directional scrolling with coordinate calculation
│   │   │   │   ├── selector-cache.ts     # In-memory LRU selector caching
│   │   │   │   ├── session-recall.ts     # Semantic recall of previous task learnings
│   │   │   │   ├── set-of-marks.ts       # Visual bounding box and numerical label overlay for vision models
│   │   │   │   ├── state-inspector.ts    # Deep DOM and interactive state reader
│   │   │   │   ├── summarizer.ts         # LLM text summarization wrapper
│   │   │   │   ├── tab-manager.ts        # Tab listing, creation, switching, and closing
│   │   │   │   ├── table-extractor.ts    # HTML table to Markdown / CSV parser
│   │   │   │   ├── typer.ts              # Synthetic typing engine: keydown -> input -> keyup -> change
│   │   │   │   ├── wait-utils.ts         # Polling and DOM mutation settle utilities
│   │   │   │   ├── watch-tools.ts        # Watch creation and management tools
│   │   │   │   └── web-search.ts         # Brave Search and Serper API integrations with DDG HTML fallback
│   │   │   │
│   │   │   └── triad/                    # Verification Triad (Planner-Spotlight-Reflector)
│   │   │       ├── index.ts              # Triad exports
│   │   │       ├── planner.ts            # Dynamic milestone generation
│   │   │       ├── reflector.ts          # Action outcome verification, visual diffs, and 2FA detection
│   │   │       ├── spotlight.ts          # Visual and DOM bounding box focus highlighter
│   │   │       └── validator.ts          # Self-healing retry decider (retry_same, alter_selector, dismiss_modal)
│   │   │
│   │   ├── code-runner/                  # Isolated JavaScript Execution
│   │   │   └── runner.ts                 # Cryptographic nonce-isolated iframe code runner with postMessage bridge
│   │   │
│   │   ├── export/                       # Code & Script Generators
│   │   │   └── playwright-generator.ts   # Converts agent execution trace into production Playwright TS/Python scripts
│   │   │
│   │   ├── knowledge/                    # Knowledge Graph
│   │   │   ├── entity-extractor.ts       # LLM entity and relation extractor from page content
│   │   │   ├── graph-db.ts               # IndexedDB persistent knowledge graph store (nodes & edges)
│   │   │   ├── graph-tools.ts            # Agent tools to query and inspect knowledge graph
│   │   │   └── index.ts                  # Graph module exports
│   │   │
│   │   ├── llm/                          # Universal LLM Provider Client
│   │   │   ├── chrome-ai.ts              # Experimental Chrome window.ai Prompt API integration
│   │   │   ├── client.ts                 # Resilient HTTP client with retry backoff and SSE stream parser
│   │   │   ├── model-registry.ts         # Predefined model catalogs for NVIDIA NIM, Gemini, OpenAI, Groq, Ollama
│   │   │   ├── providers.ts              # Provider presets and default endpoints
│   │   │   ├── streaming.ts              # Server-Sent Events (SSE) line-by-line chunk extractor
│   │   │   └── types.ts                  # OpenAI-compatible ChatCompletion request and response TypeScript interfaces
│   │   │
│   │   ├── messaging/                    # Internal Extension Messaging Protocol
│   │   │   ├── port-manager.ts           # Long-lived Port connection manager with keepalive ping
│   │   │   └── protocol.ts               # Zod message contracts for all runtime messages between components
│   │   │
│   │   ├── overlay/                      # In-Page UI Overlays
│   │   │   ├── mount.ts                  # Shadow DOM injection helper for in-page status widgets
│   │   │   └── overlay.css               # Isolated CSS styles for ghost cursor and telemetry badges
│   │   │
│   │   ├── security/                     # Credential Protection & Audit
│   │   │   ├── audit-log.ts              # Security events logger in chrome.storage.local
│   │   │   └── redact.ts                 # JWT, Bearer token, password, and cookie header sanitizer
│   │   │
│   │   ├── storage/                      # Persistence Layer
│   │   │   ├── secure.ts                 # API key and worker config persistence in chrome.storage.local
│   │   │   ├── tasks.ts                  # Task history and execution status storage
│   │   │   └── watch.ts                  # Watch targets storage and chrome.alarms synchronizer
│   │   │
│   │   ├── voice/                        # Speech Dictation & Audio Briefings
│   │   │   └── speech.ts                 # Web Speech API + Whisper audio recorder and TTS reader
│   │   │
│   │   └── workspace/                    # In-Browser Virtual File System (VFS)
│   │       ├── exporter.ts               # Pure-TypeScript zero-dependency PKZIP compressor & Gist formatter
│   │       ├── vfs.ts                    # IndexedDB hierarchical file system (/notes, /research, /code, /data)
│   │       └── workspace-tools.ts        # Agent tools for creating, reading, appending, and deleting VFS files
│   │
│   └── test-setup.ts                     # Vitest global mocks for chrome.* APIs, Web APIs, and crypto
```

---

## 2. Entry Points (Manifest V3)

The extension is bundled via **WXT** (`wxt.config.ts`), which automatically derives the Chrome Manifest V3 manifest structure:

1. **Manifest Configuration (`wxt.config.ts`)**:
   - Declares permissions: `activeTab`, `tabs`, `scripting`, `storage`, `sidePanel`, `alarms`, `downloads`, `notifications`, `contextMenus`, `audioCapture`, `debugger`.
   - Declares host permissions: `<all_urls>` plus specific cloud API origins (`https://integrate.api.nvidia.com/*`, `http://localhost:11434/*`, etc.).
   - Registers keyboard shortcut `Alt+Shift+N` (`_execute_action`) to trigger the side panel.
   - Registers omnibox keyword `nim`.

2. **Background Service Worker (`src/entrypoints/background.ts`)**:
   - The central nervous system of the extension.
   - Listens to `chrome.runtime.onConnect` for the long-lived `'sidepanel-stream'` port.
   - Listens to `chrome.runtime.onMessage` for `AGENT_START`, `AGENT_STOP`, `DEVTOOLS_KILL_SWITCH`, `PAGE_CHANGE_DETECTED`, and macro execution.
   - Manages task checkpoints, interrupted task recovery, scheduled alarms (`chrome.alarms`), and desktop notifications.

3. **Side Panel (`src/entrypoints/sidepanel/App.tsx`, `index.html`)**:
   - Default path: `sidepanel.html`.
   - Connects to the background service worker via `chrome.runtime.connect({ name: 'sidepanel-stream' })`.
   - Sends keepalive `HEARTBEAT` pings every 10 seconds.
   - Renders the tabbed HUD: Chat, Trace, Workspace, Coding Space, Tasks, Monitors, Research, Security, and Settings.

4. **Content Script (`src/entrypoints/content.ts`)**:
   - Injected into all web pages matching `<all_urls>`.
   - Receives runtime messages from background service worker (`PING`, `EXECUTE_CLICK`, `FILL_FORM`, `SET_MARKS`, `REMOVE_MARKS`, `SHOW_GHOST_CURSOR`, `UPDATE_PILL`).
   - Interacts directly with target page DOM, creates shadow DOM overlays for ghost cursors, and listens to page mutations.

5. **Options Page (`src/entrypoints/options/main.tsx`, `index.html`)**:
   - Opened as a full browser tab for first-run disclosures (`FirstRunDisclosure.tsx`) or deep configuration.

---

## 3. Module Dependency Overview & End-to-End Data Flow

The following sequence illustrates the complete end-to-end data flow from user goal to final completion:

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Side Panel)
    participant App as App.tsx (Side Panel)
    participant BG as background.ts (Service Worker)
    participant ReAct as ReActLoopController
    participant Guard as CostGuard
    participant LLM as LLM Client (NIM/Gemini/Ollama)
    participant Disp as ToolDispatcher
    participant CDP as CDPSessionManager
    participant Chrome as Chrome Browser / CDP
    participant Page as Web Page (Content Script)

    User->>App: Submits Goal ("Navigate to GitHub and extract trending repos")
    App->>BG: chrome.runtime.sendMessage({ type: 'AGENT_START', taskId, instruction })
    BG->>BG: loadProviderKeys(), check activeEngine
    BG->>ReAct: new ReActLoopController(taskId, instruction, config).run()
    
    loop ReAct Loop (Up to maxIterations)
        ReAct->>Guard: checkBudget(estimatedTokens)
        alt Budget Exceeded
            Guard-->>ReAct: { allowed: false, reason }
            ReAct->>App: onHITLRequired("Budget override?")
            App->>User: Renders confirmation modal
        end
        ReAct->>BG: saveCheckpoint(running)
        ReAct->>LLM: chatCompletion({ messages, tools: AGENT_TOOLS })
        LLM-->>ReAct: Response (Thought + ToolCall: click_element / cdp_tool)
        ReAct->>App: onStep(stepNumber, reasoning, toolCall)
        
        alt Standard DOM Tool
            ReAct->>Disp: execute(toolCall, ctx)
            Disp->>Page: chrome.scripting.executeScript / sendMessage
            Page-->>Disp: Tool Result (DOM text / element state)
        else CDP Tool (Tier T1-T3)
            ReAct->>Disp: execute(cdp_tool, ctx)
            Disp->>CDP: send(tabId, method, params, { tier, onHITLRequired })
            CDP->>CDP: Check tier allowlist, rate limiter, blocked domain
            alt Mutating Action (T2/T3)
                CDP->>User: onHITLRequired(payloadHash, diff)
                User-->>CDP: Approved
            end
            CDP->>Chrome: chrome.debugger.sendCommand(tabId, method, params)
            Chrome-->>CDP: Raw Result
            CDP->>CDP: redactObject(rawResult)
            CDP-->>Disp: Redacted CDP Result
        end

        Disp-->>ReAct: Formatted Tool Result (wrapped in XML quarantine if page text)
        ReAct->>ReAct: pruneOldDomSnapshots(transcript)
        ReAct->>ReAct: append tool message to transcript
        ReAct->>Guard: recordUsage(tokensUsed, costUsd)
    end

    ReAct->>ReAct: Final answer formulated
    ReAct->>BG: deleteCheckpoint(taskId), recordTaskCompletion()
    ReAct-->>App: finalResult string
    App-->>User: Renders Markdown response in Chat HUD
```

---

## 4. Tech Stack, Build Tooling & Dependencies

### Runtime Environment
- **Platform:** Chromium Manifest V3 Browser Extension (tested on Chrome, Microsoft Edge, Brave).
- **Core Language:** TypeScript 5.5.0 (`strict: true`, ESNext target).
- **UI Framework:** React 18.3.0 with React DOM 18.3.0.
- **Styling:** Tailwind CSS 3.4.13 with `tailwindcss-animate`, PostCSS 8.4.47, Autoprefixer 10.4.20.
- **Icons:** Lucide React 0.447.0.
- **Validation:** Zod 3.23.8.
- **State Management:** Zustand 5.0.0 (and React Hooks + `chrome.storage.local`).

### Build & Tooling
- **Extension Framework:** WXT 0.21.4 (Vite-based modern extension builder).
- **Bundler:** Vite 6.4.5 (via `@vitejs/plugin-react` 4.7.0).
- **Unit Testing:** Vitest 2.1.9 with JSDOM 29.1.1 environment.
- **E2E Testing:** Playwright Test 1.47.0.
- **Linter:** ESLint 8.57.1 with `@typescript-eslint/parser` and `@typescript-eslint/eslint-plugin` 7.18.0.

---

## 5. Total Size & Lines of Code (LOC) per Major Module

Total source size: **32,034 lines of code** across **139 TypeScript/TSX files** in `src/`.

| Module / Directory | Subsystem Description | File Count | Lines of Code (LOC) | % of Codebase |
| :--- | :--- | :---: | :---: | :---: |
| `src/lib/agent/tools/` | Actuation, Clicker, Typer, DOM Reader, Search, Schemas | 30 | 4,092 | 12.8% |
| `src/entrypoints/sidepanel/components/` | Side Panel React Views (Chat, Settings, Research, Workspace...) | 11 | 4,812 | 15.0% |
| `src/lib/agent/` (root) | Checkpoint, CostGuard, Deep Research, Macro, Quarantine, Session Memory | 31 | 4,386 | 13.7% |
| `src/lib/agent/core/` | ReAct Loop, Tool Dispatcher (2.2k LOC), Triad Coordinator | 5 | 3,195 | 10.0% |
| `src/lib/agent/devtools/` | CDP Session Manager, T0–T3 Policies, Curated CDP Tools | 7 | 2,327 | 7.3% |
| `src/lib/agent/sentinel/` | In-page DOM change detector, predicates, registry | 9 | 2,107 | 6.6% |
| `src/lib/agent/specialist/` | Sub-agent delegation runner, tab locks, role registries | 8 | 1,913 | 6.0% |
| `src/lib/agent/triad/` | Planner, Reflector, Spotlight, Validator | 6 | 1,034 | 3.2% |
| `src/lib/agent/primitives/` | Mind2Act Observe, Act, Shadow Piercer, Settle Gate | 6 | 976 | 3.0% |
| `src/lib/workspace/` | IndexedDB VFS and zero-dependency PKZIP Exporter | 5 | 904 | 2.8% |
| `src/entrypoints/` (root) | Service Worker (`background.ts`) & Content Script (`content.ts`) | 2 | 822 | 2.6% |
| `src/lib/llm/` | Multi-provider HTTP client, streaming SSE parser, model catalog | 8 | 916 | 2.9% |
| `src/lib/knowledge/` | Persistent Entity Graph DB and extractors | 5 | 785 | 2.5% |
| `src/lib/voice/` | Web Speech API dictation and audio briefing synthesis | 2 | 644 | 2.0% |
| `src/lib/storage/` | API keys, task state, watch monitors in `chrome.storage.local` | 5 | 540 | 1.7% |
| `src/lib/code-runner/` | Nonce-isolated sandbox iframe runner | 2 | 445 | 1.4% |
| `src/entrypoints/sidepanel/` (root)| Side panel shell (`App.tsx`, mount) | 3 | 411 | 1.3% |
| `src/lib/export/` | Trace to Playwright test script generator | 2 | 389 | 1.2% |
| `src/lib/messaging/` | Protocol contracts, Zod schemas, port management | 3 | 322 | 1.0% |
| `src/lib/agent/swarm/` | Swarm coordinator | 1 | 301 | 0.9% |
| `src/lib/security/` | Token redactor, security audit log | 3 | 267 | 0.8% |
| `src/entrypoints/options/` | Standalone options & first run disclosure | 3 | 166 | 0.5% |
| `src/lib/overlay/` | In-page ghost cursor & HUD styles | 2 | 112 | 0.3% |
| Root / Types (`src/`) | Global styles, test setup, env declarations | 4 | 289 | 0.9% |
| **Total** | | **139** | **32,034** | **100%** |
