import type { SubtitleSegment } from "./types";
import { parseTimeToSeconds } from "./time";
import { getVoiceProfile, VOICE_PROFILES } from "./voices";

const UPLOAD_ENDPOINT = "https://generativelanguage.googleapis.com/upload/v1beta/files";
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";

const TRANSCRIBE_PROMPT =
  "You are a professional movie/video dubbing translator. " +
  "Listen carefully to all spoken dialogue in this video, understand the context, and translate the spoken dialogue into natural, fluent, and meaningful Khmer language (បកប្រែជាភាសាខ្មែរឱ្យមានន័យត្រឹមត្រូវ ពិរោះ និងងាយយល់). " +
  "DO NOT transcribe phonetically or generate random nonsensical Khmer characters. The 'text' MUST be grammatically correct, natural Khmer sentences that make complete sense in context. " +
  "Provide precise start and end timestamps for each speech segment matching the original audio timing. " +
  "Return ONLY a raw JSON array of objects with keys: 'start', 'end', 'text' (natural Khmer translation string), " +
  "'emotion', 'voice', and 'gender'. The 'gender' field selects the character's voice profile. " +
  `Choose exactly one of: ${VOICE_PROFILES.map((profile) => `'${profile.id}' (${profile.label})`).join(", ")}. ` +
  "Match the speaker's apparent age and voice: Grandfather/Grandmother for elderly speakers, Boy/Girl for children, " +
  "YoungMan/YoungWoman for young adults, Male/Female for other adults, and MaleNarrator/FemaleNarrator for narration. " +
  "Keep the same profile for the same speaker throughout the video. If uncertain about age, use Male or Female. Do not wrap in markdown blocks.\n" +
  "CRITICAL INSTRUCTION: You MUST strictly format timestamps as HH:MM:SS.sss (e.g. 00:02:49.120). " +
  "Always include 00 for hours. Return ONLY a raw JSON array. No markdown.";

const VOCAL_ANALYSIS_PROMPT =
  "Analyze this video's audio mix for vocal reduction. Identify whether speech or singing is present and whether the vocals are likely centered in a stereo mix. " +
  "Return ONLY one JSON object with: hasVocals (boolean), confidence (number 0-1), centeredVocals (boolean), recommendedStrength (number 0-1), and summary (one short sentence). " +
  "Use a lower recommendedStrength when removing the center channel would seriously damage the background music. Do not claim that analysis itself separates audio.";

export class TranscriptionError extends Error {
  constructor(
    message: string,
    readonly rateLimited = false,
    readonly statusCode?: number,
  ) {
    super(message);
    this.name = "TranscriptionError";
  }
}

export class TranscriptionCancelled extends Error {
  constructor() {
    super("Transcription cancelled");
    this.name = "TranscriptionCancelled";
  }
}

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().substring(0, 8);
  }
  return Math.random().toString(36).substring(2, 10);
}

interface RawGeminiItem {
  gender?: string;
  start?: string | number;
  end?: string | number;
  startTime?: string | number;
  endTime?: string | number;
  start_time?: string | number;
  end_time?: string | number;
  text?: string;
  text_khmer?: string;
  khmer_text?: string;
  content?: string;
  transcription?: string;
}

function pick(raw: RawGeminiItem, keys: (keyof RawGeminiItem)[]): string | number | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

async function apiErrorMessage(response: Response, action: string): Promise<string> {
  const body = await response.text();
  let detail = "";

  if (body) {
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } };
      detail = parsed.error?.message ?? body;
    } catch {
      detail = body;
    }
  }

  const suffix = detail ? `: ${detail.slice(0, 500)}` : "";
  return `${action} failed (HTTP ${response.status})${suffix}`;
}

const MODEL_FALLBACKS = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
];

const MAX_TRANSIENT_RETRIES = 2;

function buildModelCandidates(model: string): string[] {
  return [...new Set([model, ...MODEL_FALLBACKS.filter((candidate) => candidate !== model)])].filter(Boolean);
}

function randomizeApiKeys(apiKeys: string[]): string[] {
  const keys = [...new Set(apiKeys.map((key) => key.trim()).filter(Boolean))];
  for (let index = keys.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [keys[index], keys[swapIndex]] = [keys[swapIndex], keys[index]];
  }
  return keys;
}

