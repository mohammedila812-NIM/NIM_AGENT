# Phase 2 — Batch A.3: Sensitive-Field & Payment Guard Report

**Date:** 2026-11-03  
**Audited Branch:** `phase2-batch-a`  
**Starting Commit:** `68043bb`  
**Final Commit:** `87e9fbb`  
**Status:** COMPLETE (All SG-01 to SG-05 items delivered, verified & tested)  

---

## 1. Baseline Verification & Metrics

Prior to applying any Batch A.3 modifications, full regression and build baselines were executed on `phase2-batch-a`:

| Check | Baseline Result | Final Result | Change / Status |
| :--- | :--- | :--- | :--- |
| **TypeScript (`tsc --noEmit`)** | **PASSED (0 errors)** | **PASSED (0 errors)** | 0 type errors maintained across all changes |
| **Vitest Test Suite** | **PASSED (399 tests)** | **PASSED (443 tests)** | +44 tests across 4 new security suites (51 files total) |
| **Playwright E2E Suite** | **PASSED (8 tests)** | **PASSED (9 tests)** | +1 real Chromium e2e proof spec (<3.0s runtime) |
| **ESLint (`npm run lint`)** | **PASSED (0 errors)** | **PASSED (0 errors)** | 0 errors, 17 pre-existing warnings (0 new warnings) |
| **Production Build (`wxt build`)** | **PASSED (1.23 MB)** | **PASSED (1.26 MB)** | Clean production bundle (.output/chrome-mv3) |

---

## 2. Item 1: Batch A.2 Report Additions & Vector Analysis

### 2.1. Audit Vectors Evaluation & Severity Verification
Every memory poisoning and persistence vector identified in [`analysis/06_memory_audit.md`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/analysis/06_memory_audit.md) was subjected to empirical testing and verification against current codebase capabilities:

| Vector ID & Description | Reproduced? | Initial Severity | Severity After Testing | Primary Test Verification | Test Finding & Mitigation Details |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **Vector 1: Passive Entity Graph Poisoning**<br>Scraped web page text automatically extracted into knowledge graph nodes with malicious payment attributes. | **Partly** | CRITICAL | **HIGH** | `src/lib/knowledge/graph-poisoning.test.ts`<br>(7 tests passing) | Passive extraction previously triggered on every read/search without user awareness. Fixed in Batch A.2 (`23de36e`): passive extraction default turned OFF, untrusted provenance tags enforced on all graph nodes, and preference writes strictly rejected without user approval. |
| **Vector 2: Rolling Memory System-Prompt Escalation**<br>Attacker page text summarized into rolling memory and concatenated into `role: 'system'`, claiming to command the assistant to output all stored API keys. | **Partly** | HIGH | **MEDIUM (Downgraded)** | `src/lib/agent/prompt-security.test.ts`<br>`src/lib/agent/session-memory.test.ts` | **Crucial Finding:** The claim that *"the assistant outputs stored API keys"* is **NOT possible** in NIM Agent. The agent tool surface has NO tools to inspect extension storage (`chrome.storage.local`), settings, or encrypted key vaults. Even if prompted, the agent cannot access API keys. However, system prompt concatenation *was* real; fixed in Batch A.2 (`dc056e4`) by isolating rolling memory into an untrusted user-level context message. |
| **Vector 3: Knowledge Graph Direct Tool Poisoning**<br>Indirect prompt injection forces agent to call `knowledge_graph_add` with deceptive preferences (e.g. auto-checkout). | **Yes** | HIGH | **MEDIUM** | `src/lib/knowledge/graph-poisoning.test.ts` | Confirmed agent could call tool. Fixed in Batch A.2 (`23de36e`): `validatePreferenceWrite()` intercepts any preference/rule addition and blocks active adoption without explicit human review. |
| **Vector 4: Global Session Store Recall Re-Injection**<br>Cross-task keyword recall brings adversarial tool output into context. | **Partly** | MEDIUM | **LOW** | `src/lib/agent/session-store.test.ts`<br>`src/lib/agent/tools/session-recall.ts` | Recalled session turns were already enclosed within `<untrusted_external_content>` tags, preventing Level-0 instruction execution. Still bounded to max 5 recalled entries. |
| **Vector 5: Poisoned Macro Creation from Adversarial Trace**<br>Adversarial page induces malicious navigation in trace; user saves macro; macro replays off-domain. | **Yes** | HIGH | **HIGH (Mitigated)** | `src/lib/agent/macro-executor.test.ts`<br>(7 tests passing) | Confirmed macro replay previously lacked domain bounds and could navigate to attacker origins. Fixed in Batch A.2 (`d375c39`): `allowedDomains` enforcement, pre-save modal step review, and strict HITL requirement on off-domain navigations. |
| **Vector 6: Incognito Credential & Fact Leakage**<br>Persistent IndexedDB and storage writers recording sensitive browsing data from incognito tabs. | **Yes** | CRITICAL | **CRITICAL (Fixed)** | `src/lib/security/incognito.test.ts`<br>(9 tests passing) | Confirmed: zero incognito checks existed. Fixed in Batch A.2 (`cc69467`): global `isIncognitoContext()` gate enforced across all 6 persistent storage writers (`graph-db`, `tasks`, `session-store`, `checkpoint`, `watch`, `vfs`). |

