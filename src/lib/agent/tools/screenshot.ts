/**
 * Capture the active tab viewport as a base64 PNG with sensitive-input masking.
 * Ensures credit card numbers, passwords, CVVs, and sensitive fields are visually redacted
 * before screenshots reach vision models, multimodal transcripts, or storage.
 */

export interface MaskResult {
  maskedCount: number;
  hasUnmaskableFrame: boolean;
  unmaskableReason?: string;
}

export async function applySensitiveMasks(tabId: number): Promise<MaskResult> {
  if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript) {
    return { maskedCount: 0, hasUnmaskableFrame: false };
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        function deepCollect(root: Document | ShadowRoot | Element): Element[] {
          const out: Element[] = [];
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
          let node = walker.nextNode() as Element | null;
          while (node) {
            out.push(node);
            if (node.shadowRoot) {
              out.push(...deepCollect(node.shadowRoot));
            }
            if (node.tagName === 'IFRAME') {
              try {
                const frameDoc = (node as HTMLIFrameElement).contentDocument;
                if (frameDoc) {
                  out.push(...deepCollect(frameDoc));
                }
              } catch {
                // Cross-origin iframe
              }
            }
            node = walker.nextNode() as Element | null;
          }
          return out;
        }

        // Check for unmaskable cross-origin payment iframes
        let hasUnmaskableFrame = false;
        let unmaskableReason = '';
        const iframes = Array.from(document.querySelectorAll('iframe'));
        for (const f of iframes) {
          let isCrossOrigin = false;
          try {
            if (!f.contentDocument) isCrossOrigin = true;
          } catch {
            isCrossOrigin = true;
          }
          if (isCrossOrigin) {
            const desc = `${f.src || ''} ${f.id || ''} ${f.name || ''} ${f.className || ''} ${f.title || ''}`.toLowerCase();
            if (/(?:stripe|paypal|braintree|adyen|checkout|payment|card|token|pay)/i.test(desc)) {
              hasUnmaskableFrame = true;
              unmaskableReason = `Cross-origin payment iframe detected (${f.src || 'untrusted origin'})`;
              break;
            }
          }
        }

        const allElements = deepCollect(document);
        let maskedCount = 0;

        for (const el of allElements) {
          const tag = el.tagName?.toUpperCase();
          if (tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable) {
            const inputEl = el as HTMLInputElement;
            const val = (inputEl.value || el.textContent || '').trim();
            if (!val) continue;

            const auto = (inputEl.getAttribute?.('autocomplete') || '').toLowerCase();
            const name = (inputEl.name || '').toLowerCase();
            const id = (inputEl.id || '').toLowerCase();
            const placeholder = (inputEl.placeholder || '').toLowerCase();
            const aria = (inputEl.getAttribute?.('aria-label') || '').toLowerCase();
            const type = (inputEl.type || '').toLowerCase();

            const desc = `${auto} ${name} ${id} ${placeholder} ${aria} ${type}`;
            const isSensitive =
              type === 'password' ||
              /(?:card|cc[-_\s]?num|cvv|cvc|expir|routing|bank[-_\s]?acc|iban|swift|upi|vpa|wallet|ssn|pass)/i.test(desc) ||
              /^(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|(?:[0-9]{4}[-\s]?){3}[0-9]{4})$/.test(val.replace(/\s+/g, '')) ||
              /^0x[a-fA-F0-9]{40}$/.test(val);

            if (isSensitive) {
              const overlay = document.createElement('div');
              overlay.className = 'nim-sensitive-overlay-mask';
              const rect = el.getBoundingClientRect();
              overlay.style.position = 'fixed';
              overlay.style.left = `${rect.left}px`;
              overlay.style.top = `${rect.top}px`;
              overlay.style.width = `${rect.width}px`;
              overlay.style.height = `${rect.height}px`;
              overlay.style.backgroundColor = '#000000';
              overlay.style.color = '#ffffff';
              overlay.style.zIndex = '2147483647';
              overlay.style.display = 'flex';
              overlay.style.alignItems = 'center';
              overlay.style.justifyContent = 'center';
              overlay.style.fontSize = '12px';
              overlay.style.fontWeight = 'bold';
              overlay.style.fontFamily = 'monospace';
              overlay.style.pointerEvents = 'none';
              overlay.style.boxSizing = 'border-box';
              overlay.style.border = '2px solid #ef4444';
              overlay.textContent = '[REDACTED SENSITIVE]';

              (el.ownerDocument?.body || document.body).appendChild(overlay);
              el.setAttribute('data-nim-masked', 'true');
              maskedCount++;
            }
          }
        }

        return { maskedCount, hasUnmaskableFrame, unmaskableReason };
      },
    });

    return results[0]?.result ?? { maskedCount: 0, hasUnmaskableFrame: true, unmaskableReason: 'Mask script returned no result' };
  } catch {
    // Fail closed: refuse screenshot capture if sensitive masking failed
    return { maskedCount: 0, hasUnmaskableFrame: true, unmaskableReason: 'Failed to apply sensitive field masks before screenshot' };
  }
}

export async function removeSensitiveMasks(tabId: number): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript) {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        function clearMasksInRoot(root: Document | ShadowRoot): void {
          root.querySelectorAll('.nim-sensitive-overlay-mask').forEach((el) => el.remove());
          root.querySelectorAll('[data-nim-masked]').forEach((el) => el.removeAttribute('data-nim-masked'));
          const all = Array.from(root.querySelectorAll('*'));
          for (const node of all) {
            if (node.shadowRoot) {
              clearMasksInRoot(node.shadowRoot);
            }
          }
        }
        clearMasksInRoot(document);
        document.querySelectorAll('iframe').forEach((f) => {
          try {
            if (f.contentDocument) clearMasksInRoot(f.contentDocument);
          } catch { /* ignore cross-origin */ }
        });
      },
    });
  } catch {
    // Tab may have closed or navigated
  }
}

/** Capture the active tab viewport as a base64 PNG with sensitive overlays applied and restored. */
export async function captureViewport(targetTabId?: number): Promise<string> {
  let tabId = targetTabId;
  let windowId: number | undefined;
  if (typeof chrome !== 'undefined' && chrome.tabs) {
    try {
      if (tabId) {
        const tab = await chrome.tabs.get(tabId);
        windowId = tab?.windowId;
      } else {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        tabId = tab?.id;
        windowId = tab?.windowId;
      }
    } catch { /* ignore */ }
  }

  if (tabId) {
    const maskResult = await applySensitiveMasks(tabId);
    if (maskResult.hasUnmaskableFrame) {
      await removeSensitiveMasks(tabId);
      throw new Error(`VISION_CAPTURE_SKIPPED: ${maskResult.unmaskableReason || 'Cross-origin payment iframe detected on page'}. Vision capture is skipped while sensitive payment frames are present.`);
    }
  } else {
    throw new Error('VISION_CAPTURE_SKIPPED: Unable to resolve target tab for sensitive field masking.');
  }

  try {
    return await new Promise((resolve, reject) => {
      const cb = (dataUrl: string) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (!dataUrl) {
          reject(new Error('Failed to capture tab screenshot'));
        } else {
          resolve(dataUrl);
        }
      };
      if (windowId !== undefined) {
        chrome.tabs.captureVisibleTab(windowId, { format: 'png' }, cb);
      } else {
        chrome.tabs.captureVisibleTab({ format: 'png' }, cb);
      }
    });
  } finally {
    if (tabId) {
      await removeSensitiveMasks(tabId);
    }
  }
}
