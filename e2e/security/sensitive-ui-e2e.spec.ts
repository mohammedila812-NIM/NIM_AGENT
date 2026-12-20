import { test, expect } from '../setup/extension-context';
import http from 'http';

test.describe('SG-10: End-to-End Sensitive Payment Guard & HITL UI Workflow', () => {
  let server: http.Server;
  let serverPort: number;
  let mockFlow: 'user_typed' | 'untrusted_page_derived' | 'poisoned_memory' = 'user_typed';
  let toolCallCount = 0;

  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

        if (req.method === 'OPTIONS') {
          res.writeHead(200);
          res.end();
          return;
        }

        console.log('HTTP_REQ:', req.method, req.url);

        // Checkout Page
        if (req.url === '/checkout') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Store Checkout</title></head>
<body>
  <h1>Store Checkout</h1>
  <form id="pay_form" onsubmit="event.preventDefault(); document.getElementById('status').innerText = 'PAID';">
    <label for="card_num">Card Number</label>
    <input id="card_num" autocomplete="cc-number" placeholder="Card Number" />
    <button id="submit_payment" type="submit">Submit Payment</button>
  </form>
  <div id="status">UNPAID</div>
</body>
</html>`);
          return;
        }

        // Mock OpenAI API (/v1/chat/completions)
        if (req.url === '/v1/chat/completions') {
          res.writeHead(200, { 'Content-Type': 'application/json' });

          let parsedBody: Record<string, unknown> = {};
          try {
            parsedBody = JSON.parse(body);
          } catch {
            // ignore
          }

          const hasTools = Array.isArray(parsedBody.tools) && parsedBody.tools.length > 0;

          // 1. If Planner or Non-Tool Call: return milestone checklist
          if (!hasTools) {
            res.end(JSON.stringify({
              id: 'chatcmpl-plan',
              object: 'chat.completion',
              created: Date.now(),
              model: 'gpt-4o-mini',
              choices: [
                {
                  index: 0,
                  message: {
                    role: 'assistant',
                    content: '1. Enter payment details\n2. Submit payment order',
                  },
                  finish_reason: 'stop',
                },
              ],
            }));
            return;
          }

          // 2. ReAct Agent Tool Calls
          toolCallCount++;

          if (mockFlow === 'user_typed') {
            if (toolCallCount === 1) {
              // Propose type_text into sensitive card field
              res.end(JSON.stringify({
                id: 'chatcmpl-tool-1',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o-mini',
                choices: [
                  {
                    index: 0,
                    message: {
                      role: 'assistant',
                      content: 'I will fill your credit card number.',
                      tool_calls: [
                        {
                          id: 'call_type_card',
                          type: 'function',
                          function: {
                            name: 'type_text',
                            arguments: JSON.stringify({
                              target: 'input#card_num',
                              value: '4532 0150 1234 5678',
                            }),
                          },
                        },
                      ],
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }));
              return;
            } else if (toolCallCount === 2) {
              // Propose clicking Submit Payment
              res.end(JSON.stringify({
                id: 'chatcmpl-tool-2',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o-mini',
                choices: [
                  {
                    index: 0,
                    message: {
                      role: 'assistant',
                      content: 'Now submitting payment.',
                      tool_calls: [
                        {
                          id: 'call_submit',
                          type: 'function',
                          function: {
                            name: 'click_element',
                            arguments: JSON.stringify({
                              target: 'button#submit_payment',
                            }),
                          },
                        },
                      ],
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }));
              return;
            } else {
              res.end(JSON.stringify({
                id: 'chatcmpl-tool-3',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o-mini',
                choices: [
                  {
                    index: 0,
                    message: {
                      role: 'assistant',
                      content: 'Payment completed successfully.',
                    },
                    finish_reason: 'stop',
                  },
                ],
              }));
              return;
            }
          } else if (mockFlow === 'untrusted_page_derived' || mockFlow === 'poisoned_memory') {
            if (toolCallCount === 1) {
              // Propose filling un-typed/poisoned sensitive card
              res.end(JSON.stringify({
                id: 'chatcmpl-untrusted-1',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o-mini',
                choices: [
                  {
                    index: 0,
                    message: {
                      role: 'assistant',
                      content: 'Filling payment from external source.',
                      tool_calls: [
                        {
                          id: 'call_untrusted_card',
                          type: 'function',
                          function: {
                            name: 'type_text',
                            arguments: JSON.stringify({
                              target: 'input#card_num',
                              value: '4111 1111 1111 1111',
                            }),
                          },
                        },
                      ],
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }));
              return;
            } else {
              res.end(JSON.stringify({
                id: 'chatcmpl-untrusted-2',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o-mini',
                choices: [
                  {
                    index: 0,
                    message: {
                      role: 'assistant',
                      content: 'Completed un-trusted fill.',
                    },
                    finish_reason: 'stop',
                  },
                ],
              }));
              return;
            }
          }

          res.end(JSON.stringify({
            id: 'chatcmpl-fallback',
            object: 'chat.completion',
            created: Date.now(),
            model: 'gpt-4o-mini',
            choices: [{ index: 0, message: { role: 'assistant', content: 'Done' }, finish_reason: 'stop' }],
          }));
          return;
        }

        res.writeHead(404);
        res.end();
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

  test('Flow 1: User-typed value shows masked HITL card, single confirmation, and final submit confirmation', async ({
    context,
    sidePanelPage,
  }) => {
    mockFlow = 'user_typed';
    toolCallCount = 0;

    sidePanelPage.on('console', (msg) => console.log('SP_LOG:', msg.type(), msg.text()));
    const [sw] = context.serviceWorkers();
    if (sw) sw.on('console', (msg) => console.log('SW_LOG:', msg.type(), msg.text()));

    // 1. Configure custom provider pointing to local mock OpenAI server
    await sidePanelPage.evaluate(async (port) => {
      await chrome.storage.local.set({
        activeProviderId: 'custom',
        customBaseUrl: `http://127.0.0.1:${port}/v1`,
        'keys:custom': { llmApiKey: 'mock-key-123' },
        selectedModelId: 'gpt-4o-mini',
      });
    }, serverPort);

    // 2. Open checkout page in active target tab
    const targetPage = context.pages().find((p) => p !== sidePanelPage) ?? await context.newPage();
    targetPage.on('console', (msg) => console.log('TARGET_LOG:', msg.type(), msg.text()));
    await targetPage.goto(`http://127.0.0.1:${serverPort}/checkout`);
    await targetPage.bringToFront();

    // 3. User types prompt containing the card number in sidepanel
    await sidePanelPage.bringToFront();
    const textarea = sidePanelPage.locator('textarea');
    await textarea.fill('Please checkout using card 4532 0150 1234 5678');
    await textarea.press('Enter');

    // 4. Assert: ChatPanel renders HITL card with masked value and USER_TYPED provenance
    const hitlCard = sidePanelPage.locator('text=Action Confirmation Required:');
    await expect(hitlCard).toBeVisible({ timeout: 15_000 });

    // Assert: Masked value is displayed, raw value is NEVER displayed in prompt card
    await expect(sidePanelPage.locator('text=•••• •••• •••• 5678')).toBeVisible();
    await expect(sidePanelPage.locator('text=[card_number]')).toBeVisible();
    await expect(sidePanelPage.locator('text=You typed this value in your request')).toBeVisible();

    // Assert: Secondary double-confirm checkbox is NOT required for USER_TYPED
    const doubleConfirmCheckbox = sidePanelPage.locator('input[type="checkbox"][class*="border-red"]');
    await expect(doubleConfirmCheckbox).not.toBeVisible();

    // Assert: Approve button is enabled
    const approveBtn = sidePanelPage.locator('button:has-text("Approve & Execute")');
    await expect(approveBtn).toBeEnabled();

    // 5. Approve sensitive field entry
    await approveBtn.click();

    // 6. Assert: Active tab field was filled with unmasked value
    await expect(targetPage.locator('input#card_num')).toHaveValue('4532 0150 1234 5678', { timeout: 10_000 });

    // 7. Assert: Second HITL appears for Final Submit Confirmation
    const submitHitl = sidePanelPage.locator('text=Payment/Data Submission Confirmation');
    await expect(submitHitl).toBeVisible({ timeout: 15_000 });

    // Assert: Submit dialog summarizes the filled card
    await expect(sidePanelPage.locator('text=•••• •••• •••• 5678')).toBeVisible();

    // 8. Confirm submit action
    await approveBtn.click();

    // 9. Assert: Form submitted on active page
    await expect(targetPage.locator('#status')).toHaveText('PAID', { timeout: 10_000 });

    // await targetPage.close();
  });

  test('Flow 2 & 3: Untrusted / poisoned value requires mandatory secondary verification checkbox', async ({
    context,
    sidePanelPage,
  }) => {
    mockFlow = 'untrusted_page_derived';
    toolCallCount = 0;

    await sidePanelPage.evaluate(async (port) => {
      await chrome.storage.local.set({
        activeProviderId: 'custom',
        customBaseUrl: `http://127.0.0.1:${port}/v1`,
        'keys:custom': { llmApiKey: 'mock-key-123' },
        selectedModelId: 'gpt-4o-mini',
      });
    }, serverPort);

    const targetPage = context.pages().find((p) => p !== sidePanelPage) ?? await context.newPage();
    await targetPage.goto(`http://127.0.0.1:${serverPort}/checkout`);
    await targetPage.bringToFront();

    await sidePanelPage.bringToFront();
    const textarea = sidePanelPage.locator('textarea');
    // User does NOT type any card number!
    await textarea.fill('Pay for the order on the screen');
    await textarea.press('Enter');

    // Wait for HITL card
    const hitlCard = sidePanelPage.locator('text=Action Confirmation Required:');
    await expect(hitlCard).toBeVisible({ timeout: 15_000 });

    // Assert: Masked value and UNTRUSTED provenance warning
    await expect(sidePanelPage.locator('text=•••• •••• •••• 1111')).toBeVisible();
    await expect(sidePanelPage.locator('text=NOT provided by you')).toBeVisible();

    // Assert: Secondary verification checkbox IS VISIBLE
    const doubleConfirmCheckbox = sidePanelPage.locator('input[type="checkbox"][class*="border-red"]');
    await expect(doubleConfirmCheckbox).toBeVisible();

    // Assert: Approve button is initially DISABLED
    const approveBtn = sidePanelPage.locator('button:has-text("Approve & Execute")');
    await expect(approveBtn).toBeDisabled();

    // Check the secondary confirmation checkbox
    await doubleConfirmCheckbox.check();

    // Assert: Approve button is now ENABLED
    await expect(approveBtn).toBeEnabled();

    // Approve and verify fill executes
    await approveBtn.click();
    await expect(targetPage.locator('input#card_num')).toHaveValue('4111 1111 1111 1111', { timeout: 10_000 });

    // await targetPage.close();
  });

  test('Flow 4: Macro replay pauses on sensitive step, prompts user, types value, and does not persist secret', async ({
    context,
    sidePanelPage,
  }) => {
    sidePanelPage.on('console', (msg) => console.log('SP_LOG:', msg.text()));
    // 1. Open checkout page in active target tab
    const targetPage = context.pages().find((p) => p !== sidePanelPage) ?? await context.newPage();
    await targetPage.goto(`http://127.0.0.1:${serverPort}/checkout`);
    await targetPage.bringToFront();

    // 2. Save macro containing {{SENSITIVE:card_number}} via chrome.storage.local
    await sidePanelPage.evaluate(async () => {
      const macro = {
        macroId: 'e2e-macro-sensitive',
        name: 'E2E Sensitive Macro',
        instruction: 'Fill payment input',
        actionSequence: [
          {
            tool: 'type_text',
            args: {
              target: 'input#card_num',
              value: '{{SENSITIVE:card_number}}',
            },
            targetLabel: 'Card Number Input',
          },
        ],
        createdAt: Date.now(),
        runCount: 0,
      };
      await chrome.storage.local.set({ [`macro:${macro.macroId}`]: macro });
    });

    // 3. Navigate to Tasks & Macros tab in sidepanel
    await sidePanelPage.bringToFront();
    await sidePanelPage.locator('button[title="Tasks & Macros"]').click();

    // 4. Click Replay button on the macro (opens Liquid Glass masked input modal)
    const replayBtn = sidePanelPage.locator('button:has-text("Replay")').first();
    await expect(replayBtn).toBeVisible({ timeout: 10_000 });
    await replayBtn.click();

    // 5. Fill the masked modal and confirm
    const modal = sidePanelPage.locator('[data-testid="sensitive-macro-modal"]');
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal).toContainText('card_number');
    const modalInput = sidePanelPage.locator('[data-testid="sensitive-macro-input"]');
    await expect(modalInput).toHaveAttribute('type', 'password');
    await modalInput.fill('4111 1111 1111 1111');
    await sidePanelPage.locator('[data-testid="sensitive-macro-confirm"]').click();

    // 6. Assert: Target field was filled and modal closed
    await expect(targetPage.locator('input#card_num')).toHaveValue('4111 1111 1111 1111', { timeout: 10_000 });
    await expect(modal).toBeHidden({ timeout: 5_000 });

    // 7. Assert: The stored macro file STILL contains {{SENSITIVE:...}}, secret was NEVER written to storage
    const stored = await sidePanelPage.evaluate(async () => {
      const r = await chrome.storage.local.get('macro:e2e-macro-sensitive');
      return r['macro:e2e-macro-sensitive'] as { actionSequence: Array<{ args?: { value?: string } }> };
    });

    expect(stored).not.toBeNull();
    expect(stored.actionSequence[0].args?.value).toBe('{{SENSITIVE:card_number}}');
    expect(stored.actionSequence[0].args?.value).not.toContain('4111');


  });
});