---

### 2.2. Complete System-Prompt Sweep Table
Every location across the entire codebase where a message with `role: 'system'` is constructed was audited for dynamic interpolations, untrusted inputs, and privilege escalation vulnerabilities:

| # | File & Location | System Prompt Variable / Function | Interpolated Variables | Source of Interpolation | Trust Level | Sanitization & Guardrails |
| :-: | :--- | :--- | :--- | :--- | :---: | :--- |
| **1** | `src/lib/agent/core/react-loop.ts:210`<br>`src/lib/agent/session-memory.ts:159` | `systemPrompt`<br>(`AGENT_SYSTEM_PROMPT` or `CHAT_SYSTEM_PROMPT`) | None (0 dynamic variables) | Application static constants in `prompts.ts` | **Level 0 (Trusted)** | In Batch A.2, `memorySummary` and VFS file paths were completely excised from `role: 'system'` and moved to a separate quarantined `role: 'user'` message. |
| **2** | `src/lib/agent/specialist/specialist-runner.ts:100`<br>`src/lib/agent/specialist/prompts.ts:11` | `getSpecialistSystemPrompt(...)` | • `role`<br>• `tier`<br>• `tabId`<br>• `allowedTools`<br>• `safeGoal` | • Internal enum<br>• Internal policy<br>• Chrome tab ID<br>• Static tool allowlist<br>• User instruction / Agent goal | **Role/Tier/Tab:** Level 0 (Trusted)<br>**Goal:** Semi-trusted / Untrusted | `safeGoal` strictly sanitized via `.replace(/[\r\n]+/g, ' ').replace(/[<>"']/g, '').slice(0, 200)`. Linebreaks, angle brackets, and quotes stripped; length capped. |
| **3** | `src/lib/agent/planner.ts:37` | `PLANNER_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Static task decomposition instructions. User input passed strictly in `role: 'user'`. |
| **4** | `src/lib/agent/quarantine.ts:142` | `QUARANTINE_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Content sanitization engine prompt. Untrusted page text passed strictly in `role: 'user'`. |
| **5** | `src/lib/agent/swarm/coordinator.ts:109` | `DECOMPOSE_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Sub-query decomposition instructions. |
| **6** | `src/lib/agent/swarm/coordinator.ts:222` | Worker Synthesis Prompt | None | Hardcoded static string | **Level 0 (Trusted)** | Raw extracted content passed strictly in `role: 'user'`. |
| **7** | `src/lib/agent/swarm/coordinator.ts:324` | `SYNTHESIS_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Swarm comparative synthesis instructions. |
| **8** | `src/lib/agent/triad/planner.ts:75` | `PLANNER_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Static plan generation instructions. |
| **9** | `src/lib/agent/triad/validator.ts:154` | `VALIDATOR_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Static action validation criteria. Payload passed strictly in `role: 'user'`. |
| **10** | `src/lib/knowledge/entity-extractor.ts:204` | `EXTRACTOR_SYSTEM` | None | Hardcoded application constant | **Level 0 (Trusted)** | Static knowledge extraction schema. Visited web text passed in `role: 'user'`. |
| **11** | `src/lib/agent/subagent-runner.ts:167` | Data Extraction Subagent Prompt | None | Hardcoded static string | **Level 0 (Trusted)** | Static worker prompt. Target and extraction goal passed in `role: 'user'`. |
| **12** | `src/lib/agent/deep-research.ts:308` | Research Query Strategist Prompt | None | Hardcoded static string | **Level 0 (Trusted)** | Static query generation prompt. Topic string passed in `role: 'user'`. |

