import type { OverlayKind, OverlayPlacement } from "./overlay-layout";

export interface RenderAudioTrack {
  file: string;
  start: number;
  speed: number;
  duration: number;
}

export interface RenderBgm {
  name: string;
  start: number;
  volume: number;
  isMuted: boolean;
}

export interface BlurBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderPayload {
  audioTracks: RenderAudioTrack[];
  bgmTrack: RenderBgm | null;
  blurBoxes?: BlurBox[];
  overlayPlacements?: Partial<Record<OverlayKind, OverlayPlacement>>;
  videoAds?: { start: number; duration: number; track?: "main" | "ad"; vocalReductionVideo?: string }[];
  // Kept for render requests created by older clients.
  videoAd?: { start: number; duration: number };
  isOriginalAudioMuted: boolean;
  vocalReductionStrength?: number;
  vocalReductionVolume?: number;
  vocalReductionVideo?: string;
  outputFileName: string;
  exportPath: string;
}
