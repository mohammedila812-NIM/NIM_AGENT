# Hardening & Reliability Implementation Plan

**Workspace:** `c:\Users\maham\Desktop\NIM_AGENT-1.1.0`  
**Status:** Read-only audit complete â€” plan drafted for review (no source edits yet).  
**Method:** Every item was verified directly against `src/` by three parallel read-only audit subagents (Security & Trust, Research & Storage, UI & Concurrency).

---

## 1. Honest Verification Matrix (Original List + Newly Discovered Bugs)

| ID | Area | Original Claim | Verified Severity | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| **H-01** | `summarizer.ts` + 4 callers | High: prompt injection | **High** | Confirmed | `src/lib/agent/tools/summarizer.ts:4-22` (raw `content` + `focus` in `role:'user'`, no `system` boundary, typo `L12`), `react-loop.ts:357,704,1149`, `tool-dispatcher.ts:1326-1339` (saves raw summary into `appendResearchNote`) |
| **H-02** | Submit HITL bypass | High: `submitAfter`/`submitWithEnter`/`Enter` | **High** | Confirmed (wider!) | `action-validator.ts:58`, `tool-dispatcher.ts:927-936,1054-1066,1174-1183,1226-1235,1474-1493,1578-1606`, `primitives/act.ts:230-243`, `triad/reflector.ts:89-98`, `tools/typer.ts:111-125`, `macro-executor.ts:481-486` |
| **H-03** | `resolveTabId()` silent fallback | Medium: acts on wrong tab | **High** (upgraded) | Confirmed | `src/lib/agent/core/react-loop.ts:85-112` + `action-validator.ts:45` (scope check missing on `type_text`, `fill_form`, `press_key`, `act_on_element`) |
| **H-04** | `deep-research.ts` report prompt + SSRF | Medium: unwrapped notes + SSRF | **High** (upgraded) | Confirmed (worse!) | `deep-research.ts:465-480` (raw notes), `L421-424` (raw `title`/`url`), `L210-217` (raw markdown links), `L376-416` (no scheme/IP guard, follows redirects, `clearTimeout` before `res.text()`, no streaming cap) |
| **H-05** | `session-store.ts` races & **incognito leak** | Low: fire-and-forget writes | **High** (upgraded) | Confirmed + NEW leak | `session-store.ts:44-118` (unlocked RMW, `isTabIncognito()` called with **no `tabId`**, unredacted `targetUrl`/`taskInstruction`), `react-loop.ts:318,720,1008,1155-1165`, duplicate `background.ts:896` |
| **H-06** | `compressIfNeeded` `messages[1]` | Medium: Triad displaces task | **High** (upgraded) | Confirmed (3 causes!) | `src/lib/agent/memory.ts:77,112`; displaced by `triad_task_plan` (`react-loop.ts:331-336`), `situationalBlock` (`react-loop.ts:289-293` even non-Triad!), and `session-memory.ts:129-133,200-205` |
| **H-07** | `pendingContextTask` duplicate delivery | Low: duplicate delivery | **High** (upgraded) | Confirmed | `context-menu.ts:82-96`, `omnibox.ts:174-190` (unconditional `storage.session.set` + `runtime.sendMessage`, no `id`), `App.tsx:371-408` (non-atomic `get`/`remove` + unawaited `remove`) |
| **H-08** | **NEW:** `checkpoint.ts` plaintext `trusted_type` leak | (found during audit) | **High** (new) | Confirmed | `src/lib/agent/checkpoint.ts:36` checks `action.value`, but `TrustedTypeSchema` (`schemas.ts:366-370`) uses **`action.text`**! Plus `react-loop.ts:983` spreads unvalidated `rawArgs` into `actionLog`. |
| **M-01** | `@file[...]` mentions | High: unescaped + unwrapped | **Medium-High** | Confirmed | `src/lib/agent/chat-mentions.ts:167-178` (no `wrapUntrustedContent`, unescaped `path`, no allowed-root check; VFS `normalizePath` itself blocks OS traversal) |
| **M-02** | `tool-dispatcher.ts` quarantine bypass | (found during audit) | **Medium** | Confirmed | `src/lib/agent/core/tool-dispatcher.ts:156-166` skips wrapping if output merely contains literal `<untrusted_external_content` mid-string |
| **M-03** | `port-manager.ts` + `background.ts` | Medium: no sender validation | **Medium** (partial) | **Core Already-Fixed**; 6 gaps | `port-manager.ts:24-49` already validates `sender.id` + `ALLOWED_PORT_NAMES` + `extPrefix`. Gaps: exact sidepanel path, `port.onMessage` schema check (`background.ts:145,833`), `RECORDED_MACRO_STEP` before `isValidMessage` (`L292-299`), `AGENT_STOP` missing `isExtensionOrigin` (`L345-366`), dead `HITL_RESPONSE` branch (`L326-332`), missing audit log on rejected origin. |
| **M-04** | `deep-research.ts` HTML scrubber | Medium: backtracking scrubber | **Medium** | Confirmed | `deep-research.ts:516-545` (quadratic regex on unclosed `<script>`, misses comments/`iframe`/`object`/`template`, decodes entities **after** strip, `fromCharCode` bug) |
| **M-05** | Specialist edit ledger | Medium: fake `undoId`s | **Medium** | Confirmed | `specialist-runner.ts:361-387` pushes fake `crypto.randomUUID()` even on error/denial; `devtools/tools.ts:240-423` returns error strings and pushes separate `undoId`s (none for attribute/`liveEditScript`) |
| **M-06** | CSV export neutralization | Medium: formula injection/size | **Medium** (2 fixed!) | Partial | `table-extractor.ts:78-86` & `table-parser.ts:134-143` **Already-Fixed**. Gaps: `primitives/extract.ts:89-98` (headers & cells + missing quarantine at `tool-dispatcher.ts:1625`), `data-exporter.ts:19-83` (no CSV guard, no size cap, loose filename sanitization) |
| **M-07** | `/code` traversal & VFS guards | Low: filename traversal | **Medium** (Zip Slip fixed) | Confirmed | `CodingSpacePanel.tsx:152-187` (`../` escapes `/code/` + silent overwrite), `vfs.ts:52-65,112-120,263-290,356-364,481-517` (root `'/'` write, trash collision, `isTabIncognito()` no `tabId`, UTF-16 cap). `exporter.ts:54-60` Zip Slip **Already-Fixed**. |
| **M-08** | `ChatPanel.tsx` double-submit | Medium: race | **Medium** | Confirmed | `ChatPanel.tsx:536,808-820,888-922,1667` (React state only, no synchronous `sendingRef`, voice auto-send unguarded, submit button not disabled while expanding mentions) |
| **M-09** | Brittle prose `doubleConfirm` | Low: prose-substring check | **Medium** (security-UX) | Confirmed | `ChatPanel.tsx:980,1001` parses `NOT provided by you`; backend already has boolean `requiresDoubleConfirmation` (`sensitive-fields.ts:406,628-637,672`) dropped in `protocol.ts:144-149` |
| **M-10** | `MarkdownMessage.tsx` | Medium: `snake_case` + Low: `\|` | **Medium** | Confirmed | `MarkdownMessage.tsx:17` (`_(.+?)_` mangles `read_page`/`fill_form`), `L59-65` (`.split('\|')` breaks `\|` and backtick pipes). XSS/links: **Already-Safe**. |
| **M-11** | `model.supportsTools` mutability | Low: mutable field | **Medium** | Confirmed | `model-registry.ts:124`, `react-loop.ts:69,517-518` (mutates shared ref across concurrent `subagent-runner.ts:287` workers; broad regex; retry loses temp/max_tokens) |
| **L-01** | `react-loop.ts:734` spread | Low: `tool` key overwrite | **Low-Medium** (nuanced) | Confirmed | `rawArgs.tool` overwrites `tc.function.name` *before* `validateToolCall` â€” allowlist isn't bypassed, but logs/hints disagree; `L983` spreads unvalidated `rawArgs` into `actionLog` |
| **L-02** | `quarantine.ts` & `security-patterns.ts` | Low: ReDoS + duplication | **Medium** (NO ReDoS!) | Confirmed (no ReDoS) | No exponential backtracking in `quarantine.ts`/`security-patterns.ts` (minor quadratic in `redact.ts:38`). Real issues: 5Ã— duplicated sensitive-field lists, diverged injection/tag lists, missing `\b` boundaries (`/pin/`, `/csc/`, `/bic/`), missing zero-width/NFKC normalization, 8k slice gap in `sanitizeWithQuarantine`. |
| **L-03** | Always-on polling | Low: idle polling | **Medium** | Confirmed | `App.tsx:71` (`2.5s`), `App.tsx:284` (`10s`), `ChatPanel.tsx:369` (`1.5s`), `WatchPanel.tsx:53` (`10s`). `background.ts` is clean (`chrome.alarms`). |
| **L-04** | Oversized modules | Low: maintainability | **Medium** | Confirmed | `tool-dispatcher.ts` (2,485), `speech.ts` (1,839), `ChatPanel.tsx` (1,679), `SettingsPanel.tsx` (1,216), `react-loop.ts` (1,168), `change-detector.ts` (1,105), `tools/index.ts` (1,071), `background.ts` (964) |

