/**
 * Unified Sensitive & Payment Field Classifier
 *
 * Implements strict, prioritized classification of sensitive inputs:
 * 1. Autocomplete attribute (cc-number, cc-csc, cc-exp, etc.)
 * 2. Input type (password)
 * 3. Element attributes (name, id, placeholder, aria-label, title, className)
 * 4. Associated <label> text (htmlFor, wrapping label, aria-labelledby)
 * 5. Value heuristics (credit card digits, crypto address, UPI ID, IBAN)
 */

import { isTabIncognito } from './incognito';

export type SensitiveFieldClass =
  | 'card_number'
  | 'card_cvv'
  | 'card_expiry'
  | 'bank_account'
  | 'routing_code'
  | 'iban'
  | 'swift_bic'
  | 'upi_vpa'
  | 'crypto_wallet'
  | 'pin'
  | 'otp_2fa'
  | 'government_id'
  | 'password';

export interface SensitiveFieldClassification {
  isSensitive: boolean;
  fieldClass?: SensitiveFieldClass;
  matchedBy?: 'autocomplete' | 'type' | 'attribute' | 'label' | 'value';
  reason?: string;
}

// ── Priority 1: Autocomplete Attributes ───────────────────────────────────────
const AUTOCOMPLETE_MAP: Record<string, SensitiveFieldClass> = {
  'cc-number': 'card_number',
  'card-number': 'card_number',
  'cc-csc': 'card_cvv',
  'cc-cvv': 'card_cvv',
  'cc-cvc': 'card_cvv',
  csc: 'card_cvv',
  cvv: 'card_cvv',
  cvc: 'card_cvv',
  'cc-exp': 'card_expiry',
  'cc-exp-month': 'card_expiry',
  'cc-exp-year': 'card_expiry',
  'exp-date': 'card_expiry',
  'account-number': 'bank_account',
  'bank-account': 'bank_account',
  'routing-number': 'routing_code',
  'sort-code': 'routing_code',
  iban: 'iban',
  swift: 'swift_bic',
  bic: 'swift_bic',
  upi: 'upi_vpa',
  vpa: 'upi_vpa',
  'crypto-address': 'crypto_wallet',
  'wallet-address': 'crypto_wallet',
  pin: 'pin',
  'atm-pin': 'pin',
  mpin: 'pin',
  'one-time-code': 'otp_2fa',
  otp: 'otp_2fa',
  '2fa': 'otp_2fa',
  'national-id': 'government_id',
  ssn: 'government_id',
  'current-password': 'password',
  'new-password': 'password',
  password: 'password',
};

