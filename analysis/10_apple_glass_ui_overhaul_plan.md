# NIM Agent — Apple Liquid Glass UI, Fluid Motion & On-Site Widget Overhaul Plan

> **Status:** PLAN ONLY — **NO UI source files have been modified.**  
> **Backup Verified:** `backups/ui-pre-overhaul-2026-12-20/` (`26` files, `342,060` bytes)  
> **Design Basis:** Apple *Designing Fluid Interfaces* (WWDC 2018), *Details of UI Typography* (WWDC 2020), *Principles of Great Design* (WWDC 2026), applied via the `apple-design` skill.  
> **Target:** Chrome Side Panel (`~360–440 px` wide), Options / First-Run pages, and On-Site Floating Corner Widgets (`#nim-ambient-pill`, Ghost Cursor, Element Highlights).

---

## 1. Verified Backup & Instant Rollback

Before any future UI code is changed, the entire current UI, styling, config, and overlay layer is backed up verbatim:

- **Backup Directory:** `C:\Users\maham\Desktop\NIM_AGENT-1.1.0\backups\ui-pre-overhaul-2026-12-20\`
- **Manifest:** `backups/ui-pre-overhaul-2026-12-20/BACKUP_MANIFEST.txt`
- **Included (26 files, 342,060 bytes):**
  - `package.json`, `postcss.config.js`, `tailwind.config.ts`, `wxt.config.ts`
  - `src/style.css`
  - `src/entrypoints/sidepanel/` (all 14 files: `App.tsx`, `index.html`, `main.tsx`, all 10 panels + `MarkdownMessage.test.ts`)
  - `src/entrypoints/options/` (`FirstRunDisclosure.tsx`, `index.html`, `main.tsx`)
  - `src/lib/overlay/` (`mount.ts`, `overlay.css`)
  - `src/lib/agent/page-effects.ts`

### Instant Rollback Command (PowerShell)
```powershell
$b = "backups\ui-pre-overhaul-2026-12-20"
Copy-Item -Recurse -Force "$b\src\entrypoints\sidepanel\*" "src\entrypoints\sidepanel\"
Copy-Item -Recurse -Force "$b\src\entrypoints\options\*" "src\entrypoints\options\"
Copy-Item -Recurse -Force "$b\src\lib\overlay\*" "src\lib\overlay\"
Copy-Item -Force "$b\src\lib\agent\page-effects.ts" "src\lib\agent\page-effects.ts"
Copy-Item -Force "$b\src\style.css" "src\style.css"
Copy-Item -Force "$b\tailwind.config.ts" "tailwind.config.ts"
npm run build
```

> **Rule for execution:** Each overhaul phase (U1–U6) should be committed separately on a dedicated UI branch (e.g., `ui/liquid-glass`) so any single phase can be reverted cleanly with zero loss of logic or security fixes.

---

## 2. Apple Liquid Glass Design System (Tokens & Materials)

### Core Principles (Dark-Mode Native, Calm, Tactile)
1. **Material Hierarchy (never stack light glass on light glass):**
   - **Layer 0 — Atmospheric Canvas:** Deep midnight mesh (`#060911` base with subtle, static, ultra-low-opacity radial tints of emerald `#10b981` at `7%` and sky `#38bdf8` at `6%` — NO moving full-viewport animation).
   - **Layer 1 — Structural Glass (Header, Bottom Dock, Sidebars):** `rgba(12, 18, 30, 0.72)` + `backdrop-filter: blur(22px) saturate(180%)` + specular top hairline `inset 0 1px 0 rgba(255, 255, 255, 0.10)`.
   - **Layer 2 — Interactive Glass Surfaces (Cards, Composer, Modals):** `rgba(22, 31, 48, 0.62)` + `backdrop-filter: blur(14px) saturate(160%)` + subtle 1px border `rgba(255, 255, 255, 0.08)`.
   - **Layer 3 — Raised Controls / Active Pills:** Solid/vibrant accent fills or opaque dark pills (`rgba(255, 255, 255, 0.10)` resting, `rgba(255, 255, 255, 0.16)` hover) so text contrast always stays **>= 4.5:1**.
   - **High-Risk Alerts (HITL Payment / Destructive Confirm):** Dimmed scrim (`rgba(2, 6, 14, 0.55)`) + higher-opacity frosted amber/red rim (`rgba(245, 158, 11, 0.45)` / `rgba(239, 68, 68, 0.50)`) so security warnings *cannot* blend into busy backgrounds.
