import { appendSecurityEvent } from '../security/audit-log';
export {
  getModelPricing,
  calculateTokenCost,
  DEFAULT_CONSERVATIVE_PRICING,
  type ModelPricing,
} from '../llm/model-registry';

/**
 * Estimates token count from character count when LLM provider returns no usage object.
 * Fallback baseline: 1 token ≈ 4 characters.
 */
export function estimateTokenCountFromChars(charCount: number): number {
  return Math.max(1, Math.ceil(charCount / 4));
}

export interface CostLimits {
  perTaskTokens: number; // default 200,000
  perDayTokens: number; // default 1,000,000
  perDayUsd: number; // default $5.00
}

export const DEFAULT_LIMITS: CostLimits = {
  perTaskTokens: 200_000,
  perDayTokens: 1_000_000,
  perDayUsd: 5.0,
};

export interface CostState {
  todayDate: string;
  todayTokens: number;
  todayCostUsd: number;
  taskTokens: number;
  taskCostUsd: number;
}

const KEY = 'costState';
const workerTokenUsage = new Map<string, number>();
let costWriteQueue: Promise<unknown> = Promise.resolve();

function withCostLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = costWriteQueue.then(fn, fn);
  costWriteQueue = next.then(() => undefined, () => undefined);
  return next;
}

async function loadState(): Promise<CostState> {
  const today = new Date().toISOString().slice(0, 10);
  const r = await chrome.storage.local.get(KEY);
  const stored = r[KEY] as CostState | undefined;
  if (!stored || stored.todayDate !== today) {
    return { todayDate: today, todayTokens: 0, todayCostUsd: 0, taskTokens: 0, taskCostUsd: 0 };
  }
  return stored;
}

async function saveState(state: CostState): Promise<void> {
  await chrome.storage.local.set({ [KEY]: state });
}

export async function resetTaskCounters(): Promise<void> {
  await withCostLock(async () => {
    const state = await loadState();
    await saveState({ ...state, taskTokens: 0, taskCostUsd: 0 });
    workerTokenUsage.clear();
  });
}

export async function resetDailyCounters(): Promise<void> {
  await withCostLock(async () => {
    const today = new Date().toISOString().slice(0, 10);
    await saveState({ todayDate: today, todayTokens: 0, todayCostUsd: 0, taskTokens: 0, taskCostUsd: 0 });
  });
}

/** Check if next call is within budget. */
export async function checkBudget(
  estimatedTokens: number,
  costPerMillionTokens: number,
  limits: CostLimits = DEFAULT_LIMITS,
): Promise<{ allowed: boolean; reason?: string }> {
  const state = await loadState();
  const estimatedCost = (estimatedTokens / 1_000_000) * costPerMillionTokens;

  if (state.taskTokens + estimatedTokens > limits.perTaskTokens) {
    const reason = `Per-task token limit (${limits.perTaskTokens.toLocaleString()}) would be exceeded`;
    await appendSecurityEvent({ type: 'cost_limit_hit', limitType: 'per_task', detail: reason });
    return { allowed: false, reason };
  }
  if (state.todayTokens + estimatedTokens > limits.perDayTokens) {
    const reason = `Daily token limit (${limits.perDayTokens.toLocaleString()}) would be exceeded`;
    await appendSecurityEvent({ type: 'cost_limit_hit', limitType: 'per_day', detail: reason });
    return { allowed: false, reason };
  }
  if (state.todayCostUsd + estimatedCost > limits.perDayUsd) {
    const reason = `Daily cost limit ($${limits.perDayUsd.toFixed(2)}) would be exceeded`;
    await appendSecurityEvent({ type: 'cost_limit_hit', limitType: 'per_day', detail: reason });
    return { allowed: false, reason };
  }
  return { allowed: true };
}

/** Allocate and check token budget for an individual sub-agent worker. */
export function checkWorkerBudget(
  workerId: string,
  estimatedTokens: number,
  workerMaxTokens = 25_000,
): { allowed: boolean; reason?: string } {
  const current = workerTokenUsage.get(workerId) ?? 0;
  if (current + estimatedTokens > workerMaxTokens) {
    return {
      allowed: false,
      reason: `Worker token allocation (${workerMaxTokens.toLocaleString()}) exceeded for sub-agent ${workerId}`,
    };
  }
  return { allowed: true };
}

/** Record usage for an individual worker sub-agent. */
export function recordWorkerUsage(workerId: string, tokensUsed: number): void {
  const current = workerTokenUsage.get(workerId) ?? 0;
  workerTokenUsage.set(workerId, current + tokensUsed);
}

/** Clear worker quota when worker completes. */
export function clearWorkerBudget(workerId: string): void {
  workerTokenUsage.delete(workerId);
}

/** Record usage after completing an LLM step (serialized to avoid RMW races). */
export async function recordUsage(tokensUsed: number, costUsd: number): Promise<CostState> {
  return withCostLock(async () => {
    const state = await loadState();
    const updated: CostState = {
      ...state,
      todayTokens: state.todayTokens + tokensUsed,
      todayCostUsd: state.todayCostUsd + costUsd,
      taskTokens: state.taskTokens + tokensUsed,
      taskCostUsd: state.taskCostUsd + costUsd,
    };
    await saveState(updated);
    return updated;
  });
}

export async function getCurrentCostState(): Promise<CostState> {
  return loadState();
}
