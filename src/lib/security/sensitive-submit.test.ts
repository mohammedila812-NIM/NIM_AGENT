import { describe, it, expect, beforeEach } from 'vitest';
import { validateAction } from '../agent/action-validator';
import {
  recordSensitiveWriteEvent,
  clearRecordedSensitiveEntries,
} from './sensitive-fields';

describe('SG-03: Informative Payment & Submit Confirmation', () => {
  beforeEach(() => {
    clearRecordedSensitiveEntries();
  });

  it('outputs generic confirmation when no sensitive fields were entered during the task', async () => {
    const res = await validateAction('click_element', '#submit-order-button', ['shop.example.com'], 't1');
    expect(res.riskLevel).toBe('warn');
    expect(res.reason).toContain('This action appears destructive or submits data');
    expect(res.reason).not.toContain('You are about to submit the following sensitive details');
  });

  it('outputs detailed summary with masked values and provenance when sensitive fields were filled', async () => {
    // Simulate user having filled card and CVV earlier in task
    recordSensitiveWriteEvent(
      'checkout.example.com',
      'card_number',
      'input#card_number',
      '•••• •••• •••• 5678',
      'USER_TYPED',
      'You typed this value in your request',
    );
    recordSensitiveWriteEvent(
      'checkout.example.com',
      'card_cvv',
      'input#cvv',
      '••••',
      'USER_TYPED',
      'You typed this value in your request',
    );

    const res = await validateAction('click_element', 'Submit Payment', ['checkout.example.com'], 't2');
    expect(res.riskLevel).toBe('warn');
    expect(res.reason).toContain('Payment/Data Submission Confirmation for checkout.example.com');
    expect(res.reason).toContain('• [card_number] input#card_number: •••• •••• •••• 5678 (You typed this value in your request)');
    expect(res.reason).toContain('• [card_cvv] input#cvv: •••• (You typed this value in your request)');
    expect(res.reason).toContain('Destination Domain: checkout.example.com');
  });

  it('accurately highlights non-user-provided provenance warning on final submit', async () => {
    // Value was injected or page-derived
    recordSensitiveWriteEvent(
      'acme-bank.example.com',
      'bank_account',
      'input#routing_account',
      '••••••3210',
      'UNKNOWN_EXTERNAL',
      'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
    );

    const res = await validateAction('click_element', '#confirm-transfer-btn', ['acme-bank.example.com'], 't3');
    expect(res.riskLevel).toBe('warn');
    expect(res.reason).toContain('NOT provided by you — source unknown');
    expect(res.reason).toContain('acme-bank.example.com');
  });

  it('clears recorded sensitive entries after task completion or reset', async () => {
    recordSensitiveWriteEvent(
      'checkout.example.com',
      'card_number',
      '#card',
      '•••• •••• •••• 1111',
      'USER_TYPED',
      'You typed this value in your request',
    );

    clearRecordedSensitiveEntries();

    const res = await validateAction('click_element', '#submit-payment', ['checkout.example.com'], 't4');
    expect(res.reason).not.toContain('You are about to submit the following sensitive details');
    expect(res.reason).toContain('This action appears destructive or submits data');
  });
});
