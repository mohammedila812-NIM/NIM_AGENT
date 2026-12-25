/**
 * Canonical Security Patterns for NIM Agent
 * Single source of truth for destructive keywords and sensitive field detectors.
 */

export const DESTRUCTIVE_KEYWORDS: readonly string[] = [
  'submit',
  'delete',
  'purchase',
  'buy',
  'send',
  'post',
  'confirm',
  'pay',
  'checkout',
  'remove',
  'transfer',
  'order',
  'subscribe',
] as const;

export const SENSITIVE_FIELD_PATTERNS: readonly RegExp[] = [
  /password/i,
  /passcode/i,
  /secret/i,
  /credit.?card/i,
  /card.?number/i,
  /cc-number/i,
  /(?<![a-z0-9])cvv(?![a-z0-9])/i,
  /(?<![a-z0-9])cvc(?![a-z0-9])/i,
  /(?<![a-z0-9])csc(?![a-z0-9])/i,
  /cc-csc/i,
  /(?<![a-z0-9])expir(?:y|ation|e)?(?![a-z0-9])/i,
  /cc-exp/i,
  /(?<![a-z0-9])ssn(?![a-z0-9])/i,
  /social.?security/i,
  /bank.?account/i,
  /routing.?number/i,
  /sort.?code/i,
  /transit.?num/i,
  /(?<![a-z0-9])iban(?![a-z0-9])/i,
  /(?<![a-z0-9])swift(?![a-z0-9])/i,
  /(?<![a-z0-9])bic(?![a-z0-9])/i,
  /account.?number/i,
  /(?<![a-z0-9])otp(?![a-z0-9])/i,
  /(?<![a-z0-9])2fa(?![a-z0-9])/i,
  /two.?factor/i,
  /auth.?code/i,
  /one-time-code/i,
  /(?<![a-z0-9])pin(?![a-z0-9])/i,
  /(?<![a-z0-9])upi(?![a-z0-9])/i,
  /(?<![a-z0-9])vpa(?![a-z0-9])/i,
  /wallet/i,
  /seed.?phrase/i,
  /mnemonic/i,
  /aadhaar/i,
  /pan.?card/i,
  /national.?id/i,
  /passport/i,
] as const;

import { classifyFieldString } from '../security/sensitive-fields';

/** Checks if a field name, ID, placeholder, type or aria label indicates a sensitive input. */
export function isSensitiveFieldName(fieldStr: string, valueToCheck?: string): boolean {
  if (classifyFieldString(fieldStr, valueToCheck).isSensitive) return true;
  return SENSITIVE_FIELD_PATTERNS.some((p) => p.test(fieldStr));
}

/** Checks if an action string or button/link label indicates a destructive action requiring HITL confirmation. */
export function isDestructiveAction(actionStr: string): boolean {
  const lower = actionStr.toLowerCase();
  return DESTRUCTIVE_KEYWORDS.some((d) => lower.includes(d));
}
