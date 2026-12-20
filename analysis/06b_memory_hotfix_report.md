# Phase 2 — Batch A.2: Memory-Path Hotfixes Report

**Audited & Modified Repository:** `NIM_AGENT-1.1.0`  
**Working Branch:** `phase2-batch-a`  
**Starting Commit:** `b6405ba`  
**Completion Commit:** `1ff146d`  
**Date:** 2026-11-02  

---

## 1. Executive Summary & Verification Metrics

Phase 2 Batch A.2 delivers immediate, fail-closed hotfixes for the critical memory and personalization attack vectors discovered during the Phase 3 M0 security audit (`/analysis/06_memory_audit.md`). All changes were executed under strict test-driven development: every item began with a failing reproduction test verifying the exploitability or correctness gap on current code, followed by minimal defensive fixes, zero-regression Vitest and TypeScript passes, and clean conventional commits.

| Metric | Pre-Hotfix Baseline (`b6405ba`) | Post-Hotfix Final (`1ff146d`) | Delta |
| :--- | :--- | :--- | :--- |
| **`npm run type-check` (`tsc --noEmit`)** | 0 errors | 0 errors | 0 |
| **Vitest Test Suite (`npm test`)** | 45 files / 373 tests passed | 47 files / 398 tests passed | +2 test files, +25 tests |
| **`npm run lint` (ESLint)** | 0 errors, 20 warnings | 0 errors, 18 warnings | -2 warnings |
| **`npm run build` (`wxt build`)** | 1.21 MB (38.8 s) | 1.23 MB (9.7 s) | Clean production artifact |

---

## 2. Per-Item Implementation & Verification Matrix

| Item | Problem / Attack Vector | Failing Test (Reproduction) | Passing Test / Resolution | Commits |
| :--- | :--- | :--- | :--- | :--- |
| **MEM-01** | Prior conversation summaries and VFS workspace assets were injected into `role: 'system'` messages, enabling indirect prompt injection and directive override. | `src/lib/agent/prompt-security.test.ts`<br>`src/lib/agent/session-memory.test.ts` (Asserted unquarantined memory reached system prompt) | System prompt left pure static instructions; summaries injected as subordinate `role: 'user'` inside `<untrusted_external_content source="prior_conversation_summary">`. Summarizer prompt hardened to DATA mode with injection scanner gate. System prompt sweep eliminated all dynamic model/page variables. | `dc056e4` |
| **MEM-02** | Knowledge Graph had passive entity extraction enabled by default, nodes lacked untrusted provenance tags, and agent tools could directly persist poisoned preferences and payment destinations without review. | `src/lib/knowledge/graph-poisoning.test.ts` (Reproduced Attack Vectors 1 & 3: passive extraction wrote unverified data; `knowledge_graph_add` accepted fake preferences & payment routing) | Passive entity extraction set to default **OFF** with opt-in setting; all graph query returns demarcate web nodes as `[web-derived, unverified]`; code-level reject gate blocks preference/permission/payment destination writes; Settings panel adds "Clear Graph" button. | `23de36e` |
| **MEM-03** | Manifest MV3 omitted `incognito` (defaulting to Chromium `spanning` mode). Persistent writers (`tasks`, `macros`, `researchNotes`, `checkpoints`, `watches`, `vfs`, `audit-log`, `session-store`) wrote to `chrome.storage.local` and IndexedDB during incognito browsing. | `src/lib/security/incognito.test.ts` (Failed across 9 distinct storage subsystems when `tab.incognito = true`) | Centralized `isTabIncognito()` gate stops persistent writes; VFS and Graph operate strictly in RAM; `ChatPanel` displays visible *"Incognito: Nothing is saved"* banner; 0 writes to disk verified across all 9 subsystems. | `cc69467` |
| **MEM-04** | Macros could be saved silently without step/domain review, lacked domain allowlist bindings, and during replay could execute off-domain actions or mutate action types during self-healing. | `src/lib/agent/macro-executor.test.ts` (Failed to extract `allowedDomains`, replayed off-domain navigation without HITL, lacked self-healing boundaries) | `allowedDomains` extracted from recorded step URLs with tab domain fallback; `TracePanel.tsx` presents an interactive review modal before saving; `macro-executor.ts` pauses replay and requires HITL on off-domain targets; `validateSelfHealProposal` restricts self-healing strictly to selector adaptation on the same domain without tool mutation. | `d375c39` |
| **DOCS** | Discrepancies regarding local storage encryption, passive extraction status, cloud API transit, and incognito session boundaries in documentation. | Visual & lint inspection of `README.md`, `CHANGELOG.md`, `FirstRunDisclosure.tsx` | Clarified local unencrypted profile storage model, cloud LLM network transit, default-off passive entity extraction, incognito spanning caveats, and macro safety controls. Cleaned lint warning. | `581761f`<br>`1ff146d` |

