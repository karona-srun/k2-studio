"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Captions, Clock3, Loader2, Music2, Sparkles, Play, Volume2, VolumeX, Trash2, Video, Clapperboard, ZoomIn } from "lucide-react";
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
    transcriptionProgress,
    transcriptionStatus,
    startTranscription,
    cancelTranscription,
    isGeneratingAudio,
    audioGenerationProgress,
    generateSelectedAudio,
    stopAudioGeneration,
    bgm,
    updateBgm,
    removeBgm,
    videoAds,
    loadVideoAds,
    updateVideoAd,
    removeVideoAd,
    clearVideoAds,
  } = useApp();

  const [zoom, setZoom] = useState(100);
  const [heights, setHeights] = useState({ v1: 44, v2: 44, t1: 44, a1: 44, a2: 44 });
  const [playhead, setPlayhead] = useState(0);
  const [selectedMainVideoIds, setSelectedMainVideoIds] = useState<string[]>([]);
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

  const toggleMainVideoSelection = useCallback((sourceId: string) => {
    setSelectedMainVideoIds((previous) => previous.includes(sourceId)
      ? previous.filter((id) => id !== sourceId)
      : [...previous, sourceId]);
  }, []);

  useEffect(() => {
    const available = new Set(["primary", ...videoAds.filter((video) => video.track === "main").map((video) => video.id)]);
    setSelectedMainVideoIds((previous) => previous.filter((id) => available.has(id)));
  }, [videoAds, videoUrl]);

  const placedVideoAds = useMemo(() => placeVideoAds(videoAds, videoDuration), [videoAds, videoDuration]);
  const placedMainVideos = useMemo(
    () => placedVideoAds.filter((video) => video.track === "main"),
    [placedVideoAds],
  );
  const placedAdVideos = useMemo(
    () => placedVideoAds.filter((video) => video.track === "ad"),
    [placedVideoAds],
  );
  const adRanges = useMemo(
    () => placedVideoAds.map((ad) => ({ start: ad.timelineStart, end: ad.timelineEnd })),
    [placedVideoAds],
  );
  const mainVideoSlices = useMemo(
    () => subtractTimeRanges(0, timelineDuration, adRanges),
    [adRanges, timelineDuration],
  );
  const getSegmentRanges = useCallback((segment: SubtitleSegment, start: number, end: number) => {
    if (segment.sourceVideoId) {
      const sourceVideo = placedMainVideos.find((video) => video.id === segment.sourceVideoId);
      if (!sourceVideo) return [];
      return [{
        start: sourceVideo.timelineStart + Math.max(0, start),
        end: sourceVideo.timelineStart + Math.min(sourceVideo.duration, end),
      }];
    }
    return mapSourceRangeToTimeline(start, end, videoAds, videoDuration);
  }, [placedMainVideos, videoAds, videoDuration]);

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
      const gutter = parseFloat(getComputedStyle(container).getPropertyValue("--timeline-gutter")) || 128;
      const width = container.clientWidth - gutter;
      if (width === 0) return;

      const startX = event.clientX;
      const startY = event.clientY;
      const segment = segments.find((item) => item.id === target.id);
      const videoAd = videoAds.find((item) => item.id === target.id);
      const segmentDuration = segment?.sourceVideoId
        ? videoAds.find((video) => video.id === segment.sourceVideoId)?.sourceDuration ?? videoDuration
        : videoDuration;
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
          if (newEnd > segmentDuration) {
            newStart -= newEnd - segmentDuration;
            newEnd = segmentDuration;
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
          const newEnd = Math.max(origStart + 0.1, Math.min(segmentDuration, origEnd + deltaSeconds));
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
    if ((event.target as HTMLElement).closest(".track-block, .timeline-track-label")) return;
    const container = tracksRef.current;
    const video = document.querySelector("video");
    if (!container || !video || timelineDuration <= 0) return;
    const rect = container.getBoundingClientRect();
    const gutter = parseFloat(getComputedStyle(container).getPropertyValue("--timeline-gutter")) || 128;
    const time = Math.max(0, Math.min(1, (event.clientX - rect.left - gutter) / (rect.width - gutter))) * timelineDuration;
    window.dispatchEvent(new CustomEvent("k2-project-seek", { detail: time }));
  };

  const renderTextBlocks = () =>
    segments.flatMap((segment) => {
      if (videoDuration <= 0) return null;
      const segmentStart = parseTimeToSeconds(segment.textStart);
      const segmentEnd = parseTimeToSeconds(segment.textEnd);
      const selected = selection.includes(`text-${segment.id}`);
      const ranges = getSegmentRanges(segment, segmentStart, segmentEnd);
      return ranges.map((visible, fragmentIndex) => (
        <div
          key={`${segment.id}-${fragmentIndex}`}
          className={`track-block timeline-clip timeline-clip-subtitle font-khmer ${
            selected ? "timeline-clip-selected" : ""
          } ${
            isTranscribing ? "timeline-clip-transcription-result" : ""
          }`}
          style={{ left: `${(visible.start / timelineDuration) * 100}%`, width: `${Math.max(((visible.end - visible.start) / timelineDuration) * 100, 0.15)}%`, top: 4, bottom: 4 }}
          title={`${segment.text} · shifted around inserted video ads`}
          onMouseDown={(event) => {
            beginDrag(event, { type: "text", id: segment.id }, "move", "t1");
          }}
        >
          {segment.text}
          {fragmentIndex === ranges.length - 1 && (
            <div
              className="timeline-clip-resize"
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
      const ranges = getSegmentRanges(segment, segmentStart, segmentEnd);
      return ranges.map((visible, fragmentIndex) => (
        <div
          key={`audio-${segment.id}-${fragmentIndex}`}
          className={`track-block timeline-clip timeline-clip-audio ${
            segment.audioStatus === "generating"
              ? "timeline-clip-generating animate-pulse"
              : ""
          }`}
          style={{ left: `${(visible.start / timelineDuration) * 100}%`, width: `${Math.max(((visible.end - visible.start) / timelineDuration) * 100, 0.15)}%`, top: 4, bottom: 4 }}
          onMouseDown={(event) => beginDrag(event, { type: "audio", id: segment.id }, "move", "a1")}
        >
          {segment.audioStatus === "generating" && <Loader2 size={12} className="mr-1 animate-spin" />}
          <span className="font-mono text-[9px]">{(segment.speed || 1).toFixed(1)}x</span>
          {fragmentIndex === ranges.length - 1 && (
            <div
              className="timeline-clip-resize"
              onMouseDown={(event) => beginDrag(event, { type: "audio", id: segment.id }, "resize-right", "a1")}
            />
          )}
        </div>
      ));
    });

  return (
    <div className="timeline-panel studio-panel flex flex-col shrink-0 z-20 overflow-hidden">
      <div className="timeline-toolbar shrink-0">
        <div className="timeline-toolbar-main">
          <div className="timeline-heading">
            <span className="timeline-heading-icon"><Clapperboard size={15} /></span>
            <div>
              <strong>Timeline</strong>
              <span>{segments.length} subtitle{segments.length === 1 ? "" : "s"} · {videoAds.length + (videoUrl ? 1 : 0)} video clip{videoAds.length + (videoUrl ? 1 : 0) === 1 ? "" : "s"}</span>
            </div>
          </div>

          <div className="timeline-status">
            <Clock3 size={13} />
            <span className="timeline-current-time">{secondsToClock(playhead)}</span>
            <span className="timeline-time-divider">/</span>
            <span>{secondsToClock(timelineDuration)}</span>
          </div>

          <div className="timeline-control-group">
            <ZoomIn size={13} />
            <span>Zoom</span>
            <input
              type="range"
              aria-label="Timeline zoom"
              min="100"
              max="1000"
              className="timeline-zoom"
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
            <output>{zoom}%</output>
          </div>

          {selectedSegments.length > 0 && (
            <div className="timeline-control-group timeline-speed-control">
              <AudioLines size={13} />
              <span>Speed</span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="2.5"
                value={selectedSegments[0]?.speed || 1}
                onChange={(event) => applySpeed(parseFloat(event.target.value))}
                className="timeline-speed-input"
              />
              {selectedSegments.length > 1 && (
                <span className="timeline-selection-count">{selectedSegments.length} selected</span>
              )}
            </div>
          )}
        </div>

        <div className="timeline-actions">
          <input
            ref={videoAdInputRef}
            type="file"
            accept="video/*,.mp4,.m4v,.mov,.webm,.avi,.mkv"
            multiple
            className="hidden"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              if (files.length > 0) void loadVideoAds(files, playhead);
              event.target.value = "";
            }}
          />
          <button
            onClick={() => videoAdInputRef.current?.click()}
            disabled={!videoUrl || isTranscribing}
            className="timeline-action timeline-action-video"
          >
            <Clapperboard size={15} /><span>Video Ads</span>
          </button>
          <button
            type="button"
            onClick={() => (isTranscribing ? cancelTranscription() : void startTranscription(selectedMainVideoIds))}
            disabled={!isTranscribing && !videoUrl}
            className={`timeline-action timeline-action-transcribe ${isTranscribing ? "timeline-action-running" : ""}`}
            data-busy={isTranscribing}
            aria-busy={isTranscribing}
            aria-label={isTranscribing ? "Stop transcription" : selectedMainVideoIds.length > 0 ? "Transcribe selected main videos" : "Transcribe all main videos"}
            title={isTranscribing ? "Transcribing… Click to stop" : selectedMainVideoIds.length > 0 ? "Transcribe selected main video clips" : "Transcribe all main video clips"}
          >
            {isTranscribing ? (
              <span className="timeline-loading-indicator" aria-hidden="true"><Loader2 size={16} className="timeline-loader-icon" /></span>
            ) : <Sparkles size={15} />}
            <span aria-live="polite">{isTranscribing
              ? `Transcribing ${Math.min(transcriptionProgress.completed + 1, transcriptionProgress.total)}/${transcriptionProgress.total} · Stop`
              : selectedMainVideoIds.length > 0 ? `Transcribe (${selectedMainVideoIds.length})` : "Transcribe All"}</span>
          </button>
          <button
            type="button"
            onClick={() => (isGeneratingAudio ? stopAudioGeneration() : void generateSelectedAudio(selectedMainVideoIds))}
            disabled={!isGeneratingAudio && segments.length === 0}
            className={`timeline-action timeline-action-generate ${isGeneratingAudio ? "timeline-action-running" : ""}`}
            data-busy={isGeneratingAudio}
            aria-busy={isGeneratingAudio}
            aria-label={isGeneratingAudio ? "Stop audio generation" : selectedMainVideoIds.length > 0 ? "Generate audio for selected main videos" : selectedSegments.length > 0 ? "Generate selected audio" : "Generate all audio"}
            title={isGeneratingAudio ? "Generating audio… Click to stop" : selectedMainVideoIds.length > 0 ? "Generate audio again for the selected main video clips" : selectedSegments.length > 0 ? "Generate selected audio" : "Generate all audio"}
          >
            {isGeneratingAudio ? (
              <span className="timeline-loading-indicator" aria-hidden="true"><Loader2 size={16} className="timeline-loader-icon" /></span>
            ) : <Play size={15} />}
            <span aria-live="polite">{isGeneratingAudio
              ? `Generating ${audioGenerationProgress.completed}/${audioGenerationProgress.total}`
              : selectedMainVideoIds.length > 0 ? `Generate Audio (${selectedMainVideoIds.length})` : selectedSegments.length > 0 ? "Generate Audio" : "Generate All Audio"}</span>
          </button>
        </div>
      </div>

      <div className="timeline-tracks overflow-auto bg-[var(--bg-base)] custom-scrollbar relative">
        <div className="h-full relative min-w-full" style={{ width: `${zoom}%` }} ref={tracksRef} onMouseDown={seekTo}>
          <div className="timeline-ruler">
            <div className="timeline-ruler-gutter"><span>TRACKS</span></div>
            <div className="timeline-ruler-scale ruler-bg">
              {rulerMarks.map((mark) => (
                <div
                  key={mark}
                  className="timeline-ruler-mark"
                  style={{ left: timelineDuration > 0 ? `${(mark / timelineDuration) * 100}%` : "0%" }}
                >
                  <span>{secondsToClock(mark)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="timeline-playhead-area">
            <div
              className="timeline-playhead"
              style={{ left: timelineDuration > 0 ? `${(playhead / timelineDuration) * 100}%` : "0%" }}
            >
              <div className="timeline-playhead-handle" />
            </div>
          </div>

          <div className="timeline-lanes">
            {videoUrl && (
              <div
                className="timeline-track timeline-track-video group"
                style={{ height: heights.v1 }}
              >
                <div className="timeline-track-label timeline-track-label-video">
                  <Video size={12} /><strong>V1</strong><span>Main video</span>
                </div>
                <div className="timeline-track-content">
                  {mainVideoSlices.map((slice, index) => (
                  <div
                    key={`${slice.start}-${slice.end}`}
                    className={`track-block timeline-clip timeline-clip-main ${selectedMainVideoIds.includes("primary") ? "timeline-clip-selected" : ""}`}
                    style={{
                      left: `${(slice.start / timelineDuration) * 100}%`,
                      width: `${((slice.end - slice.start) / timelineDuration) * 100}%`,
                      top: 4,
                      bottom: 4,
                    }}
                    title={`Main video · ${secondsToClock(slice.start)}–${secondsToClock(slice.end)}`}
                    role="button"
                    aria-pressed={selectedMainVideoIds.includes("primary")}
                    tabIndex={0}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleMainVideoSelection("primary");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleMainVideoSelection("primary");
                      }
                    }}
                  >
                    <span className="truncate">{index === 0 ? videoFile?.name || "Main video" : "Main video"}</span>
                  </div>
                  ))}
                  {placedMainVideos.map((video) => (
                  <div
                    key={video.id}
                    className={`track-block timeline-clip timeline-clip-main timeline-clip-main-secondary ${selectedMainVideoIds.includes(video.id) ? "timeline-clip-selected" : ""}`}
                    style={{
                      left: `${(video.timelineStart / timelineDuration) * 100}%`,
                      width: `${Math.max((video.duration / timelineDuration) * 100, 0.5)}%`,
                      top: 4,
                      bottom: 4,
                    }}
                    title={`${video.name} · ${secondsToClock(video.duration)}`}
                    role="button"
                    aria-pressed={selectedMainVideoIds.includes(video.id)}
                    tabIndex={0}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleMainVideoSelection(video.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleMainVideoSelection(video.id);
                      }
                    }}
                  >
                    <Video size={11} className="shrink-0" />
                    <span className="truncate pr-6">{video.name}</span>
                    <button
                      type="button"
                      className="timeline-clip-remove"
                      aria-label={`Remove ${video.name}`}
                      title="Remove main video"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        removeVideoAd(video.id);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                  ))}
                </div>
                <div
                  className="timeline-track-resize"
                  onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAds[0]?.id || "__track__" }, "resize-track", "v1")}
                />
              </div>
            )}

            {placedAdVideos.length > 0 && (
              <div
                className="timeline-track timeline-track-ad group"
                style={{ height: heights.v2 }}
              >
                <div className="timeline-track-label timeline-track-label-ad">
                  <Clapperboard size={12} /><strong>V2</strong><span>Video ads</span>
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      clearVideoAds();
                    }}
                    className="timeline-track-action hover:text-red-500"
                    title="Remove all video ads"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                <div className="timeline-track-content">
                  {timelineDuration > 0 && placedAdVideos.map((videoAd) => (
                    <div
                      key={videoAd.id}
                      className="track-block timeline-clip timeline-clip-ad"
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
                        className="timeline-clip-remove"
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
                        className="timeline-clip-resize"
                        onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: videoAd.id }, "resize-right", "v2")}
                      />
                    </div>
                  ))}
                </div>
                <div
                  className="timeline-track-resize"
                  onMouseDown={(event) => beginDrag(event, { type: "video-ad", id: placedAdVideos[0].id }, "resize-track", "v2")}
                />
              </div>
            )}

            <div
              className="timeline-track timeline-track-subtitle group"
              style={{ height: heights.t1 }}
            >
              <div className="timeline-track-label timeline-track-label-subtitle">
                {isTranscribing ? <Loader2 size={12} className="timeline-loader-icon" /> : <Captions size={12} />}
                <strong>T1</strong><span>{isTranscribing ? `${segments.length} results` : "Khmer subtitles"}</span>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    if (segments.length !== 0 && window.confirm("Clear all subtitles from T1 track?")) {
                      commitHistory(segments);
                      setSegments([]);
                    }
                  }}
                  className="timeline-track-action hover:text-red-500"
                  title="Clear T1 subtitle track"
                >
                  <Trash2 size={10} />
                </button>
              </div>
              <div className="timeline-track-content">{renderTextBlocks()}</div>
              <div
                className="timeline-track-resize"
                onMouseDown={(event) => beginDrag(event, { type: "text", id: "__track__" }, "resize-track", "t1")}
              />
            </div>

            <div
              className="timeline-track timeline-track-audio group"
              style={{ height: heights.a1 }}
            >
              <div className="timeline-track-label timeline-track-label-audio">
                <AudioLines size={12} /><strong>A1</strong><span>Generated voice</span>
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
                  className="timeline-track-action hover:text-red-500"
                  title="Clear A1 audio track"
                >
                  <Trash2 size={10} />
                </button>
              </div>
              <div className="timeline-track-content">{renderAudioBlocks()}</div>
              <div
                className="timeline-track-resize"
                onMouseDown={(event) => beginDrag(event, { type: "audio", id: "__track__" }, "resize-track", "a1")}
              />
            </div>

            {bgm.src && (
              <div
                className="timeline-track timeline-track-bgm group"
                style={{ height: heights.a2 }}
              >
                <div className="timeline-track-label timeline-track-label-bgm">
                  <Music2 size={12} /><strong>A2</strong><span>Background music</span>
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      updateBgm({ isMuted: !bgm.isMuted });
                    }}
                    className="timeline-track-action hover:text-[var(--text-bright)]"
                    title={bgm.isMuted ? "Unmute BGM" : "Mute BGM"}
                  >
                    {bgm.isMuted ? <VolumeX size={10} className="text-red-400" /> : <Volume2 size={10} />}
                  </button>
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      if (window.confirm("Remove background music track?")) removeBgm();
                    }}
                    className="timeline-track-action hover:text-red-500"
                    title="Remove A2 BGM track"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                <div className="timeline-track-content">
                  {timelineDuration > 0 && (
                  <div
                    className="track-block timeline-clip timeline-clip-bgm"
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
                </div>
                <div
                  className="timeline-track-resize"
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
