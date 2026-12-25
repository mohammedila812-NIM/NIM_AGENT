import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
  ProviderConfig,
} from './types';
import { parseSSEStream } from './streaming';

export const DEFAULT_MAX_RETRIES = 5;
export const RETRY_BASE_MS = 2000;

export interface ChatCompletionOptions {
  onRetry?: (attempt: number, maxAttempts: number, delayMs: number, reason: string) => void;
  maxRetries?: number;
  signal?: AbortSignal;
}

function stripMetadata(messages: ChatMessage[]): Omit<ChatMessage, 'metadata'>[] {
  return messages.map(({ metadata: _m, ...rest }) => rest);
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('The user aborted a request.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(signal?.reason ?? new DOMException('The user aborted a request.', 'AbortError'));
    }
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Extracts exact retry delay in milliseconds from HTTP response headers or error body JSON/text.
 */
export function extractRetryDelayMs(
  responseStatus: number,
  headers: Headers | Record<string, string | null | undefined> | undefined,
  errorText: string,
  attempt: number,
): number {
  const getHeader = (name: string): string | null => {
    if (!headers) return null;
    if (typeof (headers as Headers).get === 'function') {
      return (headers as Headers).get(name);
    }
    const rec = headers as Record<string, string | null | undefined>;
    return rec[name.toLowerCase()] ?? rec[name] ?? null;
  };

  // 1. Check standard Retry-After header
  const retryAfter = getHeader('retry-after') || getHeader('x-ratelimit-reset');
  if (retryAfter) {
    const num = parseFloat(retryAfter);
    if (!isNaN(num) && num > 0) {
      // If greater than 100,000 it's likely an epoch timestamp in seconds/ms
      if (num > 1_000_000_000) {
        const targetMs = num > 1_000_000_000_000 ? num : num * 1000;
        const diff = targetMs - Date.now();
        if (diff > 0) return diff + 1500;
      }
      return num * 1000 + 1500;
    }
    const dateParsed = Date.parse(retryAfter);
    if (!isNaN(dateParsed)) {
      const diff = dateParsed - Date.now();
      if (diff > 0) return diff + 1500;
    }
  }

  // 2. Parse Google RPC / OpenAI JSON error body
  if (errorText) {
    try {
      const json = JSON.parse(errorText);
      const errObj = json.error || json;

      // Google RPC RetryInfo detail
      if (Array.isArray(errObj.details)) {
        for (const d of errObj.details) {
          if (d.retryDelay && typeof d.retryDelay === 'string') {
            const secMatch = d.retryDelay.match(/^(\d+(?:\.\d+)?)s$/);
            if (secMatch) {
              return Math.min(60_000, Math.round(parseFloat(secMatch[1]) * 1000) + 1500);
            }
          }
        }
      }

      // Check nested message inside error object
      if (typeof errObj.message === 'string') {
        const msg = errObj.message;
        const match = msg.match(/(?:retry in|retry after|wait|retrydelay.*?)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds|ms)/i);
        if (match) {
          const val = parseFloat(match[1]);
          const unit = match[2].toLowerCase();
          return Math.min(60_000, unit.startsWith('ms') ? Math.round(val) + 1000 : Math.round(val * 1000) + 1500);
        }
      }
    } catch {
      // Body is not JSON, check plain text regex below
    }

    // 3. Regex match on raw error text (require explicit time unit & cap at 60s)
    const textMatch = errorText.match(/(?:retry in|retry after|wait)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds|ms)/i);
    if (textMatch) {
      const val = parseFloat(textMatch[1]);
      const unit = textMatch[2].toLowerCase();
      return Math.min(60_000, unit.startsWith('ms') ? Math.round(val) + 1000 : Math.round(val * 1000) + 1500);
    }
  }

  // 4. Default exponential backoff with jitter
  const backoff = responseStatus === 429 ? 5000 * Math.pow(1.8, attempt) : RETRY_BASE_MS * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 1000);
  return Math.min(60000, Math.round(backoff + jitter));
}