function distributeApiKeys(apiKeys: string[], offset: number): string[] {
  const keys = [...new Set(apiKeys.map((key) => key.trim()).filter(Boolean))];
  if (keys.length > 1) {
    const start = Math.abs(Math.trunc(offset)) % keys.length;
    keys.push(...keys.splice(0, start));
  }
  return keys;
}

function isTransientServerError(error: unknown): error is TranscriptionError {
  return error instanceof TranscriptionError && error.statusCode !== undefined && error.statusCode >= 500;
}

function isModelUnavailableError(error: unknown): boolean {
  if (!(error instanceof TranscriptionError)) return false;
  if (error.statusCode === 404 || error.statusCode === 400) {
    const message = error.message.toLowerCase();
    return (
      message.includes("model") &&
      (message.includes("not available") ||
        message.includes("no longer available") ||
        message.includes("not found") ||
        message.includes("unsupported"))
    );
  }
  return false;
}

function waitBeforeRetry(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new TranscriptionCancelled());

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", onAbort);
      reject(new TranscriptionCancelled());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function uploadFile(file: File, key: string, signal: AbortSignal): Promise<{ uri: string; name: string }> {
  const response = await fetch(`${UPLOAD_ENDPOINT}?key=${key}`, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Protocol": "raw",
      "X-Goog-Upload-Header-Content-Type": file.type || "video/mp4",
    },
    body: file,
    signal,
  });

  if (response.status === 429) throw new TranscriptionError("RATE_LIMIT_EXCEEDED", true);
  if (!response.ok) throw new TranscriptionError(await apiErrorMessage(response, "Video upload"), false, response.status);

  const json = (await response.json()) as { file: { uri: string; name: string } };
  return { uri: json.file.uri, name: json.file.name };
}

async function waitForProcessing(name: string, key: string, signal: AbortSignal): Promise<void> {
  for (;;) {
    if (signal.aborted) throw new TranscriptionCancelled();
    const response = await fetch(`${API_ROOT}/${name}?key=${key}`, { signal });
    if (!response.ok) {
      throw new TranscriptionError(await apiErrorMessage(response, "Checking uploaded video status"), response.status === 429, response.status);
    }

    const state = ((await response.json()) as { state?: string }).state;
    if (state === "FAILED") throw new TranscriptionError("Gemini failed to process the video.");
    if (state === "ACTIVE") return;
    if (state !== "PROCESSING") {
      throw new TranscriptionError(`Gemini returned an unexpected video processing state: ${state ?? "missing"}.`);
    }
    await waitBeforeRetry(1500, signal);
  }
}

