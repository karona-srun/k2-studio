"use client";

import { useRef, type CSSProperties } from "react";
import {
  Upload,
  Music,
  Volume2,
  VolumeX,
  FileText,
  FileInput,
  Clapperboard,
  Trash2,
  Wrench,
  ImagePlus,
  PanelBottom,
  X,
  ScanLine,
  Type,
} from "lucide-react";
import { useApp } from "@/context/AppContext";

export default function WorkspaceTools() {
  const {
    loadVideo,
    loadBgm,
    isOriginalAudioMuted,
    toggleOriginalAudio,
    exportSrt,
    importSrt,
    openRenderModal,
    clearAll,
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
    <div className="workspace-tools px-4 pb-4 flex flex-col gap-3 flex-1">
      <h2 className="section-eyebrow flex items-center gap-2 mt-2">
        <Wrench size={16} className="text-[var(--accent-text)]" />
        Media & subtitles
      </h2>

      <div className="grid grid-cols-2 gap-2">
        <input
          type="file"
          accept="video/*"
          ref={videoInput}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) loadVideo(file);
            event.target.value = "";
          }}
        />
        <button
          onClick={() => videoInput.current?.click()}
          className="media-tool media-tool-primary"
        >
          <Upload size={20} className="text-blue-500" />
          <span className="text-xs font-medium">Load Video</span>
        </button>

        <input
          type="file"
          accept="audio/*"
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
          className="media-tool"
        >
          <Music size={20} className="text-purple-500" />
          <span className="text-xs font-medium">Load BGM</span>
        </button>

        <button
          onClick={toggleOriginalAudio}
          className="media-tool"
          aria-pressed={isOriginalAudioMuted}
        >
          {isOriginalAudioMuted ? <VolumeX size={20} className="text-red-400" /> : <Volume2 size={20} className="text-emerald-500" />}
          <span className="text-xs font-medium">{isOriginalAudioMuted ? "Audio Muted" : "Mute Audio"}</span>
        </button>

        <button
          onClick={() => void exportSrt()}
          className="media-tool"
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
          className="media-tool col-span-2"
        >
          <FileInput size={20} className="text-amber-500" />
          <span className="text-xs font-medium">Import Subtitles (SRT)</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {(["logo", "banner"] as const).map((kind) => {
          const overlay = kind === "logo" ? logo : banner;
          const label = kind === "logo" ? "Logo" : "Banner";
          return (
            <div key={kind} className="overlay-upload min-w-0">
              <label className="media-tool cursor-pointer relative focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-primary)]">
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
                {kind === "logo" ? <ImagePlus size={16} className="text-[var(--accent-text)]" /> : <PanelBottom size={16} className="text-[var(--accent-text)]" />}
                <span className="flex flex-col gap-0.5"><span className="text-xs font-medium">{overlay ? `Replace ${label}` : `Add ${label}`}</span><span className="text-[10px] text-[var(--text-muted)]">Drag in preview</span></span>
              </label>
              {overlay && (
                <div className="flex items-center gap-2 px-1 pt-2">
                  {overlay.mediaType === "video" ? (
                    <video src={overlay.url} muted className="w-7 h-7 rounded object-contain bg-[var(--bg-hover)] shrink-0" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={overlay.url} alt="" className="w-7 h-7 rounded object-contain bg-[var(--bg-hover)] shrink-0" />
                  )}
                  <span title={overlay.file.name} className="text-[10px] text-[var(--text-secondary)] truncate flex-1">{overlay.file.name}</span>
                  <button onClick={() => removeOverlay(kind)} aria-label={`Remove ${label.toLowerCase()}`} className="p-1 rounded text-[var(--text-muted)] hover:text-red-500"><X size={13} /></button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-[var(--text-muted)] leading-4">Banner supports images, animated GIFs, and videos up to 100 MB. Logo uses PNG or JPG.</p>

      <div className="media-effects-panel">
        <button
          onClick={addBlurBox}
          disabled={!videoUrl}
          className="blur-box-button"
          title={videoUrl ? "Add a draggable censor area" : "Load a video before adding a blur box"}
        >
          <span className="blur-box-icon"><ScanLine size={16} /></span>
          <span>Add Blur Box <span className="text-[var(--text-muted)]">(Censor)</span></span>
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
      <div className="pt-4"></div>
      {/* <div className="mt-auto pt-4 border-t border-[var(--border-color)] flex flex-col gap-2">
        <button
          onClick={openRenderModal}
          className="studio-button studio-button-primary w-full"
        >
          <Clapperboard size={16} />
          Export video
        </button>
        <button
          onClick={clearAll}
          className="studio-button studio-button-quiet w-full text-[var(--text-muted)] hover:text-red-500"
        >
          <Trash2 size={14} />
          Clear All Data
        </button>
      </div> */}
    </div>
  );
}
