/**
 * page-effects.ts
 *
 * Injects visual overlay animations into the active browser tab when the agent
 * performs actions — click ripples, type indicators, scroll arrows, scan sweeps,
 * and camera flashes. All effects use position:fixed overlays with pointer-events:none
 * so they never break page layout or block user interaction.
 *
 * Each effect auto-removes itself after its animation completes.
 */

// ── Shared CSS injected once per tab ─────────────────────────────────────────

const EFFECT_CSS = `
  @keyframes nim-ripple {
    0%   { transform: scale(0);   opacity: 0.9; }
    100% { transform: scale(4);   opacity: 0; }
  }
  @keyframes nim-cursor-pop {
    0%   { transform: scale(1.0); opacity: 1; }
    40%  { transform: scale(1.4); opacity: 1; }
    100% { transform: scale(1.0); opacity: 0; }
  }
  @keyframes nim-type-pulse {
    0%,100% { box-shadow: 0 0 0 2px rgba(34,197,94,0.9); }
    50%      { box-shadow: 0 0 0 5px rgba(34,197,94,0.3); }
  }
  @keyframes nim-scan {
    0%   { top: 0;    opacity: 0.18; }
    50%  { opacity: 0.28; }
    100% { top: 100%; opacity: 0; }
  }
  @keyframes nim-scroll-arrow {
    0%   { opacity: 0; transform: translateY(0); }
    30%  { opacity: 1; }
    100% { opacity: 0; transform: translateY(28px); }
  }
  @keyframes nim-flash {
    0%   { opacity: 0.7; }
    100% { opacity: 0; }
  }
  @keyframes nim-nav-bar {
    0%   { width: 0%;   opacity: 1; }
    80%  { width: 85%;  opacity: 1; }
    100% { width: 100%; opacity: 0; }
  }
  @keyframes nim-highlight-fade {
    0%   { outline-color: rgba(34,197,94,0.9); background: rgba(34,197,94,0.12); }
    100% { outline-color: rgba(34,197,94,0);   background: rgba(34,197,94,0); }
  }
  .nim-fx-host {
    position: fixed; inset: 0; pointer-events: none;
    z-index: 2147483647; overflow: hidden;
  }
`;

function _ensureStyles(doc: Document) {
  if (doc.getElementById('nim-fx-styles')) return;
  const s = doc.createElement('style');
  s.id = 'nim-fx-styles';
  s.textContent = EFFECT_CSS;
  doc.head.appendChild(s);
}

// ── Effect: Click ripple + cursor dot ────────────────────────────────────────

export async function fxClick(tabId: number, selector: string): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (sel: string) => {
        const doc = document;
        const numMatch = sel.trim().match(/^\[?(\d+)\]?$/) || sel.trim().match(/^id:(\d+)$/);
        let el: HTMLElement | null = null;
        if (numMatch) {
          el = doc.querySelector(`[data-nim-id="${numMatch[1]}"]`);
        }
        if (!el) {
          try { el = doc.querySelector(sel) as HTMLElement | null; } catch { /* ignore invalid selector */ }
        }
        if (!el) {
          const all = Array.from(doc.querySelectorAll('button,a,input,select,textarea,[role="button"]'));
          const lower = sel.toLowerCase();
          el = (all.find(e => (e.textContent ?? '').toLowerCase().includes(lower)) as HTMLElement | null) ?? null;
        }

      const host = (() => {
        const s = doc.getElementById('nim-fx-styles');
        if (!s) {
          const style = doc.createElement('style');
          style.id = 'nim-fx-styles';
          style.textContent = `
            @keyframes nim-ripple { 0%{transform:scale(0);opacity:.9} 100%{transform:scale(4);opacity:0} }
            @keyframes nim-cursor-pop { 0%{transform:scale(1);opacity:1} 40%{transform:scale(1.4);opacity:1} 100%{transform:scale(1);opacity:0} }
            .nim-fx-host{position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden}
          `;
          doc.head.appendChild(style);
        }
        let h = doc.getElementById('nim-fx-host') as HTMLDivElement | null;
        if (!h) { h = doc.createElement('div'); h.id = 'nim-fx-host'; h.className = 'nim-fx-host'; doc.body.appendChild(h); }
        return h;
      })();

      // Position from element or center fallback
      let cx = window.innerWidth / 2, cy = window.innerHeight / 2;
      if (el) {
        const r = el.getBoundingClientRect();
        cx = r.left + r.width / 2;
        cy = r.top + r.height / 2;

        // Highlight the target element
        const prev = el.style.cssText;
        el.style.outline = '2px solid rgba(34,197,94,0.9)';
        el.style.outlineOffset = '2px';
        el.style.transition = 'outline 0.4s ease';
        setTimeout(() => { el.style.cssText = prev; }, 700);
      }

      // Cursor dot
      const cursor = doc.createElement('div');
      cursor.style.cssText = `
        position:absolute; width:24px; height:24px; border-radius:50%;
        background:rgba(34,197,94,0.85); border:2px solid #fff;
        left:${cx - 12}px; top:${cy - 12}px;
        animation:nim-cursor-pop 0.5s ease forwards;
        box-shadow: 0 0 12px rgba(34,197,94,0.6);
      `;
      host.appendChild(cursor);

      // Ripple ring
      const ripple = doc.createElement('div');
      ripple.style.cssText = `
        position:absolute; width:40px; height:40px; border-radius:50%;
        border:2px solid rgba(34,197,94,0.7);
        left:${cx - 20}px; top:${cy - 20}px;
        animation:nim-ripple 0.6s ease-out forwards;
      `;
      host.appendChild(ripple);

      setTimeout(() => { cursor.remove(); ripple.remove(); }, 700);
      },
      args: [selector],
    });
  } catch {
    // Non-fatal overlay error
  }
}

