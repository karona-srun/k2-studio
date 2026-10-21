"use client";

import { Moon, Sun, Settings, Sparkles,Clapperboard, Trash2, EraserIcon, CalendarArrowDownIcon, ClipboardEdit, RefreshCcwIcon, RecycleIcon } from "lucide-react";
import { useApp } from "@/context/AppContext";

export default function Header() {
  const { isDark, toggleMode, setSettingsOpen, openRenderModal,clearAll  } = useApp();

  return (
    <header className="studio-header flex items-center justify-between bg-[var(--bg-panel)] border-b border-[var(--border-color)] z-10 shrink-0">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-[5px] overflow-hidden flex items-center justify-center bg-[var(--bg-base)] border border-[var(--border-light)] shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Dai Dubber logo"
            className="w-full h-full object-cover hover:scale-110 transition-transform duration-300"
            onError={(event) => {
              (event.target as HTMLImageElement).style.display = "none";
            }}
          />
        </div>
        <div className="flex flex-col justify-center">
          <div className="flex items-center gap-2 leading-tight">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-bright)]">K2 Tools</h1>
            <strong className="pro-label" aria-label="Pro edition">
              <Sparkles size={11} strokeWidth={2.25} aria-hidden="true" />
              Pro <small>v0.1</small>
            </strong>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
      <button
          onClick={openRenderModal}
          className="studio-button studio-button-primary"
        >
          <Clapperboard size={18} />
          <span>Export</span>
        </button>
        <button
          onClick={clearAll}
          className="studio-button studio-button-primary"
        >
          <RecycleIcon size={18} />
          <span>Clear All</span>
        </button>
        <button
          onClick={toggleMode}
          className="studio-icon-button"
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          title="Toggle Dark/Light Mode"
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          onClick={() => setSettingsOpen(true)}
          className="studio-button settings-trigger"
          title="Application Settings"
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </div>
    </header>
  );
}
