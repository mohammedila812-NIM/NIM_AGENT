/**
 * MV3 Offscreen Keepalive Document
 * Keeps the background service worker alive strictly while an active agent run is in progress.
 */
const PING_INTERVAL_MS = 20_000;

let pingTimer: ReturnType<typeof setInterval> | null = null;

function startKeepalive() {
  if (pingTimer) return;
  pingTimer = setInterval(() => {
    chrome.runtime.sendMessage({ type: 'OFFSCREEN_KEEPALIVE_PING' }).catch(() => {});
  }, PING_INTERVAL_MS);
}

startKeepalive();

window.addEventListener('beforeunload', () => {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
});
