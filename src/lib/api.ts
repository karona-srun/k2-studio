import type { GenerateAudioRequest, GenerateAudioResponse, RenderResponse } from "./types";

export const API_BASE = "http://localhost:3001";

export async function separateVideoVocals(file: File, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.append("videoFile", file);
  const response = await fetch(`${API_BASE}/api/separate-vocals`, { method: "POST", body: form, signal });
  const result = await response.json();
  if (!response.ok || !result.url) throw new Error(result.error || "Vocal separation failed.");
  return result.url;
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
