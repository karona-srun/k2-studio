import ffmpeg from "fluent-ffmpeg";
import { getOverlayRect, type OverlayKind, type OverlayPlacement } from "./overlay-layout";
import type { BlurBox } from "./types";

export function probeMedia(file: string): Promise<ffmpeg.FfprobeData> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(file, (error, metadata) => error ? reject(error) : resolve(metadata));
  });
}

export function displaySize(stream: ffmpeg.FfprobeStream) {
  let width = Number(stream.width);
  let height = Number(stream.height);
  const [sarWidth, sarHeight] = (stream.sample_aspect_ratio || "1:1").split(":").map(Number);
  if (sarWidth > 0 && sarHeight > 0) width *= sarWidth / sarHeight;
  const sideData = stream.side_data_list as { rotation?: number }[] | undefined;
  const rotation = Number(sideData?.find((data) => data.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0);
  if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  if (!(width > 0 && height > 0)) throw new Error("Could not read video dimensions for logo/banner rendering.");
  return { width: Math.max(2, Math.round(width / 2) * 2), height: Math.max(2, Math.round(height / 2) * 2) };
}

export async function buildOverlayFilters(
  videoStream: ffmpeg.FfprobeStream,
  images: { kind: OverlayKind; path: string; inputIndex: number; placement?: OverlayPlacement; loop?: boolean }[],
  blurBoxes: BlurBox[] = [],
  videoAds: { path: string; inputIndex: number; start: number; duration: number }[] = [],
  baseVideoLabel = "0:v:0",
): Promise<{ filters: string[]; outputLabel: string }> {
  const video = displaySize(videoStream);
  const filters = [`[${baseVideoLabel}]scale=${video.width}:${video.height},setsar=1[overlayBase]`];
  let previous = "overlayBase";
  blurBoxes.forEach((box, index) => {
    const safeX = Math.max(0, Math.min(0.95, Number(box.x) || 0));
    const safeY = Math.max(0, Math.min(0.95, Number(box.y) || 0));
    const safeWidth = Math.max(0.05, Math.min(1 - safeX, Number(box.width) || 0.05));
    const safeHeight = Math.max(0.05, Math.min(1 - safeY, Number(box.height) || 0.05));
    const x = Math.round(safeX * video.width);
    const y = Math.round(safeY * video.height);
    const width = Math.max(2, Math.min(video.width - x, Math.round(safeWidth * video.width)));
    const height = Math.max(2, Math.min(video.height - y, Math.round(safeHeight * video.height)));
    const minDimension = Math.min(width, height);
    const radius = Math.max(0, Math.min(20, Math.floor((minDimension - 1) / 2)));
    // YUV chroma planes are half-size, so their radius needs a smaller bound.
    const chromaRadius = Math.max(0, Math.min(radius, Math.floor((Math.floor(minDimension / 2) - 1) / 2)));
    const base = `blurBase${index}`;
    const source = `blurSource${index}`;
    const region = `blurRegion${index}`;
    const output = `blurVideo${index}`;
    filters.push(`[${previous}]split=2[${base}][${source}]`);
    filters.push(`[${source}]crop=${width}:${height}:${x}:${y},boxblur=luma_radius=${radius}:luma_power=2:chroma_radius=${chromaRadius}:chroma_power=2[${region}]`);
    filters.push(`[${base}][${region}]overlay=x=${x}:y=${y}[${output}]`);
    previous = output;
  });
  for (const [index, videoAd] of videoAds.entries()) {
    const metadata = await probeMedia(videoAd.path);
    const stream = metadata.streams.find((item) => item.codec_type === "video");
    if (!stream?.width || !stream.height) throw new Error("The video ad must contain a valid video stream.");
    const start = Math.max(0, Number(videoAd.start) || 0);
    const duration = Math.max(0.1, Number(videoAd.duration) || 0.1);
    filters.push(
      `[${videoAd.inputIndex}:v:0]trim=duration=${duration.toFixed(3)},scale=${video.width}:${video.height}:force_original_aspect_ratio=decrease,pad=${video.width}:${video.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,setpts=PTS-STARTPTS+${start.toFixed(3)}/TB[videoAdImage${index}]`,
    );
    filters.push(`[${previous}][videoAdImage${index}]overlay=x=0:y=0:eof_action=pass[videoAdVideo${index}]`);
    previous = `videoAdVideo${index}`;
  }
  for (const image of images) {
    const metadata = await probeMedia(image.path);
    const stream = metadata.streams.find((item) => item.codec_type === "video");
    const isValidLogo = image.kind !== "logo" || ["png", "mjpeg"].includes(stream?.codec_name || "");
    if (!stream?.width || !stream.height || !isValidLogo) {
      throw new Error(image.kind === "logo"
        ? "The logo must be a valid PNG or JPG image."
        : "The banner must be a valid image, GIF, or video file.");
    }
    const rect = getOverlayRect(image.kind, video.width, video.height, stream.width, stream.height, image.placement);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const label = `${image.kind}Image`;
    const output = `${image.kind}Video`;
    filters.push(`[${image.inputIndex}:v:0]format=rgba,scale=${width}:${height},setsar=1,setpts=PTS-STARTPTS[${label}]`);
    const x = Math.max(0, Math.round(rect.x));
    const y = Math.max(0, Math.round(rect.y));
    // Static and animated banner media repeat for the main video's duration.
    filters.push(`[${previous}][${label}]overlay=x=${x}:y=${y}${image.loop ? ":shortest=1" : ""}:eof_action=repeat:repeatlast=1[${output}]`);
    previous = output;
  }
  return { filters, outputLabel: previous };
}
