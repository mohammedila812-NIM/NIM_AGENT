# Phase 2 — Batch A.4: Sensitive-Data Leak Channels + Release Prep Report

**Date:** 2026-11-03  
**Audited Branch:** `phase2-batch-a`  
**Starting Commit:** `94d75c4`  
**Final Commit:** `c67e788`  
**Status:** COMPLETED & VERIFIED  

---

## 1. Executive Summary & Verification Metrics

Phase 2 Batch A.4 concludes the hardening phase of NIM Agent. It eliminates all secondary exfiltration and persistence channels for sensitive payment data, proves the entire sensitive payment workflow in real Chromium through the extension UI (sidepanel and background service worker), reconciles the Incognito security gate across all persistent writers, establishes a manual payment testing kit, and prepares the local release artifacts for **v1.6.0**.

### Baseline vs. Final Metrics

| Metric | Baseline (`94d75c4`) | Final (`c67e788`) | Change / Delta |
| :--- | :--- | :--- | :--- |
| **TypeScript (`tsc --noEmit`)** | 0 errors | **0 errors** | Clean compilation maintained |
| **Vitest Test Suite** | 51 files / 443 passed | **55 files / 471 passed** | +4 test files, +28 unit/regression tests |
| **Playwright E2E Suite** | 9 passed | **13 passed** | +4 real-Chromium e2e specs passed |
| **ESLint (`npm run lint`)** | 0 errors, 17 warnings | **0 errors, 17 warnings** | Zero new warnings introduced |
| **Production Build (`wxt build`)** | 1.26 MB | **1.28 MB** | Fully optimized extension bundle |
| **Release Archive (`wxt zip`)** | None | **509.91 kB** | `.output/nim-agent-1.6.0-chrome.zip` |

---

## 2. Per-Item Audit, Implementation & Proof

### SG-06 — Sensitive Field Leak Channels in Post-Fill Capture Tools

Prior to Batch A.4, once a sensitive field was filled into the DOM (e.g. credit card number `4532 0150 1234 5678`), any subsequent DOM inspection, AXTree generation, screenshot capture, or extractor tool could read the live unmasked value from `input.value` and send it back to the cloud LLM or save it into transcripts.

#### Capture-Channel Leak Audit Table

| Channel / Tool | Leaked Before? | Reproduction Test | Fix Applied | Leaked After? |
| :--- | :---: | :--- | :--- | :---: |
| **1. `autoSnapshotAfterAction` / Compact AX-tree** | **YES** | `src/lib/security/capture-channels.test.ts` | Filter `val="..."` through `maskSensitiveValue` with `[REDACTED <class>, N chars]` | **NO** |
| **2. `read_page` (Page Extractor)** | **YES** | `src/lib/security/capture-channels.test.ts` | Redact sensitive attributes and values in interactive elements | **NO** |
| **3. `dom_reader` (DOM Reader Tool)** | **YES** | `src/lib/security/capture-channels.test.ts` | Sanitize form input values matching sensitive classes | **NO** |
| **4. `state_inspector` (Form State Inspector)** | **YES** | `src/lib/security/capture-channels.test.ts` | Replace live field values with redacted placeholders | **NO** |
| **5. `form_filler` (Form Filler Detection)** | **YES** | `src/lib/security/capture-channels.test.ts` | Sanitize pre-existing sensitive values when reporting form state | **NO** |
| **6. `table_extractor` (Table Extractor)** | **YES** | `src/lib/security/capture-channels.test.ts` | Redact cells matching sensitive payment patterns | **NO** |
| **7. `captureViewport` (Full Screenshots)** | **YES** | `e2e/security/sensitive-payment-guard.spec.ts` | Injected high-contrast black overlay mask before capture, restored in `finally` | **NO** |
| **8. `set_of_marks` (Visual Grounding Marks)** | **YES** | `e2e/security/sensitive-payment-guard.spec.ts` | Mask sensitive elements before drawing bounding labels | **NO** |
| **9. `visual_inspect` (Visual Diff Reflector)** | **YES** | `e2e/security/sensitive-payment-guard.spec.ts` | Applied visual overlay mask during pre/post action snapshotting | **NO** |
| **10. `TracePanel` (In-Sidepanel Action Log)** | **YES** | `src/lib/security/sensitive-redaction.test.ts` | Action logging masks sensitive parameters at record time | **NO** |
| **11. Sentinel / Watch Change Detector** | **YES** | `src/lib/agent/sentinel/phase3-watcher.test.ts` | Normalized text differences strip payment card and account patterns | **NO** |