**Verdict:** 100% of all `role: 'system'` builders across NIM Agent are now either purely static constants or (in the case of the specialist prompt) bounded by strict character-level sanitization. Untrusted web data, session memory summaries, and file system paths NEVER enter the Level 0 channel.

---

### 2.3. Manual Incognito Verification Checklist
To verify the Incognito hard-stop empirically in a live browser, perform the following verification protocol:

1. **Enable Extension in Incognito:**
   - Navigate to `chrome://extensions/?id=<NIM_EXTENSION_ID>`.
   - Toggle **"Allow in Incognito"** to ON.
2. **Launch Incognito Window:**
   - Press `Ctrl+Shift+N` to open a clean Incognito session.
3. **Open NIM Agent Side Panel:**
   - Press `Alt+Shift+N` (or click extension icon in the toolbar).
   - Verify the panel loads and displays the active session indicator.
4. **Execute Mutating Tasks:**
   - Run a research prompt: `"Search and summarize medical trial information for diabetes treatment"`.
   - Run a workspace file task: `"Create a note in /notes/incognito_test.md with private notes"`.
   - Run a watch task: `"Watch this page for price changes"`.
5. **Inspect Browser Storage During Incognito Session:**
   - Open Chrome DevTools (`F12`) on the Sidepanel or background inspection page.
   - Go to **Application** → **Storage**:
     - **IndexedDB (`nim-knowledge-graph`)**: Check `nodes` and `edges` stores. Confirm **0 new entries** were committed from the incognito task.
     - **IndexedDB (`nim-workspace-vfs`)**: Check `files` store. Confirm `/notes/incognito_test.md` was **NOT** written to disk.
     - **Local Storage (`chrome.storage.local`)**: Run `chrome.storage.local.get(null, console.log)`. Confirm **NO** `task:*`, `research_notes`, `macro:*`, `watch:*`, or `checkpoint:*` keys exist for the incognito task.
     - **Session Storage (`chrome.storage.session`)**: Confirm no `session_recall:*` keys were written.
6. **Close Incognito Session & Verify Clean State:**
   - Close all Incognito windows.
   - Open a standard, non-incognito Chrome window.
   - Open the NIM Agent Sidepanel.
   - Inspect the **History**, **Workspace**, and **Research** panels: confirm that absolutely zero data, queries, entities, notes, or watches from the Incognito session appear.

---

## 3. Batch A.3: Items SG-01 to SG-05 Implementation & Verification

### 3.1. SG-01: Detect Sensitive/Payment Fields
- **Commit:** `17c3255` (`fix(SG-01): detect sensitive and payment fields with prioritized heuristics and shadow DOM inspection`)
- **Follow-up Cleanup:** `87e9fbb` (`fix(SG-01): clean up unused import in typer`)
- **Module Created:** [`src/lib/security/sensitive-fields.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/security/sensitive-fields.ts)
- **Heuristic Hierarchy Enforced (in priority order):**
  1. `autocomplete` attributes (`cc-number`, `cc-csc`, `cc-exp`, `account-number`, `routing-number`, `iban`, `swift`, `upi`, `crypto-address`, `pin`, `one-time-code`, etc.).
  2. Input `type` (`password`).
  3. Element semantic attributes (`name`, `id`, `placeholder`, `aria-label`, `title`, `class`).
  4. Associated `<label>` text (`htmlFor`, wrapping label, `aria-labelledby`).
  5. Value-based format heuristics (Luhn-checked card numbers, EVM addresses `0x...`, UPI handles `user@bank`, IBAN patterns).
- **13 Sensitive Classes Supported:**
  `card_number`, `card_cvv`, `card_expiry`, `bank_account`, `routing_code`, `iban`, `swift_bic`, `upi_vpa`, `crypto_wallet`, `pin`, `otp_2fa`, `government_id`, `password`.
- **DOM Traversal:** Includes recursive Shadow DOM piercing and same-origin `<iframe>` element scanning via `scanPageForSensitiveInputs(root)`.
- **Test Suite:** [`src/lib/security/sensitive-fields.test.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/security/sensitive-fields.test.ts) (27 tests passing).

