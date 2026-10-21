"use client";

import { useEffect, useState } from "react";
import {
  Settings,
  X,
  Plus,
  Trash2,
  Link2,
  Facebook,
  Youtube,
  Sparkles,
  Palette,
  FolderOpen,
  KeyRound,
  Check,
  RotateCcw,
  ShieldCheck,
  HardDrive,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { GEMINI_MODELS } from "@/lib/voices";
import type { ThemeColors } from "@/lib/types";

const COLOR_FIELDS: { key: keyof ThemeColors; label: string }[] = [
  { key: "bgBase", label: "Background" },
  { key: "bgPanel", label: "Panels" },
  { key: "accentPrimary", label: "Accent" },
  { key: "textPrimary", label: "Text" },
];

export default function SettingsModal() {
  const {
    settingsOpen, setSettingsOpen, settings, setModel, setTempPath, setExportPath,
    addApiKey, removeApiKey, isDark, theme, updateThemeColor, resetTheme,
  } = useApp();

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [tempPathInput, setTempPathInput] = useState(settings.tempPath);
  const [exportPathInput, setExportPathInput] = useState(settings.exportPath);

  useEffect(() => {
    if (settingsOpen) {
      setTempPathInput(settings.tempPath);
      setExportPathInput(settings.exportPath);
    }
  }, [settingsOpen, settings.tempPath, settings.exportPath]);

  if (!settingsOpen) return null;

  const commitApiKey = () => {
    const key = apiKeyInput.trim();
    if (key && !settings.apiKeys.includes(key)) {
      addApiKey(key);
      setApiKeyInput("");
    }
  };

  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center z-50 modal-bg-enter">
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="studio-dialog settings-dialog bg-[var(--bg-panel)] border border-[var(--border-light)] flex flex-col overflow-hidden text-[var(--text-primary)] modal-enter">
        <div className="dialog-heading shrink-0">
          <div className="flex items-center gap-3">
            <span className="dialog-heading-icon"><Settings size={20} /></span>
            <div>
              <p className="section-eyebrow mb-1">Studio settings</p>
              <h2 id="settings-title" className="text-lg font-semibold tracking-tight text-[var(--text-bright)]">Make the studio yours</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">Set up transcription, personalize the interface, and choose where files are saved.</p>
            </div>
          </div>
          <button onClick={() => setSettingsOpen(false)} className="studio-icon-button shrink-0" aria-label="Close settings"><X size={18} /></button>
        </div>

        <div className="settings-body overflow-y-auto custom-scrollbar min-h-0">
          <div className="settings-layout">
            <div className="settings-column">
              <section className="settings-section settings-section-accent">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><Sparkles /></span>
                  <div>
                    <h3 className="settings-section-title">Transcription engine</h3>
                    <p className="settings-section-copy">Choose the Gemini model that turns your video into Khmer subtitles.</p>
                  </div>
                  <span className="studio-badge ml-auto">AI</span>
                </div>
                <div className="settings-field">
                  <label htmlFor="ai-model" className="settings-label">Gemini model</label>
                  <select id="ai-model" value={settings.model} onChange={(event) => setModel(event.target.value)} className="studio-input">
                    {GEMINI_MODELS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  <p className="settings-help">This model handles transcription and translation.</p>
                </div>
              </section>

              <section className="settings-section settings-section-grow">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><KeyRound /></span>
                  <div>
                    <h3 className="settings-section-title">Gemini API keys</h3>
                    <p className="settings-section-copy">Add more than one key for automatic failover.</p>
                  </div>
                  <span className="studio-badge ml-auto">{settings.apiKeys.length} added</span>
                </div>

                <div className="settings-field">
                  <label htmlFor="api-key" className="settings-label">Add an API key</label>
                  <div className="settings-api-entry">
                    <div className="settings-input-with-icon">
                      <ShieldCheck size={15} />
                      <input id="api-key" type="password" autoComplete="off" value={apiKeyInput} onChange={(event) => setApiKeyInput(event.target.value)} onKeyDown={(event) => event.key === "Enter" && commitApiKey()} placeholder="Paste your Gemini API key" className="studio-input font-mono" />
                    </div>
                    <button onClick={commitApiKey} disabled={!apiKeyInput.trim()} className="studio-button studio-button-primary disabled:opacity-50" aria-label="Add API key"><Plus size={16} /><span>Add key</span></button>
                  </div>
                </div>

                <div className="settings-key-list custom-scrollbar">
                  {settings.apiKeys.length === 0 ? (
                    <div className="settings-empty-state">
                      <KeyRound size={18} />
                      <div><p>No keys added yet</p><span>Add a Gemini key to enable transcription. Keys stay on this device.</span></div>
                    </div>
                  ) : settings.apiKeys.map((key, index) => (
                    <div key={key} className="settings-key-row">
                      <span className="settings-key-index">{index + 1}</span>
                      <div className="min-w-0 flex-1"><p className="text-[11px] font-medium text-[var(--text-primary)]">Gemini key {index + 1}</p><span className="text-[10px] font-mono text-[var(--text-muted)] truncate block">{key.substring(0, 6)}••••••{key.substring(key.length - 4)}</span></div>
                      <span className="settings-key-status"><span /> Active</span>
                      <button onClick={() => removeApiKey(key)} className="settings-remove-button" aria-label={`Remove API key ${index + 1}`}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
                <p className="settings-help flex items-center gap-1.5"><ShieldCheck size={12} /> When a key reaches its limit, the next one is used automatically.</p>
              </section>
            </div>

            <div className="settings-column">
              <section className="settings-section">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><Palette /></span>
                  <div>
                    <h3 className="settings-section-title">Appearance</h3>
                    <p className="settings-section-copy">Tune the colors for your {isDark ? "dark" : "light"} workspace.</p>
                  </div>
                  <span className="studio-badge ml-auto">{isDark ? "Dark" : "Light"}</span>
                </div>
                <div className="settings-theme-preview" style={{ background: theme.bgBase }}>
                  <span style={{ background: theme.bgPanel }} />
                  <span style={{ background: theme.accentPrimary }} />
                  <span style={{ background: theme.textPrimary }} />
                  <p>Live theme preview</p>
                </div>
                <div className="settings-color-grid">
                  {COLOR_FIELDS.map((field) => (
                    <label key={field.key} className="color-swatch">
                      <input type="color" value={theme[field.key]} onChange={(event) => updateThemeColor(field.key, event.target.value)} aria-label={`${field.label} color`} />
                      <span className="flex flex-col gap-0.5 min-w-0"><span className="text-[11px] text-[var(--text-secondary)]">{field.label}</span><span className="text-[10px] font-mono uppercase text-[var(--text-muted)]">{theme[field.key]}</span></span>
                    </label>
                  ))}
                </div>
                <button onClick={resetTheme} className="settings-reset-button"><RotateCcw size={12} /> Restore default colors</button>
              </section>

              <section className="settings-section">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><FolderOpen /></span>
                  <div>
                    <h3 className="settings-section-title">Files & exports</h3>
                    <p className="settings-section-copy">Control where generated media is stored.</p>
                  </div>
                </div>
                <div className="settings-path-group">
                  <div className="settings-path-heading"><HardDrive size={14} /><label htmlFor="temp-path">Generated audio</label></div>
                  <input id="temp-path" type="text" value={tempPathInput} onChange={(event) => setTempPathInput(event.target.value)} onBlur={() => setTempPath(tempPathInput)} placeholder="Automatic · system temporary folder" className="studio-input" />
                  <p className="settings-help">Temporary voice clips are stored here.</p>
                </div>
                <div className="settings-path-divider" />
                <div className="settings-path-group">
                  <div className="settings-path-heading"><FolderOpen size={14} /><label htmlFor="export-path">Exported videos</label></div>
                  <input id="export-path" type="text" value={exportPathInput} onChange={(event) => setExportPathInput(event.target.value)} onBlur={() => setExportPath(exportPathInput)} placeholder="Automatic · Downloads/AIDubber" className="studio-input" />
                  <p className="settings-help">Leave blank to use your system&apos;s default folder.</p>
                </div>
              </section>
            </div>
          </div>
        </div>

        <div className="dialog-footer shrink-0">
          <span className="settings-save-note"><span><Check size={12} /></span> Every change saves automatically</span>
          <button onClick={() => setSettingsOpen(false)} className="studio-button studio-button-primary px-6">Done</button>
        </div>
      </div>
    </div>
  );
}
