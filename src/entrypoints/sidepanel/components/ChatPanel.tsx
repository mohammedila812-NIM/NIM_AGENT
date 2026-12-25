import React, { useState, useEffect, useRef } from 'react';
import {
  Send, Square, AlertCircle, ShieldAlert, Check, X,
  Globe, Search, FileText, MousePointer, Keyboard,
  ArrowUpDown, Camera, Loader2, ChevronDown, ChevronRight,
  Zap, Layers, Table, ExternalLink, Sparkles, List, Clock, History, CheckSquare,
  Download, Code2, Bookmark, Bell, Eye, EyeOff, PlayCircle, Database, FolderPlus, FileCode,
  Brain, Network, Share2, PlusCircle, Settings, AlertTriangle, BellRing,
  Mic, MicOff, Volume2, VolumeX, Bot, RotateCcw,
} from 'lucide-react';
import { MarkdownMessage } from './MarkdownMessage';
import { inferVisionSupport, formatEstimatedCost } from '../../../lib/llm/model-registry';
import {
  AudioBriefing,
  MESM_TTS_VOICES,
  DEFAULT_MESM_VOICE_ID,
  normalizeMesmVoiceId,
  getMesmVoiceSpec,
  ContinuousVoiceListener,
  transcribeAudio,
  queryMicrophonePermission,
  resetCaptionsBlockedState,
  type VoiceActivityState,
} from '../../../lib/voice/speech';
import { cancelSpecialist, rollbackSpecialistEdits } from '../../../lib/agent/specialist/tools';
import { isTabIncognito } from '../../../lib/security/incognito';
import { hasSensitiveUserValues, redactObject, redactSensitiveText } from '../../../lib/security/redact';
import { listCustomCards, saveCustomCard, deleteCustomCard, type CustomPromptCard } from '../../../lib/storage/custom-cards';
import { filterSlashCommands, resolveSlashInput, expandContextMentions, type TabCandidate } from '../../../lib/agent/chat-mentions';
import { vfs, type VFSFile } from '../../../lib/workspace/vfs';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ChatMessageItem {
  id: string;
  sender: 'user' | 'agent' | 'system' | 'error';
  text: string;
  timestamp: number;
}

export interface AgentStep {
  stepNumber: number;
  tool?: string;
  args?: Record<string, unknown>;
  reasoning?: string;
  status: 'running' | 'done' | 'error';
  result?: string;
}

interface ChatPanelProps {
  activeTaskId: string | null;
  onStartTask: (instruction: string, visionOptIn: boolean, explicitTabId?: number, isVoiceInput?: boolean) => void;
  onStopTask: () => void;
  messages: ChatMessageItem[];
  agentSteps: AgentStep[];
  taskStatus: string;
  hitlDetail: string | null;
  hitlRequiresDoubleConfirm?: boolean;
  onHITLResponse: (approved: boolean, doubleConfirmed?: boolean) => void;
  costState: { taskTokens: number; todayTokens: number; todayCostUsd: number };
  autoSpeakRequest?: { msgId: string; text: string } | null;
  onAutoSpeakHandled?: () => void;
  onOpenSettings?: () => void;
  onClearChat?: () => void;
}

// ── Tool icon + label map ─────────────────────────────────────────────────────

const TOOL_META: Record<string, { icon: React.FC<{ className?: string }>; label: string; color: string }> = {
  navigate_to:       { icon: Globe,         label: 'Navigate',      color: 'text-sky-400' },
  web_search:        { icon: Search,        label: 'Search',        color: 'text-amber-400' },
  read_page:         { icon: FileText,      label: 'Read Page',     color: 'text-violet-400' },
  click_element:     { icon: MousePointer,  label: 'Click',         color: 'text-brand-400' },
  type_text:         { icon: Keyboard,      label: 'Type',          color: 'text-emerald-400' },
  select_option:     { icon: List,          label: 'Select Option', color: 'text-fuchsia-400' },
  press_key:         { icon: Keyboard,      label: 'Press Key',     color: 'text-amber-300' },
  wait_for:          { icon: Clock,         label: 'Wait For',      color: 'text-blue-400' },
  scroll_page:       { icon: ArrowUpDown,   label: 'Scroll',        color: 'text-slate-400' },
  screenshot:        { icon: Camera,        label: 'Screenshot',    color: 'text-rose-400' },
  visual_inspect:    { icon: Eye,           label: 'Visual Inspect', color: 'text-rose-400' },
  auto_advance_media:{ icon: PlayCircle,    label: 'Auto-Advance Reels', color: 'text-emerald-400' },
  bypass_annoyances: { icon: ShieldAlert,   label: 'Bypass Annoyances',  color: 'text-rose-400' },
  clone_page_markdown:{ icon: FileCode,     label: 'Clone Markdown',     color: 'text-teal-400' },
  watch_page_changes: { icon: BellRing,     label: 'Sentinel Watch',     color: 'text-sky-400' },
  summarize:         { icon: FileText,      label: 'Summarize',     color: 'text-teal-400' },
  list_tabs:         { icon: Layers,        label: 'List Tabs',     color: 'text-indigo-400' },
  switch_tab:        { icon: ExternalLink,  label: 'Switch Tab',    color: 'text-cyan-400' },
  close_tab:         { icon: X,             label: 'Close Tab',     color: 'text-rose-400' },
  extract_table:          { icon: Table,         label: 'Extract Table', color: 'text-emerald-400' },
  parallel_research:      { icon: Sparkles,      label: 'Parallel Sub-Agents', color: 'text-amber-400' },
  recall_session_history: { icon: History,       label: 'Session Recall', color: 'text-purple-400' },
  fill_form:              { icon: CheckSquare,   label: 'Fill Form', color: 'text-emerald-400' },
  export_data:            { icon: Download,      label: 'Export File', color: 'text-cyan-400' },
  eval_page_script:       { icon: Code2,         label: 'Inspect State', color: 'text-indigo-400' },
  scratchpad_write:       { icon: Bookmark,      label: 'Scratchpad Write', color: 'text-yellow-400' },
  scratchpad_read:        { icon: Bookmark,      label: 'Scratchpad Read', color: 'text-yellow-300' },
  create_watch:           { icon: Bell,          label: 'Schedule Monitor', color: 'text-indigo-400' },
  list_watches:           { icon: Bell,          label: 'List Monitors', color: 'text-indigo-300' },
  delete_watch:           { icon: Bell,          label: 'Delete Monitor', color: 'text-rose-400' },
  observe_page:           { icon: Eye,           label: 'Observe Page',  color: 'text-amber-300' },
  act_on_element:         { icon: PlayCircle,    label: 'Act On Element', color: 'text-emerald-400' },
  extract_data:           { icon: Database,      label: 'Extract Data',  color: 'text-cyan-400' },
  workspace_create_file:  { icon: FolderPlus,    label: 'Create File',   color: 'text-amber-400' },
  workspace_append_file:  { icon: FileText,      label: 'Append File',   color: 'text-amber-300' },
  workspace_read_file:    { icon: FileText,      label: 'Read File',     color: 'text-blue-400' },
  workspace_list_files:   { icon: Layers,        label: 'List Files',    color: 'text-slate-400' },
  workspace_delete_file:  { icon: X,             label: 'Delete File',   color: 'text-rose-400' },
  workspace_search:       { icon: Search,        label: 'Search Files',  color: 'text-indigo-400' },
  knowledge_graph_query:  { icon: Brain,         label: 'Recall Brain',  color: 'text-purple-400' },
  knowledge_graph_add:    { icon: PlusCircle,    label: 'Save to Brain', color: 'text-emerald-400' },
  knowledge_graph_relate: { icon: Share2,        label: 'Link Entities', color: 'text-cyan-400' },
  swarm_research:         { icon: Network,       label: 'Swarm Research', color: 'text-amber-400' },
  delegate_to_specialist: { icon: Bot,           label: 'Delegate Specialist', color: 'text-purple-400' },
  check_specialist:       { icon: Eye,           label: 'Check Specialist', color: 'text-purple-300' },
  await_specialist:       { icon: Clock,         label: 'Await Specialist', color: 'text-purple-400' },
  cancel_specialist:      { icon: X,             label: 'Cancel Specialist', color: 'text-rose-400' },
  rollback_specialist_edits: { icon: RotateCcw,  label: 'Rollback Edits', color: 'text-amber-400' },
};

