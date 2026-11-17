const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { fitInside, getOverlayRect } = require("../electron/dist/overlay-layout");

test("preview geometry fits portrait and landscape media without stretching", () => {
  assert.deepEqual(fitInside(1080, 1920, 300, 240), { width: 135, height: 240 });
  assert.deepEqual(getOverlayRect("logo", 1000, 500, 100, 100), { width: 100, height: 100, x: 30, y: 15 });
  assert.deepEqual(getOverlayRect("banner", 1000, 500, 1000, 100), { width: 1000, height: 100, x: 0, y: 400 });
  assert.deepEqual(getOverlayRect("banner", 500, 1000, 100, 100), { width: 200, height: 200, x: 150, y: 800 });
  assert.deepEqual(
    getOverlayRect("logo", 1000, 500, 200, 100, { x: 0.25, y: 0.4, width: 0.3 }),
    { width: 300, height: 150, x: 250, y: 200 },
  );
});

test("blur boxes are clamped and translated into FFmpeg crop, blur, and overlay filters", async () => {
  const { buildOverlayFilters } = require("../electron/dist/overlays");
  const result = await buildOverlayFilters(
    { width: 320, height: 180, sample_aspect_ratio: "1:1", tags: {} },
    [],
    [{ id: "blur-1", x: 0.25, y: 0.2, width: 0.5, height: 0.4 }],
  );
  const graph = result.filters.join(";");
  assert.match(graph, /crop=160:72:80:36/);
  assert.match(graph, /boxblur=luma_radius=20:luma_power=2:chroma_radius=17:chroma_power=2/);
  assert.match(graph, /overlay=x=80:y=36\[blurVideo0\]/);
  assert.equal(result.outputLabel, "blurVideo0");
});

