/**
 * Chrome Omnibox (`nim <query>`) instant command bar integration.
 * Activates the `omnibox.keyword: "nim"` manifest capability so users can
 * dispatch tasks, research, watches, scrapes, and swarms from the URL bar.
 */

export type OmniboxMode = 'task' | 'research' | 'watch' | 'swarm' | 'scrape' | 'summarize';

export interface ParsedOmniboxCommand {
  mode: OmniboxMode;
  query: string;
  instruction: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function parseOmniboxInput(raw: string): ParsedOmniboxCommand {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/summarize' || trimmed.toLowerCase() === 'summarize') {
    return {
      mode: 'summarize',
      query: '',
      instruction: 'Read the active webpage and provide a concise executive summary with key takeaways.',
    };
  }

  const slashMatch = trimmed.match(/^\/(research|watch|swarm|scrape|summarize)\b\s*(.*)$/i);
  const colonMatch = !slashMatch
    ? trimmed.match(/^(research|watch|swarm|scrape|summarize)\s*:\s*(.*)$/i)
    : null;

  const matched = slashMatch || colonMatch;
  if (matched) {
    const keyword = matched[1].toLowerCase() as OmniboxMode;
    const rest = (matched[2] || '').trim();
    switch (keyword) {
      case 'research':
        return {
          mode: 'research',
          query: rest,
          instruction: rest
            ? `Run deep multi-tab web research on "${rest}" and save a cited Markdown report in /research/.`
            : 'Run deep multi-tab web research on the current page topic and save a cited Markdown report in /research/.',
        };
      case 'watch':
        return {
          mode: 'watch',
          query: rest,
          instruction: rest
            ? `Monitor the active page for "${rest}" using Sentinel watch with sound notification enabled.`
            : 'Monitor the active page in real-time using Sentinel watch for key content or price changes with sound alerts.',
        };
      case 'swarm':
        return {
          mode: 'swarm',
          query: rest,
          instruction: rest
            ? `Launch a parallel swarm to investigate "${rest}" and compile a comparative summary.`
            : 'Launch a parallel swarm on the current page topic to gather and compare multiple perspectives.',
        };
      case 'scrape':
        return {
          mode: 'scrape',
          query: rest,
          instruction: rest
            ? `Extract structured records matching "${rest}" from the current webpage and save as CSV in /data/.`
            : 'Extract the primary table or structured items from the current webpage and save as CSV in /data/.',
        };
      case 'summarize':
        return {
          mode: 'summarize',
          query: rest,
          instruction: rest
            ? `Summarize the current webpage focusing on: ${rest}`
            : 'Read the active webpage and provide a concise executive summary with key takeaways.',
        };
    }
  }

  return {
    mode: 'task',
    query: trimmed,
    instruction: trimmed,
  };
}

export function buildOmniboxSuggestions(text: string): chrome.omnibox.SuggestResult[] {
  const clean = text.trim();
  const safeDisplay = escapeXml(clean || 'this page');
  const encodedQuery = clean.startsWith('/') ? clean.replace(/^\/\S*\s*/, '') : clean;
  const targetSuffix = encodedQuery ? ` ${encodedQuery}` : '';

  return [
    {
      content: `/summarize${targetSuffix}`.trim(),
      description: `<match>/summarize</match> <dim>Summarize active page</dim> ${clean ? `(${safeDisplay})` : ''}`.trim(),
    },
    {
      content: `/scrape${targetSuffix}`.trim(),
      description: `<match>/scrape</match> <dim>Extract table/data to Workspace CSV</dim>`,
    },
    {
      content: `/research${targetSuffix}`.trim(),
      description: `<match>/research</match> <dim>Deep multi-tab research report:</dim> ${safeDisplay}`,
    },
    {
      content: `/watch${targetSuffix}`.trim(),
      description: `<match>/watch</match> <dim>Create Sentinel live monitor with sound alert</dim>`,
    },
  ];
}

export function setupOmnibox(): void {
  if (typeof chrome === 'undefined' || !chrome.omnibox) return;

  try {
    chrome.omnibox.setDefaultSuggestion({
      description: 'Run with NIM Agent: <match>%s</match> <dim>(or try /summarize, /scrape, /research, /watch)</dim>',
    });
  } catch {
    // Ignore in environments where setDefaultSuggestion isn't stubbed
  }

  let cachedTabId: number | undefined;
  let cachedWindowId: number | undefined;

  const warmCache = () => {
    try {
      chrome.tabs?.query?.({ active: true, lastFocusedWindow: true }).then(([tab]) => {
        if (tab?.id) cachedTabId = tab.id;
        if (typeof tab?.windowId === 'number' && tab.windowId >= 0) cachedWindowId = tab.windowId;
      }).catch(() => {});
    } catch { /* ignore */ }
  };

  chrome.omnibox.onInputChanged?.addListener((text, suggest) => {
    warmCache();
    try {
      suggest(buildOmniboxSuggestions(text));
    } catch {
      // Ignore malformed XML suggestion edge cases
    }
  });

  chrome.omnibox.onInputEntered?.addListener(async (text) => {
    const parsed = parseOmniboxInput(text);
    // Open side panel synchronously when windowId/tabId was pre-warmed (preserves MV3 user gesture!)
    let openedSync = false;
    if (chrome.sidePanel?.open && (cachedTabId || (cachedWindowId !== undefined && cachedWindowId >= 0))) {
      try {
        void chrome.sidePanel.open(cachedTabId ? { tabId: cachedTabId } : { windowId: cachedWindowId! }).catch(() => {});
        openedSync = true;
      } catch { /* ignore */ }
    }
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const tabId = activeTab?.id ?? cachedTabId;

      if (!openedSync && tabId && chrome.sidePanel?.open) {
        try {
          await chrome.sidePanel.open({ tabId });
        } catch {
          // Ignore if gesture window expired across async await
        }
      }

      const payload = {
        type: 'CONTEXT_MENU_TASK' as const,
        id: crypto.randomUUID(),
        instruction: parsed.instruction,
        pageUrl: activeTab?.url || '',
        tabId,
        timestamp: Date.now(),
      };

      try {
        if (chrome.storage?.session) {
          await chrome.storage.session.set({ pendingContextTask: payload });
        }
      } catch {
        // Ignore storage errors
      }

      chrome.runtime.sendMessage(payload).catch(() => {});
    } catch {
      // Ignore omnibox dispatch errors
    }
  });
}
