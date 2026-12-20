# Phase 3 M0: Memory, Personalization & Graduated Autonomy — Strategic Plan

**Date:** 2026-11-02  
**Audited Branch:** `phase2-batch-a`  
**Audited Commit:** `b6405ba` (`test(SEC-04): harmonize devtools undo test with sanitized style undo return string`)  
**Target Milestone:** Phase 3 M0 (Audit + Architectural Design)  
**Execution Mode:** STRICTLY READ-ONLY (No source code, manifest, or test alterations)  

---

## 1. Executive Status & Batch B Dependency Analysis

### Audited Repository State
- **Current Branch:** `phase2-batch-a`
- **Head Commit:** `b6405ba`
- **Batch A / A.1 Status:** Fully verified (0 TypeScript errors, 373 Vitest tests passing, 0 ESLint errors, real-browser Playwright sandbox leak tests passed with 0 leaks across 31 vectors).
- **Batch B Status:** **NOT MERGED.** The main branch is at `eccd339`. There are no offscreen document keepalive workers, no automated interrupted-task recovery engines, no tab-lock mutexes, and no CDP payload-hash bindings present in the codebase.

### Phase 3 Design Components Dependent on Batch B
1. **M6: Background / Scheduled Autonomous Runs:**  
   *Dependency:* Chromium MV3 service workers terminate after 30 seconds of CPU inactivity. Scheduled watch triggers and long-running autonomous research swarms cannot survive in the background without an offscreen document keepalive channel.
2. **Tab-Lock Mutex for Parallel Workers & Specialists:**  
   *Dependency:* Unsupervised background autonomy delegating across multiple tabs requires mutual exclusion locks on mutating CDP sessions to prevent race conditions.
3. **Automated Interrupted-Task Recovery:**  
   *Dependency:* Currently, `background.ts` merely marks interrupted checkpoints as `'paused'`. Autonomous resumption requires the state machine and keepalive harness designed in Batch B.
4. **CDP Payload-Hash Binding for Autonomous Writes:**  
   *Dependency:* Graduated autonomy granting L2/L3 permissions to DevTools mutations requires cryptographic TOCTOU hash binding so the payload executed in Chrome DevTools Protocol cannot mutate between decision and execution.

---

## 2. Phase 3 M0 Roadmap & Document Deliverables

This milestone establishes the security and architectural foundations for memory, personalization, proactive suggestions, and graduated autonomy before any code is modified.

```mermaid
flowchart TD
    Plan["05_phase3_m0_plan.md\n(Strategic Plan & Batch B Analysis)"]
    Audit["06_memory_audit.md\n(Current State & Poisoning Hunt)"]
    Design["07_memory_design.md\n(Unified Architecture & Threat Model)"]
    Questions["08_open_questions.md\n(8 Strategic Architecture Decisions)"]

    Plan --> Audit
    Audit --> Design
    Design --> Questions
```

### Deliverable Outline:
1. **/analysis/05_phase3_m0_plan.md:** This document — high-level roadmap, methodology, Batch B status, and architectural scope.
2. **/analysis/06_memory_audit.md:** Comprehensive audit of every existing storage, recall, and memory subsystem in the codebase, detailing:
   - Data stored, storage engine, writer identity, write triggers, prompt injection path, size limits, user controls, incognito behavior, and cloud transmission.
   - Comprehensive inventory of concrete memory-poisoning vectors with code citations, attack scenarios, and severity rankings.
3. **/analysis/07_memory_design.md:** Full architectural design covering:
   - Threat model summary table (threat, entry point, mitigation, residual risk).
   - Strict bi-temporal typed memory data model (Preference, UserFact, Episode, Procedure, Entity, Edge) with immutable provenance.
   - Dual-process write path (deterministic fast path vs. CostGuard-metered idle slow path).
   - Anti-poisoning defense gates: code-level validation, Level-2 XML quarantine injection, write/read scanners, PII redaction, blast-radius caps, and incognito exclusion.
   - Cheap-first retrieval pipeline (zero LLM calls, deterministic ranking).
   - Memory UI wireframes (side panel Memory tab: list, lightweight SVG graph, timeline).
   - Preference learning loop with explicit feedback weighting and first-run consent.
   - Non-intrusive proactive suggestions engine with rate limiting and quiet hours.
   - Graduated autonomy ladder (L0–L4) with hard code-level ceilings for irreversible actions.
   - Privacy and honesty model aligning with zero-telemetry and unencrypted local storage reality.
   - Comprehensive Vitest and Playwright test plans.
   - Phased implementation roadmap (M1 to M6).
4. **/analysis/08_open_questions.md:** Exactly 8 critical architectural trade-off decisions for the product owner with recommendations.

---

## 3. Strict Operating Rules
- **READ-ONLY Scope:** No changes to `src/`, `package.json`, `wxt.config.ts`, or any code files.
- **Strict Evidence Standards:** Every finding, mechanism, and line number must be verified against actual code on `phase2-batch-a`. Unverified claims will be marked as "unverified".
- **Zero Hallucination:** Code reality supersedes documentation or historical changelogs.