const hasFfmpeg = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).status === 0);
test("render API places logo and banner correctly, retains transparency and audio, and cleans up uploads", { skip: !hasFfmpeg }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-overlay-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, "tmpdir", () => root);
  const electronId = require.resolve("electron");
  const cachedElectron = require.cache[electronId];
  require.cache[electronId] = { exports: { app: { getAppPath: () => root }, shell: {} } };
  t.after(() => {
    if (cachedElectron) require.cache[electronId] = cachedElectron;
    else delete require.cache[electronId];
  });
  function ffmpeg(args, input) {
    const result = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { input, timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr?.toString());
    return result.stdout;
  }
  const logo = path.join(root, "logo.png");
  const pixels = Buffer.alloc(40 * 40 * 4);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 20; x++) {
    const index = (y * 40 + x) * 4;
    pixels[index] = 255;
    pixels[index + 3] = 255;
  }
  ffmpeg(["-f", "rawvideo", "-pixel_format", "rgba", "-video_size", "40x40", "-i", "pipe:0", "-frames:v", "1", logo], pixels);
  const banner = path.join(root, "banner.jpg");
  ffmpeg(["-f", "lavfi", "-i", "color=c=lime:s=400x40", "-frames:v", "1", banner]);
  const videoBanner = path.join(root, "banner.mp4");
  ffmpeg(["-f", "lavfi", "-i", "color=c=lime:s=400x40:r=5:d=0.5", "-an", "-c:v", "libx264", videoBanner]);
  const gifBanner = path.join(root, "banner.gif");
  ffmpeg(["-f", "lavfi", "-i", "color=c=lime:s=400x40:r=5:d=0.5", gifBanner]);
  const videoAd = path.join(root, "video-ad.mp4");
  ffmpeg(["-f", "lavfi", "-i", "color=c=yellow:s=320x180:r=5:d=1", "-an", "-c:v", "libx264", videoAd]);
  const videoAdTwo = path.join(root, "video-ad-two.mp4");
  ffmpeg(["-f", "lavfi", "-i", "color=c=cyan:s=320x180:r=5:d=1", "-an", "-c:v", "libx264", videoAdTwo]);

  const { createServer } = require("../electron/dist/server");
  const server = createServer(root).listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const voice = path.join(root, "dai-dubber-audio", "voice.wav");
  ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=2", voice]);

  for (const scenario of [
    { width: 320, height: 180, logo: true, banner: false, muted: false },
    { width: 320, height: 180, logo: false, banner: true, muted: true },
    { width: 320, height: 180, logo: true, banner: true, muted: false, mix: true },
    { width: 180, height: 320, logo: true, banner: true, muted: false },
    { width: 320, height: 180, logo: false, banner: true, videoBanner: true, muted: true },
    { width: 320, height: 180, logo: false, banner: true, gifBanner: true, muted: true },
    { width: 320, height: 180, logo: false, banner: false, videoAd: true, muted: false },
    { width: 320, height: 180, logo: false, banner: false, multiVideoAds: true, muted: true },
    { width: 320, height: 180, logo: false, banner: false, muted: false, blur: true },
    { width: 320, height: 180, logo: false, banner: false, muted: false, vocalReduction: true },
  ]) {
    const { width, height } = scenario;
    const video = path.join(root, "video.mp4");
    ffmpeg(["-f", "lavfi", "-i", `color=c=blue:s=${width}x${height}:r=5:d=2`, "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-c:v", "libx264", "-c:a", "aac", "-shortest", video]);
    const form = new FormData();
    form.append("videoFile", new Blob([fs.readFileSync(video)]), "video.mp4");
    if (scenario.logo) form.append("logoFile", new Blob([fs.readFileSync(logo)], { type: "image/png" }), "logo.png");
    if (scenario.banner) {
      const bannerFile = scenario.videoBanner ? videoBanner : scenario.gifBanner ? gifBanner : banner;
      const bannerType = scenario.videoBanner ? "video/mp4" : scenario.gifBanner ? "image/gif" : "image/jpeg";
      form.append("bannerFile", new Blob([fs.readFileSync(bannerFile)], { type: bannerType }), path.basename(bannerFile));
    }
    if (scenario.mix) form.append("bgmFile", new Blob([fs.readFileSync(voice)]), "music.wav");
    if (scenario.videoAd) form.append("videoAdFile", new Blob([fs.readFileSync(videoAd)], { type: "video/mp4" }), "video-ad.mp4");
    if (scenario.multiVideoAds) {
      form.append("videoAdFiles", new Blob([fs.readFileSync(videoAd)], { type: "video/mp4" }), "video-ad.mp4");
      form.append("videoAdFiles", new Blob([fs.readFileSync(videoAdTwo)], { type: "video/mp4" }), "video-ad-two.mp4");
    }
    form.append("data", JSON.stringify({
      exportPath: path.join(root, "exports"), outputFileName: "result.mp4",
      isOriginalAudioMuted: scenario.muted,
      vocalReductionStrength: scenario.vocalReduction ? 0.85 : 0,
      audioTracks: scenario.mix ? [{ file: "/api/audio/voice.wav", start: 0, speed: 1 }] : [],
      bgmTrack: scenario.mix ? { start: 0, volume: 0.2, isMuted: false } : null,
      blurBoxes: scenario.blur ? [{ id: "blur-1", x: 0.35, y: 0.25, width: 0.3, height: 0.25 }] : [],
      videoAd: scenario.videoAd ? { start: 0.5, duration: 0.5 } : undefined,
      videoAds: scenario.multiVideoAds ? [{ start: 0.5, duration: 0.5 }, { start: 1.2, duration: 0.5 }] : undefined,
    }));
    const response = await fetch(`${base}/api/render`, { method: "POST", body: form });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    const output = new URL(body.downloadUrl, base).searchParams.get("file");
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", output], { encoding: "utf8" });
    assert.equal(probe.status, 0, probe.stderr);
    const metadata = JSON.parse(probe.stdout);
    const stream = metadata.streams.find((item) => item.codec_type === "video");
    assert.equal(stream.width, width);
    assert.equal(stream.height, height);
    assert.equal(metadata.streams.some((item) => item.codec_type === "audio"), !scenario.muted);
    const expectedDuration = scenario.multiVideoAds ? 3 : scenario.videoAd ? 2.5 : 2;
    assert.ok(
      Math.abs(Number(metadata.format.duration) - expectedDuration) < 0.25,
      `video ads must extend the output while overlays preserve its duration (expected ${expectedDuration}, received ${metadata.format.duration})`,
    );
    const trailingMainTimestamp = scenario.multiVideoAds ? 2.6 : scenario.videoAd ? 2.2 : 1.8;
    for (const timestamp of [0.2, trailingMainTimestamp]) {
      const frame = ffmpeg(["-ss", String(timestamp), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
      const pixel = (x, y) => [...frame.subarray((Math.floor(y) * width + Math.floor(x)) * 3, (Math.floor(y) * width + Math.floor(x)) * 3 + 3)];
      const blue = (rgb) => assert.ok(rgb[2] > 190 && rgb[0] < 50 && rgb[1] < 50, `Expected blue, got ${rgb}`);
      const rect = getOverlayRect("logo", width, height, 40, 40);
      const logoPixel = pixel(rect.x + rect.width * 0.2, rect.y + rect.height * 0.5);
      if (scenario.logo) assert.ok(logoPixel[0] > 190 && logoPixel[1] < 50 && logoPixel[2] < 50, `Expected red logo, got ${logoPixel}`);
      else blue(logoPixel);
      blue(pixel(rect.x + rect.width * 0.8, rect.y + rect.height * 0.5));
      const bannerPixel = pixel(width / 2, height - 4);
      if (scenario.banner) assert.ok(bannerPixel[1] > 190 && bannerPixel[0] < 50 && bannerPixel[2] < 50, `Expected green banner, got ${bannerPixel}`);
      else blue(bannerPixel);
    }
    if (scenario.videoAd) {
      const frame = ffmpeg(["-ss", "0.7", "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
      const center = [...frame.subarray((90 * width + 160) * 3, (90 * width + 160) * 3 + 3)];
      assert.ok(center[0] > 190 && center[1] > 190 && center[2] < 50, `Expected yellow video ad, got ${center}`);
    }
    if (scenario.multiVideoAds) {
      const firstFrame = ffmpeg(["-ss", "0.7", "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
      const secondFrame = ffmpeg(["-ss", "1.9", "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
      const first = [...firstFrame.subarray((90 * width + 160) * 3, (90 * width + 160) * 3 + 3)];
      const second = [...secondFrame.subarray((90 * width + 160) * 3, (90 * width + 160) * 3 + 3)];
      assert.ok(first[0] > 190 && first[1] > 190 && first[2] < 50, `Expected first yellow ad, got ${first}`);
      assert.ok(second[0] < 50 && second[1] > 190 && second[2] > 190, `Expected second cyan ad, got ${second}`);
    }
    assert.deepEqual(fs.readdirSync(path.join(root, "dai-dubber-uploads")), []);
  }

  const invalid = new FormData();
  invalid.append("videoFile", new Blob([fs.readFileSync(path.join(root, "video.mp4"))]), "video.mp4");
  invalid.append("logoFile", new Blob(["not an image"]), "bad.png");
  invalid.append("data", JSON.stringify({ exportPath: root, outputFileName: "invalid.mp4", audioTracks: [], bgmTrack: null, isOriginalAudioMuted: false }));
  const rejected = await fetch(`${base}/api/render`, { method: "POST", body: invalid });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /Could not prepare video overlays/);
  assert.deepEqual(fs.readdirSync(path.join(root, "dai-dubber-uploads")), []);
});
