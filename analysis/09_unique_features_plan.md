# NIM Agent — Unique Feature Research Sheet, Architecture Plan & Expected Impact

> Audited Workspace: `C:\Users\maham\Desktop\NIM_AGENT-1.1.0` (`phase2-batch-a`)
> Constraints: Chrome MV3 extension, zero backend required, zero API telemetry overhead, local-only privacy/incognito boundaries respected.

---

## 1. Feature Comparison Sheet (Market Gap + Codebase Fit)

| ID | Feature | Market Inspiration | Uniqueness in NIM Agent | User Value | Effort | Security / Privacy Impact | Decision |
|----|---------|--------------------|-------------------------|------------|--------|---------------------------|----------|
| **F1** | **Omnibox `nim` Instant Bar + Chat `/` Slash Commands & `@tab` / `@file` Context Picker** | Chrome Omnibox / Dia `@`-mentions / Cursor `/` | Activates dead `omnibox: { keyword: 'nim' }` config in `wxt.config.ts`; merges multi-tab cross-referencing + VFS file mentions in one prompt bar | High (instant URL-bar invocation & zero-copy cross-tab context) | M | Tab DOM snippets wrapped in `wrapUntrustedContent`; VFS paths stay local | **Implement Now** |
| **F2** | **Zero-Token Live Workflow Recorder** | HARPA / Playwright Codegen (but inside live side-panel macro engine) | Records real user clicks/inputs directly into Macro actions (`0` LLM tokens to record), redacts sensitive inputs into `{{SENSITIVE:<class>}}`, locks `allowedDomains` | Very High (create repeatable automations for free, replay safely) | M | Uses SG-01 `classifyElement` so passwords/cards/OTPs are never stored raw; blocked in Incognito | **Implement Now** |
| **F3** | **Interactive CSV & JSON Spreadsheet Grid in Workspace** | Thunderbit / Airtable quick views | Converts static `.csv` and `.json` agent scrapes in VFS into a sortable, searchable data table with 1-click Markdown/CSV copy & stats | High (no external spreadsheet app needed to inspect scraped data) | S | Pure read-only client parser; zero external network requests | **Implement Now** |
| **F4** | **Custom Reusable Workflow Cards (User Prompt Library)** | Dia Skills / Custom Prompts | Lets users pin, run, and delete their own 1-click workflow cards right alongside built-in templates | Medium-High (saves repetitive prompting) | S | Persisted locally in `chrome.storage.local`; blocked from writes in Incognito | **Implement Now** |
| **F5** | **Sentinel Alert Sound Preset & Live Chime Tester** | Native desktop monitors | Lets users preview & choose Sentinel audio notification style (`chime`, `double`, `muted` default) directly in Settings | Medium (better usability for continuous watches) | S | Pure Web Audio synthesis; zero audio recording or upload | **Implement Now** |
| F6 | Chrome Built-in AI (`window.LanguageModel`) Local Triage | Gemini Nano / Edge Copilot | Hybrid routing for trivial classification offline | Medium | L | Experimental Chrome flag dependency | Defer to M2 |
| F7 | Pyodide In-Browser Python Data Runtime | ChatGPT Code Interpreter | Client-side Python execution without server | Medium | L | Adds large WASM bundle weight (>10 MB) | Defer (optional plugin) |

---

## 2. Implementation Plan & Expected Outcomes