// ── Step summary: first meaningful arg value ───────────────────────────────────

function stepSummary(tool: string, args?: Record<string, unknown>): string {
  if (!args) return '';
  if (tool === 'parallel_research' && Array.isArray(args.tasks)) return `${args.tasks.length} parallel background tabs`;
  if (tool === 'recall_session_history') return args.query ? `query: "${String(args.query)}"` : `last ${String(args.last_n ?? 5)} turns`;
  if (tool === 'knowledge_graph_query' && args.keyword) return `query: "${String(args.keyword)}"`;
  if (tool === 'knowledge_graph_add' && args.label) return `entity: "${String(args.label)}" [${String(args.type ?? 'concept')}]`;
  if (tool === 'knowledge_graph_relate' && args.fromLabel && args.toLabel) return `"${String(args.fromLabel)}" →[${String(args.relation ?? 'rel')}]→ "${String(args.toLabel)}"`;
  if (tool === 'swarm_research' && args.topic) return `topic: "${String(args.topic)}" (${String(args.maxWorkers ?? 3)} tabs)`;
  if (tool === 'fill_form' && Array.isArray(args.fields)) return `${args.fields.length} form fields`;
  if (tool === 'export_data' && args.filename) return `${String(args.filename)} (${String(args.format ?? 'csv')})`;
  if (tool === 'eval_page_script' && args.target) return `target: ${String(args.target)}`;
  if (tool === 'scratchpad_write' && args.key) return `var: "${String(args.key)}" = "${String(args.value ?? '')}"`;
  if (tool === 'scratchpad_read') return args.key ? `var: "${String(args.key)}"` : 'all variables';
  if (tool === 'create_watch' && args.name) return `"${String(args.name)}" (${String(args.intervalMinutes ?? 30)}m)`;
  if (tool === 'delete_watch' && args.watchId) return `id: ${String(args.watchId)}`;
  if (tool === 'navigate_to' && args.url) return String(args.url);
  if (tool === 'web_search' && args.query) return `"${String(args.query)}"`;
  if (tool === 'click_element' && args.target) return String(args.target);
  if (tool === 'type_text' && args.target) return `${String(args.target)}: "${String(args.value ?? '')}"`;
  if (tool === 'select_option' && args.option) return `"${String(args.option)}" on ${String(args.target ?? '')}`;
  if (tool === 'press_key' && args.key) return `key: "${String(args.key)}"`;
  if (tool === 'wait_for' && args.selector) return `selector: "${String(args.selector)}"`;
  if (tool === 'scroll_page' && args.direction) return `direction: ${String(args.direction)}`;
  if (tool === 'switch_tab' && args.tabId) return `tab: ${String(args.tabId)}`;
  if (tool === 'observe_page') return 'scanning affordances (shadow DOM pierced)';
  if (tool === 'act_on_element' && args.action && args.target) return `${String(args.action)} on "${String(args.target)}"`;
  if (tool === 'extract_data' && Array.isArray(args.fields)) return `fields: [${args.fields.join(', ')}]`;
  if (tool === 'workspace_create_file' && args.path) return `file: ${String(args.path)}`;
  if (tool === 'workspace_append_file' && args.path) return `append: ${String(args.path)}`;
  if (tool === 'workspace_read_file' && args.path) return `read: ${String(args.path)}`;
  if (tool === 'workspace_search' && args.query) return `search: "${String(args.query)}"`;
  if (tool === 'clone_page_markdown') return 'extracting markdown to workspace';
  if (tool === 'watch_page_changes') return args.target ? `watching: "${String(args.target)}"` : 'monitoring active page';
  if (tool === 'delegate_to_specialist' && args.role) return `${String(args.role)}: "${String(args.goal ?? '').slice(0, 35)}..." [${String(args.maxTier ?? 'T1')}]`;
  if (tool === 'check_specialist' && args.jobId) return `job: ${String(args.jobId)}`;
  if (tool === 'await_specialist' && args.jobId) return `job: ${String(args.jobId)}`;
  if (tool === 'cancel_specialist' && args.jobId) return `job: ${String(args.jobId)}`;
  if (tool === 'rollback_specialist_edits' && args.jobId) return `job: ${String(args.jobId)}`;
  const first = Object.values(args)[0];
  return first ? String(first).slice(0, 60) : '';
}

// ── Animated Step Card ────────────────────────────────────────────────────────