// ── Priority 3 & 4: Heuristic Attribute & Label Patterns ──────────────────────
// Helper to match tokens delimited by whitespace, underscores, hyphens, or boundaries
const CLASS_PATTERNS: Array<{ fieldClass: SensitiveFieldClass; pattern: RegExp }> = [
  // Passwords
  { fieldClass: 'password', pattern: /(?:\b|_)(?:pass(?:word|code|wd)|secret)(?:\b|_)/i },

  // Government ID (SSN, Aadhaar, PAN) - prioritized before generic card_number so "aadhaar_card_number" or "pan_card" matches government_id
  { fieldClass: 'government_id', pattern: /(?:\b|_)(?:ssn|social[-_\s]?security|national[-_\s]?id|aadhaar(?:[-_\s]?card)?|pan[-_\s]?(?:card|num(?:ber)?)?|tax[-_\s]?id|tin|sin|ein|passport[-_\s]?(?:num(?:ber)?)?)(?:\b|_)/i },

  // Bank Account Number (prioritized before card_number to avoid "account" catching cc)
  { fieldClass: 'bank_account', pattern: /(?:\b|_)(?:bank[-_\s]?acc(?:ount)?|account[-_\s]?num(?:ber)?|acct[-_\s]?(?:no|num)|checking[-_\s]?acc|savings[-_\s]?acc|deposit[-_\s]?acc)(?:\b|_)/i },

  // Credit / Debit Card Number
  { fieldClass: 'card_number', pattern: /(?:\b|_)(?:credit[-_\s]?card|debit[-_\s]?card|card[-_\s]?(?:num(?:ber)?|no)|cc[-_\s]?(?:num(?:ber)?|no))(?:\b|_)/i },

  // CVV / CSC
  { fieldClass: 'card_cvv', pattern: /(?:\b|_)(?:cvv\d?|cvc\d?|csc|security[-_\s]?code|card[-_\s]?verif(?:ication)?|cid)(?:\b|_)/i },

  // Expiry
  { fieldClass: 'card_expiry', pattern: /(?:\b|_)(?:expir(?:y|ation)?|exp[-_\s]?date|valid[-_\s]?thru|mm[-_\s/]?yy(?:yy)?)(?:\b|_)/i },

  // Routing Code / Sort Code
  { fieldClass: 'routing_code', pattern: /(?:\b|_)(?:routing[-_\s]?(?:num(?:ber)?|no|transit)?|aba[-_\s]?(?:num(?:ber)?|routing)?|sort[-_\s]?code|transit[-_\s]?(?:num(?:ber)?|transit)?|bsb[-_\s]?num(?:ber)?)(?:\b|_)/i },

  // IBAN
  { fieldClass: 'iban', pattern: /(?:\b|_)(?:iban|international[-_\s]?bank)(?:\b|_)/i },

  // SWIFT / BIC
  { fieldClass: 'swift_bic', pattern: /(?:\b|_)(?:swift[-_\s]?bic|swift[-_\s]?code|bic[-_\s]?code|swift|bic)(?:\b|_)/i },

  // UPI / VPA
  { fieldClass: 'upi_vpa', pattern: /(?:\b|_)(?:upi[-_\s]?(?:id|vpa)?|vpa[-_\s]?(?:id)?|virtual[-_\s]?payment)(?:\b|_)/i },

  // Crypto Wallet / Seed Phrase
  { fieldClass: 'crypto_wallet', pattern: /(?:\b|_)(?:wallet|seed[-_\s]?phrase|mnemonic|recovery[-_\s]?phrase|eth[-_\s]?addr|btc[-_\s]?addr|crypto(?:currency)?[-_\s]?addr(?:ess)?)(?:\b|_)/i },

  // PIN
  { fieldClass: 'pin', pattern: /(?:\b|_)(?:atm[-_\s]?pin|security[-_\s]?pin|mpin|pin)(?:\b|_)/i },

  // OTP / 2FA
  { fieldClass: 'otp_2fa', pattern: /(?:\b|_)(?:otp|2fa|two[-_\s]?factor|auth[-_\s]?code|verification[-_\s]?code|security[-_\s]?token|one[-_\s]?time[-_\s]?(?:passcode|password|code))(?:\b|_)/i },
];

// ── Priority 5: Value Formats ────────────────────────────────────────────────
const VALUE_PATTERNS: Array<{ fieldClass: SensitiveFieldClass; test: (val: string) => boolean }> = [
  // EVM Crypto Address (0x + 40 hex chars)
  {
    fieldClass: 'crypto_wallet',
    test: (val) => /^0x[a-fA-F0-9]{40}$/.test(val.trim()),
  },
  // UPI / VPA (e.g. merchant@bank)
  {
    fieldClass: 'upi_vpa',
    test: (val) => /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(val.trim()),
  },
  // IBAN (2 letters + 2 digits + 11-30 alphanumeric)
  {
    fieldClass: 'iban',
    test: (val) => {
      const clean = val.replace(/[\s-]/g, '').toUpperCase();
      return /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(clean);
    },
  },
  // Credit Card Number (13-19 digits, Luhn check or common card prefix)
  {
    fieldClass: 'card_number',
    test: (val) => {
      const digits = val.replace(/[\s-]/g, '');
      if (!/^\d{13,19}$/.test(digits)) return false;
      // Match major card prefixes or Luhn check
      const hasCardPrefix = /^(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12}|(?:[0-9]{4}[-\s]?){3}[0-9]{4})$/.test(val.trim());
      return hasCardPrefix || passesLuhnCheck(digits);
    },
  },
];

function passesLuhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits.charAt(i), 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Extracts visible label text associated with an HTML input or form element.
 */
