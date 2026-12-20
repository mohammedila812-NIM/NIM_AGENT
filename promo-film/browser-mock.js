// Shared faithful Chrome + NIM Agent side panel markup & realistic pointer SVG
// Used identically across shots so cuts stay pixel-aligned and continuous.

export const CURSOR_SVG = `
  <svg width="24" height="28" viewBox="0 0 24 28" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M2.5 2L20.5 14.2L12.3 15.8L8.4 24L2.5 2Z" fill="#F4F4F5" stroke="#09090B" stroke-width="1.9" stroke-linejoin="round"/>
  </svg>
`;

export function createCursorLayer(parent) {
  const el = document.createElement("div");
  el.className = "film-cursor";
  el.innerHTML = `<div class="cursor-ripple"></div>${CURSOR_SVG}`;
  parent.appendChild(el);
  return { el, ripple: el.querySelector(".cursor-ripple") };
}

export function browserHeaderMarkup({ tabs = [], url = "github.com/mohammedila812-NIM/NIM_AGENT", showChip = false } = {}) {
  const tabHtml = tabs
    .map(
      (tab, i) => `
      <div class="btab${tab.active ? " active" : ""}" data-tab-idx="${i}" data-tab-id="${tab.id || i}">
        <span class="btab-fav" style="${tab.dot ? `background:${tab.dot};` : ""}"></span>
        <span class="btab-title">${tab.title}</span>
        <span class="btab-x">×</span>
      </div>`
    )
    .join("");

  return `
    <div class="browser-top">
      <div class="traffic"><span></span><span></span><span></span></div>
      <div class="tab-strip" id="tabStrip">${tabHtml}</div>
    </div>
    <div class="browser-toolbar">
      <div class="nav-btns"><span>←</span><span>→</span><span>↻</span></div>
      <div class="omnibox" id="omnibox">
        ${showChip ? `<span class="omnibox-chip" id="omniChip">nim</span>` : ""}
        <span id="omniText" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${url}</span>
      </div>
      <div class="ext-icon" id="extIcon"><img src="assets/logo.jpg" alt="NIM Agent"></div>
    </div>
  `;
}

export function nimPanelMarkup({ activeDock = "Chat", inputText = "", feedHtml = "" } = {}) {
  const dock = ["Chat", "Trace", "Files", "Tasks", "Watch"];
  const dockHtml = dock
    .map((d) => `<div class="nim-dock-item${d === activeDock ? " active" : ""}">${d}</div>`)
    .join("");

  return `
    <aside class="nim-panel" id="nimPanel">
      <div class="nim-header">
        <div class="nim-brand">
          <div class="nim-brand-logo"><img src="assets/logo.jpg" alt=""></div>
          <div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="nim-brand-name">NIM Agent</span>
              <span class="nim-status-dot" id="nimStatusDot"></span>
            </div>
            <div class="nim-brand-sub">v1.6.0 · MV3</div>
          </div>
        </div>
        <div class="nim-theme-dots" id="themeDots">
          <span class="nim-theme-dot" data-theme="emerald" style="background:#10b981;"></span>
          <span class="nim-theme-dot" data-theme="cyan" style="background:#0ea5e9;"></span>
          <span class="nim-theme-dot" data-theme="iris" style="background:#8b5cf6;"></span>
          <span class="nim-theme-dot" data-theme="amber" style="background:#f59e0b;"></span>
        </div>
      </div>
      <div class="nim-feed" id="nimFeed">${feedHtml}</div>
      <div class="nim-composer">
        <div class="nim-input-box" id="nimInputBox">
          <span id="nimInputText" style="color:#a1a1aa;flex:1;line-height:1.4;">${inputText}</span>
          <div class="nim-send-btn" id="nimSendBtn">↑</div>
        </div>
      </div>
      <div class="nim-dock">${dockHtml}</div>
    </aside>
  `;
}

export function githubPageMarkup() {
  return `
    <div class="gh-page">
      <div class="gh-nav">
        <div class="gh-repo-name"><span>mohammedila812-NIM /</span> NIM_AGENT</div>
        <div class="mono-tag" style="padding:5px 11px;border-radius:6px;border:1px solid rgba(240,246,252,.14);color:#8b949e;">★ Star &nbsp; v1.6.0</div>
      </div>
      <div style="display:flex;gap:18px;font-size:13px;color:#8b949e;">
        <span style="color:#e6edf3;border-bottom:2px solid #10b981;padding-bottom:8px;">Code</span>
        <span>Issues</span><span>Pull requests</span><span>Actions</span><span>Releases</span>
      </div>
      <div class="gh-box">
        <div class="gh-row"><strong>src/entrypoints</strong><span class="gh-row-muted">background · sidepanel · offscreen</span></div>
        <div class="gh-row"><strong>src/lib/agent</strong><span class="gh-row-muted">core · devtools · sentinel · voice</span></div>
        <div class="gh-row"><strong>src/lib/security</strong><span class="gh-row-muted">sensitive-fields · incognito · redact</span></div>
        <div class="gh-row"><strong>src/lib/workspace</strong><span class="gh-row-muted">vfs · table-parser · exporter</span></div>
        <div class="gh-row"><strong>README.md</strong><span class="gh-row-muted">updated for v1.6.0</span></div>
      </div>
      <div class="gh-box" style="padding:18px 20px;line-height:1.6;color:#c9d1d9;font-size:13.5px;">
        <div style="font-size:18px;font-weight:650;margin-bottom:8px;color:#e6edf3;">NIM AGENT — Autonomous AI Browser Assistant</div>
        Zero-backend MV3 extension for Chrome, Edge, and Brave. NVIDIA NIM, Gemini, OpenAI, Groq, and local Ollama.
      </div>
    </div>
  `;
}

export function clutteredPageMarkup() {
  return `
    <div class="clutter-page">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
        <div class="skel-bar" style="width:220px;height:22px;"></div>
        <div style="display:flex;gap:8px;">
          <div class="skel-bar" style="width:76px;height:28px;"></div>
          <div class="skel-bar" style="width:76px;height:28px;"></div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div class="skel-card"><div class="skel-bar" style="width:55%;height:14px;"></div><div class="skel-bar" style="width:92%;height:11px;"></div><div class="skel-bar" style="width:78%;height:11px;"></div><div class="skel-bar" style="width:40%;height:11px;"></div></div>
        <div class="skel-card"><div class="skel-bar" style="width:48%;height:14px;"></div><div class="skel-bar" style="width:88%;height:11px;"></div><div class="skel-bar" style="width:70%;height:11px;"></div><div class="skel-bar" style="width:52%;height:11px;"></div></div>
        <div class="skel-card"><div class="skel-bar" style="width:62%;height:14px;"></div><div class="skel-bar" style="width:85%;height:11px;"></div><div class="skel-bar" style="width:64%;height:11px;"></div></div>
        <div class="skel-card"><div class="skel-bar" style="width:42%;height:14px;"></div><div class="skel-bar" style="width:90%;height:11px;"></div><div class="skel-bar" style="width:74%;height:11px;"></div></div>
      </div>
      <div class="skel-card" style="flex:1;"><div class="skel-bar" style="width:32%;height:16px;"></div><div class="skel-bar" style="width:95%;height:11px;"></div><div class="skel-bar" style="width:84%;height:11px;"></div><div class="skel-bar" style="width:89%;height:11px;"></div><div class="skel-bar" style="width:60%;height:11px;"></div></div>
    </div>
  `;
}
