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
    <div className="workspace-tools flex flex-col flex-1">
      <div className="dock-heading">
        <span className="dock-heading-icon"><FolderOpen size={15} /></span>
        <span><small>Project</small><strong>Media bin</strong></span>
      </div>

      <section className="tool-section">
        <div className="tool-section-heading"><span>Sources</span><small>Video & audio</small></div>
        <div className="grid grid-cols-2 gap-2">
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
        >
          <Upload size={20} className="text-blue-500" />
          <span className="text-xs font-medium">Load Videos</span>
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
          title="Load an audio file or use the audio track from a video"
        >
          <Music size={20} className="text-purple-500" />
          <span className="text-xs font-medium">Load BGM</span>
        </button>

        <button
          onClick={() => void toggleVocalReduction()}
          disabled={!videoUrl || isSeparatingVocals}
          className={`media-tool media-tool-vocal ${isVocalReductionEnabled ? "is-active" : ""}`}
          aria-pressed={isVocalReductionEnabled}
          title="Separate vocals from the video with AI. Processing may take a few minutes. Click again to restore the original audio."
        >
          {isSeparatingVocals ? <Loader2 size={18} className="animate-spin" /> : isVocalReductionEnabled ? <MicOff size={18} /> : <Sparkles size={18} />}
          <span className="text-xs font-medium">{isSeparatingVocals ? "Removing vocals..." : isVocalReductionEnabled ? "Vocals removed" : "Remove vocals"}</span>
        </button>

        <button
          onClick={toggleOriginalAudio}
          className={`media-tool media-tool-audio ${isOriginalAudioMuted ? "is-active" : ""}`}
          aria-pressed={isOriginalAudioMuted}
          title="Mute the complete original audio track"
        >
          {isOriginalAudioMuted ? <VolumeX size={20} className="text-red-400" /> : <Volume2 size={20} className="text-emerald-500" />}
          <span className="text-xs font-medium">{isOriginalAudioMuted ? "All Muted" : "Mute All"}</span>
        </button>

        <button
          onClick={() => void exportSrt()}
          className="media-tool media-tool-export"
        >
          <FileText size={20} className="text-cyan-500" />
          <span className="text-xs font-medium">Export SRT</span>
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
          className="media-tool media-tool-import col-span-2"
        >
          <FileInput size={20} className="text-amber-500" />
          <span className="text-xs font-medium">Import Subtitles (SRT)</span>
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
            <p>AI-separated instrumental track. Some vocal residue may remain.</p>
          </div>
        )}
      </section>

      <section className="tool-section">
        <div className="tool-section-heading"><span>Graphics</span><small>Canvas overlays</small></div>
        <div className="grid grid-cols-2 gap-2">
        {(["logo", "banner"] as const).map((kind) => {
          const overlay = kind === "logo" ? logo : banner;
          const label = kind === "logo" ? "Logo" : "Banner";
          return (
            <div key={kind} className="overlay-upload min-w-0">
              <label className={`media-tool media-tool-${kind} cursor-pointer relative focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-primary)]`}>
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
                {kind === "logo" ? <ImagePlus size={16} className="text-[var(--accent-text)]" /> : <PanelBottom size={18} className="text-[var(--accent-text)]" />}
                <span className="flex flex-col gap-0.5"><span className="text-xs font-medium">{overlay ? `Replace ${label}` : `${label}`}</span></span>
              </label>
              {overlay && (
                <div className="flex items-center gap-2 px-1 pt-2">
                  {overlay.mediaType === "video" ? (
                    <video src={overlay.url} muted className="w-7 h-7 rounded-[5px] object-contain bg-[var(--bg-hover)] shrink-0" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={overlay.url} alt="" className="w-7 h-7 rounded-[5px] object-contain bg-[var(--bg-hover)] shrink-0" />
                  )}
                  <span title={overlay.file.name} className="text-[10px] text-[var(--text-secondary)] truncate flex-1">{overlay.file.name}</span>
                  <button onClick={() => removeOverlay(kind)} aria-label={`Remove ${label.toLowerCase()}`} className="p-1 rounded-[5px] text-[var(--text-muted)] hover:text-red-500"><X size={13} /></button>
                </div>
              )}
            </div>
          );
        })}
        </div>
        <p className="tool-section-help">Banner supports images, GIFs, and videos up to 100 MB. Logo uses PNG or JPG.</p>
      </section>

      <section className="tool-section">
        <div className="tool-section-heading"><span>Effects</span><small>Preview controls</small></div>
        <div className="media-effects-panel">
        <button
          onClick={addBlurBox}
          disabled={!videoUrl}
          className="blur-box-button"
          title={videoUrl ? "Add a draggable censor area" : "Load a video before adding a blur box"}
        >
          <span className="blur-box-icon"><ScanLine size={16} /></span>
          <span>Blur Box <span className="text-[var(--text-muted)]">(Censor)</span></span>
          {blurBoxes.length > 0 && <span className="studio-badge ml-auto">{blurBoxes.length}</span>}
        </button>
        {blurBoxes.length > 0 && (
          <div className="blur-box-summary">
            <span>Drag or resize boxes directly on the preview.</span>
            <button onClick={clearBlurBoxes}>Remove all</button>
          </div>
        )}

        <div className="subtitle-size-control">
          <div className="subtitle-size-heading">
            <span><Type size={17} /> Subtitle Size</span>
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
          <div className="subtitle-size-scale"><span>12</span><span>48</span></div>
        </div>
        </div>
      </section>
    </div>
  );
}
