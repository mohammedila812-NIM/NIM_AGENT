/**
 * Shared Security Redaction Helper
 *
 * Sanitizes sensitive credentials, JWTs, Authorization headers, Cookies,
 * URL tokens, passwords, and sensitive storage keys BEFORE data reaches
 * LLMs, specialist sub-agents, or logs.
 */

// ── Patterns ─────────────────────────────────────────────────────────────────

// JWT regex: header.payload.signature where header begins with eyJ (base64 encoded JSON)
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

// Sensitive URL query params
const SENSITIVE_PARAM_NAMES = [
  'api_key',
  'apikey',
  'token',
  'access_token',
  'auth',
  'authorization',
  'secret',
  'client_secret',
  'password',
  'id_token',
  'session',
  'session_id',
  'code',
  'refresh_token',
];

const URL_PARAM_PATTERN = new RegExp(
  `([?&](?:${SENSITIVE_PARAM_NAMES.join('|')})=)([^&\\s#]+)`,
  'gi',
);

// Header patterns in raw text (e.g. HTTP headers or console logs)
const AUTH_HEADER_PATTERN = /(authorization:[ \t]*)(?:(?:bearer|basic|token)[ \t]+)?([^\r\n,]+)/gi;
const COOKIE_HEADER_PATTERN = /(cookie:\s*)([^\r\n]+)/gi;
const SET_COOKIE_HEADER_PATTERN = /(set-cookie:\s*)([^\r\n]+)/gi;

// Sensitive JSON / key-value assignments
const SENSITIVE_KV_PATTERN = new RegExp(
  `(["']?(?:password|passcode|secret|api_?key|access_?token|auth_?token|private_?key)["']?\\s*[:=]\\s*["'])([^"'\r\n]+)(["'])`,
  'gi',
);

// Storage & URL query key patterns that hold tokens or secrets
const SENSITIVE_KEY_PATTERN = /token|auth|session|secret|credential|password|jwt|private|key/i;

// Credit Card regex (13-19 digits with optional spaces or dashes)
const CARD_PATTERN = /\b(?:\d{4}[ -]?){3}\d{4}\b|\b\d{13,19}\b/g;

// Bank routing & account numbers (contextual: routing/account followed by 6-17 digits)
const BANK_PATTERN = /\b(?:routing|account|aba|acct|iban|swift)[-_:\s]+([A-Z0-9]{6,34})\b/gi;

// Standalone IBAN pattern (2 country letters, 2 check digits, 11-30 alphanumerics)
const STANDALONE_IBAN_PATTERN = /\b[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}\b/g;