async function generateContentOnce(
  fileUri: string,
  mimeType: string,
  model: string,
  key: string,
  signal: AbortSignal,
): Promise<RawGeminiItem[]> {
  const response = await fetch(`${API_ROOT}/models/${model}:generateContent?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: TRANSCRIBE_PROMPT }, { fileData: { mimeType, fileUri } }],
        },
      ],
      generationConfig: { responseMimeType: "application/json" },
    }),
    signal,
  });

  if (response.status === 429) throw new TranscriptionError("RATE_LIMIT_EXCEEDED", true);
  if (!response.ok) throw new TranscriptionError(await apiErrorMessage(response, "Gemini transcription"), false, response.status);

  const json = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  const candidate = json.candidates?.[0];
  const text = candidate?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) {
    const reason = json.promptFeedback?.blockReason ?? candidate?.finishReason;
    throw new TranscriptionError(
      reason ? `Gemini returned no transcription text (${reason}).` : "Gemini returned no transcription text.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/```json/gi, "").replace(/```/g, "").trim());
  } catch {
    throw new TranscriptionError("Gemini returned text that could not be parsed as JSON.");
  }
  if (!Array.isArray(parsed)) throw new TranscriptionError("AI did not return a valid JSON array.");
  return parsed as RawGeminiItem[];
}

async function generateContent(
  fileUri: string,
  mimeType: string,
  model: string,
  key: string,
  signal: AbortSignal,
): Promise<RawGeminiItem[]> {
  let lastError: TranscriptionError | undefined;

  for (const candidateModel of buildModelCandidates(model)) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await generateContentOnce(fileUri, mimeType, candidateModel, key, signal);
      } catch (error) {
        if (!(error instanceof TranscriptionError)) throw error;
        lastError = error;

        // A 503 means this request is currently overloaded. Let the caller
        // rotate to another configured key immediately instead of waiting on it.
        if (error.statusCode === 503) throw error;
        if (isTransientServerError(error) && attempt < MAX_TRANSIENT_RETRIES) {
          await waitBeforeRetry(1000 * 2 ** attempt, signal);
          continue;
        }
        if (!isModelUnavailableError(error)) {
          throw error;
        }
        break;
      }
    }
  }

  throw lastError ?? new TranscriptionError("Gemini transcription failed.");
}

function normalizeItems(items: RawGeminiItem[], videoDuration: number): SubtitleSegment[] {
  return items.map((item) => {
    const rawStart = pick(item, ["start", "startTime", "start_time"]) ?? 0;
    const rawEnd = pick(item, ["end", "endTime", "end_time"]) ?? 0;
    const text = String(pick(item, ["text", "text_khmer", "khmer_text", "content", "transcription"]) ?? "");

    let start = parseFloat(parseTimeToSeconds(rawStart).toFixed(2));
    let end = parseFloat(parseTimeToSeconds(rawEnd).toFixed(2));

    if (start < 0) start = 0;
    if (end <= start) end = parseFloat((start + 0.5).toFixed(2));

    if (videoDuration > 0) {
      if (start > videoDuration) start = parseFloat((videoDuration - 0.5).toFixed(2));
      if (end > videoDuration) end = parseFloat(videoDuration.toFixed(2));
      if (start < 0) start = 0;
    }

    return {
      id: createId(),
      textStart: String(start),
      textEnd: String(end),
      audioStart: String(start),
      audioEnd: String(end),
      text,
      voice: "KH Khmer",
      gender: getVoiceProfile(item.gender).id,
      status: "pending",
      audioStatus: "idle",
      audioUrl: null,
      baseAudioDuration: 0,
      speed: 1,
    };
  });
}

export interface TranscribeOptions {
  videoFile: File;
  apiKeys: string[];
  model: string;
  videoDuration: number;
  signal: AbortSignal;
  /** Distribute concurrent video jobs across configured API keys. */
  apiKeyOffset?: number;
  onKeyAttempt?: (attempt: number, total: number, reason?: string, keyIndex?: number) => void;
}

export interface VocalAnalysis {
  hasVocals: boolean;
  confidence: number;
  centeredVocals: boolean;
  recommendedStrength: number;
  summary: string;
}

export interface AnalyzeVocalsOptions {
  videoFile: File;
  apiKeys: string[];
  model: string;
  signal: AbortSignal;
}

function clampUnit(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallback;
}

async function generateVocalAnalysis(
  fileUri: string,
  mimeType: string,
  model: string,
  key: string,
  signal: AbortSignal,
): Promise<VocalAnalysis> {
  let lastError: TranscriptionError | undefined;
  for (const candidateModel of buildModelCandidates(model)) {
    try {
      const response = await fetch(`${API_ROOT}/models/${candidateModel}:generateContent?key=${key}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: VOCAL_ANALYSIS_PROMPT }, { fileData: { mimeType, fileUri } }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
        signal,
      });
      if (response.status === 429) throw new TranscriptionError("RATE_LIMIT_EXCEEDED", true);
      if (!response.ok) throw new TranscriptionError(await apiErrorMessage(response, "Gemini vocal analysis"), false, response.status);
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
      if (!text) throw new TranscriptionError("Gemini returned no vocal analysis.");
      const raw = JSON.parse(text.replace(/```json/gi, "").replace(/```/g, "").trim()) as Partial<VocalAnalysis>;
      return {
        hasVocals: Boolean(raw.hasVocals),
        confidence: clampUnit(raw.confidence, 0.5),
        centeredVocals: Boolean(raw.centeredVocals),
        recommendedStrength: clampUnit(raw.recommendedStrength, 0.85),
        summary: typeof raw.summary === "string" ? raw.summary.slice(0, 180) : "Vocal analysis complete.",
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw new TranscriptionCancelled();
      if (!(error instanceof TranscriptionError) && !(error instanceof SyntaxError)) throw error;
      lastError = error instanceof TranscriptionError ? error : new TranscriptionError("Gemini returned invalid vocal analysis JSON.");
      if (!isModelUnavailableError(lastError)) throw lastError;
    }
  }
  throw lastError ?? new TranscriptionError("Gemini vocal analysis failed.");
}

