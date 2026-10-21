"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Sparkles, Square, Play, Volume2, VolumeX, Trash2, Video, Clapperboard } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { buildTimelineRulerMarks, parseTimeToSeconds, secondsToClock } from "@/lib/time";
import { mapSourceRangeToTimeline, placeVideoAds, subtractTimeRanges } from "@/lib/video-ads";
import type { SubtitleSegment } from "@/lib/types";

type DragMode = "move" | "resize-right" | "resize-track";

export default function Timeline() {
  const {
    segments,
    setSegments,
    updateSegment,
    videoDuration,
    timelineDuration,
    videoUrl,
    videoFile,
    selection,
    setSelection,
    isTranscribing,
    startTranscription,
    cancelTranscription,
    isGeneratingAudio,
    generateSelectedAudio,
    stopAudioGeneration,
    bgm,
    updateBgm,
    removeBgm,
    videoAds,
    loadVideoAd,
    updateVideoAd,
    removeVideoAd,
    clearVideoAds,
  } = useApp();

  const [zoom, setZoom] = useState(100);
  const [heights, setHeights] = useState({ v1: 44, v2: 44, t1: 44, a1: 44, a2: 44 });
  const [playhead, setPlayhead] = useState(0);
  const tracksRef = useRef<HTMLDivElement>(null);
  const videoAdInputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<SubtitleSegment[][]>([]);

  useEffect(() => {
    const video = document.querySelector("video");
    if (!video) return;
    const handler = () => setPlayhead(video.currentTime);
    const projectHandler = (event: Event) => setPlayhead((event as CustomEvent<number>).detail);
    video.addEventListener("timeupdate", handler);
    window.addEventListener("k2-project-timeupdate", projectHandler);
    return () => {
      video.removeEventListener("timeupdate", handler);
      window.removeEventListener("k2-project-timeupdate", projectHandler);
    };
  }, [videoUrl]);

  const selectedSegments = useMemo(
    () => segments.filter((segment) => selection.includes(`text-${segment.id}`) || selection.includes(`audio-${segment.id}`)),
    [segments, selection],
  );

  const placedVideoAds = useMemo(() => placeVideoAds(videoAds, videoDuration), [videoAds, videoDuration]);
  const adRanges = useMemo(
    () => placedVideoAds.map((ad) => ({ start: ad.timelineStart, end: ad.timelineEnd })),
    [placedVideoAds],
  );
  const mainVideoSlices = useMemo(
    () => subtractTimeRanges(0, timelineDuration, adRanges),
    [adRanges, timelineDuration],
  );

  const rulerMarks = useMemo(
    () => buildTimelineRulerMarks(timelineDuration, zoom),
    [timelineDuration, zoom],
  );

  const commitHistory = useCallback((snapshot: SubtitleSegment[]) => {
    historyRef.current = [...historyRef.current.slice(-49), snapshot.map((item) => ({ ...item }))];
  }, []);

  const beginDrag = useCallback(
    (
      event: React.MouseEvent,
      target: { type: "text" | "audio" | "bgm" | "video-ad"; id: string },
      mode: DragMode,
      track: "v1" | "v2" | "t1" | "a1" | "a2" = "t1",
    ) => {
      event.preventDefault();
      event.stopPropagation();
      const container = tracksRef.current;
      if (!container) return;
      const width = container.clientWidth;
      if (width === 0) return;

      const startX = event.clientX;
      const startY = event.clientY;
      const segment = segments.find((item) => item.id === target.id);
      const videoAd = videoAds.find((item) => item.id === target.id);
      const snapshot = segments.map((item) => ({ ...item }));

      const startValue =
        target.type === "audio"
          ? [parseTimeToSeconds(segment?.audioStart), parseTimeToSeconds(segment?.audioEnd)]
          : target.type === "text"
            ? [parseTimeToSeconds(segment?.textStart), parseTimeToSeconds(segment?.textEnd)]
            : [0, 0];
      const bgmStart = bgm.start;
      const adStart = videoAd?.start ?? 0;
      const adDuration = videoAd?.duration ?? 0;
      const baseHeight = heights[track];

      const onMove = (moveEvent: MouseEvent) => {
        const deltaX = moveEvent.clientX - startX;
        const deltaSeconds = (deltaX / width) * (timelineDuration || 0);

        if (mode === "resize-track") {
          const deltaY = moveEvent.clientY - startY;
          setHeights((prev) => ({ ...prev, [track]: Math.max(28, baseHeight + deltaY) }));
          return;
        }

        if (target.type === "bgm") {
          if (mode === "move") {
            updateBgm({ start: Math.max(0, Math.min(timelineDuration, bgmStart + deltaSeconds)) });
          }
          return;
        }

        if (target.type === "video-ad" && videoAd) {
          if (mode === "move") {
            updateVideoAd(videoAd.id, { start: Math.max(0, Math.min(videoDuration, adStart + deltaSeconds)) });
          } else if (mode === "resize-right") {
            updateVideoAd(videoAd.id, {
              duration: Math.max(0.1, Math.min(videoAd.sourceDuration, adDuration + deltaSeconds)),
            });
          }
          return;
        }

        const [origStart, origEnd] = startValue;
        if (mode === "move") {
          let newStart = origStart + deltaSeconds;
          let newEnd = origEnd + deltaSeconds;
          if (newStart < 0) {
            newEnd -= newStart;
            newStart = 0;
          }
          if (newEnd > videoDuration) {
            newStart -= newEnd - videoDuration;
            newEnd = videoDuration;
          }
          newStart = Math.max(0, newStart);

          if (target.type === "audio") {
            updateSegment(target.id, { audioStart: newStart.toFixed(2), audioEnd: newEnd.toFixed(2) });
          } else {
            updateSegment(target.id, {
              textStart: newStart.toFixed(2),
              textEnd: newEnd.toFixed(2),
              audioStart: newStart.toFixed(2),
              audioEnd: newEnd.toFixed(2),
            });
          }
        } else if (mode === "resize-right") {
          const newEnd = Math.max(origStart + 0.1, Math.min(videoDuration, origEnd + deltaSeconds));
          if (target.type === "audio") {
            updateSegment(target.id, { audioEnd: newEnd.toFixed(2) });
          } else {
            updateSegment(target.id, {
              textEnd: newEnd.toFixed(2),
              audioEnd: newEnd.toFixed(2),
            });
          }
        }
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        commitHistory(snapshot);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [segments, videoAds, placedVideoAds, bgm.start, heights, videoDuration, timelineDuration, updateSegment, updateBgm, updateVideoAd, commitHistory],
  );

  const applySpeed = (speed: number) => {
    if (Number.isNaN(speed)) return;
    setSegments((prev) =>
      prev.map((segment) => {
        if (!selectedSegments.some((item) => item.id === segment.id)) return segment;
        let audioEnd = parseTimeToSeconds(segment.audioEnd);
        if (segment.baseAudioDuration) {
          audioEnd = parseFloat(
            (
              parseTimeToSeconds(segment.audioStart) +
              segment.baseAudioDuration / speed
            ).toFixed(2),
          );
        }
        return { ...segment, speed, audioEnd: String(audioEnd) };
      }),
    );
  };

  const seekTo = (event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest(".track-block")) return;
    const container = tracksRef.current;
    const video = document.querySelector("video");
    if (!container || !video || timelineDuration <= 0) return;
    const rect = container.getBoundingClientRect();
    const time = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * timelineDuration;
    window.dispatchEvent(new CustomEvent("k2-project-seek", { detail: time }));
  };

  const renderTextBlocks = () =>
    segments.flatMap((segment) => {
      if (videoDuration <= 0) return null;
      const segmentStart = parseTimeToSeconds(segment.textStart);
      const segmentEnd = parseTimeToSeconds(segment.textEnd);
      const selected = selection.includes(`text-${segment.id}`);
      return mapSourceRangeToTimeline(segmentStart, segmentEnd, videoAds, videoDuration).map((visible, fragmentIndex) => (
        <div
          key={`${segment.id}-${fragmentIndex}`}
          className={`track-block absolute rounded-[5px] border text-[10px] text-white px-2 flex items-center overflow-hidden whitespace-nowrap font-khmer cursor-move select-none ${
            selected ? "bg-[var(--accent-primary)] border-white/60" : "bg-indigo-600/70 border-[var(--border-light)]"
          }`}
          style={{ left: `${(visible.start / timelineDuration) * 100}%`, width: `${Math.max(((visible.end - visible.start) / timelineDuration) * 100, 0.15)}%`, top: 4, bottom: 4 }}
          title={`${segment.text} · shifted around inserted video ads`}
          onMouseDown={(event) => {
            beginDrag(event, { type: "text", id: segment.id }, "move", "t1");
          }}
        >
          {segment.text}
          {Math.abs(visible.end - segmentEnd) < 0.001 && (
            <div
              className="absolute right-0 top-0 bottom-0 w-2 cursor-e-resize hover:bg-white/40 z-30 transition-colors"
              onMouseDown={(event) => beginDrag(event, { type: "text", id: segment.id }, "resize-right", "t1")}
            />
          )}
        </div>
      ));
    });

  const renderAudioBlocks = () =>
    segments.flatMap((segment) => {
      if (videoDuration <= 0 || segment.audioStatus === "idle") return null;
      const segmentStart = parseTimeToSeconds(segment.audioStart);
      const segmentEnd = parseTimeToSeconds(segment.audioEnd);
      return mapSourceRangeToTimeline(segmentStart, segmentEnd, videoAds, videoDuration).map((visible, fragmentIndex) => (
        <div
          key={`audio-${segment.id}-${fragmentIndex}`}
          className={`track-block absolute rounded-[5px] border text-[10px] text-white px-2 flex items-center overflow-hidden whitespace-nowrap cursor-move select-none ${
            segment.audioStatus === "generating"
              ? "bg-[var(--accent-primary)] bg-opacity-50 animate-pulse"
              : "bg-emerald-600/70 border-[var(--border-light)]"
          }`}
          style={{ left: `${(visible.start / timelineDuration) * 100}%`, width: `${Math.max(((visible.end - visible.start) / timelineDuration) * 100, 0.15)}%`, top: 4, bottom: 4 }}
          onMouseDown={(event) => beginDrag(event, { type: "audio", id: segment.id }, "move", "a1")}
        >
          {segment.audioStatus === "generating" && <Loader2 size={12} className="mr-1 animate-spin" />}
          <span className="font-mono text-[9px]">{(segment.speed || 1).toFixed(1)}x</span>
          {Math.abs(visible.end - segmentEnd) < 0.001 && (
            <div
              className="absolute right-0 top-0 bottom-0 w-2 cursor-e-resize hover:bg-white/40 z-30 transition-colors"
              onMouseDown={(event) => beginDrag(event, { type: "audio", id: segment.id }, "resize-right", "a1")}
            />
          )}
        </div>
      ));
    });

  return (
    <div className="timeline-panel studio-panel flex flex-col shrink-0 z-20 overflow-hidden">
      <div className="timeline-toolbar flex flex-wrap gap-3 items-center justify-between px-2 py-2 border-b border-[var(--border-color)] shrink-0">
        <div className="flex items-center gap-4 text-xs">
          <span className="font-semibold text-[var(--text-bright)]">Timeline</span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">{secondsToClock(timelineDuration)}</span>
          <div className="h-4 w-px bg-[var(--border-light)]" />
          <div className="flex items-center gap-2">
            <span className="text-[var(--text-secondary)]">Zoom:</span>
            <input
              type="range"
              aria-label="Timeline zoom"
              min="100"
              max="1000"
              className="w-24"
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
            <span className="text-[10px] text-[var(--text-muted)] font-mono w-8">{zoom}%</span>
          </div>
          {selectedSegments.length > 0 && (
            <div className="flex items-center gap-2 ml-2 pl-4 border-l border-[var(--border-light)]">
              <span className="text-[var(--text-secondary)] font-medium">Speed:</span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="2.5"
                value={selectedSegments[0]?.speed || 1}
                onChange={(event) => applySpeed(parseFloat(event.target.value))}
                className="bg-[var(--bg-base)] border border-[var(--border-light)] text-[var(--text-primary)] px-2 py-0.5 rounded-[5px] text-xs w-14 outline-none focus:border-[var(--accent-primary)] text-center"
              />
              <span className="text-[var(--text-muted)] font-mono">x</span>
              {selectedSegments.length > 1 && (
                <span className="text-[10px] text-[var(--accent-text)] ml-1">({selectedSegments.length} items)</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={videoAdInputRef}
            type="file"
            accept="video/*,.mp4,.m4v,.mov,.webm,.avi,.mkv"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void loadVideoAd(file, playhead);
              event.target.value = "";
            }}
          />
          <button
            onClick={() => videoAdInputRef.current?.click()}
            disabled={!videoUrl || isTranscribing}
            className="px-3 py-1.5 rounded-[5px] text-xs transition-colors shadow-lg flex items-center gap-2 disabled:opacity-50 text-white bg-emerald-600 hover:brightness-110"
          >
            <Clapperboard size={18} />Video Ads
          </button>
          <button
            onClick={() => (isTranscribing ? cancelTranscription() : void startTranscription())}
            disabled={!isTranscribing && !videoUrl}
            className={`px-3 py-1.5 rounded-[5px] text-xs transition-colors shadow-lg flex items-center gap-2 disabled:opacity-50 text-white ${
              isTranscribing ? "bg-red-600 hover:brightness-110" : "bg-emerald-600 hover:brightness-110"
            }`}
          >
            {isTranscribing ? <Square size={18} className="fill-current" /> : <Sparkles size={18} />}
            {isTranscribing ? "Stop Transcribing" : "Transcribe"}
          </button>
          <button
            onClick={() => (isGeneratingAudio ? stopAudioGeneration() : void generateSelectedAudio())}
            disabled={!isGeneratingAudio && selectedSegments.length === 0}
            className={`px-3 py-1.5 rounded-[5px] text-xs transition-colors shadow-lg flex items-center gap-2 disabled:opacity-50 text-white ${
              isGeneratingAudio ? "bg-red-600 hover:brightness-110" : "bg-[var(--accent-primary)] hover:brightness-110"
            }`}
          >
            {isGeneratingAudio ? <Square size={18} className="fill-current" /> : <Play size={18} />}
            {isGeneratingAudio ? "Stop Generation" : "Generate Audio"}
          </button>
        </div>
      </div>

      <div className="timeline-tracks overflow-auto bg-[var(--bg-base)] custom-scrollbar relative">
        <div className="h-full relative min-w-full" style={{ width: `${zoom}%` }} ref={tracksRef} onMouseDown={seekTo}>
          <div className="absolute top-0 left-0 right-0 h-6 border-b border-[var(--border-color)] bg-[var(--bg-panel)] pointer-events-none z-10 ruler-bg">
            {rulerMarks.map((mark) => (
              <div
                key={mark}
                className="absolute bottom-0 h-2 border-l border-[var(--border-light)] text-[9px] text-[var(--text-muted)] font-mono"
                style={{ left: timelineDuration > 0 ? `${(mark / timelineDuration) * 100}%` : "0%" }}
              >
                <span className="absolute -top-4 -left-3 select-none">{secondsToClock(mark)}</span>
              </div>
            ))}
          </div>

          <div
            className="absolute top-0 bottom-0 w-px bg-red-500 z-30 pointer-events-none"
            style={{ left: timelineDuration > 0 ? `${(playhead / timelineDuration) * 100}%` : "0%" }}
          >
            <div className="absolute -top-1 -left-1.5 w-0 h-0 border-l-[6px] border-r-[6px] border-t-[8px] border-transparent border-t-red-500" />
          </div>

          <div className="pt-8 px-2 pb-4 flex flex-col gap-2 relative z-20 min-h-full">
            {videoUrl && (
              <div
                className="bg-[var(--bg-panel)] rounded-[5px] border border-[var(--border-color)] flex items-center relative group shrink-0"
                style={{ height: heights.v1 }}
              >
                <div className="absolute left-2 text-[10px] text-[var(--text-secondary)] font-medium z-30 bg-[var(--bg-base)] px-1 rounded-[5px] shadow-md flex items-center gap-1">
                  V1 <Video size={10} />
                </div>
                {mainVideoSlices.map((slice, index) => (
                  <div
                    key={`${slice.start}-${slice.end}`}
                    className="track-block absolute rounded-[5px] border border-sky-400/40 bg-sky-700/65 text-[10px] text-white px-2 flex items-center overflow-hidden whitespace-nowrap select-none"
                    style={{
                      left: `${(slice.start / timelineDuration) * 100}%`,
                      width: `${((slice.end - slice.start) / timelineDuration) * 100}%`,
                      top: 4,
                      bottom: 4,
                    }}
                    title={`Main video · ${secondsToClock(slice.start)}–${secondsToClock(slice.end)}`}
                  >
                    <span className="truncate">{index === 0 ? videoFile?.name || "Main video" : "Main video"}</span>
                  </div>
                ))}
                <div
                  className="absolute bottom-0 left-0 right-0 h-1 cursor-s-resize hover:bg-[var(--accent-primary)] z-40 transition-colors"
                  onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAds[0]?.id || "__track__" }, "resize-track", "v1")}
                />
              </div>
            )}

            {videoAds.length > 0 && (
              <div
                className="bg-[var(--bg-panel)] rounded-[5px] border border-[var(--border-color)] flex items-center relative group shrink-0"
                style={{ height: heights.v2 }}
              >
                <div className="absolute left-2 text-[10px] text-[var(--text-secondary)] font-medium z-30 bg-[var(--bg-base)] px-1 rounded-[5px] shadow-md flex items-center gap-1">
                  V2 Ads
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      clearVideoAds();
                    }}
                    className="hover:text-red-500 text-[var(--text-muted)] transition-colors"
                    title="Remove all video ads"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                {timelineDuration > 0 && placedVideoAds.map((videoAd) => (
                    <div
                      key={videoAd.id}
                      className="track-block absolute rounded-[5px] border text-[10px] text-white px-2 flex items-center gap-1.5 overflow-hidden whitespace-nowrap bg-orange-600/80 border-orange-300/50 cursor-move select-none"
                      style={{
                        left: `${(videoAd.timelineStart / timelineDuration) * 100}%`,
                        width: `${Math.max((videoAd.duration / timelineDuration) * 100, 0.5)}%`,
                        top: 4,
                        bottom: 4,
                      }}
                      onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAd.id }, "move", "v2")}
                      title={`${videoAd.name} · ${secondsToClock(videoAd.duration)}`}
                    >
                      <Video size={11} className="shrink-0" />
                      <span className="truncate pr-6">{videoAd.name}</span>
                      <button
                        type="button"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-[5px] bg-black/35 text-white/80 hover:bg-red-600 hover:text-white z-40"
                        aria-label={`Remove ${videoAd.name}`}
                        title="Remove video ad"
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          removeVideoAd(videoAd.id);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                      <div
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-e-resize hover:bg-white/40 z-30 transition-colors"
                        onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAd.id }, "resize-right", "v2")}
                      />
                    </div>
                  ))}
                <div
                  className="absolute bottom-0 left-0 right-0 h-1 cursor-s-resize hover:bg-[var(--accent-primary)] z-40 transition-colors"
                  onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAds[0].id }, "resize-track", "v2")}
                />
              </div>
            )}

            <div
              className="bg-[var(--bg-panel)] rounded-[5px] border border-[var(--border-color)] flex items-center relative group shrink-0"
              style={{ height: heights.t1 }}
            >
              <div className="absolute left-2 text-[10px] text-[var(--text-secondary)] font-medium z-30 bg-[var(--bg-base)] px-1 rounded-[5px] shadow-md flex items-center gap-1">
                T1
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    if (segments.length !== 0 && window.confirm("Clear all subtitles from T1 track?")) {
                      commitHistory(segments);
                      setSegments([]);
                    }
                  }}
                  className="hover:text-red-500 text-[var(--text-muted)] transition-colors"
                  title="Clear T1 subtitle track"
                >
                  <Trash2 size={10} />
                </button>
              </div>
              {renderTextBlocks()}
              <div
                className="absolute bottom-0 left-0 right-0 h-1 cursor-s-resize hover:bg-[var(--accent-primary)] z-40 transition-colors"
                onMouseDown={(event) => beginDrag(event, { type: "text", id: "__track__" }, "resize-track", "t1")}
              />
            </div>

            <div
              className="bg-[var(--bg-panel)] rounded-[5px] border border-[var(--border-color)] flex items-center relative group shrink-0"
              style={{ height: heights.a1 }}
            >
              <div className="absolute left-2 text-[10px] text-[var(--text-secondary)] font-medium z-30 bg-[var(--bg-base)] px-1 rounded-[5px] shadow-md flex items-center gap-1">
                A1
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    if (segments.some((segment) => segment.audioUrl) && window.confirm("Clear all generated audio from A1 track?")) {
                      commitHistory(segments);
                      setSegments((prev) =>
                        prev.map((segment) => ({
                          ...segment,
                          audioStatus: "idle",
                          audioUrl: null,
                          audioStart: segment.textStart,
                          audioEnd: segment.textEnd,
                        })),
                      );
                    }
                  }}
                  className="hover:text-red-500 text-[var(--text-muted)] transition-colors"
                  title="Clear A1 audio track"
                >
                  <Trash2 size={10} />
                </button>
              </div>
              {renderAudioBlocks()}
              <div
                className="absolute bottom-0 left-0 right-0 h-1 cursor-s-resize hover:bg-[var(--accent-primary)] z-40 transition-colors"
                onMouseDown={(event) => beginDrag(event, { type: "audio", id: "__track__" }, "resize-track", "a1")}
              />
            </div>

            {bgm.src && (
              <div
                className="bg-[var(--bg-panel)] rounded-[5px] border border-[var(--border-color)] flex items-center relative group shrink-0"
                style={{ height: heights.a2 }}
              >
                <div className="absolute left-2 text-[10px] text-[var(--text-secondary)] font-medium z-30 bg-[var(--bg-base)] px-1 rounded-[5px] shadow-md flex items-center gap-1">
                  A2
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      updateBgm({ isMuted: !bgm.isMuted });
                    }}
                    className="hover:text-[var(--text-bright)]"
                    title={bgm.isMuted ? "Unmute BGM" : "Mute BGM"}
                  >
                    {bgm.isMuted ? <VolumeX size={10} className="text-red-400" /> : <Volume2 size={10} />}
                  </button>
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      if (window.confirm("Remove background music track?")) removeBgm();
                    }}
                    className="hover:text-red-500 text-[var(--text-muted)] transition-colors"
                    title="Remove A2 BGM track"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                {timelineDuration > 0 && (
                  <div
                    className="track-block absolute rounded-[5px] border text-[10px] text-white px-2 flex items-center overflow-hidden whitespace-nowrap bg-purple-600/70 border-[var(--border-light)] cursor-move select-none"
                    style={{
                      left: `${(bgm.start / timelineDuration) * 100}%`,
                      width: `${Math.max(((bgm.duration || timelineDuration - bgm.start) / timelineDuration) * 100, 1)}%`,
                      top: 4,
                      bottom: 4,
                    }}
                    onMouseDown={(event) => beginDrag(event, { type: "bgm", id: "bgm" }, "move", "a2")}
                  >
                    {bgm.name}
                  </div>
                )}
                <div
                  className="absolute bottom-0 left-0 right-0 h-1 cursor-s-resize hover:bg-[var(--accent-primary)] z-40 transition-colors"
                  onMouseDown={(event) => beginDrag(event, { type: "bgm", id: "bgm" }, "resize-track", "a2")}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
