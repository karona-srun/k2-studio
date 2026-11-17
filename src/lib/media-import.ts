/** Read large selections with bounded browser decoder usage, preserving file order. */
export async function settleInBatches<T, R>(
  items: readonly T[],
  worker: (item: T) => Promise<R>,
  concurrency = 3,
  isCurrent: () => boolean = () => true,
): Promise<PromiseSettledResult<R>[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("Invalid concurrency");
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        if (!isCurrent()) throw new Error("Import superseded");
        results[index] = { status: "fulfilled", value: await worker(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }));
  return results;
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|avi|mkv)$/i.test(file.name);
}

export async function prepareVideo(file: File): Promise<{ file: File; url: string; duration: number }> {
  if (!isVideoFile(file)) throw new Error("Invalid video file");
  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const video = document.createElement("video");
      const cleanup = () => {
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute("src");
        video.load();
      };
      const timer = setTimeout(() => { cleanup(); reject(new Error("Video metadata timed out")); }, 30000);
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        const duration = video.duration;
        cleanup();
        resolve(duration);
      };
      video.onerror = () => { cleanup(); reject(new Error("Invalid video")); };
      video.src = url;
    });
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("Invalid duration");
    return { file, url, duration };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function releaseImportedVideos(results: PromiseSettledResult<{ url: string }>[]): void {
  for (const result of results) {
    if (result.status === "fulfilled") URL.revokeObjectURL(result.value.url);
  }
}
