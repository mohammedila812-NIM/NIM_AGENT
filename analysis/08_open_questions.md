# Phase 3: Critical Architectural Decisions & Open Questions

**Document ID:** `/analysis/08_open_questions.md`  
**Date:** 2026-11-02  
**Audited Baseline Branch:** `phase2-batch-a`  
**Audited Baseline Commit:** `b6405ba`  
**Mode:** ARCHITECTURAL DECISION MATRIX FOR PRODUCT OWNER

---

This document outlines the **8 critical product and architectural decisions** required before implementing Phase 3 (Milestone M1). Each item outlines the context, options evaluated, trade-offs, and the senior architect recommendation.

---

### Question 1: Agent Ingestion Authority ("Remember" Tool Permissions)

- **Context:** The agent may encounter explicit user preferences during conversation or need a tool (`remember_user_preference`) to persist facts. However, giving an LLM tool direct write access to active memory allows prompt injections from web pages to persist across sessions (Audit Vector VULN-02).
- **Options:**
  - **Option A (Proposal-Only / Verbatim Match — Recommended):** Tool calls by the agent can **only** create memory proposals with `status: 'pending_review'`. The only exception where an agent tool call can write an `active` memory is if the string to be stored is a verbatim, character-for-character substring of the user's explicit message in the current turn.
  - **Option B (Autonomous Write with Confidence Gate):** Agent can write `active` memories directly if the LLM self-reports confidence $\ge 0.90$. The side panel shows an undo toast.
  - **Option C (No Agent Tool):** Remove the "remember" tool entirely. Memory writes are handled 100% by deterministic code filters on the user message (Fast Path) and idle consolidation (Slow Path).
- **Trade-Offs:**
  - Option A provides ironclad injection defense while allowing natural user directives ("Remember that I like tables") to save immediately.
  - Option B creates a major security hole: research proves LLMs can easily be tricked into reporting 0.99 confidence on injected attacker instructions.
  - Option C is safest, but prevents the agent from intelligently structuring multi-turn facts.
- **Architect Recommendation:** **Option A**.

---

### Question 2: Migration vs. Clean Purge of Legacy `nim-knowledge-graph`

- **Context:** The existing IndexedDB database `nim-knowledge-graph` (`src/lib/knowledge/graph-db.ts:18`) contains passively extracted entities from arbitrary websites browsed in previous sessions. As proven in Audit Vector VULN-03, page text was parsed without security validation and stored with `attributes.untrusted = "true"`, but was queried without trust filtering.
- **Options:**
  - **Option A (Clean Purge & Fresh Start — Recommended):** Drop the legacy database `nim-knowledge-graph` completely upon upgrading to v1.6.0. Start `nim-brain-memory-v1` with a clean, verified state.
  - **Option B (Strictly Quarantined Migration):** Read existing entities from `nim-knowledge-graph` and import them into `nim-brain-memory-v1` tagged strictly with `provenance: 'page_derived'` and `sensitivity: 'public'`. Delete legacy DB afterward.
  - **Option C (Dual Coexistence):** Leave `nim-knowledge-graph` as-is for the `knowledge_graph_query` research tool, and build `nim-brain-memory-v1` exclusively for personalization.
- **Trade-Offs:**
  - Option A completely eliminates the risk of migrating pre-existing sleeper injection payloads or corrupted entity relations into the new architecture. Users lose passive research entities from prior sessions, but gain a verified secure baseline.
  - Option B preserves research nodes (e.g. products, prices), but carries residual risk of poisoned nodes unless heavily scanned.
  - Option C fragments storage across two IndexedDB databases and doubles storage quota.
- **Architect Recommendation:** **Option A (Clean Purge)**. Because `nim-knowledge-graph` only held transient browsing entities and zero user-created preferences, wiping it ensures 100% trust in the new memory baseline.

---

### Question 3: Injected Memory Blast-Radius Budget

