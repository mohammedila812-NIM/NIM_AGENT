/**
 * Incognito Isolation Helper
 * Central gatekeeper to prevent any persistent disk writes during incognito browsing.
 */

let incognitoOverride: boolean | null = null;

/** For testing or explicit session flags */
export function setIncognitoOverride(isIncognito: boolean | null): void {
  incognitoOverride = isIncognito;
}

export interface PersistenceContext {
  tabId?: number;
  isIncognito?: boolean;
}

/**
 * Resolves whether persistent disk/session writes must be skipped for an operation.
 * Prefers an explicit task-captured flag over querying the currently active tab.
 */
export async function shouldSkipPersistence(opts?: PersistenceContext): Promise<boolean> {
  if (incognitoOverride !== null) return incognitoOverride;
  if (typeof opts?.isIncognito === 'boolean') return opts.isIncognito;
  return isTabIncognito(opts?.tabId);
}

/**
 * Checks whether the specified tabId (or active tab) is an incognito tab.
 * Returns true if incognito, false if normal, or false if tabs API unavailable.
 */
export async function isTabIncognito(tabId?: number): Promise<boolean> {
  if (incognitoOverride !== null) return incognitoOverride;

  try {
    if (typeof chrome === 'undefined' || !chrome.tabs) return false;

    if (tabId && tabId > 0) {
      const tab = await chrome.tabs.get(tabId);
      return Boolean(tab?.incognito);
    }

    // Query active tab in last focused window (currentWindow is unreliable inside MV3 SW)
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return Boolean(activeTab?.incognito);
  } catch {
    return false;
  }
}