// ── Effect: Type glow on input ───────────────────────────────────────────────

export async function fxType(tabId: number, selector: string): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (sel: string) => {
        const numMatch = sel.trim().match(/^\[?(\d+)\]?$/) || sel.trim().match(/^id:(\d+)$/);
        let el: HTMLElement | null = null;
        if (numMatch) {
          el = document.querySelector(`[data-nim-id="${numMatch[1]}"]`);
        }
        if (!el) {
          try { el = document.querySelector(sel) as HTMLElement | null; } catch { /* ignore invalid selector */ }
        }
        if (!el) {
          el = (Array.from(document.querySelectorAll('input,textarea,[contenteditable]')).find(e =>
            ((e as HTMLInputElement).placeholder || e.getAttribute('aria-label') || '')
              .toLowerCase().includes(sel.toLowerCase()),
          ) as HTMLElement | null) ?? null;
        }
        if (!el) return;

        if (!document.getElementById('nim-fx-styles')) {
          const style = document.createElement('style');
          style.id = 'nim-fx-styles';
          style.textContent = `@keyframes nim-type-pulse{0%,100%{box-shadow:0 0 0 2px rgba(34,197,94,0.9)}50%{box-shadow:0 0 0 6px rgba(34,197,94,0.25)}}`;
          document.head.appendChild(style);
        }

        const prev = el.style.cssText;
        el.style.outline = 'none';
        el.style.animation = 'nim-type-pulse 0.5s ease 3';
        el.style.transition = 'box-shadow 0.2s';
        setTimeout(() => { el.style.cssText = prev; }, 1800);
      },
      args: [selector],
    });
  } catch {
    // Non-fatal overlay error
  }
}

// ── Effect: Scroll directional arrow ─────────────────────────────────────────

export async function fxScroll(tabId: number, direction: string): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (dir: string) => {
      if (!document.getElementById('nim-fx-styles')) {
        const style = document.createElement('style');
        style.id = 'nim-fx-styles';
        style.textContent = `@keyframes nim-scroll-arrow{0%{opacity:0;transform:translateY(0)}30%{opacity:1}100%{opacity:0;transform:translateY(28px)}}`;
        document.head.appendChild(style);
      }
      let h = document.getElementById('nim-fx-host') as HTMLDivElement | null;
      if (!h) { h = document.createElement('div'); h.id = 'nim-fx-host'; h.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden'; document.body.appendChild(h); }

      const isDown = dir !== 'up';
      const arrow = document.createElement('div');
      arrow.style.cssText = `
        position:absolute; left:50%; bottom:${isDown ? '40px' : 'auto'}; top:${isDown ? 'auto' : '40px'};
        transform:translateX(-50%) ${isDown ? '' : 'rotate(180deg)'};
        font-size:28px; color:rgba(34,197,94,0.9);
        text-shadow: 0 0 10px rgba(34,197,94,0.5);
        animation:nim-scroll-arrow 0.7s ease forwards;
      `;
      arrow.textContent = '▼';
      h.appendChild(arrow);
      setTimeout(() => arrow.remove(), 800);
    },
    args: [direction],
  });
}

