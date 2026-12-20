# NIM AGENT (v1.5.0) — Comprehensive Flaw & Vulnerability Hunt

This document provides a systematic defect and security audit across the seven required assessment domains.

---

## 1. Security Flaws

### SEC-01: Plaintext API Key Storage in Extension Local Storage
- **Severity:** High
- **Location:** [src/lib/storage/secure.ts:28](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/storage/secure.ts#L28)
- **Why It Matters:** Keys for NVIDIA NIM, OpenAI, Groq, and Gemini are persisted unencrypted via `chrome.storage.local.set()`. In Chromium, `chrome.storage.local` is stored as plaintext LevelDB files on disk (`Local Extension Settings`). Any local process, malware, or forensics tool with read access to the user's Chromium profile directory can extract these API keys without decryption.
- **Concrete Fix Suggestion:** Use the Web Cryptography API (`crypto.subtle`) to encrypt stored keys using AES-GCM (256-bit). Derive an encryption key using PBKDF2 from a user master passphrase or an obfuscated extension installation secret, or transition to ephemeral session storage (`chrome.storage.session`) with an optional biometric/passphrase re-lock.

### SEC-02: Missing Content Security Policy (CSP) in Sandboxed Code Runner
- **Severity:** High
- **Location:** [src/lib/code-runner/runner.ts:54-58](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/code-runner/runner.ts#L54-L58)
- **Why It Matters:** `buildSandboxHtml()` generates an HTML string for an iframe with `sandbox="allow-scripts"`, but does not include a `<meta http-equiv="Content-Security-Policy">` header or meta tag. Although the iframe has an opaque `null` origin, standard browsers permit scripts in `allow-scripts` to initiate outbound network requests via `fetch()`, `XMLHttpRequest`, `WebSocket`, `navigator.sendBeacon()`, or `new Image().src = ...`. An untrusted script executed in the Coding Space can exfiltrate processed data or user inputs to an arbitrary remote server.
- **Concrete Fix Suggestion:** Inject a restrictive CSP meta tag into the iframe `<head>`: `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-eval' 'unsafe-inline'; connect-src 'none'; img-src 'none'; style-src 'none';">` to completely disallow external network connections and resource loads.

### SEC-03: DOM XSS in Content Script Floating Telemetry Pill
- **Severity:** Medium
- **Location:** [src/lib/agent/page-effects.ts:448-456](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/page-effects.ts#L448-L456)
- **Why It Matters:** In `updateFloatingPill()`, `labelText` incorporates `st.tool` (`st.tool.replace(/_/g, ' ')`) and interpolates it directly into `pill.innerHTML = ...` without escaping HTML entities. Because `st.tool` originates from the LLM's tool call name (which can be influenced by malicious prompt injection embedded in web pages), an attacker can craft a tool name containing `<img src=x onerror=...>` or SVG event handlers to execute arbitrary JavaScript in the context of the user's active web page.
- **Concrete Fix Suggestion:** Avoid assigning HTML strings to `pill.innerHTML`. Construct DOM nodes via `document.createElement()` and assign text exclusively using `element.textContent = labelText`.

### SEC-04: Incomplete Indirect Prompt Injection Quarantine Coverage Across Tools
- **Severity:** High
- **Location:** [src/lib/agent/core/tool-dispatcher.ts:1010-1035](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L1010-L1035), [tool-dispatcher.ts:1600-1635](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L1600-L1635)
- **Why It Matters:** Only 6 specific tools (`read_page`, `scrape_table`, `dom_accessibility_summary`, `extract_page_content`, `read_readability_content`) demarcate output using `wrapUntrustedContent()`. Other tools that extract raw webpage content—notably `eval_page_script`, `web_search` snippets, `inspect_element`, and `visual_inspect` badge text—return raw strings directly to the ReAct loop without XML delimiters. An indirect prompt injection embedded in an element's text or search result can escape the instruction hierarchy.
- **Concrete Fix Suggestion:** Wrap all external data returned from web pages, DOM evaluations, network requests, and search engines in `wrapUntrustedContent()` inside `tool-dispatcher.ts` before returning to `ReActLoopController`.

### SEC-05: Missing `file:` and `javascript:` Schemes in CDP Forbidden List
- **Severity:** Medium
- **Location:** [src/lib/agent/devtools/policy.ts:163-170](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/policy.ts#L163-L170)
- **Why It Matters:** `FORBIDDEN_SCHEMES` includes `chrome:`, `chrome-extension:`, `edge:`, `about:`, `data:`, and `view-source:`, but omits `file:` and `javascript:`. While standard local file URLs (`file:///C:/...`) fail hostname validation because `host` is empty, UNC paths like `file://evil-host/share` possess a hostname and will pass scheme validation.
- **Concrete Fix Suggestion:** Add `'file:'` and `'javascript:'` explicitly to `FORBIDDEN_SCHEMES` in `policy.ts`.

### SEC-06: Permission Over-Breadth (`<all_urls>` and `debugger`)
- **Severity:** Medium
- **Location:** [wxt.config.ts:27-41](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/wxt.config.ts#L27-L41)
- **Why It Matters:** Declaring both `<all_urls>` and `debugger` in `manifest.json` triggers severe Chrome Web Store installation warnings and increases the blast radius if an XSS or extension injection vulnerability occurs. Furthermore, `host_permissions` redundantly lists explicit API domains alongside `<all_urls>`.
- **Concrete Fix Suggestion:** Remove the redundant individual API domains from `host_permissions` if `<all_urls>` is required, or restrict `<all_urls>` to `activeTab` with optional user-granted host permissions via `chrome.permissions.request()`.

---

## 2. Reliability Flaws

### REL-01: Service Worker Termination During Background Deep Research
- **Severity:** Critical
- **Location:** [src/entrypoints/background.ts:79-91](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/background.ts#L79-L91), [background.ts:408-415](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/background.ts#L408-L415)
- **Why It Matters:** In Manifest V3, Chrome terminates idle service workers after 30 seconds. While the side panel is open, keepalive `HEARTBEAT` pings arrive every 10s over `sidepanel-stream`. However, if the user closes the side panel or browser window, the port disconnects. A background task (such as autonomous Sentinel action or a multi-tab Deep Research crawl) has no active keepalive port, causing Chrome to kill the service worker mid-turn.
- **Concrete Fix Suggestion:** Implement a service worker lifecycle keepalive mechanism using `chrome.alarms` or short-lived dummy audio/fetch keepalives during active task execution, and ensure every task step checkpoints its state to storage so recovery can automatically resume rather than pausing indefinitely.

### REL-02: Interrupted Tasks are Marked Paused on Startup but Never Resumed
- **Severity:** High
- **Location:** [src/entrypoints/background.ts:749-755](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/background.ts#L749-L755)
- **Why It Matters:** `recoverInterruptedTasks()` scans for tasks interrupted by a service worker restart. However, it simply updates their status to `'paused'`:
  ```typescript
  for (const cp of interrupted) {
    await saveCheckpoint({ ...cp, status: 'paused' });
  }
  ```
  It never calls `handleAgentResume()` or notifies the user that their task was halted.
- **Concrete Fix Suggestion:** When an interrupted task is found during startup, either automatically invoke `handleAgentResume(cp.taskId)` if configured for auto-resume, or broadcast a high-visibility notification to the UI offering a one-click "Resume Interrupted Task" prompt.

### REL-03: Soft Loop Detection Allows Runaway Iterations
- **Severity:** Medium
- **Location:** [src/lib/agent/core/react-loop.ts:742-748](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L742-L748)
- **Why It Matters:** If the agent executes the exact same tool and target 3 times consecutively, it appends a `[SYSTEM ADVISORY: Action loop detected]` message to the transcript, but does not abort or interrupt the loop. Weak or small language models (such as Llama 3.2 3B or Nemotron) frequently ignore system advisories and continue repeating the action until `maxIterations` (up to 30) is exhausted, burning tokens and time.
- **Concrete Fix Suggestion:** Add a hard circuit breaker: if the same action signature repeats 4 times consecutively without DOM progression, force an immediate break from the tool loop and invoke the final answer summarizer.

### REL-04: Race Condition in Tab Locking During Concurrent Sub-Agent Delegation
- **Severity:** Medium
- **Location:** [src/lib/agent/specialist/tab-lock.ts:25-45](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/specialist/tab-lock.ts#L25-L45)
- **Why It Matters:** `acquireLock()` reads locks from an in-memory `Map<number, TabLock>()`. If multiple asynchronous specialist sub-agents request a lock on the same tab during the same event loop turn before an await resolves, both can acquire the lock simultaneously, leading to conflicting concurrent DOM mutations.
- **Concrete Fix Suggestion:** Implement a queue-based asynchronous mutex or use an atomic test-and-set lock pattern backed by a promise chain per tab ID.

---

## 3. Correctness Flaws

### COR-01: DevTools CSS Rollback is a Complete No-Op
- **Severity:** High
- **Location:** [src/lib/agent/devtools/tools.ts:583](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L583)
- **Why It Matters:** When `undoDevToolsEdit()` is called for a snapshot of type `'style'`, the function has an `if (snapshot.type === 'html')` block but **no branch for `'style'`**. It directly falls through to return a string claiming the style edit was reverted, without issuing `CSS.setStyleTexts` or reverting any CSS properties. The user or agent believes changes were undone when the page remains modified.
- **Concrete Fix Suggestion:** Implement the missing `else if (snapshot.type === 'style')` branch in `undoDevToolsEdit()`: look up the node via `DOM.querySelector`, retrieve its `styleSheetId`, and invoke `cdpSession.send(ctx.tabId, 'CSS.setStyleTexts', { edits: [...] })` with `snapshot.previousValue`.

### COR-02: CDP Size Cap `MAX_RESULT_BYTES` is Dead Code
- **Severity:** Medium
- **Location:** [src/lib/agent/devtools/cdp-session.ts:77](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L77), [cdp-session.ts:430-432](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L430-L432)
- **Why It Matters:** Line 77 defines `const MAX_RESULT_BYTES = 100 * 1024; // 100 KB cap`. In `send()`, `byteSize` is computed via `new TextEncoder().encode(resultJson).length`, but it is **never compared against `MAX_RESULT_BYTES`**. Large responses (such as giant DOM trees or binary payloads) are never rejected, which can exhaust memory in the background worker.
- **Concrete Fix Suggestion:** Add the check: `if (byteSize > MAX_RESULT_BYTES) throw new Error(...)` or truncate the result before returning.

### COR-03: Missing ESC Key Kill-Switch Listener
- **Severity:** Medium
- **Location:** [src/entrypoints/sidepanel/components/ChatPanel.tsx:889](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/components/ChatPanel.tsx#L889), [src/entrypoints/sidepanel/App.tsx:265](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/App.tsx#L265)
- **Why It Matters:** The documentation and release notes prominently claim an "ESC kill-switch". Users expecting to press `ESC` to halt a misbehaving agent will find nothing happens; only clicking the small "Stop" button in the UI works.
- **Concrete Fix Suggestion:** Attach a global `keydown` event listener in `App.tsx`: `window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && activeTaskId) handleStopTask(); })`.

### COR-04: CostGuard Fails to Account for Real Model Pricing
- **Severity:** Medium
- **Location:** [src/lib/agent/core/react-loop.ts:262](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L262), [react-loop.ts:392](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L392)
- **Why It Matters:** The estimated cost formula hardcodes `$0.50` per million tokens (`costPerMillionTokens = 0.5`). Calling `gpt-4o` ($10/M) or `claude-3-5-sonnet` ($15/M) records dollar spend at 1/20th to 1/30th of actual API costs, rendering dollar ceilings (`perDayUsd: 5.0`) completely ineffective.
- **Concrete Fix Suggestion:** Look up actual per-token pricing dynamically from `model-registry.ts` based on `config.model.id` and pass the model-specific rate to `checkBudget()` and `recordUsage()`.

---

## 4. Performance Flaws

### PER-01: Full DOM Tree Traversal on Dynamic SPAs Causes Reflow Spikes
- **Severity:** Medium
- **Location:** [src/lib/agent/primitives/observe.ts:53-83](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/primitives/observe.ts#L53-L83)
- **Why It Matters:** `deepCollect()` executes a full `TreeWalker` across the entire document and every shadow root, collecting all elements into an array. It then loops over all candidate interactive elements and invokes `window.getComputedStyle(el)`, which forces synchronous layout reflows in Chromium. On complex web applications with tens of thousands of DOM elements, this causes noticeable browser stutter (100–300ms jank).
- **Concrete Fix Suggestion:** Use `document.querySelectorAll()` targeted only at interactive selectors (`button, a[href], input, ...`) rather than walking the whole DOM. Use `IntersectionObserver` or `checkVisibility()` to filter visible elements without querying `getComputedStyle` on every candidate.

### PER-02: DOM Snapshot Accumulation in Agent Transcript
- **Severity:** Low
- **Location:** [src/lib/agent/core/react-loop.ts:94-126](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L94-L126)
- **Why It Matters:** `autoSnapshotAfterAction()` captures a compact AXTree snapshot after each action. Although `pruneOldDomSnapshots()` replaces old snapshots with a short string, the operation uses complex regex search-and-replace over full turn transcripts, wasting CPU time and memory as task iterations grow.
- **Concrete Fix Suggestion:** Store snapshots in a dedicated ephemeral cache indexed by step number rather than injecting them directly into the permanent chat message history strings.

---

## 5. Code Quality & Technical Debt

### COD-01: Monolithic 2,276-Line God-Module in `tool-dispatcher.ts`
- **Severity:** High
- **Location:** [src/lib/agent/core/tool-dispatcher.ts:1-2276](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L1-L2276)
- **Why It Matters:** `tool-dispatcher.ts` is 2,276 lines long and contains a massive 40-case `switch` statement that mixes HTTP scraping, DOM automation, CDP commands, Reels auto-advance, vision capture, and virtual workspace file manipulation. This creates extreme coupling and makes modular unit testing difficult.
- **Concrete Fix Suggestion:** Refactor `tool-dispatcher.ts` into a command pattern with a registry of domain-specific dispatchers (`DomDispatcher`, `CdpDispatcher`, `MediaDispatcher`, `WorkspaceDispatcher`).

### COD-02: Linter Failures (3 Errors, 46 Warnings)
- **Severity:** Medium
- **Location:** [src/lib/agent/sentinel/change-detector.test.ts:226](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/sentinel/change-detector.test.ts#L226), [phase3-watcher.test.ts:23](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/sentinel/phase3-watcher.test.ts#L23), [self-containment.test.ts:21](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/sentinel/self-containment.test.ts#L21)
- **Why It Matters:** `npm run lint` fails with exit code 1 due to `@typescript-eslint/ban-types` (using `Function` as a type). There are also 46 unused variables and imports across active files.
- **Concrete Fix Suggestion:** Replace `Function` with specific function signatures `(...args: any[]) => any` and run `eslint --fix` to prune unused imports.

### COD-03: Duplicated DOM Walking Code
- **Severity:** Low
- **Location:** [src/lib/agent/tools/clicker.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/tools/clicker.ts), [src/lib/agent/tools/dom-reader.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/tools/dom-reader.ts), [src/lib/agent/primitives/observe.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/primitives/observe.ts)
- **Why It Matters:** Logic to traverse Shadow roots and locate interactive elements is re-implemented in three separate files with slight variations, making bug fixes error-prone.
- **Concrete Fix Suggestion:** Consolidate all DOM traversal logic into `src/lib/agent/primitives/shadow-piercer.ts`.

---

## 6. UX & Accessibility Flaws

### UX-01: No Screen Reader Announcements for Streaming HUD Steps
- **Severity:** Low
- **Location:** [src/entrypoints/sidepanel/components/ChatPanel.tsx:500-600](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/components/ChatPanel.tsx#L500-L600)
- **Why It Matters:** Step cards and thought progression animate visually, but lack `aria-live="polite"` containers or accessible roles. Screen reader users receive no auditory feedback while an autonomous multi-step task executes.
- **Concrete Fix Suggestion:** Add `role="status"` and `aria-live="polite"` to the container displaying active agent step reasoning.

### UX-02: Cryptic First-Run Error When API Key is Missing
- **Severity:** Medium
- **Location:** [src/entrypoints/background.ts:450-467](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/background.ts#L450-L467)
- **Why It Matters:** A new user entering a prompt into the Chat HUD receives a generic error text message in the chat stream without an automatic navigation link or prompt opening the Settings panel.
- **Concrete Fix Suggestion:** When no API keys exist, emit a dedicated UI state card in the Chat panel with a 1-click button that navigates directly to the Settings tab (`setActiveTab('settings')`).

---

## 7. Documentation & Repository Hygiene

### DOC-01: Version Inconsistency Across Repo Artifacts
- **Severity:** Medium
- **Location:** [package.json:3](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/package.json#L3), [wxt.config.ts:14](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/wxt.config.ts#L14), [website/index.html:6](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/website/index.html#L6), [README.md:225](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/README.md#L225)
- **Why It Matters:**
  - `package.json` specifies `"version": "1.5.0"`.
  - `wxt.config.ts` specifies `version: '1.4.1'`.
  - `website/index.html` specifies `<title>NIM AGENT v1.4.1</title>`.
  - `README.md` release notes state `v1.4.2 (Current)`.
  This confuses users and makes build artifacts inconsistent (manifest output says 1.4.1).
- **Concrete Fix Suggestion:** Unify all version numbers to `1.5.0` across `package.json`, `wxt.config.ts`, `README.md`, and `website/index.html`.

### DOC-02: Test Count Discrepancy in README Badges
- **Severity:** Low
- **Location:** [README.md:6](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/README.md#L6), [README.md:205](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/README.md#L205)
- **Why It Matters:** Line 6 displays a badge claiming `331/331 Passing`, while line 205 claims `205 tests across 34 files`. In reality, the test suite currently contains **340 tests across 44 files**.
- **Concrete Fix Suggestion:** Update the README badges and documentation to reflect the actual current test count (340 tests across 44 test files).
