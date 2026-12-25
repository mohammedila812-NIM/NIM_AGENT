import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, ListTodo, BookOpen, Activity, ShieldCheck, Settings, Bell, HardDrive, Code, Wrench, Power, MoreHorizontal } from 'lucide-react';
import { ChatPanel, type ChatMessageItem, type AgentStep } from './components/ChatPanel';
import { TaskPanel } from './components/TaskPanel';
import { ResearchPanel } from './components/ResearchPanel';
import { TracePanel } from './components/TracePanel';
import { SecurityLog } from './components/SecurityLog';
import { SettingsPanel } from './components/SettingsPanel';
import { WatchPanel } from './components/WatchPanel';
import { WorkspacePanel } from './components/WorkspacePanel';
import { CodingSpacePanel } from './components/CodingSpacePanel';
import { getCurrentCostState } from '../../lib/agent/cost-guard';
import { sliceRecentPrompts } from '../../lib/agent/session-memory';
import { playAlertChime } from '../../lib/voice/speech';

type Tab = 'chat' | 'trace' | 'workspace' | 'code' | 'tasks' | 'monitors' | 'research' | 'security' | 'settings';
type UiTheme = 'emerald' | 'cyan' | 'iris' | 'amber';

const UI_THEMES: Array<{ id: UiTheme; label: string; dot: string }> = [
  { id: 'emerald', label: 'Aurora Emerald', dot: 'linear-gradient(135deg,#10b981,#06b6d4)' },
  { id: 'cyan', label: 'Liquid Cyan', dot: 'linear-gradient(135deg,#0ea5e9,#6366f1)' },
  { id: 'iris', label: 'Iris Prism', dot: 'linear-gradient(135deg,#8b5cf6,#ec4899)' },
  { id: 'amber', label: 'Solar Amber', dot: 'linear-gradient(135deg,#f59e0b,#f43f5e)' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('chat');
  const [uiTheme, setUiTheme] = useState<UiTheme>('emerald');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [currentInstruction, setCurrentInstruction] = useState('');
  const [taskStatus, setTaskStatus] = useState('idle');
  const [hitlDetail, setHitlDetail] = useState<string | null>(null);
  const [hitlRequiresDoubleConfirm, setHitlRequiresDoubleConfirm] = useState(false);
  const [traceSteps, setTraceSteps] = useState<
    Array<{
      stepNumber: number;
      reasoning: string;
      toolName?: string;
      toolArgs?: Record<string, unknown>;
      result?: string;
    }>
  >([]);
  const [costState, setCostState] = useState({ taskTokens: 0, todayTokens: 0, todayCostUsd: 0 });

  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: 'welcome',
      sender: 'agent',
      text: 'Hello! I am your NIM AI agent. I can research the web, automate interactions, extract data, and fill forms safely. What should we accomplish?',
      timestamp: Date.now(),
    },
  ]);

  // Per-task animated step cards
  const [agentSteps, setAgentSteps] = useState<AgentStep[]>([]);
  const [devtoolsActive, setDevtoolsActive] = useState(false);
  const [workspaceTargetPath, setWorkspaceTargetPath] = useState<string | null>(null);

  useEffect(() => {
    const checkDevTools = async () => {
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const currentTabId = tabs[0]?.id;
        if (currentTabId) {
          const r = await chrome.storage.session.get(`devtools_tier_${currentTabId}`);
          setDevtoolsActive(!!r[`devtools_tier_${currentTabId}`]);
        }
      } catch { /* ignore */ }
    };
    void checkDevTools();
    const onTabActivated = () => { void checkDevTools(); };
    const onStorageChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && Object.keys(changes).some((k) => k.startsWith('devtools_tier_'))) {
        void checkDevTools();
      }
    };
    chrome.tabs?.onActivated?.addListener(onTabActivated);
    chrome.storage?.onChanged?.addListener(onStorageChange);
    return () => {
      chrome.tabs?.onActivated?.removeListener(onTabActivated);
      chrome.storage?.onChanged?.removeListener(onStorageChange);
    };
  }, []);

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  const voiceTaskIdsRef = useRef<Set<string>>(new Set());
  const [autoSpeakRequest, setAutoSpeakRequest] = useState<{ msgId: string; text: string } | null>(null);
  useEffect(() => {
    activeTaskIdRef.current = activeTaskId;
  }, [activeTaskId]);

  // Setup streaming port to background service worker with auto-reconnect + keepalive heartbeat
  useEffect(() => {
    let port: chrome.runtime.Port | null = null;
    let unmounted = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const finalizedTaskIds = new Set<string>();

    const handleMsg = (msg: unknown) => {
      const m = msg as {
        type?: string;
        taskId?: string;
        chunk?: string;
        status?: string;
        detail?: string;
        requiresDoubleConfirmation?: boolean;
        finalResult?: string;
        stepNumber?: number;
        tool?: string;
        args?: Record<string, unknown>;
        reasoning?: string;
        result?: string;
        target?: string;
        summary?: string;
        autonomousInstruction?: string;
        withSound?: boolean;
        fromStep?: number;
      };

      if (m.type === 'AGENT_STEP') {
        // Ignore stale events from a previously aborted task when another task is active
        if (m.taskId && activeTaskIdRef.current && m.taskId !== activeTaskIdRef.current) return;
        // Update or insert the animated step card
        setAgentSteps(prev => {
          const idx = prev.findIndex(s => s.stepNumber === m.stepNumber);
          const updated: AgentStep = {
            stepNumber: m.stepNumber ?? 0,
            tool: m.tool,
            args: m.args,
            reasoning: m.reasoning,
            status: (m.status as AgentStep['status']) ?? 'running',
            result: m.result,
          };
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              ...updated,
              reasoning: updated.reasoning || copy[idx].reasoning,
              result: updated.result || copy[idx].result,
            };
            return copy;
          }
          return [...prev, updated];
        });

        // Also populate Reasoning Trace telemetry
        setTraceSteps(prev => {
          const idx = prev.findIndex(s => s.stepNumber === m.stepNumber);
          const updatedTrace = {
            stepNumber: m.stepNumber ?? 0,
            reasoning: m.reasoning ?? '',
            toolName: m.tool,
            toolArgs: m.args,
            result: m.result,
            isUndoable: false,
          };
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              ...updatedTrace,
              reasoning: updatedTrace.reasoning || copy[idx].reasoning,
              result: updatedTrace.result || copy[idx].result,
              toolName: updatedTrace.toolName || copy[idx].toolName,
              toolArgs: updatedTrace.toolArgs || copy[idx].toolArgs,
            };
            return copy;
          }
          return [...prev, updatedTrace];
        });
      } else if (m.type === 'STREAM_DONE') {
        if (m.taskId && finalizedTaskIds.has(m.taskId)) return;
        if (m.taskId) finalizedTaskIds.add(m.taskId);

        setTaskStatus('done');
        setActiveTaskId(null);

        // Mark all running steps as done
        setAgentSteps(prev => prev.map(s => s.status === 'running' ? { ...s, status: 'done' } : s));

        const responseText = m.finalResult;
        if (responseText && responseText.trim().length > 0) {
          const msgId = crypto.randomUUID();
          const trimmedReply = responseText.trim();
          setMessages(prev => [
            ...prev,
            {
              id: msgId,
              sender: 'agent',
              text: trimmedReply,
              timestamp: Date.now(),
            },
          ]);
          // Automatically turn on read-aloud when this task was issued via audio input
          if (m.taskId && voiceTaskIdsRef.current.has(m.taskId)) {
            voiceTaskIdsRef.current.delete(m.taskId);
            setAutoSpeakRequest({ msgId, text: trimmedReply });
          }
        } else if (m.taskId) {
          voiceTaskIdsRef.current.delete(m.taskId);
        }
      } else if (m.type === 'TASK_RESUMING') {
        if (m.taskId) setActiveTaskId(m.taskId);
        setTaskStatus('running');
        setActiveTab('chat');
      } else if (m.type === 'TASK_STATUS' && m.status) {
        if ((m.status === 'hitl_waiting' || m.status === 'running') && m.taskId) {
          setActiveTaskId(prev => prev ?? m.taskId!);
        }
        setTaskStatus(m.status);
        if (m.status === 'hitl_waiting') {
          setHitlDetail(m.detail ?? null);
          setHitlRequiresDoubleConfirm(Boolean(m.requiresDoubleConfirmation));
        } else {
          setHitlDetail(null);
          setHitlRequiresDoubleConfirm(false);
        }
        if (m.status === 'error') {
          if (m.taskId && finalizedTaskIds.has(m.taskId)) return;
          if (m.taskId) finalizedTaskIds.add(m.taskId);

          setActiveTaskId(null);
          setAgentSteps(prev => prev.map(s => s.status === 'running' ? { ...s, status: 'error' } : s));
          setMessages(prev => [
            ...prev,
            {
              id: crypto.randomUUID(),
              sender: 'error',
              text: m.detail || 'An unexpected error occurred during execution.',
              timestamp: Date.now(),
            },
          ]);
        } else if (m.status === 'done' || m.status === 'paused') {
          setActiveTaskId(null);
        }
      } else if (m.type === 'PLAY_ALERT_SOUND') {
        void chrome.storage?.local?.get('alertSoundPreset').then((res) => {
          const preset = res?.alertSoundPreset as 'chime' | 'double' | 'muted' | undefined;
          if (preset === 'muted') return;
          void playAlertChime(preset === 'double' ? 'double' : 'chime');
        }).catch(() => { void playAlertChime('chime'); });
      } else if (m.type === 'PAGE_CHANGE_DETECTED') {
        if (m.withSound !== false) {
          void chrome.storage?.local?.get('alertSoundPreset').then((res) => {
            const preset = res?.alertSoundPreset as 'chime' | 'double' | 'muted' | undefined;
            if (preset === 'muted') return;
            void playAlertChime(preset === 'double' ? 'double' : 'chime');
          }).catch(() => { void playAlertChime('chime'); });
        }
        const detail = m.autonomousInstruction
          ? `\n\n*Autonomously Executing:* "${m.autonomousInstruction}"`
          : '\n\n*What would you like me to do?*';
        setMessages(prev => [
          ...prev,
          {
            id: crypto.randomUUID(),
            sender: 'agent',
            text: `🚨 **Sentinel Change Detected on page:**\n\n${m.summary}\n\n*Target:* \`${m.target || 'page'}\`${detail}`,
            timestamp: Date.now(),
          },
        ]);
      }
    };

    const connectPort = () => {
      if (unmounted) return;
      try {
        port = chrome.runtime.connect({ name: 'sidepanel-stream' });
        portRef.current = port;
        port.onMessage.addListener(handleMsg);
        port.onDisconnect.addListener(() => {
          portRef.current = null;
          port = null;
          if (!unmounted && !reconnectTimer) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              connectPort();
            }, 800);
          }
        });
      } catch {
        // Fallback retry on transient worker wake failure
        if (!unmounted && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connectPort();
          }, 1500);
        }
      }
    };

    connectPort();

    // Heartbeat only while a task is actively running (avoids idle worker wakeups — L-03)
    const interval = setInterval(() => {
      if (!activeTaskIdRef.current) return;
      if (portRef.current) {
        try {
          portRef.current.postMessage({ type: 'HEARTBEAT' });
        } catch {
          // Disconnected — onDisconnect will reconnect
        }
      } else {
        connectPort();
      }
      void getCurrentCostState().then(setCostState);
    }, 10_000);

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(interval);
      try { port?.disconnect(); } catch { /* ignore */ }
    };
  }, []);

  const handleStartTask = async (
    instruction: string,
    visionOptIn: boolean,
    explicitTabId?: number,
    isVoiceInput = false,
  ) => {
    const id = crypto.randomUUID();
    if (isVoiceInput) {
      voiceTaskIdsRef.current.add(id);
    }
    setActiveTaskId(id);
    setCurrentInstruction(instruction);
    setAgentSteps([]);   // clear step cards for new task
    setTraceSteps([]);
    setTaskStatus('running');
    setAutoSpeakRequest(null);

    setMessages(prev => [
      ...prev,
      {
        id: crypto.randomUUID(),
        sender: 'user',
        text: instruction,
        timestamp: Date.now(),
      },
    ]);

    // Send ONLY the last 2 user prompts (and their assistant responses) to prevent quadratic context latency
    const rawHistory = messages
      .filter((m) => m.id !== 'welcome' && m.sender !== 'error' && m.text.trim().length > 0)
      .map((m) => ({
        role: (m.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.text,
      }));

    const history = sliceRecentPrompts(rawHistory, 2);

    chrome.runtime.sendMessage({
      type: 'AGENT_START',
      taskId: id,
      instruction,
      visionOptIn,
      isVoiceInput: Boolean(isVoiceInput),
      conversationHistory: history,
      tabId: explicitTabId ?? await (async () => {
        const tabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
        const activeWeb = tabs.find((t) => t.active && t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')));
        const firstWeb = tabs.find((t) => t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')));
        return (activeWeb ?? firstWeb)?.id;
      })(),
    });
  };

  const handleStopTask = () => {
    if (activeTaskId || taskStatus === 'running') {
      chrome.runtime.sendMessage({ type: 'AGENT_STOP', taskId: activeTaskId || undefined });
      setActiveTaskId(null);
      setTaskStatus('paused');
      setAgentSteps(prev => prev.map(s => s.status === 'running' ? { ...s, status: 'error' } : s));
    }
  };

  // Handle right-click Context Menu tasks and Watch background sound broadcasts
  const handleStartTaskRef = useRef(handleStartTask);
  handleStartTaskRef.current = handleStartTask;

  const handledContextTaskIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const claimContextTask = (pending: { id?: string; instruction?: string; tabId?: number; timestamp?: number }): boolean => {
      if (!pending.instruction) return false;
      const key = pending.id || `${pending.tabId ?? 'none'}:${pending.timestamp ?? 0}:${pending.instruction}`;
      if (handledContextTaskIdsRef.current.has(key)) return false;
      handledContextTaskIdsRef.current.add(key);
      if (handledContextTaskIdsRef.current.size > 50) {
        const first = handledContextTaskIdsRef.current.values().next().value;
        if (first) handledContextTaskIdsRef.current.delete(first);
      }
      return true;
    };

    const consumePendingContextTask = async () => {
      try {
        if (!chrome.storage?.session) return;
        const data = await chrome.storage.session.get('pendingContextTask');
        const pending = data?.pendingContextTask as { id?: string; instruction?: string; tabId?: number; timestamp?: number } | undefined;
        if (pending?.instruction) {
          await chrome.storage.session.remove('pendingContextTask');
          if (!claimContextTask(pending)) return;
          setActiveTab('chat');
          void handleStartTaskRef.current(pending.instruction, false, pending.tabId);
        }
      } catch { /* ignore */ }
    };
    void consumePendingContextTask();

    const runtimeListener = (message: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.id && typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id !== chrome.runtime.id) {
        return;
      }
      const msg = message as { type?: string; id?: string; instruction?: string; tabId?: number; timestamp?: number };
      if (msg?.type === 'PLAY_ALERT_SOUND') {
        void chrome.storage?.local?.get('alertSoundPreset').then((res) => {
          const preset = res?.alertSoundPreset as 'chime' | 'double' | 'muted' | undefined;
          if (preset === 'muted') return;
          void playAlertChime(preset === 'double' ? 'double' : 'chime');
        }).catch(() => {
          void playAlertChime('chime');
        });
      } else if (msg?.type === 'CONTEXT_MENU_TASK' && msg.instruction) {
        if (chrome.storage?.session) {
          void chrome.storage.session.remove('pendingContextTask').catch(() => {});
        }
        if (!claimContextTask(msg)) return;
        setActiveTab('chat');
        void handleStartTaskRef.current(msg.instruction, false, msg.tabId);
      }
    };
    chrome.runtime?.onMessage?.addListener(runtimeListener);
    return () => {
      chrome.runtime?.onMessage?.removeListener(runtimeListener);
    };
  }, []);

  // ESC Kill-Switch (COR-03): Global Escape listener in sidepanel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (activeTaskId || taskStatus === 'running')) {
        e.preventDefault();
        handleStopTask();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTaskId, taskStatus]);

  const handleHITLResponse = (approved: boolean, doubleConfirmed?: boolean) => {
    if (portRef.current && activeTaskId) {
      portRef.current.postMessage({
        type: 'HITL_RESPONSE',
        taskId: activeTaskId,
        approved,
        doubleConfirmed,
      });
      setHitlDetail(null);
    }
  };

  const primaryTabs: Array<{ id: Tab; title: string; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'chat', title: 'Chat & Control', label: 'Chat', icon: MessageSquare },
    { id: 'trace', title: 'Reasoning Trace', label: 'Trace', icon: Activity },
    { id: 'workspace', title: 'NIM Workspace (Virtual Files & Notes)', label: 'Files', icon: HardDrive },
    { id: 'tasks', title: 'Tasks & Macros', label: 'Tasks', icon: ListTodo },
    { id: 'monitors', title: 'Scheduled Monitors', label: 'Watch', icon: Bell },
  ];

  const secondaryTabs: Array<{ id: Tab; title: string; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'code', title: 'Coding Space (Editor & Sandbox)', label: 'Coding Space', icon: Code },
    { id: 'research', title: 'Research Notes', label: 'Research', icon: BookOpen },
    { id: 'security', title: 'Security Log', label: 'Security Log', icon: ShieldCheck },
    { id: 'settings', title: 'Settings', label: 'Settings', icon: Settings },
  ];

  const isSecondaryActive = secondaryTabs.some((t) => t.id === activeTab);
  const activeDockIndex = isSecondaryActive
    ? primaryTabs.length
    : Math.max(0, primaryTabs.findIndex((t) => t.id === activeTab));

  useEffect(() => {
    void chrome.storage?.local?.get('nimUiTheme').then((res) => {
      const saved = res?.nimUiTheme as UiTheme | undefined;
      if (saved && UI_THEMES.some((t) => t.id === saved)) {
        setUiTheme(saved);
        document.documentElement.dataset.nimTheme = saved;
      } else {
        document.documentElement.dataset.nimTheme = 'emerald';
      }
    }).catch(() => {});
  }, []);

  const handleSelectTheme = (next: UiTheme) => {
    setUiTheme(next);
    document.documentElement.dataset.nimTheme = next;
    void chrome.storage?.local?.set({ nimUiTheme: next }).catch(() => {});
  };

  return (
    <div data-nim-theme={uiTheme} className="flex flex-col h-screen w-full nim-canvas-bg text-slate-100 overflow-hidden font-sans relative">
      {/* Floating Translucent Top Header */}
      <header className="h-12 border-b nim-glass-chrome flex items-center justify-between px-3.5 shrink-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <img
              src="/logo.jpg"
              alt="NIM Agent"
              className="w-7 h-7 rounded-[10px] object-cover shadow-md shadow-brand-500/20 border border-white/15"
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0b111d] transition-colors ${
                taskStatus === 'running' || taskStatus === 'hitl_waiting'
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-slate-500'
              }`}
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-[13px] font-semibold nim-title text-slate-50 truncate">NIM Agent</h1>
            <p className="text-[10px] text-slate-400/90 font-mono truncate">Any Model · Local-First</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {devtoolsActive && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-[10px] text-sky-200 font-mono nim-materialize">
              <Wrench className="w-3 h-3 text-sky-300" />
              <span>CDP Live</span>
              <button
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'DEVTOOLS_KILL_SWITCH' });
                  setDevtoolsActive(false);
                }}
                title="Kill all active DevTools sessions"
                className="ml-0.5 p-0.5 hover:bg-rose-500/30 text-rose-300 rounded-full nim-pressable"
              >
                <Power className="w-2.5 h-2.5" />
              </button>
            </div>
          )}

          {/* Live Liquid Glass Theme Accent Swatches */}
          <div
            className="flex items-center gap-1 px-1.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.11]"
            role="group"
            aria-label="Color theme"
          >
            {UI_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                title={`Theme: ${t.label}`}
                aria-label={`Switch theme to ${t.label}`}
                onClick={() => handleSelectTheme(t.id)}
                className={`w-3 h-3 rounded-full nim-pressable ${
                  uiTheme === t.id ? 'ring-2 ring-white/80 scale-110' : 'opacity-65 hover:opacity-100'
                }`}
                style={{ background: t.dot }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen(false);
              setActiveTab('settings');
            }}
            title="Settings"
            className={`p-1.5 rounded-full border nim-pressable ${
              activeTab === 'settings'
                ? 'nim-accent-pill'
                : 'bg-white/[0.06] border-white/[0.10] text-slate-300 hover:bg-white/[0.12]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main View Area */}
      <main key={activeTab} className="flex-1 overflow-hidden flex flex-col nim-materialize pb-1">
        {activeTab === 'chat' && (
          <ChatPanel
            activeTaskId={activeTaskId}
            onStartTask={handleStartTask}
            onStopTask={handleStopTask}
            messages={messages}
            agentSteps={agentSteps}
            taskStatus={taskStatus}
            hitlDetail={hitlDetail}
          hitlRequiresDoubleConfirm={hitlRequiresDoubleConfirm}
            onHITLResponse={handleHITLResponse}
            costState={costState}
            autoSpeakRequest={autoSpeakRequest}
            onAutoSpeakHandled={() => setAutoSpeakRequest(null)}
            onOpenSettings={() => setActiveTab('settings')}
            onClearChat={() => {
              if (activeTaskId) return;
              setMessages([
                {
                  id: `welcome_${Date.now()}`,
                  sender: 'agent',
                  text: 'Chat cleared. Ready for your next research or browser automation task!',
                  timestamp: Date.now(),
                },
              ]);
              setAgentSteps([]);
              setTraceSteps([]);
            }}
          />
        )}
        {activeTab === 'trace' && (
          <TracePanel
            activeTaskId={activeTaskId}
            instruction={currentInstruction}
            traceSteps={traceSteps}
          />
        )}
        {activeTab === 'workspace' && <WorkspacePanel initialSelectedPath={workspaceTargetPath} />}
        {activeTab === 'code' && <CodingSpacePanel />}
        {activeTab === 'tasks' && <TaskPanel onRunMacro={(m) => handleStartTask(m, false)} />}
        {activeTab === 'monitors' && <WatchPanel />}
        {activeTab === 'research' && <ResearchPanel onOpenWorkspacePath={(path) => { if (path) setWorkspaceTargetPath(path); setActiveTab('workspace'); }} />}
        {activeTab === 'security' && <SecurityLog />}
        {activeTab === 'settings' && <SettingsPanel />}
      </main>

      {/* Origin-Anchored More Glass Sheet */}
      {moreMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setMoreMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute bottom-[68px] right-3 z-40 w-44 p-1.5 rounded-2xl nim-glass-elevated nim-popover-enter origin-bottom-right">
            {secondaryTabs.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMoreMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium nim-pressable ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
                      : 'text-slate-200 hover:bg-white/[0.08] border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Floating Apple Liquid Glass Bottom Dock with Sliding Spring Indicator */}
      <div className="px-2.5 pb-2.5 pt-1 shrink-0 z-30">
        <nav
          aria-label="Primary navigation"
          className="relative grid grid-cols-6 p-1 rounded-2xl nim-glass-elevated"
        >
          {/* Shared-element sliding active pill */}
          <div
            aria-hidden="true"
            className="absolute top-1 bottom-1 left-1 rounded-xl border pointer-events-none"
            style={{
              width: `calc((100% - 8px) / 6)`,
              transform: `translateX(${activeDockIndex * 100}%)`,
              transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
              background: 'var(--nim-accent-soft)',
              borderColor: 'var(--nim-accent-rim)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), 0 4px 16px rgba(0,0,0,0.28)',
            }}
          />

          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setActiveTab(tab.id);
                }}
                title={tab.title}
                className={`relative z-10 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl nim-pressable ${
                  active ? 'nim-accent-text' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-medium leading-none nim-label">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            title="More Tools (Code, Research, Security, Settings)"
            className={`relative z-10 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl nim-pressable ${
              isSecondaryActive || moreMenuOpen ? 'nim-accent-text' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[9px] font-medium leading-none nim-label">More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
