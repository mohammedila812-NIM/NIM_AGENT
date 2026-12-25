import { defineBackground } from 'wxt/utils/define-background';
import { initPortManager, onPort } from '../lib/messaging/port-manager';
import { findInterruptedTasks, saveCheckpoint, loadCheckpoint, type AgentCheckpoint } from '../lib/agent/checkpoint';
import { AgentEngine } from '../lib/agent/engine';
import { loadProviderKeys, loadWorkerConfig } from '../lib/storage/secure';
import { getPreset } from '../lib/llm/providers';
import type { ProviderConfig } from '../lib/llm/types';
import { isChatModel, inferVisionSupport, type DiscoveredModel } from '../lib/llm/model-registry';
import { resetTaskCounters, checkBudget } from '../lib/agent/cost-guard';
import { saveTask, loadTask, type MacroAction } from '../lib/storage/tasks';
import { isTabIncognito } from '../lib/security/incognito';
import { sliceRecentPrompts } from '../lib/agent/session-memory';
import { wrapUntrustedContent } from '../lib/agent/prompts';
import { isValidMessage } from '../lib/messaging/protocol';
import { fxUpdatePill, fxRemovePill } from '../lib/agent/page-effects';
import { syncWatchAlarms, loadWatch } from '../lib/storage/watch';
import { executeWatchCheck } from '../lib/agent/watch-engine';
import { setupContextMenus } from '../lib/agent/context-menu';
import { setupOmnibox } from '../lib/agent/omnibox';
import {
  getActiveWatcher,
  removeActiveWatcher,
  saveUnseenAlert,
  updateExtensionBadge,
} from '../lib/agent/sentinel/sentinel-registry';
import { startPageChangeDetector } from '../lib/agent/sentinel/change-detector';
import { cdpSession } from '../lib/agent/devtools/cdp-session';
import { specialistRegistry } from '../lib/agent/specialist/specialist-registry';

let activeEngine: AgentEngine | null = null;
let activeRunPromise: Promise<void> | null = null;
let agentStartMutex: Promise<void> = Promise.resolve();
let offscreenKeepaliveUsers = 0;

const MACRO_REC_KEY = 'macro_recording_state';

interface MacroRecordingSessionState {
  active: boolean;
  startDomain?: string;
  steps: MacroAction[];
}

async function getMacroRecState(): Promise<MacroRecordingSessionState> {
  try {
    const r = await chrome.storage.session?.get(MACRO_REC_KEY);
    const s = r?.[MACRO_REC_KEY] as MacroRecordingSessionState | undefined;
    if (s && Array.isArray(s.steps)) return s;
  } catch { /* ignore */ }
  return { active: false, steps: [] };
}

async function setMacroRecState(state: MacroRecordingSessionState): Promise<void> {
  try {
    await chrome.storage.session?.set({ [MACRO_REC_KEY]: state });
  } catch { /* ignore */ }
}

async function ensureOffscreenKeepalive(): Promise<void> {
  offscreenKeepaliveUsers += 1;
  try {
    if (typeof chrome.offscreen?.createDocument !== 'function') return;
    const hasDoc = typeof chrome.offscreen.hasDocument === 'function'
      ? await chrome.offscreen.hasDocument()
      : false;
    if (!hasDoc) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: 'Keep background service worker alive strictly during an active agent task.',
      });
    }
  } catch {
    // Already exists or unsupported in test/browser context
  }
}

async function releaseOffscreenKeepalive(): Promise<void> {
  offscreenKeepaliveUsers = Math.max(0, offscreenKeepaliveUsers - 1);
  if (offscreenKeepaliveUsers > 0) return;
  try {
    if (typeof chrome.offscreen?.closeDocument === 'function') {
      const hasDoc = typeof chrome.offscreen.hasDocument === 'function'
        ? await chrome.offscreen.hasDocument()
        : true;
      if (hasDoc) {
        await chrome.offscreen.closeDocument();
      }
    }
  } catch {
    // Ignore if already closed
  }
}

// Map of tabId -> timestamp of last agent action (Finding 8: Loop prevention)
const lastAgentActionTimestamps = new Map<number, number>();
const notificationTabMap = new Map<string, number>();

// Rate limiting state for sentinel watches: key is `${tabId}:${target}`
interface WatchRateLimitState {
  lastTriggerTimestamp: number;
  triggerTimestampsHour: number[];
}
const watchRateLimits = new Map<string, WatchRateLimitState>();