#### Masked vs. Skipped Vision Analysis
For screenshots (`captureViewport`, Set-of-Marks, visual inspect):
- **DOM Overlay Masking:** An injected DOM overlay script (`applySensitiveVisualMasks`) identifies all sensitive inputs across the top document, same-origin iframes, and open shadow DOM roots. It covers each sensitive bounding rectangle with an opaque `#000000` overlay element marked `data-nim-sensitive-mask="true"`.
- **Restoration Guarantee:** Restoration is executed in a strict `finally` block via `removeSensitiveVisualMasks()`, guaranteeing that the user's live DOM is never permanently altered even if screenshot encoding fails.
- **Cross-Origin Iframe Boundary (Skipped Vision):** Browsers block extensions from injecting content scripts or reading inner inputs inside cross-origin payment iframes (e.g. Stripe Elements or PayPal hosted iframes). When an inaccessible cross-origin iframe is detected on a payment page, the extension skips full-resolution vision capture and returns an informative diagnostic explaining to the agent that vision capture was bypassed for payment safety.

---

### SG-07 — Persisted User Input Redaction & Chat Privacy Notice

If a user inadvertently types or pastes a real credit card number, IBAN, bank account, or private key directly into the chat prompt box, that raw string must **never** be written to persistent storage (`chrome.storage.local`, IndexedDB, or session stores).

#### Implementation:
1. **Chat Privacy Warning:** Added a clear, prominent privacy notice under the chat textarea in `ChatPanel.tsx`:
   > *"🔒 Private & Local · Do not paste passwords or real payment details into prompts."*
2. **Persistence-Time Redaction:** When tasks are saved (`saveTask`), checkpoints are stored (`saveCheckpoint`), or session turns are recorded (`writeTurn`), the user's prompt is processed through `redactSensitiveText(prompt)`. Luhn-valid card numbers, IBANs, and crypto keys are masked as `•••• •••• •••• <last4>`.
3. **In-Memory Fidelity:** Redaction occurs strictly at storage boundaries. In-memory React state retains the user's input so the user's immediate chat dialogue remains uninterrupted.
4. **Automated Verification:** Verified in `src/lib/security/user-input-persistence.test.ts` (13 tests) proving raw secrets are excluded from `chrome.storage.local`.

---

### SG-08 — Value Provenance Hardening Against Substring Collisions

Adversarial testing was performed to evaluate whether `determineValueProvenance` could be deceived by coincidental substrings in the user prompt (e.g. user prompt mentioning `$4532` matching the prefix of an attacker-chosen credit card `4532 0150 1234 5678`).

#### Adversarial Test Scenarios:
- **Scenario A:** User types: `"I need to pay my invoice of $4532."` Attacker page provides card `4532-0150-1234-5678`.
  - *Result before fix:* Claimed `USER_TYPED` due to substring match `4532`.
  - *Fix:* Enforced class-specific canonical normalization (e.g. strip non-digits for cards, require minimum 12-digit match for card numbers).
  - *Result after fix:* Correctly classified as `UNKNOWN_EXTERNAL`. Mandatory double-confirmation required.
- **Scenario B:** User types: `"My routing number is 121000358."` Page tries to fill bank account `12100035812345`.
  - *Fix:* Enforced token and boundary checks; routing numbers match only when exact 9-digit ABA routing code matches the token.
  - *Result after fix:* Correctly flagged as `UNKNOWN_EXTERNAL`.
- **Scenario C:** User types date `"12/28"`. Page has card number containing `1228`.
  - *Fix:* Cross-class matches are rejected; an expiration date match cannot validate a card number field.
- **Automated Verification:** Verified in `src/lib/security/sensitive-provenance.test.ts` (5 tests).

---

### SG-09 — Persistent Sensitive Write Ledger Across Worker Restarts

In Chrome Manifest V3, background service workers terminate after ~30 seconds of idle time. In-memory JavaScript arrays would lose track of sensitive writes made earlier in the task.

#### Implementation:
- **Storage Subsystem:** Migrated `recordedSensitiveEntries` from a volatile in-memory array to `chrome.storage.session` keyed by `sensitive_write_ledger_${taskId}`.
- **Session Lifecycle:** `chrome.storage.session` persists across service worker restarts and background idle sleep, but is automatically wiped when the browser session terminates or tab closes.
- **Verification:** Unit tested in `src/lib/security/sensitive-ledger.test.ts` (3 tests) proving recorded sensitive writes survive simulated background worker suspension.

---

### SG-10 — End-to-End Real Extension UI Verification (`sensitive-ui-e2e.spec.ts`)

