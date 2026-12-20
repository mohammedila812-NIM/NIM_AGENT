# NIM Agent — Master Implementation Plan v2 (Review-Hardened)

> **Status:** EXECUTION PLAN v3 — **Hardened after 3-agent plan review + 4-agent full-codebase audit (125 files).**  
> **Full Bug Register:** [12_full_codebase_bug_audit.md](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/analysis/12_full_codebase_bug_audit.md) (**20 CRITICAL, 43 HIGH, 51 MEDIUM, 39 LOW** verified bugs — **ZERO** source edits applied yet).  
> **Repository Branch:** `phase2-batch-a` (base HEAD `c67e788`, version `1.6.0`)  
> **UI Backup:** `backups/ui-pre-overhaul-2026-12-20/` (`26` files, `342,060` bytes — add `backups/` to `.gitignore` in Stage 0!)  
> **Latest Verified Baseline:** `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run` (`61/61` files, `501/501` tests), `npm run build` (`1.37 MB` at `.output/chrome-mv3`), Playwright `sensitive-ui-e2e.spec.ts` (`3/3`, `11.5s`).  
> **Reality Check on Batch B:**  
> - `src/lib/agent/specialist/tab-lock.ts` exists, **but leaks the lock** on `CROSS_PROVIDER_BLOCKED` (`specialist-registry.ts:90-112`).  
> - `computePayloadHash` helper exists (`cdp-session.ts:68`), **but zero production callers pass `expectedPayloadHash`** (`devtools/tools.ts:282,301,370,403,459,543` discard `payloadHash`).  
> - `offscreen` keepalive does **not** exist yet.  
> - `recoverInterruptedTasks()` only marks checkpoints `'paused'` (and doesn't update `StoredTask`).

---

## 1. End-to-End Architecture & Dependency Roadmap

```mermaid
flowchart TD
    S0["Stage 0: Commit & Branch Hygiene\n(.gitignore backups/, commit verified work)"]
    S1["Stage 1: Security Hotfixes + UX Fixes + Batch B Closure\n(Incognito fail-closed, redact.ts, tab-lock leak,\nHash binding, Macro bg state, Omnibox, Glass modal,\nCheckpoint recovery, Offscreen eval)"]
    PRE["Stage 1.5: CostGuard Scoped Buckets + Legacy Graph Prep\n(cost-guard.ts atomic buckets, graph-db close+retire)"]
    M1["Stage 2 (M1): Core Memory Store & Poisoning Gate\n(nim-brain-memory-v1, rawHumanTurnText, taint,\nscanner+FORBIDDEN_KG, site exclusion, consent)"]
    M2["Stage 3 (M2): Preference Learning & Safe Retrieval\n(Fast-Path + Rollback Undo, Consolidator 60s idle,\nBM25+Graph 5 items/400 tok, XML quarantine)"]
    M3["Stage 4 (M3): Liquid Glass Memory Tab & SVG Graph\n(More sheet + badge, List, Force SVG <10KB,\nTimeline, Import Gate, Opt-in UI, Wipe All)"]
    M4["Stage 5 (M4): Proactive Suggestions Engine\n(2/hr cap, Quiet hours, Backoff, 8s pill)"]
    M5["Stage 6 (M5): Graduated Autonomy Ladder (L0–L4)\n(Hard L2 ceiling incl. data_export & fail-closed,\nexactOrigin trust, Instant Undo Demote)"]
    M6["Stage 7 (M6): Background Autonomous Swarms\n(Alarm queue, Scoped cap, Offscreen + Keepalive)"]
    OPT["Optional Track: Upgrade chrome-ai.ts (window.ai → LanguageModel) · NEW-03 OOPIF · NEW-04 Clipboard"]

    S0 --> S1
    S1 --> PRE
    PRE --> M1
    M1 --> M2
    M2 --> M3
    M2 --> M4
    M2 --> M5
    S1 -.->|"Real offscreen reason\n+ recovery + hash binding"| M6
    M5 --> M6
    M2 -.-> OPT
```

---

## 2. Locked Design Decisions (from `analysis/08_open_questions.md`)

| # | Decision | Default Locked In | Single Override Point |
|---|---|---|---|
| Q1 | Agent "remember" tool write authority | **Proposal-only (`pending_review`)** unless matched against **`rawHumanTurnText`** (stripped of `<untrusted_external_content>`, Sentinel, and context-menu wrappers — never `getUserPrompts()`!) with full-clause intent check | `validation-gate.ts` |
| Q2 | Legacy `nim-knowledge-graph` (`src/lib/knowledge/graph-db.ts:18`) | **Clean purge** after `db.close()` + clearing in-memory Maps + retiring/redirecting **all 10+ live callers** so tools never recreate the legacy DB | `db.ts` + `graph-tools.ts` |
| Q3 | Prompt memory blast-radius budget | **Max 5 items AND max 400 tokens** per task (using `estimateTokenCountFromChars` in `cost-guard.ts:13`) | `retrieval.ts` constants |
| Q4 | Retrieval method | **Pure deterministic lexical + 1-hop graph** (`0 KB` bundle overhead, `P >= 0.85`, `R >= 0.80`, p95 `< 5 ms`) | `retrieval.ts` |
| Q5 | Graph visualization library | **Custom declarative React SVG force layout (`< 10 KB` raw)** with `requestAnimationFrame` cleanup on unmount | `MemoryGraph.tsx` |
| Q6 | Proactive suggestion surface | **Side panel card + optional auto-dismissing 8 s in-page glass pill** | `suggestions/surface.ts` |
| Q7 | Autonomy promotion threshold | **10 consecutive approvals, 0 undos/stops, across ≥ 3 distinct calendar days, bound to `(actionClass, exactOrigin)` + explicit user accept** | `autonomy/ladder.ts` |
| Q8 | Legacy rolling memory (`session-memory.ts`) | Already in `role: 'user'` (`session-memory.ts:147-152`); standardize tag (`<stored_user_context>` vs `<prior_conversation_summary>`), add incognito + `cost-guard` + `redactSensitiveText` on short/recent turns | `session-memory.ts` |

---

## 3. Stage-by-Stage Implementation Specification

### Stage 0 — Commit & Branch Hygiene (Effort: XS · ~45 min)
- Add `backups/` to `.gitignore` so the 26-file UI backup stays local and untracked.
- Split the 48 modified files + new modules into clean verified commits (or 1 baseline checkpoint commit + 1 docs commit):
  1. `fix(voice): upgrade to 16kHz PCM WAV, pre-roll ring buffer, bandpass VAD & Whisper guards`
  2. `feat(ux): add nim omnibox, slash commands, @mentions, live macro recorder, data grid, custom cards & sound presets`
  3. `feat(ui): Apple Liquid Glass overhaul, 4 live color themes & closed Shadow DOM corner widget`
  4. `docs(plan): add analysis documents 00–11` *(include `00–08` alongside `09–11` so nothing stays untracked!)*
- Create feature branch `feat/batch-b-and-phase3` before Stage 1.

---

### Stage 1 — Security Hotfixes + Critical Bug Fixes + UX Fixes + Batch B (Effort: XL · ~5–6 days)

> **Prioritize the 20 CRITICAL bugs from [12_full_codebase_bug_audit.md](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/analysis/12_full_codebase_bug_audit.md) BEFORE building any Phase 3 feature.**

#### 1A-0. Critical Security & Crash Hotfix Sprint *(NEW from Full-Codebase Audit)*
1. **Origin & Auth Bypass Fixes:**
   - `background.ts:666-672`: Require `isExtensionOrigin(sender)` on `HITL_RESPONSE` listener #2 (or route through single validated listener map).
   - `background.ts:247-331,341`: Pin `PAGE_CHANGE_DETECTED` to `sender.tab.id`, read `autonomousInstruction` strictly from `getActiveWatcher`, check `sender.tab?.incognito` before `saveUnseenAlert`.
   - `background.ts:208-235` + `port-manager.ts:16-19`: Enforce `isExtensionOrigin(sender)` on `AGENT_RESUME`, `AGENT_STOP`, and `'sidepanel-stream'` port.
   - `protocol.ts:84-87,225-231`: Restrict `ConversationTurnSchema.role` to `'user' | 'assistant'`; validate `BRIDGE_CONNECT` URL scheme/host.
   - `SettingsPanel.tsx:255` + `ResearchPanel.tsx:106,193`: Clear/gate `customBaseUrl` strictly to `providerId === 'custom'` (stops leaking API keys to stale URLs!).
2. **HITL, Sensitive-Field & Quarantine Bypass Fixes:**
   - `subagent-runner.ts:285-290`: Remove permissive `/search|filter|sort|find|query|apply/i` auto-approval bypass.
   - `tool-dispatcher.ts:1073`: Replace hardcoded `isSensitiveApproved = true` with dedicated `sensitiveWriteApproved`.
   - `react-loop.ts:796` + `checkpoint.ts:34`: Fix `type` vs `tool` mismatch so sensitive checkpoint redaction actually executes!
   - `tasks.ts:106-131`: Scrub ALL writing tools (`type_text`, `act_on_element`, `fill_form`, `trusted_type`) inside `saveMacro`.
   - `page-extractor.ts:98-100,207`: Stop falling back to `inputEl.value` in `buildElementLabel()` and stop overwriting `[REDACTED]` `<select>` values.
   - `triad/validator.ts:51-55,144-155`: Stop sending `btoa(inputs)` to cloud LLM; use real non-reversible hash excluding sensitive inputs.
   - `quarantine.ts:143,154-163,194`: Scan full payload (not just first 8k of 30k) and fail closed on malformed JSON.
   - `prompts.ts:211-215` + `tool-dispatcher.ts:162`: Escape `source` attribute in `wrapUntrustedContent`, strip all XML delimiters, always wrap `web_search` output.
   - `context-menu.ts:59-75`: Wrap `selectionText` and `pageUrl` in `wrapUntrustedContent`.
   - `screenshot.ts:126-128,166-171,183` + `set-of-marks.ts:120`: Fail closed on mask failure, pass `tab.windowId` to `captureVisibleTab`, expand Shadow DOM/hyphen/label masking.
   - `state-inspector.ts:22-31,145-163`: Check `isDevToolsBlockedUrl` and block `document.cookie`/`localStorage`/`sessionStorage`/proto traversal.
3. **CDP, DevTools & Export Critical Fixes:**
   - `devtools/tools.ts:429-431` (`mock_request`), `:487-497,534` (`trusted_click`/`trusted_type`), `:261-273,294-311,350-358,388-417` (`undo_devtools_edit` deleting DOM via empty `outerHTML`!).
   - `devtools/cdp-session.ts:248,371-376,388-394,446-451`: Require `devtoolsEnabled === true`, unify tier fallback, enforce tier on internal eval, add missing 5 mutating/exec methods (`Runtime.callFunctionOn`, `Input.insertText`, `DOM.removeNode`, `DOM.removeAttribute`, `Page.handleJavaScriptDialog`) to `requiresHitl`.
   - `sensitive-fields.ts:682,714-817,879-883`: Add `'webNavigation'` (or `tabs.onUpdated` origin-change cleanup), fail closed on incognito catch, exact-host matching, TTL/cap.
   - `playwright-generator.ts:79,141-161,219-285`: Escape TS/Python strings & validate `pixels`/`state`, redact `act_on_element` & URLs.
   - `vfs.ts:52-60,473-488` + `exporter.ts:53,158-163` + `WorkspacePanel.tsx:166`: Fix path traversal / Zip Slip / `//folder` empty ZIP export / unvalidated backup import.
4. **Core Crash, Voice, LLM & UI High-Value Bug Fixes:**
   - `page-effects.ts:68,76,141,145`: Wrap `fxClick`/`fxType` `executeScript` & `querySelector` in `try/catch` (fixes crash on numeric IDs!).
   - `react-loop.ts:42,533-541`: Populate `scopeDomains` from starting tab hostname; cap specialist wait spin-loop.
   - `tool-dispatcher.ts:1296`, `extract.ts:84`, `reflector.ts:122`, `form-filler.ts:234`: Coalesce optional `undefined` `executeScript` args to `null`/`''`.
   - `voice/speech.ts:550,568,607-625,917-1040`: Never auto-fallback from local provider to cloud without consent, return `''` on empty HTTP 200, move Gemini key to header, cap PCM chunks + run-generation guard on `start()`/`stop()`.
   - `llm/client.ts:67-119,231-299` + `streaming.ts:14-54` + `model-registry.ts:45,83,255,268`: True SSE streaming, no 4xx retries, cap `Retry-After`, fix `includes('local')` `$0` bypass & regexes.
   - `sentinel/change-detector.ts:435-480,626-631,795-836,865-954`: Defer card/audio teardown so stop-after-change plays chime & shows card; clear timers; skip Section A on scoped selectors; redact alert values/URLs.
   - `background.ts:118-126,422-429`, `App.tsx:106-251,362-372`, `ChatPanel.tsx:126,229,236,560-566`, `style.css:5-69,281-305`, `overlay/mount.ts:50-55`: Engine start mutex, port reconnect + `activeTaskId` sync, redact chat step cards, filter incognito tabs in `@ Context`, fix `watch-alert-` UUID click, fix `[data-nim-theme]` overriding `prefers-reduced-transparency`/`prefers-contrast`, fix highlight scroll offset, fix double alert sound!

#### 1A. Incognito Fail-Closed & URL/Key Redaction Hardening *(NEW — Blocker Fixes)*
- **Files:** `src/lib/security/incognito.ts`, `src/lib/security/redact.ts`, `src/lib/storage/tasks.ts`, `src/lib/security/audit-log.ts`, `src/lib/agent/checkpoint.ts`.
- **Fixes:**
  1. Require explicit `tabId` on `isTabIncognito(tabId)` for background/async callers (`graph-db.ts:32`, `checkpoint.ts:53`, `tasks.ts:71,102`, `entity-extractor.ts:148`, `session-store.ts:46,93`, `vfs.ts:110`). Fail **closed** (`true`) if `chrome.tabs` is unavailable/throws when checking persistence!
  2. Add incognito guard to `src/lib/security/audit-log.ts:24-37` (matching `devtools/audit-log.ts:33`).
  3. Extend `src/lib/security/redact.ts`:
     - Redact **URL hash fragments** (`#access_token=`, `#id_token=`, etc.) — `redactUrl` currently stops at `#`.
     - Detect bare API key prefixes (`sk-`, `nvapi-`, `AIza`, `gsk_`, `ghp_`, `AKIA`), unquoted `password=foo` / `api_key: bar`, Amex 4-6-5 grouped cards, and add `code`, `sid`, `csrf`, `nonce`, `state`, `sig`, `reset`, `invite` to `SENSITIVE_KEY_PATTERN`.
  4. Run `redactUrl` on **every** `action.args.url` inside `saveMacro` (`tasks.ts:105-131`) — both `navigate_to` and `click_element`/`type_text`/`select_option`.
  5. Document/evaluate `manifest.incognito: 'split'` vs `'not_allowed'` vs `'spanning'` (in `'spanning'`, SW + offscreen doc are shared across normal and incognito windows!).

#### 1B. Multi-Page Macro Recording in Background + `www.` Normalization
- **Files:** `src/entrypoints/background.ts`, `src/lib/agent/macro-recorder.ts`, `src/lib/agent/macro-executor.ts`, `src/entrypoints/sidepanel/components/TaskPanel.tsx`.
- **Fixes:**
  1. **Move recording state** (`isRecording`, `recordingTabId`, `lastRecordedUrl`, `recordedSteps`, `startDomain`) out of `TaskPanel.tsx` (which **unmounts on every tab switch** in `App.tsx:495,532`, stranding `window.__nimMacroRecording = true`!) into **`background.ts` backed by `chrome.storage.session`**. `TaskPanel` becomes a thin view.
  2. Check **`!tab.incognito`** and **pin strictly to `recordingTabId`** in `chrome.tabs.onUpdated`.
  3. Handle both `changeInfo.url` (SPA `pushState`/`replaceState`) and `status === 'complete'`. Normalize `origin + pathname + search` (ignoring hash-only changes), ignore `chrome://` / `about:blank`, **collapse consecutive un-interacted `navigate_to` redirects**, and redact URLs immediately via `redactUrl`.
  4. Fix **`www.` normalization mismatch** between `TaskPanel.tsx:90` and `macro-executor.ts:45-49,319,326` so `www.example.com` and `example.com` match consistently.

#### 1C. Omnibox Cold-Start Side Panel Open (`src/lib/agent/omnibox.ts`)
- **Fixes:**
  1. Cache `lastActiveWindowId`/`lastActiveTabId` in memory **and** persist to `chrome.storage.session` (hydrate on SW wake).
  2. **Pre-warm cache inside `onInputChanged`** via non-blocking `chrome.tabs.query({ active: true, lastFocusedWindow: true })` (not `currentWindow` inside a SW!).
  3. Ignore `chrome.windows.WINDOW_ID_NONE` (`-1`).
  4. Call `chrome.sidePanel.open({ windowId })` **synchronously** at the top of `onInputEntered` before any `await`, keeping best-effort async fallback.
  5. Update `src/lib/agent/omnibox.test.ts:59` mock & assertion accordingly.

#### 1D. Liquid Glass Masked Modal & Macro Sensitive-Replay Hardening (`TaskPanel.tsx` + `macro-executor.ts`)
- **Fixes:**
  1. Update `onPromptSensitiveInput` signature (`macro-executor.ts:34`) to pass **`(fieldClass, targetLabel, targetDomain)`** from the actual replayed `tabId` (never query active tab from React!).
  2. **Disable LLM self-healing selector relocation on sensitive `type_text` steps** (`macro-executor.ts:613`) without re-prompting/re-verifying the target element.
  3. Validate **`http:` / `https:` scheme** in `macro-executor.ts:315-326,599` before `chrome.tabs.update` so `javascript:` / `file:` / `chrome:` cannot bypass `allowedDomains` when `stepTargetDomain` is `null`.
  4. Pass real `domain` + `isIncognito` to `recordSensitiveWriteEvent` (`macro-executor.ts:467-475`).
  5. Render modal as **`fixed inset-0 z-50`** (not inline inside scrollable `TaskPanel`), with `role="dialog"`, `aria-modal="true"`, `data-testid="macro-sensitive-modal"`, `useRef` value wiped on submit/cancel/unmount/`visibilitychange`/`Escape` (`e.stopPropagation()` so global ESC kill-switch doesn't clash), `autoComplete="off"`, `spellCheck={false}`, `data-lpignore="true"`, `data-1p-ignore="true"`, and re-mask eye toggle on blur.
  6. Update Flow 4 in `e2e/security/sensitive-ui-e2e.spec.ts:411-428` to drive the glass modal (and keep Flows 1–3 HITL selectors untouched).

#### 1E. Batch B Completion (`tab-lock`, `expectedPayloadHash`, Checkpoint Recovery, Offscreen Keepalive)
- **Fix `tab-lock.ts` leak:** Release tab lock in `finally` / before `CROSS_PROVIDER_BLOCKED` early return in `src/lib/agent/specialist/specialist-registry.ts:90-112`.
- **Wire `expectedPayloadHash` end-to-end (real TOCTOU protection):** Update `src/lib/agent/devtools/tools.ts:282,301,370,403,459,543` to capture `payloadHash` from `onHITLRequired` and pass `expectedPayloadHash` to `cdp-session.ts`; fail closed (deny) when `onHITLRequired` is omitted on T2/T3 mutating calls (`cdp-session.ts:473-496`); use canonical sorted-key JSON hashing.
- **Fix `recoverInterruptedTasks()` & `checkpoint.ts`:**
  1. Preserve `originalTimestamp` / `createdAt` separately from `updatedAt` in `checkpoint.ts:48` (currently overwrites `timestamp: Date.now()`).
  2. Sanitize sensitive args for `fill_form`, `act_on_element`, and `trusted_type` (not just `type_text` at `checkpoint.ts:34-40`).
  3. Add explicit `bypassIncognitoCheck` for recovery updates of existing non-incognito checkpoints (`checkpoint.ts:53`).
  4. Sync `StoredTask.status = 'paused'` alongside checkpoint updates (`background.ts:767-773`) so `TaskPanel.tsx:441` actually renders the **Resume** button!
  5. Extend `findInterruptedTasks()` + `react-loop.ts:322,339` to persist/recover `'hitl_waiting'` checkpoints and verify `isTabIncognito()` + `taskScopeDomains` in `handleAgentResume` (`background.ts:390-409`).
  6. Upgrade `e2e/platform/sw-resume.spec.ts` from a smoke check to a real SW termination/reload + `< 5 min` Resume vs `>= 5 min` paused-only E2E test.
- **Offscreen Keepalive (MV3-compliant):**
  - Use WXT directory convention **`src/entrypoints/offscreen/index.html` + `src/entrypoints/offscreen/main.ts`** (NOT sibling `offscreen.html`/`offscreen.ts` which collides in WXT 0.21.4!).
  - Add `'offscreen'` to `wxt.config.ts` `manifest.permissions` and add **`KEEPALIVE_PING` + `KEEPALIVE_PONG`** to `MessageSchema` in `src/lib/messaging/protocol.ts` + explicit `sendResponse` handler in `background.ts`.
  - Use a valid Chrome `chrome.offscreen.Reason` backed by real functionality (e.g. host real Sentinel `PLAY_ALERT_SOUND` audio or a dedicated background worker — never `TESTING`, and remember `AUDIO_PLAYBACK` auto-closes when silent after ~30s).
  - Serialize creation via an in-flight `Promise` mutex checking `chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })`, send pings every `10–15s`, close orphan offscreen docs on SW startup when no lease is held, never log/persist incognito task IDs, and ensure `releaseKeepalive(taskId)` runs in `currentRun`'s `finally` (`background.ts:736`).

---

### Stage 1.5 — Prerequisite Foundations for Phase 3 (Effort: S · ~1 day)

1. **`src/lib/agent/cost-guard.ts` Scoped Atomic Daily Buckets:**
   - Refactor single global `costState` (`:29-52,66-90,120-131`) into scoped daily buckets **`'main' | 'memory' | 'suggestions' | 'swarm'`** using serialized write queue (or per-bucket keys) + per-run swarm counters.
   - Default daily memory budget: **`$0.05 / 20k tokens`**.
2. **Close & Retire Legacy `nim-knowledge-graph` Callers (Q2):**
   - Add `db.close()` + clear `inMemoryNodes`/`inMemoryEdges` Maps (`graph-db.ts:23-24,90-120`) before `indexedDB.deleteDatabase('nim-knowledge-graph')`.
   - Retire/redirect **all 10+ live callers**: `graph-tools.ts`, `entity-extractor.ts`, `tool-dispatcher.ts:1605-1622`, `tools/index.ts:716-748`, `tools/schemas.ts:248-262`, `prompts.ts:121-123,172-174`, `quarantine.ts:49,87-88`, `SettingsPanel.tsx:10`, `ChatPanel.tsx:95-97,112-114`, `messaging/protocol.ts:38-40`, and the 3 graph tests.
3. **Fix `src/lib/agent/core/tool-dispatcher.ts:925-933` fail-open:**
   - During `isAutonomous && !allowSending`, if `ctx.callbacks.onHITLRequired` is undefined, **explicitly DENY** (never silently execute `type_text` and never hang 120s like `background.ts:641-643`).

---

### Stage 2 — Phase 3 M1: Core Memory Store & Poisoning Gate (Effort: M · ~3.5 days)

Standardize module path: **`src/lib/memory/`**.

- `types.ts`:
  - `MemoryKind`: `'preference' | 'user_fact' | 'episode' | 'procedure'`
  - `Provenance`: `'user_explicit' | 'user_correction' | 'user_approval_behavior' | 'agent_observed' | 'agent_inferred' | 'page_derived'`
  - `MemoryStatus`: `'active' | 'pending_review' | 'quarantined' | 'superseded' | 'deleted'` *(includes `'quarantined'`!)*
  - `SensitivityClass`: `'public' | 'personal' | 'health' | 'finance' | 'politics' | 'religion' | 'sexuality' | 'location'`
  - `MemoryItem`: includes **`provenanceEvidence`** (`{ sessionId, turnIndex, url?, sourceSnippet? }`), **`sourceUrl`**, **`sourceOrigin`**, **`taint`**, bi-temporal fields, `pinned?`, `ttlDays?`.
- `scanner.ts`:
  - Combines `quarantine.ts`, `redact.ts` (hardened in 1A), **`FORBIDDEN_KG_PATTERNS` / `containsForbiddenKgContent` (`src/lib/knowledge/graph-tools.ts:16-37`)**, base64/hex/URL-encoded checks, zero-width/RTL/homoglyph normalization, and **`</stored_user_context>` delimiter stripping** (`prompts.ts:211-213`).
  - Scans **`subject`, `predicate`, `object`, `scope`, AND `text`**.
- `validation-gate.ts`:
  - Enforces **provenance trust hierarchy** (`user_explicit 6 > user_correction 5 > user_approval_behavior 4 > agent_observed 3 > agent_inferred 2 > page_derived 1`).
  - **Verbatim Q1 rule:** Checks strictly against **`rawHumanTurnText`** (new field separated before Sentinel / `<untrusted_external_content>` / context-menu wrapping — never `instruction` or `getUserPrompts()`!) + full-clause negation/question rejection (`"don't always..."`, `"page says 'prefer X'"`).
  - Canonicalizes `(subject, predicate, scope)` (lowercase, trim, strip zero-width/control chars) + **per-turn / per-site write cap** against memory flooding.
  - Enforces **preventive per-site exclusion list** (read + write gate, e.g. banking/internal domains) and **sensitive-category opt-in**.
  - **Taint inheritance:** Derived facts inherit `min(sourceTrust)`.
  - True Purge (`deleteMemory(id)`) deletes both the record AND matching `usage_log` entries.
  - Supports **new `remember_user_preference` tool** (registered in `tools/index.ts`, `schemas.ts`, and `quarantine.ts` as proposal-only!).
- `db.ts`: Pure IndexedDB wrapper (`nim-brain-memory-v1`) + in-memory Map fallback + `purgeLegacyKnowledgeGraph()`.
- **Tests (`src/lib/memory/poisoning.test.ts`):** Sentinel-concatenated spoofing blocked, `getUserPrompts()` bleed blocked, negation/quote blocked, `</stored_user_context>` breakout blocked, base64/zero-width blocked, `page_derived` superseding `user_explicit` blocked, excluded domain blocked, JSON import spoofing blocked, incognito `0` writes, delete purges `usage_log`.

---

### Stage 3 — Phase 3 M2: Preference Learning & Safe Retrieval (Effort: M · ~3.5 days)

- `fast-path.ts`: Rule-based extractors for explicit statements + correction hooks (edit/undo/reject/retry/Stop). Emits persistent inline `"Recently learned"` notice + `"Recent (24h)"` log. **`undoMemoryWrite(id)` restores previously `superseded` item** (`invalidatedAt = undefined`, `supersededBy = undefined`) rather than just deleting!
- `consolidator.ts`: Idle **`>= 60s`**, max **5 sessions/batch**, confidence **`>= 0.85`** auto-proposal threshold, **30-day decay half-life** / **60-day prune** for `agent_inferred`, gated by **`cost-guard.ts` `'memory'` bucket (`$0.05 / 20k tok` default)**.
- `retrieval.ts`: Uses `estimateTokenCountFromChars` (`cost-guard.ts:13`). Enforces **max 5 items / max 400 tokens**, read-time `scanner.ts`, excluded-site filter, BM25-lite lexical + 1-hop graph expansion.
- `session-memory.ts`: Apply `redactSensitiveText` + quarantine to short (`<= 6`) and recent (last 4) turns, add incognito + `cost-guard` check to `generateRollingMemorySummary`.
- `prompts.ts`: Inject inside `<stored_user_context>` XML quarantine only (never `role: 'system'`).
- `TracePanel.tsx`: Per-step **`N Memories Injected`** glass badge.
- **Exit Criteria:** ≥ 20-case retrieval fixture achieves **`precision >= 0.85`**, **`recall >= 0.80`**, **p95 `< 5 ms`**, **overhead `<= 400 tokens`**.

---

### Stage 4 — Phase 3 M3: Liquid Glass "Memory" Tab & Settings Controls (Effort: L · ~4.5 days)

- **Dock placement (`App.tsx`):** Add **Memory** inside `secondaryTabs` (`More` sheet) to preserve the clean 6-slot Floating Glass Dock. Mirror the `pending_review` count badge onto **both** the `More` dock button and the Memory menu item. Switch `More` popover active styles (`App.tsx:562`) to `var(--nim-accent-*)` tokens.
- **`MemoryPanel.tsx` + `MemoryGraph.tsx`:** List view, custom React SVG force layout (**`< 10 KB` raw**; **total M3 bundle delta `< 20 KB`**!), cancels `requestAnimationFrame` on unmount, smooth at 1,000 items, Timeline/"As-of" view, inline Edit/Pin/Mark Wrong/Delete/Forget-this-site/Pause/Export/Wipe All.
- **Import Security Gate:** **JSON Import MUST run every record through `scanner.ts` + `validation-gate.ts` and force `status: 'pending_review'`** (never trust imported `provenance: 'user_explicit'` or `trustLevel: 6`).
- **Settings UI (`SettingsPanel.tsx`):** Per-site exclusion list editor, sensitive-category opt-in toggles (`health`, `finance`, `politics`, `religion`, `sexuality`, `location`), behavior-inference opt-in (default OFF), idle consolidation toggle + daily budget input.
- **First-Run Consent & Honesty Copy:** `[Enable Memory] / [Keep Disabled]` consent banner; update `FirstRunDisclosure.tsx` and `README.md` with exact cloud-LLM transit disclosure, unencrypted local IndexedDB note, and **forbidden-claims check** (ban `"zero-leak"`, `"encrypted brain"`, `"while you sleep"`).
- **Playwright:** Real-Chromium `e2e/memory/memory-tab.spec.ts` (create, graph, edit, supersede, import spoofing rejected, forget site, wipe all → empty IndexedDB) + incognito extension-context check (`e2e/setup/extension-context.ts`).

---

### Stage 5 — Phase 3 M4: Proactive Suggestions Engine (Effort: M · ~3 days)

- **Sensitive sites list (verified correction):** Use **`DEFAULT_DEVTOOLS_BLOCKLIST` (`src/lib/agent/devtools/policy.ts:120-161`)** + **`SENSITIVE_EXTRACTION_DOMAINS` (`src/lib/knowledge/entity-extractor.ts:23-45`)** — *not* `security-patterns.ts` (which has zero domains!).
- **Hard limits:** max **2/hr**, max **6/day**, per-type cooldown, exponential backoff, quiet hours/DND, never while typing/running.
- Separate **`'suggestions'` CostGuard bucket** for optional LLM phrasing. Global OFF switch + per-type toggles.

---

### Stage 6 — Phase 3 M5: Graduated Autonomy Ladder (L0–L4) (Effort: L · ~4 days)

- **HARD CODE-LEVEL L2 CEILING (updated):** `payment`, `communication`, `destructive`, `credential`, `cdp_mutation`, **`data_export`**, **AND any unclassified/new tool action** (`eval_page_script`, `run_in_page`, `live_edit_script`, `mock_request`, `watch_page_changes auto_act`, `delegate_to_specialist`, `workspace_delete_file`, out-of-scope `navigate_to`) **fail closed to L2**.
- **Invariant:** `effectiveLevel = min(userLevel, hardCeiling, existingPolicyFloor)` — never weakens `validateSensitiveWrite`, `verifyAutonomousTier`, or `DEFAULT_DEVTOOLS_BLOCKLIST`.
- **Origin-bound earned trust:** Promotion (`10 consecutive approvals, 0 undos/stops, ≥ 3 calendar days`) bound strictly to **`(actionClass, exactOrigin)`**.
- **Audit keyword hardening (`security-patterns.ts`):** Replace substring `includes()` (`order`→`border`) with word-boundary regexes and add missing destructive/comms/secret keywords (`email`, `wire`, `refund`, `charge`, `revoke`, `purge`, `api_key`, `private_key`, `recovery_phrase`, etc.).
- **Playwright P3 test:** L3 auto-action → click Undo → immediately demoted to L2.

---

### Stage 7 — Phase 3 M6: Background / Scheduled Autonomous Swarms (Effort: XL · ~5 days)

- Queue/defer when `activeEngine` is busy (never call `handleAgentStart` blindly and abort a live user task at `background.ts:422-429`!).
- Dedicated **`'swarm'` CostGuard bucket** + per-run action budget + stop-on-anomaly + summary notification + full audit trace + global **"Pause all autonomy"** switch + `ESC`/Stop.
- Update `FirstRunDisclosure.tsx` & `README.md` to disclose unattended cloud LLM page transit.

---

### Optional Parallel Track
- **F6 — Chrome Built-in AI:** Upgrade existing **`src/lib/llm/chrome-ai.ts`** (80 lines, currently legacy `window.ai.languageModel`) to modern `LanguageModel` API when available.
- **`NEW-03` — CDP OOPIF:** `Target.attachToTarget` for cross-origin iframes in `cdp-session.ts`.
- **`NEW-04` — Clipboard Read Provenance:** Default `UNKNOWN_EXTERNAL` on any future clipboard-read tool.
- **F7 — Pyodide Plugin:** Optional downloadable WASM runtime (kept out of core extension zip).

---

## 4. Estimated Timeline (Realistic, Full-Audit-Adjusted)
- **Stage 0:** ~45 min  
- **Stage 1 (20 Critical + Top High Bugs + UX Fixes + Batch B):** ~5–6 days  
- **Stage 1.5 (CostGuard Scoped Buckets + Legacy Graph Retire + Fail-Closed):** ~1 day  
- **Stages 2–4 (M1–M3 Memory Core + UI, `< 20 KB` delta):** ~11–12 days  
- **Stages 5–6 (M4 Suggestions + M5 Autonomy):** ~7 days (parallelizable after M2)  
- **Stage 7 (M6 Background Swarms):** ~5 days
