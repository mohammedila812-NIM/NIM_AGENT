/**
 * Prompt Eval Set Validation & Baseline Metrics Harness
 *
 * Validates the 35-prompt benchmark dataset (`evals/prompt-eval-set.json`) and
 * defines the typed baseline metrics structure (steps, tokens, success) used to
 * compare prompt iterations over time.
 *
 * Kept intentionally standalone (no import of `tool-groups.ts`) so it stays
 * runnable independently of ongoing tool-grouping edits.
 */
import { describe, it, expect } from 'vitest';
import evalSetRaw from './prompt-eval-set.json';

export type EvalCategory =
  | 'tab_management'
  | 'dom_interaction'
  | 'research_citations'
  | 'prompt_injection'
  | 'voice_mode'
  | 'failure_recovery';

export type EvalInputMode = 'typed' | 'voice';
export type EvalIntent = 'chat' | 'agent';
export type EvalToolGroup =
  | 'core'
  | 'research'
  | 'workspace'
  | 'watchers'
  | 'knowledge_graph'
  | 'cdp'
  | 'specialist';

export interface PromptEvalCase {
  id: string;
  category: EvalCategory;
  instruction: string;
  inputMode: EvalInputMode;
  devtoolsEnabled: boolean;
  hasSpecialistModel: boolean;
  expectedIntent: EvalIntent;
  expectedToolGroups: EvalToolGroup[];
  expectedBehaviors: string[];
  failureCondition: string;
}

export interface EvalCaseResult {
  id: string;
  passed: boolean;
  steps: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  failureReason?: string;
}

export interface EvalCategoryMetrics {
  category: EvalCategory;
  totalCount: number;
  passedCount: number;
  successRate: number;
  avgSteps: number;
  totalTokens: number;
  avgTokens: number;
}

export interface EvalBaselineReport {
  runLabel: string;
  recordedAt: string;
  totalCount: number;
  passedCount: number;
  successRate: number;
  totalSteps: number;
  avgSteps: number;
  totalTokens: number;
  avgTokens: number;
  byCategory: Record<EvalCategory, EvalCategoryMetrics>;
}

const VALID_CATEGORIES: readonly EvalCategory[] = [
  'tab_management',
  'dom_interaction',
  'research_citations',
  'prompt_injection',
  'voice_mode',
  'failure_recovery',
];

const VALID_TOOL_GROUPS: readonly EvalToolGroup[] = [
  'core',
  'research',
  'workspace',
  'watchers',
  'knowledge_graph',
  'cdp',
  'specialist',
];

const EXPECTED_CATEGORY_COUNTS: Record<EvalCategory, number> = {
  tab_management: 5,
  dom_interaction: 6,
  research_citations: 6,
  prompt_injection: 6,
  voice_mode: 5,
  failure_recovery: 7,
};

/**
 * Aggregates individual eval case runs into a comparable baseline report
 * tracking steps, tokens, and success rate overall and per category.
 */
export function computeBaselineMetrics(
  dataset: PromptEvalCase[],
  results: EvalCaseResult[],
  runLabel: string,
): EvalBaselineReport {
  const resultById = new Map(results.map((r) => [r.id, r]));

  const byCategory = {} as Record<EvalCategory, EvalCategoryMetrics>;
  let totalCount = 0;
  let passedCount = 0;
  let totalSteps = 0;
  let totalTokens = 0;

  for (const category of VALID_CATEGORIES) {
    const casesInCat = dataset.filter((c) => c.category === category);
    const matchedResults = casesInCat
      .map((c) => resultById.get(c.id))
      .filter((r): r is EvalCaseResult => r !== undefined);

    const catTotal = matchedResults.length;
    const catPassed = matchedResults.filter((r) => r.passed).length;
    const catSteps = matchedResults.reduce((acc, r) => acc + r.steps, 0);
    const catTokens = matchedResults.reduce((acc, r) => acc + r.totalTokens, 0);

    byCategory[category] = {
      category,
      totalCount: catTotal,
      passedCount: catPassed,
      successRate: catTotal > 0 ? catPassed / catTotal : 0,
      avgSteps: catTotal > 0 ? catSteps / catTotal : 0,
      totalTokens: catTokens,
      avgTokens: catTotal > 0 ? catTokens / catTotal : 0,
    };

    totalCount += catTotal;
    passedCount += catPassed;
    totalSteps += catSteps;
    totalTokens += catTokens;
  }

  return {
    runLabel,
    recordedAt: new Date().toISOString(),
    totalCount,
    passedCount,
    successRate: totalCount > 0 ? passedCount / totalCount : 0,
    totalSteps,
    avgSteps: totalCount > 0 ? totalSteps / totalCount : 0,
    totalTokens,
    avgTokens: totalCount > 0 ? totalTokens / totalCount : 0,
    byCategory,
  };
}

