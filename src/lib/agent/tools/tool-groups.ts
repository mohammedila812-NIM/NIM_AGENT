/**
 * Deterministic Tool Grouping & Per-Turn Selection
 *
 * Groups all 63 AGENT_TOOLS into stable, cache-friendly categories and selects
 * only the groups warranted for the current turn.
 *
 * Security invariants:
 * - CDP tools (15) are excluded unless devtoolsEnabled === true AND the task
 *   mentions debugging/console/network/storage/DOM/CSS/script/DevTools/AX tree/mock/inspect.
 * - Specialist tools (5) are excluded unless hasSpecialistModel === true AND
 *   the task warrants delegation (or a specialist job is already active).
 * - When toolAllowlist is passed (e.g. sub-agents), returned tools are strictly
 *   intersected with toolAllowlist and never exceed it.
 */

import type { Tool } from '../../llm/types';

export type ToolGroupName =
  | 'core'
  | 'research'
  | 'workspace'
  | 'watchers'
  | 'knowledge_graph'
  | 'utilities'
  | 'cdp'
  | 'specialist';

/**
 * Stable group ordering for provider prompt caching.
 * Core tools always appear first; optional groups follow in this exact order.
 */
export const TOOL_GROUP_ORDER: readonly ToolGroupName[] = [
  'core',
  'research',
  'workspace',
  'watchers',
  'knowledge_graph',
  'utilities',
  'cdp',
  'specialist',
] as const;

/**
 * Complete, deterministic mapping of all 63 AGENT_TOOLS into logical groups.
 * Order inside each array is preserved when serializing tool definitions.
 */
export const TOOL_GROUPS: Record<ToolGroupName, readonly string[]> = {
  core: [
    'read_page',
    'observe_page',
    'click_element',
    'type_text',
    'fill_form',
    'select_option',
    'press_key',
    'wait_for',
    'scroll_page',
    'navigate_to',
    'list_tabs',
    'switch_tab',
    'close_tab',
    'screenshot',
    'web_search',
    'act_on_element',
  ],
  research: [
    'extract_data',
    'extract_table',
    'summarize',
    'parallel_research',
    'swarm_research',
    'eval_page_script',
    'clone_page_markdown',
    'visual_inspect',
    'export_data',
    'scratchpad_write',
    'scratchpad_read',
    'recall_session_history',
  ],
  workspace: [
    'workspace_create_file',
    'workspace_append_file',
    'workspace_read_file',
    'workspace_list_files',
    'workspace_delete_file',
    'workspace_search',
  ],
  watchers: [
    'create_watch',
    'list_watches',
    'delete_watch',
    'watch_page_changes',
  ],
  knowledge_graph: [
    'knowledge_graph_query',
    'knowledge_graph_add',
    'knowledge_graph_relate',
  ],
  utilities: [
    'auto_advance_media',
    'bypass_annoyances',
  ],
  cdp: [
    'inspect_element',
    'read_console',
    'read_network',
    'read_storage',
    'get_ax_tree',
    'edit_element',
    'edit_styles',
    'live_edit_script',
    'mock_request',
    'run_in_page',
    'trusted_click',
    'trusted_type',
    'undo_devtools_edit',
    'devtools_status',
    'devtools_detach',
  ],
  specialist: [
    'delegate_to_specialist',
    'check_specialist',
    'await_specialist',
    'cancel_specialist',
    'rollback_specialist_edits',
  ],
};

// Reverse index for O(1) lookup and stable ordering
const TOOL_TO_GROUP = new Map<string, ToolGroupName>();
const TOOL_ORDER_INDEX = new Map<string, number>();

{
  let order = 0;
  for (const group of TOOL_GROUP_ORDER) {
    for (const name of TOOL_GROUPS[group]) {
      TOOL_TO_GROUP.set(name, group);
      TOOL_ORDER_INDEX.set(name, order++);
    }
  }
}

export interface ToolSelectionOptions {
  /** Must be explicitly true to allow CDP/DevTools tools. Default: false. */
  devtoolsEnabled?: boolean;
  /** Must be explicitly true to allow specialist delegation tools. Default: false. */
  hasSpecialistModel?: boolean;
  /** Optional strict allowlist (e.g. for sub-agents). Never exceeded. */
  toolAllowlist?: readonly string[];
  /** Explicit extra groups requested by caller (still respects CDP & specialist gates). */
  includeGroups?: readonly ToolGroupName[];
  /** Keep watcher tools available when background/live watchers are already active. */
  hasActiveWatchers?: boolean;
  /** Keep specialist tools available when a specialist job is already running. */
  hasActiveSpecialistJobs?: boolean;
}

export interface ToolSelectionResult {
  tools: Tool[];
  groups: ToolGroupName[];
  excludedReason: Partial<Record<ToolGroupName, string>>;
}

// ── Intent Matchers ──────────────────────────────────────────────────────────

