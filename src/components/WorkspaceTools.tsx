"use client";

import { useRef, type CSSProperties } from "react";
import {
  Upload,
  Music,
  Volume2,
  VolumeX,
  FileText,
  FileInput,
  FolderOpen,
  ImagePlus,
  PanelBottom,
  X,
  ScanLine,
  Type,
  Loader2,
  MicOff,
  Sparkles,
} from "lucide-react";
import { useApp } from "@/context/AppContext";

export default function WorkspaceTools() {
  const {
    loadVideos,
    loadBgm,
    isOriginalAudioMuted,
    toggleOriginalAudio,
    isVocalReductionEnabled,
    vocalReductionVolume,
    setVocalReductionVolume,
    isSeparatingVocals,
    toggleVocalReduction,
    exportSrt,
    importSrt,
    logo,
    banner,
    loadOverlay,
    removeOverlay,
    videoUrl,
    blurBoxes,
    addBlurBox,
    clearBlurBoxes,
    subtitleSize,
    setSubtitleSize,
  } = useApp();

  const videoInput = useRef<HTMLInputElement>(null);
  const bgmInput = useRef<HTMLInputElement>(null);
  const srtInput = useRef<HTMLInputElement>(null);

  return (
    <div className="workspace-tools workspace-tools-panel flex flex-col flex-1">
      <div className="dock-heading workspace-tools-header">
        <span className="dock-heading-icon"><FolderOpen size={15} /></span>
        <span><small>Workspace</small><strong>Tool deck</strong></span>
        <span className={`workspace-tools-status ${videoUrl ? "is-ready" : ""}`}>{videoUrl ? "Ready" : "No media"}</span>
      </div>

      <div className="workspace-tools-scroll">
      <section className="tool-section workspace-tool-group">
        <div className="tool-section-heading"><span><b>01</b> Sources</span><small>Media & subtitles</small></div>
        <div className="media-tool-grid">
        <input
          type="file"
          accept="video/*"
          multiple
          ref={videoInput}
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length > 0) void loadVideos(files);
            event.target.value = "";
          }}
        />
        <button
          onClick={() => videoInput.current?.click()}
          className="media-tool media-tool-video"
          aria-label="Load up to 100 episodes"
          title="Load up to 100 episodes"
        >
          <Upload size={20} className="text-blue-500" />
        </button>

        <input
          type="file"
          accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.mp4,.m4v,.mov,.webm,.avi,.mkv"
          ref={bgmInput}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) loadBgm(file);
            event.target.value = "";
          }}
        />
        <button
          onClick={() => bgmInput.current?.click()}
          className="media-tool media-tool-music"
          aria-label="Load background music"
          title="Load an audio file or use the audio track from a video"
        >
          <Music size={20} className="text-purple-500" />
        </button>

        <button
          onClick={() => void toggleVocalReduction()}
          disabled={!videoUrl || isSeparatingVocals}
          className={`media-tool media-tool-vocal ${isVocalReductionEnabled ? "is-active" : ""}`}
          aria-pressed={isVocalReductionEnabled}
          aria-label={isSeparatingVocals ? "Removing vocals" : isVocalReductionEnabled ? "Restore original vocals" : "Remove vocals"}
          title="Separate vocals from the video with AI. Processing may take a few minutes. Click again to restore the original audio."
        >
          {isSeparatingVocals ? <Loader2 size={18} className="animate-spin" /> : isVocalReductionEnabled ? <MicOff size={18} /> : <Sparkles size={18} />}
        </button>

        <button
          onClick={toggleOriginalAudio}
          className={`media-tool media-tool-audio ${isOriginalAudioMuted ? "is-active" : ""}`}
          aria-pressed={isOriginalAudioMuted}
          aria-label={isOriginalAudioMuted ? "Restore original audio" : "Mute original audio"}
          title={isOriginalAudioMuted ? "Restore the complete original audio track" : "Mute the complete original audio track"}
        >
          {isOriginalAudioMuted ? <VolumeX size={20} className="text-red-400" /> : <Volume2 size={20} className="text-emerald-500" />}
        </button>

        <button
          onClick={() => void exportSrt()}
          className="media-tool media-tool-export"
          aria-label="Export subtitles as SRT"
          title="Export subtitles as SRT"
        >
          <FileText size={20} className="text-cyan-500" />
        </button>

        <input
          type="file"
          accept=".srt"
          ref={srtInput}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importSrt(file);
            event.target.value = "";
          }}
        />
        <button
          onClick={() => srtInput.current?.click()}
          className="media-tool media-tool-import"
          aria-label="Import subtitles from SRT"
          title="Import subtitles from SRT"
        >
          <FileInput size={20} className="text-amber-500" />
        </button>
        </div>
        {isVocalReductionEnabled && (
          <div className="vocal-isolator-card">
            <div className="vocal-isolator-heading">
              <span><Sparkles size={12} /> Vocal reduction</span>
            </div>
            <div className="vocal-strength-row">
              <label htmlFor="vocal-reduction-volume">Volume</label>
              <input
                id="vocal-reduction-volume"
                aria-label="Vocal reduction output volume"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={vocalReductionVolume}
                onChange={(event) => setVocalReductionVolume(Number(event.target.value))}
              />
              <output htmlFor="vocal-reduction-volume">{Math.round(vocalReductionVolume * 100)}%</output>
            </div>
          </div>
        )}
      </section>

      <section className="tool-section workspace-tool-group">
        <div className="tool-section-heading"><span><b>02</b> Graphics</span><small>Canvas overlays</small></div>
        <div className="overlay-tool-grid">
        {(["logo", "banner"] as const).map((kind) => {
          const overlay = kind === "logo" ? logo : banner;
          const label = kind === "logo" ? "Logo" : "Banner";
          return (
            <div key={kind} className={`overlay-upload overlay-tool-card min-w-0 ${overlay ? "is-loaded" : ""}`}>
              <label
                className={`media-tool media-tool-${kind} overlay-tool-trigger cursor-pointer relative focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-primary)]`}
                title={`${overlay ? "Replace" : "Add"} ${label.toLowerCase()}`}
              >
                <input
                  type="file"
                  accept={kind === "banner" ? "image/*,video/*,.gif" : "image/png,image/jpeg,.png,.jpg,.jpeg"}
                  aria-label={`${overlay ? "Replace" : "Add"} ${label.toLowerCase()}`}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void loadOverlay(kind, file);
                    event.target.value = "";
                  }}
                />
                {overlay ? (
                  overlay.mediaType === "video" ? (
                    <video src={overlay.url} muted className="overlay-tool-preview" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={overlay.url} alt="" className="overlay-tool-preview" />
                  )
                ) : kind === "logo" ? <ImagePlus size={18} /> : <PanelBottom size={19} />}
              </label>
              {overlay && (
                <div className="overlay-tool-meta">
                  <span title={overlay.file.name}>{overlay.file.name}</span>
                  <button onClick={() => removeOverlay(kind)} aria-label={`Remove ${label.toLowerCase()}`} title={`Remove ${label.toLowerCase()}`}><X size={13} /></button>
                </div>
              )}
            </div>
          );
        })}
        </div>
      </section>

      <section className="tool-section workspace-tool-group">
        <div className="tool-section-heading"><span><b>03</b> Effects</span><small>Preview controls</small></div>
        <div className="media-effects-panel">
        <div className="effects-control-row">
        <button
          onClick={addBlurBox}
          disabled={!videoUrl}
          className="blur-box-button"
          aria-label="Add blur box"
          title={videoUrl ? "Add a draggable censor area" : "Load a video before adding a blur box"}
        >
          <span className="blur-box-icon"><ScanLine size={16} /></span>
        </button>
        {blurBoxes.length > 0 && (
          <div className="blur-box-summary">
            <span>Drag or resize boxes directly on the preview.</span>
            <button onClick={clearBlurBoxes} aria-label="Remove all blur boxes" title="Remove all blur boxes"><X size={14} /></button>
          </div>
        )}

        <div className="subtitle-size-control">
          <div className="subtitle-size-heading">
            <span className="subtitle-size-icon" aria-hidden="true" title="Subtitle size"><Type size={17} /></span>
            <output htmlFor="subtitle-size">{subtitleSize}px</output>
          </div>
          <input
            id="subtitle-size"
            type="range"
            min="12"
            max="48"
            step="1"
            value={subtitleSize}
            onChange={(event) => setSubtitleSize(Number(event.target.value))}
            aria-label="Subtitle size"
            style={{ "--range-progress": `${((subtitleSize - 12) / 36) * 100}%` } as CSSProperties}
          />
        </div>
        </div>
        </div>
      </section>
      </div>
    </div>
  );
}