2. **Scroll Edge Masks (no harsh 1px dividers):**
   - Replace opaque `border-b border-slate-800` strips with soft gradient blur fades where scrolling chat/lists slide underneath floating header/dock chrome.
3. **Typography (WWDC 2020 optical sizing & tracking):**
   - System stack: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif` (zero external font download latency!).
   - Headings / titles: `letter-spacing: -0.02em`, `line-height: 1.15`, weight `600`.
   - Body copy: `0.8125rem` (`13px`), `line-height: 1.48`, tracking `0`.
   - Small badges/labels: `0.6875rem` (`11px`), tracking `+0.02em`, weight `500–600`.
   - Numbers (tokens, cost `~$`, step counters, elapsed timer): `font-variant-numeric: tabular-nums` so digits never jitter horizontally while updating.
4. **Accessibility & System Preferences (Mandatory):**
   - `@media (prefers-reduced-motion: reduce)` → replace springs/slides/scale with `140–180ms` opacity cross-fades; disable elastic overshoot and pulse loops.
   - `@media (prefers-reduced-transparency: reduce)` → raise panel opacity to `0.97` solid dark surface, `backdrop-filter: none`.
   - `@media (prefers-contrast: more)` → near-solid `#090d16` surfaces with crisp `1px solid rgba(255,255,255,0.28)` borders.
5. **Performance Budget:**
   - Max **2–3 active `backdrop-filter` surfaces** simultaneously visible in the side panel viewport.
   - Animate **only compositor-friendly properties**: `transform`, `opacity`, `clip-path` (zero `transition: all`, zero animating `width`/`height`/`top`/`left`/`box-shadow` continuously).

---

## 3. Fluid Motion & Spring Architecture

Instead of heavy runtime libraries, build a **~90-line zero-dependency spring helper (`src/lib/ui/spring.ts`)** usable identically in **both** the React side panel AND the Shadow-DOM on-site widget (`page-effects.ts` injected into webpages with zero bundle bloat!):

| Interaction | Spring / Curve | Damping Ratio | Response / Duration | Notes |
|---|---|---|---|---|
| Button press (`:active`) | Instant feedback | — | `90ms ease-out` | `scale(0.97)` on pointer-down (never wait for release) |
| Tab dock indicator slide | Critically damped spring | `1.0` | `0.30s` | Shared pill slides smoothly underneath active icon |
| Floating panel / card enter | Critically damped ("materialize") | `1.0` | `0.32s` | `scale(0.96) translateY(6px)` + `opacity: 0 → 1` |
| Slash `/` & `@` Context popover | Origin-anchored spring | `1.0` | `0.24s` | `transform-origin: bottom left` (anchored to composer) |
| Corner widget drag release | Momentum projection + spring | `0.8` (flick only) | `0.38s` | Uses Apple's `v/1000 * d/(1-d)` (`d = 0.99`) to pick target corner, carries exact release velocity |
| Corner widget expand/collapse | Critically damped | `1.0` | `0.32s` | Morphs capsule smoothly, interruptible mid-flight |
| Edge over-drag | Rubber-band formula | `c = 0.55` | 1:1 live | Progressive resistance beyond viewport margin |
| Exit animations | Symmetric reverse path | `1.0` | `0.18–0.22s` | Whatever slides in from bottom exits downward |

**Interruptibility rule:** Every animation starts from the element’s *current live computed transform*, never from the logical target, and never locks out clicks or drags mid-transition.

---

## 4. Complete File-by-File Inventory: What to CHANGE vs. What to KEEP

