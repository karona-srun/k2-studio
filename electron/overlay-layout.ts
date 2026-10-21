// Pure geometry shared by the browser preview and the FFmpeg renderer.
export type OverlayKind = "logo" | "banner";

export interface OverlayPlacement {
  x: number;
  y: number;
  width: number;
}

export function fitInside(width: number, height: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: width * scale, height: height * scale };
}

export function getOverlayRect(
  kind: OverlayKind,
  videoWidth: number,
  videoHeight: number,
  imageWidth: number,
  imageHeight: number,
  placement?: OverlayPlacement | null,
) {
  if (placement && videoWidth > 0 && videoHeight > 0 && imageWidth > 0 && imageHeight > 0) {
    const x = Math.max(0, Math.min(0.999, Number(placement.x) || 0));
    const y = Math.max(0, Math.min(0.999, Number(placement.y) || 0));
    const maxWidthFromHeight = ((1 - y) * videoHeight * imageWidth) / (videoWidth * imageHeight);
    const maxWidth = Math.max(0.001, Math.min(1 - x, maxWidthFromHeight));
    const normalizedWidth = Math.min(maxWidth, Math.max(0.02, Number(placement.width) || 0.02));
    const width = normalizedWidth * videoWidth;
    const height = width * imageHeight / imageWidth;
    return { width, height, x: x * videoWidth, y: y * videoHeight };
  }

  const size = fitInside(imageWidth, imageHeight, videoWidth * (kind === "logo" ? 0.2 : 1), videoHeight * 0.2);
  return {
    ...size,
    x: kind === "logo" ? videoWidth * 0.03 : (videoWidth - size.width) / 2,
    y: kind === "logo" ? videoHeight * 0.03 : videoHeight - size.height,
  };
}