---

## 2. Where to Start & Why

**Start with Batch 1 (Critical Security, Incognito & Data-Leak Hotfixes)** â€” promoted and refined after a separate Plan & Code Reviewer pass:
1. **H-08 + L-01** (`checkpoint.ts` `trusted_type.text` + `react-loop.ts:734,983`) â€” tiny diff, closes an active plaintext secret leak into `chrome.storage.local`.
2. **H-05 (incognito propagation)** â€” **promoted to Batch 1** because argumentless `isTabIncognito()` is called in **14+ sinks** (not just `session-store.ts`), including `checkpoint.ts:68`, `storage/tasks.ts:71,102,175`, `vfs.ts:115`, `knowledge/graph-db.ts:32`, `entity-extractor.ts:134`, `storage/watch.ts:116`, `storage/custom-cards.ts:41,68`, and `tools/session-recall.ts:21`. Only `devtools/audit-log.ts:33` and `sensitive-fields.ts:682` pass `tabId`.
3. **M-03** (`port-manager.ts` exact `/sidepanel.html` + `background.ts` `AGENT_STOP` / `RECORDED_MACRO_STEP`) â€” **promoted to Batch 1** (effort S); closes active content-script abuse vectors.
4. **H-01** (`summarizer.ts` + 4 callers) â€” closes indirect prompt injection across compression, final answers, and Research Notes.
5. **M-01 + M-02** (`chat-mentions.ts` `@file[...]` + `tool-dispatcher.ts:163` wrap check) â€” closes delimiter breakout into user turns.
6. **H-02 + M-09** (risk-aware submit HITL keeping search-box UX intact + structured `requiresDoubleConfirmation` via widened `onHITLRequired`).
7. **H-03** (`resolveTabId()` + `clearResolvedTabId` for `close_tab` + scope check on mutating actions).

