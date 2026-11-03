import { describe, it, expect, beforeEach } from 'vitest';
import { saveCheckpoint, loadCheckpoint, type AgentCheckpoint } from '../agent/checkpoint';
import { writeTurn, readTurns } from '../agent/session-store';
import { generatePlaywrightTypeScript, generatePlaywrightPython } from '../export/playwright-generator';
import { appendSecurityEvent, loadSecurityLog, clearSecurityLog } from './audit-log';
import { saveMacro, loadMacro, type Macro } from '../storage/tasks';

describe('SG-04: Sensitive Value Redaction Across All Sinks', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    await clearSecurityLog();
  });

  it('Sink 2: redacts sensitive values in checkpoints before saving to chrome.storage.local', async () => {
    const cp: AgentCheckpoint = {
      version: 1,
      taskId: 'task-redact-cp',
      status: 'running',
      currentStepIndex: 1,
      originalIntent: 'Pay checkout',
      taskScopeDomains: ['checkout.example.com'],
      transcript: [
        { role: 'user', content: 'Checkout with card 4532015012345678' },
        { role: 'assistant', content: 'Typing card details' },
        { role: 'tool', tool_call_id: 'tc-1', content: 'Typed "4532015012345678" into "input#card"' },
      ],
      actionLog: [
        {
          action: {
            tool: 'type_text',
            target: 'input#card-number',
            value: '4532015012345678',
          } as any,
          timestamp: Date.now(),
        },
      ],
      timestamp: Date.now(),
    };

    await saveCheckpoint(cp);
    const loaded = await loadCheckpoint('task-redact-cp');
    expect(loaded).not.toBeNull();

    // Plaintext card number MUST NOT be present in checkpoint storage
    const rawStorage = JSON.stringify(loaded);
    expect(rawStorage).not.toContain('4532015012345678');
    expect(rawStorage).toContain('•••• •••• •••• 5678');
  });

  it('Sink 3: redacts sensitive values in session-store before saving to session storage', async () => {
    await writeTurn('task-session-redact', {
      step: 1,
      tool: 'type_text',
      content: 'Successfully entered bank routing 121000358 account 9948201',
    });

    const turns = await readTurns('task-session-redact');
    expect(turns.length).toBe(1);
    expect(turns[0].content).not.toContain('121000358');
    expect(turns[0].content).toContain('[REDACTED_SENSITIVE]');
  });

  it('Sink 4: replaces sensitive values with environment variable in Playwright export', () => {
    const tsCode = generatePlaywrightTypeScript([
      {
        action: {
          type: 'type_text',
          target: '#card-number',
          value: '4532015012345678',
        },
      },
      {
        action: {
          type: 'type_text',
          target: '#normal-username',
          value: 'alice_smith',
        },
      },
    ]);

    expect(tsCode).not.toContain('4532015012345678');
    expect(tsCode).toContain('process.env.PAYMENT_SECRET');
    expect(tsCode).toContain('alice_smith'); // Non-sensitive value preserved

    const pyCode = generatePlaywrightPython([
      {
        action: {
          type: 'type_text',
          target: 'input[name="cvv"]',
          value: '888',
        },
      },
    ]);

    expect(pyCode).not.toContain("'888'");
    expect(pyCode).toContain("os.environ.get('PAYMENT_SECRET'");
  });

  it('Sink 5: sanitizes sensitive values in audit logs', async () => {
    await appendSecurityEvent({
      type: 'action_warned',
      action: 'type_text -> input#card: 4532015012345678',
      reason: 'Entered payment card 4532015012345678',
      userApproved: true,
    });

    const logs = await loadSecurityLog();
    expect(logs.length).toBe(1);
    const rawLog = JSON.stringify(logs[0]);
    expect(rawLog).not.toContain('4532015012345678');
  });

  it('Sink 6: replaces sensitive values with placeholders when saving macros', async () => {
    const macro: Macro = {
      macroId: 'm-redact-test',
      name: 'Checkout Macro',
      instruction: 'Fill checkout form',
      runCount: 0,
      createdAt: Date.now(),
      actionSequence: [
        {
          tool: 'type_text',
          args: {
            selector: 'input#card_number',
            text: '4532015012345678',
          },
          targetLabel: 'Card Number',
        },
        {
          tool: 'type_text',
          args: {
            selector: 'input#first_name',
            text: 'John',
          },
          targetLabel: 'First Name',
        },
      ],
    };

    await saveMacro(macro);
    const loaded = await loadMacro('m-redact-test');
    expect(loaded).not.toBeNull();

    const cardStep = loaded!.actionSequence[0];
    expect(cardStep.args?.text).toBe('{{SENSITIVE:card_number}}');

    const nameStep = loaded!.actionSequence[1];
    expect(nameStep.args?.text).toBe('John'); // Non-sensitive value preserved
  });
});
