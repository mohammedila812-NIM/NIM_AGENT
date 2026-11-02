import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkBudget,
  recordUsage,
  resetTaskCounters,
  getModelPricing,
  calculateTokenCost,
  estimateTokenCountFromChars,
  DEFAULT_CONSERVATIVE_PRICING,
} from './cost-guard';
import { PRICING_VERIFIED_ON, PRICING_DISCLAIMER, formatEstimatedCost } from '../llm/model-registry';

describe('Cost Guard Budget Enforcement', () => {
  beforeEach(async () => {
    await resetTaskCounters();
  });

  it('allows calls within the token budget', async () => {
    const check = await checkBudget(1000, 0.5, {
      perTaskTokens: 5000,
      perDayTokens: 20000,
      perDayUsd: 2.0,
    });
    expect(check.allowed).toBe(true);
  });

  it('blocks calls that exceed the per-task token limit', async () => {
    await recordUsage(4500, 0.01);
    const check = await checkBudget(1000, 0.5, {
      perTaskTokens: 5000,
      perDayTokens: 20000,
      perDayUsd: 2.0,
    });
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('Per-task token limit');
  });

  it('blocks calls that exceed the daily USD limit', async () => {
    await recordUsage(1000, 2.5); // exceed $2.00
    const check = await checkBudget(100, 0.5, {
      perTaskTokens: 50000,
      perDayTokens: 200000,
      perDayUsd: 2.0,
    });
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('Daily cost limit');
  });

  describe('Dynamic Model Pricing & Token Estimation (COR-04)', () => {
    it('returns exact pricing for recognized models and zero for local models', () => {
      // Local compute
      expect(getModelPricing('llama3.2', 'ollama')).toEqual({ inputPerMillion: 0, outputPerMillion: 0 });
      expect(getModelPricing('chrome-ai-nano', 'chrome-ai')).toEqual({ inputPerMillion: 0, outputPerMillion: 0 });

      // Flagships
      const claude = getModelPricing('claude-3-5-sonnet-20241022', 'anthropic');
      expect(claude.inputPerMillion).toBe(3.0);
      expect(claude.outputPerMillion).toBe(15.0);

      const gemini = getModelPricing('gemini-2.0-flash', 'google');
      expect(gemini.inputPerMillion).toBe(0.1);
      expect(gemini.outputPerMillion).toBe(0.4);

      const deepseek = getModelPricing('deepseek-r1', 'deepseek');
      expect(deepseek.inputPerMillion).toBe(0.55);
      expect(deepseek.outputPerMillion).toBe(2.19);
    });

    it('uses a conservative fallback rate ($3.00/M input, $15.00/M output) for unknown models', () => {
      const unknown = getModelPricing('some-future-exotic-model-v99', 'custom-provider');
      expect(unknown).toEqual(DEFAULT_CONSERVATIVE_PRICING);
      expect(unknown.inputPerMillion).toBe(3.0);
      expect(unknown.outputPerMillion).toBe(15.0);
    });

    it('separates input vs output token cost calculations', () => {
      const pricing = { inputPerMillion: 3.0, outputPerMillion: 15.0 };
      // 100,000 input tokens = $0.30, 20,000 output tokens = $0.30 -> Total $0.60
      const cost = calculateTokenCost(100_000, 20_000, pricing);
      expect(cost).toBeCloseTo(0.6, 5);
    });

    it('estimates token count from character counts when provider returns no usage', () => {
      expect(estimateTokenCountFromChars(400)).toBe(100);
      expect(estimateTokenCountFromChars(15)).toBe(4);
      expect(estimateTokenCountFromChars(0)).toBe(1); // At least 1 token baseline
    });

    it('exposes PRICING_VERIFIED_ON timestamp and disclaimer for rate auditability', () => {
      expect(PRICING_VERIFIED_ON).toBe('2026-11-02');
      expect(PRICING_DISCLAIMER).toContain('estimates subject to change');
    });

    it('formats costs with "~$" prefix to denote estimated cost values in UI', () => {
      expect(formatEstimatedCost(0.0123)).toBe('~$0.012');
      expect(formatEstimatedCost(0)).toBe('~$0.000');
      expect(formatEstimatedCost(1.5)).toBe('~$1.500');
    });
  });
});