// ── Effect: Page scan sweep (read_page) ──────────────────────────────────────

export async function fxScan(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (!document.getElementById('nim-fx-styles')) {
        const style = document.createElement('style');
        style.id = 'nim-fx-styles';
        style.textContent = `@keyframes nim-scan{0%{top:0;opacity:.18}50%{opacity:.28}100%{top:100%;opacity:0}}`;
        document.head.appendChild(style);
      }
      let h = document.getElementById('nim-fx-host') as HTMLDivElement | null;
      if (!h) { h = document.createElement('div'); h.id = 'nim-fx-host'; h.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden'; document.body.appendChild(h); }

      const bar = document.createElement('div');
      bar.style.cssText = `
        position:absolute; left:0; right:0; top:0; height:3px;
        background:linear-gradient(90deg,transparent,rgba(52,211,153,0.85),rgba(56,189,248,0.85),transparent);
        box-shadow: 0 0 18px rgba(56,189,248,0.55);
        animation: nim-scan 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      `;
      h.appendChild(bar);
      setTimeout(() => bar.remove(), 1300);
    },
    args: [],
  });
}

// ── Effect: Navigate progress bar ────────────────────────────────────────────

export async function fxNavigate(tabId: number): Promise<void> {
  // Fire and forget — tab may navigate away, so best-effort only
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        if (!document.getElementById('nim-fx-styles')) {
          const style = document.createElement('style');
          style.id = 'nim-fx-styles';
          style.textContent = `@keyframes nim-nav-bar{0%{width:0%;opacity:1}80%{width:85%;opacity:1}100%{width:100%;opacity:0}}`;
          document.head.appendChild(style);
        }
        let h = document.getElementById('nim-fx-host') as HTMLDivElement | null;
        if (!h) { h = document.createElement('div'); h.id = 'nim-fx-host'; h.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden'; document.body.appendChild(h); }

        const bar = document.createElement('div');
        bar.style.cssText = `
          position:absolute; top:0; left:0; height:3px;
          background:linear-gradient(90deg,#10b981,#22d3ee,#818cf8);
          box-shadow:0 0 14px rgba(56,189,248,0.65);
          animation:nim-nav-bar 0.95s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        `;
        h.appendChild(bar);
        setTimeout(() => bar.remove(), 1100);
      },
      args: [],
    });
  } catch {
    // Tab may be mid-navigation, ignore
  }
}

// ── Effect: Camera flash (screenshot) ────────────────────────────────────────

export async function fxFlash(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (!document.getElementById('nim-fx-styles')) {
        const style = document.createElement('style');
        style.id = 'nim-fx-styles';
        style.textContent = `@keyframes nim-flash{0%{opacity:.7}100%{opacity:0}}`;
        document.head.appendChild(style);
      }
      let h = document.getElementById('nim-fx-host') as HTMLDivElement | null;
      if (!h) { h = document.createElement('div'); h.id = 'nim-fx-host'; h.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden'; document.body.appendChild(h); }

      const flash = document.createElement('div');
      flash.style.cssText = `
        position:absolute; inset:0;
        background:#fff;
        animation:nim-flash 0.35s ease-out forwards;
      `;
      h.appendChild(flash);
      setTimeout(() => flash.remove(), 400);
    },
    args: [],
  });
}

// ── Effect: Cinematic Ghost Cursor & Intent Badge ───────────────────────────