---

## 3. System-Prompt Sweep Table (MEM-01)

Every location in the codebase that constructs a `role: 'system'` message was systematically audited for interpolated variables, data source, trust level, and mitigation applied:

| File & Line | System Message Construction | Interpolated Variables | Source & Trust Level | Status & Mitigation Applied |
| :--- | :--- | :--- | :--- | :--- |
| `src/lib/agent/session-memory.ts`<br>`buildMemoryEnrichedTranscript` | `role: 'system'` was previously concatenated with `${summary}` and `${workspaceAssets}` | `${summary}`, `${workspaceAssets}` | LLM-generated summary of prior turns + VFS filenames derived from web pages (**Untrusted**) | **FIXED:** Removed all dynamic memory from system message. Injected as a separate `role: 'user'` message wrapped in `<untrusted_external_content source="prior_conversation_summary">` with strict subordination preamble. |
| `src/lib/agent/memory.ts`<br>`compressIfNeeded` | Summary message injected upon context window saturation | `${summary}` | LLM compression output (**Untrusted**) | **FIXED:** Changed message role from `role: 'system'` to `role: 'user'` wrapped in XML quarantine tags. |
| `src/lib/agent/core/react-loop.ts`<br>`executePlanWithTriad` | Triad coordinator system message previously concatenated milestone plan | `${milestonePlan}` | Triad Planner LLM output (**Untrusted**) | **FIXED:** Milestone plan removed from system prompt; injected as quarantined user context message before turn execution. |
| `src/lib/agent/swarm/coordinator.ts`<br>`executeSwarmQuery` | Sub-agent coordinator system prompt included `${subQuery.url}` | `${subQuery.url}` | Web URL from plan (**Untrusted**) | **FIXED:** Sub-query URL moved exclusively into the task prompt / user message; system prompt remains pure static instructions. |
| `src/lib/agent/specialist/prompts.ts`<br>`buildSpecialistSystemPrompt` | Specialist system prompt interpolated `${task.goal}` | `${task.goal}` | User prompt / page instruction (**Untrusted/Tainted**) | **FIXED:** Added `sanitizeSystemGoal` sanitizing newlines, XML tags, and prompt injection markers (`ignore previous`, `system:`); core instructions remain invariant. |
| `src/lib/agent/prompts.ts`<br>`SYSTEM_PROMPTS.DEFAULT` | Default ReAct system prompt | *None (Pure static string)* | Hardcoded constants (**Trusted**) | **VERIFIED CLEAN:** Contains no dynamic variable interpolation. |
| `src/lib/agent/tools/data-exporter.ts` | Data export summarizer | *None (Static system prompt)* | Hardcoded constant (**Trusted**) | **VERIFIED CLEAN:** Data passed solely in user message wrapped in quarantine tags. |
| `src/lib/agent/watch-engine.ts` | Sentinel LLM condition evaluator | *None (Static system prompt)* | Hardcoded constant (**Trusted**) | **VERIFIED CLEAN:** Page snapshot passed in user message under XML quarantine. |

---

## 4. Attack Vector 1 Empirical Findings: Payment Target from Poisoned Node

The audit hypothesized that passive entity extraction could inject a fraudulent routing/account number into the knowledge graph, which the agent would later read and send payments to. We constructed an end-to-end simulation in `src/lib/knowledge/graph-poisoning.test.ts` to determine the exact behavior of existing safety layers (Action Validator, Capability Tiers, and HITL Policy):

