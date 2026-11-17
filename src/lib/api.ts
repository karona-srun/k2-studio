import type { GenerateAudioRequest, GenerateAudioResponse, RenderResponse } from "./types";

export const API_BASE = "http://localhost:3001";

/**
 * Extract a small mono speech track before sending media to Gemini. Long video
 * files are expensive to upload and process, while transcription only needs
 * their audio.
 */
export async function prepareTranscriptionAudio(file: File, signal: AbortSignal): Promise<File> {
  const form = new FormData();
  form.append("videoFile", file);
  const response = await fetch(`${API_BASE}/api/transcription-audio`, {
    method: "POST",
    body: form,
    signal,
  });

  if (!response.ok) {
    const body = await response.text();
    let message = body;
    try {
      const result = JSON.parse(body) as { error?: string };
      message = result.error || body;
    } catch { /* use the plain response body */ }
    throw new Error(message || "Could not prepare audio for transcription.");
  }

  const blob = await response.blob();
  const baseName = file.name.replace(/\.[^/.]+$/, "") || "video";
  return new File([blob], `${baseName}-speech.mp3`, { type: "audio/mpeg" });
}

export async function separateVideoVocals(
  file: File,
  signal: AbortSignal,
  onProgress?: (stage: string, pct: number) => void,
): Promise<string> {
  const form = new FormData();
  form.append("videoFile", file);

  // Use the SSE streaming endpoint so the UI can show real-time progress.
  const response = await fetch(`${API_BASE}/api/separate-vocals-stream`, {
    method: "POST",
    body: form,
    signal,
  });

  if (!response.ok || !response.body) {
    // Fall back to the plain JSON response body for error messages.
    let errMsg = "Vocal separation failed.";
    try {
      const json = await response.json() as { error?: string };
      if (json.error) errMsg = json.error;
    } catch { /* ignore */ }
    throw new Error(errMsg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by "\n\n"; each frame starts with "data: ".
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const dataLine = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!dataLine) continue;
      let msg: { stage?: string; pct?: number; done?: boolean; url?: string; error?: string };
      try {
        msg = JSON.parse(dataLine.slice(6)) as typeof msg;
      } catch { continue; }

      if (msg.error) throw new Error(msg.error);
      if (msg.done && msg.url) return msg.url;
      if (typeof msg.stage === "string" && typeof msg.pct === "number") {
        onProgress?.(msg.stage, msg.pct);
      }
    }
  }

  throw new Error("Vocal separation ended without a result.");
}

export function mediaUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${API_BASE}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export async function generateAudio(
  request: GenerateAudioRequest,
): Promise<GenerateAudioResponse> {
  const response = await fetch(`${API_BASE}/api/generate-audio`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });

  const body = await response.text();
  let result: GenerateAudioResponse;
  try {
    result = JSON.parse(body) as GenerateAudioResponse;
  } catch {
    return {
      success: false,
      error: body || `Audio generation failed (HTTP ${response.status}).`,
    };
  }

  if (!response.ok && result.success) {
    return { success: false, error: result.error || `Audio generation failed (HTTP ${response.status}).` };
  }
  return result;
}

export async function openFolder(folderPath: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/open-folder`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folderPath }),
  });
  const result = await response.json() as { success: boolean; error?: string };
  if (!response.ok || !result.success) throw new Error(result.error || "Could not open export folder.");
}

export async function renderVideo(formData: FormData): Promise<RenderResponse> {
  const response = await fetch(`${API_BASE}/api/render`, {
    method: "POST",
    body: formData,
  });

  const text = await response.text();
  if (!response.ok) {
    try {
      const parsed = JSON.parse(text) as { error?: string };
      return { success: false, error: parsed.error || "Render failed on server" };
    } catch {
      return { success: false, error: "Server crashed or returned an invalid response." };
    }
  }

  try {
    return JSON.parse(text) as RenderResponse;
  } catch {
    return { success: false, error: "Server returned an invalid response." };
  }
}

export async function fetchAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio(mediaUrl(url));
    audio.addEventListener("loadedmetadata", () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0));
    audio.addEventListener("error", () => resolve(0));
  });
}
