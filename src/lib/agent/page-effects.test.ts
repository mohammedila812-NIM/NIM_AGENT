import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fxUpdatePill, fxGhostCursor, type PillState } from './page-effects';

describe('Page Effects — DOM Safety & XSS Mitigation (SEC-03)', () => {
  let capturedShadow: ShadowRoot | null = null;

  beforeEach(() => {
    document.body.innerHTML = '';
    document.getElementById('nim-ambient-pill')?.remove();
    delete (window as unknown as { __nimWidget?: unknown }).__nimWidget;
    capturedShadow = null;

    const origAttach = Element.prototype.attachShadow;
    vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
      const sr = origAttach.call(this, init);
      capturedShadow = sr;
      return sr;
    });
  });

  it('escapes malicious HTML payloads in pill tool name via textContent', async () => {
    let injectedFunc: (st: PillState) => void = () => {};
    let injectedArgs: [PillState] = [{ stepNumber: 1, tool: '', status: 'running' }];

    vi.spyOn(chrome.scripting, 'executeScript').mockImplementation(async (config: any) => {
      injectedFunc = config.func;
      injectedArgs = config.args;
      // Execute the injected function directly in test DOM
      injectedFunc(...injectedArgs);
      return [{ result: true }] as any;
    });

    const maliciousToolName = '<img src=x onerror="alert(document.cookie)">';
    await fxUpdatePill(1, {
      stepNumber: 3,
      tool: maliciousToolName,
      status: 'running',
      taskId: 'task-sec-test',
    });

    const pill = document.getElementById('nim-ambient-pill');
    expect(pill).not.toBeNull();
    // Closed Shadow DOM keeps internal tool text & controls hidden from host-page JS
    expect(pill?.shadowRoot).toBeNull();
    expect(capturedShadow).not.toBeNull();

    // Verify no <img> tag or script execution node was created inside the shadow root
    expect(capturedShadow?.querySelector('img')).toBeNull();

    // Verify textContent safely contains the raw string
    expect(capturedShadow?.textContent).toContain('<img src=x onerror="alert(document.cookie)">');
  });

  it('safely renders intent label without innerHTML XSS injection in ghost cursor', async () => {
    let injectedFunc: (target: string, label: string) => void = () => {};
    let injectedArgs: [string, string] = ['', ''];

    vi.spyOn(chrome.scripting, 'executeScript').mockImplementation(async (config: any) => {
      injectedFunc = config.func;
      injectedArgs = config.args;
      injectedFunc(...injectedArgs);
      return [{ result: true }] as any;
    });

    const maliciousIntent = '<svg onload=alert(1)>Malicious Intent</svg>';
    await fxGhostCursor(1, 'button', maliciousIntent);

    const host = document.getElementById('nim-fx-host');
    expect(host).not.toBeNull();

    // The host has a static SVG arrow, but should NEVER have the injected SVG with onload
    const allSvgs = host?.querySelectorAll('svg') || [];
    for (const svg of Array.from(allSvgs)) {
      expect(svg.getAttribute('onload')).toBeNull();
    }

    // The label text is safely stored as textContent
    expect(host?.textContent).toContain('<svg onload=alert(1)>Malicious Intent</svg>');
  });

  it('wires up Stop button to dispatch AGENT_STOP', async () => {
    let injectedFunc: (st: PillState) => void = () => {};
    let injectedArgs: [PillState] = [{ stepNumber: 1, tool: '', status: 'running' }];

    vi.spyOn(chrome.scripting, 'executeScript').mockImplementation(async (config: any) => {
      injectedFunc = config.func;
      injectedArgs = config.args;
      injectedFunc(...injectedArgs);
      return [{ result: true }] as any;
    });

    const sendMessageSpy = vi.spyOn(chrome.runtime, 'sendMessage');

    await fxUpdatePill(1, {
      stepNumber: 2,
      tool: 'navigate_to',
      status: 'running',
      taskId: 'task-stop-test',
    });

    // Host page cannot directly query or click Stop button inside closed shadow root
    expect(document.getElementById('nim-pill-stop-btn')).toBeNull();

    const stopBtn = capturedShadow?.getElementById('nim-pill-stop-btn');
    expect(stopBtn).not.toBeNull();
    stopBtn?.click();

    expect(sendMessageSpy).toHaveBeenCalledWith({
      type: 'AGENT_STOP',
      taskId: 'task-stop-test',
    });
  });
});