function getAssociatedLabelText(element: HTMLElement): string {
  const parts: string[] = [];
  const doc = element.ownerDocument || (typeof document !== 'undefined' ? document : null);

  // 1. Direct wrapping <label>
  const parentLabel = element.closest('label');
  if (parentLabel) {
    parts.push(parentLabel.textContent || '');
  }

  // 2. <label for="id">
  if (element.id && doc) {
    try {
      const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(element.id) : element.id.replace(/"/g, '\\"');
      const labelFor = doc.querySelector<HTMLLabelElement>(`label[for="${safeId}"]`);
      if (labelFor) {
        parts.push(labelFor.textContent || '');
      }
    } catch {
      // Fallback if selector fails
    }
  }

  // 3. aria-labelledby
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy && doc) {
    labelledBy.split(/\s+/).forEach((id) => {
      try {
        const refEl = doc.getElementById(id);
        if (refEl) parts.push(refEl.textContent || '');
      } catch {
        // Ignore
      }
    });
  }

  return parts.join(' ').trim();
}

/**
 * Classifies an HTMLElement as sensitive or safe based on strict priority.
 */
export function classifyElement(
  element: HTMLElement,
  valueToCheck?: string,
): SensitiveFieldClassification {
  const inputEl = element as HTMLInputElement;

  // 1. Priority 1: Autocomplete attribute
  const autocomplete = (inputEl.getAttribute('autocomplete') || '').trim().toLowerCase();
  if (autocomplete) {
    const tokens = autocomplete.split(/\s+/);
    for (const token of tokens) {
      const matched = AUTOCOMPLETE_MAP[token];
      if (matched) {
        return {
          isSensitive: true,
          fieldClass: matched,
          matchedBy: 'autocomplete',
          reason: `Input specifies sensitive autocomplete="${token}"`,
        };
      }
    }
  }

  // 2. Priority 2: Input type === password
  if (inputEl.type === 'password') {
    return {
      isSensitive: true,
      fieldClass: 'password',
      matchedBy: 'type',
      reason: 'Input has type="password"',
    };
  }

  // 3. Priority 3: Element attributes (name, id, placeholder, aria-label, etc.)
  const attrText = [
    inputEl.name || '',
    inputEl.id || '',
    inputEl.placeholder || '',
    inputEl.getAttribute('aria-label') || '',
    inputEl.title || '',
    inputEl.className || '',
  ].join(' ');

  for (const { fieldClass, pattern } of CLASS_PATTERNS) {
    if (pattern.test(attrText)) {
      return {
        isSensitive: true,
        fieldClass,
        matchedBy: 'attribute',
        reason: `Input attribute matched sensitive pattern: ${fieldClass}`,
      };
    }
  }

  // 4. Priority 4: Associated label text
  const labelText = getAssociatedLabelText(element);
  if (labelText) {
    for (const { fieldClass, pattern } of CLASS_PATTERNS) {
      if (pattern.test(labelText)) {
        return {
          isSensitive: true,
          fieldClass,
          matchedBy: 'label',
          reason: `Associated label text matched sensitive pattern: ${fieldClass}`,
        };
      }
    }
  }

  // 5. Priority 5: Value-based format heuristics
  const textValue = valueToCheck ?? inputEl.value;
  if (textValue && textValue.trim()) {
    for (const { fieldClass, test } of VALUE_PATTERNS) {
      if (test(textValue)) {
        return {
          isSensitive: true,
          fieldClass,
          matchedBy: 'value',
          reason: `Provided value matches format for sensitive class: ${fieldClass}`,
        };
      }
    }
  }

  return { isSensitive: false };
}

/**
 * Classifies a selector string or field description.
 */
export function classifyFieldString(
  targetStr: string,
  valueToCheck?: string,
): SensitiveFieldClassification {
  if (!targetStr) return { isSensitive: false };

  for (const { fieldClass, pattern } of CLASS_PATTERNS) {
    if (pattern.test(targetStr)) {
      return {
        isSensitive: true,
        fieldClass,
        matchedBy: 'attribute',
        reason: `Target string matched sensitive pattern: ${fieldClass}`,
      };
    }
  }

  if (valueToCheck && valueToCheck.trim()) {
    for (const { fieldClass, test } of VALUE_PATTERNS) {
      if (test(valueToCheck)) {
        return {
          isSensitive: true,
          fieldClass,
          matchedBy: 'value',
          reason: `Provided value matches format for sensitive class: ${fieldClass}`,
        };
      }
    }
  }

  return { isSensitive: false };
}

/**
 * Masks a sensitive value appropriately based on its classification.
 * - Card number, account number, routing, ssn, pin, password: masked except last 4 (or fully masked)
 * - Crypto wallet, UPI ID, IBAN: UNMASKED so the user can verify the recipient
 */
