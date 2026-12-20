# NIM AGENT (v1.5.0) — Claims vs. Reality Audit

Every claim below has been audited directly against the active codebase. Findings are classified as **VERIFIED**, **PARTIAL**, **FALSE**, or **UNVERIFIED**, supported by file paths and line numbers.

---

## Summary Matrix

| # | Feature / Marketing Claim | Status | Verdict Summary |
| :-: | :--- | :---: | :--- |
| 1 | **"Zero-backend" (vs. `ws://127.0.0.1:7432`)** | **VERIFIED** | Standalone browser extension. `ws://127.0.0.1:7432` was an old v1.0.0 desktop Python bridge that was completely removed in commit `e34a8a0`. No local daemon is required. |
| 2 | **"API keys stored in encrypted extension storage"** | **FALSE** | Stored in **plaintext** via `chrome.storage.local.set()`. Code comments in [secure.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/storage/secure.ts#L7-L9) explicitly admit: *"NOT encrypted — protection is Chrome's extension storage sandbox, not cryptography. Do not describe this as 'encrypted' in any user-facing copy."* |
| 3 | **"Everything local, nothing leaks"** | **FALSE** | Extensive data is transmitted over HTTPS to cloud LLM providers (NVIDIA NIM, OpenAI, Google AI Studio, Groq): full page inner text, tables, form names, and full viewport PNG screenshots (`captureViewport()`). Only true if using local Ollama. |
| 4 | **"Zero telemetry"** | **VERIFIED** | Code contains zero third-party telemetry, tracking pixels, Sentry, Mixpanel, or Google Analytics pings. The word "telemetry" in code exclusively refers to in-page visual badges and local side panel reasoning logs. |
| 5 | **"Routes to OS, browser, email, files, or scheduler"** | **PARTIAL / FALSE** | **OS:** FALSE (no host OS access). **Email:** FALSE (Outlook COM removed with desktop app). **Browser:** VERIFIED (tabs, DOM, CDP). **Files:** PARTIAL (in-browser IndexedDB VFS + ZIP downloads, no local file access). **Scheduler:** PARTIAL (`chrome.alarms` for watch monitors only). |
| 5b| **"Spoken summary"** | **VERIFIED** | Implemented using native browser Web Speech API (`SpeechSynthesisUtterance`) with markdown syntax stripping in [speech.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/voice/speech.ts#L373-L435). |
| 6 | **Policy tiers T0–T3 & Fail-Closed Domain / Method Blocks** | **PARTIAL** | Tiers T0–T3 are strictly enforced in `cdp-session.ts`, and forbidden methods (`Browser.*`, `Target.*`, `Storage.getCookies`) are rejected. However, `file:` and `javascript:` schemes are omitted from `FORBIDDEN_SCHEMES`, and `Runtime.evaluate` bypasses tier checks if `skipHitl: true`. |
| 7 | **TOCTOU hash binding on HITL approvals** | **PARTIAL** | Pre-action DOM element fingerprinting on user clicks is fully verified. However, CDP payload-hash binding (`expectedPayloadHash`) in `cdp-session.ts` is only tested in unit tests; no actual CDP tool caller passes `expectedPayloadHash`. |
| 8 | **Atomic rollback of DOM/CSS changes** | **FALSE** | DOM outerHTML rollback is best-effort (non-atomic). **CSS style rollback is completely missing** ([tools.ts#L583](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L583)); it returns a fake success message without issuing any CDP command to revert styles. |
| 9 | **ESC / Stop kill-switch aborts streams & detaches debugger** | **PARTIAL** | The **Stop button** correctly severs LLM streams, cancels sub-agents, and detaches CDP sessions via `AGENT_STOP`. However, the **`ESC` key is never registered** as an event listener in the extension; it is dead legacy documentation. |
| 10| **CostGuard hard ceilings enforced before each LLM call** | **PARTIAL** | Enforced in `ReActLoopController` before each main reasoning turn, but uses a hardcoded $0.50/M tokens estimate, is completely omitted in `DeepResearchSession`, and is bypassed if the LLM provider omits token usage counts. |

---

## Detailed Audit with Code Citations

### 1. "Zero-backend" (Architecture diagram mentions `ws://127.0.0.1:7432` — what is this? Does it require a local daemon?)

- **Status:** **VERIFIED** (No backend daemon required in v1.5.0).
- **Code Evidence:**
  - In earlier versions (v1.0.0), NIM AGENT was a hybrid architecture: a Python Windows desktop process (`desktop/`) communicating with a Chromium extension via `ws://127.0.0.1:7432` ([CHANGELOG.md#L199-L202](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/CHANGELOG.md#L199-L202)).
  - In commit `e34a8a0` (*"feat(core): transition to pure standalone AI browser agent and remove desktop subsystems"*), the entire Python desktop application was eliminated from the repository, and `'http://127.0.0.1:7432/*'` was removed from `wxt.config.ts` ([CHANGELOG.md#L135-L137](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/CHANGELOG.md#L135-L137)).
  - A comprehensive regex search across all active source files in `src/` confirms **zero references** to `7432`, `websocket`, or localhost backend daemons (except for optional local Ollama on port `11434`).
  - The extension runs 100% inside the browser as a Manifest V3 extension. Any architectural diagram referencing `ws://127.0.0.1:7432` is an obsolete artifact from v1.0.0.

---

### 2. "API keys stored in encrypted extension storage"

- **Status:** **FALSE**
- **Code Evidence:**
  - [src/lib/storage/secure.ts lines 2-9](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/storage/secure.ts#L2-L9):
    ```typescript
    /**
     * API Key Storage — LOCAL PERSISTENCE MODEL
     *
     * Keys are stored in chrome.storage.local, which is:
     *  - Persisted across browser restarts (no need to re-enter after closing Chrome)
     *  - Sandboxed to this extension's process — other extensions/sites cannot read it
     *  - NOT encrypted — protection is Chrome's extension storage sandbox, not cryptography
     *
     * Do not describe this as "encrypted" in any user-facing copy.
     */
    ```
  - [src/lib/storage/secure.ts lines 22-29](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/storage/secure.ts#L22-L29):
    ```typescript
    export async function saveProviderKeys(providerId: string, keys: ProviderKeys): Promise<void> {
      const sanitized: ProviderKeys = {
        ...keys,
        llmApiKey: keys.llmApiKey.trim(),
        searchApiKey: keys.searchApiKey ? keys.searchApiKey.trim() : undefined,
      };
      await chrome.storage.local.set({ [`keys:${providerId}`]: sanitized });
    }
    ```
  - Keys are written as plain strings directly into `chrome.storage.local`. In Chromium, `chrome.storage.local` is stored as an unencrypted LevelDB database on the user's local disk (`%LocalAppData%\Google\Chrome\User Data\Default\Local Extension Settings\<extension-id>`).
  - There is no WebCrypto `SubtleCrypto.encrypt()` or AES-GCM wrapping. Claiming "encrypted extension storage" in user-facing marketing or documentation directly contradicts the developer's internal code comments.

---

### 3. "Everything local, nothing leaks" (What data is sent to cloud LLM providers?)

- **Status:** **FALSE** (Unless exclusively using local Ollama).
- **Code Evidence:**
  - **DOM Content & Page Text:** [src/lib/agent/core/tool-dispatcher.ts#L412-L440](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L412-L440) extracts full page titles, visible text, links, and forms and appends them to the ReAct `transcript`.
  - **Viewport Screenshots:** [src/lib/agent/core/tool-dispatcher.ts#L1535-L1542](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L1535-L1542) and [src/lib/agent/core/react-loop.ts#L705-L734](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L705-L734) capture active tab screenshots (`data:image/png;base64,...`) and transmit them as multimodal `image_url` payloads to cloud LLMs whenever vision is active.
  - **Storage Data:** [src/lib/agent/devtools/tools.ts#L189-L208](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L189-L208) reads `localStorage` or `sessionStorage` and returns the JSON dictionary to the agent transcript.
  - **HTTP Transmission:** [src/lib/llm/client.ts#L155-L160](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/llm/client.ts#L155-L160) sends `body: JSON.stringify(body)` containing the full transcript directly over HTTPS to endpoints such as `https://integrate.api.nvidia.com/v1`, `https://api.openai.com/v1`, `https://api.groq.com/openai/v1`, and `https://generativelanguage.googleapis.com`.
  - **Cookie Leaks:** Cookie *values* are omitted in `readStorage` ([tools.ts#L179-L184](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L179-L184)), but cookie names and domains are sent.
  - **Summary:** Only when configured with Ollama (`http://localhost:11434`) does data stay local. When configured with default cloud providers, web page contents and screenshots are actively transmitted to third-party cloud servers.

---

### 4. "Zero telemetry"

- **Status:** **VERIFIED**
- **Code Evidence:**
  - A full-codebase scan confirms no references to Google Analytics (`gtag`), Segment, PostHog, Mixpanel, Sentry, Bugsnag, or custom phone-home beacons.
  - The terms "telemetry" throughout the code refer strictly to:
    1. The synthetic mouse cursor and action intent badges ([src/lib/agent/page-effects.ts#L393](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/page-effects.ts#L393)).
    2. The local reasoning log table in the side panel ([src/entrypoints/sidepanel/components/TracePanel.tsx#L125](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/components/TracePanel.tsx#L125)).
  - The extension does not track user behavior or send telemetry back to the author.

---

### 5. "Routes to OS, browser, email, files, or scheduler" and "spoken summary"

- **Status:** **PARTIAL / FALSE**
  - **Routes to OS:** **FALSE**. Manifest V3 extensions cannot launch local OS executables, execute shell commands, or interact with native OS windows. (This existed in v1.0.0 Python Tkinter app, now removed).
  - **Routes to Browser:** **VERIFIED**. Direct control over Chrome tabs, cookies, storage, scripts, and CDP sessions ([src/lib/agent/tools/tab-manager.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/tools/tab-manager.ts)).
  - **Routes to Email:** **FALSE**. There is no email client, SMTP/IMAP transport, or Outlook COM bridge in the extension. The legacy Outlook integration documented in CHANGELOG.md was removed. In the current codebase, "email" only appears as a form input type or as a sensitive domain pattern (`outlook.live.com`).
  - **Routes to Files:** **PARTIAL**. Operates an internal **IndexedDB Virtual File System** (`/notes`, `/research`, `/code`, `/data`) ([src/lib/workspace/vfs.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/workspace/vfs.ts)). Files can be downloaded to the browser's download directory via `chrome.downloads.download()`, but the agent cannot read or write arbitrary files on the host OS file system.
  - **Routes to Scheduler:** **PARTIAL**. Implements `chrome.alarms` in [src/lib/storage/watch.ts#L100-L135](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/storage/watch.ts#L100-L135), but this is strictly used for page change monitoring (Watch engine price/stock alerts), not for scheduling general agent tasks, natural language cron jobs, or email sequences.
  - **Spoken Summary:** **VERIFIED**. Implemented in [src/lib/voice/speech.ts#L373-L435](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/voice/speech.ts#L373-L435) via `AudioBriefing.speak()`. Strips markdown headers, code blocks, and table pipes (`cleanForSpeech()`) and speaks the summary using `window.speechSynthesis.speak(new SpeechSynthesisUtterance(...))`.

---

### 6. Policy tiers T0–T3 enforcement and that blocked domains/methods (Browser.*, Target.*, Storage.getCookies, chrome://, file://) are truly fail-closed

- **Status:** **PARTIAL**
- **Code Evidence:**
  - **Method Allowlist & Tier Hierarchy:** [src/lib/agent/devtools/policy.ts#L22-L34](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/policy.ts#L22-L34) defines `FORBIDDEN_CDP_PATTERNS` blocking `Browser.*`, `Target.*`, `Storage.getCookies`, `Network.getAllCookies`, `Security.*`, `IO.*`, etc. This is checked first in `isMethodAllowedForTier()` ([policy.ts#L182-L185](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/policy.ts#L182-L185)).
  - **Tier Auto-Elevation Clamp:** [src/lib/agent/devtools/cdp-session.ts#L306-L312](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L306-L312) checks that requested session tier cannot exceed the user's configured ceiling in settings (`devtoolsMaxTier`).
  - **Bypasses & Loopholes:**
    1. **`skipHitl` Tier Bypass:** [src/lib/agent/devtools/cdp-session.ts#L316-L317](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L316-L317):
       ```typescript
       const isInternalReadEval = method === 'Runtime.evaluate' && options.skipHitl === true;
       if (!isInternalReadEval && !isMethodAllowedForTier(method, currentTier)) { ... }
       ```
       If any caller specifies `skipHitl: true`, `Runtime.evaluate` (a Tier T3 method) is executed even if the active session is locked to Tier T0 or T1!
    2. **Omission in `FORBIDDEN_SCHEMES`:** [src/lib/agent/devtools/policy.ts#L163-L170](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/policy.ts#L163-L170):
       ```typescript
       export const FORBIDDEN_SCHEMES = [
         'chrome:',
         'chrome-extension:',
         'edge:',
         'about:',
         'data:',
         'view-source:',
       ];
       ```
       Notice `file:` and `javascript:` are **missing** from `FORBIDDEN_SCHEMES`. While standard local `file:///path` has an empty hostname (`!host`) and is blocked at line 214, a UNC file URL (e.g. `file://smb-server/share`) has a hostname and is NOT blocked by `FORBIDDEN_SCHEMES`.

---

### 7. TOCTOU hash binding on HITL approvals

- **Status:** **PARTIAL**
- **Code Evidence:**
  - **DOM Element Fingerprint Verification (VERIFIED):** [src/lib/agent/core/tool-dispatcher.ts#L688-L730](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L688-L730). When an interactive action requires human confirmation, `expectedFingerprint` (tag name, normalized text, href, aria-label, `data-nim-id`) is recorded. After the user approves, the element is re-evaluated immediately prior to clicking; if the tag or link destination shifted during the prompt wait, execution aborts with `TOCTOU_MISMATCH`.
  - **CDP Payload Hash Binding (PARTIAL):** [src/lib/agent/devtools/cdp-session.ts#L376-L393](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L376-L393). The infrastructure computes `payloadHash = await computePayloadHash({ method, params })`. If `options.expectedPayloadHash` is provided, it verifies the hash matches. However:
    - In [src/lib/agent/devtools/tools.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts), `editElement` (line 280), `editStyles` (line 360), `liveEditScript` (line 401), and `runInPage` (line 450) **never supply `expectedPayloadHash`** when calling `cdpSession.send()`.
    - Only unit tests in `devtools.test.ts` supply `expectedPayloadHash`. In real agent runs, `options.expectedPayloadHash` is `undefined`, meaning the hash verification check ([cdp-session.ts#L380](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/cdp-session.ts#L380)) is skipped entirely!

---

### 8. Atomic rollback of DOM/CSS changes

- **Status:** **FALSE**
- **Code Evidence:**
  - **DOM Rollback:** [src/lib/agent/devtools/tools.ts#L568-L581](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L568-L581). `undoDevToolsEdit` pops the snapshot and calls `DOM.setOuterHTML` with `snapshot.previousValue`. This is **not atomic**: if subsequent DOM mutations changed child nodes or replaced the parent node, the rollback fails or overwrites subsequent state.
  - **CSS Rollback (Missing Implementation):** [src/lib/agent/devtools/tools.ts#L561-L587](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/devtools/tools.ts#L561-L587):
    ```typescript
    export async function undoDevToolsEdit(ctx: DevToolsToolContext): Promise<string> {
      const snapshot = cdpSession.popUndoSnapshot(ctx.tabId);
      if (!snapshot) {
        return 'No previous DevTools edits found to undo on this tab.';
      }

      try {
        if (snapshot.type === 'html') {
          const doc = await cdpSession.send<{ root: { nodeId: number } }>(ctx.tabId, 'DOM.getDocument');
          const nodeRes = await cdpSession.send<{ nodeId: number }>(ctx.tabId, 'DOM.querySelector', {
            nodeId: doc.result!.root.nodeId,
            selector: snapshot.target,
          });
          if (nodeRes.result?.nodeId) {
            await cdpSession.send(ctx.tabId, 'DOM.setOuterHTML', {
              nodeId: nodeRes.result.nodeId,
              outerHTML: snapshot.previousValue,
            }, { tier: 'T2', skipHitl: true });
            return `Reverted outerHTML on "${snapshot.target}" to previous snapshot state.`;
          }
        }

        return `Reverted ${snapshot.type} edit on "${snapshot.target}". (Edits are runtime-only and vanish on reload).`;
      } catch (err) {
        return `Failed to undo edit: ${err}`;
      }
    }
    ```
    Notice line 583: If `snapshot.type === 'style'`, there is **NO code to restore CSS**! It does not call `CSS.setStyleTexts`. It simply returns `"Reverted style edit..."` without executing any rollback command whatsoever.

---

### 9. ESC / Stop kill-switch really aborts streams, sub-agents, and detaches the debugger

- **Status:** **PARTIAL**
- **Code Evidence:**
  - **Stop Button (`AGENT_STOP`):** **VERIFIED**.
    - [src/entrypoints/sidepanel/App.tsx#L265-L272](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/App.tsx#L265-L272) sends `AGENT_STOP` when the user clicks the Stop button.
    - [src/entrypoints/background.ts#L211-L222](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/background.ts#L211-L222):
      ```typescript
      if (message.type === 'AGENT_STOP') {
        if (activeEngine) {
          activeEngine.abort();
          activeEngine = null;
        }
        void cdpSession.detachAll('Agent stopped');
        if (message.taskId) {
          void specialistRegistry.cancelAllForTask(message.taskId);
        }
        sendResponse({ status: 'stopped' });
        return true;
      }
      ```
    - `activeEngine.abort()` signals `AbortController`, severing in-flight `fetch` requests ([src/lib/llm/client.ts#L150-L152](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/llm/client.ts#L150-L152)). `specialistRegistry.cancelAllForTask()` cancels running sub-agents, and `cdpSession.detachAll()` detaches debugger sessions across all tabs.
  - **ESC Keybinding:** **FALSE**.
    - The repository contains **zero keyboard event listeners for `Escape`** in the side panel UI or content scripts.
    - [src/entrypoints/sidepanel/components/ChatPanel.tsx#L889-L894](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/entrypoints/sidepanel/components/ChatPanel.tsx#L889-L894) only listens for `Enter`.
    - In v1.0.0, the Tkinter desktop HUD had a global keyboard hook for `ESC`. When migrated to the browser extension, the feature was documented in the README and marketing materials, but the `keydown` event listener was never implemented in the React UI or `manifest.commands`.

---

### 10. CostGuard hard ceilings actually enforced before each LLM call

- **Status:** **PARTIAL**
- **Code Evidence:**
  - **In `ReActLoopController`:** [src/lib/agent/core/react-loop.ts#L257-L297](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L257-L297) calls `checkBudget(estimatedTokens, 0.5, this.config.costLimits)`. If the per-task or daily ceiling would be exceeded, it pauses the loop and prompts for user override.
  - **Flaws & Gaps:**
    1. **Hardcoded Model Cost:** Line 262 hardcodes `0.5` ($0.50 per 1M tokens) for all models. If the user selects GPT-4o ($10/M tokens) or Claude 3.5 Sonnet ($15/M tokens), the dollar calculation is 20× to 30× lower than actual costs.
    2. **Skipped in Deep Research:** [src/lib/agent/deep-research.ts](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/deep-research.ts) executes autonomous multi-turn web search and LLM synthesis loops without ever calling `checkBudget()` or `recordUsage()`.
    3. **Missing Usage in Stream/Ollama:** [src/lib/agent/core/react-loop.ts#L391-L394](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L391-L394) only records usage if `response.usage?.total_tokens` is populated. When using endpoints that omit token counts, `recordUsage()` is skipped completely, allowing infinite unmetered calls.
    4. **Specialist Sub-Agents:** [src/lib/agent/specialist/specialist-runner.ts#L180](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/specialist/specialist-runner.ts#L180) records worker usage to an ephemeral in-memory map, but never calls `recordUsage()` on the persistent `CostState`, bypassing daily limits.