// Crypto Wallets
const EVM_WALLET_PATTERN = /\b0x[a-fA-F0-9]{40}\b/g;
const BTC_WALLET_PATTERN = /\b(?:[13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[a-zA-HJ-NP-Z0-9]{25,39})\b/g;
// Solana base58: 32-44 base58 chars with at least one digit and one letter
const SOLANA_WALLET_PATTERN = /\b(?=[1-9A-HJ-NP-Za-km-z]{32,44}\b)(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;

// Government IDs
const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g;
const AADHAAR_PATTERN = /(?<!\d[ -])(?<!\d)\b\d{4}[ -]\d{4}[ -]\d{4}(?![ -]?\d)\b/g;
const PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;

// Provider API keys (OpenAI, NVIDIA, Google, GitHub, Groq, Cloudflare)
const API_KEY_PATTERN = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{25,}|gsk_[A-Za-z0-9]{20,}|cfut_[A-Za-z0-9]{20,})\b/g;

// Contextual OTP / PIN / 2FA codes
const CONTEXTUAL_OTP_PATTERN = /\b(?:otp|2fa|code|pin|verification\s*code)(?:(?:\s+is|\s+of)?[:\s=-]+)([0-9]{4,8})\b/gi;

/**
 * Validates a numeric string against the Luhn algorithm.
 */
export function isLuhnValid(numStr: string): boolean {
  const digits = numStr.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = parseInt(digits.charAt(i), 10);
    if (alternate) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

/**
 * Checks if a user's text contains sensitive values like credit cards,
 * crypto wallets, IBANs, government IDs, OTPs, or credentials.
 */
export function hasSensitiveUserValues(text: string): boolean {
  if (!text) return false;

  // 1. Credit Cards (Luhn validated)
  const cardMatches = text.match(CARD_PATTERN);
  if (cardMatches) {
    for (const m of cardMatches) {
      if (isLuhnValid(m)) return true;
    }
  }

  // 2. Standalone IBANs
  STANDALONE_IBAN_PATTERN.lastIndex = 0;
  if (STANDALONE_IBAN_PATTERN.test(text)) return true;

  // 3. Crypto Wallets
  EVM_WALLET_PATTERN.lastIndex = 0;
  if (EVM_WALLET_PATTERN.test(text)) return true;

  BTC_WALLET_PATTERN.lastIndex = 0;
  if (BTC_WALLET_PATTERN.test(text)) return true;

  SOLANA_WALLET_PATTERN.lastIndex = 0;
  if (SOLANA_WALLET_PATTERN.test(text)) return true;

  // 4. Government IDs
  SSN_PATTERN.lastIndex = 0;
  if (SSN_PATTERN.test(text)) return true;

  AADHAAR_PATTERN.lastIndex = 0;
  if (AADHAAR_PATTERN.test(text)) return true;

  PAN_PATTERN.lastIndex = 0;
  if (PAN_PATTERN.test(text)) return true;

  // 5. Contextual OTPs
  CONTEXTUAL_OTP_PATTERN.lastIndex = 0;
  if (CONTEXTUAL_OTP_PATTERN.test(text)) return true;

  // 6. JWTs
  JWT_PATTERN.lastIndex = 0;
  if (JWT_PATTERN.test(text)) return true;

  // 7. Sensitive KV pairs
  SENSITIVE_KV_PATTERN.lastIndex = 0;
  if (SENSITIVE_KV_PATTERN.test(text)) return true;

  // 8. Bank routing/account
  BANK_PATTERN.lastIndex = 0;
  if (BANK_PATTERN.test(text)) return true;

  return false;
}

// ── Public Redaction Helpers ─────────────────────────────────────────────────

/**
 * Redacts sensitive tokens, headers, JWTs, and passwords from raw strings.
 */
export function redactString(text: string): string {
  if (!text) return '';

  let out = text;

  // 1. Redact JWTs
  out = out.replace(JWT_PATTERN, '[REDACTED_JWT]');

  // 2. Redact Authorization headers
  out = out.replace(AUTH_HEADER_PATTERN, '$1[REDACTED_AUTH]');

  // 3. Redact Cookie / Set-Cookie headers
  out = out.replace(COOKIE_HEADER_PATTERN, '$1[REDACTED_COOKIE]');
  out = out.replace(SET_COOKIE_HEADER_PATTERN, '$1[REDACTED_SET_COOKIE]');

  // 4. Redact sensitive URL parameters
  out = out.replace(URL_PARAM_PATTERN, '$1[REDACTED_PARAM]');

  // 5. Redact sensitive key-value pairs (JSON / form data)
  out = out.replace(SENSITIVE_KV_PATTERN, '$1[REDACTED_SENSITIVE]$3');

  // 6. Redact SSNs
  out = out.replace(SSN_PATTERN, '[REDACTED_SSN]');

  // 7. Redact bank routing and account combinations
  out = out.replace(BANK_PATTERN, (match) => {
    return match.replace(/([A-Z0-9]{6,34})$/i, '[REDACTED_SENSITIVE]');
  });

  // 8. Redact credit card numbers
  out = out.replace(CARD_PATTERN, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19) {
      const last4 = digits.slice(-4);
      return `•••• •••• •••• ${last4}`;
    }
    return match;
  });

  // 9. Redact standalone IBANs
  out = out.replace(STANDALONE_IBAN_PATTERN, '[REDACTED_IBAN]');

  // 10. Redact crypto wallet addresses
  out = out.replace(EVM_WALLET_PATTERN, '[REDACTED_WALLET]');
  out = out.replace(BTC_WALLET_PATTERN, '[REDACTED_WALLET]');
  out = out.replace(SOLANA_WALLET_PATTERN, '[REDACTED_WALLET]');

  // 11. Redact government IDs (PAN, Aadhaar)
  out = out.replace(PAN_PATTERN, '[REDACTED_GOV_ID]');
  out = out.replace(AADHAAR_PATTERN, '[REDACTED_GOV_ID]');

  // 12. Redact contextual OTPs
  out = out.replace(CONTEXTUAL_OTP_PATTERN, (match, code) => {
    return match.replace(code, '[REDACTED_OTP]');
  });

  // 13. Redact provider API keys
  out = out.replace(API_KEY_PATTERN, '[REDACTED_API_KEY]');

  return out;
}

/**
 * Sanitizes URLs by redacting sensitive query parameter values.
 */
export function redactUrl(urlStr: string): string {
  if (!urlStr) return '';
  try {
    const url = new URL(urlStr);
    for (const key of Array.from(url.searchParams.keys())) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        url.searchParams.set(key, '[REDACTED_PARAM]');
      }
    }
    return url.toString();
  } catch {
    // Fallback to string regex if not a valid full URL
    return urlStr.replace(URL_PARAM_PATTERN, '$1[REDACTED_PARAM]');
  }
}

/**
 * Redacts sensitive HTTP header maps.
 */
export function redactHeaders(
  headers: Record<string, string | string[]> | undefined,
): Record<string, string | string[]> {
  if (!headers) return {};
  const redacted: Record<string, string | string[]> = {};

  const SENSITIVE_HEADERS = new Set([
    'authorization',
    'cookie',
    'set-cookie',
    'x-api-key',
    'x-auth-token',
    'proxy-authorization',
    'apikey',
  ]);

  for (const [key, val] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADERS.has(lower)) {
      redacted[key] = Array.isArray(val) ? ['[REDACTED_HEADER]'] : '[REDACTED_HEADER]';
    } else {
      if (typeof val === 'string') {
        redacted[key] = redactString(val);
      } else if (Array.isArray(val)) {
        redacted[key] = val.map((v) => redactString(v));
      } else {
        redacted[key] = val;
      }
    }
  }

  return redacted;
}

/**
 * Redacts storage key-value records (localStorage, sessionStorage).
 * If key matches sensitive pattern, value is replaced with [REDACTED_STORAGE].
 * Otherwise values are still scrubbed for embedded JWTs/passwords.
 */
export function redactStorage(
  storageData: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [k, v] of Object.entries(storageData)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      result[k] = '[REDACTED_STORAGE]';
    } else {
      result[k] = redactString(v);
    }
  }

  return result;
}

/**
 * Deeply scrubs any JSON-compatible object or array.
 */
export function redactObject<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;

  if (typeof obj === 'string') {
    return redactString(obj) as unknown as T;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => redactObject(item)) as unknown as T;
  }

  if (typeof obj === 'object') {
    const res: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k) && typeof v === 'string') {
        res[k] = '[REDACTED_STORAGE]';
      } else {
        res[k] = redactObject(v);
      }
    }
    return res as T;
  }

  return obj;
}

export const redactSensitiveText = redactString;