---

## 3. Phased Implementation Plan (4 Independently Shippable Batches)

Rules for every batch:
- Baseline `npx tsc --noEmit`, `npx vitest run`, `npm run lint`, `npm run build` before editing.
- **One focused commit per item** (`fix(H-xx): ...`).
- **Write a failing reproduction test BEFORE each fix**, then fix and confirm PASS.

### Batch 1 â€” Critical Security, Incognito & Trust-Boundary Hotfixes
*Effort:* **L** | *Dependencies:* None | *Start here*

| Order | Item | Files | Exact Change | Effort |
| --- | --- | --- | --- | --- |
| 1.1 | **H-08 + L-01** | `checkpoint.ts:36`, `react-loop.ts:727-735,983` | Check `rawArgs` is plain object; flip `{ ...rawArgs, tool: tc.function.name }`; store validated `{ ...validTool, type: validTool.tool }` in `actionLog`; mask `action.text` (using `action.fieldName`) for `trusted_type` in `checkpoint.ts`. Verify `trusted_type` provenance/double-confirm in `devtools/tools.ts:trustedType` (`react-loop.ts:795` skips `validateSensitiveWrite` for it). | **S** |
| 1.2 | **H-05 (incognito)** | `session-store.ts`, `checkpoint.ts:68`, `storage/tasks.ts:71,102,175`, `vfs.ts:115`, `knowledge/graph-db.ts:32`, `entity-extractor.ts:134`, `storage/watch.ts:116`, `storage/custom-cards.ts:41,68`, `tools/session-recall.ts:21`, `react-loop.ts:318,720,1008,1155`, `background.ts:896` | Capture `tabId` / `isIncognito` at task start and thread it into every persistent writer (no argumentless `isTabIncognito()` fallbacks during background tasks). Add promise-queue mutex + redact `targetUrl`/`taskInstruction` in `session-store.ts`; remove duplicate `recordTaskCompletion` in `background.ts:896`. | **M** |
| 1.3 | **M-03** | `port-manager.ts:42-49`, `background.ts:114-118,145,292-301,326-332,345-366,832-852` | Check `new URL(port.sender.url).pathname === '/sidepanel.html'` (verified against `wxt.config.ts:51` & `.output/chrome-mv3/sidepanel.html`). Run `isValidMessage(msg)` on all `port.onMessage` listeners (incl. `HITL_RESPONSE` at `L832-852` instead of `(m as any).doubleConfirmed`). Move `RECORDED_MACRO_STEP` below `isValidMessage`. Add `isExtensionOrigin(sender)` to `AGENT_STOP`. Remove dead `HITL_RESPONSE` branch (`L326-332`). Log `sender_rejected` on bad `sidepanel-stream` origin. | **S** |
| 1.4 | **H-01** | `summarizer.ts:4-22`, `memory.ts:97-107`, `react-loop.ts:357,704,1149`, `tool-dispatcher.ts:1326-1339` | Split `role: 'system'` directive vs `role: 'user'` `wrapUntrustedContent(content, source)`; pass `focus` as bounded plain text; fix `"findings, and findings"` typo; scan output with `containsHighRiskInjectionPatterns` before saving to `appendResearchNote` / memory / final answer (fallback to deterministic truncation on flag). Confirm callers passing already-wrapped output (`react-loop.ts:357,1149`) don't break on clean nesting. | **Sâ€“M** |
| 1.5 | **M-01 + M-02** | `chat-mentions.ts:69,167-178`, `tool-dispatcher.ts:156-166` | Reject `@file[...]` with `..`, control chars, or outside allowed roots (`/research`, `/notes`, `/code`, `/data` â€” matches existing `chat-mentions.test.ts:44` `/notes/spec.md`); XML-escape `path`; wrap content with `wrapUntrustedContent(snippet, ...)`. In `tool-dispatcher.ts:163`, stop skipping wrap on mid-string `includes('<untrusted_external_content')` â€” require anchored open + closing tag. | **S** |
| 1.6 | **H-02 + M-09** | `action-validator.ts`, `tool-dispatcher.ts` (`fill_form`, `type_text`, `act_on_element`, `press_key`), `reflector.ts:89-98`, `macro-executor.ts:481-486,608`, `react-loop.ts:822,868,904`, `protocol.ts:144-149`, `background.ts:825-830`, `App.tsx`, `ChatPanel.tsx:980,1001` | Pass structured submit metadata (`submitAfter`, `submitWithEnter`, `submitTarget`, `key`) into `validateAction`. Force unconditional HITL on `fill_form({ submitAfter: true })`, autonomous submits, domains with recorded sensitive writes, or non-search form submits (`method="post"`, password/payment/checkout targets) â€” **do NOT break benign `type="search"` / search-box Enter** (`tools/index.ts:114`). Include `key`/`submitWithEnter` in `macro-executor.ts` validation (note: `macro-executor.ts:608` replays `click_element`, `type_text`, `select_option`, `press_key` â€” no `fill_form`). Guard `reflector.ts` `pressEnterWorker`. Widen `onHITLRequired` + `TaskStatusSchema` with `{ requiresDoubleConfirmation?: boolean }` and replace `.includes('NOT provided by you')` in `ChatPanel.tsx` (keep `'NOT provided by you'` prose intact for `sensitive-submit.test.ts:55,60`). | **M** |
| 1.7 | **H-03** | `react-loop.ts:85-112`, `tool-dispatcher.ts:1352-1364`, `action-validator.ts:45` | Add `clearResolvedTabId(tabId)` to `ToolExecutionContext` and call it in `close_tab` when closing the bound tab (prevents breaking *"close this tab and open GitHub"*). Throw `TabClosedError` (or pause for user pick) only on unexpected tab death or `pinnedTabId` disappearance. Extend `taskScopeDomains` check to `type_text`, `fill_form`, `press_key`, `act_on_element`. | **S** |