export function maskSensitiveValue(
  value: string,
  fieldClass?: SensitiveFieldClass,
): string {
  if (!value) return '';

  const trimmed = value.trim();

  // Full unmasked classes (recipient verification critical)
  if (fieldClass === 'crypto_wallet' || fieldClass === 'upi_vpa' || fieldClass === 'iban') {
    return trimmed;
  }

  // Password / PIN: fully masked (12 bullets standard for passwords, 4 for PIN/CVV)
  if (fieldClass === 'password') {
    return '••••••••••••';
  }

  if (fieldClass === 'pin' || fieldClass === 'card_cvv') {
    return '••••';
  }

  // Card Number: standard 4-digit mask (•••• •••• •••• 1234)
  if (fieldClass === 'card_number') {
    const digits = trimmed.replace(/\D/g, '');
    const last4 = digits.slice(-4);
    return `•••• •••• •••• ${last4}`;
  }

  // Bank account / routing / government_id / otp_2fa: mask except last 4
  if (trimmed.length > 4) {
    const last4 = trimmed.slice(-4);
    const maskLen = Math.min(6, trimmed.length - 4);
    return `${'•'.repeat(maskLen)}${last4}`;
  }

  return '••••';
}

// ── SG-02: Value Provenance & HITL Enforcement ───────────────────────────────

export type ValueProvenance = 'USER_TYPED' | 'UNKNOWN_EXTERNAL';

export interface ValueProvenanceResult {
  provenance: ValueProvenance;
  message: string;
  requiresDoubleConfirmation: boolean;
}

export interface SensitiveFieldWriteRequest {
  actionType: string;
  target: string;
  value: string;
  domain?: string;
  element?: HTMLElement;
  skipHitl?: boolean;
  isMacroReplay?: boolean;
  userPrompts?: string[];
  tabId?: number;
}

export interface SensitiveHITLDetails {
  domain: string;
  fieldLabel: string;
  fieldClass: SensitiveFieldClass;
  maskedValue: string;
  provenance: ValueProvenance;
  provenanceMessage: string;
  requiresDoubleConfirmation: boolean;
  formattedPrompt: string;
}

export type SensitiveHITLCallback = (
  details: SensitiveHITLDetails,
) => Promise<boolean | { approved: boolean; doubleConfirmed?: boolean }>;

export interface SensitiveWriteResult {
  allowed: boolean;
  isSensitive: boolean;
  reason?: string;
  details?: SensitiveHITLDetails;
}

/**
 * Computes deterministic provenance for a sensitive value.
 * Never trusts model assertions; strictly verifies verbatim appearance in user messages.
 */
