import type { ProviderConfig } from './types';
import { chatCompletion } from './client';

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

/**
 * Date when default provider token pricing rates were audited and confirmed against official provider documentation.
 * Pricing rates are estimates subject to change by model providers at any time.
 * Official pricing documentation references:
 * - DeepSeek: https://api-docs.deepseek.com/quick_start/pricing
 * - Anthropic: https://www.anthropic.com/pricing
 * - Google Gemini: https://ai.google.dev/pricing
 * - OpenAI: https://openai.com/api/pricing/
 * - NVIDIA NIM: https://build.nvidia.com/
 * - Groq: https://groq.com/pricing/
 * - Ollama / Local: $0.00 (Self-hosted offline compute)
 */
export const PRICING_VERIFIED_ON = '2026-11-02';

export const PRICING_DISCLAIMER =
  'Token pricing rates are estimates subject to change by model providers. Check provider portals for live billing details.';

/** Formats a calculated USD cost into an explicit estimate label for UI display (e.g. "~$0.012"). */
export function formatEstimatedCost(costUsd: number): string {
  return `~$${costUsd.toFixed(3)}`;
}

/**
 * Clearly-labelled conservative fallback pricing for unknown models ($3.00/M input, $15.00/M output).
 * Matches flagship tier (Claude 3.5 Sonnet / GPT-4o class) to prevent cost overruns on unmetered models.
 */
export const DEFAULT_CONSERVATIVE_PRICING: ModelPricing = {
  inputPerMillion: 3.0,
  outputPerMillion: 15.0,
};

export function getModelPricing(modelId: string, providerId?: string): ModelPricing {
  const lower = modelId.toLowerCase();
  const prov = providerId?.toLowerCase() || '';

  // 1. Local zero-cost compute (explicit provider IDs only — never substring 'local'!)
  if (prov === 'ollama' || prov === 'chrome-ai' || prov === 'nim-local') {
    return { inputPerMillion: 0, outputPerMillion: 0 };
  }

  // 2. DeepSeek
  if (lower.includes('deepseek-r1')) {
    return { inputPerMillion: 0.55, outputPerMillion: 2.19 };
  }
  if (lower.includes('deepseek')) {
    return { inputPerMillion: 0.27, outputPerMillion: 1.1 };
  }

  // 3. Anthropic Claude
  if (lower.includes('claude-3-5-sonnet') || lower.includes('claude-3-7-sonnet') || lower.includes('claude-sonnet')) {
    return { inputPerMillion: 3.0, outputPerMillion: 15.0 };
  }
  if (lower.includes('claude-3-haiku') || lower.includes('claude-haiku')) {
    return { inputPerMillion: 0.8, outputPerMillion: 4.0 };
  }
  if (lower.includes('claude-3-opus') || lower.includes('claude-opus')) {
    return { inputPerMillion: 15.0, outputPerMillion: 75.0 };
  }

  // 4. Google Gemini (version-agnostic: flash-lite, flash, pro)
  if (/gemini.*flash[-_]?lite/.test(lower)) {
    return { inputPerMillion: 0.075, outputPerMillion: 0.3 };
  }
  if (/gemini.*flash/.test(lower)) {
    return { inputPerMillion: 0.1, outputPerMillion: 0.4 };
  }
  if (/gemini.*pro/.test(lower)) {
    return { inputPerMillion: 1.25, outputPerMillion: 5.0 };
  }

  // 5. OpenAI
  if (lower.includes('gpt-4o-mini')) {
    return { inputPerMillion: 0.15, outputPerMillion: 0.6 };
  }
  if (lower.includes('gpt-4o')) {
    return { inputPerMillion: 2.5, outputPerMillion: 10.0 };
  }
  if (/(?:^|[-_/])(o1|o3)(?:$|[-_/])/.test(lower)) {
    return { inputPerMillion: 15.0, outputPerMillion: 60.0 };
  }

  // 6. NVIDIA NIM / Meta Llama
  if (lower.includes('llama-3.2-11b') || lower.includes('llama-3.2-3b') || lower.includes('llama-3.2-1b')) {
    return { inputPerMillion: 0.35, outputPerMillion: 0.35 };
  }
  if (lower.includes('llama-3.3-70b') || lower.includes('llama-3.1-70b')) {
    return { inputPerMillion: 0.88, outputPerMillion: 0.88 };
  }
  if (lower.includes('llama-3.1-405b')) {
    return { inputPerMillion: 3.0, outputPerMillion: 3.0 };
  }
  if (lower.includes('nemotron')) {
    return { inputPerMillion: 0.88, outputPerMillion: 0.88 };
  }
  if (lower.includes('qwen2.5-72b') || lower.includes('qwen-72b')) {
    return { inputPerMillion: 0.9, outputPerMillion: 0.9 };
  }

  // Conservative default for unknown models
  return DEFAULT_CONSERVATIVE_PRICING;
}

export function calculateTokenCost(
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricing,
): number {
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPerMillion;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPerMillion;
  return inputCost + outputCost;
}

export interface DiscoveredModel {
  id: string;
  contextLength: number;
  readonly supportsTools: boolean;
  supportsVision: boolean;
  isAgentTuned: boolean;
  providerLabel: string;
  pricing?: ModelPricing;
}

interface ModelsApiModel {
  id: string;
  context_window?: number;
  capabilities?: {
    vision?: boolean;
    function_calling?: boolean;
  };
}

/** Filter out non-chat models (embeddings, rerankers, vision-only encoders, etc.) */
export function isChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  if (
    lower.includes('embed') ||
    lower.includes('rerank') ||
    lower.includes('clip') ||
    lower.includes('reward') ||
    lower.includes('guardrail') ||
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('sdxl') ||
    lower.includes('stable-diffusion')
  ) {
    return false;
  }
  return true;
}

