"use client";

import { useRef, useState, type CSSProperties } from "react";
import { Captions, LayoutPanelLeft, RotateCcw } from "lucide-react";
import { AppProvider, useApp } from "@/context/AppContext";
import Header from "@/components/Header";
import VideoPreview from "@/components/VideoPreview";
import WorkspaceTools from "@/components/WorkspaceTools";
import SubtitleTable from "@/components/SubtitleTable";
import Timeline from "@/components/Timeline";
import RenderModal from "@/components/RenderModal";
import SettingsModal from "@/components/SettingsModal";
import GeminiRouterModal from "@/components/GeminiRouterModal";
import ToastContainer from "@/components/ToastContainer";

function DubberApp() {
  const { theme, isDark, glassBlur, reduceMotion } = useApp();

  const [captionsVisible, setCaptionsVisible] = useState(true);
  const [timelineHeight, setTimelineHeight] = useState(32);
  const [monitorWidth, setMonitorWidth] = useState(42);
  const monitorSplit = useRef<HTMLDivElement>(null);
  const monitorResize = useRef(false);
  const resizeStart = useRef<{ y: number; height: number } | null>(null);

  const themeVars = {
    "--monitor-share": monitorWidth,
    "--caption-share": 100 - monitorWidth,
    "--timeline-height": `${timelineHeight}vh`,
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
      <nav className="workspace-bar" aria-label="Workspace layout">
        <span className="workspace-label"><LayoutPanelLeft size={14} /> Editing workspace</span>
        <div>
          <button aria-pressed={captionsVisible} onClick={() => setCaptionsVisible((visible) => !visible)}>
            <Captions size={14} /> Captions
          </button>
          <button onClick={() => { setCaptionsVisible(true); setTimelineHeight(32); setMonitorWidth(42); }} title="Restore default panel layout">
            <RotateCcw size={13} /> Reset layout
          </button>
        </div>
      </nav>
      <main className="studio-main flex flex-1 flex-col overflow-hidden min-h-0">
        <div className="studio-workspace flex flex-1 min-h-0">
          <aside className="media-sidebar studio-panel flex flex-col z-0 overflow-y-auto custom-scrollbar" aria-label="Media and subtitle tools">
            <WorkspaceTools />
          </aside>
          <div ref={monitorSplit} className="monitor-inspector">
          <section id="program-monitor" className="preview-panel studio-panel min-w-0 overflow-hidden" aria-label="Video preview">
            <VideoPreview />
          </section>
          {captionsVisible && (
            <div
              className="monitor-resizer"
              role="separator"
              tabIndex={0}
              aria-label="Resize Program monitor"
              aria-controls="program-monitor"
              aria-orientation="vertical"
              aria-valuemin={25}
              aria-valuemax={75}
              aria-valuenow={Math.round(monitorWidth)}
              title="Drag to resize Program monitor · double-click to reset"
              onDoubleClick={() => setMonitorWidth(42)}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                monitorResize.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (!monitorResize.current || !monitorSplit.current) return;
                const bounds = monitorSplit.current.getBoundingClientRect();
                setMonitorWidth(Math.max(25, Math.min(75, (event.clientX - bounds.left) / bounds.width * 100)));
              }}
              onPointerUp={() => { monitorResize.current = false; }}
              onPointerCancel={() => { monitorResize.current = false; }}
              onLostPointerCapture={() => { monitorResize.current = false; }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                setMonitorWidth((width) => Math.max(25, Math.min(75, width + (event.key === "ArrowRight" ? 2 : -2))));
              }}
            ><span /></div>
          )}
          <div className="editor-column flex flex-col min-w-0 min-h-0" hidden={!captionsVisible}>
            <SubtitleTable />
          </div>
          </div>
        </div>
        <div
          className="workspace-resizer"
          role="separator"
          tabIndex={0}
          aria-label="Resize timeline"
          aria-orientation="horizontal"
          aria-valuemin={22}
          aria-valuemax={52}
          aria-valuenow={timelineHeight}
          onPointerDown={(event) => {
            resizeStart.current = { y: event.clientY, height: timelineHeight };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!resizeStart.current) return;
            setTimelineHeight(Math.min(52, Math.max(22, resizeStart.current.height + (resizeStart.current.y - event.clientY) / window.innerHeight * 100)));
          }}
          onPointerUp={() => { resizeStart.current = null; }}
          onLostPointerCapture={() => { resizeStart.current = null; }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            setTimelineHeight((height) => Math.min(52, Math.max(22, height + (event.key === "ArrowUp" ? 2 : -2))));
          }}
        ><span /></div>
        <Timeline />
      </main>
      <RenderModal />
      <SettingsModal />
      <GeminiRouterModal />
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
