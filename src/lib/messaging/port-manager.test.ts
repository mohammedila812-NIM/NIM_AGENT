import { describe, it, expect, vi, beforeEach } from 'vitest';

const listeners: Array<(port: chrome.runtime.Port) => void> = [];
const auditEvents: unknown[] = [];

vi.mock('../security/audit-log', () => ({
  appendSecurityEvent: vi.fn(async (ev: unknown) => {
    auditEvents.push(ev);
  }),
}));

describe('port-manager sender validation', () => {
  beforeEach(() => {
    listeners.length = 0;
    auditEvents.length = 0;
    vi.resetModules();
    const extId = 'test-extension-id';
    (globalThis as any).chrome = {
      runtime: {
        id: extId,
        getURL: (p: string) => `chrome-extension://${extId}/${p}`,
        onConnect: {
          addListener: (fn: (port: chrome.runtime.Port) => void) => listeners.push(fn),
        },
      },
    };
  });

  function makePort(name: string, sender: Partial<chrome.runtime.MessageSender>) {
    return {
      name,
      sender: sender as chrome.runtime.MessageSender,
      disconnect: vi.fn(),
      postMessage: vi.fn(),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      onDisconnect: { addListener: vi.fn(), removeListener: vi.fn() },
    } as unknown as chrome.runtime.Port & { disconnect: ReturnType<typeof vi.fn> };
  }

  it('accepts sidepanel-stream from exact /sidepanel.html path', async () => {
    const { initPortManager, onPort } = await import('./port-manager');
    const handler = vi.fn();
    onPort('sidepanel-stream', handler);
    initPortManager();

    const port = makePort('sidepanel-stream', {
      id: 'test-extension-id',
      url: 'chrome-extension://test-extension-id/sidepanel.html',
    });
    listeners[0](port);
    expect(handler).toHaveBeenCalledWith(port);
    expect(port.disconnect).not.toHaveBeenCalled();
  });

  it('rejects sidepanel-stream from sandbox.html or options.html and logs sender_rejected', async () => {
    const { initPortManager, onPort } = await import('./port-manager');
    const handler = vi.fn();
    onPort('sidepanel-stream', handler);
    initPortManager();

    for (const badPath of ['sandbox.html', 'options.html']) {
      const port = makePort('sidepanel-stream', {
        id: 'test-extension-id',
        url: `chrome-extension://test-extension-id/${badPath}`,
      });
      listeners[0](port);
      expect(handler).not.toHaveBeenCalled();
      expect(port.disconnect).toHaveBeenCalled();
    }
    expect(auditEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects content-script / foreign senders', async () => {
    const { initPortManager, onPort } = await import('./port-manager');
    const handler = vi.fn();
    onPort('sidepanel-stream', handler);
    initPortManager();

    const port = makePort('sidepanel-stream', {
      id: 'foreign-ext-id',
      url: 'https://evil.example/',
    });
    listeners[0](port);
    expect(handler).not.toHaveBeenCalled();
    expect(port.disconnect).toHaveBeenCalled();
  });
});
