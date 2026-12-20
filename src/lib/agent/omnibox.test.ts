import { describe, it, expect, vi } from 'vitest';
import { parseOmniboxInput, buildOmniboxSuggestions, setupOmnibox } from './omnibox';

describe('omnibox parser and suggestions', () => {
  it('parses direct natural language input as task mode', () => {
    const res = parseOmniboxInput('find cheapest flight to tokyo');
    expect(res.mode).toBe('task');
    expect(res.instruction).toBe('find cheapest flight to tokyo');
  });

  it('parses slash and colon prefixes into specialized instructions', () => {
    const research = parseOmniboxInput('/research EV solid state batteries');
    expect(research.mode).toBe('research');
    expect(research.instruction).toContain('EV solid state batteries');

    const watch = parseOmniboxInput('watch: RTX 5090 price drops');
    expect(watch.mode).toBe('watch');
    expect(watch.instruction).toContain('sound notification');

    const scrape = parseOmniboxInput('/scrape pricing tiers');
    expect(scrape.mode).toBe('scrape');
    expect(scrape.instruction).toContain('/data/');
  });

  it('builds valid XML-escaped suggestions for Chrome omnibox', () => {
    const suggestions = buildOmniboxSuggestions('A & B <test>');
    expect(suggestions.length).toBe(4);
    expect(suggestions[0].description).toContain('A &amp; B &lt;test&gt;');
  });

  it('opens side panel and dispatches CONTEXT_MENU_TASK on onInputEntered', async () => {
    let enteredHandler: ((text: string) => Promise<void>) | undefined;
    const setMock = vi.fn().mockResolvedValue(undefined);
    const sendMessageMock = vi.fn().mockResolvedValue(undefined);
    const openSidePanelMock = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal('chrome', {
      omnibox: {
        setDefaultSuggestion: vi.fn(),
        onInputChanged: { addListener: vi.fn() },
        onInputEntered: {
          addListener: (cb: (text: string) => Promise<void>) => {
            enteredHandler = cb;
          },
        },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 42, url: 'https://example.com' }]),
      },
      sidePanel: { open: openSidePanelMock },
      storage: { session: { set: setMock } },
      runtime: { sendMessage: sendMessageMock },
    });

    setupOmnibox();
    expect(enteredHandler).toBeDefined();
    await enteredHandler!('/scrape product list');

    expect(openSidePanelMock).toHaveBeenCalledWith({ tabId: 42 });
    expect(setMock).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingContextTask: expect.objectContaining({
          type: 'CONTEXT_MENU_TASK',
          tabId: 42,
        }),
      }),
    );
    expect(sendMessageMock).toHaveBeenCalled();
  });
});
