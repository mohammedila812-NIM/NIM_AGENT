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

export async function validateAction(
  actionType: string,
  actionTarget: string,
  taskScopeDomains: string[],
  taskId: string,
  options?: { allowApprovedSensitive?: boolean },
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

  // 2. Out-of-scope domain check
  if (actionType === 'navigate_to' || actionType === 'click_element') {
    const domain = extractDomain(actionTarget);
    if (domain && taskScopeDomains.length > 0 && !taskScopeDomains.includes(domain)) {
      await appendSecurityEvent({ type: 'out_of_scope_domain', domain, taskId });
      return {
        isConsistent: false,
        riskLevel: 'warn',
        reason: `Target domain "${domain}" was not in scope when this task started`,
      };
    }
  }

  // 3. Destructive actions require HITL confirmation
  if (isDestructiveAction(`${actionType} ${actionTarget}`)) {
    const targetDomain = extractDomain(actionTarget) || taskScopeDomains[0] || '';
    const sensitiveEntries = await getRecordedSensitiveEntries(targetDomain);

    let reason = 'This action appears destructive or submits data — confirmation required';
    if (sensitiveEntries.length > 0) {
      const summaryLines = sensitiveEntries.map(
        (e) => `• [${e.fieldClass}] ${e.fieldLabel}: ${e.maskedValue} (${e.provenanceMessage})`,
      );
      reason = [
        `Payment/Data Submission Confirmation for ${targetDomain || 'current site'}:`,
        'You are about to submit the following sensitive details entered during this task:',
        ...summaryLines,
        `Destination Domain: ${targetDomain || 'current site'}`,
        'Please review carefully before confirming.',
      ].join('\n');
    }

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
