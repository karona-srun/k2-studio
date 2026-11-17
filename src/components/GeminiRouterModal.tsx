"use client";

import { Activity, Headphones, KeyRound, Route, Sparkles, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { VOICE_CONCURRENCY } from "../../electron/processing-limits";

export default function GeminiRouterModal() {
  const {
    geminiRouterOpen,
    setGeminiRouterOpen,
    settings,
    isTranscribing,
    transcriptionProgress,
    transcriptionStatus,
    activeGeminiRoutes,
    isGeneratingAudio,
    audioGenerationProgress,
  } = useApp();

  if (!geminiRouterOpen) return null;

  const isVoiceRouting = !isTranscribing && isGeneratingAudio;
  const isRouting = isTranscribing || isVoiceRouting;
  const activeProgress = isVoiceRouting ? audioGenerationProgress : transcriptionProgress;
  const voiceWorkerCount = Math.min(VOICE_CONCURRENCY, Math.max(1, audioGenerationProgress.total));
  const routeCount = isVoiceRouting ? voiceWorkerCount : settings.apiKeys.length;
  const activeGeminiRouteCounts = Object.values(activeGeminiRoutes).reduce<Record<number, number>>((counts, keyIndex) => {
    counts[keyIndex] = (counts[keyIndex] ?? 0) + 1;
    return counts;
  }, {});
  const activeRouteTotal = isVoiceRouting ? voiceWorkerCount : Object.keys(activeGeminiRoutes).length;
  const routeItems = isVoiceRouting
    ? Array.from({ length: voiceWorkerCount }, (_, index) => ({ id: `voice-${index}`, index, label: `Worker ${index + 1}`, detail: "Generating", active: true }))
    : settings.apiKeys.map((key, index) => {
        const activeCalls = activeGeminiRouteCounts[index] ?? 0;
        return { id: key, index, label: `Key ${index + 1}`, detail: activeCalls > 0 ? `${activeCalls} call${activeCalls === 1 ? "" : "s"}` : "Ready", active: activeCalls > 0 };
      });

  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center z-50 modal-bg-enter">
      <div role="dialog" aria-modal="true" aria-labelledby="gemini-router-title" className="studio-dialog gemini-router-dialog bg-[var(--bg-panel)] border border-[var(--border-light)] flex flex-col overflow-hidden text-[var(--text-primary)] modal-enter">
        <div className="dialog-heading settings-dialog-heading gemini-router-dialog-heading shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="dialog-heading-icon settings-heading-icon gemini-router-heading-icon"><Route size={17} /></span>
            <div>
              <span className="gemini-router-eyebrow">AI processing infrastructure</span>
              <h2 id="gemini-router-title" className="text-sm font-semibold tracking-tight text-[var(--text-bright)]">Gemini Router</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`router-state-badge ${isRouting ? "is-live" : ""}`}><span />{isRouting ? "Live" : "Idle"}</span>
            <button onClick={() => setGeminiRouterOpen(false)} className="studio-icon-button shrink-0" aria-label="Close Gemini Router"><X size={16} /></button>
          </div>
        </div>

        <div className="gemini-router-body custom-scrollbar">
          <div className={`router-activity ${isRouting ? "is-live" : ""}`}>
            <span className="router-activity-icon">{isVoiceRouting ? <Headphones size={15} /> : <Activity size={15} />}</span>
            <div>
              <small>{isVoiceRouting ? "Voice worker queue in progress" : isTranscribing ? "Gemini transcription in progress" : "Latest router status"}</small>
              <p>{isVoiceRouting ? `Generating voice clip ${Math.min(activeProgress.completed + 1, activeProgress.total)} of ${activeProgress.total}.` : transcriptionStatus || "Waiting for a transcription or voice request."}</p>
            </div>
            {activeProgress.total > 0 && <strong>{activeProgress.completed}/{activeProgress.total}</strong>}
          </div>

          <div className="router-summary-grid">
            <div><small>Destination</small><strong>{isVoiceRouting ? "Edge TTS" : settings.model}</strong></div>
            <div><small>Active calls</small><strong>{activeRouteTotal} / {routeCount} {isVoiceRouting ? "workers" : "keys"}</strong></div>
            <div><small>Routing policy</small><strong>{isVoiceRouting ? "Bounded queue" : "Rotate + failover"}</strong></div>
          </div>

          <section className="router-map-card">
            <div className="router-map-heading">
              <div><span>Route map</span><small>Request lifecycle</small></div>
              <span className="router-map-health"><i /> Operational</span>
            </div>
            <div className={`router-graph ${isRouting ? "is-live" : ""}`} aria-label="AI processing route graph">
            <div className="router-graph-node router-graph-request">
              <span>{isVoiceRouting ? <Headphones size={14} /> : <Activity size={14} />}</span>
              <div><small>Input</small><strong>{isVoiceRouting ? "Subtitle segments" : "Episode audio"}</strong></div>
            </div>
            <div className="router-graph-edge"><span /></div>
            <div className="router-graph-node router-graph-hub">
              <span><Route size={15} /></span>
              <div><small>Router</small><strong>{isVoiceRouting ? "Parallel voice queue" : "Gemini key rotation"}</strong></div>
              <em>{activeRouteTotal}/{routeCount} active</em>
            </div>
            <div className="router-graph-edge router-graph-branch"><span /></div>
            <div className="router-graph-pool">
              {routeItems.length === 0 ? (
                <div className="router-graph-empty"><KeyRound size={14} /><span>No API keys configured</span></div>
              ) : routeItems.map((route) => (
                  <div key={route.id} className={`router-graph-key ${route.active ? "is-active" : ""}`} title={isVoiceRouting ? route.label : `Gemini ${route.label}`}>
                    <span>{route.index + 1}</span>
                    <div><strong>{route.label}</strong><small>{route.detail}</small></div>
                  </div>
              ))}
            </div>
            <div className="router-graph-edge router-graph-merge"><span /></div>
            <div className="router-graph-node router-graph-model">
              <span><Sparkles size={14} /></span>
              <div><small>Destination</small><strong>{isVoiceRouting ? "Edge TTS voice output" : settings.model}</strong></div>
            </div>
            </div>
            <div className="router-map-footer">
              <span><i className="is-ready" /> Ready</span>
              <span><i className="is-routing" /> Active route</span>
              <p>{isVoiceRouting ? "Voice clips run through a bounded parallel worker queue." : "Rate limits and temporary failures switch to the next key."}</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