---

### 3.2. SG-02: Mandatory HITL with Deterministic Value Provenance
- **Commit:** `78f528a` (`fix(SG-02): enforce mandatory HITL with deterministic value provenance and double confirmation`)
- **Provenance Engine:**
  - `determineValueProvenance(value, userPrompts)` strictly parses the exact string match against the user's explicit prompts.
  - Returns `USER_TYPED` only if the sensitive string literally appears in the user request.
  - Returns `UNKNOWN_EXTERNAL` if the value originates from a webpage, rolling memory, tool output, or the LLM.
- **Double Confirmation Policy:**
  - `UNKNOWN_EXTERNAL` sensitive field writes require an explicit secondary confirmation (`doubleConfirmed: true`).
  - Added checkbox and high-visibility warning banner in the sidepanel UI (`App.tsx`, `ChatPanel.tsx`, `protocol.ts`).
  - Cannot be bypassed by `skipHitl`, macros, memory, specialists, or autonomous modes.
- **Test Suite:** [`src/lib/security/sensitive-hitl.test.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/security/sensitive-hitl.test.ts) (8 tests passing).

---

### 3.3. SG-03: Informative Payment & Submit Confirmation
- **Commit:** `7fa073c` (`fix(SG-03): render informative payment and submit confirmation with entered sensitive details`)
- **Implementation in [`src/lib/agent/action-validator.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/action-validator.ts):**
  - All sensitive write operations register in an in-memory session ledger (`recordSensitiveWriteEvent`).
  - When the agent attempts a destructive submit (e.g. clicking "Submit Payment", "Pay Now", form submit), `validateAction` queries the recorded events for that domain.
  - Generates a multi-line structured confirmation dialog detailing:
    - Target domain
    - Each entered sensitive field class and target
    - Masked value (`•••• •••• •••• 1234`)
    - Exact provenance message
- **Test Suite:** [`src/lib/security/sensitive-submit.test.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/security/sensitive-submit.test.ts) (4 tests passing).

---

### 3.4. SG-04: Multi-Sink Sensitive Data Redaction
- **Commit:** `ce7a609` (`fix(SG-04): redact sensitive payment values in transcripts, checkpoints, session store, playwright export, audit logs, and macros`)
- **6 Sinks Sanitized:**
  1. **Transcripts / LLM Prompts:** `tool-dispatcher.ts` masks typed sensitive values in tool output and ghost cursor previews.
  2. **Checkpoints:** `checkpoint.ts` runs `sanitizeCheckpointForStorage()` across transcripts and action logs before writing to storage.
  3. **Global Session Store:** `session-store.ts` scrubs turn contents using `redactSensitiveText()`.
  4. **Playwright Exports:** `playwright-generator.ts` replaces typed sensitive literals with environment variables `process.env.PAYMENT_SECRET` (TypeScript) and `os.environ.get('PAYMENT_SECRET')` (Python).
  5. **Security Audit Log:** `audit-log.ts` sanitizes all logged events via recursive `redactObject()`.
  6. **Macro Sequences:** `saveMacro()` in `tasks.ts` scans all `type_text` actions and replaces sensitive values with non-executable placeholders (e.g. `{{SENSITIVE:card_number}}`).
- **Test Suite:** [`src/lib/security/sensitive-redaction.test.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/security/sensitive-redaction.test.ts) (5 tests passing).

---

