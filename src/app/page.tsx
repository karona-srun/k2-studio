"use client";

import type { CSSProperties } from "react";
import { AppProvider, useApp } from "@/context/AppContext";
import Header from "@/components/Header";
import VideoPreview from "@/components/VideoPreview";
import WorkspaceTools from "@/components/WorkspaceTools";
import SubtitleTable from "@/components/SubtitleTable";
import Timeline from "@/components/Timeline";
import RenderModal from "@/components/RenderModal";
import SettingsModal from "@/components/SettingsModal";
import ToastContainer from "@/components/ToastContainer";

function DubberApp() {
  const { theme, isDark, glassBlur, reduceMotion } = useApp();

  const themeVars = {
    "--bg-base": theme.bgBase,
    "--bg-panel": theme.bgPanel,
    "--accent-primary": theme.accentPrimary,
    "--text-primary": theme.textPrimary,
    "--glass-blur": `${glassBlur}px`,
  } as CSSProperties;

  return (
    <div
      className="app-shell flex flex-col h-screen font-sans overflow-hidden transition-colors duration-200"
      data-theme={isDark ? "dark" : "light"}
      data-reduce-motion={reduceMotion}
      style={{ ...themeVars, backgroundColor: "var(--bg-base)", color: "var(--text-primary)" }}
    >
      <Header />
      <main className="studio-main flex flex-1 flex-col overflow-hidden min-h-0">
        <div className="studio-workspace flex flex-1 min-h-0">
          <aside className="media-sidebar studio-panel flex flex-col z-0 overflow-y-auto custom-scrollbar" aria-label="Media and subtitle tools">
            <WorkspaceTools />
          </aside>
          <section className="preview-panel studio-panel min-w-0 overflow-hidden" aria-label="Video preview">
            <VideoPreview />
          </section>
          <div className="editor-column flex-1 flex flex-col min-w-0 min-h-0">
            <SubtitleTable />
          </div>
        </div>
        <Timeline />
      </main>
      <RenderModal />
      <SettingsModal />
      <ToastContainer />
    </div>
  );
}

export default function Page() {
  return (
    <AppProvider>
      <DubberApp />
    </AppProvider>
  );
}
