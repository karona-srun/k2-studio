"use client";

import { Clapperboard, Moon, Recycle, Route, Settings, Sparkles, Sun } from "lucide-react";
import { useApp } from "@/context/AppContext";

export default function Header() {
  const { isDark, toggleMode, setSettingsOpen, setGeminiRouterOpen, isTranscribing, isGeneratingAudio, openRenderModal, clearAll, videoFile, segments } = useApp();
  const isRouting = isTranscribing || isGeneratingAudio;

  return (
    <header className="studio-header editor-topbar bg-[var(--bg-panel)] border-b border-[var(--border-color)] z-10 shrink-0">
      <div className="editor-brand">
        <div className="editor-logo">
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
        <div className="editor-brand-copy">
          <div className="flex items-center gap-2 leading-tight">
            <h1>K2 Studio</h1>
            <strong className="pro-label" aria-label="Pro edition">
              <Sparkles size={11} strokeWidth={2.25} aria-hidden="true" />
              Pro <small>v0.1</small>
            </strong>
          </div>
          <span>AI dubbing studio</span>
        </div>
      </div>

      <div className="editor-project-status" title={videoFile?.name ?? "No media loaded"}>
        <span className={`editor-status-light ${videoFile ? "is-online" : ""}`} />
        <span className="editor-project-copy">
          <small>Current project</small>
          <strong>{videoFile?.name ?? "Untitled project"}</strong>
        </span>
        <span className="editor-project-count">{segments.length} captions</span>
      </div>

      <div className="editor-topbar-actions">
        <button
          onClick={openRenderModal}
          className="studio-button studio-button-primary"
        >
          <Clapperboard size={18} />
          <span>Export</span>
        </button>
        <button
          onClick={clearAll}
          className="studio-button studio-button-quiet editor-clear-button"
          title="Clear the current project"
        >
          <Recycle size={16} />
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
          onClick={() => setGeminiRouterOpen(true)}
          className={`studio-button gemini-router-trigger ${isRouting ? "is-live" : ""}`}
          title="Open Gemini request router"
        >
          <Route size={17} />
          <span>Router</span>
          {isRouting && <i aria-label="Processing request in progress" />}
        </button>
        <button
          onClick={() => setSettingsOpen(true)}
          className="studio-button settings-trigger editor-settings-button"
          title="Application Settings"
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </div>
    </header>
  );
}