export function determineValueProvenance(
  value: string,
  userPrompts: string[] = [],
  fieldClass?: SensitiveFieldClass,
): ValueProvenanceResult {
  if (!value || !value.trim()) {
    return {
      provenance: 'UNKNOWN_EXTERNAL',
      message: 'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
      requiresDoubleConfirmation: true,
    };
  }

  const trimmed = value.trim();

  // 1. Minimum length checks per class to prevent short fragments from matching
  if (fieldClass === 'card_number') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 13) {
      return {
        provenance: 'UNKNOWN_EXTERNAL',
        message: 'NOT provided by you — value is a fragment, not a full card number',
        requiresDoubleConfirmation: true,
      };
    }
  } else if (fieldClass === 'routing_code') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length !== 9) {
      return {
        provenance: 'UNKNOWN_EXTERNAL',
        message: 'NOT provided by you — invalid routing number length',
        requiresDoubleConfirmation: true,
      };
    }
  } else if (fieldClass === 'iban') {
    const chars = trimmed.replace(/[\s-]/g, '');
    if (chars.length < 15) {
      return {
        provenance: 'UNKNOWN_EXTERNAL',
        message: 'NOT provided by you — incomplete IBAN',
        requiresDoubleConfirmation: true,
      };
    }
  } else if (fieldClass === 'bank_account') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 6) {
      return {
        provenance: 'UNKNOWN_EXTERNAL',
        message: 'NOT provided by you — incomplete account number',
        requiresDoubleConfirmation: true,
      };
    }
  } else if (fieldClass === 'crypto_wallet') {
    if (trimmed.length < 26) {
      return {
        provenance: 'UNKNOWN_EXTERNAL',
        message: 'NOT provided by you — incomplete wallet address',
        requiresDoubleConfirmation: true,
      };
    }
  }

  // 2. Exact token matching for short secrets: CVV, PIN, OTP/2FA (or <= 4 chars)
  const isShortSecret = fieldClass === 'card_cvv' || fieldClass === 'pin' || fieldClass === 'otp_2fa' || trimmed.length <= 4;
  if (isShortSecret) {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactTokenRegex = new RegExp(`(?<!\\w)${escaped}(?!\\w)`);
    // Street address pattern: e.g. "1234 Main Street" or "1234 Elm Ave"
    const streetAddressPattern = new RegExp(`(?<!\\w)${escaped}\\s+(?:main|street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|way|court|ct|suite|apt|apartment)\\b`, 'i');

    const appearsAsExactSecret = userPrompts.some((prompt) => {
      if (!prompt) return false;
      // If it's part of a street address, do not treat as secret token
      if (streetAddressPattern.test(prompt)) {
        return false;
      }
      return exactTokenRegex.test(prompt);
    });

    if (appearsAsExactSecret) {
      return {
        provenance: 'USER_TYPED',
        message: 'You typed this value in your request',
        requiresDoubleConfirmation: false,
      };
    }

    return {
      provenance: 'UNKNOWN_EXTERNAL',
      message: 'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
      requiresDoubleConfirmation: true,
    };
  }

  // 3. Normalized comparison for numeric / identifier classes
  const isNumericIdentifier = fieldClass === 'card_number' || fieldClass === 'bank_account' || fieldClass === 'routing_code' || fieldClass === 'iban';
  if (isNumericIdentifier) {
    const stripPunct = (s: string) => s.replace(/[\s\-_.]/g, '').toUpperCase();
    const cleanVal = stripPunct(trimmed);

    const appearsInUserPrompts = userPrompts.some((prompt) => {
      if (!prompt) return false;
      const cleanPrompt = stripPunct(prompt);
      return cleanPrompt.includes(cleanVal);
    });

    if (appearsInUserPrompts) {
      return {
        provenance: 'USER_TYPED',
        message: 'You typed this value in your request',
        requiresDoubleConfirmation: false,
      };
    }

    return {
      provenance: 'UNKNOWN_EXTERNAL',
      message: 'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
      requiresDoubleConfirmation: true,
    };
  }

  // 4. Crypto / UPI: case-fold comparison
  if (fieldClass === 'crypto_wallet' || fieldClass === 'upi_vpa') {
    const lowerVal = trimmed.toLowerCase();
    const appearsInUserPrompts = userPrompts.some((prompt) => {
      if (!prompt) return false;
      return prompt.toLowerCase().includes(lowerVal);
    });

    if (appearsInUserPrompts) {
      return {
        provenance: 'USER_TYPED',
        message: 'You typed this value in your request',
        requiresDoubleConfirmation: false,
      };
    }

    return {
      provenance: 'UNKNOWN_EXTERNAL',
      message: 'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
      requiresDoubleConfirmation: true,
    };
  }

  // 5. Default: exact / normalized string match (minimum 6 chars for substring match)
  const normalize = (s: string) => s.toLowerCase().replace(/[\s\-_]/g, '');
  const normVal = normalize(trimmed);

  const appearsInUserPrompts = userPrompts.some((prompt) => {
    if (!prompt) return false;
    if (prompt.includes(trimmed)) return true;
    const normPrompt = normalize(prompt);
    return normVal.length >= 6 && normPrompt.includes(normVal);
  });

  if (appearsInUserPrompts) {
    return {
      provenance: 'USER_TYPED',
      message: 'You typed this value in your request',
      requiresDoubleConfirmation: false,
    };
  }

  return {
    provenance: 'UNKNOWN_EXTERNAL',
    message: 'NOT provided by you — source unknown (may come from a web page, memory, or the model)',
    requiresDoubleConfirmation: true,
  };
}

/**
 * Validates a sensitive field write and forces mandatory human approval.
 * Can NEVER be bypassed by settings, macros, memory, specialists or skipHitl.
 */
