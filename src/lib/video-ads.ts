export interface TimeRange {
  start: number;
  end: number;
}

export interface TimedVideoAd {
  start: number;
  duration: number;
}

export type PlacedVideoAd<T extends TimedVideoAd = TimedVideoAd> = T & {
  timelineStart: number;
  timelineEnd: number;
};

/** Places ads at source-video insertion points and accounts for earlier ads. */
export function placeVideoAds<T extends TimedVideoAd>(ads: T[], sourceDuration: number): PlacedVideoAd<T>[] {
  const limit = Math.max(0, Number(sourceDuration) || 0);
  let insertedDuration = 0;
  return ads
    .map((ad, index) => ({ ad, index }))
    .sort((a, b) => a.ad.start - b.ad.start || a.index - b.index)
    .map(({ ad }) => {
      const sourceStart = Math.max(0, Math.min(limit, Number(ad.start) || 0));
      const duration = Math.max(0, Number(ad.duration) || 0);
      const timelineStart = sourceStart + insertedDuration;
      insertedDuration += duration;
      return { ...ad, start: sourceStart, duration, timelineStart, timelineEnd: timelineStart + duration };
    });
}

export function getTimelineDuration(ads: TimedVideoAd[], sourceDuration: number): number {
  return Math.max(0, sourceDuration) + ads.reduce((total, ad) => total + Math.max(0, Number(ad.duration) || 0), 0);
}

export function sourceTimeToTimelineTime(time: number, ads: TimedVideoAd[], sourceDuration: number): number {
  const sourceTime = Math.max(0, Math.min(sourceDuration, Number(time) || 0));
  return sourceTime + placeVideoAds(ads, sourceDuration)
    .filter((ad) => ad.start <= sourceTime)
    .reduce((total, ad) => total + ad.duration, 0);
}

export function timelineTimeToSourceTime(time: number, ads: TimedVideoAd[], sourceDuration: number): number {
  const timelineTime = Math.max(0, Math.min(getTimelineDuration(ads, sourceDuration), Number(time) || 0));
  let insertedDuration = 0;
  for (const ad of placeVideoAds(ads, sourceDuration)) {
    if (timelineTime < ad.timelineStart) break;
    if (timelineTime < ad.timelineEnd) return ad.start;
    insertedDuration += ad.duration;
  }
  return Math.max(0, Math.min(sourceDuration, timelineTime - insertedDuration));
}

/** Maps a source-video range around inserted ads without losing its content. */
export function mapSourceRangeToTimeline(
  start: number,
  end: number,
  ads: TimedVideoAd[],
  sourceDuration: number,
): TimeRange[] {
  if (!(end > start)) return [];
  const insertionPoints = placeVideoAds(ads, sourceDuration)
    .filter((ad) => ad.start > start && ad.start < end)
    .map((ad) => ad.start);
  const points = [start, ...Array.from(new Set(insertionPoints)), end];
  const ranges: TimeRange[] = [];
  for (let index = 0; index < points.length - 1; index++) {
    const sourceStart = points[index];
    const sourceEnd = points[index + 1];
    const timelineStart = sourceTimeToTimelineTime(sourceStart, ads, sourceDuration);
    const timelineEnd = sourceTimeToTimelineTime(sourceEnd, ads, sourceDuration)
      - placeVideoAds(ads, sourceDuration)
        .filter((ad) => ad.start === sourceEnd)
        .reduce((total, ad) => total + ad.duration, 0);
    if (timelineEnd > timelineStart) ranges.push({ start: timelineStart, end: timelineEnd });
  }
  return ranges;
}

export function mergeVideoAdRanges(ads: TimedVideoAd[], duration = Number.POSITIVE_INFINITY): TimeRange[] {
  const limit = Number.isFinite(duration) ? Math.max(0, duration) : Number.POSITIVE_INFINITY;
  const ranges = ads
    .map((ad) => ({
      start: Math.max(0, Number(ad.start) || 0),
      end: Math.min(limit, Math.max(0, Number(ad.start) || 0) + Math.max(0, Number(ad.duration) || 0)),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  return ranges.reduce<TimeRange[]>((merged, range) => {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
    return merged;
  }, []);
}

export function subtractTimeRanges(start: number, end: number, blocked: TimeRange[]): TimeRange[] {
  if (!(end > start)) return [];
  const visible: TimeRange[] = [];
  let cursor = start;

  for (const range of blocked) {
    if (range.end <= cursor) continue;
    if (range.start >= end) break;
    if (range.start > cursor) visible.push({ start: cursor, end: Math.min(range.start, end) });
    cursor = Math.max(cursor, range.end);
    if (cursor >= end) break;
  }
  if (cursor < end) visible.push({ start: cursor, end });
  return visible;
}

export function findActiveVideoAd<T extends TimedVideoAd>(ads: T[], time: number): T | undefined {
  for (let index = ads.length - 1; index >= 0; index--) {
    const ad = ads[index];
    if (time >= ad.start && time < ad.start + ad.duration) return ad;
  }
  return undefined;
}
