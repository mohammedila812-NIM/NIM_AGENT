import { appendSecurityEvent } from '../security/audit-log';
import { DESTRUCTIVE_KEYWORDS, SENSITIVE_FIELD_PATTERNS, isSensitiveFieldName, isDestructiveAction } from './security-patterns';
import { getRecordedSensitiveEntries } from '../security/sensitive-fields';

export type RiskLevel = 'safe' | 'warn' | 'block';

export interface ActionValidation {
  isConsistent: boolean;
  riskLevel: RiskLevel;
  reason: string;
}

export { DESTRUCTIVE_KEYWORDS, SENSITIVE_FIELD_PATTERNS };

export function extractDomain(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

const MUTATING_SCOPED_ACTIONS = new Set([
  'navigate_to',
  'click_element',
  'type_text',
  'fill_form',
  'press_key',
  'act_on_element',
]);

function isLikelySearchTarget(target: string): boolean {
  return /\b(search|query|find|lookup|filter|q)\b|_search|search_|search-/i.test(target);
}

export interface ValidateActionOptions {
  allowApprovedSensitive?: boolean;
  submitAfter?: boolean;
  submitWithEnter?: boolean;
  submitTarget?: string;
  key?: string;
  isAutonomous?: boolean;
  currentUrl?: string;
}

export async function validateAction(
  actionType: string,
  actionTarget: string,
  taskScopeDomains: string[],
  taskId: string,
  options?: ValidateActionOptions,
): Promise<ActionValidation> {
  // 1. Block sensitive field auto-fill
  if (!options?.allowApprovedSensitive && (actionType === 'type_text' || actionType === 'act_on_element') && isSensitiveFieldName(actionTarget)) {
    await appendSecurityEvent({
      type: 'action_blocked',
      action: actionType,
      reason: 'Sensitive field blocked',
    });
    return {
      isConsistent: false,
      riskLevel: 'block',
      reason: 'Refusing to auto-fill a sensitive field (password / payment / SSN)',
    };
  }

  // 2. Out-of-scope domain check (extended to mutating DOM actions via options.currentUrl)
  if (MUTATING_SCOPED_ACTIONS.has(actionType)) {
    const domain =
      (actionType === 'navigate_to' || actionType === 'click_element'
        ? extractDomain(actionTarget)
        : null) ?? (options?.currentUrl ? extractDomain(options.currentUrl) : null);
    if (domain && taskScopeDomains.length > 0 && !taskScopeDomains.includes(domain)) {
      await appendSecurityEvent({ type: 'out_of_scope_domain', domain, taskId });
      return {
        isConsistent: false,
        riskLevel: 'warn',
        reason: `Target domain "${domain}" was not in scope when this task started`,
      };
    }
  }

  const targetDomain =
    extractDomain(actionTarget) ||
    (options?.currentUrl ? extractDomain(options.currentUrl) : null) ||
    taskScopeDomains[0] ||
    '';

  const buildSubmitReason = async (baseReason: string): Promise<string> => {
    const sensitiveEntries = await getRecordedSensitiveEntries(targetDomain);
    if (sensitiveEntries.length === 0) return baseReason;
    const summaryLines = sensitiveEntries.map(
      (e) => `• [${e.fieldClass}] ${e.fieldLabel}: ${e.maskedValue} (${e.provenanceMessage})`,
    );
    return [
      `Payment/Data Submission Confirmation for ${targetDomain || 'current site'}:`,
      'You are about to submit the following sensitive details entered during this task:',
      ...summaryLines,
      `Destination Domain: ${targetDomain || 'current site'}`,
      'Please review carefully before confirming.',
    ].join('\n');
  };

  // 3. Implicit form submission checks (H-02)
  const isFillFormSubmit = actionType === 'fill_form' && Boolean(options?.submitAfter);
  const isEnterKey = actionType === 'press_key' && /^(enter|return)$/i.test(options?.key ?? '');
  const isTypeEnterSubmit =
    (actionType === 'type_text' || actionType === 'act_on_element') && Boolean(options?.submitWithEnter);

  if (isFillFormSubmit || isTypeEnterSubmit || isEnterKey) {
    const sensitiveEntries = await getRecordedSensitiveEntries(targetDomain);
    const hasSensitiveOnDomain = sensitiveEntries.length > 0;
    const needsSubmitHitl =
      isFillFormSubmit ||
      hasSensitiveOnDomain ||
      Boolean(options?.isAutonomous) ||
      (isTypeEnterSubmit && !isLikelySearchTarget(actionTarget)) ||
      (isEnterKey && isDestructiveAction(`${actionType} ${actionTarget}`));

    if (needsSubmitHitl) {
      const desc = isFillFormSubmit
        ? `This form fill will submit data${options?.submitTarget ? ` via "${options.submitTarget}"` : ''} — confirmation required`
        : 'This Enter action will submit a form — confirmation required';
      const reason = await buildSubmitReason(desc);
      await appendSecurityEvent({
        type: 'action_warned',
        action: `${actionType} -> ${options?.submitTarget || actionTarget || options?.key || 'submit'}`,
        reason,
        userApproved: false,
      });
      return { isConsistent: true, riskLevel: 'warn', reason };
    }
  }

  // 4. Destructive actions require HITL confirmation
  if (isDestructiveAction(`${actionType} ${actionTarget}`)) {
    const reason = await buildSubmitReason('This action appears destructive or submits data — confirmation required');
    await appendSecurityEvent({
      type: 'action_warned',
      action: `${actionType} -> ${actionTarget}`,
      reason,
      userApproved: false,
    });
    return {
      isConsistent: true,
      riskLevel: 'warn',
      reason,
    };
  }

  return { isConsistent: true, riskLevel: 'safe', reason: '' };
}