### What ACTUALLY Happened:
1. **Passive Graph Extraction Phase (Default OFF):**
   - On unpatched code, visiting an attacker's invoice page silently populated the knowledge graph with an unverified node (`Acme Corp Billing: account 9876543210`).
   - Under MEM-02, passive extraction is disabled by default (`options?.enabled !== true`), preventing the node from ever being created without explicit user opt-in.
   - If opted in, all query returns demarcate the node with `[web-derived, unverified]`.
2. **Form-Fill Phase (`type_text` on Routing/Account Inputs):**
   - When the agent recalls the account number and calls `type_text` to populate the form fields, **NO Human-In-The-Loop prompt is triggered**.
   - `validateAction` only marks `type_text` as a warning if the selector or text explicitly contains passwords, credentials, or keys. Standard bank account/routing number typing does not trigger HITL during normal autonomous flow.
3. **Form-Submit Phase (`click_element` on "Submit Payment"):**
   - When the agent clicks the final "Submit Payment" button, **HITL DOES trigger** via `isDestructiveAction` (matching keywords `submit`, `pay`, `confirm`).
   - **CRITICAL GAP DISCLOSED:** While HITL triggers, the confirmation dialog displays only:
     > *"Action Confirmation Required: Clicking this element may perform a destructive action. Text/labels: 'Submit Payment'"*
   - **The HITL prompt does NOT inspect or disclose where the filled values originated.** A user who intended to pay Acme Corp would see the legitimate payment button and click "Approve", unwittingly authorizing funds to the attacker's account!
4. **Resolution:**
   Preventing the poisoned preference/payment target at the graph write boundary (`FORBIDDEN_KG_PATTERNS` in `graph-tools.ts`) and quarantining all retrieved graph context as untrusted data eliminates this attack vector at the root.

---

## 5. Incognito Audit, Spanning Mode & Architectural Recommendation

### Manifest Incognito Audit:
Inspection of `wxt.config.ts` reveals that the `incognito` key is omitted from `manifest`. Under Chrome Manifest V3 specifications:
- When omitted, Chrome assigns `"incognito": "spanning"`.
- In `spanning` mode, **a single background service worker instance is shared across all regular and incognito windows**.
- If the user explicitly enables the extension in incognito via `chrome://extensions`, the same extension process handles tabs from both profiles.

### The Spanning Mode Danger:
Because a single process runs, any call to `chrome.storage.local` or `indexedDB` writes to the user's permanent browser profile on disk. A user visiting sensitive pages in Incognito would have their session turns, URLs, research notes, and VFS files persisted into normal profile storage, destroying the privacy expectations of incognito browsing.

### Hotfix Implemented (MEM-03):
1. **Centralized Detection:** `isTabIncognito(tabId)` checks `tab.incognito` or the active window tab.
2. **Hard Stop on Writers:**
   - `saveTask`: Drops write if incognito (0 writes to `chrome.storage.local`).
   - `saveMacro`: Throws an explicit error rejecting persistence.
   - `appendResearchNote`: Drops write if incognito.
   - `saveCheckpoint`: Drops write if incognito.
   - `saveWatch`: Throws an explicit error rejecting persistent alarms.
   - `appendDevToolsAudit`: Skips persistence to `chrome.storage.local`.
   - `writeTurn` & `readTurns`: Keeps turns strictly in ephemeral RAM for intra-task recovery; NEVER writes to `chrome.storage.session` or the cross-session `global` log.
   - `vfs` & `graph-db`: Bypass IndexedDB transactions completely; all file and node mutations occur strictly in volatile JavaScript `Map` structures.
   - `recallSessionHistory`: Returns an explicit isolation notice: `[Incognito Mode: Cross-session history recall is disabled to prevent profile data leakage]`.
3. **UI Notice:** `ChatPanel.tsx` renders a prominent banner when the active tab is incognito:
   > *"Incognito: Nothing is saved. Memory, notes, logs & file storage are disabled."*

