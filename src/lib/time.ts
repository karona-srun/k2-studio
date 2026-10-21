export function clampSeconds(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Parses a time value that may be a number of seconds or a string in the form
 * `HH:MM:SS.mmm`, `MM:SS`, or a plain numeric string.
 */
export function parseTimeToSeconds(value: string | number | undefined | null): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  const trimmed = value.trim();
  if (trimmed === "") return 0;

  if (!trimmed.includes(":")) {
    const n = parseFloat(trimmed);
    return Number.isFinite(n) ? n : 0;
  }

  const parts = trimmed.split(":");
  let seconds = 0;
  for (const part of parts) {
    seconds = seconds * 60 + (parseFloat(part) || 0);
  }
  return seconds;
}

/** Formats seconds as `HH:MM:SS,mmm` (SRT timestamp). */
export function secondsToSrtTime(totalSeconds: number): string {
  const pad = (value: number, width: number) => ("000" + value).slice(-width);
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const millis = Math.floor((clamped % 1) * 1000);
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

/** Formats seconds as `MM:SS.mm` for the on-screen clock. */
export function secondsToClock(value: number): string {
  if (!Number.isFinite(value)) return "00:00.00";
  const minutes = Math.floor(value / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (value % 60).toFixed(2).padStart(5, "0");
  return `${minutes}:${seconds}`;
}

/** Builds readable ruler marks that automatically adapt to duration and zoom. */
export function buildTimelineRulerMarks(duration: number, zoomPercent = 100): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];

  const zoom = Math.max(1, zoomPercent) / 100;
  const targetStep = duration / (10 * zoom);
  const niceSteps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const step = niceSteps.find((candidate) => candidate >= targetStep)
    ?? Math.ceil(targetStep / 3600) * 3600;
  const marks: number[] = [];

  for (let time = 0; time < duration; time += step) {
    marks.push(Math.round(time * 1000) / 1000);
  }
  if (marks.length === 0 || Math.abs(marks[marks.length - 1] - duration) > 0.001) {
    marks.push(duration);
  }
  return marks;
}