const AgentStepCard: React.FC<{ step: AgentStep; index: number }> = ({ step, index }) => {
  const [expanded, setExpanded] = useState(false);
  const meta = step.tool ? TOOL_META[step.tool] : undefined;
  const Icon = meta?.icon ?? Zap;
  const label = meta?.label ?? step.tool ?? 'Step';
  const color = meta?.color ?? 'text-slate-400';
  const summary = step.tool ? stepSummary(step.tool, step.args) : step.reasoning ?? '';

  const hasDetails = !!(step.reasoning || step.result || step.args);

  return (
    <div
      className="flex items-start gap-2 animate-in slide-in-from-bottom-2 fade-in duration-300"
      style={{ animationDelay: `${index * 40}ms`, animationFillMode: 'both' }}
    >
      {/* Timeline dot */}
      <div className="flex flex-col items-center shrink-0 mt-1">
        <div className={`w-6 h-6 rounded-full flex items-center justify-center border shadow-sm ${
          step.status === 'running'
            ? 'border-sky-400/70 bg-sky-500/20 shadow-sky-500/30'
            : step.status === 'done'
            ? 'border-emerald-400/60 bg-emerald-500/18 shadow-emerald-500/25'
            : 'border-rose-400/70 bg-rose-500/20 shadow-rose-500/25'
        }`}>
          {step.status === 'running' ? (
            <Loader2 className="w-3 h-3 animate-spin text-sky-300" />
          ) : step.status === 'done' ? (
            <Check className="w-3 h-3 text-emerald-300" />
          ) : (
            <X className="w-3 h-3 text-rose-300" />
          )}
        </div>
        {/* Connecting luminous spine */}
        <div className="w-px flex-1 bg-gradient-to-b from-white/20 to-white/5 mt-1 min-h-[10px]" />
      </div>

      {/* Glass step card */}
      <div className={`flex-1 mb-1.5 rounded-2xl text-xs overflow-hidden nim-glass-card ${
        step.status === 'running'
          ? '!border-sky-400/40'
          : step.status === 'done'
          ? '!border-white/[0.11]'
          : '!border-rose-400/45'
      }`}>
        <button
          className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.05] nim-pressable"
          onClick={() => hasDetails && setExpanded(e => !e)}
          disabled={!hasDetails}
        >
          <Icon className={`w-3.5 h-3.5 shrink-0 ${color} ${step.status === 'running' ? 'animate-pulse' : ''}`} />
          <span className={`font-semibold ${color} shrink-0`}>{label}</span>
          {summary && (
            <span className="text-slate-400 truncate flex-1">{summary}</span>
          )}
          <span className="ml-auto shrink-0 text-slate-600">
            {step.status === 'running' && (
              <span className="text-brand-500 font-mono text-[10px]">running</span>
            )}
            {hasDetails && step.status !== 'running' && (
              expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />
            )}
          </span>
        </button>

        {/* Expandable details */}
        {expanded && hasDetails && (
          <div className="px-3 pb-2 pt-0 space-y-1.5 border-t border-slate-800/60">
            {step.reasoning && (
              <div>
                <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wide mb-0.5">Reasoning</p>
                <p className="text-slate-400 leading-relaxed">{step.reasoning}</p>
              </div>
            )}
            {step.args && Object.keys(step.args).length > 0 && (
              <div>
                <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wide mb-0.5">Arguments</p>
                <pre className="text-slate-400 font-mono text-[10px] bg-slate-950/60 rounded p-1.5 overflow-x-auto whitespace-pre-wrap break-all">
                  {JSON.stringify(redactObject(step.args), null, 2)}
                </pre>
              </div>
            )}
            {step.result && (
              <div>
                <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wide mb-0.5">Result</p>
                <p className="text-slate-400 leading-relaxed line-clamp-3">{redactSensitiveText(step.result)}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Quick-Action Prompt Templates ─────────────────────────────────────────────

interface PromptTemplate {
  icon: React.FC<{ className?: string }>;
  color: string;
  title: string;
  prompt: string;
  badge: string;
}

const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    icon: PlayCircle,
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-500/60',
    title: 'Auto-Advance Reels',
    prompt: 'Automatically advance short-form video reels or shorts as soon as each video finishes playing',
    badge: 'Autopilot',
  },
  {
    icon: Table,
    color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:border-cyan-500/60',
    title: 'Extract Table to CSV',
    prompt: 'Extract all rows and columns from the primary data table on this page and save to Virtual Workspace as CSV',
    badge: 'Workspace',
  },
  {
    icon: Sparkles,
    color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:border-amber-500/60',
    title: 'Price Comparison Matrix',
    prompt: 'Search and compare prices, specifications, and availability across 3 major online stores into a markdown matrix',
    badge: 'Research',
  },
  {
    icon: Code2,
    color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30 hover:border-indigo-500/60',
    title: 'Generate Playwright Spec',
    prompt: 'Analyze this webpage and generate a production-ready Playwright end-to-end test spec for the main flow',
    badge: 'DevTools',
  },
  {
    icon: Network,
    color: 'text-purple-400 bg-purple-500/10 border-purple-500/30 hover:border-purple-500/60',
    title: 'Timed Deep Web Research',
    prompt: 'Start an autonomous deep research cycle across multiple tabs on the current topic and compile a comprehensive report',
    badge: 'Swarm',
  },
  {
    icon: ShieldAlert,
    color: 'text-rose-400 bg-rose-500/10 border-rose-500/30 hover:border-rose-500/60',
    title: 'Bypass Popups & Annoyances',
    prompt: 'Dismiss cookie consent dialogs, GDPR banners, and restore locked page scrolling',
    badge: 'Utility',
  },
  {
    icon: FileCode,
    color: 'text-teal-400 bg-teal-500/10 border-teal-500/30 hover:border-teal-500/60',
    title: 'Clip Page to Markdown',
    prompt: 'Clean and convert the main content of this webpage into Markdown and save to Virtual Workspace',
    badge: 'Clipper',
  },
  {
    icon: BellRing,
    color: 'text-sky-400 bg-sky-500/10 border-sky-500/30 hover:border-sky-500/60',
    title: 'Sentinel Change Detector',
    prompt: 'Monitor this page in real-time for any new messages, price shifts, or item changes and alert me immediately',
    badge: 'Sentinel',
  },
];

// ── Specialist Live Monitor ───────────────────────────────────────────────────

interface SpecialistJobUI {
  id: string;
  taskId: string;
  role: string;
  modelId: string;
  tabId: number;
  status: string;
  stepCount: number;
  maxSteps: number;
  effectiveTier: string;
  createdAt: number;
  edits?: Array<{ type: string; summary: string }>;
  report?: {
    summary: string;
    filesModified: string[];
    findings: string[];
    testsRun: string[];
  };
}

const SpecialistLiveMonitor: React.FC<{ activeTaskId: string | null }> = ({ activeTaskId }) => {
  const [jobs, setJobs] = useState<SpecialistJobUI[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const refreshJobs = async () => {
    try {
      if (!chrome.storage?.session) return;
      const res = await chrome.storage.session.get('specialist_jobs');
      const allJobs = (res.specialist_jobs || {}) as Record<string, SpecialistJobUI>;
      const jobList = Object.values(allJobs).filter(
        (j) => !activeTaskId || j.taskId === activeTaskId,
      );
      setJobs(jobList);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void refreshJobs();
    const onStorageChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes.specialist_jobs) {
        void refreshJobs();
      }
    };
    chrome.storage?.onChanged?.addListener(onStorageChange);
    return () => {
      chrome.storage?.onChanged?.removeListener(onStorageChange);
    };
  }, [activeTaskId]);

  const handleCancel = async (jobId: string) => {
    try {
      const res = await cancelSpecialist({ jobId });
      setActionNotice(res);
      void refreshJobs();
      setTimeout(() => setActionNotice(null), 3000);
    } catch (err) {
      setActionNotice(String(err));
    }
  };

  const handleRollback = async (jobId: string) => {
    try {
      const resStr = await rollbackSpecialistEdits({ jobId });
      const parsed = JSON.parse(resStr) as { revertedEditsCount: number; failedEditsCount: number };
      setActionNotice(`Reverted ${parsed.revertedEditsCount} edits on tab.`);
      void refreshJobs();
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err) {
      setActionNotice(String(err));
    }
  };

  if (jobs.length === 0) return null;

  return (
    <div className="space-y-2 mb-3">
      {actionNotice && (
        <div className="p-2 bg-purple-950/80 border border-purple-700/60 rounded-lg text-purple-200 text-xs font-mono">
          {actionNotice}
        </div>
      )}
      {jobs.map((job) => {
        const isRunning = job.status === 'running' || job.status === 'pending';
        const elapsedSec = Math.round((Date.now() - job.createdAt) / 1000);
        const domEdits = job.edits?.filter((e) => e.type === 'dom').length ?? 0;
        const cssEdits = job.edits?.filter((e) => e.type === 'css').length ?? 0;
        const totalEdits = job.edits?.length ?? 0;

        return (
          <div
            key={job.id}
            className={`p-3 rounded-xl border text-xs ${
              isRunning
                ? 'bg-purple-950/40 border-purple-800/60'
                : 'bg-slate-900/60 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-purple-300">
                <Bot className="w-3.5 h-3.5 text-purple-400" />
                <span className="capitalize">{job.role} Specialist</span>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-900/60 text-purple-200 border border-purple-700/40">
                  {job.effectiveTier}
                </span>
                {isRunning && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-sky-950 text-sky-300 border border-sky-800/60 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
                    Tab #{job.tabId}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-mono">
                {isRunning ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-purple-400" />
                    <span>Step {job.stepCount}/{job.maxSteps}</span>
                    <span>({elapsedSec}s)</span>
                  </>
                ) : (
                  <span className={job.status === 'done' ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                    {job.status}
                  </span>
                )}
              </div>
            </div>

            <p className="text-[11px] text-slate-300 font-mono truncate mb-1">
              Model: <span className="text-slate-200">{job.modelId}</span>
            </p>

            {job.report && (
              <p className="text-[11px] text-slate-400 line-clamp-2 mb-1">
                {job.report.summary}
              </p>
            )}

            {totalEdits > 0 && (
              <div className="text-[11px] text-amber-300/90 font-mono py-0.5">
                {domEdits} DOM modifications, {cssEdits} style changes (runtime-only)
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1.5 mt-1 border-t border-slate-800/80">
              {isRunning && (
                <button
                  type="button"
                  onClick={() => void handleCancel(job.id)}
                  className="px-2 py-0.5 bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800/80 rounded text-[11px] flex items-center gap-1 transition"
                >
                  <X className="w-3 h-3" /> Cancel Specialist
                </button>
              )}
              {totalEdits > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRollback(job.id)}
                  className="px-2 py-0.5 bg-amber-950 hover:bg-amber-900 text-amber-300 border border-amber-800/80 rounded text-[11px] flex items-center gap-1 transition"
                >
                  <RotateCcw className="w-3 h-3" /> Rollback Edits
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ── ChatPanel ─────────────────────────────────────────────────────────────────

export const ChatPanel: React.FC<ChatPanelProps> = ({
  activeTaskId,
  onStartTask,
  onStopTask,
  messages,
  agentSteps,
  taskStatus,
  hitlDetail,
  hitlRequiresDoubleConfirm = false,
  onHITLResponse,
  costState,
  autoSpeakRequest,
  onAutoSpeakHandled,
  onOpenSettings,
  onClearChat,
}) => {
  const [input, setInput] = useState('');
  const [visionOptIn, setVisionOptIn] = useState(false);
  const [activeProvider, setActiveProvider] = useState<string>('nim-cloud');
  const [activeModel, setActiveModel] = useState<string>('meta/llama-3.2-11b-vision-instruct');
  const [hasKey, setHasKey] = useState<boolean>(true);
  const [voiceState, setVoiceState] = useState<VoiceActivityState>('idle');
  const [continuousEnabled, setContinuousEnabled] = useState(false);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [voiceLang, setVoiceLang] = useState<string>('auto');
  const [voiceSilenceMs, setVoiceSilenceMs] = useState<number>(1200);
  const [ttsVoiceName, setTtsVoiceName] = useState<string>(DEFAULT_MESM_VOICE_ID);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [micStatus, setMicStatus] = useState<string | null>(null);
  const [interimText, setInterimText] = useState<string>('');
  const [isIncognito, setIsIncognito] = useState(false);
  const [doubleConfirmed, setDoubleConfirmed] = useState(false);
  const [hasSeenSensitiveNotice, setHasSeenSensitiveNotice] = useState<boolean>(true);
  const [showSensitiveNotice, setShowSensitiveNotice] = useState<boolean>(false);
  const [customCards, setCustomCards] = useState<CustomPromptCard[]>([]);
  const [showSaveCardForm, setShowSaveCardForm] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardBadge, setNewCardBadge] = useState('Workflow');
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  const [showMentionPicker, setShowMentionPicker] = useState(false);
  const [mentionTabs, setMentionTabs] = useState<TabCandidate[]>([]);
  const [mentionFiles, setMentionFiles] = useState<VFSFile[]>([]);
  const [isExpandingMentions, setIsExpandingMentions] = useState(false);
  const sendingRef = useRef(false);

  const isListening = voiceState === 'listening' || voiceState === 'speaking';
  const isTranscribing = voiceState === 'processing';
  const isRunning = taskStatus === 'running' || taskStatus === 'hitl_waiting' || taskStatus === 'plan_preview';

  const latestPropsRef = useRef({
    activeProvider,
    activeModel,
    visionOptIn,
    autoSendVoice,
    voiceLang,
    voiceSilenceMs,
    isRunning,
    speakingMsgId: null as string | null,
    hasSeenSensitiveNotice,
    activeTaskId,
    input,
    onStartTask,
  });

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['hasSeenSensitiveNotice', 'voiceLang', 'voiceSilenceMs', 'ttsVoiceName']).then((res) => {
        setHasSeenSensitiveNotice(!!res.hasSeenSensitiveNotice);
        if (typeof res.voiceLang === 'string' && res.voiceLang) {
          setVoiceLang(res.voiceLang);
        }
        if (typeof res.voiceSilenceMs === 'number' && res.voiceSilenceMs >= 600 && res.voiceSilenceMs <= 3500) {
          setVoiceSilenceMs(res.voiceSilenceMs);
        }
        if (typeof res.ttsVoiceName === 'string' && res.ttsVoiceName) {
          const normalized = normalizeMesmVoiceId(res.ttsVoiceName);
          setTtsVoiceName(normalized);
          try { window.localStorage?.setItem('nim_tts_voice_name', normalized); } catch { /* ignore */ }
        }
      }).catch(() => {});
    }
    void listCustomCards().then(setCustomCards).catch(() => {});
  }, []);

  // Warm up the selected bundled mesm-tts voice (Heart v2g+/v3/v4) silently on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = (() => {
      try { return window.localStorage?.getItem('nim_tts_voice_name'); } catch { return null; }
    })();
    void import('../../../lib/voice/paradee-tts').then(({ ParadeeTTS }) => {
      ParadeeTTS.preload(saved || DEFAULT_MESM_VOICE_ID);
    });
  }, []);

  const refreshMentionCandidates = async () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const tabs = await chrome.tabs.query({});
        setMentionTabs(
          tabs
            .filter((t): t is chrome.tabs.Tab & { id: number } =>
              typeof t.id === 'number' &&
              !!t.url &&
              /^https?:\/\//i.test(t.url) &&
              (isIncognito || !t.incognito),
            )
            .slice(0, 12)
            .map((t) => ({ id: t.id, title: t.title || t.url || `Tab ${t.id}`, url: t.url || '' })),
        );
      }
    } catch {
      setMentionTabs([]);
    }
    try {
      await vfs.init();
      const all = await vfs.listFiles('/', true);
      setMentionFiles(all.filter((f) => !f.parentDir.startsWith('/trash')).slice(0, 15));
    } catch {
      setMentionFiles([]);
    }
  };

  const handleSaveCustomCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveCustomCard({
      title: newCardTitle,
      prompt: input,
      badge: newCardBadge,
    });
    if (!res.saved) {
      setCardNotice(res.blockedReason || 'Could not save card.');
      setTimeout(() => setCardNotice(null), 3000);
      return;
    }
    setCustomCards(await listCustomCards());
    setNewCardTitle('');
    setShowSaveCardForm(false);
    setCardNotice('Saved custom workflow card!');
    setTimeout(() => setCardNotice(null), 2500);
  };

  const handleDeleteCustomCard = async (id: string) => {
    setCustomCards(await deleteCustomCard(id));
  };

  useEffect(() => {
    setDoubleConfirmed(false);
  }, [hitlDetail]);

  useEffect(() => {
    const checkIncog = async () => {
      try {
        const incog = await isTabIncognito();
        setIsIncognito(incog);
      } catch {
        // ignore
      }
    };
    void checkIncog();
    if (typeof chrome !== 'undefined' && chrome.tabs?.onActivated) {
      chrome.tabs.onActivated.addListener(checkIncog);
      return () => chrome.tabs.onActivated.removeListener(checkIncog);
    }
  }, []);

  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const continuousListenerRef = useRef<ContinuousVoiceListener>(new ContinuousVoiceListener());
  const autoOpenedMicTabRef = useRef(false);
  const continuousIntentRef = useRef(false);
  const dictatedInputRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Automatically read aloud final response when the command came from audio input
  useEffect(() => {
    if (!autoSpeakRequest) return;
    const { msgId, text } = autoSpeakRequest;
    onAutoSpeakHandled?.();
    if (!text.trim()) return;
    setSpeakingMsgId(msgId);
    void AudioBriefing.speakSmart(text, {
      lang: voiceLang === 'auto' ? 'en-US' : voiceLang,
      voiceName: ttsVoiceName,
      rate: 1.0,
      onEnd: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev)),
      onError: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev)),
    }).then((engine) => {
      if (engine === 'none') {
        setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
      }
    });
  }, [autoSpeakRequest, onAutoSpeakHandled, voiceLang, ttsVoiceName]);

  latestPropsRef.current = {
    activeProvider,
    activeModel,
    visionOptIn,
    autoSendVoice,
    voiceLang,
    voiceSilenceMs,
    isRunning,
    speakingMsgId,
    hasSeenSensitiveNotice,
    activeTaskId,
    input,
    onStartTask,
  };

  // Cleanup microphone listener on panel unmount
  useEffect(() => {
    return () => {
      continuousIntentRef.current = false;
      continuousListenerRef.current.stop();
    };
  }, []);

  // Automatically pause listening when a task starts or TTS speaks, and re-start listening when complete
  useEffect(() => {
    const listener = continuousListenerRef.current;
    if (!continuousIntentRef.current || !listener.isActive()) return;

    if (isRunning || speakingMsgId !== null) {
      listener.pause();
    } else {
      const resumeTimer = setTimeout(() => {
        if (
          continuousIntentRef.current &&
          listener.isActive() &&
          !latestPropsRef.current.isRunning &&
          latestPropsRef.current.speakingMsgId === null
        ) {
          void listener.resume();
        }
      }, 450);
      return () => clearTimeout(resumeTimer);
    }
  }, [isRunning, speakingMsgId]);

  const openMicPermissionTab = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      void chrome.tabs.create({
        url: chrome.runtime.getURL('options.html?grantMic=1'),
      });
    }
  };

  const toggleListening = async () => {
    const listener = continuousListenerRef.current;
    if (continuousIntentRef.current || listener.isActive()) {
      continuousIntentRef.current = false;
      setContinuousEnabled(false);
      listener.stop();
      setMicStatus(null);
      setInterimText('');
      return;
    }

    setMicStatus(null);
    continuousIntentRef.current = true;
    setContinuousEnabled(true);

    // Acquire microphone directly inside the user gesture (avoid double getUserMedia probe
    // which tears down one-time grants and triggers repeated prompts in Chrome/Brave side panels).
    const started = await listener.start({
      lang: voiceLang,
      speechThreshold: 0.018,
      speechStartHoldMs: 140,
      silenceEndMs: voiceSilenceMs,
      minSpeechDurationMs: 320,
      onStateChange: (nextState) => {
        setVoiceState(nextState);
      },
      onLevel: (rms) => {
        setVoiceLevel(rms);
      },
      onInterimTranscript: (txt) => {
        setInterimText(txt);
      },
      onUtterance: async (audioBlob, fallbackTranscript) => {
        const cur = latestPropsRef.current;
        let text = '';

        if (audioBlob && audioBlob.size > 400) {
          try {
            const keyData = await chrome.storage.local.get([`keys:${cur.activeProvider}`, 'customBaseUrl']);
            const k = keyData[`keys:${cur.activeProvider}`] as { llmApiKey?: string } | undefined;
            const apiKey = k?.llmApiKey || '';
            const customBaseUrl = keyData.customBaseUrl as string | undefined;
            text = await transcribeAudio(audioBlob, cur.activeProvider, apiKey, customBaseUrl, {
              language: cur.voiceLang,
              timeoutMs: 15_000,
            });
          } catch (err) {
            if (!fallbackTranscript) {
              setMicStatus(err instanceof Error ? err.message : String(err));
              setTimeout(() => setMicStatus(null), 5000);
              return;
            }
          }
        }

        if (!text && fallbackTranscript) {
          text = fallbackTranscript;
        }

        const clean = text.trim();
        if (!clean) return;

        if (cur.autoSendVoice && !cur.activeTaskId && !cur.isRunning && !sendingRef.current) {
          sendingRef.current = true;
          const combined = cur.input.trim() ? `${cur.input.trim()} ${clean}` : clean;
          setInput('');
          if (hasSensitiveUserValues(combined) && !cur.hasSeenSensitiveNotice) {
            setShowSensitiveNotice(true);
            setHasSeenSensitiveNotice(true);
            if (typeof chrome !== 'undefined' && chrome.storage?.local) {
              void chrome.storage.local.set({ hasSeenSensitiveNotice: true }).catch(() => {});
            }
          }
          const supportsVis = inferVisionSupport(cur.activeModel);
          dictatedInputRef.current = false;
          try {
            cur.onStartTask(combined, supportsVis ? cur.visionOptIn : false, undefined, true);
          } finally {
            setTimeout(() => { sendingRef.current = false; }, 0);
          }
        } else {
          dictatedInputRef.current = true;
          setInput((prev) => (prev ? `${prev} ${clean}` : clean));
        }
      },
      onError: async (err, errorName) => {
        continuousIntentRef.current = false;
        setContinuousEnabled(false);
        setVoiceState('idle');

        const isPermErr =
          errorName === 'NotAllowedError' ||
          errorName === 'PermissionDismissedError' ||
          errorName === 'SecurityError' ||
          /permission|not[- ]allowed|dismissed/i.test(err);

        if (isPermErr) {
          const permState = await queryMicrophonePermission();
          if (permState === 'denied') {
            setMicStatus('Microphone is blocked in browser settings. Allow it for this extension and click Enable Mic.');
          } else if (permState === 'granted') {
            setMicStatus('Microphone permission is granted, but the side panel could not open the stream. Try reloading the extension or clicking Enable Mic.');
          } else {
            setMicStatus('Microphone permission required. Choose "Allow while visiting the site" so it stays saved.');
            if (!autoOpenedMicTabRef.current) {
              autoOpenedMicTabRef.current = true;
              openMicPermissionTab();
            }
          }
        } else if (errorName === 'NotFoundError') {
          setMicStatus('No microphone detected. Please connect a microphone and try again.');
        } else if (errorName === 'NotReadableError') {
          setMicStatus('Microphone is busy or used by another app. Close it and try again.');
        } else {
          setMicStatus(`Microphone error: ${err}`);
        }
      },
    });

    if (!started) {
      continuousIntentRef.current = false;
      setContinuousEnabled(false);
    }
  };

  const toggleSpeaking = (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      AudioBriefing.stop();
      setSpeakingMsgId(null);
    } else {
      setSpeakingMsgId(msgId);
      void AudioBriefing.speakSmart(text, {
        lang: voiceLang === 'auto' ? 'en-US' : voiceLang,
        voiceName: ttsVoiceName,
        rate: 1.0,
        onEnd: () => setSpeakingMsgId(null),
        onError: () => setSpeakingMsgId(null),
      });
    }
  };

  useEffect(() => {
    const updateActiveInfo = async () => {
      const data = await chrome.storage.local.get(['activeProviderId', 'selectedModelId']);
      const pId = (data.activeProviderId as string) || 'nim-cloud';
      const mId = (data.selectedModelId as string) || 'meta/llama-3.2-11b-vision-instruct';
      setActiveProvider(pId);
      setActiveModel(mId);

      const keyData = await chrome.storage.local.get(`keys:${pId}`);
      const k = keyData[`keys:${pId}`] as { llmApiKey?: string } | undefined;
      setHasKey(!!(k?.llmApiKey && k.llmApiKey.trim().length > 0) || pId === 'ollama');
    };
    void updateActiveInfo();

    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local') {
        void updateActiveInfo();
        if (changes['micPermissionGrantedAt']?.newValue || changes['micPermissionGranted']?.newValue) {
          autoOpenedMicTabRef.current = false;
          resetCaptionsBlockedState();
          setMicStatus('✅ Microphone access enabled! Click the mic to speak.');
          setTimeout(() => setMicStatus(null), 4000);
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, agentSteps, taskStatus]);

  const modelSupportsVision = inferVisionSupport(activeModel);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || activeTaskId || isExpandingMentions || sendingRef.current) return;
    sendingRef.current = true;
    const rawMsg = input.trim();

    const slashResolved = resolveSlashInput(rawMsg);
    if (slashResolved.isClear) {
      setInput('');
      sendingRef.current = false;
      onClearChat?.();
      return;
    }

    let userMsg = slashResolved.text;
    if (userMsg.includes('@tab[') || userMsg.includes('@file[')) {
      setIsExpandingMentions(true);
      try {
        userMsg = await expandContextMentions(userMsg);
      } finally {
        setIsExpandingMentions(false);
      }
    }

    if (hasSensitiveUserValues(userMsg) && !hasSeenSensitiveNotice) {
      setShowSensitiveNotice(true);
      setHasSeenSensitiveNotice(true);
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        void chrome.storage.local.set({ hasSeenSensitiveNotice: true }).catch(() => {});
      }
    }
    const fromVoice = dictatedInputRef.current;
    dictatedInputRef.current = false;
    setShowMentionPicker(false);
    setInput('');
    try {
      onStartTask(userMsg, modelSupportsVision ? visionOptIn : false, undefined, fromVoice);
    } finally {
      setTimeout(() => { sendingRef.current = false; }, 0);
    }
  };

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-100">
      {/* Running Cost Bar & Active Provider Pill */}
      <div className="px-3 py-1.5 text-[11px] flex items-center justify-between font-mono text-slate-300/90 border-b border-white/[0.06] bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] nim-tabular">
            <span className={`inline-block w-1.5 h-1.5 rounded-full ${isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`}></span>
            <span>{costState.taskTokens.toLocaleString()} tok</span>
          </div>

          {/* Clickable Active Provider Pill */}
          <button
            type="button"
            onClick={onOpenSettings}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-sans border nim-pressable ${
              hasKey
                ? 'bg-white/[0.06] text-slate-200 border-white/[0.11] hover:border-emerald-400/50 hover:bg-white/[0.10]'
                : 'bg-rose-500/20 text-rose-200 border-rose-400/50 animate-pulse hover:bg-rose-500/30'
            }`}
            title="Active LLM Provider — click to change in Settings"
          >
            <span className={`w-1.5 h-1.5 rounded-full ${hasKey ? 'bg-emerald-400' : 'bg-rose-400'}`} />
            <span className="font-medium text-slate-100">{activeProvider}</span>
            <span className="opacity-35">/</span>
            <span className="truncate max-w-[90px]">{activeModel.split('/').pop()}</span>
            <Settings className="w-2.5 h-2.5 ml-0.5 opacity-60" />
          </button>
        </div>

        <div
          className="px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.06] nim-tabular text-slate-300"
          title={`Estimated spend today (${costState.todayTokens.toLocaleString()} tokens today; ${costState.taskTokens.toLocaleString()} in current task)`}
        >
          <span>Today {formatEstimatedCost(costState.todayCostUsd)}</span>
        </div>
      </div>

      {/* Incognito Notice Banner */}
      {isIncognito && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-2xl bg-purple-950/70 border border-purple-400/40 text-xs text-purple-100 flex items-center gap-2 nim-materialize shadow-glass">
          <EyeOff className="w-3.5 h-3.5 text-purple-300 shrink-0" />
          <span className="font-semibold text-purple-200">Incognito:</span>
          <span className="text-[11px] text-purple-100/90">Nothing is saved. Memory, notes, logs & file storage are disabled.</span>
        </div>
      )}

      {/* HITL Confirmation Card (Elevated Dimmed Glass Rim) */}
      {taskStatus === 'hitl_waiting' && hitlDetail && (
        <div className="mx-3 mt-2 rounded-2xl bg-amber-950/80 backdrop-blur-xl border border-amber-400/50 p-3.5 text-amber-100 text-xs flex flex-col gap-2.5 nim-materialize shadow-dock">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-amber-200 nim-title">Action Confirmation Required:</span>
              <p className="mt-1.5 text-slate-200 whitespace-pre-wrap font-mono text-[11px] bg-black/45 p-2.5 rounded-xl border border-amber-400/25">
                {hitlDetail}
              </p>
              {hitlRequiresDoubleConfirm && (
                <label className="flex items-center gap-2 mt-2 p-2.5 bg-red-950/70 border border-red-400/50 rounded-xl text-red-100 cursor-pointer nim-pressable">
                  <input
                    type="checkbox"
                    checked={doubleConfirmed}
                    onChange={(e) => setDoubleConfirmed(e.target.checked)}
                    className="rounded border-red-400 text-red-500 focus:ring-red-400 w-3.5 h-3.5"
                  />
                  <span className="font-semibold text-[11px]">I have verified this sensitive value and explicitly authorize entry.</span>
                </label>
              )}
            </div>
          </div>
          <div className="flex gap-2 justify-end mt-0.5">
            <button
              onClick={() => onHITLResponse(false)}
              className="px-3.5 py-1.5 bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 rounded-full border border-white/[0.14] flex items-center gap-1 nim-pressable font-medium"
            >
              <X className="w-3.5 h-3.5" /> Decline
            </button>
            <button
              disabled={hitlRequiresDoubleConfirm && !doubleConfirmed}
              onClick={() => onHITLResponse(true, doubleConfirmed)}
              className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold rounded-full flex items-center gap-1 nim-pressable shadow-md shadow-amber-900/40"
            >
              <Check className="w-3.5 h-3.5" /> Approve & Execute
            </button>
          </div>
        </div>
      )}

      {/* Messages + Step Cards */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3.5 nim-scroll-fade-top">
        {/* Live Specialist sub-agent status cards */}
        <SpecialistLiveMonitor activeTaskId={activeTaskId} />

        {/* Chat messages */}
        {messages
          .filter(m => m.text && m.text.trim().length > 0)
          .map(m => (
            <div key={m.id} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'} nim-materialize`}>
              <div
                className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-[1.48] ${
                  m.sender === 'user'
                    ? 'nim-accent-btn text-white rounded-br-md'
                    : m.sender === 'error'
                    ? 'bg-rose-950/75 border border-rose-400/40 text-rose-100 rounded-bl-md shadow-glass'
                    : 'nim-glass-card text-slate-100 rounded-bl-md'
                }`}
              >
                {m.sender === 'error' && (
                  <div className="flex items-center justify-between gap-1.5 text-xs font-semibold text-rose-400 mb-1">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Execution Notice</span>
                    </div>
                    {/401|invalid api key|no api key|unauthorized/i.test(m.text) && onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-medium flex items-center gap-1 transition shadow shrink-0"
                      >
                        <Settings className="w-3 h-3" />
                        <span>Fix in Settings</span>
                      </button>
                    )}
                  </div>
                )}
                {m.sender === 'agent' && (
                  <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-slate-700/50">
                    <span className="text-[10px] font-semibold text-brand-400 uppercase tracking-wider">NIM Agent</span>
                    <button
                      type="button"
                      onClick={() => toggleSpeaking(m.id, m.text)}
                      className={`px-1.5 py-0.5 rounded-md text-xs transition flex items-center gap-1 ${
                        speakingMsgId === m.id
                          ? 'bg-brand-500/20 text-brand-300 animate-pulse'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
                      }`}
                      title={speakingMsgId === m.id ? 'Stop audio' : 'Listen to executive briefing'}
                    >
                      {speakingMsgId === m.id ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3 text-brand-400" />}
                      <span className="text-[10px]">{speakingMsgId === m.id ? 'Stop' : 'Listen'}</span>
                    </button>
                  </div>
                )}
                {m.sender === 'user' ? (
                  <p className="whitespace-pre-wrap">{m.text}</p>
                ) : (
                  <MarkdownMessage text={m.text} />
                )}
              </div>
            </div>
          ))}

        {/* Quick-Action Hero & Glass Tile Gallery (When idle / first run) */}
        {!isRunning && messages.length <= 1 && (
          <div className="pt-1 nim-materialize space-y-3.5">
            {/* Editorial Apple-style Hero Banner */}
            <div className="p-3.5 rounded-2xl nim-glass-card space-y-2 relative overflow-hidden">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl nim-accent-btn flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold nim-title nim-hero-title">
                    Ready when you are
                  </h2>
                  <p className="text-[11px] text-slate-300/80 truncate">
                    Automate tabs, extract data, or talk hands-free
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-white/[0.06] border border-white/[0.11] text-slate-200">
                  / commands
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-white/[0.06] border border-white/[0.11] text-slate-200">
                  @ tab &amp; file context
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium nim-accent-pill border">
                  16 kHz Voice VAD
                </span>
              </div>
            </div>

            {customCards.length > 0 && (
              <div>
                <div className="flex items-center justify-between text-[10px] font-semibold text-indigo-200/90 uppercase nim-label mb-2 px-0.5">
                  <span className="flex items-center gap-1.5">
                    <Bookmark className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Your Pinned Workflows</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {customCards.map((card) => (
                    <div
                      key={card.id}
                      className="p-2.5 rounded-2xl nim-tile border-indigo-400/30 flex items-start gap-2 group"
                    >
                      <button
                        type="button"
                        onClick={() => setInput(card.prompt)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <span className="text-xs font-semibold text-white truncate">{card.title}</span>
                          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 shrink-0">
                            {card.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300/80 line-clamp-2 leading-relaxed">{card.prompt}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomCard(card.id)}
                        className="p-1 text-slate-400 hover:text-rose-300 rounded-full nim-pressable shrink-0"
                        title="Delete custom card"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-300/80 uppercase nim-label mb-2 px-0.5">
                <Sparkles className="w-3 h-3 nim-accent-text" />
                <span>Quick Actions</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PROMPT_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.title}
                    type="button"
                    onClick={() => setInput(tmpl.prompt)}
                    className="p-2.5 rounded-2xl text-left flex flex-col gap-1.5 group cursor-pointer nim-tile nim-pressable"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 ${tmpl.color}`}>
                        <tmpl.icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-[8.5px] font-mono uppercase px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-slate-300 shrink-0">
                        {tmpl.badge}
                      </span>
                    </div>
                    <span className="text-[11.5px] font-semibold text-slate-100 group-hover:text-white leading-tight line-clamp-1">
                      {tmpl.title}
                    </span>
                    <p className="text-[10px] text-slate-400 line-clamp-2 leading-snug group-hover:text-slate-300">
                      {tmpl.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Animated agent step cards — shown while running or after */}
        {agentSteps.length > 0 && (
          <div className="space-y-0 pl-1">
            {agentSteps.map((step, i) => (
              <AgentStepCard key={`${step.stepNumber}-${i}`} step={step} index={i} />
            ))}
          </div>
        )}

        {/* Idle thinking indicator (before first step arrives) */}
        {isRunning && agentSteps.length === 0 && (
          <div className="flex justify-start animate-in fade-in duration-300">
            <div className="bg-slate-800/60 border border-slate-700/60 rounded-2xl rounded-bl-none px-3.5 py-2 text-xs text-slate-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
              <span>Agent thinking...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {showSensitiveNotice && (
        <div className="mx-3 my-1.5 p-2 bg-amber-950/80 border border-amber-600/70 rounded-xl text-xs text-amber-200 flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Values you type here are sent to your LLM provider (unless you use local Ollama).</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSensitiveNotice(false)}
            className="text-amber-400 hover:text-amber-200 ml-2 text-xs font-semibold"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Apple Glass Composer */}
      <form onSubmit={handleSend} className="mx-2.5 mb-2 mt-1 p-2.5 rounded-2xl nim-glass-elevated flex flex-col gap-2">
        {!hasKey && (
          <div className="bg-amber-950/80 border border-amber-600/70 p-2.5 rounded-xl text-xs text-amber-200 flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>No API key set for <strong>{activeProvider}</strong>.</span>
            </div>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition shrink-0 ml-2"
              >
                <Settings className="w-3 h-3" />
                <span>Configure Key</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-xs px-1 text-slate-400 gap-2">
          <label className={`flex items-center gap-1.5 ${modelSupportsVision ? 'cursor-pointer hover:text-slate-200' : 'cursor-not-allowed opacity-50'} transition truncate`}>
            <input
              type="checkbox"
              checked={modelSupportsVision && visionOptIn}
              disabled={!modelSupportsVision}
              onChange={(e) => setVisionOptIn(e.target.checked)}
              className="rounded bg-slate-700 border-slate-600 text-brand-500 focus:ring-brand-500 disabled:opacity-40"
            />
            <span className="truncate">Enable Vision {modelSupportsVision ? '(screenshots)' : '(text-only model)'}</span>
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !showMentionPicker;
                setShowMentionPicker(next);
                if (next) void refreshMentionCandidates();
              }}
              className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-sky-500 text-[10px] text-sky-300 transition"
              title="Attach @tab or Workspace @file context"
            >
              @ Context
            </button>
            {input.trim().length > 4 && !isRunning && (
              <button
                type="button"
                onClick={() => setShowSaveCardForm((v) => !v)}
                className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-[10px] text-indigo-300 flex items-center gap-1 transition"
                title="Pin current prompt as a custom reusable card"
              >
                <Bookmark className="w-2.5 h-2.5" />
                <span>Pin</span>
              </button>
            )}
            {continuousEnabled ? (
              <label className="flex items-center gap-1 cursor-pointer text-[10px] text-emerald-300 shrink-0" title="Automatically send task when speech stops">
                <input
                  type="checkbox"
                  checked={autoSendVoice}
                  onChange={(e) => setAutoSendVoice(e.target.checked)}
                  className="rounded bg-slate-700 border-emerald-600 text-emerald-500 focus:ring-emerald-500 w-3 h-3"
                />
                <span>Auto-send</span>
              </label>
            ) : (
              <span className="text-[10px] text-slate-500 shrink-0">/ cmds • @ ctx</span>
            )}
          </div>
        </div>

        {cardNotice && (
          <div className="px-2.5 py-1 rounded bg-indigo-950/60 border border-indigo-500/40 text-[11px] text-indigo-200">
            {cardNotice}
          </div>
        )}

        {showSaveCardForm && (
          <div className="p-2 rounded-lg bg-slate-900 border border-indigo-500/40 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-300">
              <span>Save Prompt as Custom Workflow Card</span>
              <button type="button" onClick={() => setShowSaveCardForm(false)} className="text-slate-400 hover:text-slate-200">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newCardTitle}
                onChange={(e) => setNewCardTitle(e.target.value)}
                placeholder="Card title (e.g. Daily Price Check)"
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
              />
              <input
                type="text"
                value={newCardBadge}
                onChange={(e) => setNewCardBadge(e.target.value)}
                placeholder="Badge"
                className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
              />
              <button
                type="button"
                onClick={(ev) => void handleSaveCustomCard(ev)}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-medium"
              >
                Save
              </button>
            </div>
          </div>
        )}

        {filterSlashCommands(input).length > 0 && !input.includes('\n') && !isRunning && (
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-1.5 space-y-1 max-h-40 overflow-y-auto shadow-xl">
            <div className="text-[10px] font-semibold text-slate-400 uppercase px-2 py-0.5">Slash Commands</div>
            {filterSlashCommands(input).map((cmd) => (
              <button
                key={cmd.command}
                type="button"
                onClick={() => setInput(cmd.command === '/clear' ? '/clear' : `${cmd.command} `)}
                className="w-full text-left px-2 py-1 rounded hover:bg-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-mono text-brand-400 font-semibold">{cmd.command}</span>
                <span className="text-[11px] text-slate-400 truncate">{cmd.description}</span>
              </button>
            ))}
          </div>
        )}

        {showMentionPicker && !isRunning && (
          <div className="bg-slate-900 border border-sky-500/40 rounded-xl p-2 space-y-1.5 max-h-44 overflow-y-auto shadow-xl text-xs">
            <div className="flex items-center justify-between text-[10px] font-semibold text-sky-300 uppercase">
              <span>Attach Open Tab or Workspace File</span>
              <button type="button" onClick={() => setShowMentionPicker(false)} className="text-slate-400 hover:text-slate-200">
                <X className="w-3 h-3" />
              </button>
            </div>
            {mentionTabs.map((t) => (
              <button
                key={`tab-${t.id}`}
                type="button"
                onClick={() => {
                  const safeTitle = t.title.replace(/[\[\]]/g, '').slice(0, 32);
                  setInput((prev) => `${prev ? `${prev} ` : ''}@tab[${t.id}:${safeTitle}] `);
                  setShowMentionPicker(false);
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-slate-800 flex items-center gap-2 text-[11px] text-slate-200"
              >
                <Globe className="w-3 h-3 text-sky-400 shrink-0" />
                <span className="truncate">{t.title}</span>
              </button>
            ))}
            {mentionFiles.map((f) => (
              <button
                key={`file-${f.path}`}
                type="button"
                onClick={() => {
                  setInput((prev) => `${prev ? `${prev} ` : ''}@file[${f.path}] `);
                  setShowMentionPicker(false);
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-slate-800 flex items-center gap-2 text-[11px] text-slate-200"
              >
                <FileText className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="font-mono truncate">{f.path}</span>
              </button>
            ))}
            {mentionTabs.length === 0 && mentionFiles.length === 0 && (
              <div className="text-[11px] text-slate-500 px-1">No http/https tabs or workspace files found.</div>
            )}
          </div>
        )}

        {micStatus && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-300 text-xs shadow-sm">
            <span>{micStatus}</span>
            {micStatus.includes('permission') || micStatus.includes('blocked') ? (
              <button
                type="button"
                onClick={openMicPermissionTab}
                className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium text-[11px] border border-amber-400/40 transition ml-2"
              >
                Enable Mic
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMicStatus(null)}
                className="text-amber-400 hover:text-amber-200 ml-2"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {continuousEnabled && (
          <div className={`overflow-hidden px-2.5 py-2 rounded-lg border text-xs flex flex-col gap-2 ${
            voiceState === 'speaking'
              ? 'bg-emerald-950/50 border-emerald-500/60 text-emerald-300'
              : voiceState === 'paused_for_task'
              ? 'bg-slate-900/80 border-slate-700 text-slate-400'
              : voiceState === 'processing'
              ? 'bg-brand-950/50 border-brand-500/50 text-brand-300'
              : 'bg-sky-950/40 border-sky-500/40 text-sky-300'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className={`w-2 h-2 rounded-full shrink-0 ${
                  voiceState === 'speaking'
                    ? 'bg-emerald-400 animate-ping'
                    : voiceState === 'paused_for_task'
                    ? 'bg-amber-400'
                    : voiceState === 'processing'
                    ? 'bg-brand-400 animate-pulse'
                    : 'bg-sky-400 animate-pulse'
                }`} />
                <span className="truncate font-mono text-[11px]">
                  {voiceState === 'paused_for_task'
                    ? 'Mic paused during task (auto-resumes when done)'
                    : voiceState === 'processing'
                    ? 'Transcribing speech (16kHz WAV)...'
                    : voiceState === 'speaking'
                    ? (interimText ? `Hearing: "${interimText}"` : 'Voice detected — speak naturally...')
                    : 'Continuous listening (pre-roll + noise filter on)'}
                </span>
              </div>
              {(voiceState === 'listening' || voiceState === 'speaking') && (
                <div className="flex items-center gap-1 shrink-0">
                  <div className="w-10 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${voiceState === 'speaking' ? 'bg-emerald-400' : 'bg-sky-400'}`}
                      style={{ width: `${Math.min(100, Math.round(voiceLevel * 900))}%` }}
                    />
                  </div>
                  {voiceState === 'speaking' && (
                    <button
                      type="button"
                      onClick={() => void continuousListenerRef.current.flushCurrentUtterance()}
                      className="px-1.5 py-0.5 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 rounded text-[10px] font-sans"
                      title="Finish utterance & send now"
                    >
                      Done
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-1.5 text-[10px] text-slate-400 min-w-0">
              <div className="grid grid-cols-2 gap-2 min-w-0">
                <label className="flex items-center gap-1 min-w-0">
                  <span className="shrink-0">Lang:</span>
                  <select
                    value={voiceLang}
                    onChange={(e) => {
                      const next = e.target.value;
                      setVoiceLang(next);
                      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                        void chrome.storage.local.set({ voiceLang: next }).catch(() => {});
                      }
                    }}
                    className="flex-1 min-w-0 w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[10px] text-slate-200 focus:outline-none truncate"
                  >
                    <option value="auto">Auto</option>
                    <option value="en-US">English (US)</option>
                    <option value="en-IN">English (India)</option>
                    <option value="hi-IN">Hindi</option>
                    <option value="es-ES">Spanish</option>
                    <option value="fr-FR">French</option>
                    <option value="de-DE">German</option>
                    <option value="ja-JP">Japanese</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 min-w-0">
                  <span className="shrink-0 whitespace-nowrap">Pause:</span>
                  <select
                    value={voiceSilenceMs}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setVoiceSilenceMs(next);
                      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                        void chrome.storage.local.set({ voiceSilenceMs: next }).catch(() => {});
                      }
                    }}
                    className="flex-1 min-w-0 w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[10px] text-slate-200 focus:outline-none truncate"
                  >
                    <option value={900}>0.9s (Fast)</option>
                    <option value={1200}>1.2s (Balanced)</option>
                    <option value={2000}>2.0s (Thoughtful)</option>
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="shrink-0">Voice:</span>
                <select
                  value={ttsVoiceName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTtsVoiceName(next);
                    try { window.localStorage?.setItem('nim_tts_voice_name', next); } catch { /* ignore */ }
                    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                      void chrome.storage.local.set({ ttsVoiceName: next }).catch(() => {});
                    }
                  }}
                  className="flex-1 min-w-0 w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[10px] text-slate-200 focus:outline-none truncate"
                  title="On-device mesm-tts neural voices (offline, unlimited, zero API keys)"
                >
                  <optgroup label="Heart v3 Generation (Bundled Offline)">
                    {MESM_TTS_VOICES.filter((v) => v.bundled).map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Phonon Voices (Download Once · Cached Offline)">
                    {MESM_TTS_VOICES.filter((v) => !v.bundled).map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </optgroup>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const previewId = '__voice_preview__';
                    if (speakingMsgId === previewId) {
                      AudioBriefing.stop();
                      setSpeakingMsgId(null);
                    } else {
                      const activeSpec = getMesmVoiceSpec(ttsVoiceName);
                      setSpeakingMsgId(previewId);
                      void AudioBriefing.speakSmart(
                        `Hi! This is ${activeSpec.shortName}, running locally inside your browser. When you speak a command, I will keep my reply short and natural.`,
                        {
                          lang: voiceLang === 'auto' ? 'en-US' : voiceLang,
                          voiceName: ttsVoiceName,
                          rate: 1.0,
                          onStatus: (msg) => setMicStatus(msg),
                          onEnd: () => setSpeakingMsgId((p) => (p === previewId ? null : p)),
                          onError: (err) => {
                            setMicStatus(`mesm-tts error: ${err}`);
                            setSpeakingMsgId((p) => (p === previewId ? null : p));
                          },
                        },
                      ).then((engine) => {
                        if (engine === 'paradee') {
                          setMicStatus(`Playing ${activeSpec.shortName} (mesm-tts · local).`);
                          setTimeout(() => setMicStatus(null), 4000);
                        } else if (engine === 'none') {
                          setSpeakingMsgId((p) => (p === previewId ? null : p));
                        }
                      });
                    }
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600/60 rounded text-[10px] font-medium text-slate-200 shrink-0 whitespace-nowrap"
                  title="Preview selected read-aloud voice"
                >
                  {speakingMsgId === '__voice_preview__' ? 'Stop' : 'Test'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => {
              const val = e.target.value;
              setInput(val);
              if (!val.trim()) dictatedInputRef.current = false;
              if (val.endsWith('@') && !showMentionPicker) {
                setShowMentionPicker(true);
                void refreshMentionCandidates();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (voiceState === 'speaking') {
                  void continuousListenerRef.current.flushCurrentUtterance();
                } else {
                  void handleSend(e);
                }
              }
            }}
            placeholder={
              isTranscribing
                ? 'Transcribing speech...'
                : voiceState === 'speaking'
                ? 'Speaking detected — stop talking or press Enter to finish...'
                : voiceState === 'listening'
                ? 'Continuous voice listening active — speak anytime or type here...'
                : voiceState === 'paused_for_task'
                ? 'Agent working (voice listening paused until done)...'
                : isRunning
                ? 'Agent is working...'
                : 'Describe research or browser task (Enter to send)...'
            }
            disabled={isRunning || isTranscribing}
            rows={2}
            className={`flex-1 nim-glass-input ${
              isListening ? '!border-emerald-400/70 ring-2 ring-emerald-500/20' : ''
            } rounded-xl px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none disabled:opacity-50`}
          />

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={toggleListening}
              disabled={!continuousEnabled && (isRunning || isTranscribing)}
              className={`p-2 rounded-xl border flex items-center justify-center nim-pressable ${
                isTranscribing
                  ? 'nim-accent-pill shadow-md'
                  : voiceState === 'speaking'
                  ? 'bg-emerald-500/30 border-emerald-300/70 text-emerald-100 animate-pulse shadow-lg shadow-emerald-500/30'
                  : voiceState === 'paused_for_task'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : continuousEnabled
                  ? 'bg-sky-500/25 border-sky-400/60 text-sky-200 shadow-lg shadow-sky-500/25'
                  : 'bg-white/[0.07] border-white/[0.12] text-slate-300 hover:bg-white/[0.14] hover:text-white'
              } disabled:opacity-40`}
              title={
                isTranscribing
                  ? 'Transcribing speech...'
                  : continuousEnabled
                  ? 'Turn OFF continuous hands-free listening'
                  : 'Turn ON continuous hands-free voice (auto-detects voice & speech end)'
              }
            >
              {isTranscribing ? (
                <Loader2 className="w-4 h-4 text-brand-400 animate-spin" />
              ) : continuousEnabled ? (
                <MicOff className="w-4 h-4 text-rose-400" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={onStopTask}
                className="p-2 bg-gradient-to-br from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 text-white rounded-xl flex items-center justify-center nim-pressable shadow-lg shadow-rose-900/40 border border-rose-300/30"
                title="Stop Agent"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || isExpandingMentions}
                className="p-2 nim-accent-btn disabled:opacity-35 text-white rounded-xl flex items-center justify-center nim-pressable"
                title="Send Prompt"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
