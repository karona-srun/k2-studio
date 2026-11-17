import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import { MAX_ADDITIONAL_CLIPS } from "./processing-limits";
import { ttsErrorMessage } from "./tts-errors";
import { parseRenderPayload } from "./validation";
import { localRequestGuard } from "./http-security";
import multer from "multer";
import ffmpeg from "fluent-ffmpeg";
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { shell } from "electron";
import { getFfmpegPath, getFfprobePath, getPythonPath, getSeparationPythonPath } from "./tools";
import { randomUUID } from "crypto";
import type { RenderPayload } from "./types";
import { resolveDirectory, resolveOutputPath } from "./paths";
import { buildOverlayFilters, displaySize, probeMedia } from "./overlays";
import type { OverlayKind, OverlayPlacement } from "./overlay-layout";
import { getVoiceProfile } from "./voice-profiles";
import { vocalReductionFilter as buildVocalReductionFilter } from "./vocal-reduction";

interface MulterFiles {
  [fieldname: string]: Express.Multer.File[];
}

function sanitizeName(value: string): string {
  return value.replace(/[^a-z0-9_-]/gi, "");
}

function atempoChain(speed: number): string {
  const parts: number[] = [];
  let remaining = speed;
  while (remaining > 2) {
    parts.push(2);
    remaining /= 2;
  }
  while (remaining < 0.5) {
    parts.push(0.5);
    remaining /= 0.5;
  }
  parts.push(remaining);
  return parts.map((value) => `atempo=${value.toFixed(3)}`).join(",");
}