interface QueuedSentinelTask {
  taskId: string;
  instruction: string;
  pinnedTabId?: number;
  summary: string;
  timestamp: number;
}
const queuedSentinelTasks: QueuedSentinelTask[] = [];

function isExtensionOrigin(sender: chrome.runtime.MessageSender): boolean {
  if (!sender.url) return false;
  const extUrlPrefix = chrome.runtime.getURL('');
  return sender.id === chrome.runtime.id && sender.url.startsWith(extUrlPrefix);
}

const connectedPorts = new Set<chrome.runtime.Port>();
function broadcast(msg: Record<string, unknown>): void {
  // Send to all connected sidepanel ports
  for (const port of connectedPorts) {
    try {
      port.postMessage(msg);
    } catch {
      connectedPorts.delete(port);
    }
  }
  // Fallback broadcast via runtime message
  chrome.runtime.sendMessage(msg).catch(() => {});
}

export default defineBackground(() => {
  initPortManager();
  setupContextMenus();
  setupOmnibox();
  void cdpSession.detachOrphanedSessions();
  void specialistRegistry.recoverOrphanedJobs();

  // Handle stream port from sidepanel
  onPort('sidepanel-stream', (port) => {
    connectedPorts.add(port);

    port.onMessage.addListener((msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      if ((msg as { type?: unknown }).type === 'HEARTBEAT') {
        port.postMessage({ type: 'PONG' });
      }
    });

    port.onDisconnect.addListener(() => {
      connectedPorts.delete(port);
    });
  });

  // Open side panel on action button click
  chrome.action?.onClicked?.addListener((tab) => {
    if (tab.id && chrome.sidePanel?.open) {
      chrome.sidePanel.open({ tabId: tab.id });
    }
  });

  // Check for interrupted tasks on worker wake
  void recoverInterruptedTasks();

  // Sync scheduled monitors (Watch Mode alarms)
  void syncWatchAlarms();

  // Handle scheduled watch alarms
  chrome.alarms?.onAlarm?.addListener((alarm) => {
    if (alarm.name.startsWith('watch:')) {
      const watchId = alarm.name.replace(/^watch:/, '');
      void executeWatchCheck(watchId);
    }
  });

  // Handle browser alert notification clicks (opens target URL)
  chrome.notifications?.onClicked?.addListener(async (notifId) => {
    if (notifId.startsWith('watch-alert-')) {
      const watchId = notifId.replace(/^watch-alert-/, '');
      if (watchId) {
        const watch = await loadWatch(watchId);
        if (watch?.url && /^https?:\/\//i.test(watch.url)) {
          chrome.tabs.create({ url: watch.url });
        }
      }
    } else if (notifId.startsWith('sentinel-alert-')) {
      const tabId = notificationTabMap.get(notifId);
      notificationTabMap.delete(notifId);
      if (tabId && chrome.tabs?.get) {
        try {
          const tab = await chrome.tabs.get(tabId);
          if (tab?.windowId && chrome.windows?.update) {
            await chrome.windows.update(tab.windowId, { focused: true });
          }
          await chrome.tabs.update(tabId, { active: true });
        } catch { /* tab may have closed */ }
      }
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (activeTab?.id && chrome.sidePanel?.open) {
        chrome.sidePanel.open({ tabId: activeTab.id }).catch(() => {});
      }
    }
  });

  // Auto-restore active watchers across tab reloads (Finding 15)
  if (chrome.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
      if (changeInfo.status === 'complete') {
        const activeWatcher = await getActiveWatcher(tabId);
        if (activeWatcher) {
          try {
            await startPageChangeDetector(tabId, activeWatcher.options);
          } catch (err) {
            console.warn(`[Sentinel] Failed to re-inject watcher on tab ${tabId}:`, err);
          }
        }
      }
    });
  }

  // Cleanup watcher registry when tab closes (Finding 15)
  if (chrome.tabs?.onRemoved) {
    chrome.tabs.onRemoved.addListener(async (tabId) => {
      await removeActiveWatcher(tabId);
      await updateExtensionBadge();
    });
  }

  // Re-attach macro recorder when navigating during an active session
  if (chrome.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
      if (changeInfo.status === 'complete' && tab.active && tab.url && /^https?:\/\//i.test(tab.url) && !tab.incognito) {
        const rec = await getMacroRecState();
        if (rec.active) {
          chrome.tabs.sendMessage(tabId, { type: 'START_MACRO_RECORDING' }).catch(() => {});
        }
      }
    });
  }

  // Main agent communication listener
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // SECURITY: Reject foreign senders
    if (sender.id !== chrome.runtime.id) {
      console.warn('[Security] Rejecting message from foreign extension:', sender.id);
      return false;
    }

    // Offscreen keepalive ping (no-op keeps worker awake during active run)
    if (message?.type === 'OFFSCREEN_KEEPALIVE_PING') {
      sendResponse({ ok: true });
      return false;
    }

    // Background-persisted Zero-Token Macro Recording state (survives sidepanel close)
    if (message?.type === 'START_MACRO_RECORDING_BG') {
      if (!isExtensionOrigin(sender)) {
        sendResponse({ ok: false, error: 'Unauthorized' });
        return true;
      }
      const startDomain = typeof message.startDomain === 'string' ? message.startDomain : undefined;
      void setMacroRecState({ active: true, startDomain, steps: [] }).then(() => {
        sendResponse({ ok: true });
      });
      return true;
    }

    if (message?.type === 'STOP_MACRO_RECORDING_BG') {
      if (!isExtensionOrigin(sender)) {
        sendResponse({ ok: false, error: 'Unauthorized' });
        return true;
      }
      void getMacroRecState().then(async (state) => {
        await setMacroRecState({ active: false, startDomain: state.startDomain, steps: [] });
        sendResponse({ ok: true, steps: state.steps, startDomain: state.startDomain });
      });
      return true;
    }

    if (message?.type === 'GET_MACRO_RECORDING_STATE') {
      if (!isExtensionOrigin(sender)) {
        sendResponse({ ok: false, error: 'Unauthorized' });
        return true;
      }
      void getMacroRecState().then((state) => {
        sendResponse({ ok: true, ...state });
      });
      return true;
    }

    if (!isValidMessage(message)) {
      return false;
    }

    if (message.type === 'RECORDED_MACRO_STEP' && !sender.tab?.incognito) {
      void getMacroRecState().then(async (state) => {
        if (!state.active) return;
        const nextSteps = [...state.steps, message.action as MacroAction].slice(0, 200);
        await setMacroRecState({ ...state, steps: nextSteps });
      });
      return false;
    }

    if (message.type === 'AGENT_START') {
      if (!isExtensionOrigin(sender)) {
        console.warn('[Security] Rejecting AGENT_START from unauthorized origin:', sender.url || sender.tab?.id);
        sendResponse({ status: 'rejected', error: 'Unauthorized sender origin' });
        return true;
      }
      void handleAgentStart(
        message.taskId,
        message.instruction,
        message.modelId,
        message.visionOptIn,
        undefined,
        message.conversationHistory,
        message.tabId,
        false,
        message.isVoiceInput === true,
      );
      sendResponse({ status: 'started' });
      return true;
    }

    if (message.type === 'AGENT_RESUME') {
      if (!isExtensionOrigin(sender)) {
        console.warn('[Security] Rejecting AGENT_RESUME from unauthorized origin:', sender.url || sender.tab?.id);
        sendResponse({ status: 'rejected', error: 'Unauthorized sender origin' });
        return true;
      }
      void handleAgentResume(message.taskId);
      sendResponse({ status: 'resuming' });
      return true;
    }

    if (message.type === 'AGENT_STOP') {
      if (!isExtensionOrigin(sender)) {
        console.warn('[Security] Rejecting AGENT_STOP from unauthorized origin:', sender.url || sender.tab?.id);
        sendResponse({ status: 'rejected', error: 'Unauthorized sender origin' });
        return true;
      }
      if (activeEngine) {
        activeEngine.abort();
        activeEngine = null;
      }
      void cdpSession.detachAll('Agent stopped');
      if (message.taskId) {
        void specialistRegistry.cancelAllForTask(message.taskId);
      }
      else {
        void specialistRegistry.cancelAllRunningJobs();
      }
      broadcast({ type: 'TASK_STATUS', taskId: message.taskId || '', status: 'paused' });
      chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([activeTab]) => {
        if (activeTab?.id) {
          chrome.tabs.sendMessage(activeTab.id, { type: 'SET_AGENT_ACTIVE_STATE', active: false }).catch(() => {});
          void fxRemovePill(activeTab.id);
        }
      }).catch(() => {});
      sendResponse({ status: 'stopped' });
      return true;
    }

    if (message.type === 'DEVTOOLS_KILL_SWITCH') {
      if (!isExtensionOrigin(sender)) {
        sendResponse({ success: false, error: 'Unauthorized origin' });
        return true;
      }
      void cdpSession.detachAll('Kill switch activated from sidepanel');
      sendResponse({ success: true });
      return true;
    }

    if (message.type === 'PAGE_CHANGE_DETECTED') {
      // Pin sender tab for content-script messages; reject spoofed tabId/auto_act
      const sourceTabId = sender.tab?.id ?? (isExtensionOrigin(sender) ? message.tabId : undefined);
      const sourceIsIncognito = Boolean(sender.tab?.incognito);

      // Loop prevention (Finding 8): ignore changes caused by the agent's own action (within 10s)
      if (sourceTabId) {
        const lastAction = lastAgentActionTimestamps.get(sourceTabId);
        if (lastAction && Date.now() - lastAction < 10_000) {
          console.log(`[Sentinel] Suppressed alert on tab ${sourceTabId} — change caused by agent activity ${Date.now() - lastAction}ms ago.`);
          sendResponse({ received: true, suppressed: 'agent_activity_cooldown' });
          return true;
        }
      }

      // Per-watch rate limiting and cooldown (Finding 6)
      const rateLimitKey = `${sourceTabId ?? 0}:${message.target}`;
      const now = Date.now();
      let rateState = watchRateLimits.get(rateLimitKey);
      if (!rateState) {
        rateState = { lastTriggerTimestamp: 0, triggerTimestampsHour: [] };
        watchRateLimits.set(rateLimitKey, rateState);
      }

      rateState.triggerTimestampsHour = rateState.triggerTimestampsHour.filter((t) => now - t < 3_600_000);
      const inCooldown = now - rateState.lastTriggerTimestamp < 30_000;
      const hourlyExceeded = rateState.triggerTimestampsHour.length >= 10;

      if (message.actionOnDetect === 'auto_act' && sourceTabId) {
        if (inCooldown || hourlyExceeded) {
          console.warn(`[Sentinel] Rate limit reached on "${message.target}" (cooldown=${inCooldown}, hourly=${hourlyExceeded}). Autonomous trigger suppressed.`);
          broadcast({
            type: 'TASK_STATUS',
            taskId: `sentinel-rate-limit-${now}`,
            status: 'error',
            detail: `Sentinel autonomous action rate-limited on "${message.target}". Next check allowed after cooldown.`,
          });
        } else {
          // Verify autonomous instruction strictly against trusted watcher registry (never trust page message!)
          void (async () => {
            const registeredWatcher = await getActiveWatcher(sourceTabId);
            const trustedInstruction = registeredWatcher?.options?.autonomousInstruction;
            if (!registeredWatcher || registeredWatcher.options?.actionOnDetect !== 'auto_act' || !trustedInstruction) {
              console.warn(`[Sentinel] Ignoring unverified auto_act PAGE_CHANGE_DETECTED on tab ${sourceTabId}.`);
              return;
            }

            rateState.lastTriggerTimestamp = now;
            rateState.triggerTimestampsHour.push(now);

            const taskId = `sentinel-auto-${now}`;
            let autoInstruction = trustedInstruction;
            if (message.summary) {
              const demarcated = wrapUntrustedContent(message.summary, 'sentinel:change_summary');
              autoInstruction = `${trustedInstruction}\n\nContext regarding detected page change:\n${demarcated}`;
            }

            if (activeEngine) {
              console.log(`[Sentinel] Existing task running; queueing autonomous trigger for tab ${sourceTabId}.`);
              queuedSentinelTasks.push({
                taskId,
                instruction: autoInstruction,
                pinnedTabId: sourceTabId,
                summary: message.summary,
                timestamp: now,
              });
              broadcast({
                type: 'TASK_STATUS',
                taskId,
                status: 'hitl_waiting',
                detail: `Change detected on "${message.target}". Autonomous task queued behind running task.`,
              });
            } else {
              const settings = (await chrome.storage.local.get(['costLimits'])) as {
                costLimits?: import('../lib/agent/cost-guard').CostLimits;
              };
              const budgetCheck = await checkBudget(1000, 2.0, settings.costLimits);
              if (!budgetCheck.allowed) {
                console.warn('[Sentinel] Autonomous run blocked by budget:', budgetCheck.reason);
                broadcast({
                  type: 'TASK_STATUS',
                  taskId,
                  status: 'error',
                  detail: `Autonomous trigger blocked: ${budgetCheck.reason}`,
                });
                return;
              }
              void handleAgentStart(taskId, autoInstruction, undefined, false, undefined, undefined, sourceTabId, true);
            }
          })();
        }
      }

      broadcast(message);
      const safeSummary = message.summary
        ? (message.summary.length > 80 ? `${message.summary.slice(0, 80)}...` : message.summary)
        : 'Activity detected';

      const notifId = `sentinel-alert-${sourceTabId ?? 0}-${Date.now()}`;
      if (sourceTabId && !sourceIsIncognito) {
        notificationTabMap.set(notifId, sourceTabId);
        void saveUnseenAlert({
          alertId: notifId,
          tabId: sourceTabId,
          target: message.target,
          summary: safeSummary,
          timestamp: message.timestamp || Date.now(),
          url: message.url || '',
        });
        void updateExtensionBadge();
      }

      if (chrome.notifications?.create) {
        try {
          chrome.notifications.create(notifId, {
            type: 'basic',
            iconUrl: chrome.runtime.getURL('icon.png'),
            title: 'NIM Sentinel: Change Detected',
            message: safeSummary,
            priority: 2,
            requireInteraction: true,
            silent: message.withSound === false,
          });
        } catch { /* notifications permission or platform limitation */ }
      }
      sendResponse({ received: true });
      return true;
    }

    if (message.type === 'SENTINEL_TRIGGER_ACTION') {
      if (!isExtensionOrigin(sender)) {
        console.warn('[Security] Rejecting SENTINEL_TRIGGER_ACTION from unauthorized origin:', sender.url || sender.tab?.id);
        sendResponse({ status: 'rejected', error: 'Unauthorized sender origin' });
        return true;
      }
      const taskId = `sentinel-action-${Date.now()}`;
      let finalInstruction = message.instruction;
      if (message.changeSummary) {
        const demarcated = wrapUntrustedContent(message.changeSummary, 'sentinel:change_summary');
        finalInstruction = `${message.instruction}\n\nContext regarding detected page change:\n${demarcated}`;
      }
      void handleAgentStart(taskId, finalInstruction, undefined, false, undefined, undefined, message.tabId);
      sendResponse({ status: 'triggered', taskId });
      return true;
    }

    return false;
  });
});

