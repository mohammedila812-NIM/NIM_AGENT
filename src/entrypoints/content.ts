import { defineContentScript } from 'wxt/utils/define-content-script';
import { extractVisibleText, extractVisibleLinks } from '../lib/agent/tools/dom-reader';
import { findElement, clickElement, selectOptionElement, pressKeyOnElement } from '../lib/agent/tools/clicker';
import { typeIntoElement } from '../lib/agent/tools/typer';
import { scrollPage } from '../lib/agent/tools/scroller';
import { renderHighlight } from '../lib/overlay/mount';
import { recordElementEventToAction } from '../lib/agent/macro-recorder';

// ── In-Page ESC Kill-Switch State & Logic (COR-03) ───────────────────────────

let isAgentTaskActive = false;
let activeTaskId: string | null = null;

export function getAgentTaskActive(): boolean {
  return isAgentTaskActive;
}

export function setAgentTaskActive(active: boolean, taskId: string | null = null): void {
  isAgentTaskActive = active;
  activeTaskId = taskId;
}

/**
 * Global Escape keydown handler on the page (COR-03).
 * Intercepts Escape and triggers AGENT_STOP while (and ONLY while) an agent task
 * is actively running on this page. Does NOT interfere with normal page Escape handling
 * when no agent task is active.
 */
export function handlePageEscapeKeyDown(e: KeyboardEvent): boolean {
  const pillExists = typeof document !== 'undefined' && Boolean(document.getElementById('nim-ambient-pill'));
  if (e.key === 'Escape' && (isAgentTaskActive || pillExists)) {
    e.preventDefault();
    e.stopPropagation();
    isAgentTaskActive = false;
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: 'AGENT_STOP', taskId: activeTaskId ?? undefined });
      }
    } catch {
      // Context might be invalidated
    }
    return true; // handled and cancelled
  }
  return false; // ignored, permitted to pass to page
}

export function installEscKillSwitch(): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: KeyboardEvent) => handlePageEscapeKeyDown(e);
  window.addEventListener('keydown', listener, true); // capturing phase to intercept before page listeners
  return () => window.removeEventListener('keydown', listener, true);
}

/**
 * Canonical Content Script Kernel (content.ts)
 *
 * Centralized DOM operations engine for NIM Agent.
 * Ensures 100% test-to-production parity and handles structured message routing.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  main() {
    installEscKillSwitch();

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      // Security: Only accept messages from our own extension background worker
      if (sender.id !== chrome.runtime.id) {
        return false;
      }

      const msg = message as {
        type?: string;
        target?: string;
        value?: string;
        option?: string;
        key?: string;
        direction?: 'up' | 'down' | 'to_element';
        pixels?: number;
        selector?: string;
        active?: boolean;
        taskId?: string;
      };

      if (msg.type === 'SET_AGENT_ACTIVE_STATE') {
        setAgentTaskActive(Boolean(msg.active), msg.taskId ?? null);
        sendResponse({ success: true, active: isAgentTaskActive });
        return true;
      }

      if (msg.type === 'START_MACRO_RECORDING') {
        if (!(window as unknown as { __nimMacroRecording?: boolean }).__nimMacroRecording) {
          (window as unknown as { __nimMacroRecording?: boolean }).__nimMacroRecording = true;
          const onClick = (ev: MouseEvent) => {
            if (!(window as unknown as { __nimMacroRecording?: boolean }).__nimMacroRecording) return;
            const action = recordElementEventToAction(ev.target as Element | null, 'click', window.location.href);
            if (action) {
              chrome.runtime.sendMessage({ type: 'RECORDED_MACRO_STEP', action }).catch(() => {});
            }
          };
          const onChange = (ev: Event) => {
            if (!(window as unknown as { __nimMacroRecording?: boolean }).__nimMacroRecording) return;
            const action = recordElementEventToAction(ev.target as Element | null, 'change', window.location.href);
            if (action) {
              chrome.runtime.sendMessage({ type: 'RECORDED_MACRO_STEP', action }).catch(() => {});
            }
          };
          (window as unknown as { __nimMacroCleanup?: () => void }).__nimMacroCleanup = () => {
            window.removeEventListener('click', onClick, true);
            window.removeEventListener('change', onChange, true);
          };
          window.addEventListener('click', onClick, true);
          window.addEventListener('change', onChange, true);
        }
        sendResponse({ success: true, recording: true });
        return true;
      }

      if (msg.type === 'STOP_MACRO_RECORDING') {
        (window as unknown as { __nimMacroRecording?: boolean }).__nimMacroRecording = false;
        (window as unknown as { __nimMacroCleanup?: () => void }).__nimMacroCleanup?.();
        sendResponse({ success: true, recording: false });
        return true;
      }

      if (msg.type === 'PING') {
        sendResponse({ type: 'PONG', alive: true, url: window.location.href, title: document.title });
        return true;
      }

      if (msg.type === 'EXTRACT_DOM') {
        try {
          const container = msg.selector ? document.querySelector(msg.selector) ?? undefined : undefined;
          const text = extractVisibleText(container);
          const links = extractVisibleLinks();
          sendResponse({
            success: true,
            title: document.title,
            url: window.location.href,
            text,
            links,
          });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      if (msg.type === 'EXECUTE_CLICK') {
        if (!msg.target) {
          sendResponse({ success: false, error: 'No target specified for click' });
          return true;
        }
        const el = findElement(msg.target);
        if (!el) {
          sendResponse({ success: false, error: `Element not found: ${msg.target}` });
          return true;
        }
        try {
          renderHighlight(el.getBoundingClientRect(), 'Clicking...');
          clickElement(el);
          sendResponse({ success: true, target: msg.target });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      if (msg.type === 'EXECUTE_TYPE') {
        if (!msg.target) {
          sendResponse({ success: false, error: 'No target specified for type' });
          return true;
        }
        const el = findElement(msg.target);
        if (!el) {
          sendResponse({ success: false, error: `Element not found: ${msg.target}` });
          return true;
        }
        try {
          renderHighlight(el.getBoundingClientRect(), 'Typing...');
          typeIntoElement(el, msg.value ?? '');
          sendResponse({ success: true, target: msg.target });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      if (msg.type === 'EXECUTE_SELECT') {
        if (!msg.target || !msg.option) {
          sendResponse({ success: false, error: 'Target and option are required for select' });
          return true;
        }
        const el = findElement(msg.target);
        if (!el) {
          sendResponse({ success: false, error: `Select element not found: ${msg.target}` });
          return true;
        }
        try {
          renderHighlight(el.getBoundingClientRect(), 'Selecting option...');
          selectOptionElement(el, msg.option);
          sendResponse({ success: true, target: msg.target, option: msg.option });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      if (msg.type === 'EXECUTE_KEY') {
        if (!msg.key) {
          sendResponse({ success: false, error: 'Key name required for press_key' });
          return true;
        }
        const el = (msg.target ? findElement(msg.target) : null) || (document.activeElement as HTMLElement) || document.body;
        try {
          pressKeyOnElement(el, msg.key);
          sendResponse({ success: true, key: msg.key });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      if (msg.type === 'EXECUTE_SCROLL') {
        try {
          scrollPage(msg.direction ?? 'down', msg.pixels, msg.selector);
          sendResponse({ success: true });
        } catch (err: unknown) {
          sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
        }
        return true;
      }

      return false;
    });
  },
});
