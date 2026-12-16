"use client";

import { useEffect, useState, type CSSProperties } from "react";
import {
  Settings,
  X,
  Plus,
  Trash2,
  Sparkles,
  Palette,
  FolderOpen,
  KeyRound,
  Check,
  RotateCcw,
  ShieldCheck,
  HardDrive,
  Moon,
  Sun,
  Monitor,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { GEMINI_MODELS } from "@/lib/voices";

type SettingsPage = "transcription" | "api-keys" | "appearance" | "files";

const ACCENT_COLORS = ["#10b981", "#8b5cf6", "#06b6d4", "#3b82f6", "#f59e0b", "#ec4899"];

export default function SettingsModal() {
  const {
    settingsOpen, setSettingsOpen, settings, setModel, setTempPath, setExportPath,
    addApiKey, removeApiKey, isDark, theme, themeMode, setThemeMode,
    updateThemeColor, resetTheme, glassBlur, setGlassBlur, reduceMotion, setReduceMotion,
  } = useApp();

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [tempPathInput, setTempPathInput] = useState(settings.tempPath);
  const [exportPathInput, setExportPathInput] = useState(settings.exportPath);
  const [activePage, setActivePage] = useState<SettingsPage>("transcription");

  useEffect(() => {
    if (settingsOpen) {
      setTempPathInput(settings.tempPath);
      setExportPathInput(settings.exportPath);
    }
  }, [settingsOpen, settings.tempPath, settings.exportPath]);

  if (!settingsOpen) return null;

  const commitApiKey = () => {
    const keys = [...new Set(apiKeyInput.split(/[\s,;]+/).map((key) => key.trim()).filter(Boolean))];
    const newKeys = keys.filter((key) => !settings.apiKeys.includes(key));
    if (newKeys.length > 0) {
      newKeys.forEach(addApiKey);
      setApiKeyInput("");
    }
  };

  const menuItems = [
    { id: "transcription" as const, label: "Transcription", description: "AI model", icon: Sparkles },
    { id: "api-keys" as const, label: "API keys", description: `${settings.apiKeys.length} added`, icon: KeyRound },
    { id: "appearance" as const, label: "Appearance", description: isDark ? "Dark theme" : "Light theme", icon: Palette },
    { id: "files" as const, label: "Files", description: "Storage paths", icon: FolderOpen },
  ];

  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center z-50 modal-bg-enter">
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="studio-dialog settings-dialog bg-[var(--bg-panel)] border border-[var(--border-light)] flex flex-col overflow-hidden text-[var(--text-primary)] modal-enter">
        <div className="dialog-heading settings-dialog-heading shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="dialog-heading-icon settings-heading-icon"><Settings size={17} /></span>
            <div>
              <h2 id="settings-title" className="text-sm font-semibold tracking-tight text-[var(--text-bright)]">Settings</h2>
              <p className="text-[10px] text-[var(--text-muted)] mt-0.5">Manage your studio preferences</p>
            </div>
          </div>
          <button onClick={() => setSettingsOpen(false)} className="studio-icon-button shrink-0" aria-label="Close settings"><X size={16} /></button>
        </div>

        <div className="settings-shell min-h-0">
          <nav className="settings-menu custom-scrollbar" aria-label="Settings sections" role="tablist">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const selected = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="settings-detail"
                  className="settings-menu-item"
                  data-active={selected}
                  onClick={() => setActivePage(item.id)}
                >
                  <span className="settings-menu-icon"><Icon size={15} /></span>
                  <span className="settings-menu-copy">
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                </button>
              );
            })}
          </nav>

          <div id="settings-detail" className="settings-detail overflow-y-auto custom-scrollbar" role="tabpanel">
            {activePage === "transcription" && (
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
                  <p className="settings-help">This model handles transcription and translation. Automatic aliases follow Google&apos;s latest compatible release.</p>
                </div>
              </section>
            )}

            {activePage === "api-keys" && (
              <section className="settings-section">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><KeyRound /></span>
                  <div>
                    <h3 className="settings-section-title">Gemini API keys</h3>
                    <p className="settings-section-copy">Add more than one key for automatic failover.</p>
                  </div>
                </div>

                <div className="settings-field">
                  <label htmlFor="api-key" className="settings-label">Add API keys</label>
                  <div className="settings-api-entry">
                    <div className="settings-input-with-icon">
                      <ShieldCheck size={15} />
                      <input
                        id="api-key"
                        type="password"
                        autoComplete="off"
                        value={apiKeyInput}
                        onChange={(event) => setApiKeyInput(event.target.value)}
                        onPaste={(event) => {
                          const pastedKeys = event.clipboardData.getData("text").split(/[\s,;]+/).filter(Boolean);
                          if (pastedKeys.length <= 1) return;
                          event.preventDefault();
                          setApiKeyInput((current) => [current, ...pastedKeys].filter(Boolean).join(", "));
                        }}
                        onKeyDown={(event) => event.key === "Enter" && commitApiKey()}
                        placeholder="Paste one or more keys, separated by commas"
                        className="studio-input font-mono"
                      />
                    </div>
                    <button onClick={commitApiKey} disabled={!apiKeyInput.trim()} className="studio-button studio-button-primary disabled:opacity-50" aria-label="Add API keys"><Plus size={16} /><span>Add keys</span></button>
                  </div>
                  <p className="settings-help">Add one key, or paste several separated by commas, spaces, or new lines.</p>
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
            )}

            {activePage === "appearance" && (
              <section className="settings-section appearance-settings">
                <div className="settings-section-heading">
                  <span className="settings-section-icon"><Palette /></span>
                  <div>
                    <h3 className="settings-section-title">Theme &amp; appearance</h3>
                    <p className="settings-section-copy">Changes preview instantly across the editor.</p>
                  </div>
                </div>

                <div className="appearance-mode-grid" aria-label="Color theme">
                  {([
                    { id: "dark", label: "Dark", icon: Moon },
                    { id: "light", label: "Light", icon: Sun },
                    { id: "system", label: "System", icon: Monitor },
                  ] as const).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className="appearance-mode-card"
                      data-active={themeMode === id}
                      aria-pressed={themeMode === id}
                      onClick={() => setThemeMode(id)}
                    >
                      <span className={`appearance-mode-preview appearance-mode-${id}`}><Icon size={14} /></span>
                      <strong>{label}</strong>
                    </button>
                  ))}
                </div>

                <div className="appearance-block">
                  <div className="appearance-block-heading">
                    <label>Accent color</label>
                    <button type="button" onClick={resetTheme} className="settings-reset-button"><RotateCcw size={11} /> Reset</button>
                  </div>
                  <div className="appearance-accents" aria-label="Accent color">
                    {ACCENT_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className="appearance-accent"
                        data-active={theme.accentPrimary.toLowerCase() === color}
                        style={{ backgroundColor: color }}
                        onClick={() => updateThemeColor("accentPrimary", color)}
                        aria-label={`Use accent color ${color}`}
                        aria-pressed={theme.accentPrimary.toLowerCase() === color}
                      ><Check size={13} /></button>
                    ))}
                  </div>
                </div>

                <div className="appearance-blur-control">
                  <div>
                    <label htmlFor="glass-blur">Glass blur intensity</label>
                    <span>Live backdrop preview</span>
                  </div>
                  <input
                    id="glass-blur"
                    type="range"
                    min="0"
                    max="24"
                    value={glassBlur}
                    onChange={(event) => setGlassBlur(Number(event.target.value))}
                    style={{ "--range-progress": `${(glassBlur / 24) * 100}%` } as CSSProperties}
                  />
                  <output htmlFor="glass-blur">{glassBlur}px</output>
                </div>

                <div className="appearance-glass-preview">
                  <div style={{ backdropFilter: `blur(${glassBlur}px)` }}>
                    <span>Glassmorphism preview</span>
                    <strong>K2 Creative Workspace</strong>
                  </div>
                </div>

                <div className="appearance-motion-row">
                  <div><strong>Reduce motion</strong><span>Disable interface transitions and animated effects.</span></div>
                  <button type="button" role="switch" aria-checked={reduceMotion} className="appearance-switch" data-active={reduceMotion} onClick={() => setReduceMotion(!reduceMotion)}><span /></button>
                </div>
              </section>
            )}

            {activePage === "files" && (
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
            )}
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