| File / Surface | Action | What CHANGES | What STAYS INTACT |
|---|---|---|---|
| `src/style.css` | **CHANGE** | Add Liquid Glass CSS variables (`--glass-*`), atmospheric canvas background, scrollbar thinning (auto-fade translucent pill), specular utility classes, `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast` media rules | Tailwind directives (`@tailwind base/components/utilities`) |
| `tailwind.config.ts` | **CHANGE** | Extend tokens: `glass`, `surface`, `rim`, `brand` Emerald + Accent Sky/Indigo harmony, crisp border radii (`14px` card, `18px` sheet, `999px` capsule), tabular-nums utility, spring-tuned keyframes | Existing `brand-*` color scale (backward-compatible) |
| `src/lib/ui/spring.ts` *(new)* | **ADD** | Tiny zero-dependency damped spring, velocity tracker, Apple momentum projection (`project()`), and `rubberband()` math | Pure TS, unit-tested in Vitest |
| `src/lib/ui/GlassPrimitives.tsx` *(new)* | **ADD** | Shared `<GlassCard>`, `<GlassButton>`, `<GlassPill>`, `<GlassDock>`, `<GlassSheet>`, `<GlassSection>` primitives | Zero business logic inside primitives |
| `src/entrypoints/sidepanel/App.tsx` | **CHANGE** | Replace cramped 48px opaque header + 9 icon-only top-right buttons with: **(1)** clean floating translucent top header (logo + active status dot + compact `DevTools Active` glass badge + incognito indicator), **(2)** **floating bottom Glass Dock** (primary 5 tabs visible + sleek `More` popover sheet for secondary 4 tabs — OR horizontal scrollable segmented dock with sliding spring indicator), **(3)** subtle view cross-fade on tab change | All 9 tab states, port heartbeat, `CONTEXT_MENU_TASK`, `PLAY_ALERT_SOUND` preset, `ESC` kill-switch, `HITL_RESPONSE` plumbing, `button[title="Tasks & Macros"]` selector! |
| `src/entrypoints/sidepanel/components/ChatPanel.tsx` | **CHANGE** | Glass atmospheric message bubbles (user = crisp emerald-tinted pill; agent = frosted subtle card with specular top rim); smooth staggered `AgentStepCard` timeline with crisp tool icons; **Apple-style floating Glass Composer** with origin-anchored `/` & `@` popovers; sleek **Voice Capsule** waveform bar; **elevated dimmed-rim HITL Security Cards** | All logic (custom cards, slash/mentions, continuous VAD voice, sensitive notice, `textarea` selector, exact HITL text strings, `input[type="checkbox"][class*="border-red"]`, `button:has-text("Approve & Execute")`) |
| `src/entrypoints/sidepanel/components/MarkdownMessage.tsx` | **CHANGE** | Refined optical typography, frosted code blocks with copy feedback micro-spring, glass table styling | XSS sanitization & markdown parsing logic + `MarkdownMessage.test.ts` |
| `src/entrypoints/sidepanel/components/TracePanel.tsx` | **CHANGE** | Connected vertical timeline spine with glass step cards, live duration pills, specular Save Macro sheet | Trace export / Playwright generator / Save Macro MEM-04 review logic |
| `src/entrypoints/sidepanel/components/WorkspacePanel.tsx` | **CHANGE** | Glass split header, macOS Finder-like file list pills, frosted spreadsheet Grid (`Grid`/`Raw` toggle) with sticky translucent `<thead>` and subtle hover rows | All VFS operations, ZIP/JSON export, `table-parser.ts` sorting/filtering |
| `src/entrypoints/sidepanel/components/CodingSpacePanel.tsx` | **CHANGE** | Frosted editor chrome, crisp monospace toolbar pills, subtle sandbox console card | Sandboxed iframe execution & fetch blocking |
| `src/entrypoints/sidepanel/components/TaskPanel.tsx` | **CHANGE** | Glass **Record Workflow** live-status capsule (pulsing ruby dot + live step chip), sleek MEM-04 Domain Review glass sheet, refined Macro/Recent Task cards | `saveMacro`, `executeMacro`, `allowedDomains`, incognito block, `button:has-text("Replay")`, `window.prompt` contract (keep until Flow 4 E2E is updated in tandem!) |
| `src/entrypoints/sidepanel/components/WatchPanel.tsx` | **CHANGE** | Glass Sentinel watch cards, visual `Sound ON` / `Muted` pill badges, smooth create/edit sheet | All watch scheduling, `soundOnMatch`, polling, edit/delete logic |
| `src/entrypoints/sidepanel/components/ResearchPanel.tsx` | **CHANGE** | Glass multi-source cards, clean progress ring indicator, editorial typography for compiled reports | Deep research swarm engine & Workspace file linking |
| `src/entrypoints/sidepanel/components/SecurityLog.tsx` | **CHANGE** | Clear severity-tinted glass rows (info/warn/block), crisp monospace domain/action badges | Security event reading & clearing logic |
| `src/entrypoints/sidepanel/components/SettingsPanel.tsx` | **CHANGE** | macOS **System Settings** grouped inset glass sections, clean segmented controls (`Sentinel Alert Sound`, `DevTools Max Tier`), tactile spring toggle switches, floating sticky glass `Save Configuration` bar | All storage keys, API key save/test, model discovery, CostGuard, passive extraction default OFF, Clear Graph button |
| `src/entrypoints/options/FirstRunDisclosure.tsx` & `main.tsx` | **CHANGE** | Centered Liquid Glass sheet on atmospheric dark backdrop, crisp privacy bullet cards, mic-grant permission card | Honest privacy wording (unencrypted local storage, cloud LLM transmission) |
| `src/lib/overlay/mount.ts` & `overlay.css` | **CHANGE** | Upgrade highlight box & toast to **Liquid Glass** (specular inner rim, subtle glow, smooth materialize-in/out, crisp pill badge), expose shared closed Shadow DOM mounting helper for the corner capsule | Closed Shadow DOM isolation (`mode: 'closed'`), `z-index: 2147483647`, `document.documentElement` attachment |
| `src/lib/agent/page-effects.ts` | **MAJOR CHANGE** | Redesign **#nim-ambient-pill** (left-corner Dynamic Island telemetry capsule), **Ghost Cursor**, **Scroll Indicator**, **Scan Beam**, and **Click Ripple** (detailed in §5 below!) | Exported function signatures (`fxUpdatePill`, `fxRemovePill`, `fxClick`, `fxType`, `fxScroll`, `fxScan`, `fxNavigate`, `fxFlash`, `fxGhostCursor`), `#nim-ambient-pill` host ID (for `ESC` kill-switch!), `AGENT_STOP` message, `textContent` XSS-safe escaping |