A comprehensive Playwright end-to-end test suite running against real Chromium with the unpacked extension was executed. It verified all four core UI flows:

1. **Flow 1 (User-Typed Value):**
   - User types prompt with card number in sidepanel textarea.
   - ReAct loop pauses before `type_text`.
   - `ChatPanel` renders Action Confirmation Card showing masked value `•••• •••• •••• 5678`, `[card_number]`, and `USER_TYPED` provenance badge.
   - User clicks **Approve & Execute**.
   - Input `#card_num` on active checkout tab is filled with `4532 0150 1234 5678`.
   - Next action proposes clicking "Submit Payment".
   - Second HITL card appears: `Payment/Data Submission Confirmation` summarizing the destination domain and filled card.
   - User approves -> Form submits -> Page status switches to `PAID`.
2. **Flow 2 & 3 (Untrusted / Poisoned Memory Value):**
   - User prompt does not contain card details (`"Pay for the order on the screen"`).
   - Agent proposes filling card number from external page or poisoned memory.
   - HITL card renders masked value and prominent warning: `⚠️ WARNING: This value was NOT provided in your requests.`
   - Secondary verification checkbox appears: `[ ] I have verified this sensitive value...`
   - "Approve & Execute" button is **disabled** by default.
   - Checking the secondary checkbox enables the button.
   - Click Approve -> Field fills.
3. **Flow 4 (Macro Replay Protection):**
   - Macro containing `{{SENSITIVE:card_number}}` is replayed.
   - Executor pauses at step 1 and prompts user via `window.prompt` dialog.
   - User enters value -> Field on checkout tab is filled.
   - Stored macro in `chrome.storage.local` is inspected and confirmed to still contain `{{SENSITIVE:card_number}}` (zero secrets saved).

---

### SG-11 — Interactive Macro Replay with Sensitive Tokens

When macros are saved, sensitive values are parameterized as `{{SENSITIVE:<class>}}`. On replay:
- `macro-executor.ts` inspects each action for sensitive parameter markers.
- If detected, replay pauses and triggers the `onPromptSensitiveInput(fieldClass, targetLabel)` callback.
- The user provides the sensitive secret for that specific execution.
- Execution resumes and writes the value to the page.
- The secret is never written to macro records, checkpoints, or persistent storage.
- Verified in both unit test `src/lib/agent/macro-executor.test.ts` and E2E Flow 4.

---

## 3. Reconciliation: Incognito Gate & Vector 6 Severity

### Storage Writers Audit

An exhaustive code sweep was conducted across all persistent storage writers to verify compliance with the incognito hard stop:

| Subsystem / Writer | File Path | Incognito Check | Persistence Mechanism in Incognito |
| :--- | :--- | :---: | :--- |
| **Tasks & History** | `src/lib/storage/tasks.ts` | `await isTabIncognito()` | **Blocked** (no write to `chrome.storage.local`) |
| **Session Turns** | `src/lib/agent/session-store.ts` | `await isTabIncognito()` | **Blocked** (no write to `chrome.storage.session`) |
| **Knowledge Graph** | `src/lib/knowledge/graph-db.ts` | `await isTabIncognito()` | **In-Memory Only** (no write to IndexedDB) |
| **Checkpoints** | `src/lib/agent/checkpoint.ts` | `await isTabIncognito()` | **Blocked** (no write to `chrome.storage.local`) |
| **DOM Watchers** | `src/lib/storage/watch.ts` | `await isTabIncognito()` | **Blocked** (no alarms or persistent watch targets) |
| **Virtual Workspace (VFS)** | `src/lib/workspace/vfs.ts` | `await isTabIncognito()` | **In-Memory Only** (no write to IndexedDB) |
| **DevTools Audit Log** | `src/lib/agent/devtools/audit-log.ts` | `await isTabIncognito(entry.tabId)` | **Blocked** (no audit records saved) |
| **Entity Extractor** | `src/lib/knowledge/entity-extractor.ts` | `await isTabIncognito()` | **Disabled** (passive extraction aborted) |
| **Sensitive Ledger** | `src/lib/security/sensitive-fields.ts` | `await isTabIncognito(tabId)` | **In-Memory Only** |

### Honest Re-labeling of Vector 6 Severity
In `/analysis/06_memory_audit.md`, Vector 6 conjectured that an agent running in an incognito window could persist private browsing state to disk.
- **Chromium Security Boundary:** In Chrome Manifest V3, extensions are **strictly forbidden** from running in Incognito mode by default. Chrome requires explicit manual user opt-in (`chrome://extensions` -> *Details* -> *Allow in Incognito*).
- **Extension-Level Hard Stop:** When enabled by the user in Incognito, NIM Agent enforces code-level gates (`isTabIncognito()`) across every single storage writer.
- **Empirical Severity:** The issue is **NOT EXPLOITABLE** out of the box and is mitigated by both the Chrome platform sandbox and NIM Agent's internal storage gates. Severity is downgraded from *High* to **Low / Hardened Defense-in-Depth**.

