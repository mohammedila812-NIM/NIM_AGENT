# NIM Agent — Full Read-Only Codebase Bug & Flaw Audit (125 Source Files)

> **Mode:** Strictly read-only audit conducted by 4 parallel specialist agents across all 125 non-test source files in `src/`.  
> **Baseline:** Branch `phase2-batch-a`, HEAD `c67e788` (+ current working tree v1.6.0).  
> **Companion Plan:** Upgraded in [11_master_implementation_plan.md](file:///C:/Users/maham/Desktop/NIM_AGENT-1.1.0/analysis/11_master_implementation_plan.md) (v3).

---

## Summary Counts (Unique New Findings Across All 4 Slices)

| Area | Critical | High | Medium | Low |
|---|---:|---:|---:|---:|
| **UI, Entrypoints & Overlay** | 3 | 8 | 12 | 2 groups |
| **Agent Core, Primitives, Triad, Swarm & Specialists** | 7 | 12 | 17 | 18 |
| **Tools (22), DevTools/CDP (4) & Sentinel (4)** | 5 | 10 | 9 | 10 |
| **LLM, Messaging, Security, Storage, Knowledge, Voice, Runner, Export & Workspace** | 5 | 13 | 13 | 9 |
| **Total** | **20** | **43** | **51** | **39** |

---

## 1. CRITICAL Bugs (20 — Fix Immediately in Stage 1A/1B/1C)

### Security / Origin / Secret Leaks
1. **HITL origin-check bypass** — `src/entrypoints/background.ts:666-672` (vs `:200-206`): `onHITLRequired` attaches a second `chrome.runtime.onMessage` listener that skips `isExtensionOrigin(sender)`. Any content script can send `HITL_RESPONSE { approved: true, doubleConfirmed: true }`.
2. **Content-script forged `PAGE_CHANGE_DETECTED`** — `src/entrypoints/background.ts:247-331,341`: Trusts caller-supplied `actionOnDetect: 'auto_act'`, `autonomousInstruction`, and `tabId` without verifying against `getActiveWatcher(sender.tab.id)`; also skips `sender.tab?.incognito` before `saveUnseenAlert`.
3. **Stale `customBaseUrl` leaks active provider API key** — `src/entrypoints/sidepanel/components/SettingsPanel.tsx:255`, `ResearchPanel.tsx:106,193`: Keeps persisting `customBaseUrl` when `providerId !== 'custom'`; `ResearchPanel` sends `openai`/`gemini`/`groq`/`nim-cloud` Bearer keys to that leftover custom URL.
4. **Sub-agent HITL auto-approval regex bypass** — `src/lib/agent/subagent-runner.ts:285-290`: Any HITL action whose reason/tool/target matches `/search|filter|sort|find|query|apply/i` auto-returns `true` (bypassing destructive & sensitive confirmations).
5. **`type_text` hardcodes `isSensitiveApproved = true`** — `src/lib/agent/core/tool-dispatcher.ts:1073`: Completely disables the in-page sensitive field guard for numeric ID targets (e.g. `"3"`).
6. **Plaintext sensitive `type_text` leaked to checkpoints** — `src/lib/agent/core/react-loop.ts:796` writes key `type`, whereas `src/lib/agent/checkpoint.ts:34` checks key `tool` — masking never runs!
7. **Plaintext secrets in non-`type_text` macros** — `src/lib/storage/tasks.ts:106-131`: `saveMacro()` only scrubs `type_text`, leaving `act_on_element` (`type`), `fill_form`, and `trusted_type` plaintext in `chrome.storage.local`.
8. **`page-extractor.ts` leaks raw secrets in `entry.label` & `<select>` `entry.value`** — `src/lib/agent/tools/page-extractor.ts:98-100,207`.
9. **Triad validator sends reversible `btoa` of ALL input values (incl. passwords) to cloud LLM** — `src/lib/agent/triad/validator.ts:51-55,144-155` (and slices to 64 base64 chars, breaking change detection past ~48 bytes).
10. **Quarantine inspects only first 8k chars, returns full uninspected 30k** — `src/lib/agent/quarantine.ts:143,194` (marked `quarantineApplied: true`).
11. **`mock_request` silently drops `ctx.onHITLRequired` & deadlocks requests** — `src/lib/agent/devtools/tools.ts:429-431`.
12. **CDP `requiresHitl` omits 5 mutating/exec methods** — `src/lib/agent/devtools/cdp-session.ts:446-451`: misses `DOM.removeAttribute`, `DOM.removeNode`, `Page.handleJavaScriptDialog`, `Runtime.callFunctionOn`, `Input.insertText`.
13. **LLM-controlled HITL & sensitive bypasses in `trusted_click`/`trusted_type`** — `src/lib/agent/devtools/tools.ts:487-497,534`.
14. **Direct code injection & credential leak in `playwright-generator.ts`** — `src/lib/export/playwright-generator.ts:79,141-143,151,160-161,219-285`: unescaped `testTitle`/`state`/raw `pixels`, raw `act_on_element` values, unredacted URLs.
15. **Path traversal (VFS + Zip Slip) & unvalidated backup import** — `src/lib/workspace/vfs.ts:52-60,473-488`, `src/lib/workspace/exporter.ts:53,158-163`.

### Functional / Crash / Dead Security Listeners
16. **`fxClick` / `fxType` crash `click_element` & `type_text` on numeric IDs** — `src/lib/agent/page-effects.ts:68,76,141,145` (unguarded `querySelector`/`executeScript`).
17. **`this.scopeDomains` is never populated — out-of-scope domain check is dead code** — `src/lib/agent/core/react-loop.ts:42,645,682,711,781` (`action-validator.ts:47`).
18. **`undo_devtools_edit` deletes DOM elements & snapshots before approval** — `src/lib/agent/devtools/tools.ts:261-273,294-311,350-358,388-417` (`DOM.describeNode` returns no `outerHTML`, so undo passes `''`!).
19. **Sensitive ledger navigation cleanup listener is dead code** — `src/lib/security/sensitive-fields.ts:879-883`: `'webNavigation'` is missing from `wxt.config.ts:23-35`.
20. **Silent local→cloud raw audio upload fallback & Gemini key in URL** *(elevated here with High items below)* — `src/lib/voice/speech.ts:550,568,607-625`.

---

## 2. HIGH Bugs (43 — Key Groups)

### Entrypoints, UI & Sandbox
- **Concurrent `AgentEngine` race** — `background.ts:214-218,422-429,681,738-763`.
- **`AGENT_RESUME` & `AGENT_STOP` missing `isExtensionOrigin(sender)`** — `background.ts:208-235`.
- **Dead port after SW restart & `handleHITLResponse` drop** — `App.tsx:231-251,362-372`.
- **Sidepanel state desync / dead Send button on `'paused'` & mismatched `taskId`** — `App.tsx:106-209`, `ChatPanel.tsx:525,828`.
- **Plaintext secrets rendered in `ChatPanel` step cards** — `ChatPanel.tsx:126,229,236`.
- **Empty folder ZIP export (`//folder`)** — `WorkspacePanel.tsx:166,330-334`, `vfs.ts:52-60`.
- **`CodingSpacePanel` `srcDoc` lacks restrictive CSP** — `CodingSpacePanel.tsx:494-499`.
- **Unbounded sandbox logs & unvalidated payload types** — `sandbox.html:62-71`, `code-runner/runner.ts:227-248,291-302,313-345`.

### Agent Core, Swarm, Triad & Specialists
- **3 more `executeScript` `undefined` args (fatal Chrome `TypeError`)** — `tool-dispatcher.ts:1296`, `primitives/extract.ts:84`, `triad/reflector.ts:122`, plus `tools/form-filler.ts:234`.
- **`rollback_specialist_edits` completely non-functional** — `specialist-registry.ts:199,348-367`, `cdp-session.ts:546-549`.
- **Specialist mutates `sessionTier` before lock/cross-provider checks** — `specialist-registry.ts:69-86`.
- **More fail-open HITL guards** — `tool-dispatcher.ts:1171-1179` (`press_key` Enter), `:2314-2330` (`watch_page_changes auto_act`), `:1466-1478,1558-1583` (`fill_form`, `act_on_element`).
- **TOCTOU fingerprint checks fail open on missing `ariaLabel`/stripped attrs** — `tool-dispatcher.ts:798,804,810-822`, `element-resolver.ts:65,73,81,91`.
- **`web_search` literal substring bypasses quarantine chokepoint** — `tool-dispatcher.ts:162,206-216`.
- **`wrapUntrustedContent` `source` attr breakout & missing XML tags** — `prompts.ts:211-215`.
- **`sanitizeWithQuarantine` fails open on malformed JSON** — `quarantine.ts:154-163`.
- **Context menu injects raw `selectionText` into Level-1 prompt** — `context-menu.ts:59-75`.
- **CostGuard bypassed in Swarm & extract-mode Sub-agents** — `swarm/coordinator.ts:213-232,316-331`, `subagent-runner.ts:174-176`.
- **Unquarantined raw web content fed to LLMs in Swarm & Deep Research** — `swarm/coordinator.ts:224,324`, `deep-research.ts:423,471`.
- **ReAct specialist wait spin-loop burns remaining LLM budget** — `react-loop.ts:533-541`.

### Tools, CDP, Screenshot & Sentinel
- **`screenshot.ts` fail-open masking, cross-window `captureVisibleTab`, Shadow DOM/hyphen/label blind spots** — `screenshot.ts:49,59,85-89,126-128,166-171,183`, `set-of-marks.ts:120`.
- **CDP fail-open `devtoolsEnabled`, `T2` mismatch, T0→T1 internal-eval escalation** — `cdp-session.ts:248,371-376,388-394`.
- **Stealth text extraction (`checkVisibility()` missing opacity/visibilityCSS) & subtree leaks + unsafe link schemes** — `dom-reader.ts:24-53,75`, `page-extractor.ts:59,148,215-221`, `tab-manager.ts:160-161,194-201`.
- **`state-inspector.ts` `MAIN`-world read bypasses CDP policy & leaks `document.cookie`/`localStorage`** — `state-inspector.ts:22-31,145-163`.
- **Sentinel stops chime/card at ~0ms + leaked timers + predicate bypasses + sensitive value leak** — `change-detector.ts:435-480,626-631,795-836,865-954,1028-1038`.
- **`waitForSelector` hangs forever in background tabs (`rAF`)** — `wait-utils.ts:90`.

### LLM, Messaging, Security, Voice & Storage
- **`streamChatCompletion` buffers full response, drops `toolCalls`/`totalTokens`, retries 4xx, & uncapped `Retry-After` (up to 24h / 2.7h)** — `llm/client.ts:67-119,231-299`.
- **SSE parser drops final chunk, leaks open stream, misses `data:{` & `reasoning_content`** — `llm/streaming.ts:14-35,48,51-54`.
- **`model-registry.ts` `includes('local')` `$0.00` bypass + unbounded `o1|o3|vl|claude` regexes** — `llm/model-registry.ts:45,83-85,255,268`.
- **`port-manager.ts` content-script port access + handlerless ports** — `port-manager.ts:16-19,36-39`, `background.ts:84`.
- **`protocol.ts` allows caller-injected `role: 'system'` & unvalidated `BRIDGE_CONNECT` URL** — `protocol.ts:84-87,225-231`.
- **`incognito.ts:29` `currentWindow: true` fails in MV3 SW** — use `lastFocusedWindow: true`.
- **`sensitive-fields.ts:682,714-817` incognito `.catch(() => false)` fail-open, cross-domain `includes()` leak, unbounded ledger**.
- **`redact.ts:187-194,309-315` masks 13-digit timestamps as fake cards + `redactObject` skips numeric `pin`/`otp` & lacks cycle guard**.
- **`speech.ts` silent local→cloud fallback, empty-silence fallback, Gemini key in URL, deprecated `ScriptProcessorNode`, unbounded PCM leak, start/stop mic leak, missing anti-aliasing** — `voice/speech.ts:260-279,550,568,607-625,917-1040`.
- **`graph-db.ts` per-call IDB connection leak, premature resolve, `MAX_NODES` unenforced in IDB, wrong sort order** — `knowledge/graph-db.ts:90-120,183-257,328-334`.

---

## 3. Notable MEDIUM & LOW Bugs (Top Picks)
- **CSS Accessibility regression (`style.css:5-69,281-305` + `App.tsx:413`):** `prefers-reduced-transparency` / `prefers-contrast` override `:root`, which `[data-nim-theme]` re-declares on a child `<div>`, cancelling the a11y override!
- **Highlight overlay offset on scrolled pages (`overlay/mount.ts:50-55`):** Adds `scrollY`/`scrollX` inside a `position: fixed` host.
- **Double alert sound & mute bypass (`App.tsx:210-211,327-335`)** + **`watch-alert-` UUID truncation (`background.ts:118-126`)**.
- **`@ Context` picker leaks incognito tabs (`ChatPanel.tsx:560-566`)**.
- **`SettingsPanel.tsx:162-172` stale `searchApiKey` leaks across providers**.
- **`CodingSpacePanel.tsx:55-70` unbounded recursion if `/code/demo.js` unreadable**.
- **CSV Formula Injection (CWE-1236)** — `table-extractor.ts:78` & `table-parser.ts:134-139`.
- **Unsafe URL schemes (`javascript:`, `file:`, `chrome:`, `data:`)** — `schemas.ts:39,110,166`, `watch-tools.ts:53`, `tab-manager.ts:88-90`, `WatchPanel.tsx:149-155`, `ResearchPanel.tsx:631,751`, `swarm/coordinator.ts:163`, `tool-dispatcher.ts:2249`.
- **`web-search.ts` missing `/g` regex flag, `URIError` crash, no fetch timeout**.
- **`click_element` double-toggles native checkboxes (`tool-dispatcher.ts:686-697,831-842`)**.
- **`observePage` omits `autocomplete` & leaks `currentValue` (`primitives/observe.ts:149,247-255`)**.
- **`ChatPanel.tsx:624` `new ContinuousVoiceListener()` on every render** + unmount doesn't call `AudioBriefing.stop()` + voice `setInput('')` wipes text typed during transcription.
- **`TracePanel.tsx:260-297` nested `<button>` a11y bug** + dead undo props.
- **`clicker.ts:185` missing `CSS.escape(el.id)`**; **`wait-utils.ts:15-31` uncleaned `idleTimer`**.
- **`vfs.ts` fake success on `QuotaExceededError`, `/trash` collisions, cached rejected `dbPromise`**.
- **`entity-extractor.ts` substring exclusion domain bypass & skipped `recordUsage`**.
- **`workspace-tools.ts` spoofable `--- FILE ---` markers**.
- **`session-store.ts` broken 2KB screenshot regex + unredacted `taskInstruction` + non-atomic writes**; **`scratchpad.ts` non-atomic RMW, no incognito check**.
- **`playwright-generator.ts` `formatLocator` escape order + `step-${Date.now()}.png` collision**.

*Verified Non-Issues:* `MarkdownMessage.tsx` (no `dangerouslySetInnerHTML`/XSS), `schemas.ts`↔`tools/index.ts` (63/63 names match), `public/icon.png` & `public/logo.jpg` exist, `src/lib/ui/spring.ts` guards are clean.