---

## 5. On-Site Left-Corner Widget Redesign ("Dynamic Island Telemetry Capsule")

### Current Weaknesses in `src/lib/agent/page-effects.ts`
- `#nim-ambient-pill` is injected directly into `document.body` (vulnerable to host-page CSS resets like `button { all: unset }`, font overrides, or `transform` stacking contexts).
- Uses `transition: all 0.3s` (non-compositor jank).
- Fixed non-draggable at `bottom: 24px; left: 24px` (can overlap site cookie banners, chat widgets, or sidebar controls).
- Shows only a single static dot + `"Step N: tool"` with no progress ring, no elapsed timer, no step history peek, and no collapse/minimize state.

### Upgraded Design (Apple Dynamic Island + Liquid Glass)

```
┌──────────────────────────────────────────────────────────┐
│  ╭─╮                                         ┌───┐ ┌───┐ │
│  │◌│  NIM · Step 3    Clicking "Search"      │ ▾ │ │ ■ │ │
│  ╰─╯  00:08           example.com            └───┘ └───┘ │
└──────────────────────────────────────────────────────────┘
   ↑ live SVG ring      ↑ 2-line tabular       ↑ peek  ↑ Stop
     (emerald/sky/        tool + reasoning       steps   (instant
      amber/red)          (textContent safe)             :active)
```