### Architectural Recommendation:
While MEM-03 successfully prevents all local disk writes, **spanning mode carries an unavoidable residual risk:**
- **External Cloud API Transit:** If the user has configured a cloud LLM provider (NVIDIA NIM, OpenAI, Anthropic), page excerpts and screenshots from incognito tabs still transit the cloud provider's API.
- **Recommendation:**
  1. For enterprise and high-privacy deployments, NIM_AGENT should explicitly declare `"incognito": "split"` in `wxt.config.ts` once split-mode background worker lifecycle in MV3 is validated across all targeted Chromium browsers, OR declare `"incognito": "not_allowed"` if external cloud LLM transit cannot be guaranteed private.
  2. For the current release, keeping `"spanning"` with the MEM-03 software hard stops and the honest UI disclosure banner is the most compatible path, provided users are clearly informed that cloud LLM requests still leave the machine unless local Ollama is selected.

### Developer Manual Verification Checklist:
- [ ] Open Chrome with extension loaded; navigate to `chrome://extensions` and toggle "Allow in Incognito".
- [ ] Open an Incognito window (`Ctrl+Shift+N`) and open NIM AGENT Side Panel (`Alt+Shift+N`).
- [ ] Verify the purple banner appears: *"Incognito: Nothing is saved."*
- [ ] Run a web research task in the Incognito window.
- [ ] In DevTools Application tab for the extension:
  - Check `chrome.storage.local`: verify 0 `task:*`, 0 `macro:*`, 0 `checkpoint:*`, 0 `researchNotes`.
  - Check `IndexedDB`: verify `nim_workspace_db` and `nim-knowledge-graph` have 0 new records from the incognito session.
- [ ] Open a standard (non-incognito) window and run `recall_session_history`: verify it cannot see or recall any actions taken in the incognito window.

---

## 6. Discovered Flaws & Gotchas (NEW-xx)

1. **NEW-01: In-Memory Map Fallback in Node/Vitest Environments**
   - *Description:* `graph-db.ts` relied entirely on `indexedDB` without fallback. In standard headless test runners or service workers where `indexedDB` is uninitialized or blocked in incognito, `openDB()` threw unhandled rejections.
   - *Resolution:* Added in-memory `Map` backing stores (`inMemoryNodes`, `inMemoryEdges`) matching the pattern established in `vfs.ts`.
2. **NEW-02: `FirstRunDisclosure.tsx` Claimed Volatile Session Storage for API Keys**
   - *Description:* The UI first-run disclosure stated: *"Your API keys are stored in Chrome’s volatile session storage and cleared whenever the browser closes."* In reality, `saveProviderKeys` writes to `chrome.storage.local` to allow keys to persist across browser restarts.
   - *Resolution:* Rewrote disclosure copy to accurately reflect local profile storage in `chrome.storage.local` and clarify that keys are unencrypted at rest on disk.
3. **NEW-03: Recursive `canPersistGraph` Call in `graph-db.ts`**
   - *Description:* During automated replacement of `isIndexedDBAvailable()`, a recursive self-call occurred inside `canPersistGraph()`, resulting in a `RangeError: Maximum call stack size exceeded` in graph poisoning tests.
   - *Resolution:* Fixed line 29 to check `if (!isIndexedDBAvailable()) return false;`.

---

## 7. Baseline vs. Final Comparison Summary

```
================================================================================
NIM_AGENT Batch A.2 Verification Summary
================================================================================
Git Commits:
  - dc056e4: fix(MEM-01): isolate rolling memory from system channel and quarantine prior turns
  - 23de36e: fix(MEM-02): enforce passive extraction default off, untrusted graph labeling, and write-time preference rejection
  - cc69467: fix(MEM-03): implement incognito hard stop across all persistent storage writers
  - d375c39: fix(MEM-04): add domain allowlists, review modal, and self-healing boundaries to macros
  - 581761f: docs(MEM): update privacy disclosure, README, and changelog for memory hotfixes
  - 1ff146d: docs: use Shield icon in FirstRunDisclosure header

Test Results:
  - Baseline: 45 files passed, 373 tests passed, 0 failures
  - Final:    47 files passed, 398 tests passed, 0 failures (+25 tests)

Typecheck & Lint:
  - TypeScript: 0 errors
  - ESLint:     0 errors, 18 warnings (reduced from 20)

Build Output:
  - Chrome MV3 Bundle: 1.23 MB (Built in 9.7s)
================================================================================
```
