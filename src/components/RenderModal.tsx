"use client";

import {
  AlertTriangle,
  CheckCircle2,
  FileOutput,
  Film,
  FolderOpen,
  LoaderCircle,
  Mic2,
  MicOff,
  Music2,
  X,
} from "lucide-react";
import { useApp } from "@/context/AppContext";

export default function RenderModal() {
  const {
    render,
    segments,
    bgm,
    exportPath,
    isVocalReductionEnabled,
    vocalReductionVolume,
    closeRenderModal,
    setRenderTitle,
    startRender,
    revealExportFolder,
  } = useApp();

  const voiceTrackCount = segments.filter(
    (segment) => segment.audioStatus === "ready" && segment.audioUrl,
  ).length;
  const exportLocation = exportPath || "Default export folder";

  if (!render.isOpen) return null;

  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center z-50 modal-bg-enter">
      <div role="dialog" aria-modal="true" aria-labelledby="render-title" className="studio-dialog render-dialog bg-[var(--bg-panel)] border border-[var(--border-light)] flex flex-col overflow-hidden text-[var(--text-primary)] modal-enter">
        <div className="dialog-heading render-heading shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="dialog-heading-icon render-heading-icon"><Film size={16} /></span>
            <div className="min-w-0">
              <h2 id="render-title" className="text-sm text-[var(--text-bright)] font-semibold">Export video</h2>
              <p className="render-heading-copy">Package your edit into a finished MP4 file.</p>
            </div>
          </div>
          {!render.isRendering && (
            <button
              onClick={closeRenderModal}
              className="studio-icon-button"
              aria-label="Close export dialog"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="render-body overflow-y-auto custom-scrollbar min-h-0">
          {render.success ? (
            <div className="render-success">
              <div className="render-success-icon">
                <CheckCircle2 size={27} />
              </div>
              <div className="text-center">
                <p className="render-success-title">Your video is ready</p>
                <p className="render-success-copy">The export finished successfully and is ready to use.</p>
              </div>
              <div className="render-output-card">
                <span className="render-output-icon"><FileOutput size={18} /></span>
                <span className="min-w-0">
                  <strong title={render.title}>{render.title}</strong>
                  <small title={exportLocation}>{exportLocation}</small>
                </span>
                <span className="render-complete-badge">Complete</span>
              </div>
              <button
                onClick={() => void revealExportFolder()}
                className="studio-button studio-button-primary render-open-folder"
              >
                <FolderOpen size={16} />
                Open export folder
              </button>
            </div>
          ) : (
            <>
              <div className="render-summary" aria-label="Export summary">
                <div className="render-summary-item">
                  <span><Film size={15} /></span>
                  <div><small>Format</small><strong>MP4 video</strong></div>
                </div>
                <div className="render-summary-item">
                  <span><Mic2 size={15} /></span>
                  <div><small>Voice tracks</small><strong>{voiceTrackCount}</strong></div>
                </div>
                <div className="render-summary-item">
                  <span><Music2 size={15} /></span>
                  <div><small>Soundtrack</small><strong>{bgm.file ? "Included" : "None"}</strong></div>
                </div>
                <div className="render-summary-item">
                  <span><MicOff size={15} /></span>
                  <div><small>Vocal reduction</small><strong>{isVocalReductionEnabled ? `Instrumental · ${Math.round(vocalReductionVolume * 100)}% volume` : "Off"}</strong></div>
                </div>
              </div>

              <div className="render-details-card">
                <div className="render-field">
                  <label htmlFor="export-filename">Video filename</label>
                  <div className="render-input-wrap">
                    <FileOutput size={16} aria-hidden="true" />
                    <input
                      id="export-filename"
                      type="text"
                      value={render.title}
                      onChange={(event) => setRenderTitle(event.target.value)}
                      disabled={render.isRendering}
                      className="studio-input disabled:opacity-50"
                      autoComplete="off"
                    />
                  </div>
                </div>
                <div className="render-destination">
                  <span className="render-destination-icon"><FolderOpen size={15} /></span>
                  <span className="min-w-0">
                    <small>Export destination</small>
                    <strong title={exportLocation}>{exportLocation}</strong>
                  </span>
                </div>
              </div>

              {render.error && (
                <div role="alert" className="render-error">
                  <AlertTriangle size={17} className="shrink-0" />
                  <span className="min-w-0"><strong>Export failed</strong><p>{render.error}</p></span>
                </div>
              )}

              {render.isRendering && (
                <div className="render-progress-panel" aria-live="polite">
                  <div className="render-progress-heading">
                    <span className="render-progress-status">
                      <LoaderCircle size={16} className="render-spinner" />
                      <span><strong>Creating your video</strong><small>Mixing media and encoding the final file…</small></span>
                    </span>
                    <strong className="render-progress-value">{render.progress}%</strong>
                  </div>
                  <div
                    className="render-progress-track"
                    role="progressbar"
                    aria-label="Video export progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={render.progress}
                  >
                    <div
                      className="render-progress-bar"
                      style={{ width: `${render.progress}%` }}
                    />
                  </div>
                  <p>Keep K2 Studio open until the export is complete.</p>
                </div>
              )}
            </>
          )}
        </div>

        {!render.isRendering && (
          <div className="dialog-footer render-footer shrink-0 !justify-end">
            {!render.success && (
              <>
                <button
                  onClick={closeRenderModal}
                  className="studio-button"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void startRender()}
                  disabled={!render.title.trim()}
                  className="studio-button studio-button-primary disabled:opacity-50"
                >
                  <FileOutput size={16} />
                  Export video
                </button>
              </>
            )}
            {render.success && (
              <button
                onClick={closeRenderModal}
                className="studio-button"
              >
                Close
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