- **Context:** Every memory item injected into an LLM prompt consumes context tokens and carries non-zero risk of distracting the model from the immediate user goal. The user pays per LLM token across cloud providers (OpenAI, Anthropic, DeepSeek, NVIDIA NIM).
- **Options:**
  - **Option A (Conservative Budget — Recommended):** Maximum **5 memory items** and hard ceiling of **400 tokens** per task prompt.
  - **Option B (Expanded Budget):** Maximum **12 memory items** and hard ceiling of **1,000 tokens** per prompt.
  - **Option C (Dynamic Model-Scaled Budget):** Scale ceiling dynamically as a percentage (e.g. 5%) of the active LLM provider's context window (e.g. 6,400 tokens for Claude 3.5 Sonnet 128k, but 200 tokens for local Ollama 4k).
- **Trade-Offs:**
  - Option A minimizes per-turn token costs, keeps the LLM laser-focused on the user's active instruction, and reduces injection blast radius to a minimum.
  - Option B allows more subtle contextual facts to be present, but increases API latency and costs the user up to 2.5x more per turn.
  - Option C adds unpredictable token variance and makes prompt security harder to evaluate uniformly across models.
- **Architect Recommendation:** **Option A (Max 5 items, Max 400 tokens)**. 400 tokens is ample space for formatting preferences, user identity, and active site rules without diluting prompt focus.

---

### Question 4: Retrieval Engine — Pure Lexical/Graph vs. In-Browser Embeddings

- **Context:** Fast and accurate retrieval is required to select relevant memories. Cloud embeddings (e.g. OpenAI `text-embedding-3-small`) violate the zero-telemetry principle and cost money on every keystroke. In-browser embeddings (e.g. `all-MiniLM-L6-v2` via `@xenova/transformers`) run locally, but add significant bundle overhead.
- **Options:**
  - **Option A (Pure Deterministic Lexical + Graph — Recommended):** BM25-style keyword overlap + 1-hop graph neighbor expansion. Zero bundle size increase, sub-millisecond synchronous execution, zero RAM overhead.
  - **Option B (In-Browser Local Embeddings):** Bundle `@xenova/transformers` and an ONNX embedding model (~23 MB model download). Runs cosine similarity search locally in WebAssembly.
  - **Option C (Hybrid Flag):** Default to Option A; offer an experimental toggle in Settings for Option B that downloads the embedding model on demand.
- **Trade-Offs:**
  - Option A requires zero downloads, zero extra permissions, and adds 0 KB to the extension bundle. Because memory items are structured triples with concise natural language, keyword + graph traversal delivers $>90\%$ precision for typical browser tasks.
  - Option B provides semantic synonym matching (e.g. "budget" matches "cheap"), but bloats the extension download from ~3 MB to ~28 MB, consumes 150 MB+ RAM in Chrome, and increases cold start latency.
- **Architect Recommendation:** **Option A**. Keep NIM_AGENT ultra-lean and zero-overhead. If semantic retrieval proves necessary in user testing, it can be added as an optional download in Milestone M4.

---

### Question 5: Memory Graph Visualization Technology

- **Context:** The side panel requires an interactive Memory Graph tab where users can inspect relationships between entities (`User` $\to$ `Prefers` $\to$ `Tables`, `User` $\to$ `WorksOn` $\to$ `GitHub`).
- **Options:**
  - **Option A (Custom Declarative React SVG Force Layout — Recommended):** Pure React SVG rendering with a lightweight velocity-Verlet physics solver in ~250 lines of code. Total bundle footprint: **$< 10$ KB**.
  - **Option B (Third-Party Canvas/WebGL Library):** Bundle an established visualization library such as `cytoscape.js` (160 KB) or `vis-network` (240 KB).
  - **Option C (No Graph View — Nested Tree & Table Only):** Forego the node-link graph entirely. Provide a clean hierarchical list and relational tables. Footprint: **0 KB**.
- **Trade-Offs:**
  - Option A provides a stunning, fluid node-link visual experience in the side panel while maintaining NIM_AGENT's lightweight bundle discipline.
  - Option B adds significant third-party bloat and introduces Canvas DPI scaling complexities inside Chrome side panels.
  - Option C is simplest to implement, but lacks the visual product impact and discoverability of a true memory graph.
- **Architect Recommendation:** **Option A (Custom Lightweight SVG)**.

---

### Question 6: Proactive Suggestions Presentation Surface