function resolveAudioFile(audioDir: string, file: string): string | null {
  const relative = file.split("?")[0].replace(/^.*\/api\/audio\//, "").replace(/^\/+/, "");
  const safe = path.basename(relative);
  const full = path.join(audioDir, safe);
  return fs.existsSync(full) ? full : null;
}

export function createServer(outDir: string): Express {
  const app = express();
  app.use(localRequestGuard);
  app.use(cors({ origin: true }));
  app.use(express.json({ limit: "50mb" }));

  const ffmpegPath = getFfmpegPath();
  const ffprobePath = getFfprobePath();
  const pythonPath = getPythonPath();
  ffmpeg.setFfmpegPath(ffmpegPath);
  ffmpeg.setFfprobePath(ffprobePath);

  const defaultAudioDir = path.join(os.tmpdir(), "dai-dubber-audio");
  fs.mkdirSync(defaultAudioDir, { recursive: true });
  const generatedAudioFiles = new Map<string, string>();
  const renderedFiles = new Set<string>();

  const uploadsDir = path.join(os.tmpdir(), "dai-dubber-uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });

  const bundledTtsScript = path.join(__dirname, "..", "python", "tts.py");

  // Give every request an immutable helper copy. This avoids running a stale
  // temp script after an app update and prevents concurrent requests racing.
  function prepareTtsHelper(): string {
    if (!fs.existsSync(bundledTtsScript)) throw new Error("The bundled TTS helper is missing. Reinstall K2 Studio.");
    const target = path.join(uploadsDir, `tts-${randomUUID()}.py`);
    fs.copyFileSync(bundledTtsScript, target);
    return target;
  }

  const upload = multer({
    dest: uploadsDir,
    limits: { fileSize: 1024 * 1024 * 1024 },
  });

  app.post("/api/transcription-audio", upload.single("videoFile"), (req, res) => {
    const input = req.file;
    if (!input) {
      res.status(400).json({ error: "Choose a video first." });
      return;
    }

    const output = path.join(uploadsDir, `transcription-${randomUUID()}.mp3`);
    const remove = (file: string) => { try { fs.unlinkSync(file); } catch { /* already removed */ } };
    const cleanup = () => {
      remove(input.path);
      remove(output);
    };
    const child = spawn(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-threads", "0",
      "-i", input.path,
      "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
      "-threads", "0",
      output,
    ], { windowsHide: true });
    let stderr = "";
    let finished = false;

    child.stderr.on("data", (data) => { stderr = (stderr + data.toString()).slice(-4000); });
    child.once("error", (error) => {
      finished = true;
      cleanup();
      if (!res.headersSent && !res.destroyed) {
        res.status(500).json({ error: `Could not start FFmpeg: ${error.message}` });
      }
    });
    child.once("close", (code) => {
      if (finished) return;
      finished = true;
      remove(input.path);
      if (code !== 0 || !fs.existsSync(output)) {
        remove(output);
        if (!res.headersSent && !res.destroyed) {
          res.status(400).json({
            error: stderr || "The selected video has no readable audio track.",
          });
        }
        return;
      }
      res.type("audio/mpeg");
      res.sendFile(output, (error) => {
        remove(output);
        if (error && !res.headersSent) res.status(500).end();
      });
    });
    res.once("close", () => {
      if (!finished) {
        finished = true;
        child.kill();
        cleanup();
      }
    });
  });

  const separatedVideos = new Map<string, string>();
  let separationBusy = false;

  /**
   * Shared helper: spawn the Python vocal-separator and optionally stream
   * JSON progress lines to an SSE response while the process runs.
   * Returns a Promise that resolves with the served URL or rejects with an
   * error message string.
   */
  function runSeparation(
    inputPath: string,
    onProgress?: (stage: string, pct: number) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const name = `instrumental-${randomUUID()}.mp4`;
      const output = path.join(defaultAudioDir, name);
      const script = path.join(uploadsDir, `separator-${randomUUID()}.py`);
      try {
        fs.copyFileSync(path.join(__dirname, "..", "python", "separate_vocals.py"), script);
      } catch (err) {
        reject(`Could not prepare vocal separator: ${String(err)}`);
        return;
      }
      const python = getSeparationPythonPath();
      const pythonRoot = process.platform === "win32" ? path.dirname(python) : path.dirname(path.dirname(python));
      const modelCache = path.join(pythonRoot, "models");
      const child = spawn(python, [script, "--input", inputPath, "--output", output, "--ffmpeg", ffmpegPath], {
        windowsHide: true,
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...(fs.existsSync(modelCache) ? { TORCH_HOME: modelCache } : {}) },
      });

      let stderr = "";
      let stdoutBuf = "";
      child.stderr.on("data", (data: Buffer) => { stderr = (stderr + data.toString()).slice(-6000); });
      child.stdout.on("data", (data: Buffer) => {
        stdoutBuf += data.toString();
        const lines = stdoutBuf.split("\n");
        stdoutBuf = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("{")) continue;
          try {
            const msg = JSON.parse(trimmed) as { stage?: string; pct?: number };
            if (typeof msg.stage === "string" && typeof msg.pct === "number") {
              onProgress?.(msg.stage, msg.pct);
            }
          } catch { /* non-JSON stdout line, ignore */ }
        }
      });

      const remove = (f: string) => { try { fs.unlinkSync(f); } catch { /* already gone */ } };
      child.once("error", () => {
        reject("Could not start vocal separation. Run npm run setup:separation and restart the app.");
      });
      child.once("close", (code) => {
        remove(script);
        if (code === 0 && fs.existsSync(output)) {
          separatedVideos.set(name, output);
          generatedAudioFiles.set(name, output);
          resolve(`/api/audio/${name}`);
        } else {
          remove(output);
          const detail = stderr.includes("Vocal separator is not installed")
            ? "Vocal removal is unavailable because its bundled AI runtime is incomplete. Reinstall K2 Studio using the latest installer."
            : stderr || "Vocal separation failed.";
          reject(detail);
        }
      });
    });
  }

  /** Legacy JSON endpoint — kept for compatibility. */
  app.post("/api/separate-vocals", upload.single("videoFile"), (req, res) => {
    const input = req.file;
    if (!input) { res.status(400).json({ error: "Choose a video first." }); return; }
    const remove = (file: string) => { try { fs.unlinkSync(file); } catch { /* already removed */ } };
    if (separationBusy) {
      remove(input.path);
      res.status(409).json({ error: "Another video is being separated. Please try again when it finishes." });
      return;
    }
    separationBusy = true;
    runSeparation(input.path)
      .then((url) => {
        separationBusy = false;
        remove(input.path);
        if (!res.headersSent && !res.destroyed) res.json({ url });
      })
      .catch((errMsg: string) => {
        separationBusy = false;
        remove(input.path);
        if (!res.headersSent && !res.destroyed) res.status(500).json({ error: errMsg });
      });
  });

  /**
   * SSE endpoint: streams real-time progress events while separating vocals.
   * Events:
   *   data: {"stage":"loading"|"extracting"|"separating"|"muxing", "pct":0..1}
   *   data: {"done":true,"url":"/api/audio/..."}
   *   data: {"error":"..."}
   */
  app.post("/api/separate-vocals-stream", upload.single("videoFile"), (req, res) => {
    const input = req.file;
    if (!input) { res.status(400).json({ error: "Choose a video first." }); return; }
    const remove = (file: string) => { try { fs.unlinkSync(file); } catch { /* already removed */ } };
    if (separationBusy) {
      remove(input.path);
      res.status(409).json({ error: "Another video is being separated. Please try again when it finishes." });
      return;
    }
    separationBusy = true;

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const send = (payload: object) => {
      if (!res.destroyed) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    runSeparation(input.path, (stage, pct) => send({ stage, pct }))
      .then((url) => {
        separationBusy = false;
        remove(input.path);
        send({ done: true, url });
        res.end();
      })
      .catch((errMsg: string) => {
        separationBusy = false;
        remove(input.path);
        send({ error: errMsg });
        res.end();
      });

    // The worker owns this lock, even if the client disconnects.
  });

  app.post("/api/open-folder", async (req: Request, res: Response) => {
    try {
      const folderPath = resolveDirectory(String(req.body?.folderPath || ""), "export");
      const error = await shell.openPath(folderPath);
      if (error) throw new Error(error);
      res.json({ success: true });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Could not open export folder." });
    }
  });

  app.post("/api/generate-audio", (req: Request, res: Response) => {
    const { text, gender, tempPath, index } = (req.body ?? {}) as {
      text?: string;
      gender?: string;
      tempPath?: string;
      index?: string;
    };

    if (typeof text !== "string" || !text.trim() ||
        (gender !== undefined && typeof gender !== "string") ||
        (tempPath !== undefined && typeof tempPath !== "string")) {
      res.status(400).json({ success: false, error: "Text is required." });
      return;
    }

    const profile = getVoiceProfile(gender);
    let audioDir: string;
    try {
      audioDir = resolveDirectory(tempPath, "audio");
      fs.mkdirSync(audioDir, { recursive: true });
    } catch (error) {
      res.status(400).json({ success: false, error: `Could not prepare audio folder: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }

    const fileName = `seg_${sanitizeName(String(index || "audio"))}_${randomUUID()}.mp3`;
    const outputPath = path.join(audioDir, fileName);
    let pythonScriptPath: string;
    try {
      pythonScriptPath = prepareTtsHelper();
    } catch (error) {
      res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Could not prepare speech generation." });
      return;
    }

    const cleanup = () => {
      try { fs.unlinkSync(pythonScriptPath); } catch { /* already removed */ }
      if (!generatedAudioFiles.has(fileName)) {
        try { fs.unlinkSync(outputPath); } catch { /* no partial output */ }
      }
    };

    const child = spawn(
      pythonPath,
      ["-B", pythonScriptPath, "--text", text, "--voice", profile.voice, "--output", outputPath, `--rate=${profile.rate}`, `--pitch=${profile.pitch}`],
      { windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
    );

    let stderr = "";
    child.stderr.on("data", (data) => {
      stderr = (stderr + data.toString()).slice(-6000);
    });

    child.on("error", (error) => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: `Could not start Python (${pythonPath}): ${error.message}. Run npm run setup:python and restart the app.` });
      }
    });

    child.on("close", (code) => {
      if (res.headersSent) { cleanup(); return; }
      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        generatedAudioFiles.set(fileName, outputPath);
        cleanup();
        res.json({ success: true, url: `/api/audio/${fileName}?v=1` });
      } else {
        cleanup();
        res.status(500).json({ success: false, error: ttsErrorMessage(stderr, code) });
      }
    });
  });

  app.get("/api/audio/:file", (req: Request, res: Response) => {
    const safe = path.basename(req.params.file);
    const audioPath = generatedAudioFiles.get(safe) ?? path.join(defaultAudioDir, safe);
    if (fs.existsSync(audioPath)) {
      res.sendFile(audioPath);
      return;
    }
    res.status(404).send("Not found");
  });

  app.post(
    "/api/render",
    upload.fields([
      { name: "videoFile", maxCount: 1 },
      { name: "bgmFile", maxCount: 1 },
      { name: "logoFile", maxCount: 1 },
      { name: "bannerFile", maxCount: 1 },
      { name: "videoAdFile", maxCount: 1 },
      { name: "videoAdFiles", maxCount: MAX_ADDITIONAL_CLIPS },
    ]),
    async (req: Request, res: Response) => {
      const files = (req.files ?? {}) as MulterFiles;
      const video = files.videoFile?.[0];
      const bgmFile = files.bgmFile?.[0];
      const logoFile = files.logoFile?.[0];
      const bannerFile = files.bannerFile?.[0];
      const videoAdFile = files.videoAdFile?.[0];
      const videoAdFiles = files.videoAdFiles ?? (videoAdFile ? [videoAdFile] : []);
      const cleanup = () => {
        for (const file of Object.values(files).flat()) {
          try { fs.unlinkSync(file.path); } catch { /* already removed */ }
        }
      };

      if (!video) {
        cleanup();
        res.status(400).json({ success: false, error: "No video file uploaded." });
        return;
      }

      let payload: RenderPayload;
      try {
        payload = parseRenderPayload(JSON.parse(req.body.data));
      } catch {
        cleanup();
        res.status(400).json({ success: false, error: "Invalid render payload." });
        return;
      }

      const expectedClips = payload.videoAds?.length ?? (payload.videoAd ? 1 : 0);
      if (videoAdFiles.length !== expectedClips) {
        cleanup();
        res.status(400).json({ success: false, error: "The uploaded clips do not match the timeline. Retry the export." });
        return;
      }

      const audioDir = path.dirname(video.path);
      let outputPath: string;
      try {
        const exportDir = resolveDirectory(payload.exportPath, "export");
        outputPath = resolveOutputPath(exportDir, payload.outputFileName);
        fs.mkdirSync(exportDir, { recursive: true });
        fs.accessSync(exportDir, fs.constants.W_OK);
      } catch (error) {
        cleanup();
        res.status(400).json({ success: false, error: `Could not prepare export folder: ${error instanceof Error ? error.message : String(error)}` });
        return;
      }

      const command = ffmpeg();
      const preparedVideo = (url: string | undefined, fallback: string) => {
        if (!url) return fallback;
        const prepared = separatedVideos.get(path.basename(url));
        if (!prepared || !fs.existsSync(prepared)) throw new Error("The separated video is missing. Remove vocals again before exporting.");
        return prepared;
      };
      let mainVideoPath: string;
      try { mainVideoPath = preparedVideo(payload.vocalReductionVideo, video.path); }
      catch (error) { cleanup(); res.status(400).json({ error: String(error) }); return; }
      command.input(mainVideoPath);

      const filters: string[] = [];
      const mixLabels: string[] = [];
      const vocalReductionStrength = Math.max(0, Math.min(1, Number(payload.vocalReductionStrength) || 0));
      const vocalReductionFilter = buildVocalReductionFilter(vocalReductionStrength, payload.vocalReductionVolume);
      const requestedVideoAds: { start: number; duration: number; track: "main" | "ad" }[] = payload.videoAds
        ? payload.videoAds.map((video) => ({ ...video, track: video.track ?? "ad" }))
        : payload.videoAd
          ? [{ ...payload.videoAd, track: "ad" }]
          : [];
      let insertedDuration = 0;
      const placedAdConfigs = requestedVideoAds
        .map((ad, index) => ({ ...ad, index }))
        .sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0) || a.index - b.index)
        .map((ad) => {
          const duration = Math.max(0.1, Number(ad.duration) || 0.1);
          const timelineStart = Math.max(0, Number(ad.start) || 0) + insertedDuration;
          insertedDuration += duration;
          return { ...ad, duration, timelineStart };
        });
      const adMuteExpression = placedAdConfigs
        .filter((ad) => ad.track !== "main")
        .map((ad) => `between(t,${ad.timelineStart.toFixed(3)},${(ad.timelineStart + ad.duration).toFixed(3)})`)
        .join("+");
      let inputIndex = 1;

      for (const track of payload.audioTracks || []) {
        const fileName = path.basename(
          track.file.split("?")[0].replace(/^.*\/api\/audio\//, "").replace(/^\/+/, ""),
        );
        const generatedPath = generatedAudioFiles.get(fileName);
        const filePath =
          (generatedPath && fs.existsSync(generatedPath) ? generatedPath : null) ??
          resolveAudioFile(audioDir, track.file) ??
          resolveAudioFile(defaultAudioDir, track.file);
        if (!filePath) {
          cleanup();
          res.status(400).json({
            success: false,
            error: `Generated audio file is missing: ${fileName}. Regenerate the audio before rendering.`,
          });
          return;
        }
        command.input(filePath);
        const idx = inputIndex++;
        const speed = Math.max(0.5, Math.min(2.5, track.speed || 1));
        const delay = Math.max(0, Math.round((track.start || 0) * 1000));
        filters.push(`[${idx}:a]${atempoChain(speed)},asetpts=N/SR/TB,adelay=${delay}:all=1,asetpts=N/SR/TB${adMuteExpression ? `,volume=0:enable='${adMuteExpression}'` : ""}[a${idx}]`);
        mixLabels.push(`[a${idx}]`);
      }

      if (bgmFile && payload.bgmTrack && !payload.bgmTrack.isMuted) {
        try {
          const bgmMetadata = await probeMedia(bgmFile.path);
          if (!bgmMetadata.streams.some((stream) => stream.codec_type === "audio")) {
            throw new Error("The selected BGM file has no audio stream.");
          }
        } catch (error) {
          cleanup();
          res.status(400).json({
            success: false,
            error: error instanceof Error ? error.message : "Could not read the selected BGM file.",
          });
          return;
        }
        command.input(bgmFile.path);
        const idx = inputIndex++;
        const delay = Math.max(0, Math.round((payload.bgmTrack.start || 0) * 1000));
        const volume = Math.max(0, Math.min(2, payload.bgmTrack.volume ?? 0.5));
        filters.push(`[${idx}:a]volume=${volume.toFixed(2)},asetpts=N/SR/TB,adelay=${delay}:all=1,asetpts=N/SR/TB[bgm]`);
        mixLabels.push("[bgm]");
      }

      let hasOriginalAudio = false;
      let videoLabel = "";
      try {
        const metadata = await probeMedia(mainVideoPath);
        hasOriginalAudio = metadata.streams.some((stream) => stream.codec_type === "audio");
        const videoAds: { path: string; inputIndex: number; start: number; duration: number; timelineStart: number; hasAudio: boolean }[] = [];
        for (const [adIndex, adFile] of videoAdFiles.entries()) {
          const adConfig = requestedVideoAds[adIndex];
          if (!adConfig) continue;
          const adPath = preparedVideo(payload.videoAds?.[adIndex]?.vocalReductionVideo, adFile.path);
          const adMetadata = await probeMedia(adPath);
          if (!adMetadata.streams.some((stream) => stream.codec_type === "video")) throw new Error("The video ad has no video stream.");
          const adInputIndex = inputIndex++;
          const start = Math.max(0, Number(adConfig.start) || 0);
          const duration = Math.max(0.1, Number(adConfig.duration) || 0.1);
          const placedConfig = placedAdConfigs.find((item) => item.index === adIndex);
          const timelineStart = placedConfig?.timelineStart ?? start;
          command.input(adPath);
          const hasAudio = adMetadata.streams.some((stream) => stream.codec_type === "audio");
          videoAds.push({ path: adFile.path, inputIndex: adInputIndex, start, duration, timelineStart, hasAudio });
          if (hasAudio && (!payload.isOriginalAudioMuted || adConfig.track !== "main")) {
            const delay = Math.round(timelineStart * 1000);
            const reduceVocals = adConfig.track === "main" && vocalReductionFilter ? `,${vocalReductionFilter}` : "";
            filters.push(`[${adInputIndex}:a]atrim=duration=${duration.toFixed(3)}${reduceVocals},asetpts=N/SR/TB,adelay=${delay}:all=1[videoAdAudio${adIndex}]`);
            mixLabels.push(`[videoAdAudio${adIndex}]`);
          }
        }
        const images: { kind: OverlayKind; path: string; inputIndex: number; placement?: OverlayPlacement; loop?: boolean }[] = [];
        for (const [kind, file] of [["logo", logoFile], ["banner", bannerFile]] as const) {
          if (!file) continue;
          const maxSize = kind === "banner" ? 100 * 1024 * 1024 : 10 * 1024 * 1024;
          if (file.size > maxSize) throw new Error(`The ${kind} must be ${kind === "banner" ? "100" : "10"} MB or smaller.`);
          const loop = kind === "banner" && (file.mimetype === "image/gif" || file.mimetype.startsWith("video/") || /\.(gif|mp4|m4v|mov|webm|avi|mkv)$/i.test(file.originalname));
          command.input(file.path);
          if (loop) command.inputOptions(["-stream_loop", "-1"]);
          images.push({
            kind,
            path: file.path,
            inputIndex: inputIndex++,
            placement: payload.overlayPlacements?.[kind],
            loop,
          });
        }
        const stream = metadata.streams.find((item) => item.codec_type === "video");
        if (!stream) throw new Error("No video stream found.");
        let baseVideoLabel = "0:v:0";
        if (videoAds.length) {
          const sourceDuration = Math.max(0, Number(metadata.format.duration) || 0);
          const size = displaySize(stream);
          const pieces: string[] = [];
          let sourceCursor = 0;
          let timelineCursor = 0;
          for (const [index, ad] of [...videoAds].sort((a, b) => a.start - b.start || a.timelineStart - b.timelineStart).entries()) {
            const insertion = Math.max(sourceCursor, Math.min(sourceDuration, ad.start));
            if (insertion > sourceCursor) {
              filters.push(`[0:v:0]trim=start=${sourceCursor.toFixed(3)}:end=${insertion.toFixed(3)},setpts=PTS-STARTPTS,scale=${size.width}:${size.height},setsar=1[mainVideoPart${index}]`);
              pieces.push(`[mainVideoPart${index}]`);
              if (!payload.isOriginalAudioMuted && hasOriginalAudio) {
                const delay = Math.round(timelineCursor * 1000);
                filters.push(`[0:a]atrim=start=${sourceCursor.toFixed(3)}:end=${insertion.toFixed(3)}${vocalReductionFilter ? `,${vocalReductionFilter}` : ""},asetpts=PTS-STARTPTS,adelay=${delay}:all=1[mainAudioPart${index}]`);
                mixLabels.unshift(`[mainAudioPart${index}]`);
              }
              timelineCursor += insertion - sourceCursor;
            }
            filters.push(`[${ad.inputIndex}:v:0]trim=duration=${ad.duration.toFixed(3)},setpts=PTS-STARTPTS,scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease,pad=${size.width}:${size.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1[insertedAd${index}]`);
            pieces.push(`[insertedAd${index}]`);
            timelineCursor += ad.duration;
            sourceCursor = insertion;
          }
          if (sourceCursor < sourceDuration) {
            filters.push(`[0:v:0]trim=start=${sourceCursor.toFixed(3)}:end=${sourceDuration.toFixed(3)},setpts=PTS-STARTPTS,scale=${size.width}:${size.height},setsar=1[mainVideoTail]`);
            pieces.push("[mainVideoTail]");
            if (!payload.isOriginalAudioMuted && hasOriginalAudio) {
              const delay = Math.round(timelineCursor * 1000);
              filters.push(`[0:a]atrim=start=${sourceCursor.toFixed(3)}:end=${sourceDuration.toFixed(3)}${vocalReductionFilter ? `,${vocalReductionFilter}` : ""},asetpts=PTS-STARTPTS,adelay=${delay}:all=1[mainAudioTail]`);
              mixLabels.unshift("[mainAudioTail]");
            }
          }
          filters.push(`${pieces.join("")}concat=n=${pieces.length}:v=1:a=0[insertedVideo]`);
          baseVideoLabel = "insertedVideo";
        } else if (!payload.isOriginalAudioMuted && hasOriginalAudio) {
          filters.push(`[0:a]${vocalReductionFilter || "anull"}[orig]`);
          mixLabels.unshift("[orig]");
        }
        if (images.length || payload.blurBoxes?.length || videoAds.length) {
          const overlay = await buildOverlayFilters(stream, images, payload.blurBoxes || [], [], baseVideoLabel);
          filters.push(...overlay.filters);
          videoLabel = overlay.outputLabel;
        }
      } catch (error) {
        cleanup();
        res.status(400).json({ success: false, error: `Could not prepare video overlays: ${error instanceof Error ? error.message : String(error)}` });
        return;
      }

      let finalLabel = "";
      if (mixLabels.length === 0) {
        finalLabel = "";
      } else if (mixLabels.length === 1) {
        finalLabel = mixLabels[0].slice(1, -1);
      } else {
        filters.push(`${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:normalize=0[aout]`);
        finalLabel = "aout";
      }

      if (filters.length > 0) {
        command.complexFilter(filters);
      }

      const outputOptions = ["-map", videoLabel ? `[${videoLabel}]` : "0:v:0"];
      if (finalLabel) {
        outputOptions.push("-map", `[${finalLabel}]`, "-c:a", "aac", "-b:a", "192k");
      } else {
        outputOptions.push("-an");
      }
      if (videoLabel) {
        outputOptions.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p");
      } else {
        outputOptions.push("-c:v", "copy");
      }
      outputOptions.push("-y");

      command
        .outputOptions(outputOptions)
        .on("start", (commandLine) => console.log("FFmpeg:", commandLine))
        .on("error", (error, _stdout, stderr) => {
          const detail = stderr?.trim();
          const message = detail ? `${error.message}\n${detail.slice(-4000)}` : error.message;
          console.error("Render error:", message);
          cleanup();
          if (!res.headersSent) {
            res.status(500).json({ success: false, error: message });
          }
        })
        .on("end", () => {
          cleanup();
          renderedFiles.add(outputPath);
          res.json({
            success: true,
            downloadUrl: `/api/download?file=${encodeURIComponent(outputPath)}`,
          });
        })
        .save(outputPath);
    },
  );

  app.get("/api/download", (req: Request, res: Response) => {
    const file = String(req.query.file || "");
    if (!file || !renderedFiles.has(file) || !fs.existsSync(file)) {
      res.status(404).send("Not found");
      return;
    }
    res.download(file);
  });

  app.use(express.static(outDir));

  return app;
}
