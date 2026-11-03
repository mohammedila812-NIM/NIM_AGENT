import { describe, it, expect, beforeEach } from 'vitest';
import { formatCompactAXTree, formatAffordances, type PageAffordances } from '../agent/primitives/observe';
import { extractPageState } from '../agent/tools/page-extractor';
import { formatInspectedState, type StateInspectorResult } from '../agent/tools/state-inspector';
import { saveWatch, loadWatch, type WatchTarget } from '../storage/watch';
import { appendResearchNote, listResearchNotes, clearResearchNotes } from '../storage/tasks';

describe('SG-06: Capture Channels Sensitive Leak Reproduction', () => {
  const SENSITIVE_CARD = '4532015012345678';

  beforeEach(async () => {
    await chrome.storage.local.clear();
    await clearResearchNotes();
  });

  it('Channel 1: AX-Tree & Affordance snapshots must redact sensitive values', () => {
    const affordances: PageAffordances = {
      title: 'Checkout Page',
      url: 'https://example.com/checkout',
      actions: [],
      inputs: [
        {
          id: 1,
          type: 'text',
          name: 'card_number',
          label: 'Credit Card Number',
          currentValue: SENSITIVE_CARD,
        },
      ],
      options: [],
      totalAffordances: 1,
    };

    // Compact AX-tree
    const compactOutput = formatCompactAXTree(affordances);
    // MUST NOT leak raw card
    expect(compactOutput).not.toContain(SENSITIVE_CARD);
    expect(compactOutput).toContain('[REDACTED card_number, 16 chars]');

    // Full affordances summary
    const fullOutput = formatAffordances(affordances);
    expect(fullOutput).not.toContain(SENSITIVE_CARD);
    expect(fullOutput).toContain('[REDACTED card_number, 16 chars]');
  });

  it('Channel 2: page-extractor must redact sensitive values in interactive elements', () => {
    document.body.innerHTML = `
      <form>
        <label for="cc">Card Number</label>
        <input id="cc" autocomplete="cc-number" value="${SENSITIVE_CARD}" />
      </form>
    `;

    const state = extractPageState();
    const ccInput = state.interactive.find((el) => el.id === 'cc');

    expect(ccInput).toBeDefined();
    // Raw sensitive card must NOT appear in element value
    expect(ccInput?.value).not.toBe(SENSITIVE_CARD);
    expect(ccInput?.value).toBe('[REDACTED card_number, 16 chars]');
  });

  it('Channel 3: State inspector formatInspectedState must redact sensitive values', () => {
    const inspected: StateInspectorResult = {
      success: true,
      target: 'custom',
      source: 'window.__STATE__',
      data: {
        payment: {
          cardNumber: SENSITIVE_CARD,
          routingNumber: '121000358',
        },
      },
    };

    const formatted = formatInspectedState(inspected);
    expect(formatted).not.toContain(SENSITIVE_CARD);
    expect(formatted).toContain('•••• •••• •••• 5678');
  });

  it('Channel 4: Persistent watch lastSnapshot must redact sensitive values', async () => {
    const watch: WatchTarget = {
      watchId: 'w-card-test',
      name: 'Card Watcher',
      url: 'https://example.com/checkout',
      type: 'element_text',
      selector: '#card_details',
      intervalMinutes: 1,
      status: 'active',
      notificationOnMatch: true,
      lastSnapshot: `Entered payment info: Card ${SENSITIVE_CARD}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      alertCount: 0,
    };

    await saveWatch(watch);
    const loaded = await loadWatch('w-card-test');
    expect(loaded).not.toBeNull();
    expect(loaded?.lastSnapshot).not.toContain(SENSITIVE_CARD);
    expect(loaded?.lastSnapshot).toContain('•••• •••• •••• 5678');
  });

  it('Channel 5: appendResearchNote must redact sensitive values in summary', async () => {
    await appendResearchNote({
      sourceUrl: 'https://example.com/order',
      sourceTitle: 'Order Summary',
      summary: `Order completed with card ${SENSITIVE_CARD}`,
    });

    const notes = await listResearchNotes();
    expect(notes.length).toBe(1);
    expect(notes[0].summary).not.toContain(SENSITIVE_CARD);
    expect(notes[0].summary).toContain('•••• •••• •••• 5678');
  });
});