export async function validateSensitiveWrite(
  req: SensitiveFieldWriteRequest,
  hitlCallback?: SensitiveHITLCallback,
): Promise<SensitiveWriteResult> {
  const classification = req.element
    ? classifyElement(req.element, req.value)
    : classifyFieldString(req.target, req.value);

  if (!classification.isSensitive || !classification.fieldClass) {
    return { allowed: true, isSensitive: false };
  }

  const fieldClass = classification.fieldClass;
  const domain = req.domain || 'current page';
  const maskedVal = maskSensitiveValue(req.value, fieldClass);
  const prov = determineValueProvenance(req.value, req.userPrompts ?? [], fieldClass);

  const formattedPrompt = [
    `Sensitive Field Approval Required (${domain}):`,
    `• Field: ${req.target} [${fieldClass}]`,
    `• Value: ${maskedVal}`,
    `• Provenance: ${prov.message}`,
    prov.requiresDoubleConfirmation
      ? '⚠️ WARNING: This value was NOT provided in your requests. It may originate from an untrusted webpage, memory, or the model.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const details: SensitiveHITLDetails = {
    domain,
    fieldLabel: req.target,
    fieldClass,
    maskedValue: maskedVal,
    provenance: prov.provenance,
    provenanceMessage: prov.message,
    requiresDoubleConfirmation: prov.requiresDoubleConfirmation,
    formattedPrompt,
  };

  if (!hitlCallback) {
    return {
      allowed: false,
      isSensitive: true,
      reason: 'Sensitive field write blocked: no human approval handler registered.',
      details,
    };
  }

  // Mandatory invocation of HITL — skipHitl and isMacroReplay are strictly ignored
  const hitlResponse = await hitlCallback(details);

  let approved = false;
  let doubleConfirmed = false;

  if (typeof hitlResponse === 'boolean') {
    approved = hitlResponse;
    // Boolean true only fulfills single-confirmation requirement
    doubleConfirmed = false;
  } else if (hitlResponse && typeof hitlResponse === 'object') {
    approved = !!hitlResponse.approved;
    doubleConfirmed = !!hitlResponse.doubleConfirmed;
  }

  if (!approved) {
    return {
      allowed: false,
      isSensitive: true,
      reason: 'Sensitive field write was declined or unconfirmed by user.',
      details,
    };
  }

  if (prov.requiresDoubleConfirmation && !doubleConfirmed) {
    return {
      allowed: false,
      isSensitive: true,
      reason: 'Missing explicit secondary verification for non-user-provided sensitive value.',
      details,
    };
  }

  // Register in task payment tracker for final submit confirmation (SG-03 / SG-09); fail closed on incognito check
  const isIncog = await isTabIncognito(req.tabId).catch(() => true);
  await recordSensitiveWriteEvent(
    domain,
    fieldClass,
    req.target,
    maskedVal,
    prov.provenance,
    prov.message,
    req.tabId,
    isIncog,
  );

  return {
    allowed: true,
    isSensitive: true,
    details,
  };
}

// ── SG-03 & SG-09: Session Payment Entry Tracker for Submit Confirmation ─────────

export interface SensitiveEnteredValue {
  domain: string;
  fieldClass: SensitiveFieldClass;
  fieldLabel: string;
  maskedValue: string;
  provenance: ValueProvenance;
  provenanceMessage: string;
  timestamp: number;
  tabId?: number;
}

const activeTaskSensitiveEntries: SensitiveEnteredValue[] = [];

/**
 * Records a sensitive write event into both in-memory cache and chrome.storage.session
 * so that entries survive service worker restarts while never leaking across tabs or incognito.
 */
export async function recordSensitiveWriteEvent(
  domain: string,
  fieldClass: SensitiveFieldClass,
  fieldLabel: string,
  maskedValue: string,
  provenance: ValueProvenance,
  provenanceMessage: string,
  tabId?: number,
  isIncognito?: boolean,
): Promise<void> {
  const entry: SensitiveEnteredValue = {
    domain,
    fieldClass,
    fieldLabel,
    maskedValue,
    provenance,
    provenanceMessage,
    timestamp: Date.now(),
    tabId,
  };

  activeTaskSensitiveEntries.push(entry);

  // If not incognito, persist in chrome.storage.session
  if (!isIncognito && typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const key = `sens_ledger:${tabId ?? 0}:${domain.toLowerCase()}`;
      const existing = ((await chrome.storage.session.get(key))[key] as SensitiveEnteredValue[] | undefined) ?? [];
      existing.push(entry);
      await chrome.storage.session.set({ [key]: existing });
    } catch {
      // Ignore session storage error
    }
  }
}