- **Context:** When the engine detects an automatable pattern (e.g. user visits Jira and repeatedly exports sprint tickets), how should the suggestion be surfaced?
- **Options:**
  - **Option A (Side Panel Non-Modal Card Only):** Suggestions only appear as cards inside the extension side panel. If the side panel is closed, an unread badge icon appears on the extension toolbar icon.
  - **Option B (Dual Surface: Side Panel + Transient Floating Page Pill — Recommended):** Display a small, non-intrusive floating pill at the top-right of the webpage using the existing `page-effects.ts` overlay infrastructure (with a 8-second auto-dismiss timer and an explicit "Don't show again" button), alongside a persistent card in the side panel.
  - **Option C (Chrome Desktop Notification):** Fire a native OS/browser notification via `chrome.notifications.create()`.
- **Trade-Offs:**
  - Option A is completely non-intrusive, but has low engagement if the user keeps the side panel closed during browsing.
  - Option B provides timely, contextual awareness right on the webpage where the action is relevant, reusing existing DOM overlay code.
  - Option C feels like spam/adware and interrupts the user outside the browser window.
- **Architect Recommendation:** **Option B (Side Panel + Subtle In-Page Floating Pill)**. Pill auto-fades after 8 seconds and strictly adheres to quiet hours and rate limits.

---

### Question 7: Graduated Autonomy Promotion Velocity & Gate

- **Context:** When an action class within a domain scope (e.g. `FORM_FILL` on `github.com`) has been repeatedly approved by the user, how fast should it earn promotion from L2 (Ask-Then-Do) to L3 (Do-and-Notify)?
- **Options:**
  - **Option A (Conservative Multi-Day Threshold — Recommended):** Requires **10 consecutive approvals**, **zero undos or stops**, spanning at least **3 distinct calendar days**. Promotion generates a user confirmation prompt in Settings/Chat.
  - **Option B (Fast Single-Session Threshold):** Requires **3 consecutive approvals** in the same session. Promotion occurs automatically with an undo notice.
  - **Option C (Strictly Manual Promotion):** Autonomy is never suggested or promoted automatically. Users must navigate to Settings > Autonomy Matrix and manually flip checkboxes.
- **Trade-Offs:**
  - Option A ensures habituated, trusted behavior over time. Spanning 3 days prevents temporary repetitive tasks from permanently loosening security boundaries.
  - Option B is convenient, but risky: a single repetitive workflow could silently grant autonomy that bites the user the following week.
  - Option C is secure, but most users will never discover or configure the matrix, leaving the feature unused.
- **Architect Recommendation:** **Option A (Conservative 10-approval, 3-day threshold with explicit user prompt)**.

---

### Question 8: Legacy Rolling Memory Deprecation in `session-memory.ts`

- **Context:** `src/lib/agent/session-memory.ts:134-142` currently summarizes prior turns and concatenates the summary directly into the `role: 'system'` message. In Phase 3 M0 Audit, this was flagged as **VULN-01 (Critical Memory Injection Flaw)** because attacker webpage content summarization escalates into the Level-0 system prompt.
- **Options:**
  - **Option A (Immediate Deprecation & XML Migration in M1 — Recommended):** Immediately alter `session-memory.ts` in M1 to format transcript summaries inside `<stored_user_context>` XML tags within the user turn, eliminating the system prompt injection vector on Day 1.
  - **Option B (Dual Coexistence until M3):** Leave `session-memory.ts` intact until the full Memory UI (M3) is built, then delete it.
  - **Option C (Disable Rolling Memory Entirely):** Turn off `session-memory.ts` and rely solely on the two-tier turn store (`session-store.ts`) until Phase 3 is completed.
- **Trade-Offs:**
  - Option A eliminates NIM_AGENT's single most dangerous persistent vulnerability immediately without breaking multi-turn conversational context.
  - Option B leaves a known Level-0 system injection vulnerability live in the codebase during M1 and M2 development.
  - Option C degrades multi-turn conversational recall across long sessions while M1 is in progress.
- **Architect Recommendation:** **Option A**. Patching the injection sink into `<stored_user_context>` is a clean 10-line architectural fix that secures the system immediately.