export async function fxGhostCursor(
  tabId: number,
  target: string,
  intentText = 'Interacting...',
): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (targetStr: string, label: string) => {
        const doc = document;
        const numMatch = targetStr.trim().match(/^\[?(\d+)\]?$/) || targetStr.trim().match(/^id:(\d+)$/);
        let el: HTMLElement | null = null;
        if (numMatch) {
          el = doc.querySelector(`[data-nim-id="${numMatch[1]}"]`);
        }
        if (!el) {
          try {
            el = doc.querySelector(targetStr);
          } catch {
            // ignore
          }
        }
        if (!el) {
          const all = Array.from(doc.querySelectorAll<HTMLElement>('button, a, input, select, textarea, [role="button"]'));
          const lower = targetStr.toLowerCase();
          el = all.find((e) => (e.textContent || '').toLowerCase().includes(lower)) || null;
        }

        const rect = el
          ? el.getBoundingClientRect()
          : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 20, height: 20 };
        const destX = Math.max(10, Math.min(window.innerWidth - 30, rect.left + rect.width / 2));
        const destY = Math.max(10, Math.min(window.innerHeight - 30, rect.top + rect.height / 2));

        let h = doc.getElementById('nim-fx-host') as HTMLDivElement | null;
        if (!h) {
          h = doc.createElement('div');
          h.id = 'nim-fx-host';
          h.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';
          doc.body.appendChild(h);
        }

        const cursorContainer = doc.createElement('div');
        cursorContainer.style.cssText = `
          position: fixed;
          left: ${destX}px;
          top: ${destY}px;
          pointer-events: none;
          z-index: 2147483647;
          display: flex;
          align-items: center;
          gap: 6px;
          transition: all 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.2);
          transform: translate(-4px, -4px);
        `;

        // Render static SVG arrow
        const svgWrapper = doc.createElement('div');
        svgWrapper.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="filter: drop-shadow(0 2px 8px rgba(34,197,94,0.6));"><path d="M4 4L11 20L14 13L21 10L4 4Z" fill="#22c55e" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>';
        if (svgWrapper.firstElementChild) cursorContainer.appendChild(svgWrapper.firstElementChild);

        // Safe Liquid Glass pill label with textContent escaping (prevents XSS)
        const labelDiv = doc.createElement('div');
        labelDiv.style.cssText = 'background: rgba(11, 17, 29, 0.80); color: #86efac; border: 1px solid rgba(74, 222, 128, 0.42); font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; font-size: 11px; font-weight: 600; letter-spacing: 0.01em; padding: 3px 10px; border-radius: 9999px; white-space: nowrap; box-shadow: 0 8px 24px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.2); backdrop-filter: blur(14px) saturate(180%); -webkit-backdrop-filter: blur(14px) saturate(180%);';
        labelDiv.textContent = label;
        cursorContainer.appendChild(labelDiv);

        h.appendChild(cursorContainer);

        const ripple = doc.createElement('div');
        ripple.style.cssText = `
          position: fixed;
          left: ${destX - 20}px;
          top: ${destY - 20}px;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          border: 2px solid rgba(34, 197, 94, 0.9);
          background: rgba(34, 197, 94, 0.2);
          animation: nim-ripple 0.6s ease-out forwards;
          pointer-events: none;
        `;
        h.appendChild(ripple);

        setTimeout(() => {
          cursorContainer.style.opacity = '0';
          cursorContainer.style.transform = 'translate(-4px, -12px) scale(0.9)';
          setTimeout(() => {
            cursorContainer.remove();
            ripple.remove();
          }, 300);
        }, 700);
      },
      args: [target, intentText],
    });
  } catch {
    // Non-fatal overlay error
  }
}

// ── Effect: Apple Dynamic Island Liquid Glass Telemetry Capsule ──────────────

export interface PillState {
  stepNumber: number;
  tool: string;
  status: 'running' | 'done' | 'error' | 'hitl_waiting';
  detail?: string;
  taskId?: string;
}

