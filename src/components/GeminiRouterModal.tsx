"use client";

import {
  Activity,
  Captions,
  Check,
  Headphones,
  KeyRound,
  Radio,
  RefreshCw,
  Route,
  Sparkles,
  X,
} from "lucide-react";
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
    segments,
  } = useApp();

  if (!geminiRouterOpen) return null;

  const isVoiceRouting = !isTranscribing && isGeneratingAudio;
  const isRouting = isTranscribing || isVoiceRouting;
  const readyVoiceCount = segments.filter((segment) => segment.audioStatus === "ready").length;
  const hasTranscript = segments.length > 0;
  const transcriptionStepState = isTranscribing ? "active" : hasTranscript ? "complete" : "pending";
  const voiceStepState = isVoiceRouting
    ? "active"
    : hasTranscript && readyVoiceCount === segments.length
      ? "complete"
      : hasTranscript
        ? "ready"
        : "pending";
  const activeProgress = isVoiceRouting ? audioGenerationProgress : transcriptionProgress;
  const voiceWorkerCount = Math.min(VOICE_CONCURRENCY, Math.max(1, audioGenerationProgress.total));
  const routeCount = isVoiceRouting ? voiceWorkerCount : settings.apiKeys.length;
  const activeGeminiRouteCounts = Object.values(activeGeminiRoutes).reduce<Record<number, number>>((counts, keyIndex) => {
    counts[keyIndex] = (counts[keyIndex] ?? 0) + 1;
    return counts;
  }, {});
  const activeRouteTotal = isVoiceRouting ? voiceWorkerCount : Object.keys(activeGeminiRoutes).length;
  const routeItems = isVoiceRouting
    ? Array.from({ length: voiceWorkerCount }, (_, index) => ({
        id: `voice-${index}`,
        index,
        label: `Worker ${index + 1}`,
        detail: "Generating",
        active: true,
      }))
    : settings.apiKeys.map((key, index) => {
        const activeCalls = activeGeminiRouteCounts[index] ?? 0;
        return {
          id: key,
          index,
          label: `Key ${index + 1}`,
          detail: activeCalls > 0 ? `${activeCalls} call${activeCalls === 1 ? "" : "s"}` : "Ready",
          active: activeCalls > 0,
        };
      });

  const statusTitle = isVoiceRouting
    ? "Voice worker queue in progress"
    : isTranscribing
      ? "Gemini transcription in progress"
      : "Latest splitter status";
  const statusDetail = isVoiceRouting
    ? `Generating voice clip ${Math.min(activeProgress.completed + 1, activeProgress.total)} of ${activeProgress.total}.`
    : transcriptionStatus || "Awaiting incoming streams for load distribution and failover routing.";
  const destination = isVoiceRouting ? "Edge TTS" : settings.model;
  const primaryRouteCount = Math.ceil(routeItems.length / 2);
  const overflowRouteCount = Math.ceil((routeItems.length - primaryRouteCount) / 2);
  const routeGroups = [
    { id: "primary", label: "Primary pool", items: routeItems.slice(0, primaryRouteCount) },
    { id: "overflow", label: "Overflow", items: routeItems.slice(primaryRouteCount, primaryRouteCount + overflowRouteCount) },
    { id: "fallback", label: "Fallbacks", items: routeItems.slice(primaryRouteCount + overflowRouteCount) },
  ];

  return (
    <div className="dialog-backdrop gemini-router-backdrop fixed inset-0 flex items-center justify-center z-50 modal-bg-enter">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gemini-router-title"
        className="gemini-router-dialog flex flex-col overflow-hidden modal-enter"
      >
        <header className="gemini-router-dialog-heading shrink-0">
          <div className="gemini-router-brand">
            <span className="gemini-router-heading-icon"><Route size={28} /></span>
            <div>
              <span className="gemini-router-eyebrow">AI traffic routing infrastructure</span>
              <h2 id="gemini-router-title">Gemini Splitter</h2>
            </div>
          </div>
          <div className="gemini-router-actions">
            <span className={`router-signal ${isRouting ? "is-live" : ""}`} aria-hidden="true"><Radio size={24} /></span>
            <span className={`router-state-badge ${isRouting ? "is-live" : ""}`}><span />{isRouting ? "Live" : "Idle"}</span>
            <button onClick={() => setGeminiRouterOpen(false)} className="gemini-router-close" aria-label="Close Gemini Router"><X size={25} /></button>
          </div>
        </header>

        <div className="gemini-router-body custom-scrollbar">
          <div className={`router-process-flow ${isRouting ? "is-running" : ""}`} aria-label="Dubbing process">
            <div className={`router-process-step is-${transcriptionStepState}`}>
              <span className="router-process-number">
                {transcriptionStepState === "complete" ? <Check size={16} /> : <Captions size={16} />}
              </span>
              <div>
                <small>Step 1</small>
                <strong>Transcribe</strong>
                <p>{isTranscribing
                  ? `${transcriptionProgress.completed}/${transcriptionProgress.total} videos`
                  : hasTranscript
                    ? `${segments.length} subtitles ready`
                    : "Waiting for video"}</p>
              </div>
            </div>

            <div className={`router-process-bridge ${hasTranscript || isTranscribing ? "is-reached" : ""} ${isVoiceRouting ? "is-active" : ""}`} aria-hidden="true">
              <span />
            </div>

            <div className={`router-process-step is-${voiceStepState}`}>
              <span className="router-process-number">
                {voiceStepState === "complete" ? <Check size={16} /> : <Headphones size={16} />}
              </span>
              <div>
                <small>Step 2</small>
                <strong>Generate voice</strong>
                <p>{isVoiceRouting
                  ? `${audioGenerationProgress.completed}/${audioGenerationProgress.total} clips`
                  : voiceStepState === "complete"
                    ? `${readyVoiceCount} voices ready`
                    : hasTranscript
                      ? `${readyVoiceCount}/${segments.length} ready to generate`
                      : "Starts after transcription"}</p>
              </div>
            </div>
          </div>

          <div className={`router-activity ${isRouting ? "is-live" : ""}`}>
            <span className="router-activity-icon"><Radio size={27} /></span>
            <div>
              <small>{statusTitle}</small>
              <p>{statusDetail}</p>
            </div>
            {activeProgress.total > 0 && <strong>{activeProgress.completed}/{activeProgress.total}</strong>}
          </div>

          <div className="router-summary-grid">
            <div>
              <div><small>Destination</small><strong>{destination} <span>(Multi-split active)</span></strong></div>
              <i className="router-summary-orbit" aria-hidden="true" />
            </div>
            <div>
              <div><small>Split ratio</small><strong>Balanced <span>(Rotate / Failover)</span></strong></div>
              <i className="router-summary-ring" aria-hidden="true" />
            </div>
            <div>
              <div><small>Routing policy</small><strong>{isVoiceRouting ? "Bounded queue + fallback" : "Split-load + Health fallback"}</strong></div>
              <span className="router-summary-refresh" aria-hidden="true"><RefreshCw size={34} /></span>
            </div>
          </div>

          <section className="router-map-card">
            <div className="router-map-heading">
              <span>Route map</span>
              <span className="router-map-health"><i /> Operational</span>
            </div>

            <div className={`router-graph ${isRouting ? "is-live" : ""}`} aria-label="AI processing route graph">
              <div className="router-graph-node router-graph-request">
                <span>{isVoiceRouting ? <Headphones size={24} /> : <Activity size={24} />}</span>
                <div><small>Input</small><strong>{isVoiceRouting ? "Subtitle segments" : "Episode audio"}</strong></div>
              </div>

              <div className="router-input-stream" aria-hidden="true"><i /><i /><i /><i /><i /></div>

              <div className="router-hub-row">
                <span className="router-hub-decoration left" aria-hidden="true" />
                <div className="router-graph-node router-graph-hub">
                  <span><Route size={25} /></span>
                  <div><small>Splitter</small><strong>{isVoiceRouting ? "Parallel voice queue" : "Gemini Splitter & Load Balancer"}</strong></div>
                  <em>{activeRouteTotal}/{routeCount} Active Splits</em>
                </div>
                <span className="router-hub-decoration right" aria-hidden="true" />
              </div>

              {routeItems.length === 0 ? (
                <div className="router-graph-empty"><KeyRound size={18} /><span>No API keys configured</span></div>
              ) : (
                <div className="router-route-groups">
                  {routeGroups.map((group) => (
                    <section key={group.id} className={`router-route-group is-${group.id}`}>
                      <header>
                        <span><i />{group.label}</span>
                        <em>{group.items.length}</em>
                      </header>
                      <div className="router-route-group-list">
                        {group.items.length === 0 ? (
                          <span className="router-route-group-empty">Standby</span>
                        ) : group.items.map((route) => (
                          <div key={route.id} className={`router-graph-key ${route.active ? "is-active" : ""}`} title={isVoiceRouting ? route.label : `Gemini ${route.label}`}>
                            <span>{route.index + 1}</span>
                            <div><strong>{route.label}</strong><small>{route.detail}</small></div>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              <div className="router-destination-stage">
                <div className="router-output-lines" aria-hidden="true"><span /><span /></div>
                <div className="router-destinations">
                  <div className="router-graph-node router-graph-model is-primary">
                    <span><Sparkles size={23} /></span>
                    <div><small>Destination A</small><strong>{destination} <em>Primary</em></strong></div>
                  </div>
                  <div className="router-graph-node router-graph-model">
                    <span><Sparkles size={23} /></span>
                    <div><small>Destination B</small><strong>{isVoiceRouting ? "Worker failover" : "Next healthy key"} <em>Fallback</em></strong></div>
                  </div>
                </div>
              </div>
            </div>

            <div className="router-map-footer">
              <span><i className="is-ready" /> Ready</span>
              <span><i className="is-routing" /> Active route</span>
              <span><i className="is-offline" /> Offline</span>
              <p>{isVoiceRouting ? "Voice clips run through a bounded parallel worker queue." : "Real-time load splitting distributes traffic while actively monitoring key health."}</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
