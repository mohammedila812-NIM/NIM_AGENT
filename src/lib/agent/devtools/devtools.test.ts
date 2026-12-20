import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isMethodAllowedForTier,
  isForbiddenCDPMethod,
  isDevToolsBlockedUrl,
  getDevToolsSessionTier,
  setDevToolsSessionTier,
} from './policy';
import { cdpSession, computePayloadHash, truncateCdpResult, MAX_RESULT_BYTES } from './cdp-session';
import { inspectElement, editElement, runInPage, trustedType, undoDevToolsEdit } from './tools';
import * as fs from 'fs';
import * as path from 'path';

describe('Chrome DevTools Protocol (CDP) Security & Architecture Test Suite', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await chrome.storage.local.set({ devtoolsEnabled: true });
    await cdpSession.detachAll('Test reset');
  });

  // ── 1. Allowlist per Tier ──────────────────────────────────────────────────
  describe('Capability Tiers Allowlist', () => {
    it('T0 permits read-only DOM and console inspection but denies storage bodies and writes', () => {
      expect(isMethodAllowedForTier('DOM.enable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('DOM.disable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('DOM.getDocument', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('CSS.enable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('CSS.disable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('CSS.getMatchedStylesForNode', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('Console.enable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('Accessibility.enable', 'T0')).toBe(true);
      expect(isMethodAllowedForTier('Accessibility.getFullAXTree', 'T0')).toBe(true);

      // T1 method forbidden in T0
      expect(isMethodAllowedForTier('Network.getResponseBody', 'T0')).toBe(false);
      expect(isMethodAllowedForTier('DOMStorage.getDOMStorageItems', 'T0')).toBe(false);

      // T2 method forbidden in T0
      expect(isMethodAllowedForTier('DOM.setOuterHTML', 'T0')).toBe(false);
      expect(isMethodAllowedForTier('Debugger.setScriptSource', 'T0')).toBe(false);

      // T3 method forbidden in T0
      expect(isMethodAllowedForTier('Runtime.evaluate', 'T0')).toBe(false);
      expect(isMethodAllowedForTier('Input.dispatchMouseEvent', 'T0')).toBe(false);
    });

    it('T1 permits sensitive storage and response body reads but denies writes', () => {
      expect(isMethodAllowedForTier('DOM.getDocument', 'T1')).toBe(true);
      expect(isMethodAllowedForTier('Network.getResponseBody', 'T1')).toBe(true);
      expect(isMethodAllowedForTier('DOMStorage.getDOMStorageItems', 'T1')).toBe(true);

      expect(isMethodAllowedForTier('DOM.setOuterHTML', 'T1')).toBe(false);
      expect(isMethodAllowedForTier('Runtime.evaluate', 'T1')).toBe(false);
    });

    it('T2 permits DOM/CSS/Script edits but denies execution & input dispatching', () => {
      expect(isMethodAllowedForTier('DOM.setOuterHTML', 'T2')).toBe(true);
      expect(isMethodAllowedForTier('CSS.setStyleTexts', 'T2')).toBe(true);
      expect(isMethodAllowedForTier('Debugger.setScriptSource', 'T2')).toBe(true);
      expect(isMethodAllowedForTier('Fetch.enable', 'T2')).toBe(true);

      expect(isMethodAllowedForTier('Runtime.evaluate', 'T2')).toBe(false);
      expect(isMethodAllowedForTier('Input.dispatchMouseEvent', 'T2')).toBe(false);
    });

    it('T3 permits runtime evaluation and input events', () => {
      expect(isMethodAllowedForTier('Runtime.evaluate', 'T3')).toBe(true);
      expect(isMethodAllowedForTier('Input.dispatchMouseEvent', 'T3')).toBe(true);
      expect(isMethodAllowedForTier('Input.insertText', 'T3')).toBe(true);
    });

    it('elevates tab session tier up to configured ceiling when a tool requests a higher tier', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T2' });
      await setDevToolsSessionTier(99, 'T0');

      const res = await cdpSession.send(99, 'CSS.setStyleTexts', { edits: [] }, { tier: 'T2', skipHitl: true });
      expect(res.error).toBeUndefined();
      const updatedTier = await getDevToolsSessionTier(99);
      expect(updatedTier).toBe('T2');
    });

    it('does not elevate tab session tier if requested tier exceeds configured ceiling', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T1' });
      await setDevToolsSessionTier(98, 'T0');

      const res = await cdpSession.send(98, 'DOM.setOuterHTML', { nodeId: 1, outerHTML: '<div/>' }, { tier: 'T2', skipHitl: true });
      expect(res.success).toBe(false);
      expect(res.error).toContain('TIER_DENIED');
    });

    it('denies arbitrary Runtime.evaluate at T0/T1 even with skipHitl or fake internalReadOnly', async () => {
      await setDevToolsSessionTier(97, 'T0');
      const resT0 = await cdpSession.send(97, 'Runtime.evaluate', { expression: '1+1' }, { tier: 'T0', skipHitl: true });
      expect(resT0.success).toBe(false);
      expect(resT0.error).toContain('TIER_DENIED');

      const resT0Spoof = await cdpSession.send(97, 'Runtime.evaluate', { expression: '1+1' }, { tier: 'T0', internalReadOnly: true });
      expect(resT0Spoof.success).toBe(false);
      expect(resT0Spoof.error).toContain('TIER_DENIED');

      await setDevToolsSessionTier(97, 'T1');
      const resT1 = await cdpSession.send(97, 'Runtime.evaluate', { expression: 'alert(document.cookie)' }, { tier: 'T1', skipHitl: true });
      expect(resT1.success).toBe(false);
      expect(resT1.error).toContain('TIER_DENIED');
    });

    it('allows legitimate internal read-only evaluation at T0/T1', async () => {
      await setDevToolsSessionTier(97, 'T0');
      const resConsole = await cdpSession.send(
        97,
        'Runtime.evaluate',
        {
          expression: `(() => {\n        return (window.__nimConsoleBuffer || []).slice(-50);\n      })()`,
        },
        { tier: 'T0', internalReadOnly: true },
      );
      expect(resConsole.error).toBeUndefined();

      const resNetwork = await cdpSession.send(
        97,
        'Runtime.evaluate',
        {
          expression: `(() => {\n        const perf = performance.getEntriesByType('resource').slice(-30);\n        return perf.map(p => ({\n          name: p.name,\n          initiatorType: p.initiatorType,\n          duration: Math.round(p.duration),\n          transferSize: p.transferSize,\n        }));\n      })()`,
        },
        { tier: 'T0', internalReadOnly: true },
      );
      expect(resNetwork.error).toBeUndefined();

      await setDevToolsSessionTier(97, 'T1');
      const resStorage = await cdpSession.send(
        97,
        'Runtime.evaluate',
        {
          expression: `(() => {\n          const store = localStorage;\n          const out = {};\n          for (let i = 0; i < store.length; i++) {\n            const k = store.key(i);\n            if (k) out[k] = store.getItem(k);\n          }\n          return out;\n        })()`,
        },
        { tier: 'T1', internalReadOnly: true },
      );
      expect(resStorage.error).toBeUndefined();
    });
  });

  // ── 2. Explicit Denylist of Forbidden CDP Method Families ──────────────────
  describe('Forbidden CDP Method Families (Requirement 3: Negative Tests)', () => {
    it('denies Browser.* family', () => {
      expect(isForbiddenCDPMethod('Browser.getVersion')).toBe(true);
      expect(isForbiddenCDPMethod('Browser.close')).toBe(true);
      expect(isMethodAllowedForTier('Browser.getVersion', 'T3')).toBe(false);
    });

    it('denies Target.* family (multi-tab escape prevention)', () => {
      expect(isForbiddenCDPMethod('Target.createTarget')).toBe(true);
      expect(isForbiddenCDPMethod('Target.attachToTarget')).toBe(true);
      expect(isMethodAllowedForTier('Target.createTarget', 'T3')).toBe(false);
    });

    it('denies Storage.getCookies and Network.getAllCookies (cookie dump block)', () => {
      expect(isForbiddenCDPMethod('Storage.getCookies')).toBe(true);
      expect(isForbiddenCDPMethod('Network.getAllCookies')).toBe(true);
      expect(isMethodAllowedForTier('Storage.getCookies', 'T3')).toBe(false);
    });

    it('denies Security.* family', () => {
      expect(isForbiddenCDPMethod('Security.enable')).toBe(true);
      expect(isForbiddenCDPMethod('Security.setIgnoreCertificateErrors')).toBe(true);
      expect(isMethodAllowedForTier('Security.setIgnoreCertificateErrors', 'T3')).toBe(false);
    });

    it('denies Page.setDownloadBehavior', () => {
      expect(isForbiddenCDPMethod('Page.setDownloadBehavior')).toBe(true);
      expect(isMethodAllowedForTier('Page.setDownloadBehavior', 'T3')).toBe(false);
    });

    it('denies IO.* family (arbitrary file stream reading)', () => {
      expect(isForbiddenCDPMethod('IO.read')).toBe(true);
      expect(isForbiddenCDPMethod('IO.close')).toBe(true);
      expect(isMethodAllowedForTier('IO.read', 'T3')).toBe(false);
    });

    it('denies SystemInfo.* family', () => {
      expect(isForbiddenCDPMethod('SystemInfo.getInfo')).toBe(true);
      expect(isMethodAllowedForTier('SystemInfo.getInfo', 'T3')).toBe(false);
    });

    it('denies Emulation.* family', () => {
      expect(isForbiddenCDPMethod('Emulation.setDeviceMetricsOverride')).toBe(true);
      expect(isMethodAllowedForTier('Emulation.setDeviceMetricsOverride', 'T3')).toBe(false);
    });
  });

  // ── 3. Domain Blocklist & Lookalikes ─────────────────────────────────────────
  describe('Domain Blocklist & Lookalike Gate (Requirement 4)', () => {
    it('blocks banking, webmail, and auth domains', () => {
      expect(isDevToolsBlockedUrl('https://chase.com/account').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('https://mail.google.com/mail/u/0').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('https://web.whatsapp.com').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('https://paypal.com/signin').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('https://accounts.google.com/signin').blocked).toBe(true);
    });

    it('blocks internal browser schemes (chrome://, chrome-extension://)', () => {
      expect(isDevToolsBlockedUrl('chrome://settings').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('chrome-extension://abcdef/options.html').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('about:blank').blocked).toBe(true);
    });

    it('blocks file:, javascript:, blob:, and UNC paths', () => {
      expect(isDevToolsBlockedUrl('file:///C:/Users/secret.txt').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('FILE:///etc/passwd').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('file://server/share/data.csv').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('javascript:alert(1)').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('blob:https://example.com/uuid').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('\\\\fileserver\\public\\data').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('//evil-server/share').blocked).toBe(true);
    });

    it('handles lookalike hosts correctly (subdomain vs malicious lookalike suffix)', () => {
      // Subdomain of blocked domain is BLOCKED
      expect(isDevToolsBlockedUrl('https://sub.chase.com/login').blocked).toBe(true);

      // Malicious lookalike where blocked domain is just a prefix is NOT matching chase.com suffix,
      // but if user or heuristic adds it, it will block. Here chase.com.evil.io host is evil.io!
      const checkEvil = isDevToolsBlockedUrl('https://chase.com.evil.io');
      expect(checkEvil.blocked).toBe(false); // evil.io is not chase.com

      // Lookalike string containing name is not the real domain
      const checkInstaFake = isDevToolsBlockedUrl('https://evil-instagram.com');
      expect(checkInstaFake.blocked).toBe(false);
    });

    it('fails closed on invalid URLs', () => {
      expect(isDevToolsBlockedUrl('').blocked).toBe(true);
      expect(isDevToolsBlockedUrl('not a url at all').blocked).toBe(true);
    });
  });

  // ── 4. HITL Hash Binding & TOCTOU Integrity ─────────────────────────────────
  describe('HITL Payload-Hash Binding & TOCTOU Prevention (Requirement 6)', () => {
    it('computes consistent cryptographic hash for CDP payloads', async () => {
      const payload1 = { method: 'DOM.setOuterHTML', params: { nodeId: 42, outerHTML: '<div>Safe</div>' } };
      const hash1 = await computePayloadHash(payload1);
      const hash2 = await computePayloadHash(payload1);
      expect(hash1).toBe(hash2);
      expect(hash1.length).toBe(64); // SHA-256 hex length
    });

    it('detects payload shift and aborts execution when hash mismatch occurs', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T2' });
      const originalPayload = { method: 'DOM.setOuterHTML', params: { nodeId: 42, outerHTML: '<div>Safe</div>' } };
      const originalHash = await computePayloadHash(originalPayload);

      // Attacker altered payload to inject script
      const alteredParams = { nodeId: 42, outerHTML: '<script>exfiltrate()</script>' };

      const res = await cdpSession.send(1, 'DOM.setOuterHTML', alteredParams, {
        tier: 'T2',
        expectedPayloadHash: originalHash,
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('HITL_HASH_MISMATCH');
    });

    it('denies action when HITL callback declines or times out', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T2' });
      const res = await cdpSession.send(1, 'DOM.setOuterHTML', { nodeId: 42, outerHTML: '<b>test</b>' }, {
        tier: 'T2',
        onHITLRequired: async () => false, // User clicked Decline
      });
      expect(res.success).toBe(false);
      expect(res.error).toContain('HITL_DENIED');
    });
  });

  // ── 5. Autonomous Context Restriction ──────────────────────────────────────
  describe('Autonomous-Context Safety (Requirement 7)', () => {
    it('allows autonomous tasks to inspect elements at T0', async () => {
      const res = await inspectElement({ tabId: 1, isAutonomous: true }, { selector: 'body' });
      expect(res).not.toContain('AUTONOMOUS_RESTRICTION');
    });

    it('strictly forbids autonomous tasks from executing T2 writes', async () => {
      const res = await editElement({ tabId: 1, isAutonomous: true }, { selector: 'h1', outerHTML: '<h1>Hacked</h1>' });
      expect(res).toContain('AUTONOMOUS_RESTRICTION');
      expect(res).toContain('strictly confined to DevTools Tier 0');
    });

    it('strictly forbids autonomous tasks from executing T3 code execution', async () => {
      const res = await runInPage({ tabId: 1, isAutonomous: true }, { expression: 'document.cookie' });
      expect(res).toContain('AUTONOMOUS_RESTRICTION');
      expect(res).toContain('strictly confined to DevTools Tier 0');
    });
  });

  // ── 6. Sensitive Field Refusal in Trusted Input ─────────────────────────────
  describe('Trusted Input Safety (Requirement 11)', () => {
    it('refuses to type into password or credential fields', async () => {
      const res = await trustedType({ tabId: 1 }, { text: 'mySecretPassword123', fieldName: 'user_password' });
      expect(res).toContain('SECURITY_BLOCKED');
      expect(res).toContain('Refusing to auto-type into a sensitive credential');
    });
  });

  // ── 7. Undo Snapshots & Restoration ─────────────────────────────────────────
  describe('Undo State Tracking (Requirement 9)', () => {
    it('pushes and restores undo snapshots in reverse order', async () => {
      cdpSession.pushUndoSnapshot({
        id: '1',
        tabId: 1,
        timestamp: Date.now(),
        type: 'html',
        target: '#button',
        previousValue: '<button>Old</button>',
        method: 'DOM.setOuterHTML',
      });

      const popped = cdpSession.popUndoSnapshot(1);
      expect(popped).toBeDefined();
      expect(popped?.previousValue).toBe('<button>Old</button>');

      // No more undo snapshots
      expect(cdpSession.popUndoSnapshot(1)).toBeUndefined();
    });

    it('returns honest message when no undo snapshots exist', async () => {
      const res = await undoDevToolsEdit({ tabId: 1 });
      expect(res).toBe('No previous DevTools edits found to undo on this tab.');
    });

    it('honestly reports when HTML target element is not found during undo', async () => {
      cdpSession.pushUndoSnapshot({
        id: '2',
        tabId: 1,
        timestamp: Date.now(),
        type: 'html',
        target: '#missing',
        previousValue: '<div>orig</div>',
        method: 'DOM.setOuterHTML',
      });

      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockImplementation(async (_target, method) => {
        if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
        if (method === 'DOM.querySelector') return { nodeId: 0 };
        return {};
      });

      const res = await undoDevToolsEdit({ tabId: 1 });
      expect(res).toContain('Failed to undo HTML edit');
      expect(res).toContain('element "#missing" not found in DOM');
      spy.mockRestore();
    });

    it('successfully rolls back HTML edits via DOM.setOuterHTML', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T2' });
      cdpSession.pushUndoSnapshot({
        id: '3',
        tabId: 1,
        timestamp: Date.now(),
        type: 'html',
        target: '#btn',
        previousValue: '<button>Old</button>',
        method: 'DOM.setOuterHTML',
      });

      let sentOuterHTML: unknown = null;
      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockImplementation(async (_target, method, params: any) => {
        if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
        if (method === 'DOM.querySelector') return { nodeId: 42 };
        if (method === 'DOM.setOuterHTML') {
          sentOuterHTML = params?.outerHTML;
          return {};
        }
        return {};
      });

      const res = await undoDevToolsEdit({ tabId: 1 });
      expect(res).toContain('Reverted outerHTML on "#btn" to previous snapshot state.');
      expect(sentOuterHTML).toBe('<button>Old</button>');
      spy.mockRestore();
    });

    it('successfully rolls back style edits via CSS.setStyleTexts', async () => {
      await chrome.storage.local.set({ devtoolsMaxTier: 'T2' });
      cdpSession.pushUndoSnapshot({
        id: '4',
        tabId: 1,
        timestamp: Date.now(),
        type: 'style',
        target: '#box',
        previousValue: 'color: blue;',
        method: 'CSS.setStyleTexts',
      });

      let sentStyleEdits: unknown = null;
      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockImplementation(async (_target, method, params: any) => {
        if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
        if (method === 'DOM.querySelector') return { nodeId: 55 };
        if (method === 'CSS.getInlineStylesForNode') {
          return {
            inlineStyle: {
              styleSheetId: 'sheet-xyz',
              range: { startLine: 0, startColumn: 0, endLine: 0, endColumn: 12 },
              cssText: 'color: red;',
            },
          };
        }
        if (method === 'CSS.setStyleTexts') {
          sentStyleEdits = params?.edits;
          return {};
        }
        return {};
      });

      const res = await undoDevToolsEdit({ tabId: 1 });
      expect(res).toContain('Reverted style edit on "#box" to previous snapshot state.');
      expect(sentStyleEdits).toEqual([
        {
          styleSheetId: 'sheet-xyz',
          range: { startLine: 0, startColumn: 0, endLine: 0, endColumn: 12 },
          text: 'color: blue;',
        },
      ]);
      spy.mockRestore();
    });

    it('honestly reports when element or inline stylesheet is missing for style undo', async () => {
      cdpSession.pushUndoSnapshot({
        id: '5',
        tabId: 1,
        timestamp: Date.now(),
        type: 'style',
        target: '#no-style',
        previousValue: 'margin: 0;',
        method: 'CSS.setStyleTexts',
      });

      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockImplementation(async (_target, method) => {
        if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
        if (method === 'DOM.querySelector') return { nodeId: 99 };
        if (method === 'CSS.getInlineStylesForNode') return {}; // No inline style sheet
        return {};
      });

      const res = await undoDevToolsEdit({ tabId: 1 });
      expect(res).toContain('Failed to undo style edit');
      expect(res).toContain('inline stylesheet not available');
      spy.mockRestore();
    });
  });

  // ── 8. Rate Limiting ────────────────────────────────────────────────────────
  describe('Rate Limiter (Requirement 3c)', () => {
    it('blocks rapid commands exceeding 60 per minute', async () => {
      // Send 60 successful commands
      for (let i = 0; i < 60; i++) {
        await cdpSession.send(1, 'DOM.getDocument', {}, { tier: 'T0', skipHitl: true });
      }
      // The 61st command must hit rate limit
      const limitHit = await cdpSession.send(1, 'DOM.getDocument', {}, { tier: 'T0', skipHitl: true });
      expect(limitHit.success).toBe(false);
      expect(limitHit.error).toContain('RATE_LIMIT_EXCEEDED');
    });
  });

  // ── 9. CDP Result Size Cap & Truncation (COR-02) ─────────────────────────────
  describe('CDP Result Size Cap & Truncation (COR-02)', () => {
    it('truncates oversized CDP string result and attaches informative truncation marker without throwing', () => {
      expect(MAX_RESULT_BYTES).toBe(100 * 1024);
      // Create a 150KB string result
      const largePayload = 'A'.repeat(150 * 1024);
      const truncated = truncateCdpResult(largePayload, 100 * 1024);

      expect(typeof truncated).toBe('string');
      expect((truncated as string).length).toBeLessThan(150 * 1024);
      expect(truncated).toContain('[TRUNCATED: original result was');
      expect(truncated).toContain('bytes truncated to fit 100KB cap');
    });

    it('truncates oversized object body from CDP send without throwing', async () => {
      const largeBody = '<div>' + 'X'.repeat(120 * 1024) + '</div>';
      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockImplementationOnce(async () => ({
        body: largeBody,
        base64Encoded: false,
      }));

      const res = await cdpSession.send<{ body: string; base64Encoded: boolean }>(
        1,
        'Network.getResponseBody',
        { requestId: '123' },
        { tier: 'T1' },
      );

      expect(res.success).toBe(true);
      expect(res.result?.body).toContain('[TRUNCATED: original result was');
      expect(res.result?.body.length).toBeLessThan(largeBody.length);
      spy.mockRestore();
    });

    it('verifies DevTools trimAndWrap correctly encloses output without inverting source and content (SEC-04)', async () => {
      const { readConsole } = await import('./tools');
      const spy = vi.spyOn(chrome.debugger, 'sendCommand').mockResolvedValueOnce({} as any);
      const res = await readConsole({ tabId: 10, isAutonomous: false });
      expect(res).toContain('<untrusted_external_content source="cdp:read_console">');
      expect(res).toContain('</untrusted_external_content>');
      expect(res.startsWith('<untrusted_external_content source="cdp:read_console">')).toBe(true);
      spy.mockRestore();
    });
  });

  // ── 10. Architecture Invariant: No other module calls chrome.debugger ──────
  describe('Architectural Invariant: Single Chokepoint (Requirement 13)', () => {
    it('proves that no file in src/ calls chrome.debugger except cdp-session.ts and test mocks', () => {
      const srcDir = path.resolve(__dirname, '../../../..');
      const violations: string[] = [];

      function checkDir(dir: string) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          const fullPath = path.join(dir, file);
          const stat = fs.statSync(fullPath);
          if (stat.isDirectory()) {
            if (file === 'node_modules' || file === '.git' || file === '.output' || file === '.wxt') continue;
            checkDir(fullPath);
          } else if (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.js')) {
            // Exclude cdp-session.ts, devtools.test.ts, and test-setup.ts
            const normalized = fullPath.replace(/\\/g, '/');
            if (
              normalized.endsWith('devtools/cdp-session.ts') ||
              normalized.endsWith('devtools/devtools.test.ts') ||
              normalized.endsWith('test-setup.ts')
            ) {
              continue;
            }

            const content = fs.readFileSync(fullPath, 'utf-8');
            if (/chrome\.debugger\b/.test(content)) {
              violations.push(normalized);
            }
          }
        }
      }

      checkDir(srcDir);
      expect(violations).toEqual([]);
    });
  });
});