**Exit criteria:** Every Batch 1 regression test fails before fix and passes after; `tsc`, `eslint`, full Vitest, and `wxt build` green.

---

### Batch 2 — Deep Research SSRF, Compression Anchoring & Data Safety
*Effort:* **M–L** | *Dependencies:* Batch 1 recommended first

| Order | Item | Files | Exact Change | Effort |
| --- | --- | --- | --- | --- |
| 2.1 | **H-06** | `memory.ts:77,112`, `session-memory.ts:106,118,132,204`, `react-loop.ts:289-293,331-336` | Tag original task with `metadata: { isOriginalTask: true }`; update `compressIfNeeded` to anchor `sysMsg` + tagged `taskMsg` regardless of array index and **exclude both from `rest`** (prevents duplication/summarization when displaced by `situationalBlock` or `triad_task_plan`). Fallback to index 1 only for legacy untagged transcripts. | **S** |
| 2.2 | **H-04 + M-04** | New `src/lib/security/url-policy.ts`, `deep-research.ts:210-217,376-429,465-480,516-545`, `deep-research.test.ts` | Add `isSafeExternalFetchUrl` (allow only `http:`/`https:`, block loopback/private/link-local/CGNAT IPv4 + IPv6 + `::ffff:` mapped). Set `redirect: 'manual'` with per-hop validation (max 3). Move `clearTimeout` to `finally` covering body stream; read via `getReader()` with hard byte cap (update `deep-research.test.ts:151-154,174-177` mocks to real `new Response(...)`). Wrap `notesContent`, `title`, and `url` with `wrapUntrustedContent` and neutralize markdown links in `live_notes.md`. Replace backtracking `<script>` regex with a **pure-JS linear tokenizer/state machine** (NOT `DOMParser` — unavailable in MV3 service workers and non-jsdom Vitest!), drop comments/`iframe`/`object`/`template`, validate `fromCodePoint`, strip after decode if needed. | **M** |
| 2.3 | **M-06 + M-07** | `primitives/extract.ts:89-98`, `tool-dispatcher.ts:1616-1634`, `data-exporter.ts:19-83`, `CodingSpacePanel.tsx:152-187`, `vfs.ts:52-65,263-290,356-364,481-517` | Reuse shared `escapeCsvCell` for headers + cells in `extract.ts` and quarantine `extract_data` output. Add CSV neutralization + 1.5MB pre-encoded cap + stricter `sanitizeFilename` in `data-exporter.ts`. Reject `..`/`\`/`\0` and set `overwrite: false` in `CodingSpacePanel.tsx`. Reject root `'/'` writes, disambiguate `/trash/` collisions, and add UTF-8 total archive cap in `importFromJson` (`vfs.ts` incognito `tabId` handled in Batch 1.2). | **M** |

**Exit criteria:** SSRF + slowloris + chunked-oversize + pure-JS HTML scrubber (with `DOMParser === undefined`) tests pass; `compressIfNeeded` keeps original task verbatim and non-duplicated under Triad + situational + history transcripts.

---

### Batch 3 â€” Correctness, Concurrency & UI Polish
*Effort:* **M** | *Dependencies:* None (can run independently after Batch 1 or 2)

| Order | Item | Files | Exact Change | Effort |
| --- | --- | --- | --- | --- |
| 3.1 | **M-05** | `devtools/tools.ts:240-423`, `specialist-runner.ts:361-387` | Return structured `{ ok, message, undoId? }` from `editElement`/`editStyles`/`liveEditScript` (surfacing the real `cdpSession.pushUndoSnapshot` id, or `undefined` when non-undoable). Push to `report.edits` only when `ok === true`. | **S** |
| 3.2 | **M-11** | `model-registry.ts:124`, `react-loop.ts:69,517-530` | Mark `supportsTools` `readonly`; track `private toolsDisabledForRun = false` per `AgentEngine` instance; narrow the fallback error regex; preserve computed `temperature`/`max_tokens` on retry. | **S** |
| 3.3 | **M-08** | `ChatPanel.tsx:808-820,888-922,1667` | Add synchronous `sendingRef = useRef(false)` checked by both `handleSend` and continuous voice auto-send; disable submit button during `isExpandingMentions`. | **S** |
| 3.4 | **H-07** | `context-menu.ts:82-96`, `omnibox.ts:174-190`, `protocol.ts:284-290`, `App.tsx:371-408` | Add `id: crypto.randomUUID()` to `pendingContextTask` payloads; maintain synchronous `handledContextTaskIdsRef` `Set<string>` in `App.tsx` (and/or switch to single-channel `storage.onChanged`). Verify `sender.id === chrome.runtime.id` in `App.tsx:386`. | **S** |
| 3.5 | **M-10** | `MarkdownMessage.tsx:17,59-65` | Match backtick `` `...` `` first and add non-word boundaries `(?<![A-Za-z0-9_])_([^_\n]+?)_(?![A-Za-z0-9_])` for italics. Replace `.split('\|')` with a linear scanner handling `\|` escapes and backtick spans. | **S** |
| 3.6 | **L-03** | `App.tsx:71,284`, `ChatPanel.tsx:369`, `WatchPanel.tsx:53` | Replace idle `setInterval` polls with `chrome.tabs.onActivated` / `chrome.storage.onChanged` (keep heartbeat only while task running; avoid flashing `loading=true` on background watch refreshes). | **Sâ€“M** |

**Exit criteria:** All regression tests pass; Playwright smoke check confirms `MarkdownMessage` renders `read_page` / escaped tables cleanly and `ChatPanel` double-Enter spawns one task.

---

### Batch 4 â€” Pattern Consolidation & Modular Split (Ongoing / Low Risk)
*Effort:* **L** (do incrementally, never bundled with security fixes)

1. **L-02 â€” Canonical security patterns:** Consolidate prompt-injection regexes (`quarantine.ts` vs `web-search.ts`), XML delimiter tags (`prompts.ts` 7-tag list), destructive keywords (`security-patterns.ts` vs `reflector.ts`), and sensitive-field patterns (5 locations). Add `\b` word boundaries to short tokens (`/pin/`, `/csc/`, `/bic/`, `/upi/`, `/otp/`, `/cvv/`), zero-width/NFKC normalization before injection matching, and fix `redact.ts:38` adjacent `\s*`.
2. **L-04 â€” Incremental decomposition:** Split `tool-dispatcher.ts` (2,485 lines) into domain handler modules (`tabs-nav`, `dom-interact`, `extract`, `workspace`, `devtools`, `specialist`) behind a single pre-execution security middleware (tab lock + scope + submit HITL) and post-execution quarantine/cap middleware. Then tackle `speech.ts` (1,839) and `ChatPanel.tsx` (1,679) as touched.

---

## 4. Explicit Out-of-Scope / Already-Mitigated (Do Not Waste Effort)
- `src/lib/messaging/port-manager.ts:24-49` â€” foreign-sender check already implemented (only the 6 tightening gaps in M-03 remain).
- `src/lib/agent/tools/table-extractor.ts:78-86` & `src/lib/workspace/table-parser.ts:134-143` â€” CSV formula neutralization already implemented.
- `src/lib/workspace/exporter.ts:54-60` â€” Zip Slip mitigation already implemented.
- `src/entrypoints/sidepanel/components/MarkdownMessage.tsx` â€” no XSS/link injection exists today.
- `src/lib/agent/quarantine.ts` & `src/lib/agent/security-patterns.ts` â€” no exponential ReDoS confirmed.
- `src/entrypoints/background.ts` â€” already has zero `setInterval` polling (uses `chrome.alarms`).

---

## 5. Verification Strategy
- **Unit / Vitest:** Failing reproduction test added before every fix in Batches 1â€“3, including:
  - Incognito `tabId` test with normal active window covering `checkpoint.ts`, `storage/tasks.ts`, `vfs.ts`, and `session-store.ts` (zero disk writes).
  - `close_tab` on bound tab followed by `navigate_to` (succeeds, no `TabClosedError`), vs unexpected tab death (throws/pauses).
  - Benign `type="search"` / search-box `submitWithEnter` (no friction) vs sensitive/checkout/POST submit (HITL required).
  - `cleanHtmlToText` pure-JS linear scanner with `globalThis.DOMParser === undefined`.
  - `AGENT_STOP` and `RECORDED_MACRO_STEP` rejected from a content-script sender (`sender.tab` set).
  - `summarize` tool injection does not persist raw payload into `appendResearchNote`.
- **Static checks:** `npx tsc --noEmit`, `npm run lint`, `npm run build` at baseline and after each batch.
- **Real-browser Playwright checks (for UI / extension runtime paths):**
  - Double-Enter + `@file[...]` send in `ChatPanel` launches exactly one task.
  - Interactive `fill_form({ submitAfter: true })` and `type_text({ submitWithEnter: true })` pop the real approval dialog in side panel; declining cancels submission.
  - `requiresDoubleConfirmation: true` renders checkbox independent of prose wording.
  - `MarkdownMessage` preserves `read_page`, `fill_form`, and escaped-pipe table columns.