**Expanded Peek Drawer (on click / hover toggle `▾`, morphs smoothly via spring):**
```
┌──────────────────────────────────────────────────────────┐
│  ╭─╮  NIM Agent Running · 00:12              ┌───┐ ┌───┐ │
│  │◌│  Step 4/max · reading page content      │ ▴ │ │ ■ │ │
│  ╰─╯  ──────────────────────────────────     └───┘ └───┘ │
│       ✓ 1. navigate_to  example.com        1.2s          │
│       ✓ 2. scroll_page  down               0.4s          │
│       ✓ 3. click_element "Pricing"         0.9s          │
│       ● 4. read_page    extracting table   live          │
│                                                          │
│       Press ESC or ■ to stop · Drag to snap corner       │
└──────────────────────────────────────────────────────────┘
```

**Key Engineering Guarantees:**
1. **Closed Shadow DOM Isolation:** Outer host `<div id="nim-ambient-pill">` stays in `document.documentElement` (so `content.ts`'s `document.getElementById('nim-ambient-pill')` ESC check keeps working 100% unchanged!), while all visual DOM + CSS lives inside `attachShadow({ mode: 'closed' })` — **completely immune to host-page CSS leakage & JS tampering**.
2. **State-Driven Color & Material Signifiers:**
   - `running`: Sky/Emerald subtle rim glow + slow rotating SVG progress arc (disabled under `prefers-reduced-motion`).
   - `hitl_waiting`: Pulsing warm **Amber** rim + `"Action needs approval in Side Panel"`.
   - `done`: Soft **Emerald** checkmark morph → rests briefly (`1.4s`) → symmetric fade-scale exit.
   - `error`: **Rose** rim + clear truncated reason.
3. **1:1 Draggable & Corner-Snapping (Apple Fluid Physics):**
   - Pointer Events + `setPointerCapture` respecting exact grab offset.
   - Soft rubber-band resistance past viewport edges (`20px` safe margin).
   - Release velocity projection snaps smoothly to the **nearest of 4 corners** (default **bottom-left** `bottom: 20px; left: 20px`, plus top-left, bottom-right, top-right).
   - Minimize chip (`NIM ● 4`) for users who want ultra-compact corner presence while watching the page.
4. **Upgraded Ghost Cursor & Highlights:**
   - Crisp translucent frosted intent pill next to the SVG cursor arrow (specular 1px highlight, emerald glow halo, zero `transition: all`).
   - Element bounding highlight inside `src/lib/overlay/mount.ts` gets rounded corners matching modern cards (`8px`), subtle corner ticks, and smooth `transform`/`opacity` arrival.
5. **Strict Safety:**
   - Zero `innerHTML` with dynamic data (`textContent` everywhere).
   - `pointer-events: none` on the host wrapper; `pointer-events: auto` strictly on the interactive capsule.
   - Preserves `id="nim-pill-stop-btn"` & sends `{ type: 'AGENT_STOP', taskId }`.
   - Adds `prefers-reduced-motion` and `prefers-reduced-transparency` styles inside the shadow stylesheet.

---

## 6. Side Panel Shell Wireframe (`App.tsx`)

```
┌────────────────────────────────────────┐
│ [◉] NIM Agent           [DevTools ⏻]  │ ← Floating Glass Header
│     Any Model · Your Data   [Incognito]│   (blur 22px, specular bottom fade)
├────────────────────────────────────────┤
│                                        │
│   Scrollable Active View Content       │ ← Content scrolls cleanly
│   (Atmospheric dark canvas behind      │   UNDER header & bottom dock
│    translucent glass cards)            │
│                                        │
│ ┌────────────────────────────────────┐ │
│ │  Floating Glass Composer (Chat)    │ │ ← Origin-anchored / and @ popovers
│ │  [🎙] [Ask or /cmd @ctx]    [Send] │ │
│ └────────────────────────────────────┘ │
├────────────────────────────────────────┤
│  ╭──────────────────────────────────╮  │
│  │  [Chat] [Trace] [Files] [Tasks]  │  │ ← Floating Glass Dock
│  │  [Code] [Watch] [••• More]       │  │   (sliding spring pill indicator,
│  ╰──────────────────────────────────╯  │    More sheet: Research/Security/Set)
└────────────────────────────────────────┘
```
*Note: Preserves `title="Tasks & Macros"` on the Tasks tab button (and keeps Settings/Security/Research 1 click away via the origin-anchored glass `More` menu — OR keeps all 9 buttons evenly sized with clean tooltips if preferred for single-click speed).*

---

## 7. Mandatory Integrity & E2E Preservation Contract

Every single UI phase MUST pass these automated checks before moving to the next phase:

- [ ] `e2e/security/sensitive-ui-e2e.spec.ts` selectors preserved verbatim:
  - `textarea` (primary Chat composer)
  - `text=Action Confirmation Required:`
  - `text=•••• •••• •••• 5678`, `text=[card_number]`, `text=You typed this value in your request`
  - `input[type="checkbox"][class*="border-red"]` (secondary verification checkbox)
  - `button:has-text("Approve & Execute")`
  - `text=Payment/Data Submission Confirmation`
  - `button[title="Tasks & Macros"]` and `button:has-text("Replay")`
  - `window.prompt` flow on sensitive macro replay (until Flow 4 E2E is updated intentionally)
- [ ] `content.ts` `ESC` kill-switch continues detecting `document.getElementById('nim-ambient-pill')`.
- [ ] Incognito banner remains unmistakable when browsing incognito.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run build`, and `npm run test:e2e` ALL exit `0`.

---

## 8. Phased Implementation Roadmap (Recommended Order)

| Phase | Scope | Key Files | Risk | Exit Criteria |
|---|---|---|---|---|
| **U1** | **Design Tokens, Motion Helper & Glass Primitives** | `src/style.css`, `tailwind.config.ts`, `src/lib/ui/spring.ts` (+ tests), `src/lib/ui/GlassPrimitives.tsx` | Low | Zero visual break; spring unit tests pass; `prefers-reduced-*` tokens live |
| **U2** | **Side Panel Shell & Floating Glass Dock** | `src/entrypoints/sidepanel/App.tsx` | Low | All 9 tabs reachable, `title="Tasks & Macros"` preserved, sliding spring indicator smooth at 60fps |
| **U3** | **ChatPanel, Voice Bar, Popovers & Elevated HITL Cards** | `ChatPanel.tsx`, `MarkdownMessage.tsx` | Medium | E2E Flows 1–3 (`sensitive-ui-e2e.spec.ts`) green; `/` & `@` popovers origin-anchored; glass contrast >= 4.5:1 |
| **U4** | **On-Site Left-Corner Dynamic Island Widget & Overlays** | `src/lib/overlay/mount.ts`, `overlay.css`, `src/lib/agent/page-effects.ts` | Medium | Closed Shadow DOM isolation verified on hostile CSS page; 1:1 drag + corner snap + ESC kill-switch + Stop button verified |
| **U5** | **Remaining Panels (Settings, Workspace, Trace, Tasks, Code, Watch, Research, Security, Options)** | Remaining 8 panels + `FirstRunDisclosure.tsx` | Low–Med | All buttons, tables, recorder, sound tester, and Flow 4 E2E macro replay pass |
| **U6** | **Visual QA, Reduced-Motion & Performance Audit** | Playwright screenshots (`sidepanel` + `corner widget` + `HITL`), slow-mo motion review | Low | Verify `<= 3` simultaneous `backdrop-filter` layers, zero layout shift, clean dark contrast, full E2E pass |

---

## 9. Open Decisions Before Starting Phase U1
1. **Navigation layout:** Do you prefer the **5+More Floating Bottom Glass Dock** (roomier icons + optional labels) or **all 9 icons in one sleek scrollable Glass Dock** (zero extra click for Settings/Research)?
2. **Corner widget default state:** Start in the **Expanded Step Capsule** (`bottom-left`) showing live tool + reasoning + timer, or the ultra-minimal **Compact Pill** (`NIM ● 3`) that expands on hover/click?
3. **Accent palette:** Keep **Emerald (`#22c55e`) + Midnight Slate + Sky/Indigo status accents** (NIM brand identity), or shift primary accent to **Apple Ice Blue / Electric Cyan**?
