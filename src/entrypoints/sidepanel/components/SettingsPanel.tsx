import React, { useState, useEffect } from 'react';
import { Key, Globe, Cpu, DollarSign, Save, Check, RefreshCw, Shield, AlertTriangle, Sparkles, Eye, EyeOff, Zap, Wrench, Download, Power, Bot, Code2, Network, Trash2, Volume2 } from 'lucide-react';
import { playAlertChime } from '../../../lib/voice/speech';
import { PROVIDER_PRESETS } from '../../../lib/llm/providers';
import { saveProviderKeys, loadProviderKeys, clearProviderKeys, saveWorkerConfig, loadWorkerConfig, saveSpecialistSettings, loadSpecialistSettings } from '../../../lib/storage/secure';
import { discoverModels, sortModelsForDisplay, isChatModel, inferVisionSupport, type DiscoveredModel } from '../../../lib/llm/model-registry';
import { DEFAULT_LIMITS, resetDailyCounters, type CostLimits } from '../../../lib/agent/cost-guard';
import { exportDevToolsAuditLogJson } from '../../../lib/agent/devtools/audit-log';
import { DEFAULT_SPECIALIST_SETTINGS, type SpecialistSettings } from '../../../lib/agent/specialist/types';
import { getGraphStats, clearGraph } from '../../../lib/knowledge/graph-db';

export const PROVIDER_DEFAULT_MODELS: Record<string, string> = {
  'nim-cloud':  'meta/llama-3.2-11b-vision-instruct',
  'nim-local':  'meta/llama-3.2-11b-vision-instruct',
  'gemini':     'gemini-2.0-flash',
  'openai':     'gpt-4o-mini',
  'groq':       'llama-3.3-70b-versatile',
  'ollama':     'llama3.2',
  'kira':       'llama-3.3-70b-versatile',
  'custom':     'gpt-4o-mini',
};