export async function analyzeVideoVocals(options: AnalyzeVocalsOptions): Promise<VocalAnalysis> {
  const { videoFile, apiKeys, model, signal } = options;
  if (apiKeys.length === 0) throw new TranscriptionError("Add a Gemini API key in Settings before analyzing vocals.");
  let lastError = "Unknown error";
  for (const key of apiKeys) {
    try {
      const { uri, name } = await uploadFile(videoFile, key, signal);
      await waitForProcessing(name, key, signal);
      return await generateVocalAnalysis(uri, videoFile.type || "video/mp4", model, key, signal);
    } catch (error) {
      if (error instanceof TranscriptionCancelled || (error instanceof DOMException && error.name === "AbortError")) throw new TranscriptionCancelled();
      lastError = error instanceof Error ? error.message : "Unknown error";
    }
  }
  throw new TranscriptionError(`Vocal analysis failed: ${lastError}`);
}

export async function transcribeVideo(options: TranscribeOptions): Promise<SubtitleSegment[]> {
  const { videoFile, apiKeys, model, videoDuration, signal, onKeyAttempt, apiKeyOffset } = options;
  const randomizedKeys = apiKeyOffset === undefined
    ? randomizeApiKeys(apiKeys)
    : distributeApiKeys(apiKeys, apiKeyOffset);
  if (randomizedKeys.length === 0) {
    throw new TranscriptionError("Add a Gemini API key in Settings before transcribing.");
  }

  let lastError: unknown = new TranscriptionError("Unknown error");
  let switchReason: string | undefined;
  let busyKeyCount = 0;
  let rateLimitedKeyCount = 0;
  const retryKeys: string[] = [];
  const attempts = [...randomizedKeys];

  for (let index = 0; index < attempts.length; index++) {
    if (signal.aborted) throw new TranscriptionCancelled();
    const key = attempts[index];
    const keyIndex = apiKeys.findIndex((candidate) => candidate.trim() === key);
    onKeyAttempt?.(index + 1, attempts.length, switchReason, keyIndex >= 0 ? keyIndex : undefined);

    try {
      const { uri, name } = await uploadFile(videoFile, key, signal);
      await waitForProcessing(name, key, signal);
      const items = await generateContent(uri, videoFile.type || "video/mp4", model, key, signal);
      return normalizeItems(items, videoDuration);
    } catch (error) {
      if (error instanceof TranscriptionCancelled || (error instanceof DOMException && error.name === "AbortError")) {
        throw new TranscriptionCancelled();
      }
      lastError = error;
      if (error instanceof TranscriptionError && error.statusCode === 503) {
        busyKeyCount++;
        switchReason = "Gemini is busy (HTTP 503); switching to another API key.";
      } else if (error instanceof TranscriptionError && error.rateLimited) {
        rateLimitedKeyCount++;
        switchReason = "API key rate limit reached; switching to another API key.";
      } else {
        switchReason = "API key failed; switching to another API key.";
      }
      // Try every other key first, then give temporary failures one more round.
      // Keep this bounded so persistent quota failures cannot loop forever.
      if (index < randomizedKeys.length && error instanceof TranscriptionError &&
          (error.rateLimited || isTransientServerError(error))) {
        retryKeys.push(key);
      }
      if (index === randomizedKeys.length - 1 && retryKeys.length > 0) {
        switchReason = "Retrying temporarily unavailable API keys after a short pause.";
        onKeyAttempt?.(index + 1, attempts.length + retryKeys.length, switchReason);
        await waitBeforeRetry(1000, signal);
        attempts.push(...retryKeys);
      }
    }
  }

  if (busyKeyCount + rateLimitedKeyCount === attempts.length) {
    throw new TranscriptionError(
      "All configured Gemini API keys are temporarily unavailable due to high demand or rate limits. Please wait a minute and try again.",
      rateLimitedKeyCount > 0,
      busyKeyCount > 0 ? 503 : 429,
    );
  }
  const detail = lastError instanceof Error ? lastError.message : "Unknown error";
  throw new TranscriptionError(`Transcription failed after trying all configured API keys: ${detail}`);
}