async function handleAgentResume(taskId: string): Promise<void> {
  const cp = await loadCheckpoint(taskId);
  if (!cp) {
    broadcast({
      type: 'TASK_STATUS',
      taskId,
      status: 'error',
      detail: `No saved checkpoint found for task ${taskId}`,
    });
    return;
  }

  broadcast({
    type: 'TASK_RESUMING',
    taskId,
    fromStep: cp.currentStepIndex,
  });

  await handleAgentStart(cp.taskId, cp.originalIntent, undefined, false, cp);
}

async function handleAgentStart(
  taskId: string,
  instruction: string,
  modelId?: string,
  visionOptIn = false,
  initialCheckpoint?: AgentCheckpoint,
  conversationHistory?: import('../lib/messaging/protocol').ConversationTurn[],
  pinnedTabId?: number,
  isAutonomous = false,
  isVoiceInput = false,
): Promise<void> {
  // Serialize concurrent handleAgentStart calls so two tasks can never interleave
  let releaseMutex!: () => void;
  const prevMutex = agentStartMutex;
  agentStartMutex = new Promise<void>((resolve) => {
    releaseMutex = resolve;
  });

  if (activeEngine) {
    activeEngine.abort();
  }
  await prevMutex;

  try {
    await runAgentStartUnlocked(
      taskId,
      instruction,
      modelId,
      visionOptIn,
      initialCheckpoint,
      conversationHistory,
      pinnedTabId,
      isAutonomous,
      isVoiceInput,
    );
  } finally {
    releaseMutex();
  }
}

