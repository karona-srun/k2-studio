"use client";

import { useMemo, useRef } from "react";
import { Loader2, Play, ListMusic, Users, Captions, ArrowRight, ChevronDown, RefreshCw, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { parseTimeToSeconds, secondsToClock } from "@/lib/time";
import type { VoiceProfileId } from "@/lib/types";
import { getVoiceProfile, VOICE_PROFILES } from "@/lib/voices";

const VOICE_SPEEDS = Array.from({ length: 21 }, (_, index) => (index + 5) / 10);

export default function SubtitleTable() {
  const {
    segments,
    setSegments,
    updateSegment,
    deleteSegments,
    setAllVoices,
    selection,
    setSelection,
    isTranscribing,
    transcriptionStatus,
    isGeneratingAudio,
    cancelTranscription,
    startTranscription,
    playSegment,
    videoFile,
    videoAds,
  } = useApp();

  const lastClickedIndex = useRef<number | null>(null);

  const isSelected = (id: string) => selection.includes(`text-${id}`) || selection.includes(`audio-${id}`);

  const toggleRow = (index: number, event: React.MouseEvent) => {
    const segment = segments[index];

    if (event.shiftKey && lastClickedIndex.current !== null) {
      const start = Math.min(index, lastClickedIndex.current);
      const end = Math.max(index, lastClickedIndex.current);
      const next = new Set(selection);
      for (let i = start; i <= end; i++) {
        next.add(`text-${segments[i].id}`);
        next.add(`audio-${segments[i].id}`);
      }
      setSelection(Array.from(next));
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      setSelection((prev) =>
        isSelected(segment.id)
          ? prev.filter((item) => item !== `text-${segment.id}` && item !== `audio-${segment.id}`)
          : [...prev, `text-${segment.id}`, `audio-${segment.id}`],
      );
      lastClickedIndex.current = index;
      return;
    }

    setSelection([`text-${segment.id}`, `audio-${segment.id}`]);
    lastClickedIndex.current = index;
  };

  const selectedSegments = useMemo(
    () => segments.filter((segment) => isSelected(segment.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segments, selection],
  );
  const selectedSourceIds = useMemo(
    () => Array.from(new Set(selectedSegments.map((segment) => segment.sourceVideoId ?? "primary"))),
    [selectedSegments],
  );
  const allSelected = segments.length > 0 && segments.every((segment) => isSelected(segment.id));
  const videoLabels = useMemo(() => new Map<string | undefined, { label: string; name: string }>([
    [undefined, { label: "V1.1", name: videoFile?.name ?? "Main video 1" }],
    ...videoAds
      .filter((video) => video.track === "main")
      .map((video, index) => [video.id, { label: `V1.${index + 2}`, name: video.name }] as const),
  ]), [videoFile, videoAds]);

  return (
    <>
      <div className="subtitle-heading flex flex-wrap items-center justify-between gap-3">
        <div className="dock-title-block">
          <small>Inspector</small>
          <h2><Captions size={15} /> Captions <span className="studio-badge">{segments.length} lines</span></h2>
        </div>
        {segments.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--text-muted)] flex items-center gap-1">
              <Users size={14} />
              Set all voices to:
            </span>
            <select
              aria-label="Set all voice profiles"
              value=""
              disabled={isGeneratingAudio}
              onChange={(event) => setAllVoices(event.target.value as VoiceProfileId)}
              className="bg-[var(--bg-base)] border border-[var(--border-light)] text-[var(--text-primary)] px-3 py-1 rounded-[5px] outline-none focus:border-[var(--accent-primary)] disabled:opacity-50"
            >
              <option value="" disabled>Choose profile</option>
              {VOICE_PROFILES.map((profile) => (
                <option key={profile.id} value={profile.id}>{profile.label} · {profile.description}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="subtitle-panel studio-panel flex flex-col flex-1 overflow-hidden">
        <div className="overflow-auto custom-scrollbar flex-1 min-h-0">
          <table className="caption-table w-full text-left border-collapse text-sm relative">
            <thead className="bg-[var(--bg-panel)] text-[var(--text-secondary)] text-[10px] tracking-wider uppercase font-semibold sticky top-0 z-10">
              <tr>
                <th className="px-1 py-2 border-b border-[var(--border-color)] w-10 text-center bg-[var(--bg-panel)]">
                  <input
                    type="checkbox"
                    aria-label="Select all subtitles"
                    className="w-3.5 h-3.5 mt-2 cursor-pointer"
                    style={{ accentColor: "var(--accent-primary)" }}
                    checked={allSelected}
                    onChange={(event) => {
                      if (event.target.checked) {
                        const next: string[] = [];
                        segments.forEach((segment) => {
                          next.push(`text-${segment.id}`, `audio-${segment.id}`);
                        });
                        setSelection(next);
                      } else {
                        setSelection([]);
                      }
                    }}
                    disabled={segments.length === 0}
                  />
                </th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-16 bg-[var(--bg-panel)]">Video</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-24 bg-[var(--bg-panel)]">Start</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-24 bg-[var(--bg-panel)]">End</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] bg-[var(--bg-panel)]">Khmer transcript</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-32 bg-[var(--bg-panel)]">Voice Profile</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-28 text-center bg-[var(--bg-panel)]">Voice Speed</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-28 text-center bg-[var(--bg-panel)]">Status</th>
                <th className="px-1 py-1 border-b border-[var(--border-color)] w-14 text-center bg-[var(--bg-panel)]">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {segments.length > 0 ? (
                segments.map((segment, index) => {
                  const selected = isSelected(segment.id);
                  const voiceSpeed = segment.speed || 1;
                  return (
                    <tr
                      key={segment.id}
                      className="caption-row group transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
                      data-selected={selected}
                      style={{ borderLeft: `3px solid ${selected ? "var(--accent-primary)" : "transparent"}` }}
                      onClick={(event) => toggleRow(index, event)}
                    >
                      <td className="px-3 py-2 text-center" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select subtitle ${index + 1}`}
                          className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-opacity cursor-pointer"
                          style={{ accentColor: "var(--accent-primary)" }}
                          checked={selected}
                          onChange={(event) => {
                            if (event.target.checked) {
                              setSelection((prev) => [...prev, `text-${segment.id}`, `audio-${segment.id}`]);
                            } else {
                              setSelection((prev) =>
                                prev.filter((item) => item !== `text-${segment.id}` && item !== `audio-${segment.id}`),
                              );
                            }
                          }}
                        />
                      </td>
                      <td className="px-2 py-2 text-[10px] font-mono text-[var(--accent-text)]" title={videoLabels.get(segment.sourceVideoId)?.name}>
                        {videoLabels.get(segment.sourceVideoId)?.label ?? "V1.1"}
                      </td>
                      <td className="font-mono text-xs text-[var(--text-secondary)]">
                        {secondsToClock(parseTimeToSeconds(segment.textStart))}
                      </td>
                      <td className="font-mono text-xs text-[var(--text-secondary)]">
                        {secondsToClock(parseTimeToSeconds(segment.textEnd))}
                      </td>
                      <td className="px-1 py-2" onClick={(event) => event.stopPropagation()}>
                        <textarea
                          rows={2}
                          aria-label={`Subtitle ${index + 1} text`}
                          value={segment.text}
                          onChange={(event) => {
                            const value = event.target.value;
                            setSegments((prev) =>
                              prev.map((item) => (item.id === segment.id ? { ...item, text: value } : item)),
                            );
                          }}
                          className="w-full rounded-[5px] transition-colors bg-[var(--bg-hover)] px-1 py-2 border  outline-none font-khmer text-[14px] text-[var(--text-primary)] focus:text-[var(--text-bright)]"
                        />
                      </td>
                      <td className="px-1 py-2" onClick={(event) => event.stopPropagation()}>
                        <div className="voice-select-wrap">
                          <select
                            value={segment.gender}
                            aria-label={`Subtitle ${index + 1} voice`}
                            title={getVoiceProfile(segment.gender).description}
                            disabled={isGeneratingAudio}
                            onChange={(event) => updateSegment(segment.id, { gender: event.target.value as VoiceProfileId })}
                            className="voice-select"
                          >
                            {VOICE_PROFILES.map((profile) => (
                              <option key={profile.id} value={profile.id}>{profile.label}</option>
                            ))}
                          </select>
                          <ChevronDown className="voice-select-chevron" size={14} aria-hidden="true" />
                        </div>
                      </td>
                      <td className="px-1 py-2 text-center" onClick={(event) => event.stopPropagation()}>
                        <div className="voice-select-wrap voice-speed-select-wrap">
                          <select
                            value={voiceSpeed}
                            aria-label={`Subtitle ${index + 1} voice speed`}
                            title="Voice playback speed (1× is normal)"
                            disabled={isGeneratingAudio}
                            onChange={(event) => {
                              const speed = Number(event.target.value);
                              updateSegment(segment.id, {
                                speed,
                                ...(segment.baseAudioDuration > 0 ? {
                                  audioEnd: (parseTimeToSeconds(segment.audioStart) + segment.baseAudioDuration / speed).toFixed(2),
                                } : {}),
                              });
                            }}
                            className="voice-select voice-speed-select tabular-nums"
                          >
                            {!VOICE_SPEEDS.includes(voiceSpeed) && <option value={voiceSpeed}>{Number(voiceSpeed.toFixed(3))}×</option>}
                            {VOICE_SPEEDS.map((speed) => <option key={speed} value={speed}>{speed.toFixed(1)}×</option>)}
                          </select>
                          <ChevronDown className="voice-select-chevron" size={14} aria-hidden="true" />
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center" onClick={(event) => event.stopPropagation()}>
                        {segment.audioStatus === "idle" && (
                          <span className="status-badge"><span />Pending</span>
                        )}
                        {segment.audioStatus === "generating" && (
                          <div className="flex justify-center">
                            <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" />
                          </div>
                        )}
                        {segment.audioStatus === "ready" && (
                          <button
                            onClick={() => playSegment(segment)}
                            className="p-1.5 rounded-[5px] transition-colors bg-[var(--bg-hover)] text-[var(--accent-text)] hover:brightness-110 mx-auto block border border-[var(--border-light)]"
                            title="Play generated Edge TTS"
                            aria-label={`Play subtitle ${index + 1}`}
                          >
                            <Play size={14} />
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center" onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => deleteSegments([segment.id])}
                          disabled={isGeneratingAudio || isTranscribing}
                          className="subtitle-delete-button"
                          aria-label={`Delete subtitle ${index + 1}`}
                          title="Delete this subtitle"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center text-[var(--text-muted)]">
                    {isTranscribing ? (
                      <div className="flex flex-col items-center gap-3">
                        <Loader2 size={32} className="animate-spin text-[var(--accent-text)]" />
                        <p>{transcriptionStatus || "Preparing transcription…"}</p>
                        <button onClick={cancelTranscription} className="mt-2 text-xs text-red-500 hover:brightness-110 underline">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="subtitle-empty">
                        <div className="empty-state-icon"><Captions size={30} strokeWidth={1.4} /></div>
                        <h3 className="text-lg font-medium text-[var(--text-bright)]">A new voice for your video</h3>
                        <p className="max-w-xs text-xs leading-6 text-[var(--text-secondary)]">Load a video, then transcribe it into Khmer or import an existing SRT file.</p>
                        <div className="empty-workflow"><span><ListMusic size={13} /> Add subtitles</span><ArrowRight size={12} /><span><Play size={13} /> Generate audio</span></div>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="subtitle-footer flex items-center justify-between gap-3 px-4 py-2.5 border-t border-[var(--border-color)] text-[10px] text-[var(--text-muted)]">
          <span>{selectedSegments.length} selected <span className="mx-2">·</span> {segments.filter(segment => segment.audioStatus === "ready").length} audio clips ready</span>
          <div className="subtitle-footer-actions">
            <span>Shift + click to select a range</span>
            <button
              type="button"
              onClick={() => deleteSegments(selectedSegments.map((segment) => segment.id))}
              disabled={selectedSegments.length === 0 || isGeneratingAudio || isTranscribing}
              className="subtitle-footer-button subtitle-footer-delete"
              title="Delete selected subtitles"
            >
              <Trash2 size={13} /> Delete selected
            </button>
            <button
              type="button"
              onClick={() => isTranscribing
                ? cancelTranscription()
                : void startTranscription(selectedSourceIds.length > 0 ? selectedSourceIds : undefined)}
              disabled={!isTranscribing && (!videoFile || isGeneratingAudio)}
              className={`subtitle-footer-button subtitle-footer-transcribe ${isTranscribing ? "is-running" : ""}`}
              title={selectedSourceIds.length > 0
                ? "Replace subtitles by transcribing the selected subtitle source video again"
                : "Transcribe all main videos again"}
            >
              {isTranscribing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              {isTranscribing ? "Stop" : selectedSourceIds.length > 0 ? `Transcribe Again (${selectedSourceIds.length})` : "Transcribe Again"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