const RESEARCH_PATTERN =
  /\b(research|compare|comparison|extract|table|csv|json|scrape|scraping|summarize|summary|report|dossier|parallel|swarm|multi[- ]?site|clone|markdown|clip|export|download|scratchpad|recall|memory|memories|my\s+(?:favorite|favourite|preferred|usual|saved)|what(?:'s|\s+is|\s+are|\s+was)\s+my|what\s+did\s+i\s+(?:tell\s+you|say|save|find)|earlier\s+in\s+this|visual\s+inspect|badge|notification\s+dot|unread|red\s+dot|blue\s+dot|icon|canvas|__next_data__|json-?ld|nuxt|open\s+graph|page\s+state|framework\s+state|prices?|reviews?|specs?|investigate|benchmark|deep\s+dive|sources?|citations?|dataset)\b/i;

const WORKSPACE_PATTERN =
  /\b(workspace|vfs|\/research|\/code|\/data|\/notes|\/trash|save\s+(?:a\s+|the\s+|this\s+|it\s+|to\s+)?(?:file|note|report|script|code|csv|json|markdown|workspace|folder)|write\s+(?:a\s+|the\s+)?(?:file|script|code|note|memo|schedule|plan)|create\s+(?:a\s+)?(?:file|note|memo|doc|dossier)|read\s+(?:the\s+|my\s+)?(?:file|note|workspace)|list\s+(?:my\s+)?(?:files|workspace|folder|dir)|delete\s+(?:the\s+)?file|append\s+to|search\s+(?:my\s+)?(?:files|notes|workspace)|notes?|memo|dossier|coding\s+space|workspace_(?:create|append|read|list|delete|search)_file)\b/i;

const WATCHERS_PATTERN =
  /\b(watch(?:es|ing)?\s+(?:this|the|for|price|page|changes?|messages?|chat|stock|inbox|inventory)|create_watch|list_watches|delete_watch|watch_page_changes|monitor|alert\s+me|notify\s+me|track\s+(?:price|stock|inventory|changes?|page)|sentinel|change\s+detector|price\s+drop|back\s+in\s+stock|stop\s+watching|list\s+watch|delete\s+watch|every\s+\d+\s*(?:s|sec|seconds?|m|min|minutes?|h|hr|hours?))\b/i;

const KNOWLEDGE_GRAPH_PATTERN =
  /\b(knowledge\s+graph|knowledge_graph_(?:query|add|relate)|nim\s+brain|memory|memories|earlier\s+session|previous\s+session|last\s+session|past\s+session|previously\s+researched|remember\s+(?:this|that|for\s+later|my)|save\s+(?:this\s+)?(?:fact|to\s+(?:brain|graph|memory))|what\s+did\s+i\s+(?:ask|research|look\s+up|tell\s+you|say|save)\b|my\s+(?:favorite|favourite|preferred|usual|go[- ]?to|saved|default)\b|what(?:'s|\s+is|\s+are|\s+was)\s+my\b|do\s+you\s+(?:know|remember)\s+my\b|which\s+\w+\s+do\s+i\s+(?:like|prefer|use|watch|visit)\b|what\s+do\s+i\s+(?:like|prefer|use|watch|visit)\b|relate\s+(?:entities|nodes)|recall\s+from\s+(?:memory|brain|graph))\b/i;

const UTILITIES_PATTERN =
  /\b(reels?|shorts?|tiktok|auto[- ]?(?:advance|scroll)|auto_advance_media|bypass_annoyances|cookie\s*(?:banner|consent|dialog|popup)|gdpr|paywall|annoyances?|newsletter\s+popup|dismiss\s+(?:banner|popup|overlay)|stop\s+scrolling)\b/i;

const CDP_PATTERN =
  /\b(cdp|devtools|dev\s*tools|console|network|xhr|fetch\s+request|status\s+code|http\s+error|local\s*storage|session\s*storage|cookies?|ax\s*tree|accessibility\s+tree|dom\s+node|computed\s+style|css|stylesheet|mock\s+request|intercept|live[- ]?edit|run_in_page|runtime\.evaluate|debug|debugging|debugger|stack\s*trace|error\s+log|inspect\s+element|inspect_element|read_console|read_network|read_storage|get_ax_tree|edit_element|edit_styles|live_edit_script|mock_request|trusted_click|trusted_type|undo_devtools_edit|devtools_status|devtools_detach|script\s+id|v8\s+script)\b/i;

const SPECIALIST_PATTERN =
  /\b(specialist|delegate|delegate_to_specialist|sub[- ]?agent|coder|debugger|analyst|deep\s+(?:code|debug|analysis|refactor)|check_specialist|await_specialist|cancel_specialist|rollback_specialist_edits)\b/i;

/**
 * Selects the smallest deterministic toolset appropriate for a turn.
 * Returned tools are always ordered stably by TOOL_GROUP_ORDER and per-group definition order.
 */
export function selectToolsForTurn(
  instruction: string,
  opts: ToolSelectionOptions = {},
  allTools: readonly Tool[],
): ToolSelectionResult {
  const text = typeof instruction === 'string' ? instruction : '';
  const devtoolsEnabled = opts.devtoolsEnabled === true;
  const hasSpecialistModel = opts.hasSpecialistModel === true;
  const requestedExtras = new Set<ToolGroupName>(opts.includeGroups ?? []);
  const excludedReason: Partial<Record<ToolGroupName, string>> = {};

  // Build quick lookup from caller's tool definitions
  const toolMap = new Map<string, Tool>();
  for (const t of allTools) {
    toolMap.set(t.function.name, t);
  }

  // Case 1: Strict toolAllowlist passed (e.g. sub-agents).
  // Never exceed allowlist; still enforce CDP & specialist fail-closed gates.
  if (opts.toolAllowlist) {
    const allowedSet = new Set(opts.toolAllowlist);
    const chosen: Tool[] = [];
    const presentGroups = new Set<ToolGroupName>();

    for (const t of allTools) {
      const name = t.function.name;
      if (!allowedSet.has(name)) continue;
      const group = TOOL_TO_GROUP.get(name);
      if (group === 'cdp' && !devtoolsEnabled) {
        excludedReason.cdp = 'devtoolsEnabled is false';
        continue;
      }
      if (group === 'specialist' && !hasSpecialistModel) {
        excludedReason.specialist = 'no specialist model configured';
        continue;
      }
      chosen.push(t);
      if (group) presentGroups.add(group);
    }

    chosen.sort((a, b) => {
      const ia = TOOL_ORDER_INDEX.get(a.function.name) ?? Number.MAX_SAFE_INTEGER;
      const ib = TOOL_ORDER_INDEX.get(b.function.name) ?? Number.MAX_SAFE_INTEGER;
      return ia - ib;
    });

    const groups = TOOL_GROUP_ORDER.filter((g) => presentGroups.has(g));
    for (const g of TOOL_GROUP_ORDER) {
      if (!presentGroups.has(g) && !excludedReason[g]) {
        excludedReason[g] = 'excluded by toolAllowlist';
      }
    }

    return { tools: chosen, groups, excludedReason };
  }

  // Case 2: Standard turn selection based on intent + safety gates
  const activeGroups = new Set<ToolGroupName>(['core']);

  if (requestedExtras.has('research') || RESEARCH_PATTERN.test(text)) {
    activeGroups.add('research');
  } else {
    excludedReason.research = 'task does not request extraction, research synthesis, visual inspect, or recall';
  }

  if (requestedExtras.has('workspace') || WORKSPACE_PATTERN.test(text)) {
    activeGroups.add('workspace');
  } else {
    excludedReason.workspace = 'task does not ask to read, write, list, or search workspace files';
  }

  if (opts.hasActiveWatchers || requestedExtras.has('watchers') || WATCHERS_PATTERN.test(text)) {
    activeGroups.add('watchers');
  } else {
    excludedReason.watchers = 'task does not ask to watch, monitor, or alert on page changes';
  }

  if (requestedExtras.has('knowledge_graph') || KNOWLEDGE_GRAPH_PATTERN.test(text)) {
    activeGroups.add('knowledge_graph');
  } else {
    excludedReason.knowledge_graph = 'task does not reference earlier sessions or ask to remember facts';
  }

  if (requestedExtras.has('utilities') || UTILITIES_PATTERN.test(text)) {
    activeGroups.add('utilities');
  } else {
    excludedReason.utilities = 'task does not mention media auto-scroll or cookie/paywall dismissal';
  }

  if (!devtoolsEnabled) {
    excludedReason.cdp = 'devtoolsEnabled is false';
  } else if (requestedExtras.has('cdp') || CDP_PATTERN.test(text)) {
    activeGroups.add('cdp');
  } else {
    excludedReason.cdp = 'task does not mention debugging, console, network, storage, DOM/CSS, scripts, or DevTools';
  }

  if (!hasSpecialistModel) {
    excludedReason.specialist = 'no specialist model configured';
  } else if (opts.hasActiveSpecialistJobs || requestedExtras.has('specialist') || SPECIALIST_PATTERN.test(text)) {
    activeGroups.add('specialist');
  } else {
    excludedReason.specialist = 'task does not warrant specialist sub-agent delegation';
  }

  const orderedGroups = TOOL_GROUP_ORDER.filter((g) => activeGroups.has(g));
  const selectedTools: Tool[] = [];
  for (const group of orderedGroups) {
    for (const name of TOOL_GROUPS[group]) {
      const tool = toolMap.get(name);
      if (tool) selectedTools.push(tool);
    }
  }

  return {
    tools: selectedTools,
    groups: orderedGroups,
    excludedReason,
  };
}