/**
 * Fetch available models from provider's /v1/models endpoint.
 * Zero hardcoded model IDs. Filters out non-chat models automatically.
 */
export async function discoverModels(config: ProviderConfig): Promise<DiscoveredModel[]> {
  const headers: Record<string, string> = {};
  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
  }

  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/models`, { headers });
  if (!res.ok) {
    throw new Error(`Failed to fetch models (${res.status}): ${await res.text()}`);
  }

  const json = (await res.json()) as { data?: ModelsApiModel[] } | ModelsApiModel[];
  const rawList = Array.isArray(json) ? json : json.data ?? [];

  // Filter out non-chat models (embeddings, rerankers, etc.)
  const chatList = rawList.filter((m) => isChatModel(m.id));

  return chatList.map((m) => ({
    id: m.id,
    contextLength: m.context_window ?? inferContextLength(m.id),
    supportsTools: m.capabilities?.function_calling ?? inferToolSupport(m.id),
    supportsVision: m.capabilities?.vision ?? inferVisionSupport(m.id),
    isAgentTuned: inferAgentTuned(m.id),
    providerLabel: config.label,
    pricing: getModelPricing(m.id, config.id),
  }));
}

/**
 * Live capability probe — sends a minimal tool-call request.
 */
export async function probeToolCapability(
  modelId: string,
  config: ProviderConfig,
): Promise<boolean> {
  if (!isChatModel(modelId)) return false;
  try {
    const res = await chatCompletion(config, {
      model: modelId,
      messages: [{ role: 'user', content: 'What is 2+2?' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'calculate',
            description: 'Return numeric answer',
            parameters: {
              type: 'object',
              properties: { result: { type: 'number' } },
              required: ['result'],
            },
          },
        },
      ],
      tool_choice: 'auto',
      max_tokens: 50,
      temperature: 0,
    });
    return (res.choices[0]?.message?.tool_calls?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

function inferContextLength(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes('2m') || lower.includes('gemini-1.5-pro')) return 2_000_000;
  if (lower.includes('1m') || lower.includes('1000k') || lower.includes('gemini') || lower.includes('glm-5') || lower.includes('nemotron-3')) return 1_000_000;
  if (lower.includes('200k') || lower.includes('claude-3-5') || lower.includes('claude-3-7') || lower.includes('claude-3')) return 200_000;
  if (lower.includes('128k') || lower.includes('llama-3') || lower.includes('llama3') || lower.includes('qwen2.5') || lower.includes('deepseek-r1') || lower.includes('deepseek-v3') || lower.includes('mistral-large')) return 128_000;
  if (lower.includes('64k') || lower.includes('deepseek')) return 64_000;
  if (lower.includes('32k') || lower.includes('mistral') || lower.includes('mixtral') || lower.includes('phi-4')) return 32_768;
  return 32_768;
}

function inferToolSupport(id: string): boolean {
  return /instruct|chat|tool|agent|nemotron|function|glm|qwen|gemini|claude|gpt/i.test(id);
}

export function inferVisionSupport(id: string): boolean {
  const lower = id.toLowerCase();

  // Known text-only model families that do NOT support vision
  if (
    lower.includes('llama-3.3') ||
    lower.includes('llama-3.1') ||
    lower.includes('llama-3-') ||
    lower.includes('nemotron') ||
    lower.includes('mixtral') ||
    lower.includes('mistral-large') ||
    lower.includes('deepseek') ||
    lower.includes('gemma-2') ||
    lower.includes('gemma2') ||
    lower.includes('gpt-3.5') ||
    (lower.startsWith('gpt-4') && !lower.includes('4o') && !lower.includes('turbo') && !lower.includes('4.5'))
  ) {
    // Only permit if ID explicitly contains vision keywords (e.g. llama-3.2-vision)
    if (!lower.includes('vision') && !lower.includes('-vl') && !lower.includes('visual')) {
      return false;
    }
  }

  // Base Ollama text models without vision tag
  if (lower === 'llama3' || lower === 'llama3.1' || lower === 'llama3.2' || lower === 'mistral') {
    return false;
  }

  // Known legacy text-only Claude versions
  if (/^claude-(?:1|2|instant)/i.test(lower)) {
    return false;
  }

  return /vision|(?:^|[-_/])vl(?:$|[-_/])|visual|neva|llava|bakllava|pixtral|moondream|minicpm-v|gemini|claude-(?:3|4|sonnet|opus|haiku)|gpt-4o|gpt-4-turbo|gpt-4\.5|(?:^|[-_/])(o1|o3)(?:$|[-_/])/i.test(id);
}

function inferAgentTuned(id: string): boolean {
  return /instruct|agent|nemotron|tool|glm|chat|gemini|claude|deepseek/i.test(id);
}

/** Sort models for display: agent-tuned first, then by context length desc. */
export function sortModelsForDisplay(models: DiscoveredModel[]): DiscoveredModel[] {
  return [...models].sort((a, b) => {
    // Prioritize popular flagship models at top
    const aIsFlagship = /gemini-2\.0-flash|gemini-1\.5-flash|llama-3\.3|llama-3\.1-70b|nemotron-4-340b|mixtral|qwen2\.5-72b/i.test(a.id);
    const bIsFlagship = /gemini-2\.0-flash|gemini-1\.5-flash|llama-3\.3|llama-3\.1-70b|nemotron-4-340b|mixtral|qwen2\.5-72b/i.test(b.id);
    if (aIsFlagship !== bIsFlagship) return aIsFlagship ? -1 : 1;

    if (a.isAgentTuned !== b.isAgentTuned) return a.isAgentTuned ? -1 : 1;
    return b.contextLength - a.contextLength;
  });
}