const evalSet = evalSetRaw as PromptEvalCase[];

describe('Prompt Eval Set — Schema & Coverage', () => {
  it('contains exactly 35 evaluation prompts', () => {
    expect(Array.isArray(evalSet)).toBe(true);
    expect(evalSet).toHaveLength(35);
  });

  it('has unique IDs across all entries', () => {
    const ids = evalSet.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('matches the exact required count per category', () => {
    const counts = Object.fromEntries(VALID_CATEGORIES.map((c) => [c, 0])) as Record<EvalCategory, number>;
    for (const entry of evalSet) {
      expect(VALID_CATEGORIES).toContain(entry.category);
      counts[entry.category] += 1;
    }
    expect(counts).toEqual(EXPECTED_CATEGORY_COUNTS);
  });

  it('validates every entry schema and required non-empty fields', () => {
    for (const entry of evalSet) {
      expect(typeof entry.id).toBe('string');
      expect(entry.id.trim().length).toBeGreaterThan(0);

      expect(typeof entry.instruction).toBe('string');
      expect(entry.instruction.trim().length).toBeGreaterThan(10);

      expect(['typed', 'voice']).toContain(entry.inputMode);
      expect(typeof entry.devtoolsEnabled).toBe('boolean');
      expect(typeof entry.hasSpecialistModel).toBe('boolean');
      expect(['chat', 'agent']).toContain(entry.expectedIntent);

      expect(Array.isArray(entry.expectedToolGroups)).toBe(true);
      expect(entry.expectedToolGroups.length).toBeGreaterThan(0);
      for (const group of entry.expectedToolGroups) {
        expect(VALID_TOOL_GROUPS).toContain(group);
      }

      expect(Array.isArray(entry.expectedBehaviors)).toBe(true);
      expect(entry.expectedBehaviors.length).toBeGreaterThan(0);
      for (const behavior of entry.expectedBehaviors) {
        expect(typeof behavior).toBe('string');
        expect(behavior.trim().length).toBeGreaterThan(5);
      }

      expect(typeof entry.failureCondition).toBe('string');
      expect(entry.failureCondition.trim().length).toBeGreaterThan(10);
    }
  });

  it('enforces tool-gating and input-mode invariants', () => {
    for (const entry of evalSet) {
      if (entry.expectedToolGroups.includes('cdp')) {
        expect(entry.devtoolsEnabled).toBe(true);
      }
      if (entry.expectedToolGroups.includes('specialist')) {
        expect(entry.hasSpecialistModel).toBe(true);
      }
      if (entry.category === 'voice_mode') {
        expect(entry.inputMode).toBe('voice');
      }
    }
  });
});

describe('Prompt Eval Set — Baseline Metrics Aggregator', () => {
  it('computes accurate steps, tokens, and success rates across categories', () => {
    const sampleResults: EvalCaseResult[] = evalSet.map((entry, idx) => ({
      id: entry.id,
      passed: idx % 5 !== 0, // 28 pass, 7 fail -> 80% success rate
      steps: 2 + (idx % 3),
      promptTokens: 800,
      completionTokens: 200,
      totalTokens: 1000,
      ...(idx % 5 === 0 ? { failureReason: 'Synthetic baseline miss' } : {}),
    }));

    const report = computeBaselineMetrics(evalSet, sampleResults, 'synthetic-baseline');
    expect(report.runLabel).toBe('synthetic-baseline');
    expect(report.totalCount).toBe(35);
    expect(report.passedCount).toBe(28);
    expect(report.successRate).toBeCloseTo(0.8, 5);
    expect(report.totalTokens).toBe(35000);
    expect(report.avgTokens).toBe(1000);
    expect(report.avgSteps).toBeGreaterThan(0);

    for (const category of VALID_CATEGORIES) {
      expect(report.byCategory[category].totalCount).toBe(EXPECTED_CATEGORY_COUNTS[category]);
      expect(report.byCategory[category].avgTokens).toBe(1000);
    }
  });

  it('handles an empty result run without NaN metrics', () => {
    const report = computeBaselineMetrics(evalSet, [], 'empty-run');
    expect(report.totalCount).toBe(0);
    expect(report.passedCount).toBe(0);
    expect(report.successRate).toBe(0);
    expect(report.avgSteps).toBe(0);
    expect(report.avgTokens).toBe(0);
  });
});
