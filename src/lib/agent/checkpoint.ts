import type { ChatMessage } from '../llm/types';
import type { AgentAction } from '../messaging/protocol';
import { isTabIncognito } from '../security/incognito';
import { redactSensitiveText } from '../security/redact';
import { classifyFieldString, maskSensitiveValue } from '../security/sensitive-fields';

export type CheckpointStatus = 'running' | 'paused' | 'hitl_waiting' | 'plan_preview' | 'done' | 'error';

export interface AgentCheckpoint {
  version: 1;
  taskId: string;
  status: CheckpointStatus;
  currentStepIndex: number;
  originalIntent: string;
  taskScopeDomains: string[];
  transcript: ChatMessage[];
  pendingToolCall?: AgentAction;
  actionLog: Array<{ action: AgentAction; timestamp: number; undone?: boolean }>;
  timestamp: number;
  originalTimestamp?: number;
}

const PREFIX = 'checkpoint:';

function sanitizeCheckpointForStorage(cp: AgentCheckpoint): AgentCheckpoint {
  const sanitizedTranscript = cp.transcript.map((msg) => {
    if (typeof msg.content === 'string') {
      return { ...msg, content: redactSensitiveText(msg.content) };
    }
    return msg;
  });

  const sanitizedActionLog = cp.actionLog.map((entry) => {
    const action = { ...entry.action } as any;
    const toolName = action.tool ?? action.type;
    if ((toolName === 'type_text' || toolName === 'trusted_type' || toolName === 'act_on_element') && typeof action.value === 'string' && action.value) {
      const fieldDesc = `${action.target || ''} ${action.selector || ''} ${action.fieldName || ''}`;
      const classification = classifyFieldString(fieldDesc, action.value);
      if (classification.isSensitive) {
        action.value = maskSensitiveValue(action.value, classification.fieldClass);
      }
    }
    if (toolName === 'fill_form' && Array.isArray(action.fields)) {
      action.fields = action.fields.map((f: Record<string, unknown>) => {
        if (typeof f.value === 'string' && f.value) {
          const desc = `${f.label || ''} ${f.name || ''} ${f.selector || ''} ${f.target || ''}`;
          const cls = classifyFieldString(desc, f.value);
          if (cls.isSensitive) {
            return { ...f, value: maskSensitiveValue(f.value, cls.fieldClass) };
          }
        }
        return f;
      });
    }
    return { ...entry, action };
  });

  return {
    ...cp,
    transcript: sanitizedTranscript,
    actionLog: sanitizedActionLog,
    originalTimestamp: cp.originalTimestamp ?? cp.timestamp,
    timestamp: Date.now(),
  };
}

export async function saveCheckpoint(cp: AgentCheckpoint): Promise<void> {
  if (await isTabIncognito()) {
    return;
  }
  const cleanCp = sanitizeCheckpointForStorage(cp);
  await chrome.storage.local.set({ [`${PREFIX}${cp.taskId}`]: cleanCp });
}

export async function loadCheckpoint(taskId: string): Promise<AgentCheckpoint | null> {
  const r = await chrome.storage.local.get(`${PREFIX}${taskId}`);
  return (r[`${PREFIX}${taskId}`] as AgentCheckpoint | undefined) ?? null;
}

export async function deleteCheckpoint(taskId: string): Promise<void> {
  await chrome.storage.local.remove(`${PREFIX}${taskId}`);
}

/** Return all checkpoints with status 'running' (interrupted tasks). */
export async function findInterruptedTasks(): Promise<AgentCheckpoint[]> {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([k, v]) => k.startsWith(PREFIX) && (v as AgentCheckpoint).status === 'running')
    .map(([, v]) => v as AgentCheckpoint);
}
