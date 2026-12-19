import React, { useRef } from 'react';
import { Download, Upload } from 'lucide-react';
import {
  CHAT_MODEL_OPTIONS,
  type AppSettings,
  type LearnerStore,
} from '../../shared/types';

interface SettingsViewProps {
  store: LearnerStore;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onImportStore: (incoming: LearnerStore) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  store,
  onUpdateSettings,
  onImportStore,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const s = store.settings;

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LearnerStore;
      await onImportStore(parsed);
      onNotify('Backup imported successfully.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse backup JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 md:px-10 pt-16 pb-8 lg:py-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="space-y-1 pb-5 border-b border-slate-200 dark:border-slate-800">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            LLM State & Settings
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Configure the read-only LLM arm, Decision 2 retrieval defaults, appearance, and full backup.
          </p>
        </div>

        {/* LLM State (Immutable Provider Arm) */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pillar 1 — LLM State (Read-Only)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {CHAT_MODEL_OPTIONS.map((opt) => {
              const active = s.selected_model === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ selected_model: opt.id })}
                  className={`text-left p-4 rounded-xl border transition-colors space-y-1 ${
                    active
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                      {opt.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {opt.providerLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{opt.subtitle}</p>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Decision Arm (<span className="font-mono">gemini-decision-2</span>) automatically chooses retrieval mode, capacity, thinking depth, response style, stance, and rigor per turn — guided by your preferences in <span className="font-medium text-slate-700 dark:text-slate-300">My State</span>. DeepSeek V4.1 Flash 1214 uses <span className="font-mono">FARSIROUTER_API_KEY</span> from <span className="font-medium text-slate-700 dark:text-slate-300">Settings &gt; Secrets</span>.
          </p>
        </section>

        {/* Appearance */}
        <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Display</h2>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="text-xs text-slate-700 dark:text-slate-300">Theme</span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Adaptive (matches system)
            </span>
          </div>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
            <span>Hide Thinking &amp; Trace Box in Chat</span>
            <input
              type="checkbox"
              checked={s.hide_thoughts}
              onChange={(e) => onUpdateSettings({ hide_thoughts: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
            <span>Hide User Messages Visually</span>
            <input
              type="checkbox"
              checked={s.hide_user_messages}
              onChange={(e) => onUpdateSettings({ hide_user_messages: e.target.checked })}
            />
          </label>
        </section>

        {/* Backup */}
        <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Backup & Portability</h2>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/export"
              download="mnemos-atelier-backup.json"
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Backup</span>
            </a>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON Backup</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