async function runAgentStartUnlocked(
  taskId: string,
  instruction: string,
  modelId?: string,
  visionOptIn = false,
  initialCheckpoint?: AgentCheckpoint,
  conversationHistory?: import('../lib/messaging/protocol').ConversationTurn[],
  pinnedTabId?: number,
  isAutonomous = false,
  isVoiceInput = false,
): Promise<void> {
  // Gracefully abort prior activeEngine and await its completion before starting the new one (Finding 9)
  if (activeEngine) {
    activeEngine.abort();
    if (activeRunPromise) {
      try {
        await activeRunPromise;
      } catch { /* ignore */ }
    }
  }

  // Reset per-task token counter only for user-initiated tasks, not autonomous triggers (Finding 6)
  if (!initialCheckpoint && !isAutonomous) {
    await resetTaskCounters();
  }

  const taskCreatedAt = initialCheckpoint ? initialCheckpoint.timestamp : Date.now();
  // Capture incognito state once at task start so focus changes mid-task cannot leak writes (H-05)
  const taskIsIncognito = await isTabIncognito(pinnedTabId);
  const taskPersistOpts = { tabId: pinnedTabId, isIncognito: taskIsIncognito };
  await saveTask({
    taskId,
    instruction,
    status: 'running',
    createdAt: taskCreatedAt,
    updatedAt: Date.now(),
  }, taskPersistOpts);

  const settings = (await chrome.storage.local.get([
    'activeProviderId',
    'customBaseUrl',
    'selectedModelId',
    'selectedModel',
    'searchProvider',
    'costLimits',
  ])) as {
    activeProviderId?: string;
    customBaseUrl?: string;
    selectedModelId?: string;
    selectedModel?: DiscoveredModel;
    searchProvider?: 'brave' | 'serper';
    costLimits?: import('../lib/agent/cost-guard').CostLimits;
  };

  const providerId = settings.activeProviderId || 'nim-cloud';
  const keys = await loadProviderKeys(providerId);

  if (!keys?.llmApiKey && providerId !== 'ollama') {
    const errorMsg = 'No API Key found in session. Please go to Settings (gear icon) and enter your API key.';
    await saveTask({
      taskId,
      instruction,
      status: 'error',
      createdAt: taskCreatedAt,
      updatedAt: Date.now(),
      result: errorMsg,
    }, taskPersistOpts);
    broadcast({
      type: 'TASK_STATUS',
      taskId,
      status: 'error',
      detail: errorMsg,
    });
    return;
  }

  const preset = getPreset(providerId);
  const rawBaseUrl = (providerId === 'custom' && settings.customBaseUrl) ? settings.customBaseUrl : (preset?.baseUrl || 'https://integrate.api.nvidia.com/v1');
  const providerConfig: ProviderConfig = {
    id: providerId,
    label: preset?.label ?? 'Provider',
    baseUrl: rawBaseUrl.replace(/\/+$/, ''),
    apiKey: keys?.llmApiKey ?? '',
  };

  let chosenModelId = modelId || settings.selectedModelId;

  // Provider-aware default model: each provider has a sane default
  const PROVIDER_DEFAULT_MODELS: Record<string, string> = {
    'nim-cloud':  'meta/llama-3.2-11b-vision-instruct',
    'nim-local':  'meta/llama-3.2-11b-vision-instruct',
    'gemini':     'gemini-2.0-flash',
    'openai':     'gpt-4o-mini',
    'groq':       'llama-3.3-70b-versatile',
    'ollama':     'llama3.2',
    'kira':       'llama-3.3-70b-versatile',
    'custom':     'gpt-4o-mini',
  };

  if (!chosenModelId || !isChatModel(chosenModelId)) {
    chosenModelId = PROVIDER_DEFAULT_MODELS[providerId] ?? 'meta/llama-3.2-11b-vision-instruct';
  }

  const modelSupportsVision = inferVisionSupport(chosenModelId);
  const model: DiscoveredModel =
    settings.selectedModel &&
    isChatModel(settings.selectedModel.id) &&
    settings.selectedModel.id === chosenModelId
      ? { ...settings.selectedModel, supportsVision: modelSupportsVision }
      : {
          id: chosenModelId,
          contextLength: chosenModelId.includes('gemini') ? 1_000_000 : 128_000,
          supportsTools: true,
          supportsVision: modelSupportsVision,
          isAgentTuned: true,
          providerLabel: providerConfig.label,
        };

  const workerConfig = await loadWorkerConfig();
  const workerPreset = workerConfig?.providerId ? getPreset(workerConfig.providerId) : undefined;
  const workerRawBase = (workerConfig?.providerId === 'custom' && workerConfig?.baseUrl) ? workerConfig.baseUrl : (workerPreset?.baseUrl || 'https://integrate.api.nvidia.com/v1');
  const workerProviderConfig: ProviderConfig | undefined = (workerConfig?.apiKey || workerConfig?.providerId === 'ollama') ? {
    id: workerConfig.providerId || 'nim-cloud',
    label: workerPreset?.label ?? 'Worker',
    baseUrl: workerRawBase.replace(/\/+$/, ''),
    apiKey: workerConfig.apiKey || '',
  } : undefined;

  const workerModel: DiscoveredModel | undefined = workerConfig?.modelId ? {
    id: workerConfig.modelId,
    contextLength: 128_000,
    supportsTools: true,
    supportsVision: inferVisionSupport(workerConfig.modelId),
    isAgentTuned: true,
    providerLabel: workerProviderConfig?.label ?? 'Worker',
  } : undefined;

  // Models without vision support must never receive visionOptIn
  const effectiveVisionOptIn = model.supportsVision ? visionOptIn : false;

  const engine = new AgentEngine(
    taskId,
    instruction,
    {
      providerConfig,
      workerProviderConfig,
      workerModel,
      searchConfig: keys?.searchApiKey
        ? {
            provider: keys.searchProvider || settings.searchProvider || 'brave',
            apiKey: keys.searchApiKey,
          }
        : undefined,
      model,
      visionOptIn: effectiveVisionOptIn,
      isVoiceInput,
      costLimits: settings.costLimits,
      conversationHistory: conversationHistory ? sliceRecentPrompts(conversationHistory, 2) : undefined,
      triadMode: true,
      pinnedTabId,
      isAutonomous,
    },
    {
      onStep: (stepNumber, reasoning, tool, result) => {
        // Record agent action timestamp for loop prevention (Finding 8)
        if (pinnedTabId) {
          lastAgentActionTimestamps.set(pinnedTabId, Date.now());
        } else {
          chrome.tabs.query({ active: true, currentWindow: true }).then(([activeTab]) => {
            if (activeTab?.id) {
              lastAgentActionTimestamps.set(activeTab.id, Date.now());
            }
          }).catch(() => {});
        }

        // Broadcast structured step for animated UI cards and Trace panel
        broadcast({
          type: 'AGENT_STEP',
          taskId,
          stepNumber,
          tool: tool?.tool,
          args: tool ? (({ tool: _t, ...rest }) => rest)(tool as Record<string, unknown>) as Record<string, unknown> : undefined,
          reasoning: reasoning?.trim() || undefined,
          status: result ? 'done' : 'running',
          result,
        });

        // Update in-page floating status pill on active tab
        chrome.tabs.query({ active: true, currentWindow: true }).then(([activeTab]) => {
          if (activeTab?.id) {
            chrome.tabs.sendMessage(activeTab.id, { type: 'SET_AGENT_ACTIVE_STATE', active: !result, taskId }).catch(() => {});
            void fxUpdatePill(activeTab.id, {
              stepNumber,
              tool: tool?.tool || 'reasoning',
              status: result ? 'done' : 'running',
              detail: result ? result.slice(0, 40) : undefined,
              taskId,
            });
          }
        }).catch(() => {});
      },
      onStatusChange: (status, detail, meta) => {
        broadcast({
          type: 'TASK_STATUS',
          taskId,
          status,
          detail,
          ...(meta?.requiresDoubleConfirmation !== undefined
            ? { requiresDoubleConfirmation: meta.requiresDoubleConfirmation }
            : {}),
        });

        if (status === 'done' || status === 'error' || status === 'paused') {
          chrome.tabs.query({ active: true, currentWindow: true }).then(([activeTab]) => {
            if (activeTab?.id) {
              chrome.tabs.sendMessage(activeTab.id, { type: 'SET_AGENT_ACTIVE_STATE', active: false }).catch(() => {});
              void fxRemovePill(activeTab.id);
            }
          }).catch(() => {});
        }
      },
      onHITLRequired: async (tool, reason, meta) => {
        return new Promise<any>((resolve) => {
          let resolved = false;
          const cleanupFns: Array<() => void> = [];

          const finish = (approved: any) => {
            if (!resolved) {
              resolved = true;
              clearTimeout(timeoutTimer);
              cleanupFns.forEach((fn) => {
                try { fn(); } catch { /* ignore */ }
              });
              resolve(approved);
            }
          };

          // 2-minute safety timeout to prevent deadlock if sidepanel is closed
          const timeoutTimer = setTimeout(() => {
            finish(false);
          }, 120_000);

          broadcast({
            type: 'TASK_STATUS',
            taskId,
            status: 'hitl_waiting',
            detail: `${reason} (${tool.tool})`,
            ...(meta?.requiresDoubleConfirmation !== undefined
              ? { requiresDoubleConfirmation: meta.requiresDoubleConfirmation }
              : {}),
          });

          for (const port of connectedPorts) {
            const msgListener = (msg: unknown) => {
              if (!isValidMessage(msg)) return;
              if (msg.type === 'HITL_RESPONSE' && msg.taskId === taskId) {
                finish(msg.approved ? { approved: true, doubleConfirmed: Boolean(msg.doubleConfirmed) } : false);
              }
            };
            port.onMessage.addListener(msgListener);
            cleanupFns.push(() => {
              try { port.onMessage.removeListener(msgListener); } catch { /* ignore */ }
            });
          }

          // Fallback listener on runtime messages (strictly validate extension origin + schema!)
          const runtimeListener = (message: unknown, sender: chrome.runtime.MessageSender) => {
            if (sender.id !== chrome.runtime.id || !isExtensionOrigin(sender)) return;
            if (!isValidMessage(message)) return;
            if (message.type === 'HITL_RESPONSE' && message.taskId === taskId) {
              finish(message.approved ? { approved: true, doubleConfirmed: Boolean(message.doubleConfirmed) } : false);
            }
          };
          chrome.runtime.onMessage.addListener(runtimeListener);
          cleanupFns.push(() => {
            try { chrome.runtime.onMessage.removeListener(runtimeListener); } catch { /* ignore */ }
          });
        });
      },
    },
  );

  activeEngine = engine;

  const currentRun = (async () => {
    await ensureOffscreenKeepalive();
    try {
      const finalResult = await engine.run(initialCheckpoint);
      // Finding 9: Do not save done or broadcast STREAM_DONE for an aborted task
      if (engine.isAborted) {
        console.log(`[Background] Task ${taskId} terminated in aborted state.`);
        await saveTask({
          taskId,
          instruction,
          status: 'error',
          createdAt: taskCreatedAt,
          updatedAt: Date.now(),
          result: 'Task was cancelled.',
        }, taskPersistOpts);
        broadcast({
          type: 'TASK_STATUS',
          taskId,
          status: 'error',
          detail: 'Task was cancelled.',
        });
        return;
      }

      await saveTask({
        taskId,
        instruction,
        status: 'done',
        createdAt: taskCreatedAt,
        updatedAt: Date.now(),
        result: finalResult?.trim() || undefined,
      }, taskPersistOpts);
      broadcast({
        type: 'STREAM_DONE',
        taskId,
        finalResult: finalResult?.trim() || undefined,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      await saveTask({
        taskId,
        instruction,
        status: 'error',
        createdAt: taskCreatedAt,
        updatedAt: Date.now(),
        result: msg,
      }, taskPersistOpts);
      broadcast({
        type: 'TASK_STATUS',
        taskId,
        status: 'error',
        detail: msg,
      });
    } finally {
      await releaseOffscreenKeepalive();
      // Finding 9: Fix race condition
      if (activeEngine === engine) {
        activeEngine = null;
        activeRunPromise = null;
      }

      // Finding 6: Process queued sentinel task if one was waiting
      if (queuedSentinelTasks.length > 0 && !activeEngine) {
        const nextTask = queuedSentinelTasks.shift();
        if (nextTask) {
          console.log(`[Sentinel] Processing queued sentinel task: ${nextTask.taskId}`);
          void handleAgentStart(
            nextTask.taskId,
            nextTask.instruction,
            undefined,
            false,
            undefined,
            undefined,
            nextTask.pinnedTabId,
            true,
          );
        }
      }
    }
  })();

  activeRunPromise = currentRun;
  await currentRun;
}

async function recoverInterruptedTasks(): Promise<void> {
  const interrupted = await findInterruptedTasks();
  for (const cp of interrupted) {
    console.log('[Background] Found interrupted task checkpoint:', cp.taskId, 'at step', cp.currentStepIndex);
    await saveCheckpoint({ ...cp, status: 'paused' });
    const existingTask = await loadTask(cp.taskId);
    if (existingTask) {
      await saveTask({
        ...existingTask,
        status: 'paused',
        updatedAt: Date.now(),
      });
    }
  }
}
