import React, { useState } from 'react';
import { Activity, Undo2, Save, Terminal, ChevronDown, ChevronRight, Check, FileCode, Shield, X, Globe } from 'lucide-react';
import { extractMacroDomains } from '../../../lib/agent/macro-executor';
import { isTabIncognito } from '../../../lib/security/incognito';
import { saveMacro } from '../../../lib/storage/tasks';
import { redactObject, redactSensitiveText } from '../../../lib/security/redact';
import { exportWorkflowToVFS } from '../../../lib/export/playwright-generator';

interface TraceStep {
  stepNumber: number;
  reasoning: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  result?: string;
  isUndoable?: boolean;
  workerName?: string;
}

interface TracePanelProps {
  activeTaskId: string | null;
  instruction: string;
  traceSteps: TraceStep[];
  onUndoAction?: (actionIndex: number) => void;
}

export const TracePanel: React.FC<TracePanelProps> = ({
  activeTaskId: _activeTaskId,
  instruction,
  traceSteps,
  onUndoAction,
}) => {
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [macroName, setMacroName] = useState('');
  const [savedMacro, setSavedMacro] = useState(false);
  const [exportedPlaywright, setExportedPlaywright] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewDomains, setReviewDomains] = useState<string[]>([]);
  const [macroError, setMacroError] = useState<string | null>(null);

  const toggleStep = (stepNum: number) => {
    setExpandedSteps((prev) => ({ ...prev, [stepNum]: !prev[stepNum] }));
  };

  const handleExportPlaywright = async () => {
    if (traceSteps.length === 0) return;
    const actions = traceSteps
      .filter((s) => s.toolName)
      .map((s) => ({
        action: {
          type: s.toolName!,
          ...s.toolArgs,
        },
      }));
    const { code } = await exportWorkflowToVFS(actions, { testName: instruction || 'Trace Workflow' });
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(code);
      }
    } catch {
      // clipboard error is non-fatal
    }
    setExportedPlaywright(true);
    setTimeout(() => setExportedPlaywright(false), 2500);
  };

  const handleOpenReview = async () => {
    if (!macroName.trim() || traceSteps.length === 0) return;
    if (await isTabIncognito()) {
      setMacroError('Macros cannot be saved in Incognito mode.');
      setTimeout(() => setMacroError(null), 3000);
      return;
    }

    const actions = traceSteps
      .filter((s) => s.toolName)
      .map((s) => ({
        tool: s.toolName!,
        args: s.toolArgs,
        targetLabel: (s.toolArgs?.target as string) || (s.reasoning ? s.reasoning.slice(0, 100) : undefined),
        reasoning: s.reasoning,
      }));

    let currentDomain: string | undefined;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url) currentDomain = new URL(tab.url).hostname;
    } catch {
      // ignore
    }

    const domains = extractMacroDomains(actions, currentDomain);
    setReviewDomains(domains);
    setShowReviewModal(true);
  };

  const handleConfirmSave = async () => {
    try {
      const actions = traceSteps
        .filter((s) => s.toolName)
        .map((s) => ({
          tool: s.toolName!,
          args: s.toolArgs,
          targetLabel: (s.toolArgs?.target as string) || (s.reasoning ? s.reasoning.slice(0, 100) : undefined),
          reasoning: s.reasoning,
        }));

      await saveMacro({
        macroId: crypto.randomUUID(),
        name: macroName.trim(),
        instruction,
        actionSequence: actions,
        allowedDomains: reviewDomains,
        createdAt: Date.now(),
        runCount: 0,
      });

      setShowReviewModal(false);
      setSavedMacro(true);
      setMacroName('');
      setTimeout(() => setSavedMacro(false), 2000);
    } catch (err) {
      setMacroError(err instanceof Error ? err.message : String(err));
      setTimeout(() => setMacroError(null), 3000);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-900 text-slate-100">
      {macroError && (
        <div className="bg-rose-950/90 border border-rose-700/80 rounded-xl p-3 text-xs text-rose-300">
          {macroError}
        </div>
      )}

      {/* Macro Review Modal */}
      {showReviewModal && (
        <div className="bg-slate-950/95 border-2 border-brand-500/70 rounded-xl p-3.5 space-y-3 shadow-2xl">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-brand-400" />
              <h3 className="font-semibold text-xs text-slate-100">Review Macro Before Saving</h3>
            </div>
            <button
              onClick={() => setShowReviewModal(false)}
              className="text-slate-400 hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5 text-xs text-slate-300">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 font-medium">Name:</span>
              <span className="text-slate-100 font-semibold">{macroName}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium flex items-center gap-1">
                <Globe className="w-3 h-3 text-sky-400" />
                <span>Allowed Domains ({reviewDomains.length}):</span>
              </span>
              <div className="flex flex-wrap gap-1 mt-1">
                {reviewDomains.length > 0 ? (
                  reviewDomains.map((d) => (
                    <span key={d} className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 text-[10px] text-sky-300 rounded font-mono">
                      {d}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] text-slate-500 italic">No specific domains bound</span>
                )}
              </div>
            </div>

            <div className="pt-1">
              <span className="text-slate-400 font-medium">Step Sequence ({traceSteps.filter((s) => s.toolName).length} steps):</span>
              <div className="max-h-36 overflow-y-auto mt-1 space-y-1 pr-1 font-mono text-[10px]">
                {traceSteps
                  .filter((s) => s.toolName)
                  .map((s, idx) => (
                    <div key={idx} className="bg-slate-900 border border-slate-800 p-1.5 rounded flex items-center justify-between">
                      <span className="text-brand-300">{idx + 1}. {s.toolName}</span>
                      <span className="text-slate-400 truncate max-w-[150px]">
                        {(s.toolArgs?.target as string) || (s.toolArgs?.url as string) || s.reasoning?.slice(0, 30)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              onClick={() => setShowReviewModal(false)}
              className="px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirmSave}
              className="px-3 py-1 bg-brand-600 hover:bg-brand-500 text-white font-medium rounded-lg text-xs flex items-center gap-1.5 shadow"
            >
              <Check className="w-3.5 h-3.5" />
              Confirm & Save Macro
            </button>
          </div>
        </div>
      )}
      {/* Header & Save as Macro */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-brand-400">
          <Activity className="w-4 h-4" />
          <span>Execution Trace (Reason → Act → Observe)</span>
        </div>
      </div>

      {traceSteps.length > 0 && (
        <div className="bg-slate-800/80 border border-slate-700/80 rounded-xl p-3 flex gap-2">
          <input
            type="text"
            value={macroName}
            onChange={(e) => setMacroName(e.target.value)}
            placeholder="Macro name to review & save..."
            className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-brand-500"
          />
          <button
            onClick={handleOpenReview}
            disabled={!macroName.trim()}
            className="px-3 py-1 bg-brand-600 hover:bg-brand-500 disabled:opacity-40 text-white rounded-lg text-xs flex items-center gap-1 transition"
          >
            {savedMacro ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {savedMacro ? 'Saved' : 'Review & Save'}
          </button>
          <button
            onClick={handleExportPlaywright}
            className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs flex items-center gap-1 transition"
            title="Export actions to /code/automation.spec.ts in Workspace & Copy to Clipboard"
          >
            {exportedPlaywright ? <Check className="w-3.5 h-3.5" /> : <FileCode className="w-3.5 h-3.5" />}
            {exportedPlaywright ? 'Copied & Saved' : 'Export Playwright'}
          </button>
        </div>
      )}

      {traceSteps.length === 0 ? (
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-6 text-center space-y-2">
          <Terminal className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-slate-300">No Active Trace</p>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            Start a task in the Chat tab to see the live step-by-step reasoning, tool dispatch, and observation telemetry.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {traceSteps.map((step, idx) => (
            <div
              key={step.stepNumber}
              className="bg-slate-800/80 border border-slate-700/80 rounded-xl overflow-hidden shadow-sm"
            >
              {/* Step Header */}
              <button
                onClick={() => toggleStep(step.stepNumber)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-slate-750 text-left transition"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  {expandedSteps[step.stepNumber] ? (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-brand-400 font-mono">
                    Step {step.stepNumber}
                  </span>
                  {step.workerName && (
                    <span className="px-1.5 py-0.5 bg-purple-900/60 border border-purple-700/60 rounded text-[10px] font-mono text-purple-300">
                      Sub-Agent: {step.workerName}
                    </span>
                  )}
                  {step.toolName && (
                    <span className="px-1.5 py-0.5 bg-slate-900 border border-slate-700 rounded text-[11px] font-mono text-slate-300">
                      {step.toolName}
                    </span>
                  )}
                </div>

                {step.isUndoable && onUndoAction && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUndoAction(idx);
                    }}
                    className="p-1 text-slate-400 hover:text-amber-400 rounded transition"
                    title="Undo Action"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </button>

              {/* Step Detail */}
              {expandedSteps[step.stepNumber] && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-2 border-t border-slate-700/50 text-xs">
                  {/* Reasoning */}
                  {step.reasoning && (
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Reasoning
                      </span>
                      <p className="mt-0.5 text-slate-200 whitespace-pre-wrap">{step.reasoning}</p>
                    </div>
                  )}

                  {/* Tool Arguments */}
                  {step.toolArgs && (
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Arguments
                      </span>
                      <pre className="mt-0.5 bg-slate-950 p-2 rounded text-[11px] font-mono text-slate-300 overflow-x-auto border border-slate-800">
                        {JSON.stringify(redactObject(step.toolArgs), null, 2)}
                      </pre>
                    </div>
                  )}

                  {/* Observation Result */}
                  {step.result && (
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Observation
                      </span>
                      <pre className="mt-0.5 bg-slate-950 p-2 rounded text-[11px] font-mono text-slate-300 overflow-x-auto border border-slate-800 whitespace-pre-wrap">
                        {redactSensitiveText(step.result)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
