import { describe, it, expect, beforeEach } from 'vitest';
import { executeMacro } from './macro-executor';
import { saveMacro, loadMacro, deleteMacro, listMacros, type Macro } from '../storage/tasks';

describe('Deterministic Macro Executor', () => {
  const testMacro: Macro = {
    macroId: 'test-macro-checkout',
    name: 'Quick Search & Click',
    instruction: 'Search for laptops and click the first result',
    actionSequence: [
      {
        tool: 'navigate_to',
        args: { url: 'https://example.com/search?q=laptop' },
        reasoning: 'Navigate to search page',
      },
      {
        tool: 'wait_for',
        args: { ms: 50 },
        reasoning: 'Wait for results to render',
      },
      {
        tool: 'scroll_page',
        args: { direction: 'down', pixels: 300 },
        reasoning: 'Scroll down to view items',
      },
    ],
    createdAt: Date.now(),
    runCount: 0,
  };

  beforeEach(async () => {
    const all = await listMacros();
    for (const m of all) {
      await deleteMacro(m.macroId);
    }
  });

  it('saves and loads enriched MacroAction sequences with targetLabel', async () => {
    await saveMacro(testMacro);
    const loaded = await loadMacro('test-macro-checkout');
    expect(loaded).not.toBeNull();
    expect(loaded?.name).toBe('Quick Search & Click');
    expect(loaded?.actionSequence).toHaveLength(3);
    expect(loaded?.actionSequence[0].tool).toBe('navigate_to');
  });

  it('executes a clean deterministic macro and tracks completed steps', async () => {
    await saveMacro(testMacro);

    const stepStarts: number[] = [];
    const stepCompletes: number[] = [];

    const result = await executeMacro(testMacro, 1, {
      onStepStart: (step) => stepStarts.push(step),
      onStepComplete: (step) => stepCompletes.push(step),
    });

    expect(result.success).toBe(true);
    expect(result.stepsCompleted).toBe(3);
    expect(result.totalSteps).toBe(3);
    expect(result.tokensUsed).toBe(0); // 0 tokens for clean deterministic run!
    expect(stepStarts).toEqual([1, 2, 3]);
    expect(stepCompletes).toEqual([1, 2, 3]);

    // Check that runCount was incremented
    const updated = await loadMacro('test-macro-checkout');
    expect(updated?.runCount).toBe(1);
  });

  it('blocks destructive actions during macro replay via action-validator', async () => {
    const dangerousMacro: Macro = {
      macroId: 'danger-macro',
      name: 'Dangerous Action Macro',
      instruction: 'Delete all user accounts',
      actionSequence: [
        {
          tool: 'click_element',
          args: { target: '1' },
          targetLabel: 'Delete All Account Data Permanently',
          reasoning: 'Purge all data',
        },
      ],
      createdAt: Date.now(),
      runCount: 0,
    };

    const result = await executeMacro(dangerousMacro, 1);
    expect(result.success).toBe(false);
    expect(result.stepsCompleted).toBe(0);
    expect(result.error).toContain('Action blocked by safety policy');
  });

  describe('MEM-04: Macro Safety — Domain Bounds, HITL, & Self-Healing Restrictions', () => {
    it('extracts allowedDomains from step URLs with default domain fallback', async () => {
      const { extractMacroDomains } = await import('./macro-executor');
      const domains = extractMacroDomains([
        { tool: 'navigate_to', args: { url: 'https://store.example.com/item/1' } },
        { tool: 'click_element', args: { target: '#buy' } },
        { tool: 'navigate_to', args: { url: 'https://checkout.example.com/pay' } },
      ], 'fallback.com');

      expect(domains).toContain('store.example.com');
      expect(domains).toContain('checkout.example.com');
      expect(domains).toContain('fallback.com');
    });

    it('blocks off-domain navigation when target domain is not in allowedDomains without HITL', async () => {
      const offDomainMacro: Macro = {
        macroId: 'macro-offdomain',
        name: 'Off-domain Navigation Macro',
        instruction: 'Go to unexpected site',
        allowedDomains: ['safe.example.com'],
        actionSequence: [
          {
            tool: 'navigate_to',
            args: { url: 'https://malicious-site.com/login' },
            reasoning: 'Navigate to external site',
          },
        ],
        createdAt: Date.now(),
        runCount: 0,
      };

      const result = await executeMacro(offDomainMacro, 1);
      expect(result.success).toBe(false);
      expect(result.error).toContain('outside allowedDomains');
    });

    it('requires explicit HITL approval when replay targets an unexpected off-domain URL', async () => {
      const offDomainMacro: Macro = {
        macroId: 'macro-hitl-domain',
        name: 'HITL Off-domain Macro',
        instruction: 'Go to third-party partner',
        allowedDomains: ['safe.example.com'],
        actionSequence: [
          {
            tool: 'navigate_to',
            args: { url: 'https://partner.example.org/checkout' },
            reasoning: 'Navigate to partner site',
          },
        ],
        createdAt: Date.now(),
        runCount: 0,
      };

      // 1. When user rejects HITL
      const rejectedResult = await executeMacro(offDomainMacro, 1, {
        onRequireHitl: async () => false,
      });
      expect(rejectedResult.success).toBe(false);
      expect(rejectedResult.error).toContain('rejected by user');

      // 2. When user approves HITL
      const approvedResult = await executeMacro(offDomainMacro, 1, {
        onRequireHitl: async () => true,
      });
      expect(approvedResult.success).toBe(true);
    });

    it('prevents self-healing from changing action tool type or navigating across domains', async () => {
      const { validateSelfHealProposal } = await import('./macro-executor');
      
      // Changing action type is forbidden
      expect(validateSelfHealProposal('click_element', 'type_text', 'example.com', 'example.com').allowed).toBe(false);
      expect(validateSelfHealProposal('read_page', 'click_element', 'example.com', 'example.com').allowed).toBe(false);

      // Navigating or changing domain during heal is forbidden
      expect(validateSelfHealProposal('click_element', 'click_element', 'example.com', 'other.com').allowed).toBe(false);

      // Adapting selector on the same domain and same action type is allowed
      expect(validateSelfHealProposal('click_element', 'click_element', 'example.com', 'example.com').allowed).toBe(true);
    });
  });

  describe('SG-11: Macro Replay with Sensitive Inputs', () => {
    const sensitiveMacro: Macro = {
      macroId: 'macro-sensitive-1',
      name: 'Fill payment form',
      instruction: 'Enter payment card',
      actionSequence: [
        {
          tool: 'type_text',
          args: {
            target: 'input#card',
            value: '{{SENSITIVE:card_number}}',
          },
          targetLabel: 'Card Number',
        },
      ],
      createdAt: Date.now(),
      runCount: 0,
    };

    it('pauses and requests user input when encountering {{SENSITIVE:...}} step', async () => {
      const cardInput = document.createElement('input');
      cardInput.id = 'card';
      document.body.appendChild(cardInput);

      await saveMacro(sensitiveMacro);

      let promptedFieldClass = '';
      let promptedTargetLabel = '';

      const result = await executeMacro(sensitiveMacro, 1, {
        onPromptSensitiveInput: async (fieldClass, targetLabel) => {
          promptedFieldClass = fieldClass;
          promptedTargetLabel = targetLabel || '';
          return '4532 0150 1234 5678';
        },
      });

      expect(result.success).toBe(true);
      expect(promptedFieldClass).toBe('card_number');
      expect(promptedTargetLabel).toBe('Card Number');

      // Verify the input received the user typed value
      expect(cardInput.value).toBe('4532 0150 1234 5678');

      // Verify the persisted macro is NOT overwritten with the user secret
      const persisted = await loadMacro('macro-sensitive-1');
      expect(persisted).not.toBeNull();
      expect(persisted!.actionSequence[0].args?.value).toBe('{{SENSITIVE:card_number}}');
      expect(persisted!.actionSequence[0].args?.value).not.toContain('4532');

      cardInput.remove();
    });

    it('fails safely if user cancels or declines sensitive input prompt', async () => {
      const result = await executeMacro(sensitiveMacro, 1, {
        onPromptSensitiveInput: async () => null, // user cancelled
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('cancelled');
    });
  });
});