/**
 * Retrieves recorded sensitive entries for a domain and/or tab.
 * Reads from in-memory cache and re-hydrates from chrome.storage.session if worker restarted.
 */
export async function getRecordedSensitiveEntries(
  domain?: string,
  tabId?: number,
): Promise<SensitiveEnteredValue[]> {
  const entries: SensitiveEnteredValue[] = [];

  // 1. In-memory
  for (const item of activeTaskSensitiveEntries) {
    const domainMatch =
      !domain ||
      item.domain.toLowerCase() === domain.toLowerCase() ||
      domain.toLowerCase().includes(item.domain.toLowerCase()) ||
      item.domain.toLowerCase().includes(domain.toLowerCase());
    const tabMatch = tabId === undefined || item.tabId === undefined || item.tabId === tabId;
    if (domainMatch && tabMatch) {
      entries.push(item);
    }
  }

  // 2. Read from chrome.storage.session
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const all = await chrome.storage.session.get(null);
      for (const [key, val] of Object.entries(all)) {
        if (key.startsWith('sens_ledger:') && Array.isArray(val)) {
          const parts = key.split(':');
          const entryTabId = parts[1] ? parseInt(parts[1], 10) : undefined;
          const entryDomain = parts.slice(2).join(':');

          const tabMatch = tabId === undefined || entryTabId === undefined || entryTabId === tabId;
          const domainMatch =
            !domain ||
            entryDomain === domain.toLowerCase() ||
            domain.toLowerCase().includes(entryDomain) ||
            entryDomain.includes(domain.toLowerCase());

          if (tabMatch && domainMatch) {
            for (const storedItem of val as SensitiveEnteredValue[]) {
              const alreadyPresent = entries.some(
                (e) =>
                  e.timestamp === storedItem.timestamp &&
                  e.fieldClass === storedItem.fieldClass &&
                  e.fieldLabel === storedItem.fieldLabel,
              );
              if (!alreadyPresent) {
                entries.push(storedItem);
              }
            }
          }
        }
      }
    } catch {
      // Ignore session storage read error
    }
  }

  return entries;
}

/**
 * Cleans up sensitive ledger entries for a closed or navigated tab.
 */
export async function cleanupTabLedger(tabId: number): Promise<void> {
  // 1. Remove from in-memory
  for (let i = activeTaskSensitiveEntries.length - 1; i >= 0; i--) {
    if (activeTaskSensitiveEntries[i].tabId === tabId) {
      activeTaskSensitiveEntries.splice(i, 1);
    }
  }

  // 2. Remove from chrome.storage.session
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const all = await chrome.storage.session.get(null);
      const keysToRemove: string[] = [];
      for (const key of Object.keys(all)) {
        if (key.startsWith(`sens_ledger:${tabId}:`)) {
          keysToRemove.push(key);
        }
      }
      if (keysToRemove.length > 0) {
        await chrome.storage.session.remove(keysToRemove);
      }
    } catch {
      // Ignore
    }
  }
}

/**
 * Completely clears all sensitive entries across memory and session storage.
 */
export async function clearRecordedSensitiveEntries(): Promise<void> {
  activeTaskSensitiveEntries.length = 0;
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const all = await chrome.storage.session.get(null);
      const keysToRemove = Object.keys(all).filter((k) => k.startsWith('sens_ledger:'));
      if (keysToRemove.length > 0) {
        await chrome.storage.session.remove(keysToRemove);
      }
    } catch {
      // Ignore
    }
  }
}

/**
 * Clears only in-memory entries for testing worker restart survival.
 */
export function clearInMemoryLedgerForTest(): void {
  activeTaskSensitiveEntries.length = 0;
}

// ── Tab Lifecycle Listeners ──────────────────────────────────────────────────
if (typeof chrome !== 'undefined') {
  chrome.tabs?.onRemoved?.addListener((tabId) => {
    void cleanupTabLedger(tabId).catch(() => {});
  });
  // Fallback cleanup when tab navigates/updates URL (works without optional webNavigation permission)
  chrome.tabs?.onUpdated?.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
      void cleanupTabLedger(tabId).catch(() => {});
    }
  });
  chrome.webNavigation?.onBeforeNavigate?.addListener((details) => {
    if (details.frameId === 0) {
      void cleanupTabLedger(details.tabId).catch(() => {});
    }
  });
}

