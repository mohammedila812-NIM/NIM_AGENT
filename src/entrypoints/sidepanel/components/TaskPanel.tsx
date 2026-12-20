import React, { useState, useEffect, useRef } from 'react';
import { Trash2, Bookmark, CheckCircle2, AlertCircle, Clock, RotateCcw, Zap, Loader2, Circle, Square, ShieldCheck, Eye, EyeOff, Lock } from 'lucide-react';
import { listTasks, listMacros, deleteTask, deleteMacro, saveMacro, type StoredTask, type Macro, type MacroAction } from '../../../lib/storage/tasks';
import { executeMacro, extractMacroDomains } from '../../../lib/agent/macro-executor';
import { isTabIncognito } from '../../../lib/security/incognito';

interface TaskPanelProps {
  onRunMacro: (instruction: string) => void;
}

export const TaskPanel: React.FC<TaskPanelProps> = ({ onRunMacro }) => {
  const [tasks, setTasks] = useState<StoredTask[]>([]);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [replayStatus, setReplayStatus] = useState<{
    macroId: string;
    step: number;
    total: number;
    message: string;
    success?: boolean;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedSteps, setRecordedSteps] = useState<MacroAction[]>([]);
  const [reviewingRecording, setReviewingRecording] = useState(false);
  const [recordName, setRecordName] = useState('');
  const [recordStartDomain, setRecordStartDomain] = useState<string | undefined>(undefined);
  const [recordError, setRecordError] = useState<string | null>(null);

  // Liquid Glass masked modal for sensitive macro replay inputs (replaces window.prompt)
  const [sensitivePrompt, setSensitivePrompt] = useState<{
    fieldClass: string;
    targetLabel?: string;
  } | null>(null);
  const [sensitiveInputVal, setSensitiveInputVal] = useState('');
  const [showSensitiveVal, setShowSensitiveVal] = useState(false);
  const sensitiveResolverRef = useRef<((val: string | null) => void) | null>(null);

  const resolveSensitivePrompt = (val: string | null) => {
    const resolver = sensitiveResolverRef.current;
    sensitiveResolverRef.current = null;
    setSensitivePrompt(null);
    setSensitiveInputVal('');
    setShowSensitiveVal(false);
    resolver?.(val);
  };

  const loadData = async () => {
    const [t, m] = await Promise.all([listTasks(), listMacros()]);
    setTasks(t);
    setMacros(m);
  };

  useEffect(() => {
    void loadData();

    // Hydrate any in-progress macro recording state from background session storage
    chrome.runtime?.sendMessage?.({ type: 'GET_MACRO_RECORDING_STATE' })
      .then((res) => {
        const s = res as { ok?: boolean; active?: boolean; startDomain?: string; steps?: MacroAction[] } | undefined;
        if (s?.ok && s.active) {
          setIsRecording(true);
          setRecordStartDomain(s.startDomain);
          setRecordedSteps(Array.isArray(s.steps) ? s.steps : []);
        }
      })
      .catch(() => {});

    const listener = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'local') {
        const hasTaskOrMacroChange = Object.keys(changes).some(
          (k) => k.startsWith('task:') || k.startsWith('macro:')
        );
        if (hasTaskOrMacroChange) {
          void loadData();
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  useEffect(() => {
    if (!isRecording) return;

    const msgListener = (msg: unknown) => {
      const m = msg as { type?: string; action?: MacroAction };
      if (m?.type === 'RECORDED_MACRO_STEP' && m.action) {
        setRecordedSteps((prev) => [...prev, m.action!]);
      }
    };

    const tabUpdateListener = (tabId: number, changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (changeInfo.status === 'complete' && tab.active && tab.url && /^https?:\/\//i.test(tab.url)) {
        chrome.tabs.sendMessage(tabId, { type: 'START_MACRO_RECORDING' }).catch(() => {});
      }
    };

    chrome.runtime?.onMessage?.addListener(msgListener);
    chrome.tabs?.onUpdated?.addListener(tabUpdateListener);
    return () => {
      chrome.runtime?.onMessage?.removeListener(msgListener);
      chrome.tabs?.onUpdated?.removeListener(tabUpdateListener);
    };
  }, [isRecording]);

  const handleStartRecording = async () => {
    setRecordError(null);
    if (await isTabIncognito()) {
      setRecordError('Zero-token workflow recording is disabled in Incognito windows.');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      setRecordError('Open a normal webpage (http/https) first to record a workflow.');
      return;
    }
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'START_MACRO_RECORDING' });
      let startDom: string | undefined;
      try {
        startDom = new URL(tab.url).hostname.replace(/^www\./, '').toLowerCase();
      } catch {
        startDom = undefined;
      }
      setRecordStartDomain(startDom);
      setRecordedSteps([]);
      setReviewingRecording(false);
      setIsRecording(true);
      chrome.runtime?.sendMessage?.({ type: 'START_MACRO_RECORDING_BG', startDomain: startDom }).catch(() => {});
    } catch {
      setRecordError('Could not attach recorder to this tab — reload the webpage once and retry.');
    }
  };

  const handleStopRecording = async () => {
    setIsRecording(false);
    try {
      const tabs = await chrome.tabs.query({});
      for (const t of tabs) {
        if (t.id) {
          chrome.tabs.sendMessage(t.id, { type: 'STOP_MACRO_RECORDING' }).catch(() => {});
        }
      }
    } catch { /* ignore */ }
    let stepsToReview = recordedSteps;
    let domainToUse = recordStartDomain;
    try {
      const res = await chrome.runtime?.sendMessage?.({ type: 'STOP_MACRO_RECORDING_BG' }) as
        | { ok?: boolean; steps?: MacroAction[]; startDomain?: string }
        | undefined;
      if (res?.ok && Array.isArray(res.steps) && res.steps.length > stepsToReview.length) {
        stepsToReview = res.steps;
        setRecordedSteps(res.steps);
      }
      if (res?.startDomain) {
        domainToUse = res.startDomain;
        setRecordStartDomain(res.startDomain);
      }
    } catch { /* ignore */ }
    if (stepsToReview.length > 0) {
      setRecordName(`Recorded Flow (${domainToUse || 'web'})`);
      setReviewingRecording(true);
    }
  };

  const handleSaveRecordedMacro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recordedSteps.length === 0) return;
    try {
      const allowedDomains = extractMacroDomains(recordedSteps, recordStartDomain);
      await saveMacro({
        macroId: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: recordName.trim() || `Recorded Flow`,
        instruction: `Replay user-recorded ${recordedSteps.length}-step workflow on ${allowedDomains.join(', ') || 'current site'}`,
        actionSequence: recordedSteps,
        allowedDomains,
        createdAt: Date.now(),
        runCount: 0,
      });
      setReviewingRecording(false);
      setRecordedSteps([]);
      setRecordName('');
      await loadData();
    } catch (err: unknown) {
      setRecordError(err instanceof Error ? err.message : 'Failed to save recorded macro.');
    }
  };

  const handleDeleteTask = async (id: string) => {
    await deleteTask(id);
    void loadData();
  };

  const handleDeleteMacro = async (id: string) => {
    await deleteMacro(id);
    void loadData();
  };

  const handleReplayMacro = async (macro: Macro) => {
    if (!macro.actionSequence || macro.actionSequence.length === 0) {
      onRunMacro(macro.instruction);
      return;
    }

    setReplayingId(macro.macroId);
    setReplayStatus({
      macroId: macro.macroId,
      step: 0,
      total: macro.actionSequence.length,
      message: 'Initializing deterministic replay...',
    });

    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const targetTab = tabs.find(t => t.active && t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')))
        ?? tabs.find(t => t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')))
        ?? tabs.find(t => t.url && !t.url.startsWith('chrome-extension://') && !t.url.startsWith('chrome://') && t.url !== 'about:blank')
        ?? tabs[0];
      const targetTabId = targetTab?.id;
      if (!targetTabId) {
        throw new Error('No active browser tab found to replay macro.');
      }

      const result = await executeMacro(macro, targetTabId, {
        onPromptSensitiveInput: async (fieldClass, targetLabel) => {
          return new Promise<string | null>((resolve) => {
            sensitiveResolverRef.current = resolve;
            setSensitiveInputVal('');
            setShowSensitiveVal(false);
            setSensitivePrompt({ fieldClass, targetLabel });
          });
        },
        onStepStart: (step, total, action) => {
          setReplayStatus({
            macroId: macro.macroId,
            step,
            total,
            message: `Step ${step}/${total}: ${action.tool} ${action.targetLabel ? `("${action.targetLabel}")` : ''}`,
          });
        },
        onStepComplete: (step, total, stepResult) => {
          setReplayStatus({
            macroId: macro.macroId,
            step,
            total,
            message: stepResult.success
              ? `Step ${step}/${total} complete${stepResult.healed ? ' (Self-Healed)' : ''}`
              : `Step ${step}/${total} failed: ${stepResult.error || 'Unknown error'}`,
            success: stepResult.success,
          });
        },
      });

      setReplayStatus({
        macroId: macro.macroId,
        step: result.stepsCompleted,
        total: result.totalSteps,
        message: result.success
          ? `✓ Replayed ${result.stepsCompleted}/${result.totalSteps} steps in 0ms! (${result.tokensUsed} tokens)`
          : `Replay stopped at step ${result.stepsCompleted + 1}: ${result.error || 'Failed'}`,
        success: result.success,
      });

      await loadData();
    } catch (err: unknown) {
      setReplayStatus({
        macroId: macro.macroId,
        step: 0,
        total: macro.actionSequence.length,
        message: err instanceof Error ? err.message : 'Replay execution failed',
        success: false,
      });
    } finally {
      setReplayingId(null);
      setTimeout(() => {
        setReplayStatus(null);
      }, 6000);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-transparent text-slate-100 nim-scroll-fade-top">
      {/* Reusable Macros + Zero-Token Live Recorder */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-400">
            <Bookmark className="w-4 h-4" />
            <span>Saved Macros (Deterministic Replay)</span>
          </div>
          {!isRecording ? (
            <button
              type="button"
              onClick={() => void handleStartRecording()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-semibold flex items-center gap-1.5 transition"
              title="Record your own clicks & inputs as a 0-token Macro"
            >
              <Circle className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
              <span>Record Workflow</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStopRecording()}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold flex items-center gap-1.5 animate-pulse transition"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>Stop ({recordedSteps.length})</span>
            </button>
          )}
        </div>

        {recordError && (
          <div className="p-2 rounded-lg bg-rose-950/50 border border-rose-700/50 text-[11px] text-rose-200">
            {recordError}
          </div>
        )}

        {isRecording && (
          <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 text-xs space-y-1">
            <div className="flex items-center justify-between text-rose-200 font-medium">
              <span>Recording browser clicks &amp; inputs (0 tokens)...</span>
              <span className="font-mono text-[10px]">{recordedSteps.length} steps</span>
            </div>
            <p className="text-[10px] text-slate-400">
              Sensitive inputs (passwords, cards, OTPs) are automatically masked as placeholders and never stored.
            </p>
          </div>
        )}

        {reviewingRecording && recordedSteps.length > 0 && (
          <form onSubmit={(ev) => void handleSaveRecordedMacro(ev)} className="p-3 rounded-xl bg-slate-800/90 border border-indigo-500/40 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Review Recorded Workflow ({recordedSteps.length} steps)
              </span>
              <button
                type="button"
                onClick={() => {
                  setReviewingRecording(false);
                  setRecordedSteps([]);
                }}
                className="text-slate-400 hover:text-slate-200 text-[11px]"
              >
                Discard
              </button>
            </div>
            <div className="text-[10px] text-slate-400">
              Allowed Domains:{' '}
              <span className="font-mono text-emerald-300">
                {extractMacroDomains(recordedSteps, recordStartDomain).join(', ') || 'current domain'}
              </span>
            </div>
            <div className="max-h-28 overflow-y-auto space-y-1 bg-slate-950/60 p-2 rounded border border-slate-800 font-mono text-[10px]">
              {recordedSteps.map((s, idx) => (
                <div key={idx} className="truncate text-slate-300">
                  {idx + 1}. <span className="text-amber-300">{s.tool}</span> → {s.targetLabel || String(s.args?.target || '')}
                  {typeof s.args?.value === 'string' ? ` (${s.args.value})` : ''}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={recordName}
                onChange={(e) => setRecordName(e.target.value)}
                placeholder="Name this macro..."
                required
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium text-xs"
              >
                Confirm &amp; Save
              </button>
            </div>
          </form>
        )}

        {macros.length === 0 ? (
          <p className="text-xs text-slate-500 italic bg-slate-800/40 p-3 rounded-lg border border-slate-800">
            No saved macros yet. Save successful task runs from the Trace tab to replay them directly with 0 token cost.
          </p>
        ) : (
          <div className="space-y-2">
            {macros.map((macro) => {
              const isRunningThis = replayingId === macro.macroId;
              const hasStatus = replayStatus?.macroId === macro.macroId;

              return (
                <div
                  key={macro.macroId}
                  className="nim-glass-card rounded-2xl p-3 flex flex-col gap-2 hover:border-white/20 transition"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-medium text-slate-200">{macro.name}</h4>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-300 font-mono border border-indigo-500/20">
                          {macro.actionSequence?.length || 0} steps
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{macro.instruction}</p>
                      <span className="text-[10px] text-slate-500 mt-0.5 inline-block">
                        Executed {macro.runCount} times · 0 tokens
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => void handleReplayMacro(macro)}
                        disabled={isRunningThis}
                        className="p-1.5 bg-brand-600/20 text-brand-400 hover:bg-brand-600 hover:text-white rounded-lg transition flex items-center gap-1 text-xs font-semibold px-2"
                        title="Replay deterministically"
                      >
                        {isRunningThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span>Replay</span>
                      </button>
                      <button
                        onClick={() => handleDeleteMacro(macro.macroId)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 transition"
                        title="Delete Macro"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Replay Status Banner */}
                  {hasStatus && (
                    <div
                      className={`text-[11px] p-2 rounded-lg border flex items-center gap-2 ${
                        replayStatus.success === true
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                          : replayStatus.success === false
                          ? 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                          : 'bg-slate-950/80 text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      {isRunningThis && <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" />}
                      <span className="truncate">{replayStatus.message}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Task Execution History */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-300">
          <Clock className="w-4 h-4" />
          <span>Recent Tasks</span>
        </div>

        {tasks.length === 0 ? (
          <p className="text-xs text-slate-500 italic bg-slate-800/40 p-3 rounded-lg border border-slate-800">
            No past tasks recorded.
          </p>
        ) : (
          <div className="space-y-2">
            {tasks.map((task) => (
              <div
                key={task.taskId}
                className="nim-glass-card rounded-2xl p-3 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-medium text-slate-200 line-clamp-2">
                    {task.instruction}
                  </span>
                  <button
                    onClick={() => handleDeleteTask(task.taskId)}
                    className="text-slate-500 hover:text-rose-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="flex items-center gap-1">
                    {task.status === 'done' && <CheckCircle2 className="w-3 h-3 text-brand-400" />}
                    {task.status === 'error' && <AlertCircle className="w-3 h-3 text-rose-400" />}
                    {task.status === 'paused' && <RotateCcw className="w-3 h-3 text-amber-400" />}
                    <span className={`capitalize ${task.status === 'paused' ? 'text-amber-400 font-medium' : ''}`}>
                      {task.status}
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    {task.status === 'paused' && (
                      <button
                        onClick={() => {
                          chrome.runtime.sendMessage({
                            type: 'AGENT_RESUME',
                            taskId: task.taskId,
                          }).catch(() => {});
                        }}
                        className="px-2 py-0.5 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/30 rounded flex items-center gap-1 font-medium transition"
                        title="Resume Interrupted Task"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        <span>Resume</span>
                      </button>
                    )}
                    <span>{new Date(task.createdAt).toLocaleTimeString()}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {/* Liquid Glass Sensitive Input Modal for Macro Replay */}
      {sensitivePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nim-sensitive-macro-title"
          data-testid="sensitive-macro-modal"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = sensitiveInputVal;
              resolveSensitivePrompt(val.length > 0 ? val : null);
            }}
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900/85 backdrop-blur-xl p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center gap-2 text-amber-300">
              <Lock className="w-4 h-4 shrink-0" />
              <h3 id="nim-sensitive-macro-title" className="text-sm font-semibold">
                Sensitive Input Required
              </h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This macro step requires <span className="font-mono text-amber-200">{sensitivePrompt.fieldClass}</span>
              {sensitivePrompt.targetLabel ? ` for "${sensitivePrompt.targetLabel}"` : ''}.
              Your entry is used in memory only and is never saved back to the macro.
            </p>
            <div className="relative">
              <input
                type={showSensitiveVal ? 'text' : 'password'}
                value={sensitiveInputVal}
                onChange={(e) => setSensitiveInputVal(e.target.value)}
                autoFocus
                autoComplete="off"
                placeholder={`Enter ${sensitivePrompt.fieldClass}...`}
                data-testid="sensitive-macro-input"
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => setShowSensitiveVal((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                title={showSensitiveVal ? 'Hide value' : 'Show value'}
                aria-label={showSensitiveVal ? 'Hide value' : 'Show value'}
              >
                {showSensitiveVal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => resolveSensitivePrompt(null)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!sensitiveInputVal}
                data-testid="sensitive-macro-confirm"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 transition"
              >
                Confirm &amp; Fill
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
