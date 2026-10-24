"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, SkipBack, Volume2, VolumeX, Captions, CaptionsOff, Film, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { secondsToClock, parseTimeToSeconds } from "@/lib/time";
import { mediaUrl } from "@/lib/api";
import { placeVideoAds, sourceTimeToTimelineTime, timelineTimeToSourceTime } from "@/lib/video-ads";
import { fitInside, getOverlayRect } from "../../electron/overlay-layout";
import { createVocalReducer, type VocalReducer } from "@/lib/vocal-isolation";

export default function VideoPreview() {
  const {
    videoUrl,
    videoFile,
    videoDuration,
    timelineDuration,
    setVideoDuration,
    loadVideos,
    activeSegment,
    showSubtitles,
    toggleShowSubtitles,
    isOriginalAudioMuted,
    toggleOriginalAudio,
    isVocalReductionEnabled,
    vocalReductionStrength,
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
    bgm,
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
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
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
  const vocalReducerRef = useRef<VocalReducer | null>(null);
  const adVocalReducerRef = useRef<{ element: HTMLVideoElement; reducer: VocalReducer } | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVocalReductionEnabled) {
      vocalReducerRef.current?.setStrength(0);
      vocalReducerRef.current?.setOutputVolume(isOriginalAudioMuted ? 0 : volume);
      if (video && vocalReducerRef.current) video.volume = 1;
      return;
    }
    try {
      if (!vocalReducerRef.current) vocalReducerRef.current = createVocalReducer(video, vocalReductionStrength);
      vocalReducerRef.current.setStrength(vocalReductionStrength);
      vocalReducerRef.current.setOutputVolume(isOriginalAudioMuted ? 0 : volume);
      video.volume = 1;
      if (!video.paused) void vocalReducerRef.current.resume();
    } catch {
      // The ordinary media-element output remains available when Web Audio is unsupported.
    }
  }, [isVocalReductionEnabled, vocalReductionStrength, isOriginalAudioMuted, videoUrl, volume]);

  useEffect(() => {
    const video = adVideoRef.current;
    const shouldReduce = isVocalReductionEnabled && activeVideoAd?.track === "main";
    if (!video) return;
    if (adVocalReducerRef.current && adVocalReducerRef.current.element !== video) {
      adVocalReducerRef.current.reducer.dispose();
      adVocalReducerRef.current = null;
    }
    if (!shouldReduce) {
      adVocalReducerRef.current?.reducer.setStrength(0);
      adVocalReducerRef.current?.reducer.setOutputVolume(isOriginalAudioMuted ? 0 : volume);
      if (adVocalReducerRef.current) video.volume = 1;
      return;
    }
    try {
      if (adVocalReducerRef.current?.element !== video) {
        adVocalReducerRef.current?.reducer.dispose();
        adVocalReducerRef.current = { element: video, reducer: createVocalReducer(video, vocalReductionStrength) };
      }
      adVocalReducerRef.current.reducer.setStrength(vocalReductionStrength);
      adVocalReducerRef.current.reducer.setOutputVolume(isOriginalAudioMuted ? 0 : volume);
      video.volume = 1;
      if (!video.paused) void adVocalReducerRef.current.reducer.resume();
    } catch {
      // Keep normal playback if a browser cannot construct the processing graph.
    }
  }, [activeVideoAd, isVocalReductionEnabled, vocalReductionStrength, isOriginalAudioMuted, volume]);

  useEffect(() => {
    if (!bgm.src) {
      bgmAudioRef.current = null;
      return;
    }
    const audio = new Audio(bgm.src);
    audio.preload = "auto";
    bgmAudioRef.current = audio;
    return () => {
      audio.pause();
      audio.src = "";
      if (bgmAudioRef.current === audio) bgmAudioRef.current = null;
    };
  }, [bgm.src]);

  const syncBgm = (projectTime: number, shouldPlay: boolean) => {
    const audio = bgmAudioRef.current;
    if (!audio) return;
    const offset = projectTime - bgm.start;
    const pastEnd = Number.isFinite(audio.duration) && offset >= audio.duration;
    // Original-video muting is intentionally not part of the BGM audio bus.
    audio.muted = bgm.isMuted || volume === 0;
    if (offset < 0 || pastEnd || bgm.isMuted || volume === 0) {
      audio.pause();
      if (offset < 0) audio.currentTime = 0;
      return;
    }
    const safeOffset = Math.max(0, offset);
    if (Math.abs(audio.currentTime - safeOffset) > 0.35) audio.currentTime = safeOffset;
    audio.volume = Math.max(0, Math.min(1, bgm.volume * volume));
    if (shouldPlay && audio.paused) void audio.play().catch(() => {});
    if (!shouldPlay && !audio.paused) audio.pause();
  };

  const updateProjectTime = (time: number) => {
    setCurrentTime(time);
    window.dispatchEvent(new CustomEvent("k2-project-timeupdate", { detail: time }));
  };

  useEffect(() => {
    if (activeVideoAdId && !videoAds.some((ad) => ad.id === activeVideoAdId)) setActiveVideoAdId(null);
  }, [activeVideoAdId, videoAds]);

  useEffect(() => {
    const audio = bgmAudioRef.current;
    if (!audio) return;
    audio.muted = bgm.isMuted || volume === 0;
    audio.volume = Math.max(0, Math.min(1, bgm.volume * volume));
    if (bgm.isMuted || volume === 0) audio.pause();
    else syncBgm(currentTime, isPlaying);
  }, [bgm.volume, bgm.isMuted, volume, currentTime, isPlaying, isOriginalAudioMuted]);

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
      syncBgm(time, isPlaying);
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
    video.volume = vocalReducerRef.current ? 1 : volume;
    if (volume === 0 || isOriginalAudioMuted || activeVideoAd) video.muted = true;
    else video.muted = false;
    vocalReducerRef.current?.setOutputVolume(isOriginalAudioMuted || activeVideoAd ? 0 : volume);

    if (currentAudioRef.current) {
      currentAudioRef.current.volume = volume;
    }
    if (adVideoRef.current) {
      const reducer = adVocalReducerRef.current?.element === adVideoRef.current
        ? adVocalReducerRef.current.reducer
        : null;
      adVideoRef.current.volume = reducer ? 1 : volume;
      adVideoRef.current.muted = volume === 0 || (activeVideoAd?.track === "main" && isOriginalAudioMuted);
      reducer?.setOutputVolume(
        volume === 0 || (activeVideoAd?.track === "main" && isOriginalAudioMuted) ? 0 : volume,
      );
    }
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
        void adVocalReducerRef.current?.reducer.resume();
        void adVideo.play();
      } else {
        resumeAfterAdRef.current = false;
        adVideo.pause();
      }
      return;
    }
    if (video.paused) {
      void vocalReducerRef.current?.resume();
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
    syncBgm(0, false);
    const video = videoRef.current;
    if (video) video.currentTime = 0;
  };

  const updateMediaSegments = (mediaTime: number, sourceVideoId: string | undefined, paused: boolean) => {
    const belongsToSource = (segmentSourceVideoId: string | undefined) =>
      segmentSourceVideoId === sourceVideoId;
    const activeSubtitle = segments.find(
      (segment) =>
        belongsToSource(segment.sourceVideoId) &&
        mediaTime >= parseTimeToSeconds(segment.textStart) &&
        mediaTime <= parseTimeToSeconds(segment.textEnd),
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

    const activeAudio = segments.find(
      (segment) =>
        belongsToSource(segment.sourceVideoId) &&
        segment.audioStatus === "ready" &&
        Boolean(segment.audioUrl) &&
        mediaTime >= parseTimeToSeconds(segment.audioStart) &&
        mediaTime < parseTimeToSeconds(segment.audioEnd),
    );
    const activeAudioId = activeAudio?.id ?? null;
    if (activeAudioId !== lastActiveAudioId.current) {
      lastActiveAudioId.current = activeAudioId;
      stopCurrentAudio();

      if (activeAudio?.audioUrl && !paused) {
        const audio = new Audio(mediaUrl(activeAudio.audioUrl));
        const speed = activeAudio.speed || 1;
        audio.playbackRate = speed;
        const segmentOffset = Math.max(0, mediaTime - parseTimeToSeconds(activeAudio.audioStart)) * speed;
        if (segmentOffset > 0) audio.currentTime = segmentOffset;
        audio.volume = volume;
        void audio.play().catch(() => {});
        currentAudioRef.current = audio;
      }
    }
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
    syncBgm(projectTime, !video.paused);
    video.muted = volume === 0 || isOriginalAudioMuted;
    updateMediaSegments(video.currentTime, undefined, video.paused);
  };

  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    stopCurrentAudio();
    if (!videoRef.current || timelineDuration === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    window.dispatchEvent(new CustomEvent("k2-project-seek", { detail: ratio * timelineDuration }));
  };

  const mainVideoCount = 1 + videoAds.filter((video) => video.track === "main").length;
  const firstVideoTitle = videoFile ? (videoFile.name.length > 30 ? `${videoFile.name.substring(0, 30)}...` : videoFile.name) : "Video Preview";
  const title = videoFile && mainVideoCount > 1 ? `${firstVideoTitle} +${mainVideoCount - 1}` : firstVideoTitle;

  return (
    <div className="preview-section flex h-full min-h-0 flex-col">
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) void loadVideos(files);
          event.target.value = "";
        }}
      />
      <div className="monitor-heading">
        <span className="monitor-heading-title"><Film size={14} /> Program monitor</span>
        <span title={videoFile?.name} className="monitor-media-name">{title}</span>
        <span className="monitor-format">{videoSize.width > 0 ? `${videoSize.width} × ${videoSize.height}` : "No signal"}</span>
      </div>

      <div className="monitor-stage">
      <div ref={canvasRef} className="preview-canvas relative min-h-0 flex-1 bg-black overflow-hidden flex items-center justify-center group">
        {videoUrl ? (
          <>
            <video
              ref={videoRef}
              src={videoUrl}
              className="w-full h-full object-contain"
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={(event) => {
                setVideoDuration(event.currentTarget.duration);
                setVideoSize({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight });
              }}
              onEnded={() => {
                resetCurrentAudio();
                const nextVideo = placedVideoAds.find(
                  (video) => !playedAdsRef.current.has(video.id) && video.start >= videoDuration - 0.05,
                );
                if (nextVideo) {
                  resumeAfterAdRef.current = true;
                  pendingAdOffsetRef.current = 0;
                  setActiveVideoAdId(nextVideo.id);
                  updateProjectTime(nextVideo.timelineStart);
                } else {
                  setIsPlaying(false);
                  bgmAudioRef.current?.pause();
                }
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
                muted={volume === 0 || (activeVideoAd.track === "main" && isOriginalAudioMuted)}
                onTimeUpdate={(event) => {
                  const projectTime = activeVideoAd.timelineStart + event.currentTarget.currentTime;
                  updateProjectTime(projectTime);
                  syncBgm(projectTime, !event.currentTarget.paused);
                  if (activeVideoAd.track === "main") {
                    updateMediaSegments(event.currentTarget.currentTime, activeVideoAd.id, event.currentTarget.paused);
                  }
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={(event) => {
                  if (!event.currentTarget.ended && !resumeAfterAdRef.current) setIsPlaying(false);
                }}
                onEnded={() => {
                  playedAdsRef.current.add(activeVideoAd.id);
                  const shouldResume = resumeAfterAdRef.current;
                  const nextVideo = placedVideoAds.find(
                    (video) => !playedAdsRef.current.has(video.id) && Math.abs(video.start - activeVideoAd.start) < 0.001,
                  );
                  if (nextVideo) {
                    pendingAdOffsetRef.current = 0;
                    setActiveVideoAdId(nextVideo.id);
                    updateProjectTime(nextVideo.timelineStart);
                    return;
                  }
                  setActiveVideoAdId(null);
                  const mainVideo = videoRef.current;
                  if (mainVideo) {
                    mainVideo.currentTime = Math.min(videoDuration, activeVideoAd.start + 0.001);
                    if (activeVideoAd.start < videoDuration - 0.001) {
                      if (shouldResume) void mainVideo.play().catch(() => {});
                      else setIsPlaying(false);
                    } else {
                      resumeAfterAdRef.current = false;
                      setIsPlaying(false);
                      updateProjectTime(timelineDuration);
                      bgmAudioRef.current?.pause();
                    }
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
              {showSubtitles && activeSegment && (!activeVideoAd || activeVideoAd.track === "main") && (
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
            aria-label="Load videos"
          >
            <div className="preview-empty-icon"><Film size={25} strokeWidth={1.5} /></div>
            <div><p className="text-sm font-medium text-slate-300">Your video starts here</p>
            <p className="text-xs text-slate-400 mt-1.5">Load a video below to begin dubbing.</p></div>
          </button>
        )}
      </div>
      </div>

      <div className="monitor-controls flex flex-col gap-1">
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
              className="monitor-button monitor-button-play"
            >
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button
              onClick={restart}
              aria-label="Restart video"
              disabled={!videoUrl}
              className="monitor-button monitor-button-restart"
            >
              <SkipBack size={18} />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleShowSubtitles}
              disabled={!videoUrl}
              className={`monitor-button monitor-button-captions ${
                showSubtitles
                  ? "is-active"
                  : ""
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
                value={volume}
                onChange={(event) => setVolume(parseFloat(event.target.value))}
                className="w-16 h-1 bg-[var(--border-light)] rounded-[5px] appearance-none cursor-pointer opacity-50 group-hover:opacity-100 transition-opacity"
              />
              <button
                onClick={toggleOriginalAudio}
                aria-label={isOriginalAudioMuted ? "Unmute video audio" : "Mute video audio"}
                aria-pressed={isOriginalAudioMuted}
                title={isOriginalAudioMuted ? "Unmute video audio" : "Mute video audio (background music stays on)"}
                disabled={!videoUrl}
                className={`monitor-button monitor-button-audio ${isOriginalAudioMuted ? "is-muted" : ""}`}
              >
                {isOriginalAudioMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
