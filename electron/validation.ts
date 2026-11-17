import { MAX_ADDITIONAL_CLIPS } from "./processing-limits";
import type { RenderPayload } from "./types";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
  return value as Record<string, unknown>;
}

function number(value: unknown, minimum = 0): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum) {
    throw new Error("Expected a finite number in range.");
  }
}

function string(value: unknown): void {
  if (typeof value !== "string") throw new Error("Expected a string.");
}

function array(value: unknown, check: (item: unknown) => void): void {
  if (!Array.isArray(value)) throw new Error("Expected an array.");
  value.forEach(check);
}

/** Validate the HTTP boundary before starting filesystem or media operations. */
export function parseRenderPayload(value: unknown): RenderPayload {
  const data = record(value);
  array(data.audioTracks, (item) => {
    const track = record(item);
    string(track.file);
    number(track.start);
    number(track.speed, 0.01);
    // Older clients omit metadata that the render engine does not consume.
    if (track.duration === undefined) track.duration = 0;
    number(track.duration);
  });
  string(data.exportPath);
  string(data.outputFileName);
  if (typeof data.isOriginalAudioMuted !== "boolean") throw new Error("Expected mute setting.");
  if (data.bgmTrack != null) {
    const bgm = record(data.bgmTrack);
    if (bgm.name === undefined) bgm.name = "";
    string(bgm.name);
    number(bgm.start);
    number(bgm.volume);
    if (typeof bgm.isMuted !== "boolean") throw new Error("Expected BGM mute setting.");
  }
  for (const key of ["vocalReductionStrength", "vocalReductionVolume"] as const) {
    if (data[key] !== undefined) number(data[key]);
  }
  if (data.vocalReductionVideo !== undefined) string(data.vocalReductionVideo);
  const video = (item: unknown) => {
    const clip = record(item);
    number(clip.start);
    number(clip.duration, 0.01);
    if (clip.track !== undefined && clip.track !== "main" && clip.track !== "ad") throw new Error("Invalid track.");
    if (clip.vocalReductionVideo !== undefined) string(clip.vocalReductionVideo);
  };
  if (data.videoAds !== undefined) {
    array(data.videoAds, video);
    if ((data.videoAds as unknown[]).length > MAX_ADDITIONAL_CLIPS) throw new Error("Too many video clips.");
  }
  if (data.videoAd !== undefined) video(data.videoAd);
  if (data.blurBoxes !== undefined) array(data.blurBoxes, (item) => {
    const box = record(item);
    string(box.id);
    for (const key of ["x", "y", "width", "height"]) number(box[key]);
  });
  if (data.overlayPlacements !== undefined) {
    const placements = record(data.overlayPlacements);
    for (const key of ["logo", "banner"]) {
      if (placements[key] === undefined) continue;
      const placement = record(placements[key]);
      for (const field of ["x", "y", "width"]) number(placement[field]);
    }
  }
  return data as unknown as RenderPayload;
}