export async function fxUpdatePill(tabId: number, state: PillState): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (st: PillState) => {
        const doc = document;
        type Corner = 'bottom-left' | 'top-left' | 'bottom-right' | 'top-right';
        type HistItem = { step: number; tool: string; status: string; at: number };
        type WidgetMem = {
          shadow: ShadowRoot;
          capsule: HTMLDivElement;
          corner: Corner;
          expanded: boolean;
          minimized: boolean;
          startedAt: number;
          taskId?: string;
          history: HistItem[];
          timerHandle: number | null;
        };

        const win = window as unknown as { __nimWidget?: WidgetMem };
        const hostId = 'nim-ambient-pill';
        const MARGIN = 20;

        const applyCornerPos = (mem: WidgetMem, corner: Corner, animate = true) => {
          mem.corner = corner;
          const cap = mem.capsule;
          cap.style.transition = animate
            ? 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-color 200ms ease'
            : 'none';
          const isTop = corner.startsWith('top');
          const isRight = corner.endsWith('right');
          cap.style.top = isTop ? `${MARGIN}px` : 'auto';
          cap.style.bottom = isTop ? 'auto' : `${MARGIN}px`;
          cap.style.left = isRight ? 'auto' : `${MARGIN}px`;
          cap.style.right = isRight ? `${MARGIN}px` : 'auto';
          cap.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
          cap.style.transformOrigin = `${isTop ? 'top' : 'bottom'} ${isRight ? 'right' : 'left'}`;
        };

        const formatElapsed = (ms: number) => {
          const sec = Math.max(0, Math.floor(ms / 1000));
          const m = String(Math.floor(sec / 60)).padStart(2, '0');
          const s = String(sec % 60).padStart(2, '0');
          return `${m}:${s}`;
        };

        let host = doc.getElementById(hostId) as HTMLDivElement | null;
        let mem = win.__nimWidget;

        if (!host || !mem || !host.isConnected) {
          host?.remove();
          host = doc.createElement('div');
          host.id = hostId;
          host.style.cssText = 'all:initial;position:fixed;inset:0;width:0;height:0;z-index:2147483647;pointer-events:none;overflow:visible;';
          const shadow = host.attachShadow({ mode: 'closed' });

          const style = doc.createElement('style');
          style.textContent = `
            :host { all: initial; }
            * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
            .cap {
              position: fixed;
              pointer-events: auto;
              user-select: none;
              touch-action: none;
              min-width: 244px;
              max-width: 332px;
              border-radius: 22px;
              padding: 10px 13px;
              color: #f8fafc;
              background:
                linear-gradient(155deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0.02) 45%, rgba(56, 189, 248, 0.05) 100%),
                rgba(9, 14, 26, 0.80);
              backdrop-filter: blur(28px) saturate(210%);
              -webkit-backdrop-filter: blur(28px) saturate(210%);
              border: 1px solid rgba(255, 255, 255, 0.18);
              box-shadow:
                0 22px 54px rgba(0, 0, 0, 0.58),
                0 0 32px rgba(56, 189, 248, 0.14),
                0 2px 10px rgba(0, 0, 0, 0.28),
                inset 0 1px 0 rgba(255, 255, 255, 0.26);
              cursor: grab;
              animation: nimCapIn 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
            }
            .cap.dragging { cursor: grabbing; transition: none !important; }
            .cap.min { min-width: 0; border-radius: 9999px; padding: 6px 11px; }
            .cap.hitl { border-color: rgba(251, 191, 36, 0.55); box-shadow: 0 18px 46px rgba(0,0,0,0.52), 0 0 24px rgba(245,158,11,0.22), inset 0 1px 0 rgba(255,255,255,0.2); }
            .cap.err { border-color: rgba(248, 113, 113, 0.55); }
            .cap.done { border-color: rgba(74, 222, 128, 0.52); }
            .row { display: flex; align-items: center; gap: 9px; }
            .ring { width: 22px; height: 22px; flex-shrink: 0; position: relative; display: flex; align-items: center; justify-content: center; }
            .spin { animation: nimSpin 1.15s linear infinite; transform-origin: center; }
            .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
            .top { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; letter-spacing: -0.01em; }
            .brand { color: #86efac; letter-spacing: 0.03em; font-size: 10px; text-transform: uppercase; }
            .timer { color: #94a3b8; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; font-variant-numeric: tabular-nums; margin-left: auto; }
            .sub { color: #e2e8f0; font-size: 11.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .detail { color: #94a3b8; font-size: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .btns { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
            .iconBtn {
              border: 1px solid rgba(255,255,255,0.12);
              background: rgba(255,255,255,0.07);
              color: #cbd5e1;
              width: 22px;
              height: 22px;
              border-radius: 9999px;
              display: inline-flex;
              align-items: center;
              justify-content: center;
              font-size: 11px;
              cursor: pointer;
              padding: 0;
              transition: transform 90ms ease-out, background-color 140ms ease;
            }
            .iconBtn:hover { background: rgba(255,255,255,0.15); color: #fff; }
            .iconBtn:active { transform: scale(0.92); }
            .stopBtn {
              border: 1px solid rgba(248, 113, 113, 0.42);
              background: rgba(239, 68, 68, 0.22);
              color: #fecaca;
              height: 22px;
              padding: 0 9px;
              border-radius: 9999px;
              font-size: 10px;
              font-weight: 600;
              cursor: pointer;
              transition: transform 90ms ease-out, background-color 140ms ease;
            }
            .stopBtn:hover { background: rgba(239, 68, 68, 0.36); color: #fff; }
            .stopBtn:active { transform: scale(0.93); }
            .drawer {
              margin-top: 8px;
              padding-top: 7px;
              border-top: 1px solid rgba(255, 255, 255, 0.09);
              display: flex;
              flex-direction: column;
              gap: 4px;
            }
            .hist {
              display: flex;
              align-items: center;
              gap: 6px;
              font-size: 10.5px;
              color: #cbd5e1;
            }
            .histTxt { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .hint { margin-top: 5px; font-size: 9.5px; color: #64748b; text-align: center; letter-spacing: 0.01em; }
            @keyframes nimCapIn { from { opacity: 0; transform: translate3d(0, 10px, 0) scale(0.94); } to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } }
            @keyframes nimSpin { to { transform: rotate(360deg); } }
            @media (prefers-reduced-motion: reduce) {
              .cap { animation: none !important; transition: opacity 140ms ease !important; }
              .spin { animation: none !important; }
              .iconBtn:active, .stopBtn:active { transform: none !important; }
            }
            @media (prefers-reduced-transparency: reduce) {
              .cap { background: #0b111d !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
            }
          `;
          shadow.appendChild(style);

          const capsule = doc.createElement('div');
          capsule.className = 'cap';
          shadow.appendChild(capsule);
          (doc.documentElement || doc.body).appendChild(host);

          mem = {
            shadow,
            capsule,
            corner: 'bottom-left',
            expanded: false,
            minimized: false,
            startedAt: Date.now(),
            taskId: st.taskId,
            history: [],
            timerHandle: null,
          };
          win.__nimWidget = mem;
          applyCornerPos(mem, 'bottom-left', false);

          // 1:1 Pointer Events drag + Apple momentum projection corner snap
          let dragging = false;
          let moved = false;
          let startX = 0;
          let startY = 0;
          let lastX = 0;
          let lastY = 0;
          let lastT = 0;
          let vx = 0;
          let vy = 0;

          capsule.addEventListener('pointerdown', (e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('button')) return;
            dragging = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;
            lastX = e.clientX;
            lastY = e.clientY;
            lastT = performance.now();
            vx = 0;
            vy = 0;
            capsule.classList.add('dragging');
            try { capsule.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          });

          capsule.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (Math.hypot(dx, dy) > 4) moved = true;
            const now = performance.now();
            const dt = Math.max(1, now - lastT);
            vx = ((e.clientX - lastX) / dt) * 1000;
            vy = ((e.clientY - lastY) / dt) * 1000;
            lastX = e.clientX;
            lastY = e.clientY;
            lastT = now;
            // Subtle rubber-band drag displacement
            const rdx = (dx * 420 * 0.85) / (420 + 0.15 * Math.abs(dx));
            const rdy = (dy * 320 * 0.85) / (320 + 0.15 * Math.abs(dy));
            capsule.style.transform = `translate3d(${rdx}px, ${rdy}px, 0px) scale(1.02)`;
          });

          const endDrag = () => {
            if (!dragging || !mem) return;
            dragging = false;
            capsule.classList.remove('dragging');
            if (!moved) {
              capsule.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
              return;
            }
            const rect = capsule.getBoundingClientRect();
            const projX = rect.left + rect.width / 2 + ((vx / 1000) * 0.99) / 0.01;
            const projY = rect.top + rect.height / 2 + ((vy / 1000) * 0.99) / 0.01;
            const isRight = projX >= window.innerWidth / 2;
            const isTop = projY < window.innerHeight / 2;
            const targetCorner: Corner = isTop
              ? (isRight ? 'top-right' : 'top-left')
              : (isRight ? 'bottom-right' : 'bottom-left');
            applyCornerPos(mem, targetCorner, true);
          };

          capsule.addEventListener('pointerup', endDrag);
          capsule.addEventListener('pointercancel', endDrag);
        }

        if (st.taskId && st.taskId !== mem.taskId) {
          mem.taskId = st.taskId;
          mem.startedAt = Date.now();
          mem.history = [];
        }

        // Update history ring (max 5 recent entries)
        const existingIdx = mem.history.findIndex((h) => h.step === st.stepNumber);
        if (existingIdx >= 0) {
          mem.history[existingIdx] = { step: st.stepNumber, tool: st.tool, status: st.status, at: Date.now() };
        } else {
          mem.history.push({ step: st.stepNumber, tool: st.tool, status: st.status, at: Date.now() });
          if (mem.history.length > 5) mem.history.shift();
        }

        const render = () => {
          if (!mem) return;
          const cap = mem.capsule;
          const isComplete = st.status === 'done';
          const isErr = st.status === 'error';
          const isHitl = st.status === 'hitl_waiting';

          cap.classList.toggle('min', mem.minimized);
          cap.classList.toggle('hitl', isHitl);
          cap.classList.toggle('err', isErr);
          cap.classList.toggle('done', isComplete);

          const toolLower = st.tool.toLowerCase();
          const accent = isErr
            ? '#f87171'
            : isComplete
            ? '#34d399'
            : isHitl
            ? '#fbbf24'
            : /research|swarm|search|knowledge/.test(toolLower)
            ? '#c084fc'
            : /click|type|fill|select|press/.test(toolLower)
            ? '#34d399'
            : '#38bdf8';
          const labelText = isComplete
            ? `Step ${st.stepNumber} complete`
            : isErr
            ? `Step ${st.stepNumber} failed`
            : isHitl
            ? 'Approve in Side Panel'
            : `Step ${st.stepNumber}: ${st.tool.replace(/_/g, ' ')}`;

          while (cap.firstChild) cap.removeChild(cap.firstChild);

          const row = doc.createElement('div');
          row.className = 'row';

          // Live SVG Progress Ring
          const ring = doc.createElement('div');
          ring.className = 'ring';
          const svgNS = 'http://www.w3.org/2000/svg';
          const svg = doc.createElementNS(svgNS, 'svg');
          svg.setAttribute('width', '22');
          svg.setAttribute('height', '22');
          svg.setAttribute('viewBox', '0 0 24 24');
          const track = doc.createElementNS(svgNS, 'circle');
          track.setAttribute('cx', '12');
          track.setAttribute('cy', '12');
          track.setAttribute('r', '9');
          track.setAttribute('fill', 'none');
          track.setAttribute('stroke', 'rgba(255,255,255,0.14)');
          track.setAttribute('stroke-width', '2.5');
          svg.appendChild(track);
          const arc = doc.createElementNS(svgNS, 'circle');
          arc.setAttribute('cx', '12');
          arc.setAttribute('cy', '12');
          arc.setAttribute('r', '9');
          arc.setAttribute('fill', 'none');
          arc.setAttribute('stroke', accent);
          arc.setAttribute('stroke-width', '2.5');
          arc.setAttribute('stroke-linecap', 'round');
          arc.setAttribute('stroke-dasharray', isComplete || isErr ? '56.5 56.5' : '22 56.5');
          if (!isComplete && !isErr) arc.setAttribute('class', 'spin');
          svg.appendChild(arc);
          const dot = doc.createElementNS(svgNS, 'circle');
          dot.setAttribute('cx', '12');
          dot.setAttribute('cy', '12');
          dot.setAttribute('r', '3.2');
          dot.setAttribute('fill', accent);
          svg.appendChild(dot);
          ring.appendChild(svg);
          row.appendChild(ring);

          if (mem.minimized) {
            const compactLabel = doc.createElement('span');
            compactLabel.style.cssText = 'font-size:11px;font-weight:600;color:#e2e8f0;font-variant-numeric:tabular-nums;';
            compactLabel.textContent = `NIM · ${st.stepNumber}`;
            row.appendChild(compactLabel);
            const expandChip = doc.createElement('button');
            expandChip.className = 'iconBtn';
            expandChip.title = 'Expand telemetry capsule';
            expandChip.textContent = '+';
            expandChip.addEventListener('click', (e) => {
              e.stopPropagation();
              if (!mem) return;
              mem.minimized = false;
              render();
            });
            row.appendChild(expandChip);
            cap.appendChild(row);
            return;
          }

          // Meta block
          const meta = doc.createElement('div');
          meta.className = 'meta';

          const topLine = doc.createElement('div');
          topLine.className = 'top';
          const brand = doc.createElement('span');
          brand.className = 'brand';
          brand.textContent = 'NIM';
          const timer = doc.createElement('span');
          timer.className = 'timer';
          timer.dataset.nimTimer = '1';
          timer.textContent = formatElapsed(Date.now() - mem.startedAt);
          topLine.appendChild(brand);
          topLine.appendChild(timer);

          const subLine = doc.createElement('div');
          subLine.className = 'sub';
          subLine.textContent = labelText;

          meta.appendChild(topLine);
          meta.appendChild(subLine);

          if (st.detail || window.location.hostname) {
            const detailLine = doc.createElement('div');
            detailLine.className = 'detail';
            detailLine.textContent = st.detail || window.location.hostname;
            meta.appendChild(detailLine);
          }

          row.appendChild(meta);

          // Action buttons
          const btns = doc.createElement('div');
          btns.className = 'btns';

          const peekBtn = doc.createElement('button');
          peekBtn.className = 'iconBtn';
          peekBtn.title = mem.expanded ? 'Hide steps' : 'Show recent steps';
          peekBtn.textContent = mem.expanded ? '▴' : '▾';
          peekBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!mem) return;
            mem.expanded = !mem.expanded;
            render();
          });

          const minBtn = doc.createElement('button');
          minBtn.className = 'iconBtn';
          minBtn.title = 'Minimize widget';
          minBtn.textContent = '−';
          minBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!mem) return;
            mem.minimized = true;
            mem.expanded = false;
            render();
          });

          const stopBtn = doc.createElement('button');
          stopBtn.id = 'nim-pill-stop-btn';
          stopBtn.className = 'stopBtn';
          stopBtn.textContent = 'Stop';
          stopBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
              chrome.runtime.sendMessage({ type: 'AGENT_STOP', taskId: st.taskId });
            }
            if (mem?.timerHandle) clearInterval(mem.timerHandle);
            doc.getElementById(hostId)?.remove();
            delete win.__nimWidget;
          });

          btns.appendChild(peekBtn);
          btns.appendChild(minBtn);
          btns.appendChild(stopBtn);
          row.appendChild(btns);
          cap.appendChild(row);

          if (mem.expanded && mem.history.length > 0) {
            const drawer = doc.createElement('div');
            drawer.className = 'drawer';
            for (const h of mem.history) {
              const hr = doc.createElement('div');
              hr.className = 'hist';
              const g = doc.createElement('span');
              g.style.color = h.status === 'error' ? '#f87171' : h.status === 'done' ? '#4ade80' : '#38bdf8';
              g.textContent = h.status === 'error' ? '!' : h.status === 'done' ? '✓' : '●';
              const txt = doc.createElement('span');
              txt.className = 'histTxt';
              txt.textContent = `${h.step}. ${h.tool.replace(/_/g, ' ')}`;
              hr.appendChild(g);
              hr.appendChild(txt);
              drawer.appendChild(hr);
            }
            const hint = doc.createElement('div');
            hint.className = 'hint';
            hint.textContent = 'Drag to snap corner · Press ESC to stop';
            drawer.appendChild(hint);
            cap.appendChild(drawer);
          }
        };

        render();

        if (!mem.timerHandle) {
          mem.timerHandle = window.setInterval(() => {
            if (!mem || !doc.getElementById(hostId)) {
              if (mem?.timerHandle) clearInterval(mem.timerHandle);
              return;
            }
            const el = mem.shadow.querySelector('[data-nim-timer="1"]');
            if (el) el.textContent = formatElapsed(Date.now() - mem.startedAt);
          }, 1000);
        }
      },
      args: [state],
    });
  } catch {
    // Non-fatal
  }
}

export async function fxRemovePill(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const win = window as unknown as { __nimWidget?: { capsule: HTMLDivElement; timerHandle: number | null } };
        const mem = win.__nimWidget;
        const host = document.getElementById('nim-ambient-pill');
        if (mem?.timerHandle) {
          clearInterval(mem.timerHandle);
          mem.timerHandle = null;
        }
        if (mem?.capsule) {
          mem.capsule.style.opacity = '0';
          mem.capsule.style.transform = 'translate3d(0px, 8px, 0px) scale(0.95)';
          setTimeout(() => {
            host?.remove();
            delete win.__nimWidget;
          }, 260);
        } else if (host) {
          host.remove();
        }
      },
    });
  } catch {
    // Non-fatal
  }
}