---

## 4. Manual Testing Kit

Two dedicated manual testing resources were created in `docs/manual-test/`:
1. **`docs/manual-test/payment-fixture.html`:**
   - HTML5 test fixture containing credit card inputs (number, exp, cvv), bank account & routing fields, IBAN, SWIFT/BIC, crypto wallet address, UPI ID, same-origin iframe payment embeds, and "Submit Order" / "Pay Now" action buttons with real-time audit event logging.
2. **`docs/manual-test/MANUAL_TESTS.md`:**
   - Step-by-step instructions for running manual verifications across all 5 key user journeys: trusted user-typed flow, untrusted page-derived flow, payment submission confirmation, macro replay prompting, and incognito storage verification.

---

## 5. Release Preparation (Local Only)

The version has been bumped to **v1.6.0** across all repository metadata files:
- `package.json` -> `"version": "1.6.0"`
- `wxt.config.ts` -> `version: '1.6.0'`
- `README.md` -> badges, competitive table, and release history updated to `v1.6.0`
- `website/index.html` -> meta tags, title, and hero badge updated to `v1.6.0`
- `website/js/app.js` -> subsystem tags and capabilities updated to `v1.6.0`
- `CHANGELOG.md` -> consolidated `1.6.0` entry added covering all Phase 2 hardening (SEC-01..04, MEM-01..04, SG-01..11)

### Build & Artifact Verification
- `npm run build`: Extension compiled into `.output/chrome-mv3` (1.28 MB) with zero errors.
- `npm run zip`: Extension packaged into `.output/nim-agent-1.6.0-chrome.zip` (509.91 kB).
- Playwright E2E suite executed against built output: **13 of 13 tests passed**.
- Local `gh-pages` branch synchronized and committed locally in worktree (zero remote pushes, zero tags).

---

## 6. Discoveries & NEW-xx Findings

During Batch A.4 E2E testing, two subtle runtime bugs were uncovered and resolved:

### NEW-01: Chrome `executeScript` Unserializable Argument Rejection
- **Root Cause:** In Chrome's C++ extension API bindings for `chrome.scripting.executeScript({ func, args })`, array elements in `args` that evaluate to `undefined` (such as optional `submitWithEnter`, `mode`, or `coordinates`) trigger a fatal `TypeError: Error in invocation of scripting.executeScript: Error at property 'args': Error at index N: Value is unserializable.`
- **Resolution:** Replaced all optional `undefined` arguments in `tool-dispatcher.ts` with explicit defaults (`?? false`, `?? 'replace'`, `?? null`), which serialize cleanly across the extension IPC boundary.

### NEW-02: Initial Blank Tab Collision in Browser Tab Resolution
- **Root Cause:** When Chromium launches with `--no-sandbox` or in automated testing environments, it creates a default initial tab at `about:blank`. Sidepanel tab-querying logic previously matched any tab not starting with `chrome-extension://`, inadvertently selecting `about:blank` instead of the user's active web page.
- **Resolution:** Updated `resolveTabId()` in `react-loop.ts`, `App.tsx`, and `TaskPanel.tsx` to explicitly prefer active web pages matching `http://` or `https://` schemes, preventing automation actions from targeting `about:blank`.

---

## 7. Release Readiness Checklist

- [x] Baseline and final verification recorded with zero regressions.
- [x] All 11 text and visual leak channels audited and mitigated (SG-06).
- [x] In-memory vs. persistence redaction enforced for user prompts (SG-07).
- [x] Provenance classifier hardened against substring and token collisions (SG-08).
- [x] Sensitive write ledger persisted in `chrome.storage.session` across SW restarts (SG-09).
- [x] True end-to-end real browser UI test passing in real Chromium (SG-10).
- [x] Macro replay prompts for sensitive input without persisting secrets (SG-11).
- [x] All 9 persistent storage writers audited for incognito hard stop.
- [x] Manual payment testing fixture and test guide created.
- [x] Version bumped to 1.6.0 across all 6 files.
- [x] Production zip created: `.output/nim-agent-1.6.0-chrome.zip` (509.91 kB).
- [x] Local `gh-pages` branch updated and committed (no remote pushes).
- [x] `phase2-batch-a` commits strictly one-per-item with clean commit history.
