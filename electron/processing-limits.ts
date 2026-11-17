/** Shared limits for renderer scheduling and backend request validation. */
export const MAX_EPISODES = 100;
export const MAX_ADDITIONAL_CLIPS = 100;
export const MEDIA_IMPORT_CONCURRENCY = 6;
export const MAX_TRANSCRIPTION_CONCURRENCY = 8;
export const GEMINI_WORKERS_PER_KEY = 2;
export const VOICE_CONCURRENCY = 6;

/** Use available Gemini routes without opening an unbounded request burst. */
export function getTranscriptionConcurrency(apiKeyCount: number, jobCount: number): number {
  const routedWorkers = Math.max(2, Math.min(MAX_TRANSCRIPTION_CONCURRENCY, Math.max(1, apiKeyCount) * GEMINI_WORKERS_PER_KEY));
  return Math.max(1, Math.min(jobCount, routedWorkers));
}
