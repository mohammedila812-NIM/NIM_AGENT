import { describe, it, expect, beforeEach } from 'vitest';
import {
  recordSensitiveWriteEvent,
  getRecordedSensitiveEntries,
  clearRecordedSensitiveEntries,
  cleanupTabLedger,
  clearInMemoryLedgerForTest,
} from './sensitive-fields';
import { validateAction } from '../agent/action-validator';

describe('SG-09: Sensitive Write Ledger Worker Restart Survival', () => {
  beforeEach(async () => {
    await clearRecordedSensitiveEntries();
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.clear();
    }
  });

  it('survives service worker restart (in-memory wipe) via chrome.storage.session', async () => {
    const tabId = 42;
    const domain = 'pay.store.com';

    // 1. Fill sensitive field
    await recordSensitiveWriteEvent(
      domain,
      'card_number',
      'input#credit_card',
      '•••• •••• •••• 9999',
      'USER_TYPED',
      'You typed this value in your request',
      tabId,
      false, // not incognito
    );

    // 2. Simulate service worker suspension and restart (wipe in-memory state)
    clearInMemoryLedgerForTest();

    // 3. Retrieve entries after worker wake
    const entries = await getRecordedSensitiveEntries(domain, tabId);
    expect(entries.length).toBe(1);
    expect(entries[0].maskedValue).toBe('•••• •••• •••• 9999');
    expect(entries[0].fieldClass).toBe('card_number');

    // 4. Validate action submit confirmation still has details
    const actionRes = await validateAction('click_element', 'Submit Payment', [domain], 't1');
    expect(actionRes.reason).toContain('Payment/Data Submission Confirmation for pay.store.com');
    expect(actionRes.reason).toContain('•••• •••• •••• 9999');
  });

  it('cleans up tab entries on tab close or navigation', async () => {
    const tabId = 99;
    const domain = 'checkout.example.com';

    await recordSensitiveWriteEvent(
      domain,
      'card_cvv',
      'input#cvv',
      '••••',
      'USER_TYPED',
      'You typed this value',
      tabId,
      false,
    );

    // Tab closes or navigates
    await cleanupTabLedger(tabId);

    const entries = await getRecordedSensitiveEntries(domain, tabId);
    expect(entries.length).toBe(0);
  });

  it('does NOT write to chrome.storage.session when tab is incognito', async () => {
    const tabId = 77;
    const domain = 'private.shop.com';

    await recordSensitiveWriteEvent(
      domain,
      'bank_account',
      'input#acc',
      '••••••1234',
      'USER_TYPED',
      'You typed this value',
      tabId,
      true, // is incognito
    );

    // In-memory returns it
    const memEntries = await getRecordedSensitiveEntries(domain, tabId);
    expect(memEntries.length).toBe(1);

    // Session storage has NO entries for this incognito tab
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const allSession = await chrome.storage.session.get(null);
      const matchingKeys = Object.keys(allSession).filter((k) => k.includes(`:${tabId}:`));
      expect(matchingKeys.length).toBe(0);
    }
  });
});