/** Non-streaming chat completion with intelligent rate-limit retry and exact quota wait extraction. */
export async function chatCompletion(
  config: ProviderConfig,
  request: Omit<ChatCompletionRequest, 'stream'>,
  options?: ChatCompletionOptions,
): Promise<ChatCompletionResponse> {
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
    const body: ChatCompletionRequest = {
      ...request,
      messages: stripMetadata(request.messages as ChatMessage[]),
      stream: false,
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const trimmedKey = config.apiKey?.trim();
    if (trimmedKey && config.id !== 'ollama') {
      headers['Authorization'] = `Bearer ${trimmedKey}`;
    }

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      if (options?.signal?.aborted) {
        throw options.signal.reason ?? new DOMException('The user aborted a request.', 'AbortError');
      }

      try {
        const baseUrl = config.baseUrl.replace(/\/+$/, '');
        const timeoutCtrl = new AbortController();
        const timeoutId = setTimeout(() => timeoutCtrl.abort(new Error('LLM request timed out after 60s')), 60_000);
        const onOuterAbort = () => timeoutCtrl.abort(options?.signal?.reason);
        options?.signal?.addEventListener('abort', onOuterAbort, { once: true });
        let res: Response;
        try {
          res = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: timeoutCtrl.signal,
          });
        } finally {
          clearTimeout(timeoutId);
          options?.signal?.removeEventListener('abort', onOuterAbort);
        }

      if (!res.ok) {
        const text = await res.text();
        if (res.status === 403) {
          if (config.id === 'ollama' || config.baseUrl.includes('11434')) {
            throw new Error(
              `Ollama 403 Forbidden: Ollama blocks browser extension requests by default. To fix, set environment variable OLLAMA_ORIGINS="*" and restart Ollama.`
            );
          }
          throw new Error(
            `API error (403 Forbidden): Authorization failed for provider "${config.label}". Please check your API key permissions in Settings. Response: ${text}`
          );
        }

        if (res.status === 401) {
          throw new Error(
            `API error (401 Unauthorized): Invalid API key for provider "${config.label}". Please verify your API key in Settings (gear icon) and click "Save Key & Activate". Response: ${text}`
          );
        }

        if (res.status === 404) {
          throw new Error(
            `API error (404 Not Found): Model "${body.model}" or endpoint not found for provider "${config.label}". Please check your model in Settings. Response: ${text}`
          );
        }

        if (res.status === 410) {
          throw new Error(
            `API error (410 Model Retired): Model "${body.model}" has reached end-of-life on "${config.label}". Please switch to an active model (e.g. meta/llama-3.2-11b-vision-instruct) in Settings. Response: ${text}`
          );
        }

        // Check if rate limited or server error eligible for retry
        const isRetryable = res.status === 429 || res.status === 503 || res.status === 502 || res.status === 504 || res.status === 500;
        if (isRetryable && attempt < maxRetries - 1) {
          if (options?.signal?.aborted) {
            throw options.signal.reason ?? new DOMException('The user aborted a request.', 'AbortError');
          }
          const delayMs = extractRetryDelayMs(res.status, res.headers, text, attempt);
          const reason = res.status === 429 ? 'Rate limit / quota exceeded (429)' : `Server error (${res.status})`;
          options?.onRetry?.(attempt + 1, maxRetries, delayMs, reason);
          await delay(delayMs, options?.signal);
          continue;
        }

        throw new Error(`API error (${res.status}): ${text}`);
      }

      return (await res.json()) as ChatCompletionResponse;
    } catch (err) {
      const isAbort = (err instanceof Error && err.name === 'AbortError') || options?.signal?.aborted;
      if (isAbort) {
        throw err;
      }
      if (attempt === maxRetries - 1) throw err;
      const isNetwork = err instanceof Error && /fetch|network|failed/i.test(err.message);
      if (isNetwork) {
        const delayMs = extractRetryDelayMs(0, undefined, '', attempt);
        options?.onRetry?.(attempt + 1, maxRetries, delayMs, 'Network connection retry');
        await delay(delayMs, options?.signal);
      } else {
        throw err;
      }
    }
  }
  throw new Error('Unreachable completion state');
}

/** Streaming chat completion that yields raw text chunks with retry support. */
export async function* streamChatCompletion(
  config: ProviderConfig,
  request: Omit<ChatCompletionRequest, 'stream'>,
  onChunk?: (text: string) => void,
  options?: ChatCompletionOptions,
): AsyncGenerator<string> {
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const body: ChatCompletionRequest = {
    ...request,
    messages: stripMetadata(request.messages as ChatMessage[]),
    stream: true,
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedKey = config.apiKey?.trim();
  if (trimmedKey && config.id !== 'ollama') {
    headers['Authorization'] = `Bearer ${trimmedKey}`;
  }

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (options?.signal?.aborted) {
      throw options.signal.reason ?? new DOMException('The user aborted a request.', 'AbortError');
    }

    try {
      const baseUrl = config.baseUrl.replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: options?.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        const isRetryable = res.status === 429 || res.status === 503 || res.status === 502;
        if (isRetryable && attempt < maxRetries - 1) {
          if (options?.signal?.aborted) {
            throw options.signal.reason ?? new DOMException('The user aborted a request.', 'AbortError');
          }
          const delayMs = extractRetryDelayMs(res.status, res.headers, text, attempt);
          const reason = res.status === 429 ? 'Rate limit / quota exceeded (429)' : `Server error (${res.status})`;
          options?.onRetry?.(attempt + 1, maxRetries, delayMs, reason);
          await delay(delayMs, options?.signal);
          continue;
        }
        const err = new Error(`API stream error (${res.status}): ${text}`) as Error & { nonRetryable?: boolean };
        err.nonRetryable = true;
        throw err;
      }

      const stream = parseSSEStream(res);
      for await (const chunk of stream) {
        if (options?.signal?.aborted) {
          throw options.signal.reason ?? new DOMException('The user aborted a request.', 'AbortError');
        }
        const text = chunk.choices[0]?.delta?.content;
        if (text) {
          onChunk?.(text);
          yield text;
        }
      }
      return;
    } catch (err) {
      const isAbort = (err instanceof Error && err.name === 'AbortError') || options?.signal?.aborted;
      const isNonRetryable = Boolean((err as { nonRetryable?: boolean } | null)?.nonRetryable);
      if (isAbort || isNonRetryable) {
        throw err;
      }
      if (attempt === maxRetries - 1) throw err;
      const delayMs = extractRetryDelayMs(0, undefined, '', attempt);
      options?.onRetry?.(attempt + 1, maxRetries, delayMs, 'Stream connection retry');
      await delay(delayMs, options?.signal);
    }
  }
}
