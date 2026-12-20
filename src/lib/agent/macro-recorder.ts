/**
 * Zero-Token Live Workflow Recorder (Phase 3 / F2)
 * Converts real user DOM interactions into deterministic MacroAction steps.
 * Security: runs SG-01 `classifyElement` at capture time so passwords, OTPs,
 * card numbers, and secrets are NEVER recorded raw — replaced immediately
 * with `{{SENSITIVE:<class>}}`.
 */

import { classifyElement } from '../security/sensitive-fields';
import type { MacroAction } from '../storage/tasks';

function escapeAttrValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildTargetDescriptor(el: Element): { target: string; targetLabel: string } {
  const htmlEl = el as HTMLElement;
  const aria = htmlEl.getAttribute('aria-label')?.trim() || '';
  const placeholder = htmlEl.getAttribute('placeholder')?.trim() || '';
  const nameAttr = htmlEl.getAttribute('name')?.trim() || '';
  const testId = htmlEl.getAttribute('data-testid')?.trim() || '';
  const textContent = (htmlEl.innerText || htmlEl.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);

  let target = '';
  if (htmlEl.id) {
    target = `#${htmlEl.id}`;
  } else if (testId) {
    target = `[data-testid="${escapeAttrValue(testId)}"]`;
  } else if (nameAttr) {
    target = `${el.tagName.toLowerCase()}[name="${escapeAttrValue(nameAttr)}"]`;
  } else if (aria) {
    target = `[aria-label="${escapeAttrValue(aria)}"]`;
  } else if (textContent && (el.tagName === 'BUTTON' || el.tagName === 'A' || htmlEl.getAttribute('role') === 'button')) {
    target = textContent;
  } else {
    target = el.tagName.toLowerCase();
  }

  const targetLabel = aria || placeholder || textContent || nameAttr || htmlEl.id || el.tagName.toLowerCase();
  return { target, targetLabel: targetLabel.slice(0, 80) };
}

export function recordElementEventToAction(
  rawTarget: Element | null,
  kind: 'click' | 'change',
  pageUrl: string,
): MacroAction | null {
  if (!rawTarget) return null;

  if (kind === 'click') {
    const actionable = rawTarget.closest('button, a, [role="button"], input[type="submit"], input[type="button"], input[type="checkbox"], input[type="radio"], label') || rawTarget;
    const tag = actionable.tagName.toUpperCase();

    if (tag === 'INPUT') {
      const t = ((actionable as HTMLInputElement).type || 'text').toLowerCase();
      if (!['submit', 'button', 'checkbox', 'radio', 'reset'].includes(t)) {
        // Text-like inputs are captured on 'change' instead of click
        return null;
      }
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') {
      return null;
    }

    const { target, targetLabel } = buildTargetDescriptor(actionable);
    return {
      tool: 'click_element',
      args: { target, url: pageUrl },
      targetLabel,
      reasoning: `User clicked "${targetLabel}"`,
    };
  }

  // kind === 'change'
  const tag = rawTarget.tagName.toUpperCase();
  const { target, targetLabel } = buildTargetDescriptor(rawTarget);

  if (tag === 'SELECT') {
    const sel = rawTarget as HTMLSelectElement;
    const selectedOption = sel.options?.[sel.selectedIndex];
    const optVal = (selectedOption?.text || sel.value || '').trim();
    if (!optVal) return null;
    return {
      tool: 'select_option',
      args: { target, option: optVal, url: pageUrl },
      targetLabel,
      reasoning: `User selected "${optVal}" in "${targetLabel}"`,
    };
  }

  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    const inputEl = rawTarget as HTMLInputElement | HTMLTextAreaElement;
    const inputType = ((inputEl as HTMLInputElement).type || '').toLowerCase();
    if (['checkbox', 'radio', 'submit', 'button', 'file', 'hidden'].includes(inputType)) {
      return null;
    }

    const classification = classifyElement(rawTarget as HTMLElement);
    const rawValue = inputEl.value ?? '';
    const safeValue = classification.isSensitive
      ? `{{SENSITIVE:${classification.fieldClass}}}`
      : rawValue;

    return {
      tool: 'type_text',
      args: {
        target,
        value: safeValue,
        clearFirst: true,
        url: pageUrl,
      },
      targetLabel,
      reasoning: classification.isSensitive
        ? `Sensitive ${classification.fieldClass} placeholder captured safely`
        : `User typed into "${targetLabel}"`,
    };
  }

  return null;
}
