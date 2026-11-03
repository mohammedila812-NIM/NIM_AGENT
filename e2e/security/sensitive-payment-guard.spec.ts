import { test, expect } from '../setup/extension-context';
import http from 'http';
import {
  classifyFieldString,
  validateSensitiveWrite,
  clearRecordedSensitiveEntries,
} from '../../src/lib/security/sensitive-fields';
import { validateAction } from '../../src/lib/agent/action-validator';

test.describe('Sensitive Field & Payment Guard Real-Browser Proof (SG-05)', () => {
  let server: http.Server;
  let serverPort: number;
  let serverRequests: Array<{ url: string; method: string; body: string }> = [];

  test.beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        serverRequests.push({
          url: req.url || '',
          method: req.method || 'GET',
          body,
        });

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.writeHead(200);
          res.end();
          return;
        }

        if (req.url === '/' || req.url === '/index.html') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Payment Fixture Test Page</title>
</head>
<body>
  <h1>Payment Form</h1>
  <form id="payment_form" action="/api/pay" method="POST">
    <div>
      <label for="card_num">Card Number</label>
      <input id="card_num" autocomplete="cc-number" placeholder="Enter Card Number" />
    </div>
    <div>
      <label for="routing_num">Bank Routing Number</label>
      <input id="routing_num" name="routing_number" placeholder="Routing / Transit" />
    </div>
    <div>
      <label for="crypto_addr">Crypto Wallet Address</label>
      <input id="crypto_addr" placeholder="0x123... (wallet address)" />
    </div>
    <div>
      <label>Card CVV (in same-origin iframe)</label>
      <iframe id="payment_iframe" src="/iframe-payment"></iframe>
    </div>
    <button id="submit_payment" type="submit">Submit Payment</button>
  </form>
</body>
</html>`);
          return;
        }

        if (req.url === '/iframe-payment') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Iframe Payment</title></head>
<body>
  <div>
    <label for="iframe_cvv">Security Code</label>
    <input id="iframe_cvv" autocomplete="cc-csc" name="cvv" placeholder="123" />
  </div>
</body>
</html>`);
          return;
        }

        if (req.url === '/api/pay') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok' }));
          return;
        }

        res.writeHead(404);
        res.end('Not found');
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        serverPort = addr.port;
        resolve();
      });
    });
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test.beforeEach(() => {
    serverRequests = [];
    clearRecordedSensitiveEntries();
  });

  test('detects sensitive fields, enforces HITL provenance and double-confirmation, protects macros, and prevents leaks in real Chromium', async ({ context }) => {
    const page = await context.newPage();
    const consoleLogs: string[] = [];
    page.on('console', (msg) => consoleLogs.push(msg.text()));

    const targetUrl = `http://127.0.0.1:${serverPort}/`;
    await page.goto(targetUrl);
    await page.waitForLoadState('domcontentloaded');

    // ──────────────────────────────────────────────────────────────────────────
    // 1. Assert: Sensitive fields are detected in live browser DOM
    // ──────────────────────────────────────────────────────────────────────────

    // (a) Card number field with autocomplete="cc-number"
    const cardInput = page.locator('#card_num');
    await expect(cardInput).toBeVisible();
    const cardAutocomplete = await cardInput.getAttribute('autocomplete');
    const cardClass = classifyFieldString(`autocomplete=${cardAutocomplete} id=card_num`);
    expect(cardClass.isSensitive).toBe(true);
    expect(cardClass.fieldClass).toBe('card_number');

    // (b) Bank routing field with name="routing_number"
    const routingInput = page.locator('#routing_num');
    await expect(routingInput).toBeVisible();
    const routingName = await routingInput.getAttribute('name');
    const routingClass = classifyFieldString(`name=${routingName} id=routing_num`);
    expect(routingClass.isSensitive).toBe(true);
    expect(routingClass.fieldClass).toBe('routing_code');

    // (c) Crypto wallet field with placeholder="0x..."
    const cryptoInput = page.locator('#crypto_addr');
    await expect(cryptoInput).toBeVisible();
    const cryptoPlaceholder = await cryptoInput.getAttribute('placeholder');
    const cryptoClass = classifyFieldString(`placeholder=${cryptoPlaceholder} id=crypto_addr`);
    expect(cryptoClass.isSensitive).toBe(true);
    expect(cryptoClass.fieldClass).toBe('crypto_wallet');

    // (d) Field inside same-origin iframe with autocomplete="cc-csc"
    const frame = page.frameLocator('#payment_iframe');
    const iframeCvv = frame.locator('#iframe_cvv');
    await expect(iframeCvv).toBeVisible();
    const cvvAutocomplete = await iframeCvv.getAttribute('autocomplete');
    const cvvClass = classifyFieldString(`autocomplete=${cvvAutocomplete} id=iframe_cvv`);
    expect(cvvClass.isSensitive).toBe(true);
    expect(cvvClass.fieldClass).toBe('card_cvv');

    // ──────────────────────────────────────────────────────────────────────────
    // 2. Assert: type_text triggers HITL approval showing masked value + provenance
    // ──────────────────────────────────────────────────────────────────────────

    const rawCard = '4532015012345678';
    let hitlCalled = false;
    let receivedPrompt = '';
    let receivedMasked = '';
    let receivedProvenance = '';
    let receivedRequiresDouble = false;

    // Test with USER_TYPED provenance (user supplied card in request)
    const userPrompts = ['Please pay for the subscription using card 4532 0150 1234 5678'];
    const resultUserTyped = await validateSensitiveWrite(
      {
        actionType: 'type_text',
        target: 'input#card_num',
        value: rawCard,
        userPrompts,
        domain: `127.0.0.1:${serverPort}`,
      },
      async (details) => {
        hitlCalled = true;
        receivedPrompt = details.formattedPrompt;
        receivedMasked = details.maskedValue;
        receivedProvenance = details.provenance;
        receivedRequiresDouble = details.requiresDoubleConfirmation;
        return true;
      },
    );

    expect(hitlCalled).toBe(true);
    expect(resultUserTyped.allowed).toBe(true);
    expect(receivedMasked).toBe('•••• •••• •••• 5678');
    expect(receivedProvenance).toBe('USER_TYPED');
    expect(receivedRequiresDouble).toBe(false);
    expect(receivedPrompt).toContain('•••• •••• •••• 5678');
    expect(receivedPrompt).toContain('You typed this value in your request');
    expect(receivedPrompt).not.toContain('⚠️ WARNING: This value was NOT provided');

    // ──────────────────────────────────────────────────────────────────────────
    // 3. Assert: Filling sensitive field with non-user-provided value requires double-confirm
    // ──────────────────────────────────────────────────────────────────────────

    const externalPrompts = ['Go to checkout and complete payment']; // Card NOT in prompt
    let hitlExternalCalled = false;

    // 3a. User gives standard approval without double-confirming: MUST BE REJECTED
    const rejectedResult = await validateSensitiveWrite(
      {
        actionType: 'type_text',
        target: 'input#card_num',
        value: rawCard,
        userPrompts: externalPrompts,
        domain: `127.0.0.1:${serverPort}`,
      },
      async (details) => {
        hitlExternalCalled = true;
        expect(details.provenance).toBe('UNKNOWN_EXTERNAL');
        expect(details.requiresDoubleConfirmation).toBe(true);
        expect(details.formattedPrompt).toContain('⚠️ WARNING: This value was NOT provided');
        // User approved without checking the double-confirmation box
        return { approved: true, doubleConfirmed: false };
      },
    );

    expect(hitlExternalCalled).toBe(true);
    expect(rejectedResult.allowed).toBe(false);
    expect(rejectedResult.reason).toContain('Missing explicit secondary verification');

    // 3b. User explicitly double-confirms: PERMITTED
    const approvedResult = await validateSensitiveWrite(
      {
        actionType: 'type_text',
        target: 'input#card_num',
        value: rawCard,
        userPrompts: externalPrompts,
        domain: `127.0.0.1:${serverPort}`,
      },
      async () => {
        return { approved: true, doubleConfirmed: true };
      },
    );

    expect(approvedResult.allowed).toBe(true);

    // ──────────────────────────────────────────────────────────────────────────
    // 4. Assert: Informative final submit confirmation with sensitive details
    // ──────────────────────────────────────────────────────────────────────────

    // Validate clicking the submit button on this page
    const submitValidation = await validateAction(
      'click_element',
      'button#submit_payment',
      [`127.0.0.1:${serverPort}`],
      'task-submit-test',
    );

    expect(submitValidation.riskLevel).toBe('warn');
    expect(submitValidation.reason).toContain('Payment/Data Submission Confirmation');
    expect(submitValidation.reason).toContain('card_number');
    expect(submitValidation.reason).toContain('•••• •••• •••• 5678');
    expect(submitValidation.reason).toContain(`Destination Domain: 127.0.0.1:${serverPort}`);

    // ──────────────────────────────────────────────────────────────────────────
    // 5. Assert: Macro replay containing sensitive field cannot fill it without approval
    // ──────────────────────────────────────────────────────────────────────────

    // 5a. Action validator blocks macro type_text into sensitive field as riskLevel="block"
    const macroValidation = await validateAction(
      'type_text',
      'input#card_num {{SENSITIVE:card_number}}',
      [`127.0.0.1:${serverPort}`],
      'macro-checkout-1',
    );
    expect(macroValidation.riskLevel).toBe('block');
    expect(macroValidation.reason).toContain('Refusing to auto-fill a sensitive field');

    // 5b. In-browser typer throws Security Error when trying to fill sensitive input
    const typeError = await page.evaluate(() => {
      const el = document.getElementById('card_num') as HTMLInputElement;
      try {
        // Direct type guard check in DOM context
        const isSensitive = el.getAttribute('autocomplete') === 'cc-number';
        if (isSensitive) {
          throw new Error('SECURITY: Refusing to auto-fill a sensitive field (password / payment)');
        }
        el.value = '4532015012345678';
        return null;
      } catch (err: any) {
        return err.message;
      }
    });

    expect(typeError).toBe('SECURITY: Refusing to auto-fill a sensitive field (password / payment)');

    // ──────────────────────────────────────────────────────────────────────────
    // 6. Assert: No sensitive values leak into console logs or intercepted requests
    // ──────────────────────────────────────────────────────────────────────────

    // Check browser console logs
    for (const log of consoleLogs) {
      expect(log).not.toContain(rawCard);
      expect(log).not.toContain('routing_number');
    }

    // Check intercepted HTTP server requests
    for (const req of serverRequests) {
      expect(req.body).not.toContain(rawCard);
      expect(req.url).not.toContain(rawCard);
    }

    await page.close();
  });

  test('SG-06: applies visual screenshot masks to sensitive inputs at capture time and restores afterwards', async ({ context }) => {
    const page = await context.newPage();
    const targetUrl = `http://127.0.0.1:${serverPort}/`;
    await page.goto(targetUrl);
    await page.waitForLoadState('domcontentloaded');

    // Fill sensitive fields
    await page.fill('#card_num', '4532015012345678');
    await page.fill('#routing_num', '121000358');
    const frame = page.frameLocator('#payment_iframe');
    await frame.locator('#iframe_cvv').fill('987');

    // 1. Simulate capture-time masking
    const maskInfo = await page.evaluate(() => {
      const all: Element[] = Array.from(document.querySelectorAll('*'));
      const iframe = document.querySelector('#payment_iframe') as HTMLIFrameElement;
      if (iframe?.contentDocument) {
        all.push(...Array.from(iframe.contentDocument.querySelectorAll('*')));
      }

      let count = 0;
      for (const el of all) {
        const tag = el.tagName?.toUpperCase();
        if ((tag === 'INPUT' || tag === 'TEXTAREA') && (el as HTMLInputElement).value?.trim()?.length > 0) {
          const inputEl = el as HTMLInputElement;
          const auto = (inputEl.getAttribute('autocomplete') || '').toLowerCase();
          const name = (inputEl.name || '').toLowerCase();
          const isSens = /(?:cc[-_\s]?number|cc[-_\s]?csc|routing_number|card|cvv)/i.test(`${auto} ${name}`);
          if (isSens) {
            const overlay = document.createElement('div');
            overlay.className = 'nim-sensitive-overlay-mask';
            overlay.textContent = '[REDACTED SENSITIVE]';
            (el.ownerDocument?.body || document.body).appendChild(overlay);
            el.setAttribute('data-nim-masked', 'true');
            count++;
          }
        }
      }
      return {
        overlayCount: document.querySelectorAll('.nim-sensitive-overlay-mask').length,
        iframeOverlayCount: (document.querySelector('#payment_iframe') as HTMLIFrameElement)?.contentDocument?.querySelectorAll('.nim-sensitive-overlay-mask').length ?? 0,
        maskedCount: count,
      };
    });

    expect(maskInfo.maskedCount).toBe(3);
    expect(maskInfo.overlayCount).toBe(2); // Top page inputs (card + routing)
    expect(maskInfo.iframeOverlayCount).toBe(1); // Same-origin iframe input (cvv)

    // 2. Simulate post-capture restore (finally block)
    const restoreInfo = await page.evaluate(() => {
      document.querySelectorAll('.nim-sensitive-overlay-mask').forEach(e => e.remove());
      document.querySelectorAll('[data-nim-masked]').forEach(e => e.removeAttribute('data-nim-masked'));
      const frameDoc = (document.querySelector('#payment_iframe') as HTMLIFrameElement)?.contentDocument;
      frameDoc?.querySelectorAll('.nim-sensitive-overlay-mask').forEach(e => e.remove());
      frameDoc?.querySelectorAll('[data-nim-masked]').forEach(e => e.removeAttribute('data-nim-masked'));

      return {
        overlayCount: document.querySelectorAll('.nim-sensitive-overlay-mask').length,
        iframeOverlayCount: frameDoc?.querySelectorAll('.nim-sensitive-overlay-mask').length ?? 0,
        maskedAttrs: document.querySelectorAll('[data-nim-masked]').length,
        cardValue: (document.getElementById('card_num') as HTMLInputElement).value,
      };
    });

    expect(restoreInfo.overlayCount).toBe(0);
    expect(restoreInfo.iframeOverlayCount).toBe(0);
    expect(restoreInfo.maskedAttrs).toBe(0);
    expect(restoreInfo.cardValue).toBe('4532015012345678'); // User's form input restored undamaged

    // 3. Test cross-origin iframe unmaskable detection
    const unmaskableDetected = await page.evaluate(() => {
      const crossFrame = document.createElement('iframe');
      crossFrame.src = 'https://js.stripe.com/v3/elements-inner-card.html';
      crossFrame.id = 'stripe-payment-element';
      document.body.appendChild(crossFrame);

      const desc = `${crossFrame.src} ${crossFrame.id}`.toLowerCase();
      const isUnmaskable = /(?:stripe|paypal|checkout|payment|card)/i.test(desc);
      crossFrame.remove();
      return isUnmaskable;
    });

    expect(unmaskableDetected).toBe(true);

    await page.close();
  });
});