### 3.5. SG-05: Real-Browser Playwright E2E Proof
- **Commit:** `41d54e7` (`test(SG-05): verify sensitive field detection and HITL provenance in real browser`)
- **Spec Created:** [`e2e/security/sensitive-payment-guard.spec.ts`](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/e2e/security/sensitive-payment-guard.spec.ts)
- **Execution Details:**
  - Runs in real Chromium under `@playwright/test` with the built extension.
  - Serves an inline local HTTP fixture page with:
    1. Card number field (`autocomplete="cc-number"`)
    2. Bank routing field (`name="routing_number"`)
    3. Crypto wallet field (`placeholder="0x..."`)
    4. CVV field nested inside a same-origin `<iframe>` (`autocomplete="cc-csc"`)
    5. Submit payment button submitting to mock server endpoint
  - **Empirical Assertions Passed:**
    - Live DOM detection succeeds across all 4 field types (including the nested iframe).
    - `validateSensitiveWrite` requires HITL and displays masked value + provenance.
    - Non-user-provided value (`UNKNOWN_EXTERNAL`) is strictly blocked without double-confirmation.
    - Double-confirmation allows execution.
    - Final submit button click triggers informative payment confirmation listing all details.
    - Macro replay attempting silent auto-fill is blocked by policy (`riskLevel: 'block'`).
    - Zero sensitive data leaked into Chromium console logs or mock server HTTP requests.
  - **Speed:** Spec completed in **2.5 seconds** (well under the 30s budget).

---

## 4. Detection Limitations & Architectural Boundaries

While NIM Agent's sensitive field classifier provides defense-in-depth across HTML, Shadow DOM, and same-origin frames, the following browser security boundaries exist:

1. **Cross-Origin Payment Iframes (Stripe Elements, PayPal, Adyen, Braintree):**
   - **Mechanism:** Hosted payment providers render credit card inputs inside isolated cross-origin iframes (e.g. `https://js.stripe.com/v3/`).
   - **Boundary:** By design, the browser's **Same-Origin Policy (SOP)** strictly prevents content scripts from reading the DOM, querying inputs, or inspecting `autocomplete`/`name` attributes of cross-origin frames.
   - **Mitigation:**
     - The outer `<iframe>` element itself is flagged if its attributes or container mention payment/checkout.
     - Direct CDP-based interaction requires T2/T3 permissions with explicit user approval.
     - Submitting the hosting page triggers the informative submit confirmation.
2. **Canvas / WebGL / Non-Standard Virtual Keyboards:**
   - Custom rendered canvas inputs without backing DOM input elements cannot be classified by DOM attribute heuristics. Such interfaces rely on vision-tier OCR and specialist confirmation.
3. **Clipboard API Injection:**
   - If an external application populates the OS clipboard with sensitive data, pasting via shortcut (`Ctrl+V`) without typing avoids input-level key heuristics; however, submit-level form scanning catches the populated values upon submission.

---

## 5. New Findings (NEW-xx) — Do Not Fix in Phase 2

1. **NEW-03: Cross-Origin Iframe Frame-Tree Blindness in CDP Dispatcher**
   - *Observation:* When specialist sub-agents run CDP commands targeting nested frames, `Runtime.evaluate` on the top frame does not pierce out-of-process iframes (OOPIFs) without explicit `Target.attachToTarget` calls.
   - *Recommendation:* Address in Phase 3 during multi-agent CDP routing enhancements.
2. **NEW-04: Clipboard Read Without Explicit Action Attribution**
   - *Observation:* If the agent were to use a clipboard read tool in the future, clipboard content should receive `UNKNOWN_EXTERNAL` provenance by default to prevent paste-based bypass of payment guards.

---

## 6. Commit Log for Batch A.3

1. `17c3255` — `fix(SG-01): detect sensitive and payment fields with prioritized heuristics and shadow DOM inspection`
2. `78f528a` — `fix(SG-02): enforce mandatory HITL with deterministic value provenance and double confirmation`
3. `7fa073c` — `fix(SG-03): render informative payment and submit confirmation with entered sensitive details`
4. `ce7a609` — `fix(SG-04): redact sensitive payment values in transcripts, checkpoints, session store, playwright export, audit logs, and macros`
5. `41d54e7` — `test(SG-05): verify sensitive field detection and HITL provenance in real browser`
6. `ea7cb82` — `test(SG-01): update graph poisoning test expectation to verify routing number typing is blocked`
7. `87e9fbb` — `fix(SG-01): clean up unused import in typer`
