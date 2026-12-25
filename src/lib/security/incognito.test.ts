import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ProviderConfig } from '../llm/types';
import { setIncognitoOverride } from './incognito';
import { saveTask, saveMacro, appendResearchNote, type StoredTask, type Macro } from '../storage/tasks';
import { saveCheckpoint, type AgentCheckpoint } from '../agent/checkpoint';
import { saveWatch, type WatchTarget } from '../storage/watch';
import { appendDevToolsAudit } from '../agent/devtools/audit-log';
import { writeTurn, readTurns } from '../agent/session-store';
import { recallSessionHistory } from '../agent/tools/session-recall';
import { vfs } from '../workspace/vfs';
import { saveCustomCard, deleteCustomCard } from '../storage/custom-cards';
import { canPersistGraph, upsertNode } from '../knowledge/graph-db';
import { extractAndStoreEntities } from '../knowledge/entity-extractor';

describe('MEM-03: Incognito Hard Stop across all persistent storage writers', () => {
  beforeEach(async () => {
    setIncognitoOverride(true);
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
  });

  afterEach(() => {
    setIncognitoOverride(null);
  });

  it('prevents saveTask from writing to chrome.storage.local in incognito', async () => {
    const task: StoredTask = {
      taskId: 'incog-task-1',
      instruction: 'private instruction',
      status: 'running',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveTask(task);
    const stored = await chrome.storage.local.get(null);
    expect(Object.keys(stored).filter((k) => k.startsWith('task:'))).toHaveLength(0);
  });

  it('prevents saveMacro from writing to chrome.storage.local in incognito', async () => {
    const macro: Macro = {
      macroId: 'incog-macro-1',
      name: 'Private Macro',
      instruction: 'Do not save',
      actionSequence: [],
      createdAt: Date.now(),
      runCount: 0,
    };
    await expect(saveMacro(macro)).rejects.toThrow();
    const stored = await chrome.storage.local.get(null);
    expect(Object.keys(stored).filter((k) => k.startsWith('macro:'))).toHaveLength(0);
  });

  it('prevents appendResearchNote from writing to chrome.storage.local in incognito', async () => {
    await appendResearchNote({
      sourceUrl: 'https://secret.example.com',
      sourceTitle: 'Confidential Page',
      summary: 'Private data note',
    });
    const stored = await chrome.storage.local.get('researchNotes');
    expect(stored.researchNotes).toBeUndefined();
  });

  it('prevents saveCheckpoint from writing to chrome.storage.local in incognito', async () => {
    const checkpoint: AgentCheckpoint = {
      version: 1,
      taskId: 'incog-cp-1',
      status: 'running',
      currentStepIndex: 1,
      originalIntent: 'Secret transaction',
      taskScopeDomains: ['bank.com'],
      transcript: [{ role: 'user', content: 'Transfer funds' }],
      actionLog: [],
      timestamp: Date.now(),
    };
    await saveCheckpoint(checkpoint);
    const stored = await chrome.storage.local.get(null);
    expect(Object.keys(stored).filter((k) => k.startsWith('checkpoint:'))).toHaveLength(0);
  });

  it('prevents saveWatch from creating persistent alarms and storage in incognito', async () => {
    const watch: WatchTarget = {
      watchId: 'incog-watch-1',
      name: 'Private Watch',
      url: 'https://private.internal/page',
      type: 'element_text',
      intervalMinutes: 1,
      intervalSeconds: 60,
      status: 'active',
      alertCount: 0,
      notificationOnMatch: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await expect(saveWatch(watch)).rejects.toThrow();
    const stored = await chrome.storage.local.get(null);
    expect(Object.keys(stored).filter((k) => k.startsWith('watch:'))).toHaveLength(0);
  });

  it('prevents appendDevToolsAudit from writing to chrome.storage.local in incognito', async () => {
    await appendDevToolsAudit({
      tabId: 999,
      method: 'DOM.setOuterHTML',
      resultSize: 100,
      tier: 'T2',
      success: true,
      params: { secret: 'top-secret' },
    });
    const stored = await chrome.storage.local.get('devtools_audit_log');
    expect(stored.devtools_audit_log).toBeUndefined();
  });

  it('prevents writeTurn from writing to global session log or chrome.storage.session in incognito', async () => {
    await writeTurn('incog-task-turn', {
      step: 1,
      tool: 'read_page',
      content: 'Confidential medical record data',
      targetUrl: 'https://health.example.com',
    });

    // chrome.storage.session must have ZERO entries
    const sessionStored = await chrome.storage.session.get(null);
    expect(Object.keys(sessionStored)).toHaveLength(0);

    // Global recall must NOT contain the incognito turn
    const globalTurns = await readTurns('global');
    expect(globalTurns).toHaveLength(0);
  });

  it('disables session recall in incognito to prevent cross-profile leakage', async () => {
    // Populate some normal past tasks in storage
    setIncognitoOverride(false);
    await chrome.storage.local.set({
      'task:past-1': {
        taskId: 'past-1',
        instruction: 'Regular search query',
        status: 'done',
        createdAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000,
        result: 'Normal search results',
      },
    });

    // Switch to incognito
    setIncognitoOverride(true);
    const recall = await recallSessionHistory('incog-task-now', 'Regular');
    expect(recall).toContain('Incognito Mode');
    expect(recall).not.toContain('Regular search query');
    expect(recall).not.toContain('Normal search results');
  });

  it('keeps VFS file writes strictly in-memory without persistent IndexedDB in incognito', async () => {
    await vfs.writeFile('/private/secret.txt', 'Top secret content', { createdBy: 'agent' });
    const file = await vfs.readFile('/private/secret.txt');
    expect(file?.content).toBe('Top secret content');
  });

  it('honors explicit task-captured { isIncognito: true } even when active tab is non-incognito', async () => {
    setIncognitoOverride(null);
    const origGet = chrome.tabs?.get;
    const origQuery = chrome.tabs?.query;
    if (chrome.tabs) {
      chrome.tabs.get = vi.fn().mockResolvedValue({ id: 42, incognito: false });
      chrome.tabs.query = vi.fn().mockResolvedValue([{ id: 42, incognito: false }]);
    }
    try {
      const incogCtx = { tabId: 42, isIncognito: true };

      // 1. session-recall
      const recall = await recallSessionHistory('incog-task-ctx', 'Regular', 5, incogCtx);
      expect(recall).toContain('Incognito Mode');

      // 2. custom-cards
      const cardRes = await saveCustomCard({ title: 'Secret Card', prompt: 'secret', badge: 'Priv' }, incogCtx);
      expect(cardRes.saved).toBe(false);
      const storedAfterCard = await chrome.storage.local.get('nim_custom_prompt_cards');
      expect(storedAfterCard.nim_custom_prompt_cards).toBeUndefined();
      const afterDelete = await deleteCustomCard('nonexistent', incogCtx);
      expect(Array.isArray(afterDelete)).toBe(true);

      // 3. watch
      await expect(saveWatch({
        watchId: 'incog-watch-ctx',
        name: 'Ctx Watch',
        url: 'https://private.example',
        type: 'element_text',
        intervalMinutes: 1,
        intervalSeconds: 60,
        status: 'active',
        alertCount: 0,
        notificationOnMatch: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }, incogCtx)).rejects.toThrow();

      // 4. graph-db & entity-extractor
      expect(await canPersistGraph(incogCtx)).toBe(false);
      const node = await upsertNode('Secret Entity', 'concept', { note: 'ephemeral' }, undefined, incogCtx);
      expect(node.label).toBe('Secret Entity');
      await extractAndStoreEntities(
        'This is a long enough text about Acme Corp releasing a widget in 2026 to pass length checks.',
        'https://news.example.com/item',
        { id: 'test', name: 'test', baseUrl: 'http://localhost', apiKey: '', models: [] } as unknown as ProviderConfig,
        'test-model',
        { enabled: true, ...incogCtx },
      );

      // 5. VFS write with explicit context
      await vfs.writeFile('/private/ctx.txt', 'ctx secret', { createdBy: 'agent', persistence: incogCtx });
      expect((await vfs.readFile('/private/ctx.txt', incogCtx))?.content).toBe('ctx secret');
    } finally {
      if (chrome.tabs) {
        chrome.tabs.get = origGet;
        chrome.tabs.query = origQuery;
      }
    }
  });
});
