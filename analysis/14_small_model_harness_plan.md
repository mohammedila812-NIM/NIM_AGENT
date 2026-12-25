# NIM Agent — Code-Around-the-Prompt Harness Plan (Small & Large Models)

> **Purpose:** Deep architectural plan to make NIM Agent's execution harness work reliably across small/fast models (`Flash-Lite`, `Flash`, `Gemma`, small `Ollama`) and flagship models alike — turning prompt advice into **enforced code guarantees**.  
> **Branch / Base:** `phase2-batch-a` (after prompt refactor + Test #4 live tweak in [src/lib/agent/prompts.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/prompts.ts#L48))  
> **Status:** Plan only (do not start Phase H1 until approved).

---

## Current-State Gap Matrix (Verified in Code)

| # | Capability | Status Today | Where in Code | What's Missing |
|---|---|---|---|---|
| 1 | **Model-tier prompt, temp & tool budget** | **Missing** | [model-registry.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/llm/model-registry.ts#L45-L70), [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L478), [prompts.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/prompts.ts#L33) | No `modelTier` (`small`/`standard`/`large`); every agent call uses the same prompt and fixed `temperature: 0.2`. Dynamic grouping exists (`core` 16), not tier-capped for small models. |
| 2 | **Per-turn `[Progress]` block built in code** | **Missing** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L446-L456) | Only `buildSituationalContextBlock()` runs once at start; no rolling step counter, last action outcome, tried list, or next-step hint. |
| 3 | **Loop detection & blocking in code** | **Partial** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L997-L1017) | Advises at 3 consecutive repeats and aborts at 4, **but still executes repeat #3** and does not pair action signature with `no page change` (so 2 failed attempts can still burn 3–4 calls). |
| 4 | **Auto-verify compact page diff** | **Partial** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L112), [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L916-L922), [triad/validator.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/triad/validator.ts#L83-L113) | `captureSnapshot` + `computeSnapshotDelta` run **only** when `triadMode` is on, and return only booleans/fingerprints — not a compact diff (new URL, newly visible text, alert/error toast). |
| 5 | **Shrink `read_page` output for small models** | **Partial** | [tool-dispatcher.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L302-L319), [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L123-L150) | Old DOM snapshots get pruned, and `charBudget` is fixed at `5000` for every model. No viewport-first element ranking or tier-based character/element cap. |
| 6 | **Teaching errors (actionable recovery hints)** | **Partial** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L698), [tool-dispatcher.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/tool-dispatcher.ts#L591-L638) | `TARGET_NOT_FOUND` and `ELEMENT_DISABLED` exist; Zod `VALIDATION_ERROR` returns raw schema path errors with no example or next tool to call. |
| 7 | **Forced/strict tool calling + Gemini thinking budget** | **Partial** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L477), [llm/client.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/llm/client.ts) | Always passes `tool_choice: 'auto'`. No provider-specific `strict` / forced schema handling or Gemini `thinkingConfig.thinkingBudget` for planning turns. |
| 8 | **Triad planner for small models** | **Partial** | [triad-coordinator.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/triad-coordinator.ts#L50-L65), [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L332) | Checklist exists behind manual `triadMode`, injected once at start inside `<untrusted_external_content source="triad_task_plan">`, **not** auto-enabled for small models and **not** shown per step as `Current milestone`. |
| 9 | **Step budget with graceful finish at ~80%** | **Partial** | [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L236), [react-loop.ts](file:///c:/Users/maham/Desktop/NIM_AGENT-1.1.0/src/lib/agent/core/react-loop.ts#L448-L456) | `isNearLimit` notice already exists — verify threshold (make explicit `Math.floor(maxIters * 0.8)`), make copy crisp & plain, and include a compact summary of completed steps + what remains. |

---

## Architecture Overview

```text
Static System Prompt (tier: compact | full)   <-- cached prefix, Level 0 only
        │
        ▼
Lower-Privilege Tail Context (per turn, ephemeral — not accumulated!)
  • [Situational context]  (date, tab count, incognito, typed|voice) + quarantined active tab title/URL
  • [Progress]             (Goal, Step X/N, Current milestone, Last action -> outcome, Tried list, Next hint)
  • [Step Budget Notice]   (at >= 80% of maxIters: wrap up with done vs remaining)
        │
        ▼
Final User Message (this.instruction)         <-- highest recency
```

> **MEM-01 / Prompt-Caching Rule:**  
> `role: 'system'` stays **100% static** (only varies by `modelTier` + `isVoiceInput`). Every dynamic string (`[Progress]`, page diff, active tab title/URL, current milestone) goes in a **lower-privilege `role: 'user'` message** with page-derived strings wrapped in `<untrusted_external_content>`. Replace the single ephemeral `[Progress]` message each turn instead of appending duplicates so token usage stays flat.

---

## Detailed Design (9 Items)

### 1. Model-Tier Classification (`src/lib/llm/model-tier.ts` — NEW)
Classify every model once into `'small' | 'standard' | 'large'`:
- **`small`:** `flash-lite`, `flash` (excluding explicit pro/thinking), `gemma`, `llama-3.2-1b/3b`, `llama-3.1-8b`, `qwen2.5-3b/7b`, `phi-3/4`, `mistral-7b`, small `ollama` tags (`:1b`–`:9b`), `chrome-ai` (Gemini Nano).
- **`large`:** flagship / reasoning tiers (`pro`, `opus`, `sonnet`, `gpt-4o`, `gpt-5`, `o1/o3`, `70b+`, `r1`, `deepseek-v3`).
- **`standard`:** everything else (plus user override in Settings if desired).

Per-tier profile returned by `getModelExecutionProfile(model, providerConfig)`:
| Tier | Prompt | Temp | Default Max Tools | `read_page` Cap | Auto Triad Planner |
|---|---|---|---|---|---|
| `small` | `AGENT_SYSTEM_PROMPT_COMPACT` (~280–350 tok) | `0.1` | `core` only (12–16; extra group only on strong match) | 2,400 chars, max 40 interactive elements (viewport-first) | **ON** for multi-step goals |
| `standard` | `AGENT_SYSTEM_PROMPT` (~910 tok) | `0.2` | `core` + matched intent groups | 5,000 chars, max 75 elements | Optional (`triadMode`) |
| `large` | `AGENT_SYSTEM_PROMPT` (~910 tok) | `0.2` | `core` + matched intent groups | 8,000 chars, max 120 elements | Optional (`triadMode`) |

### 2. Per-Turn Code-Built `[Progress]` Block (`src/lib/agent/core/progress-tracker.ts` — NEW)
Maintained strictly in TypeScript inside `ReActLoopController` (never trusted to the model's memory):
```text
[Progress] Step 4/15 | Milestone: Submit login form (2/4) | Last: click_element("7") -> unchanged | Tried: click_element("7") x2 | Next: action repeated with no change — scroll, dismiss overlay, try act_on_element, or screenshot
```
- Stores a rolling ring buffer of the last **5** `{ tool, argKey, outcome: 'changed' | 'unchanged' | 'error' | 'blocked', note }` entries.
- Strips newlines & caps goal/labels; wraps any page-derived text (e.g., error toast or new URL) inside `<untrusted_external_content source="progress_note">` or keeps only neutral status tokens (`unchanged`, `url_changed`, `error`).
- **Ephemeral slot:** replaced in-place on `callTranscript` before each LLM call so it never bloats history!

### 3. Pre-Execution Loop Blocker (Upgrade `react-loop.ts` lines 997–1017)
Today it advises at repeat #3 and aborts at #4. Change to **track `(actionSig, pageChanged)` pairs**:
- **Repeat #1 with `unchanged`:** record it in `[Progress]` with `Last: ... -> unchanged`.
- **Repeat #2 with `unchanged` (before executing #3!):** **skip execution** and immediately return a synthetic tool result:
  ```text
  LOOP_BLOCKED: "click_element" with identical arguments already ran twice with no page change. Do not call it again unchanged. Next: scroll_page, dismiss overlays (bypass_annoyances), use act_on_element, try screenshot coordinates, or stop and tell the user what blocked you.
  ```
- **Different tool also failing twice / 4 total stalled steps:** hard stop and honest summary to user (keep existing `appendSecurityEvent` audit log).
- **Allowlist exception:** `wait_for`, `scroll_page` (when scroll position changed), and `list_tabs` can run again if state changed — blocking triggers strictly on **`unchanged`**.

### 4. Auto-Verify Compact Page Diff (`src/lib/agent/core/page-diff.ts` — NEW)
Run a lightweight, **zero-LLM** before/after capture on every `click_element`, `type_text`, `fill_form`, `select_option`, `act_on_element`, `navigate_to`, and `press_key(Enter)` (not only when `triadMode` is on!):
- **Fast capture** (single `executeScript`, < 15 ms, **must redact SG-01 sensitive fields!**):
  - `url`, `title`
  - `scrollY`
  - `domHash` (FNV-1a of visible text length + headings + button count)
  - `alerts` (`[role="alert"], [aria-live="assertive"], .error, .toast` visible short strings)
  - `newHeadings` / `focusedTag` / changed input labels (never raw values of sensitive inputs!)
- **Compact diff appended directly to the tool result** (quarantined inside `<untrusted_external_content source="post_action_diff">`):
  - Example changed: `[Verify] URL changed: /cart -> /checkout | New alert: "Item added" | Headings: +Payment`
  - Example unchanged: `[Verify] Page unchanged (same URL, title, scroll, DOM hash, no alerts).`
- Skips completely on sensitive field values (SG-06 compliance: replace values with `[REDACTED <class>]` before hashing or returning!).

### 5. Viewport-First Shrinking of `read_page` for Small Models (`src/lib/agent/tools/dom-reader.ts` / `tool-dispatcher.ts`)
- Add `maxChars` and `maxElements` options driven by `getModelExecutionProfile()`.
- Sort interactive elements by priority:
  1. `[in-viewport]` form inputs, primary buttons, alerts, dialogs
  2. `[in-viewport]` links/tabs
  3. `[below-fold]` / `[above-fold]` (truncated first)
  4. Omit `[disabled]` noise after summary count (`"(6 disabled controls omitted)"`)
- Keep visible text around the active viewport first, appending `"... (truncated for model budget; use scroll_page or focusSelector for more)"` when capped.

### 6. Teaching Errors (`src/lib/agent/core/teaching-errors.ts` — NEW)
Wrap Zod validation failures (`react-loop.ts:698`) and common dispatcher errors with **what went wrong + exact valid example + next tool**:
- `click_element` / `type_text` non-numeric or missing target:
  > `target must be an element number from read_page (e.g. "3") or a CSS selector. You sent "Sign up button". Call read_page and use its number.`
- `navigate_to` invalid URL:
  > `url must include https:// (e.g. "https://example.com"). You sent "example".`
- `fill_form` empty fields or wrong type:
  > `fields must be a non-empty array like [{"target":"1","value":"hello"}]. Call read_page first to get field numbers.`
- `switch_tab` unknown tab:
  > `No tab matched "${tabId}". Call list_tabs first to see valid numeric tab IDs.`
- `create_watch` vs `watch_page_changes` misuse (e.g. missing `url` on `create_watch`):
  > `create_watch needs a full url for background monitoring after closing the tab. To watch the current open tab right now, use watch_page_changes.`
- `tool_not_in_active_group` (when a model calls a pruned tool):
  > `"${name}" is not loaded for this step. Use the available tools or tell the user which capability is needed.`

### 7. Native Function Calling Enforcement + Gemini Thinking Budget (`src/lib/llm/client.ts`)
- Add optional `thinkingBudget?: number` and `preferStrictTools?: boolean` to `ChatCompletionRequest`.
- **Tool-call reliability:**
  - OpenAI / Groq / compatible endpoints that support `strict`: opt into clean JSON schemas for the `core` group (no optional-undefined traps).
  - Gemini OpenAI-compat / native endpoint: keep `tool_choice: 'auto'` during normal execution; use `'required'` **only** on step 1 when a small model hallucinates prose instead of calling an obvious required tool (e.g., after a `teaching_retry` — **never** force on chat/ambiguous/ask-first turns like Test #4!).
  - Gemini thinking models (`gemini-2.5-flash` / `gemini-2.5-pro`): pass a small `thinkingBudget` (e.g. `512–1024`) on **planning** calls only (`triad/planner.ts`), and `0` / minimal on routine click/type steps to stay fast and cheap!

### 8. Auto Triad Planner for Small Models (`triad-coordinator.ts` + `react-loop.ts`)
- When `profile.tier === 'small'` **and** instruction looks multi-step (≥ 2 clauses, `and then`, `compare`, `fill ... and submit`, etc. — **not** simple 1-step tab queries or ambiguous Test #4!), auto-run `planMilestones()` once.
- Update `[Progress]` each turn with `Milestone: <active label> (k/N)` so small models stay anchored without stuffing the full checklist every step.
- Still treat milestone completion strictly via code-first `computeSnapshotDelta` / `validateActionOutcome` so we don't pay extra LLM calls per step.

### 9. Explicit 80% Step Budget with Graceful Wrap-Up (`react-loop.ts:448-456`)
- Set `wrapUpStep = Math.max(2, Math.floor(maxIters * 0.8))`.
- Inject **once** (ephemeral tail message at `step >= wrapUpStep`):
  > `[Wrap up] Step ${step}/${maxIters} reached (~80% budget). Stop starting new actions unless one final step finishes the goal. Report clearly what is done, what failed or was skipped, and what remains for the user.`
- On `step === maxIters`, disable `activeTools` (`undefined`) so the final turn is guaranteed to return a clean summary instead of hanging or throwing.

---

## Phased Rollout Plan

| Phase | Scope | Files | Effort | Exit Criteria |
|---|---|---|---|---|
| **H0 (Done)** | Test #4 fix (`ask before navigating to guessed app`) | `src/lib/agent/prompts.ts` | XS | Done; `prompt-security.test.ts` green. Add WhatsApp-guess regression case to `evals/prompt-eval-set.json`. |
| **H1 — Core Guardrails** | `model-tier.ts`, `progress-tracker.ts`, pre-exec loop blocker (block #3 on 2× `unchanged`), 80% wrap-up notice | `src/lib/llm/model-tier.ts`, `src/lib/agent/core/progress-tracker.ts`, `src/lib/agent/core/react-loop.ts` | **M** | Unit tests prove: small model gets compact prompt/temp `0.1`, loop blocks call #3, `[Progress]` replaces in place, 80% notice fires with tools disabled at `maxIters`. |
| **H2 — Diff & Teaching Errors** | Zero-LLM `page-diff.ts` (SG-06 redacted!) + `teaching-errors.ts` | `src/lib/agent/core/page-diff.ts`, `src/lib/agent/core/teaching-errors.ts`, `tool-dispatcher.ts`, `react-loop.ts` | **M** | Every click/type/nav attaches compact quarantined diff; zero raw sensitive values leaked; Zod/dispatcher errors return actionable examples. |
| **H3 — Small-Model Sizing & Auto-Triad** | Viewport-first `read_page` shrinking + auto Triad planner for multi-step small-model runs + active milestone inside `[Progress]` | `dom-reader.ts`, `tool-dispatcher.ts`, `triad-coordinator.ts`, `react-loop.ts` | **M** | `read_page` respects tier caps and ranks viewport controls first; multi-step small-model test gets 3–6 milestones with `Current milestone` line. |
| **H4 — Provider Tuning & Eval Run** | Optional `thinkingBudget` for Gemini planning + `strict` core schema compatibility check + run full 35+ prompt eval set comparing **before vs after** (steps, tokens, success rate) | `src/lib/llm/client.ts`, `evals/prompt-eval-set.json`, `evals/prompt-eval.test.ts` | **S–M** | Recorded baseline vs H1–H4 table across at least 1 small model (e.g. `gemini-2.5-flash-lite` or local Ollama) and 1 larger model. |

---

## Security & Regression Guardrails
- **MEM-01:** Static `role: 'system'` stays free of page-derived strings; `[Progress]` and `[Verify]` wrap page text inside `<untrusted_external_content>`.
- **SG-06:** `page-diff.ts` MUST reuse the sensitive-field classifier/redactor — never place raw card, password, OTP, IBAN, or wallet values in diff strings or hashes.
- **INC-01:** Ephemeral `[Progress]` and diff buffers live in memory only for the task — zero extra storage writes in incognito.
- **Test #4 / Ask-First Safety:** Never force `tool_choice: 'required'` on Turn 1 of ambiguous/irreversible commands.
- **Token Budget:** `[Progress]` replaces in place (fixed ~40–60 tokens/turn, not cumulative); `[Verify]` caps at ~250 chars.

## Open Questions Before Implementing H1
1. Do you want a visible **model tier override** dropdown in Settings (`Auto / Small / Standard / Large`), or keep it fully automatic with no new UI clutter?
2. Should `read_page` viewport-first shrinking also apply to `standard` models when a page exceeds 5,000 chars (recommended: yes — cleaner for everyone), just with a higher cap?
3. Once quota resets (or when you're ready), should we execute **H1 → H2 → H3 → H4** sequentially on `phase2-batch-a` with tests + build after each phase?