### F1 — Omnibox `nim` Command Bar + `/` Slash Commands & `@tab` / `@file` Context Picker
- **Where & How:**
  - Create `src/lib/agent/omnibox.ts` with `setupOmnibox()` and parser helpers (`parseOmniboxInput`, `buildOmniboxSuggestions`) supporting quick prefixes (`@research `, `@watch `, `@swarm `, or direct natural language tasks).
  - Register `setupOmnibox()` in `src/entrypoints/background.ts`. On `onInputEntered`, open the side panel (`chrome.sidePanel.open`), extract the active tab if available, store `pendingContextTask` in `chrome.storage.session`, and broadcast `CONTEXT_MENU_TASK` so `App.tsx` auto-populates or starts the prompt cleanly.
  - Create `src/lib/agent/chat-mentions.ts` (slash command registry: `/summarize`, `/scrape`, `/research`, `/watch`, `/macro`, `/clear`; plus `@current`, `@tab:<id>`, `@/path` resolvers).
  - Update `ChatPanel.tsx` so typing `/` at the start of the input opens an interactive keyboard-navigable Slash Command palette, and typing `@` opens an interactive Open Tabs + VFS Workspace Files picker that inserts `@tab[id:title]` or `@file[/path]` tokens (expanded safely with `wrapUntrustedContent` before dispatch in `App.tsx` or `ChatPanel.tsx`).
- **Expected Outcomes:** Users can launch NIM from anywhere in Chrome's address bar (`nim <Space> ...`) and cross-reference 2+ tabs or VFS datasets in seconds without copy-pasting.

### F2 — Zero-Token Live Workflow Recorder
- **Where & How:**
  - Add recorder listener in `src/entrypoints/content.ts` (`START_MACRO_RECORDING` / `STOP_MACRO_RECORDING` / `RECORDED_MACRO_STEP` in `src/lib/messaging/protocol.ts`), capturing click (`click_element`), input commit (`type_text`), select (`select_option`), and navigation transitions.
  - Crucially: run SG-01 field classification (`classifyElement`) on every typed input at record time. If sensitive (`card_number`, `password`, `cvv`, etc.), emit `{{SENSITIVE:<class>}}` instead of the raw secret.
  - Add "Record Workflow" toggle, live step counter, step preview/review (showing target domains via `extractMacroDomains`), and Save button in `src/entrypoints/sidepanel/components/TaskPanel.tsx`, delegating persistence to `saveMacro` (which enforces incognito block + domain lock).
- **Expected Outcomes:** Zero-API-cost deterministic automation authoring for login flows, form fills, and daily workflows, while upholding SG-01..SG-11 and MEM-03/MEM-04 security guarantees.

### F3 — Interactive CSV & JSON Data Grid in Workspace
- **Where & How:**
  - Create `src/lib/workspace/table-parser.ts` parsing RFC-style CSV (quoted fields, commas, newlines) and JSON arrays of objects (`Record<string, unknown>[]`) into typed `{ columns: string[], rows: string[][] }`.
  - Update `src/entrypoints/sidepanel/components/WorkspacePanel.tsx` with a `Table` / `Raw` toggle automatically enabled for valid `.csv` and tabular `.json` files, supporting column sorting, instant text search filter, row count badge, and 1-click "Copy Markdown Table" & "Download CSV".
- **Expected Outcomes:** Instant spreadsheet utility inside the extension for scraped tables, price monitors, and research outputs.

### F4 — Custom Reusable Prompt Cards
- **Where & How:**
  - Create `src/lib/storage/custom-cards.ts` with `listCustomCards`, `saveCustomCard`, `deleteCustomCard` using `chrome.storage.local` + `isTabIncognito()` guard.
  - Add "+ Save Card" inline form and editable/runnable user cards grid in `ChatPanel.tsx` right next to built-in templates.
- **Expected Outcomes:** One-click personalized daily workflows (like Dia Skills) stored 100% locally.

### F5 — Sentinel Alert Sound Preset & Live Tester
- **Where & How:**
  - Extend `src/lib/voice/speech.ts` `playAlertChime(preset?: 'chime' | 'double' | 'ping')` so Sentinel matches & settings previews share distinct pleasant Web Audio tones.
  - Persist `alertSoundPreset` in `chrome.storage.local` / settings and expose a selector + "Test Chime" button in `SettingsPanel.tsx`.
  - Pass selected preset when playing `PLAY_ALERT_SOUND` in `App.tsx`.
- **Expected Outcomes:** Confident background monitoring UX with customizable audio cues.
