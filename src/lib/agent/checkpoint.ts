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
    if (action.tool === 'type_text' && action.value) {
      const fieldDesc = `${action.target || ''} ${action.selector || ''}`;
      const classification = classifyFieldString(fieldDesc, action.value);
      if (classification.isSensitive) {
        action.value = maskSensitiveValue(action.value, classification.fieldClass);
      }
    }
    return { ...entry, action };
  });

  return {
    ...cp,
    transcript: sanitizedTranscript,
    actionLog: sanitizedActionLog,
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
