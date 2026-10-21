"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, SkipBack, Volume2, VolumeX, Captions, CaptionsOff, Film, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { secondsToClock, parseTimeToSeconds } from "@/lib/time";
import { mediaUrl } from "@/lib/api";
import { placeVideoAds, sourceTimeToTimelineTime, timelineTimeToSourceTime } from "@/lib/video-ads";
import { fitInside, getOverlayRect } from "../../electron/overlay-layout";

export default function VideoPreview() {
  const {
    videoUrl,
    videoFile,
    videoDuration,
    timelineDuration,
    setVideoDuration,
    loadVideo,
    activeSegment,
    showSubtitles,
    toggleShowSubtitles,
    isOriginalAudioMuted,
    segments,
    setSegments,
    logo,
    banner,
    removeOverlay,
    updateOverlayPlacement,
    blurBoxes,
    updateBlurBox,
    removeBlurBox,
    subtitleSize,
    videoAds,
  } = useApp();

  const videoRef = useRef<HTMLVideoElement>(null);
  const adVideoRef = useRef<HTMLVideoElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => setCanvasSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setVideoSize({ width: 0, height: 0 }), [videoUrl]);
  const displayedSize = videoSize.width && videoSize.height
    ? fitInside(videoSize.width, videoSize.height, canvasSize.width, canvasSize.height)
    : { width: 0, height: 0 };
  const lastActiveSubtitleId = useRef<string | null>(null);
  const lastActiveAudioId = useRef<string | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [activeVideoAdId, setActiveVideoAdId] = useState<string | null>(null);
  const placedVideoAds = useMemo(() => placeVideoAds(videoAds, videoDuration), [videoAds, videoDuration]);
  const activeVideoAd = placedVideoAds.find((ad) => ad.id === activeVideoAdId) ?? null;
  const playedAdsRef = useRef<Set<string>>(new Set());
  const resumeAfterAdRef = useRef(false);
  const pendingAdOffsetRef = useRef(0);
  const switchingToAdRef = useRef(false);

  const updateProjectTime = (time: number) => {
    setCurrentTime(time);
    window.dispatchEvent(new CustomEvent("k2-project-timeupdate", { detail: time }));
  };

  useEffect(() => {
    if (activeVideoAdId && !videoAds.some((ad) => ad.id === activeVideoAdId)) setActiveVideoAdId(null);
  }, [activeVideoAdId, videoAds]);

  useEffect(() => {
    const mainVideo = videoRef.current;
    const adVideo = adVideoRef.current;
    if (!mainVideo || !adVideo || !activeVideoAd) return;
    adVideo.currentTime = pendingAdOffsetRef.current;
    pendingAdOffsetRef.current = 0;
    if (resumeAfterAdRef.current) void adVideo.play().catch(() => {});
  }, [activeVideoAd]);

  useEffect(() => {
    const seekProject = (event: Event) => {
      const time = Math.max(0, Math.min(timelineDuration, (event as CustomEvent<number>).detail));
      const mainVideo = videoRef.current;
      if (!mainVideo) return;
      resetCurrentAudio();
      const ad = placedVideoAds.find((item) => time >= item.timelineStart && time < item.timelineEnd);
      playedAdsRef.current = new Set(placedVideoAds.filter((item) => item.timelineEnd <= time).map((item) => item.id));
      if (ad) {
        resumeAfterAdRef.current = isPlaying;
        pendingAdOffsetRef.current = time - ad.timelineStart;
        mainVideo.pause();
        setActiveVideoAdId(ad.id);
      } else {
        setActiveVideoAdId(null);
        mainVideo.currentTime = timelineTimeToSourceTime(time, videoAds, videoDuration);
        if (isPlaying) void mainVideo.play().catch(() => {});
      }
      updateProjectTime(time);
    };
    window.addEventListener("k2-project-seek", seekProject);
    return () => window.removeEventListener("k2-project-seek", seekProject);
  }, [isPlaying, placedVideoAds, timelineDuration, videoAds, videoDuration]);

  const beginBlurDrag = (
    event: React.MouseEvent,
    id: string,
    mode: "move" | "resize",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (!displayedSize.width || !displayedSize.height) return;
    const box = blurBoxes.find((item) => item.id === id);
    if (!box) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const start = { ...box };
    const onMove = (moveEvent: MouseEvent) => {
      const dx = (moveEvent.clientX - startX) / displayedSize.width;
      const dy = (moveEvent.clientY - startY) / displayedSize.height;
      if (mode === "move") {
        updateBlurBox(id, {
          x: Math.max(0, Math.min(1 - start.width, start.x + dx)),
          y: Math.max(0, Math.min(1 - start.height, start.y + dy)),
        });
      } else {
        updateBlurBox(id, {
          width: Math.max(0.05, Math.min(1 - start.x, start.width + dx)),
          height: Math.max(0.05, Math.min(1 - start.y, start.height + dy)),
        });
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const beginOverlayDrag = (
    event: React.MouseEvent,
    kind: "logo" | "banner",
    mode: "move" | "resize",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (!displayedSize.width || !displayedSize.height) return;
    const overlay = kind === "logo" ? logo : banner;
    if (!overlay) return;

    const rect = getOverlayRect(
      kind,
      displayedSize.width,
      displayedSize.height,
      overlay.width,
      overlay.height,
      overlay.placement,
    );
    const startX = event.clientX;
    const startY = event.clientY;
    const start = {
      x: rect.x / displayedSize.width,
      y: rect.y / displayedSize.height,
      width: rect.width / displayedSize.width,
    };
    const heightPerWidth = (overlay.height / overlay.width) * (displayedSize.width / displayedSize.height);

    const onMove = (moveEvent: MouseEvent) => {
      const dx = (moveEvent.clientX - startX) / displayedSize.width;
      const dy = (moveEvent.clientY - startY) / displayedSize.height;
      if (mode === "move") {
        const height = start.width * heightPerWidth;
        updateOverlayPlacement(kind, {
          ...start,
          x: Math.max(0, Math.min(1 - start.width, start.x + dx)),
          y: Math.max(0, Math.min(1 - height, start.y + dy)),
        });
        return;
      }

      const widthDeltaFromY = heightPerWidth > 0 ? dy / heightPerWidth : 0;
      const widthDelta = Math.abs(dx) >= Math.abs(widthDeltaFromY) ? dx : widthDeltaFromY;
      const maxWidth = Math.min(1 - start.x, (1 - start.y) / heightPerWidth);
      updateOverlayPlacement(kind, {
        ...start,
        width: Math.max(Math.min(0.04, maxWidth), Math.min(maxWidth, start.width + widthDelta)),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = isOriginalAudioMuted || Boolean(activeVideoAd);
  }, [isOriginalAudioMuted, activeVideoAd]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    if (volume === 0 || isOriginalAudioMuted || activeVideoAd) video.muted = true;
    else video.muted = false;

    if (currentAudioRef.current) {
      currentAudioRef.current.volume = volume;
    }
    if (adVideoRef.current) adVideoRef.current.volume = volume;
  }, [volume, isOriginalAudioMuted, activeVideoAd]);

  const stopCurrentAudio = () => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current.currentTime = 0;
      currentAudioRef.current = null;
    }
  };

  const resetCurrentAudio = () => {
    stopCurrentAudio();
    lastActiveAudioId.current = null;
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    const adVideo = adVideoRef.current;
    if (activeVideoAd && adVideo) {
      if (adVideo.paused) {
        resumeAfterAdRef.current = true;
        void adVideo.play();
      } else {
        resumeAfterAdRef.current = false;
        adVideo.pause();
      }
      return;
    }
    if (video.paused) {
      void video.play();
    } else {
      video.pause();
      resetCurrentAudio();
    }
  };

  const restart = () => {
    resetCurrentAudio();
    if (adVideoRef.current) {
      adVideoRef.current.pause();
      adVideoRef.current.currentTime = 0;
    }
    playedAdsRef.current.clear();
    setActiveVideoAdId(null);
    updateProjectTime(0);
    const video = videoRef.current;
    if (video) video.currentTime = 0;
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || activeVideoAd) return;
    const nextAd = placedVideoAds.find((ad) => !playedAdsRef.current.has(ad.id) && video.currentTime >= ad.start);
    if (nextAd && !video.paused) {
      switchingToAdRef.current = true;
      resumeAfterAdRef.current = true;
      video.pause();
      setActiveVideoAdId(nextAd.id);
      updateProjectTime(nextAd.timelineStart);
      stopCurrentAudio();
      return;
    }
    const projectTime = sourceTimeToTimelineTime(video.currentTime, videoAds.filter((ad) => playedAdsRef.current.has(ad.id)), videoDuration);
    updateProjectTime(projectTime);
    video.muted = volume === 0 || isOriginalAudioMuted;
    const currentAd = undefined;

    const activeSubtitle = currentAd ? undefined : segments.find(
      (segment) =>
        video.currentTime >= parseTimeToSeconds(segment.textStart) &&
        video.currentTime <= parseTimeToSeconds(segment.textEnd),
    );
    const activeSubtitleId = activeSubtitle?.id ?? null;
    if (activeSubtitleId !== lastActiveSubtitleId.current) {
      lastActiveSubtitleId.current = activeSubtitleId;

      setSegments((prev) =>
        prev.map((segment) => ({
          ...segment,
          status: segment.id === activeSubtitleId ? "active" : segment.status === "active" ? "pending" : segment.status,
        })),
      );
    }

    const activeAudio = currentAd ? undefined : segments.find(
      (segment) =>
        segment.audioStatus === "ready" &&
        Boolean(segment.audioUrl) &&
        video.currentTime >= parseTimeToSeconds(segment.audioStart) &&
        video.currentTime < parseTimeToSeconds(segment.audioEnd),
    );
    const activeAudioId = activeAudio?.id ?? null;
    if (activeAudioId !== lastActiveAudioId.current) {
      lastActiveAudioId.current = activeAudioId;
      stopCurrentAudio();

      if (activeAudio?.audioUrl && !video.paused) {
        const audio = new Audio(mediaUrl(activeAudio.audioUrl));
        const speed = activeAudio.speed || 1;
        audio.playbackRate = speed;
        const segmentOffset = Math.max(0, video.currentTime - parseTimeToSeconds(activeAudio.audioStart)) * speed;
        if (segmentOffset > 0) {
          audio.currentTime = segmentOffset;
        }
        audio.volume = volume;
        void audio.play().catch(() => {});
        currentAudioRef.current = audio;
      }
    }
  };

  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    stopCurrentAudio();
    if (!videoRef.current || timelineDuration === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    window.dispatchEvent(new CustomEvent("k2-project-seek", { detail: ratio * timelineDuration }));
  };

  const title = videoFile ? (videoFile.name.length > 30 ? `${videoFile.name.substring(0, 30)}...` : videoFile.name) : "Video Preview";

  return (
    <div className="preview-section p-4 flex flex-col gap-3 shrink-0">
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) loadVideo(file);
          event.target.value = "";
        }}
      />
      <div className="flex items-center justify-between mb-1">
        <h2 title={videoFile?.name} className="text-sm font-semibold text-[var(--text-bright)] flex items-center gap-2 min-w-0">
          <Film size={16} className="text-[var(--accent-text)]" />
          {title}
        </h2>
      </div>

      <div ref={canvasRef} className="preview-canvas relative bg-black rounded-[5px] overflow-hidden border border-[var(--border-color)] flex items-center justify-center group">
        {videoUrl ? (
          <>
            <video
              ref={videoRef}
              src={videoUrl}
              loop
              className="w-full h-full object-contain"
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={(event) => {
                setVideoDuration(event.currentTarget.duration);
                setVideoSize({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight });
              }}
              onEnded={() => {
                resetCurrentAudio();
                setIsPlaying(false);
              }}
              onPlay={() => {
                setIsPlaying(true);
                lastActiveAudioId.current = null;
                handleTimeUpdate();
              }}
              onSeeking={() => {
                resetCurrentAudio();
                handleTimeUpdate();
              }}
              onPause={() => {
                if (switchingToAdRef.current) {
                  switchingToAdRef.current = false;
                  return;
                }
                resetCurrentAudio();
                adVideoRef.current?.pause();
                setIsPlaying(false);
              }}
              onClick={togglePlay}
            />
            {activeVideoAd && (
              <video
                key={activeVideoAd.id}
                ref={adVideoRef}
                src={activeVideoAd.url}
                className="absolute inset-0 w-full h-full object-contain bg-black z-[1] pointer-events-none"
                playsInline
                preload="auto"
                onTimeUpdate={(event) => {
                  updateProjectTime(activeVideoAd.timelineStart + event.currentTarget.currentTime);
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={(event) => {
                  if (!event.currentTarget.ended && !resumeAfterAdRef.current) setIsPlaying(false);
                }}
                onEnded={() => {
                  playedAdsRef.current.add(activeVideoAd.id);
                  const shouldResume = resumeAfterAdRef.current;
                  setActiveVideoAdId(null);
                  const mainVideo = videoRef.current;
                  if (mainVideo) {
                    mainVideo.currentTime = Math.min(videoDuration, activeVideoAd.start + 0.001);
                    if (shouldResume) void mainVideo.play().catch(() => {});
                  }
                }}
              />
            )}
            <div className="absolute pointer-events-none overflow-hidden z-10" style={{ width: displayedSize.width, height: displayedSize.height, left: (canvasSize.width - displayedSize.width) / 2, top: (canvasSize.height - displayedSize.height) / 2 }}>
              {blurBoxes.map((box, index) => (
                <div
                  key={box.id}
                  className="preview-blur-box"
                  style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}
                  onMouseDown={(event) => beginBlurDrag(event, box.id, "move")}
                  title="Drag to move this censor box"
                >
                  <span className="preview-blur-label">Blur {index + 1}</span>
                  <button
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => { event.stopPropagation(); removeBlurBox(box.id); }}
                    aria-label={`Remove blur box ${index + 1}`}
                    className="preview-blur-remove"
                  ><X size={11} /></button>
                  <span
                    className="preview-blur-resize"
                    onMouseDown={(event) => beginBlurDrag(event, box.id, "resize")}
                    title="Drag to resize"
                  />
                </div>
              ))}
              {(["logo", "banner"] as const).map((kind) => {
                const overlay = kind === "logo" ? logo : banner;
                if (!overlay || !displayedSize.width) return null;
                const rect = getOverlayRect(
                  kind,
                  displayedSize.width,
                  displayedSize.height,
                  overlay.width,
                  overlay.height,
                  overlay.placement,
                );
                // The same geometry is used when compositing the exported video.
                return (
                  <div
                    key={kind}
                    className="preview-image-overlay"
                    style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
                    onMouseDown={(event) => beginOverlayDrag(event, kind, "move")}
                    title={`Drag to move the ${kind}`}
                  >
                    {overlay.mediaType === "video" ? (
                      <video src={overlay.url} autoPlay muted loop playsInline draggable={false} />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={overlay.url} alt={`${kind} overlay`} draggable={false} />
                    )}
                    <button
                      type="button"
                      className="preview-overlay-close"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        removeOverlay(kind);
                      }}
                      aria-label={`Close ${kind} preview`}
                      title={`Close ${kind} preview`}
                    >
                      <X size={11} />
                    </button>
                    <span
                      className="preview-overlay-resize"
                      onMouseDown={(event) => beginOverlayDrag(event, kind, "resize")}
                      title={`Drag to resize the ${kind}`}
                    />
                  </div>
                );
              })}
              {showSubtitles && activeSegment && !activeVideoAd && (
                <div className="absolute bottom-[7%] left-0 right-0 text-center px-[5%] pointer-events-none z-20">
                  <p className="preview-subtitle font-khmer" style={{ fontSize: subtitleSize }}>
                  {activeSegment.text}
                  </p>
                </div>
              )}
            </div>
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[2px] pointer-events-none group-hover:bg-black/40 transition-all">
                <button
                  onClick={togglePlay}
                  aria-label="Play video"
                  className="pointer-events-auto p-4 bg-[var(--accent-primary)] bg-opacity-90 rounded-[5px] text-white hover:brightness-110 hover:scale-105 transition-all shadow-xl"
                >
                  <Play size={32} className="ml-1" />
                </button>
              </div>
            )}
          </>
        ) : (
          <button
            type="button"
            className="preview-empty flex flex-col items-center gap-3 px-6 text-center cursor-pointer"
            onClick={() => videoInputRef.current?.click()}
            aria-label="Load a video"
          >
            <div className="preview-empty-icon"><Film size={25} strokeWidth={1.5} /></div>
            <div><p className="text-sm font-medium text-slate-300">Your video starts here</p>
            <p className="text-xs text-slate-400 mt-1.5">Load a video below to begin dubbing.</p></div>
          </button>
        )}
      </div>

      <div className="bg-[var(--bg-base)] p-2 rounded-[5px] border border-[var(--border-color)] shadow-inner flex flex-col gap-1">
        <div className="flex justify-between items-center text-xs font-mono text-[var(--text-secondary)]">
          <span className="text-[var(--accent-text)] font-medium">{secondsToClock(currentTime)}</span>
          <span>{secondsToClock(timelineDuration)}</span>
        </div>
        <div
          className="w-full h-1.5 bg-[var(--bg-hover)] rounded-[5px] overflow cursor-pointer"
          onClick={seek}
        >
          <div
            className="h-full bg-[var(--accent-primary)] rounded-[5px] transition-all duration-75"
            style={{ width: timelineDuration > 0 ? `${(currentTime / timelineDuration) * 100}%` : "0%" }}
          />
        </div>
        <div className="flex items-center justify-between mt-0">
          <div className="flex gap-2">
            <button
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              disabled={!videoUrl}
              className="p-2 rounded-[5px] bg-[var(--bg-hover)] hover:brightness-110 text-[var(--text-primary)] transition-colors disabled:opacity-50"
            >
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button
              onClick={restart}
              aria-label="Restart video"
              disabled={!videoUrl}
              className="p-2 rounded-[5px] bg-[var(--bg-hover)] hover:brightness-110 text-red-500 transition-colors disabled:opacity-50"
            >
              <SkipBack size={18} />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleShowSubtitles}
              disabled={!videoUrl}
              className={`p-2 rounded-[5px] transition-colors disabled:opacity-50 ${
                showSubtitles
                  ? "text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              }`}
              title="Toggle Khmer Subtitles"
            >
              {showSubtitles ? <Captions size={18} /> : <CaptionsOff size={18} />}
            </button>
            <div className="flex items-center gap-2 group ml-2">
              <input
                type="range"
                aria-label="Preview volume"
                min="0"
                max="1"
                step="0.05"
                value={isOriginalAudioMuted ? 0 : volume}
                onChange={(event) => setVolume(parseFloat(event.target.value))}
                className="w-16 h-1 bg-[var(--border-light)] rounded-[5px] appearance-none cursor-pointer opacity-50 group-hover:opacity-100 transition-opacity"
              />
              <button
                onClick={() => setVolume((prev) => (prev === 0 ? 1 : 0))}
                aria-label={volume === 0 ? "Unmute preview" : "Mute preview"}
                disabled={!videoUrl}
                className="p-2 rounded-[5px] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors disabled:opacity-50"
              >
                {volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
