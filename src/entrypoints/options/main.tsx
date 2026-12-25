import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { FirstRunDisclosure } from './FirstRunDisclosure';
import { SettingsPanel } from '../sidepanel/components/SettingsPanel';
import '../../style.css';

function MicPermissionPrompt() {
  const [status, setStatus] = useState<'idle' | 'requesting' | 'granted' | 'blocked' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    const checkExisting = async () => {
      try {
        if (!navigator.permissions?.query) return;
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (cancelled) return;
        if (perm.state === 'granted') {
          setStatus('granted');
          await chrome.storage.local.set({ micPermissionGranted: true, micPermissionGrantedAt: Date.now() });
        } else if (perm.state === 'denied') {
          setStatus('blocked');
        }
      } catch {
        // ignore unsupported permissions query
      }
    };
    void checkExisting();
    return () => { cancelled = true; };
  }, []);

  const requestMic = async () => {
    setStatus('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setStatus('granted');
      await chrome.storage.local.set({ micPermissionGranted: true, micPermissionGrantedAt: Date.now() });
      setTimeout(() => {
        window.close();
      }, 1500);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        try {
          const perm = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
          if (perm?.state === 'denied') {
            setStatus('blocked');
            setErrorMsg('Permission is blocked in browser site settings.');
            return;
          }
        } catch {
          // fall through to generic error
        }
      }
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="w-full max-w-md bg-slate-900 border border-brand-500/50 rounded-2xl p-6 shadow-2xl text-center space-y-4">
      <div className="w-14 h-14 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center mx-auto text-2xl">
        🎙️
      </div>
      <div>
        <h2 className="text-base font-bold text-slate-100">Microphone Access for NIM Agent</h2>
        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
          To use hands-free speech-to-text dictation in the Side Panel, Chrome and Brave require you to grant microphone permission in a regular tab. When prompted, choose <strong>“Allow while visiting the site”</strong> (not “Allow this time”) so it stays saved.
        </p>
      </div>

      {status === 'granted' ? (
        <div className="p-3 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-emerald-300 text-xs space-y-2">
          <div>✅ <strong>Microphone access is already allowed!</strong> Return to the NIM Side Panel and click the mic button.</div>
          <div className="text-[11px] text-emerald-400/80">
            If the Side Panel still asks, check your browser&apos;s site settings for this extension and make sure microphone is set to <strong>Allow</strong> (not “Ask” or “Allow this time”).
          </div>
        </div>
      ) : status === 'blocked' ? (
        <div className="p-3 bg-rose-950/40 border border-rose-800 rounded-xl text-rose-300 text-xs text-left space-y-1.5">
          <div><strong>Microphone is currently blocked for this extension.</strong></div>
          <p className="text-[11px] text-rose-300/90 leading-relaxed">
            Click the site info / tune icon in the address bar above (or open <code>chrome://settings/content/microphone</code> / <code>brave://settings/content/microphone</code>), set Microphone to <strong>Allow</strong>, then click Retry.
          </p>
          <button
            onClick={requestMic}
            className="mt-2 w-full py-2 bg-rose-600/30 hover:bg-rose-600/50 text-rose-100 font-medium rounded-lg text-xs border border-rose-500/40 transition"
          >
            Retry Permission Check
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <button
            onClick={requestMic}
            disabled={status === 'requesting'}
            className="w-full py-2.5 bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white font-medium rounded-xl text-xs shadow-lg transition"
          >
            {status === 'requesting' ? 'Requesting Permission...' : 'Allow Microphone Access'}
          </button>
          {status === 'error' && (
            <p className="text-[11px] text-rose-400 bg-rose-950/40 p-2.5 rounded border border-rose-800 text-left">
              Could not access microphone: {errorMsg}. Please ensure your microphone is plugged in and allowed in Chrome settings.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function OptionsPage() {
  const [acknowledged, setAcknowledged] = useState<boolean | null>(null);
  const isGrantMic = typeof window !== 'undefined' && window.location.search.includes('grantMic');

  useEffect(() => {
    void chrome.storage.local.get('disclosureAcknowledged').then((r) => {
      setAcknowledged(!!r['disclosureAcknowledged']);
    });
  }, []);

  const handleAcknowledge = async () => {
    await chrome.storage.local.set({ disclosureAcknowledged: true });
    setAcknowledged(true);
  };

  if (isGrantMic) {
    return (
      <div className="min-h-screen nim-canvas-bg text-slate-100 p-8 flex items-center justify-center">
        <MicPermissionPrompt />
      </div>
    );
  }

  if (acknowledged === null) return null;

  return (
    <div className="min-h-screen nim-canvas-bg text-slate-100 p-8 flex items-center justify-center">
      {!acknowledged ? (
        <FirstRunDisclosure onAcknowledge={handleAcknowledge} />
      ) : (
        <div className="w-full max-w-2xl nim-glass-elevated rounded-sheet p-6 space-y-4 nim-materialize">
          <div className="border-b border-white/[0.08] pb-3">
            <h1 className="text-lg font-semibold nim-title text-slate-50">NIM Agent Configuration</h1>
            <p className="text-xs text-slate-400">Configure your LLM provider, search APIs, and token limits.</p>
          </div>
          <SettingsPanel />
        </div>
      )}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OptionsPage />
  </React.StrictMode>,
);