export const SettingsPanel: React.FC = () => {
  const [providerId, setProviderId] = useState('nim-cloud');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [testStatus, setTestStatus] = useState<{ status: 'idle' | 'testing' | 'success' | 'error'; message: string }>({ status: 'idle', message: '' });
  const [searchApiKey, setSearchApiKey] = useState('');
  const [searchProvider, setSearchProvider] = useState<'brave' | 'serper'>('brave');
  const [models, setModels] = useState<DiscoveredModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState('meta/llama-3.2-11b-vision-instruct');
  const [costLimits, setCostLimits] = useState<CostLimits>(DEFAULT_LIMITS);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Worker / Sub-agent configuration
  const [workerProviderId, setWorkerProviderId] = useState('nim-cloud');
  const [workerApiKey, setWorkerApiKey] = useState('');
  const [workerBaseUrl, setWorkerBaseUrl] = useState('');
  const [workerModelId, setWorkerModelId] = useState('meta/llama-3.1-8b-instruct');
  const [noticeBanner, setNoticeBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // DevTools (CDP) configuration
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);
  const [devtoolsMaxTier, setDevtoolsMaxTier] = useState<string>('T2');
  const [killSwitchMessage, setKillSwitchMessage] = useState<string | null>(null);

  // Specialist Delegation configuration
  const [specialistSettings, setSpecialistSettings] = useState<SpecialistSettings>(DEFAULT_SPECIALIST_SETTINGS);
  const [enablePassiveExtraction, setEnablePassiveExtraction] = useState(false);
  const [graphStats, setGraphStats] = useState<{ nodeCount: number; edgeCount: number }>({ nodeCount: 0, edgeCount: 0 });
  const [clearSuccess, setClearSuccess] = useState(false);
  const [alertSoundPreset, setAlertSoundPreset] = useState<'chime' | 'double' | 'muted'>('chime');

  useEffect(() => {
    void loadSettings();
  }, []);

  const loadSettings = async () => {
    const local = (await chrome.storage.local.get([
      'activeProviderId',
      'customBaseUrl',
      'selectedModelId',
      'searchProvider',
      'costLimits',
      'devtoolsEnabled',
      'devtoolsMaxTier',
      'enablePassiveExtraction',
      'alertSoundPreset',
    ])) as {
      activeProviderId?: string;
      customBaseUrl?: string;
      selectedModelId?: string;
      searchProvider?: 'brave' | 'serper';
      costLimits?: CostLimits;
      devtoolsEnabled?: boolean;
      devtoolsMaxTier?: string;
      enablePassiveExtraction?: boolean;
      alertSoundPreset?: 'chime' | 'double' | 'muted';
    };

    if (local.devtoolsEnabled !== undefined) setDevtoolsEnabled(local.devtoolsEnabled);
    if (local.devtoolsMaxTier) setDevtoolsMaxTier(local.devtoolsMaxTier);
    if (local.enablePassiveExtraction !== undefined) setEnablePassiveExtraction(local.enablePassiveExtraction);
    if (local.alertSoundPreset) setAlertSoundPreset(local.alertSoundPreset);
    try {
      const stats = await getGraphStats();
      setGraphStats(stats);
    } catch { /* ignore */ }

    const pId = local.activeProviderId || 'nim-cloud';
    setProviderId(pId);
    setCustomBaseUrl(local.customBaseUrl || '');
    setSearchProvider(local.searchProvider || 'brave');
    if (local.costLimits) setCostLimits(local.costLimits);

    const keys = await loadProviderKeys(pId);
    if (keys) {
      setApiKey(keys.llmApiKey);
      if (keys.searchApiKey) setSearchApiKey(keys.searchApiKey);
      if (keys.searchProvider) setSearchProvider(keys.searchProvider);
    }

    if (local.selectedModelId && isChatModel(local.selectedModelId)) {
      setSelectedModelId(local.selectedModelId);
    } else {
      setSelectedModelId(PROVIDER_DEFAULT_MODELS[pId] ?? 'meta/llama-3.3-70b-instruct');
    }

    // Load worker sub-agent settings
    const workerConfig = await loadWorkerConfig();
    if (workerConfig) {
      if (workerConfig.providerId) setWorkerProviderId(workerConfig.providerId);
      if (workerConfig.apiKey) setWorkerApiKey(workerConfig.apiKey);
      if (workerConfig.baseUrl) setWorkerBaseUrl(workerConfig.baseUrl);
      if (workerConfig.modelId) setWorkerModelId(workerConfig.modelId);
    }

    // Load specialist settings
    const spec = await loadSpecialistSettings();
    setSpecialistSettings(spec);
  };

  const handleFetchModels = async () => {
    const cleanKey = apiKey.trim();
    if (!cleanKey && providerId !== 'ollama') {
      setTestStatus({ status: 'error', message: 'Please enter your API Key first.' });
      return;
    }
    setIsLoadingModels(true);
    try {
      const preset = PROVIDER_PRESETS.find((p) => p.id === providerId);
      const rawBase = providerId === 'custom' ? customBaseUrl.trim() : preset?.baseUrl || 'https://integrate.api.nvidia.com/v1';
      const baseUrl = rawBase.replace(/\/+$/, '');

      const list = await discoverModels({
        id: providerId,
        label: preset?.label || 'Custom',
        baseUrl,
        apiKey: cleanKey,
      });

      const sorted = sortModelsForDisplay(list);
      setModels(sorted);

      if (sorted.length > 0) {
        const currentValid = sorted.find((m) => m.id === selectedModelId);
        if (!currentValid) {
          setSelectedModelId(sorted[0].id);
        }
        setTestStatus({ status: 'success', message: `Discovered ${sorted.length} chat model(s).` });
      }
    } catch (err: unknown) {
      setTestStatus({ status: 'error', message: `Could not discover models: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setIsLoadingModels(false);
    }
  };

  // When the user switches provider, auto-load any previously saved key for it
  const handleProviderChange = async (newId: string) => {
    setProviderId(newId);
    setModels([]);
    setTestStatus({ status: 'idle', message: '' });
    // Auto-update model to the provider's default model
    setSelectedModelId(PROVIDER_DEFAULT_MODELS[newId] ?? 'meta/llama-3.2-11b-vision-instruct');
    // Eagerly load the stored key for the newly selected provider (never leak previous provider's search key!)
    const saved = await loadProviderKeys(newId);
    setApiKey(saved?.llmApiKey ?? '');
    setSearchApiKey(saved?.searchApiKey ?? '');
    setSearchProvider(saved?.searchProvider ?? 'brave');
  };

  const handleTestApiKey = async () => {
    const cleanKey = apiKey.trim();
    if (!cleanKey && providerId !== 'ollama') {
      setTestStatus({ status: 'error', message: 'Please enter an API key first.' });
      return;
    }
    setTestStatus({ status: 'testing', message: 'Testing connection to provider...' });
    try {
      const preset = PROVIDER_PRESETS.find((p) => p.id === providerId);
      const rawBase = (providerId === 'custom' && customBaseUrl.trim()) ? customBaseUrl.trim() : preset?.baseUrl || 'https://integrate.api.nvidia.com/v1';
      const baseUrl = rawBase.replace(/\/+$/, '');
      const testModel = selectedModelId || PROVIDER_DEFAULT_MODELS[providerId] || 'meta/llama-3.2-11b-vision-instruct';

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cleanKey && providerId !== 'ollama') {
        headers['Authorization'] = `Bearer ${cleanKey}`;
      }

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: testModel,
          messages: [{ role: 'user', content: 'Say OK' }],
          max_tokens: 5,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        setTestStatus({ status: 'error', message: `HTTP ${res.status}: ${text.slice(0, 160)}` });
      } else {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const reply = json.choices?.[0]?.message?.content?.trim() || 'OK';
        setTestStatus({ status: 'success', message: `Connected successfully! Model responded: "${reply}"` });
      }
    } catch (err: unknown) {
      setTestStatus({ status: 'error', message: `Network error: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanApiKey = apiKey.trim();
    const cleanSearchApiKey = searchApiKey.trim();

    if (!cleanApiKey && providerId !== 'ollama') {
      setNoticeBanner({ type: 'error', text: `Please enter a valid API key for ${providerId} before saving.` });
      return;
    }
    if (providerId === 'custom' && !customBaseUrl.trim()) {
      setNoticeBanner({ type: 'error', text: 'Please enter a Custom Base URL before saving.' });
      return;
    }

    await saveProviderKeys(providerId, {
      llmApiKey: cleanApiKey,
      searchApiKey: cleanSearchApiKey || undefined,
      searchProvider,
    });

    await saveWorkerConfig({
      providerId: workerProviderId,
      apiKey: workerApiKey.trim(),
      baseUrl: workerProviderId === 'custom' ? workerBaseUrl.trim().replace(/\/+$/, '') : undefined,
      modelId: workerModelId.trim(),
    });

    await saveSpecialistSettings(specialistSettings);

    const chosenModel = models.find((m) => m.id === selectedModelId) || {
      id: selectedModelId,
      contextLength: selectedModelId.includes('gemini') ? 1_000_000 : 128_000,
      supportsTools: true,
      supportsVision: inferVisionSupport(selectedModelId),
      isAgentTuned: true,
      providerLabel: providerId,
    };

    await chrome.storage.local.set({
      activeProviderId: providerId,
      customBaseUrl: providerId === 'custom' ? customBaseUrl.trim().replace(/\/+$/, '') : '',
      selectedModelId,
      selectedModel: chosenModel,
      searchProvider,
      costLimits,
      devtoolsEnabled,
      devtoolsMaxTier,
      enablePassiveExtraction,
      alertSoundPreset,
    });

    setNoticeBanner({ type: 'success', text: 'Configuration saved and activated!' });
    setSaveSuccess(true);
    setTimeout(() => { setSaveSuccess(false); setNoticeBanner(null); }, 2500);
  };

  const handleClearGraph = async () => {
    try {
      await clearGraph();
      setGraphStats({ nodeCount: 0, edgeCount: 0 });
      setClearSuccess(true);
      setTimeout(() => setClearSuccess(false), 2500);
    } catch (e) {
      console.error('Failed to clear graph:', e);
    }
  };

  const handleToggleDevTools = async (checked: boolean) => {
    setDevtoolsEnabled(checked);
    await chrome.storage.local.set({ devtoolsEnabled: checked });
    if (!checked) {
      chrome.runtime.sendMessage({ type: 'DEVTOOLS_KILL_SWITCH' }).catch(() => {});
    }
  };

  const handleKillSwitch = async () => {
    await chrome.runtime.sendMessage({ type: 'DEVTOOLS_KILL_SWITCH' });
    setKillSwitchMessage('All active DevTools sessions detached & tiers revoked.');
    setTimeout(() => setKillSwitchMessage(null), 3000);
  };

  const handleExportAudit = async () => {
    const jsonStr = await exportDevToolsAuditLogJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nim-devtools-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 space-y-5 bg-transparent text-slate-100 text-xs nim-scroll-fade-top">
      {/* Session Storage Honesty Banner */}
      <div className="nim-inset-group p-3.5 space-y-1 text-slate-200">
        <div className="flex items-center gap-1.5 font-semibold text-brand-400">
          <Shield className="w-4 h-4" />
          <span>Local Storage Security Model</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Your API keys are saved locally in Chrome's extension storage and persist across browser restarts. They are sandboxed to this extension — no other site or extension can read them. Clear them anytime with the Reset button.
        </p>
      </div>

      {/* Provider Selector */}
      <div className="space-y-2">
        <label className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-brand-400" />
          <span>LLM Provider</span>
        </label>
        <select
          value={providerId}
          onChange={(e) => { void handleProviderChange(e.target.value); }}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-brand-500"
        >
          {PROVIDER_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      {providerId === 'custom' && (
        <div className="space-y-1.5">
          <label className="font-semibold text-slate-200">Custom Base URL</label>
          <input
            type="url"
            value={customBaseUrl}
            onChange={(e) => setCustomBaseUrl(e.target.value)}
            placeholder="http://localhost:8000/v1"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-brand-500"
          />
        </div>
      )}

      {/* LLM API Key */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Key className="w-3.5 h-3.5 text-brand-400" />
            <span>LLM API Key ({providerId === 'gemini' ? 'AIzaSy...' : providerId === 'ollama' ? 'Optional for local' : 'nvapi-... / sk-...'})</span>
          </label>
          {apiKey && (
            <button
              type="button"
              onClick={async () => {
                await clearProviderKeys(providerId);
                setApiKey('');
                setTestStatus({ status: 'idle', message: '' });
                setNoticeBanner({ type: 'success', text: `Cleared saved API key for ${providerId}.` });
                setTimeout(() => setNoticeBanner(null), 2500);
              }}
              className="text-[10px] text-rose-400 hover:text-rose-300 underline font-mono"
              title="Clear saved API key for this provider"
            >
              Reset Key
            </button>
          )}
        </div>

        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              setTestStatus({ status: 'idle', message: '' });
            }}
            placeholder={
              providerId === 'gemini'
                ? 'AIzaSy...'
                : providerId === 'ollama'
                ? 'Not required for local Ollama'
                : 'nvapi-... / sk-...'
            }
            className={`w-full bg-slate-950 border rounded-lg pl-3 pr-10 py-2 text-slate-100 font-mono focus:outline-none focus:border-brand-500 ${
              !apiKey && providerId !== 'ollama' ? 'border-red-500/70' : 'border-slate-700'
            }`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
            title={showPassword ? 'Hide Key' : 'Show Key'}
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        {/* Live Test Status Feedback */}
        {testStatus.status === 'testing' && (
          <div className="flex items-center gap-2 p-2 rounded-lg bg-sky-950/80 border border-sky-600/70 text-sky-200 text-xs">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-sky-400" />
            <span>{testStatus.message}</span>
          </div>
        )}
        {testStatus.status === 'success' && (
          <div className="flex items-center gap-2 p-2 rounded-lg bg-emerald-950/80 border border-emerald-600/70 text-emerald-200 text-xs animate-in fade-in">
            <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>{testStatus.message}</span>
          </div>
        )}
        {testStatus.status === 'error' && (
          <div className="flex items-start gap-2 p-2 rounded-lg bg-rose-950/80 border border-rose-600/70 text-rose-200 text-xs animate-in fade-in">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold text-rose-300">Connection Failed: </span>
              <span>{testStatus.message}</span>
            </div>
          </div>
        )}

        {!apiKey && providerId !== 'ollama' && testStatus.status === 'idle' && (
          <div className="flex items-center gap-1.5 text-red-400 text-[11px] mt-1">
            <AlertTriangle className="w-3 h-3 flex-shrink-0" />
            <span>No API key entered for <strong>{providerId}</strong>. Enter your key, click <strong>Test Key</strong>, then <strong>Save & Activate</strong>.</span>
          </div>
        )}

        <div className="pt-1.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleTestApiKey}
            disabled={!apiKey && providerId !== 'ollama'}
            className="py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-semibold rounded-lg flex items-center justify-center gap-1.5 transition border border-slate-700 text-xs"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Test API Key Live</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave()}
            className="py-2 bg-brand-600 hover:bg-brand-500 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 transition shadow text-xs"
          >
            {saveSuccess ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saveSuccess ? 'Saved & Activated!' : `Save & Activate`}</span>
          </button>
        </div>
      </div>

      {/* Model Selector & Discovery */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="font-semibold text-slate-200">Active Conversational Model</label>
          <button
            type="button"
            onClick={handleFetchModels}
            disabled={(!apiKey && providerId !== 'ollama') || isLoadingModels}
            className="text-brand-400 hover:text-brand-300 disabled:opacity-40 flex items-center gap-1 font-medium"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin' : ''}`} />
            <span>{isLoadingModels ? 'Discovering...' : 'Query Live Chat Models'}</span>
          </button>
        </div>

        {models.length > 0 ? (
          <select
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} ({Math.round(m.contextLength / 1000)}k ctx{m.supportsTools ? ' · tool-capable' : ''})
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
            placeholder="meta/llama-3.3-70b-instruct"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
          />
        )}
        <p className="text-[10px] text-slate-400">
          Selected model must be a chat/instruct model (e.g. meta/llama-3.3-70b-instruct or mistralai/mixtral-8x7b-instruct-v0.1).
        </p>
      </div>

      {/* Web Search Configuration */}
      <div className="border-t border-slate-800 pt-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-brand-400" />
          <span>Live Web Search API (Optional)</span>
        </div>

        <div className="flex gap-4">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name="searchProvider"
              value="brave"
              checked={searchProvider === 'brave'}
              onChange={() => setSearchProvider('brave')}
              className="text-brand-500 bg-slate-800"
            />
            <span>Brave Search API</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name="searchProvider"
              value="serper"
              checked={searchProvider === 'serper'}
              onChange={() => setSearchProvider('serper')}
              className="text-brand-500 bg-slate-800"
            />
            <span>Serper (Google Search)</span>
          </label>
        </div>

        <input
          type="password"
          value={searchApiKey}
          onChange={(e) => setSearchApiKey(e.target.value)}
          placeholder={`Enter ${searchProvider === 'brave' ? 'Brave Search API Key' : 'Serper API Key'}`}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-brand-500"
        />
      </div>

      {/* Worker & Sub-Agent Configuration */}
      <div className="border-t border-slate-800 pt-4 space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>⚡ Worker & Sub-Agent Model (Secondary API Key)</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Worker sub-agents execute parallel background tab research concurrently (e.g. multi-site price scraping). By default, this uses NVIDIA NIM with a 2nd API key, or you can switch to Groq, OpenRouter, Gemini, or Cerebras for high-speed inference.
        </p>

        <div className="space-y-2">
          <label className="text-[11px] text-slate-400">Worker Provider</label>
          <select
            value={workerProviderId}
            onChange={(e) => setWorkerProviderId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-medium focus:outline-none focus:border-brand-500"
          >
            {PROVIDER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>

        {workerProviderId === 'custom' && (
          <div className="space-y-1.5">
            <label className="text-[11px] text-slate-400">Worker Custom Base URL</label>
            <input
              type="url"
              value={workerBaseUrl}
              onChange={(e) => setWorkerBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-brand-500"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-[11px] text-slate-400">Worker API Key (Optional — defaults to Primary Key if empty)</label>
          <input
            type="password"
            value={workerApiKey}
            onChange={(e) => setWorkerApiKey(e.target.value)}
            placeholder="Enter 2nd API key (e.g. 2nd NVIDIA NIM key, Groq key, etc.)"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-brand-500"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-slate-400">Worker Model ID</label>
          <input
            type="text"
            value={workerModelId}
            onChange={(e) => setWorkerModelId(e.target.value)}
            placeholder="e.g. meta/llama-3.1-8b-instruct or meta/llama-3.3-70b-instruct"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-brand-500"
          />
        </div>
      </div>

      {/* Cost Ceilings */}
      <div className="border-t border-slate-800 pt-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-brand-400" />
            <span>Hard Token & Cost Ceilings</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await resetDailyCounters();
              setNoticeBanner({ type: 'success', text: "Today's token and cost counters reset to zero." });
              setTimeout(() => setNoticeBanner(null), 3000);
            }}
            className="text-[11px] text-brand-400 hover:text-brand-300 underline font-mono"
          >
            Reset Today's Usage
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="text-[10px] text-slate-400">Per-Task Tokens</label>
            <input
              type="number"
              value={costLimits.perTaskTokens}
              onChange={(e) => setCostLimits({ ...costLimits, perTaskTokens: Number(e.target.value) })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400">Daily Tokens</label>
            <input
              type="number"
              value={costLimits.perDayTokens}
              onChange={(e) => setCostLimits({ ...costLimits, perDayTokens: Number(e.target.value) })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400">Daily USD ($)</label>
            <input
              type="number"
              step="0.5"
              value={costLimits.perDayUsd}
              onChange={(e) => setCostLimits({ ...costLimits, perDayUsd: Number(e.target.value) })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono text-xs"
            />
          </div>
        </div>
      </div>

      {/* DevTools & Chrome Debugger (CDP) Settings */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <Wrench className="w-3.5 h-3.5 text-sky-400" />
            <span>🛠️ Chrome DevTools (CDP) Control</span>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={devtoolsEnabled}
              onChange={(e) => void handleToggleDevTools(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-500"></div>
          </label>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Enables deep browser inspection via Chrome DevTools Protocol. Master switch is OFF by default. Requires user permission gesture. All sensitive data is redacted before reaching LLMs.
        </p>

        {devtoolsEnabled && (
          <div className="space-y-2.5 pt-1 border-t border-slate-800/80">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Maximum Capability Tier Ceiling</label>
              <select
                value={devtoolsMaxTier}
                onChange={(e) => setDevtoolsMaxTier(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 text-xs font-mono focus:outline-none focus:border-brand-500"
              >
                <option value="T0">T0: Read-Only (DOM, CSS, Console, Network Metadata)</option>
                <option value="T1">T1: Sensitive Reads (Storage, Redacted Response Bodies)</option>
                <option value="T2">T2: Runtime Writes + HITL Diff (HTML/CSS/Script Edits)</option>
                <option value="T3">T3: Code Execution + HITL (Runtime.eval, Trusted Input)</option>
              </select>
            </div>

            <div className="flex items-center justify-between pt-1 gap-2">
              <button
                type="button"
                onClick={() => void handleExportAudit()}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-slate-300 text-xs flex items-center gap-1 transition"
              >
                <Download className="w-3 h-3 text-sky-400" /> Export Audit Log
              </button>

              <button
                type="button"
                onClick={() => void handleKillSwitch()}
                className="px-2.5 py-1 bg-red-950/80 hover:bg-red-900 border border-red-700/80 rounded-lg text-red-200 text-xs flex items-center gap-1 transition font-medium"
              >
                <Power className="w-3 h-3 text-red-400" /> Kill Switch
              </button>
            </div>

            {killSwitchMessage && (
              <p className="text-[11px] text-emerald-400 font-mono animate-in fade-in">{killSwitchMessage}</p>
            )}
          </div>
        )}
      </div>

      {/* Specialist Delegation Sub-Agents */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
          <Bot className="w-3.5 h-3.5 text-purple-400" />
          <span>🤖 Specialist Delegation (Sub-Agents)</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Allow the primary agent to delegate specialized tasks (deep coding, live debugging, deep analysis) to dedicated LLMs (e.g. DeepSeek R1, Claude 3.5 Sonnet). Specialists run in background with strictly scoped DevTools tools.
        </p>

        <div className="space-y-3">
          {/* Coder Specialist */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 text-xs flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5 text-brand-400" />
                Coder Specialist
              </span>
              <span className="text-[10px] text-slate-500 font-mono">Deep coding & scripts</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">Provider</label>
                <select
                  value={specialistSettings.roles?.coder?.providerId || 'nim-cloud'}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      coder: {
                        ...specialistSettings.roles?.coder,
                        providerId: e.target.value,
                        modelId: specialistSettings.roles?.coder?.modelId || '',
                      },
                    },
                  })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 text-xs focus:outline-none focus:border-brand-500"
                >
                  {PROVIDER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400">Model ID</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.coder?.modelId || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      coder: {
                        providerId: specialistSettings.roles?.coder?.providerId || 'nim-cloud',
                        modelId: e.target.value,
                        apiKey: specialistSettings.roles?.coder?.apiKey,
                        baseUrl: specialistSettings.roles?.coder?.baseUrl,
                      },
                    },
                  })}
                  placeholder="e.g. deepseek-ai/deepseek-r1"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {specialistSettings.roles?.coder?.providerId === 'custom' && (
              <div>
                <label className="text-[10px] text-slate-400">Custom Base URL</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.coder?.baseUrl || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      coder: {
                        ...specialistSettings.roles?.coder,
                        providerId: 'custom',
                        modelId: specialistSettings.roles?.coder?.modelId || '',
                        baseUrl: e.target.value,
                      },
                    },
                  })}
                  placeholder="e.g. https://api.deepseek.com/v1"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            )}

            <div>
              <label className="text-[10px] text-slate-400">
                API Key <span className="opacity-60">(Optional — uses provider's saved key if empty)</span>
              </label>
              <input
                type="password"
                value={specialistSettings.roles?.coder?.apiKey || ''}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  roles: {
                    ...specialistSettings.roles,
                    coder: {
                      providerId: specialistSettings.roles?.coder?.providerId || 'nim-cloud',
                      modelId: specialistSettings.roles?.coder?.modelId || '',
                      apiKey: e.target.value,
                      baseUrl: specialistSettings.roles?.coder?.baseUrl,
                    },
                  },
                })}
                placeholder="Leave blank to use saved key"
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {/* Debugger Specialist */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 text-xs flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-sky-400" />
                Debugger Specialist
              </span>
              <span className="text-[10px] text-slate-500 font-mono">Console, DOM & styles</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">Provider</label>
                <select
                  value={specialistSettings.roles?.debugger?.providerId || 'nim-cloud'}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      debugger: {
                        ...specialistSettings.roles?.debugger,
                        providerId: e.target.value,
                        modelId: specialistSettings.roles?.debugger?.modelId || '',
                      },
                    },
                  })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 text-xs focus:outline-none focus:border-brand-500"
                >
                  {PROVIDER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400">Model ID</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.debugger?.modelId || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      debugger: {
                        providerId: specialistSettings.roles?.debugger?.providerId || 'nim-cloud',
                        modelId: e.target.value,
                        apiKey: specialistSettings.roles?.debugger?.apiKey,
                        baseUrl: specialistSettings.roles?.debugger?.baseUrl,
                      },
                    },
                  })}
                  placeholder="e.g. meta/llama-3.3-70b-instruct or claude-3-5-sonnet"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {specialistSettings.roles?.debugger?.providerId === 'custom' && (
              <div>
                <label className="text-[10px] text-slate-400">Custom Base URL</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.debugger?.baseUrl || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      debugger: {
                        ...specialistSettings.roles?.debugger,
                        providerId: 'custom',
                        modelId: specialistSettings.roles?.debugger?.modelId || '',
                        baseUrl: e.target.value,
                      },
                    },
                  })}
                  placeholder="e.g. https://api.anthropic.com/v1"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            )}

            <div>
              <label className="text-[10px] text-slate-400">
                API Key <span className="opacity-60">(Optional — uses provider's saved key if empty)</span>
              </label>
              <input
                type="password"
                value={specialistSettings.roles?.debugger?.apiKey || ''}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  roles: {
                    ...specialistSettings.roles,
                    debugger: {
                      providerId: specialistSettings.roles?.debugger?.providerId || 'nim-cloud',
                      modelId: specialistSettings.roles?.debugger?.modelId || '',
                      apiKey: e.target.value,
                      baseUrl: specialistSettings.roles?.debugger?.baseUrl,
                    },
                  },
                })}
                placeholder="Leave blank to use saved key"
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {/* Analyst Specialist */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 text-xs flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-amber-400" />
                Analyst Specialist
              </span>
              <span className="text-[10px] text-slate-500 font-mono">Performance & network traffic</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">Provider</label>
                <select
                  value={specialistSettings.roles?.analyst?.providerId || 'nim-cloud'}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      analyst: {
                        ...specialistSettings.roles?.analyst,
                        providerId: e.target.value,
                        modelId: specialistSettings.roles?.analyst?.modelId || '',
                      },
                    },
                  })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 text-xs focus:outline-none focus:border-brand-500"
                >
                  {PROVIDER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400">Model ID</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.analyst?.modelId || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      analyst: {
                        providerId: specialistSettings.roles?.analyst?.providerId || 'nim-cloud',
                        modelId: e.target.value,
                        apiKey: specialistSettings.roles?.analyst?.apiKey,
                        baseUrl: specialistSettings.roles?.analyst?.baseUrl,
                      },
                    },
                  })}
                  placeholder="e.g. meta/llama-3.2-11b-vision-instruct"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {specialistSettings.roles?.analyst?.providerId === 'custom' && (
              <div>
                <label className="text-[10px] text-slate-400">Custom Base URL</label>
                <input
                  type="text"
                  value={specialistSettings.roles?.analyst?.baseUrl || ''}
                  onChange={(e) => setSpecialistSettings({
                    ...specialistSettings,
                    roles: {
                      ...specialistSettings.roles,
                      analyst: {
                        ...specialistSettings.roles?.analyst,
                        providerId: 'custom',
                        modelId: specialistSettings.roles?.analyst?.modelId || '',
                        baseUrl: e.target.value,
                      },
                    },
                  })}
                  placeholder="e.g. http://localhost:8000/v1"
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
                />
              </div>
            )}

            <div>
              <label className="text-[10px] text-slate-400">
                API Key <span className="opacity-60">(Optional — uses provider's saved key if empty)</span>
              </label>
              <input
                type="password"
                value={specialistSettings.roles?.analyst?.apiKey || ''}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  roles: {
                    ...specialistSettings.roles,
                    analyst: {
                      providerId: specialistSettings.roles?.analyst?.providerId || 'nim-cloud',
                      modelId: specialistSettings.roles?.analyst?.modelId || '',
                      apiKey: e.target.value,
                      baseUrl: specialistSettings.roles?.analyst?.baseUrl,
                    },
                  },
                })}
                placeholder="Leave blank to use saved key"
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">Specialist Tier Ceiling</label>
            <select
              value={specialistSettings.tierCeiling}
              onChange={(e) => setSpecialistSettings({
                ...specialistSettings,
                tierCeiling: e.target.value as 'T0' | 'T1' | 'T2' | 'T3'
              })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 text-xs font-mono focus:outline-none focus:border-brand-500"
            >
              <option value="T0">T0: Read-Only (DOM, CSS, Console, Network)</option>
              <option value="T1">T1: Sensitive Reads (Storage, Redacted Bodies)</option>
              <option value="T2">T2: Runtime Writes + HITL Diff (HTML/CSS)</option>
              <option value="T3">T3: Code Execution + HITL (Runtime.eval)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <label className="text-[10px] text-slate-400">Max Steps / Job</label>
              <input
                type="number"
                min="1"
                max="20"
                value={specialistSettings.maxSteps}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  maxSteps: Math.max(1, Math.min(20, Number(e.target.value) || 8))
                })}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono text-xs"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400">Task Job Cap</label>
              <input
                type="number"
                min="1"
                max="10"
                value={specialistSettings.perTaskJobCap}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  perTaskJobCap: Math.max(1, Math.min(10, Number(e.target.value) || 4))
                })}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono text-xs"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={specialistSettings.allowCrossProvider}
                onChange={(e) => setSpecialistSettings({
                  ...specialistSettings,
                  allowCrossProvider: e.target.checked
                })}
                className="mt-0.5 rounded bg-slate-800 border-slate-700 text-brand-500 focus:ring-brand-500"
              />
              <div>
                <span className="font-semibold text-xs text-slate-200">Allow Cross-Provider Specialist</span>
                <p className="text-[10px] text-amber-400/90 leading-tight mt-0.5">
                  Warning: Enabling this allows data from this session to be sent to a different provider API (e.g. NVIDIA to DeepSeek / OpenAI). Default is OFF.
                </p>
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Knowledge Graph & Memory */}
      <div className="space-y-3 p-3.5 nim-inset-group">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-purple-400" />
          <h3 className="font-semibold text-slate-200">Knowledge Graph & Memory</h3>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          NIM AGENT maintains an on-device knowledge graph for cross-turn context. All web-extracted nodes are quarantined as untrusted and unverified.
        </p>

        <div className="pt-1">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={enablePassiveExtraction}
              onChange={(e) => setEnablePassiveExtraction(e.target.checked)}
              className="mt-0.5 rounded bg-slate-800 border-slate-700 text-brand-500 focus:ring-brand-500"
            />
            <div>
              <span className="font-semibold text-xs text-slate-200">Enable Passive Entity Extraction</span>
              <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Automatically extracts entities from visited pages into your local graph. (Default: OFF for security).
              </p>
            </div>
          </label>
        </div>

        <div className="pt-2 flex items-center justify-between border-t border-slate-800/80">
          <div className="text-[11px] text-slate-400 font-mono">
            Graph: {graphStats.nodeCount} nodes, {graphStats.edgeCount} edges
          </div>
          <button
            type="button"
            onClick={() => { void handleClearGraph(); }}
            className="px-2.5 py-1 text-[11px] bg-red-950/40 hover:bg-red-900/60 border border-red-800/60 text-red-300 rounded-lg flex items-center gap-1.5 transition"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            {clearSuccess ? 'Graph Cleared!' : 'Clear Graph'}
          </button>
        </div>
      </div>

      {/* Sentinel Notification Sound Preset */}
      <div className="space-y-2.5 p-3.5 nim-inset-group">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-sky-400" />
            <h3 className="font-semibold text-slate-200">Sentinel Alert Sound</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              if (alertSoundPreset !== 'muted') {
                void playAlertChime(alertSoundPreset);
              }
            }}
            disabled={alertSoundPreset === 'muted'}
            className="px-2.5 py-1 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-40 border border-sky-500/30 text-sky-300 rounded-lg text-[11px] font-medium transition"
          >
            Test Chime
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs">
          {([
            { id: 'chime', label: 'Soft Chime' },
            { id: 'double', label: 'Double Ping' },
            { id: 'muted', label: 'Muted (Silent)' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAlertSoundPreset(opt.id)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition ${
                alertSoundPreset === opt.id
                  ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {noticeBanner && (
        <div className={`p-2.5 rounded-xl border text-xs ${noticeBanner.type === 'error' ? 'bg-rose-950/70 border-rose-700/70 text-rose-200' : 'bg-emerald-950/70 border-emerald-700/70 text-emerald-200'}`}>
          {noticeBanner.text}
        </div>
      )}

      {/* Sticky Floating Glass Save Button */}
      <div className="sticky bottom-0 pt-2 pb-1">
        <button
          type="submit"
          className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white font-semibold rounded-2xl flex items-center justify-center gap-1.5 shadow-dock border border-emerald-300/30 text-sm nim-pressable"
        >
          {saveSuccess ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {saveSuccess ? 'Settings Saved Successfully' : 'Save Configuration'}
        </button>
      </div>
    </form>
  );
};
