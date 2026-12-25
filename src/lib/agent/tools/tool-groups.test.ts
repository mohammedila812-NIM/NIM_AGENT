import { describe, it, expect } from 'vitest';
import { AGENT_TOOLS } from './index';
import {
  TOOL_GROUPS,
  TOOL_GROUP_ORDER,
  selectToolsForTurn,
  type ToolGroupName,
} from './tool-groups';

describe('TOOL_GROUPS & selectToolsForTurn', () => {
  it('partitions all 63 AGENT_TOOLS cleanly with no orphans or duplicates', () => {
    const allToolNames = AGENT_TOOLS.map((t) => t.function.name);
    expect(allToolNames).toHaveLength(63);

    const groupedNames: string[] = [];
    for (const group of TOOL_GROUP_ORDER) {
      groupedNames.push(...TOOL_GROUPS[group]);
    }

    const uniqueGrouped = new Set(groupedNames);
    expect(uniqueGrouped.size).toBe(groupedNames.length);

    const missingFromGroups = allToolNames.filter((n) => !uniqueGrouped.has(n));
    const unknownInGroups = groupedNames.filter((n) => !allToolNames.includes(n));
    expect(missingFromGroups).toEqual([]);
    expect(unknownInGroups).toEqual([]);

    expect(TOOL_GROUPS.core).toHaveLength(16);
    expect(TOOL_GROUPS.cdp).toHaveLength(15);
    expect(TOOL_GROUPS.specialist).toHaveLength(5);
  });

  it('defaults to only core tools (16) for simple tab and DOM tasks', () => {
    const res = selectToolsForTurn(
      'Close all tabs other than Kimi and click the login button',
      { devtoolsEnabled: false, hasSpecialistModel: false },
      AGENT_TOOLS,
    );
    expect(res.groups).toEqual(['core']);
    expect(res.tools).toHaveLength(16);
    expect(res.excludedReason.cdp).toBe('devtoolsEnabled is false');
    expect(res.excludedReason.specialist).toBe('no specialist model configured');
    expect(res.excludedReason.research).toBeDefined();
    expect(res.excludedReason.workspace).toBeDefined();
    expect(res.excludedReason.watchers).toBeDefined();
    expect(res.excludedReason.knowledge_graph).toBeDefined();
    expect(res.excludedReason.utilities).toBeDefined();
  });

  it('loads research tools only when intent needs them (not knowledge_graph on ordinary search)', () => {
    const res = selectToolsForTurn(
      'Compare prices of Sony WH-1000XM5 across three stores',
      {},
      AGENT_TOOLS,
    );
    expect(res.groups).toEqual(['core', 'research']);
    expect(res.groups).not.toContain('knowledge_graph');
    expect(res.groups).not.toContain('workspace');
    expect(res.groups).not.toContain('cdp');
    expect(res.groups).not.toContain('specialist');
  });

  it('loads knowledge_graph for earlier sessions, personal preferences, memory queries, or explicit remember requests', () => {
    const earlier = selectToolsForTurn(
      'What did we find in an earlier session about Sony headphones?',
      {},
      AGENT_TOOLS,
    );
    expect(earlier.groups).toContain('knowledge_graph');

    const remember = selectToolsForTurn(
      'Remember this price for later: $279',
      {},
      AGENT_TOOLS,
    );
    expect(remember.groups).toContain('knowledge_graph');

    const favorite = selectToolsForTurn(
      'By the way, what is my favorite anime watching site?',
      {},
      AGENT_TOOLS,
    );
    expect(favorite.groups).toContain('knowledge_graph');

    const memoryWord = selectToolsForTurn(
      'Check down memory.',
      {},
      AGENT_TOOLS,
    );
    expect(memoryWord.groups).toContain('knowledge_graph');
  });

  it('loads workspace, watchers, and utilities only on matching requests', () => {
    const ws = selectToolsForTurn('Save this report as a file in /research/summary.md', {}, AGENT_TOOLS);
    expect(ws.groups).toContain('workspace');

    const watch = selectToolsForTurn('Monitor this page for price drops every 30 seconds', {}, AGENT_TOOLS);
    expect(watch.groups).toContain('watchers');

    const util = selectToolsForTurn('Dismiss the cookie banner and auto-scroll reels', {}, AGENT_TOOLS);
    expect(util.groups).toContain('utilities');
  });

  it('gates 15 CDP tools behind devtoolsEnabled AND debugging intent', () => {
    const offEvenIfAsked = selectToolsForTurn(
      'Check the console errors and network requests in DevTools',
      { devtoolsEnabled: false },
      AGENT_TOOLS,
    );
    expect(offEvenIfAsked.groups).not.toContain('cdp');
    expect(offEvenIfAsked.excludedReason.cdp).toBe('devtoolsEnabled is false');

    const onButNotNeeded = selectToolsForTurn(
      'Switch to the Gmail tab',
      { devtoolsEnabled: true },
      AGENT_TOOLS,
    );
    expect(onButNotNeeded.groups).not.toContain('cdp');
    expect(onButNotNeeded.excludedReason.cdp).toBeDefined();

    const onAndNeeded = selectToolsForTurn(
      'Check console errors, inspect network requests, and read localStorage',
      { devtoolsEnabled: true },
      AGENT_TOOLS,
    );
    expect(onAndNeeded.groups).toContain('cdp');
    const cdpNames = onAndNeeded.tools.map((t) => t.function.name);
    for (const toolName of TOOL_GROUPS.cdp) {
      expect(cdpNames).toContain(toolName);
    }
  });

  it('gates 5 specialist tools behind hasSpecialistModel AND delegation intent or active job', () => {
    const unconfigured = selectToolsForTurn(
      'Delegate this debugging task to a specialist coder',
      { hasSpecialistModel: false },
      AGENT_TOOLS,
    );
    expect(unconfigured.groups).not.toContain('specialist');
    expect(unconfigured.excludedReason.specialist).toBe('no specialist model configured');

    const configuredNotNeeded = selectToolsForTurn(
      'Close the extra tabs',
      { hasSpecialistModel: true },
      AGENT_TOOLS,
    );
    expect(configuredNotNeeded.groups).not.toContain('specialist');

    const configuredNeeded = selectToolsForTurn(
      'Delegate this CSS bug to a specialist debugger',
      { hasSpecialistModel: true },
      AGENT_TOOLS,
    );
    expect(configuredNeeded.groups).toContain('specialist');

    const activeJob = selectToolsForTurn(
      'Check if it is done yet',
      { hasSpecialistModel: true, hasActiveSpecialistJobs: true },
      AGENT_TOOLS,
    );
    expect(activeJob.groups).toContain('specialist');
  });

  it('respects strict toolAllowlist for sub-agents and never leaks disallowed or gated tools', () => {
    const allowlist = [
      'navigate_to',
      'read_page',
      'extract_table',
      'scratchpad_write',
      'inspect_element', // CDP: should still be dropped when devtoolsEnabled is false
    ];
    const res = selectToolsForTurn(
      'Check price on Amazon',
      { toolAllowlist: allowlist, devtoolsEnabled: false, hasSpecialistModel: false },
      AGENT_TOOLS,
    );
    const names = res.tools.map((t) => t.function.name);
    expect(names).toEqual(['read_page', 'navigate_to', 'extract_table', 'scratchpad_write']);
    expect(names).not.toContain('inspect_element');
    expect(res.excludedReason.cdp).toBe('devtoolsEnabled is false');
  });

  it('returns tools in deterministic cache-friendly order', () => {
    const a = selectToolsForTurn(
      'Compare prices, save a note to workspace, and monitor console errors',
      { devtoolsEnabled: true, hasSpecialistModel: true },
      AGENT_TOOLS,
    );
    const b = selectToolsForTurn(
      'Monitor console errors, save a note to workspace, and compare prices',
      { devtoolsEnabled: true, hasSpecialistModel: true },
      AGENT_TOOLS,
    );
    expect(a.groups).toEqual(b.groups);
    expect(a.tools.map((t) => t.function.name)).toEqual(b.tools.map((t) => t.function.name));

    const expectedOrder = (groups: ToolGroupName[]) =>
      groups.flatMap((g) => [...TOOL_GROUPS[g]]);
    expect(a.tools.map((t) => t.function.name)).toEqual(expectedOrder(a.groups));
  });

  it('verifies tool description hygiene & schema alignment', () => {
    const byName = new Map(AGENT_TOOLS.map((t) => [t.function.name, t]));

    // Disambiguated create_watch vs watch_page_changes
    const createWatch = byName.get('create_watch')!.function.description;
    const watchPage = byName.get('watch_page_changes')!.function.description;
    expect(createWatch).toContain('alarm');
    expect(createWatch).toContain('even when this tab is closed');
    expect(createWatch).toContain('watch_page_changes');
    expect(watchPage).toContain('stops when tab closes');
    expect(watchPage).toContain('create_watch');

    // No auth_token example in scratchpad_write
    expect(byName.get('scratchpad_write')!.function.description).not.toContain('auth_token');

    // No hard-coded model names in delegate_to_specialist or swarm_research
    expect(byName.get('delegate_to_specialist')!.function.description).not.toMatch(/deepseek|r1|claude|gpt-4/i);
    expect(JSON.stringify(byName.get('swarm_research')!.function)).not.toMatch(/claude|gpt-4|deepseek/i);

    // switch_tab aligns numeric ID or keyword
    const switchTabProps = (byName.get('switch_tab')!.function.parameters as { properties: Record<string, { description: string }> }).properties;
    expect(switchTabProps.tabId.description).toMatch(/numeric/i);
    expect(switchTabProps.tabId.description).toMatch(/keyword/i);

    // act_on_element includes coordinates matching schemas.ts
    const actProps = (byName.get('act_on_element')!.function.parameters as { properties: Record<string, unknown> }).properties;
    expect(actProps).toHaveProperty('coordinates');
  });
});
