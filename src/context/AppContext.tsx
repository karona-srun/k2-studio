"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AppSettings,
  BgmTrack,
  BlurBox,
  VoiceProfileId,
  ImageOverlay,
  RenderBgm,
  RenderPayload,
  SubtitleSegment,
  ThemeColors,
  ToastMessage,
  ToastType,
  VideoAd,
} from "@/lib/types";
import {
  DEFAULT_EXPORT_PATH,
  DEFAULT_MODEL,
  DEFAULT_TEMP_PATH,
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  loadSettings,
  loadTheme,
  resetTheme as persistResetTheme,
  saveApiKeys,
  saveExportPath,
  saveModel,
  saveTempPath,
  saveTheme,
  saveThemeMode,
} from "@/lib/storage";
import { fetchAudioDuration, generateAudio, mediaUrl, openFolder, renderVideo } from "@/lib/api";
import { transcribeVideo, TranscriptionCancelled } from "@/lib/gemini";
import { parseTimeToSeconds, clampSeconds } from "@/lib/time";
import {
  getTimelineDuration,
  mapSourceRangeToTimeline,
  sourceTimeToTimelineTime,
  timelineTimeToSourceTime,
} from "@/lib/video-ads";
import { buildSrt, parseSrt } from "@/lib/srt";
import { getVoiceProfile } from "@/lib/voices";
import type { OverlayKind, OverlayPlacement } from "../../electron/overlay-layout";

export interface RenderState {
  isOpen: boolean;
  title: string;
  progress: number;
  isRendering: boolean;
  success: boolean;
  error: string | null;
  downloadUrl: string | null;
}

interface AppContextValue {
  // theme
  isDark: boolean;
  theme: ThemeColors;
  toggleMode: () => void;
  updateThemeColor: (key: keyof ThemeColors, value: string) => void;
  resetTheme: () => void;

  // settings
  settings: AppSettings;
  exportPath: string;
  setModel: (model: string) => void;
  setTempPath: (path: string) => void;
  setExportPath: (path: string) => void;
  addApiKey: (key: string) => void;
  removeApiKey: (key: string) => void;

  // media
  videoFile: File | null;
  videoUrl: string | null
  videoDuration: number;
  timelineDuration: number;
  setVideoDuration: (duration: number) => void;
  loadVideo: (file: File) => void;
  bgm: BgmTrack;
  loadBgm: (file: File) => void;
  removeBgm: () => void;
  updateBgm: (patch: Partial<BgmTrack>) => void;
  videoAds: VideoAd[];
  loadVideoAd: (file: File, start?: number) => Promise<void>;
  updateVideoAd: (id: string, patch: Partial<Pick<VideoAd, "start" | "duration">>) => void;
  removeVideoAd: (id: string) => void;
  clearVideoAds: () => void;
  logo: ImageOverlay | null;
  banner: ImageOverlay | null;
  loadOverlay: (kind: OverlayKind, file: File) => Promise<void>;
  removeOverlay: (kind: OverlayKind) => void;
  updateOverlayPlacement: (kind: OverlayKind, placement: OverlayPlacement) => void;
  blurBoxes: BlurBox[];
  addBlurBox: () => void;
  updateBlurBox: (id: string, patch: Partial<BlurBox>) => void;
  removeBlurBox: (id: string) => void;
  clearBlurBoxes: () => void;
  isOriginalAudioMuted: boolean;
  toggleOriginalAudio: () => void;
  showSubtitles: boolean;
  toggleShowSubtitles: () => void;
  subtitleSize: number;
  setSubtitleSize: (size: number) => void;
  clearAll: () => void;

  // subtitles
  segments: SubtitleSegment[];
  setSegments: (updater: SubtitleSegment[] | ((prev: SubtitleSegment[]) => SubtitleSegment[])) => void;
  activeSegment: SubtitleSegment | undefined;
  history: SubtitleSegment[][];
  restoreSnapshot: (snapshot: SubtitleSegment[]) => void;
  updateSegment: (id: string, patch: Partial<SubtitleSegment>) => void;
  setAllVoices: (gender: VoiceProfileId) => void;
  importSrt: (file: File) => Promise<void>;
  exportSrt: () => Promise<void>;

  // selection
  selection: string[];
  setSelection: (updater: string[] | ((prev: string[]) => string[])) => void;

  // transcription
  isTranscribing: boolean;
  startTranscription: () => Promise<void>;
  cancelTranscription: () => void;

  // audio generation
  isGeneratingAudio: boolean;
  generateSelectedAudio: () => Promise<void>;
  stopAudioGeneration: () => void;
  playSegment: (segment: SubtitleSegment) => void;

  // render
  render: RenderState;
  openRenderModal: () => void;
  closeRenderModal: () => void;
  setRenderTitle: (title: string) => void;
  startRender: () => Promise<void>;
  revealExportFolder: () => Promise<void>;

  // ui
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  toasts: ToastMessage[];
  pushToast: (message: string, type?: ToastType) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEFAULT_BGM: BgmTrack = {
  src: null,
  file: null,
  name: "",
  start: 0,
  duration: 0,
  volume: 0.5,
  isMuted: false,
  fadeIn: 0,
  fadeOut: 0,
};

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().substring(0, 8);
  }
  return Math.random().toString(36).substring(2, 10);
}

export function AppProvider({ children }: { children: ReactNode }) {
  // Keep the server render and the client's first render identical. Persisted
  // browser preferences are applied after hydration in the effect below.
  const [isDark, setIsDark] = useState(true);
  const [darkTheme, setDarkTheme] = useState<ThemeColors>(DEFAULT_THEME_DARK);
  const [lightTheme, setLightTheme] = useState<ThemeColors>(DEFAULT_THEME_LIGHT);
  const theme = isDark ? darkTheme : lightTheme;

  const [settings, setSettings] = useState<AppSettings>(() => ({
    model: DEFAULT_MODEL,
    tempPath: DEFAULT_TEMP_PATH,
    exportPath: DEFAULT_EXPORT_PATH,
    apiKeys: [],
  }));
  const [exportPath, setExportPathState] = useState<string>(DEFAULT_EXPORT_PATH);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);

  const [bgm, setBgm] = useState<BgmTrack>(DEFAULT_BGM);
  const [videoAds, setVideoAds] = useState<VideoAd[]>([]);
  const timelineDuration = useMemo(
    () => getTimelineDuration(videoAds, videoDuration),
    [videoAds, videoDuration],
  );
  const videoAdUrls = useRef<Set<string>>(new Set());
  const [overlays, setOverlays] = useState<Record<OverlayKind, ImageOverlay | null>>({ logo: null, banner: null });
  const { logo, banner } = overlays;
  const overlayRequests = useRef({ logo: 0, banner: 0 });
  useEffect(() => () => { if (logo) URL.revokeObjectURL(logo.url); }, [logo]);
  useEffect(() => () => { if (banner) URL.revokeObjectURL(banner.url); }, [banner]);
  useEffect(() => {
    const currentUrls = new Set(videoAds.map((ad) => ad.url));
    videoAdUrls.current.forEach((url) => { if (!currentUrls.has(url)) URL.revokeObjectURL(url); });
    videoAdUrls.current = currentUrls;
  }, [videoAds]);
  useEffect(() => () => videoAdUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  useEffect(() => () => {
    overlayRequests.current.logo++;
    overlayRequests.current.banner++;
  }, []);
  const [isOriginalAudioMuted, setIsOriginalAudioMuted] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [subtitleSize, setSubtitleSizeState] = useState(12);
  const [blurBoxes, setBlurBoxes] = useState<BlurBox[]>([]);

  const [segments, setSegmentsState] = useState<SubtitleSegment[]>([]);
  const [history, setHistory] = useState<SubtitleSegment[][]>([]);
  const [selection, setSelectionState] = useState<string[]>([]);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [render, setRender] = useState<RenderState>({
    isOpen: false,
    title: "",
    progress: 0,
    isRendering: false,
    success: false,
    error: null,
    downloadUrl: null,
  });

  const transcribeController = useRef<AbortController | null>(null);
  const stopFlag = useRef(false);
  const audioCache = useRef<Record<string, HTMLAudioElement>>({});
  const toastTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const storedTheme = loadTheme();
    const storedSettings = loadSettings();

    setIsDark(storedTheme.isDark);
    setDarkTheme(storedTheme.dark);
    setLightTheme(storedTheme.light);
    setSettings(storedSettings);
    setExportPathState(storedSettings.exportPath);
  }, []);

  const pushToast = useCallback((message: string, type: ToastType = "error") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    toastTimers.current[id] = setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
      delete toastTimers.current[id];
    }, 3500);
  }, []);

  // ------------------------------------------------------------------ theme
  const toggleMode = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      saveThemeMode(next);
      return next;
    });
  }, []);

  const updateThemeColor = useCallback(
    (key: keyof ThemeColors, value: string) => {
      if (isDark) {
        setDarkTheme((prev) => {
          const next = { ...prev, [key]: value };
          saveTheme(true, next);
          return next;
        });
      } else {
        setLightTheme((prev) => {
          const next = { ...prev, [key]: value };
          saveTheme(false, next);
          return next;
        });
      }
    },
    [isDark],
  );

  const resetTheme = useCallback(() => {
    persistResetTheme(isDark);
    if (isDark) setDarkTheme(DEFAULT_THEME_DARK);
    else setLightTheme(DEFAULT_THEME_LIGHT);
  }, [isDark]);

  // ---------------------------------------------------------------- settings
  const setModel = useCallback((model: string) => {
    saveModel(model);
    setSettings((prev) => ({ ...prev, model }));
  }, []);

  const setTempPath = useCallback((path: string) => {
    saveTempPath(path);
    setSettings((prev) => ({ ...prev, tempPath: path }));
  }, []);

  const setExportPath = useCallback((path: string) => {
    saveExportPath(path);
    setExportPathState(path);
    setSettings((prev) => ({ ...prev, exportPath: path }));
  }, []);

  const addApiKey = useCallback(
    (key: string) => {
      const trimmed = key.trim();
      if (!trimmed) return;
      setSettings((prev) => {
        if (prev.apiKeys.includes(trimmed)) return prev;
        const apiKeys = [...prev.apiKeys, trimmed];
        saveApiKeys(apiKeys);
        return { ...prev, apiKeys };
      });
    },
    [],
  );

  const removeApiKey = useCallback((key: string) => {
    setSettings((prev) => {
      const apiKeys = prev.apiKeys.filter((item) => item !== key);
      saveApiKeys(apiKeys);
      return { ...prev, apiKeys };
    });
  }, []);

  // -------------------------------------------------------------------- data
  const setSegments = useCallback(
    (updater: SubtitleSegment[] | ((prev: SubtitleSegment[]) => SubtitleSegment[])) => {
      setSegmentsState((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [],
  );

  const pushHistory = useCallback((snapshot: SubtitleSegment[]) => {
    setHistory((prev) => [...prev.slice(-49), snapshot.map((segment) => ({ ...segment }))]);
  }, []);

  const restoreSnapshot = useCallback((snapshot: SubtitleSegment[]) => {
    setSegmentsState(snapshot.map((segment) => ({ ...segment })));
  }, []);

  const updateSegment = useCallback((id: string, patch: Partial<SubtitleSegment>) => {
    if (patch.gender && audioCache.current[id]) {
      audioCache.current[id].pause();
      delete audioCache.current[id];
    }
    setSegmentsState((prev) => prev.map((segment) => {
      if (segment.id !== id) return segment;
      const voiceChanged = patch.gender && patch.gender !== segment.gender;
      return {
        ...segment,
        ...patch,
        ...(voiceChanged ? { audioUrl: null, audioStatus: "idle" as const, baseAudioDuration: 0, audioStart: segment.textStart, audioEnd: segment.textEnd } : {}),
      };
    }));
  }, []);

  const setAllVoices = useCallback((gender: VoiceProfileId) => {
    Object.values(audioCache.current).forEach((audio) => audio.pause());
    audioCache.current = {};
    setSegmentsState((prev) => prev.map((segment) => segment.gender === gender ? segment : {
      ...segment, gender, audioUrl: null, audioStatus: "idle", baseAudioDuration: 0,
      audioStart: segment.textStart, audioEnd: segment.textEnd,
    }));
  }, []);

  const setSelection = useCallback((updater: string[] | ((prev: string[]) => string[])) => {
    setSelectionState((prev) => (typeof updater === "function" ? updater(prev) : updater));
  }, []);

  const activeSegment = useMemo(
    () => segments.find((segment) => segment.status === "active"),
    [segments],
  );

  // -------------------------------------------------------------- media load
  const loadOverlay = useCallback(async (kind: OverlayKind, file: File) => {
    const request = ++overlayRequests.current[kind];
    const isPngOrJpeg = /\.(png|jpe?g)$/i.test(file.name) && (!file.type || ["image/png", "image/jpeg"].includes(file.type));
    const isVideoMedia = file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|avi|mkv)$/i.test(file.name);
    const isImageMedia = file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(file.name);
    if ((kind === "logo" && !isPngOrJpeg) || (kind === "banner" && !isImageMedia && !isVideoMedia)) {
      pushToast(kind === "banner" ? "Choose an image, GIF, or video file for your banner." : "Choose a PNG or JPG image for your logo.", "error");
      return;
    }
    const maxSize = kind === "banner" ? 100 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maxSize) {
      pushToast(`${kind === "banner" ? "Banner media" : "Logo images"} must be ${kind === "banner" ? "100" : "10"} MB or smaller.`, "error");
      return;
    }
    const mediaType = isVideoMedia ? "video" : "image";
    const url = URL.createObjectURL(file);
    try {
      const dimensions = mediaType === "video"
        ? await new Promise<{ width: number; height: number }>((resolve, reject) => {
            const video = document.createElement("video");
            video.preload = "metadata";
            video.muted = true;
            video.onloadedmetadata = () => resolve({ width: video.videoWidth, height: video.videoHeight });
            video.onerror = () => reject(new Error("Invalid video"));
            video.src = url;
          })
        : await (async () => {
            const image = new Image();
            image.src = url;
            await image.decode();
            return { width: image.naturalWidth, height: image.naturalHeight };
          })();
      if (!dimensions.width || !dimensions.height) throw new Error("Invalid media");

      if (overlayRequests.current[kind] !== request) {
        URL.revokeObjectURL(url);
        return;
      }
      setOverlays((prev) => ({
        ...prev,
        [kind]: { file, url, mediaType, width: dimensions.width, height: dimensions.height, placement: null },
      }));
    } catch {
      URL.revokeObjectURL(url);
      if (overlayRequests.current[kind] === request) pushToast("Could not read this media file. Choose another image, GIF, or video.", "error");
    }
  }, [pushToast]);

  const removeOverlay = useCallback((kind: OverlayKind) => {
    overlayRequests.current[kind]++;
    setOverlays((prev) => ({ ...prev, [kind]: null }));
  }, []);

  const updateOverlayPlacement = useCallback((kind: OverlayKind, placement: OverlayPlacement) => {
    setOverlays((prev) => {
      const overlay = prev[kind];
      return overlay ? { ...prev, [kind]: { ...overlay, placement } } : prev;
    });
  }, []);

  const loadVideo = useCallback(
    (file: File) => {
      setVideoFile(file);
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setVideoDuration(0);
    },
    [],
  );

  const loadVideoAd = useCallback(async (file: File, start = 0) => {
    if (!file.type.startsWith("video/") && !/\.(mp4|m4v|mov|webm|avi|mkv)$/i.test(file.name)) {
      pushToast("Choose a valid video file for the ad track.", "error");
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const duration = await new Promise<number>((resolve, reject) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () => resolve(video.duration);
        video.onerror = () => reject(new Error("Invalid video"));
        video.src = url;
      });
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("Invalid duration");
      const safeStart = timelineTimeToSourceTime(start, videoAds, videoDuration);
      setVideoAds((prev) => [...prev, {
        id: uid(),
        file,
        url,
        name: file.name,
        start: safeStart,
        duration,
        sourceDuration: duration,
      }]);
    } catch {
      URL.revokeObjectURL(url);
      pushToast("Could not read this video ad. Choose another video file.", "error");
    }
  }, [pushToast, videoAds, videoDuration]);

  const updateVideoAd = useCallback((id: string, patch: Partial<Pick<VideoAd, "start" | "duration">>) => {
    setVideoAds((prev) => prev.map((ad) => ad.id === id ? { ...ad, ...patch } : ad));
  }, []);

  const removeVideoAd = useCallback((id: string) => {
    setVideoAds((prev) => prev.filter((ad) => ad.id !== id));
  }, []);
  const clearVideoAds = useCallback(() => setVideoAds([]), []);

  const loadBgm = useCallback((file: File) => {
    setBgm((prev) => {
      if (prev.src?.startsWith("blob:")) URL.revokeObjectURL(prev.src);
      return {
        src: URL.createObjectURL(file),
        file,
        name: file.name,
        start: 0,
        duration: 0,
        volume: 0.5,
        isMuted: false,
        fadeIn: 0,
        fadeOut: 0,
      };
    });
  }, []);

  const removeBgm = useCallback(() => {
    setBgm((prev) => {
      if (prev.src?.startsWith("blob:")) URL.revokeObjectURL(prev.src);
      return { ...DEFAULT_BGM };
    });
  }, []);

  const updateBgm = useCallback((patch: Partial<BgmTrack>) => {
    setBgm((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleOriginalAudio = useCallback(() => setIsOriginalAudioMuted((prev) => !prev), []);
  const toggleShowSubtitles = useCallback(() => setShowSubtitles((prev) => !prev), []);
  const setSubtitleSize = useCallback((size: number) => {
    setSubtitleSizeState(Math.max(12, Math.min(48, Math.round(size))));
  }, []);
  const addBlurBox = useCallback(() => {
    setBlurBoxes((prev) => [
      ...prev,
      { id: uid(), x: 0.35, y: 0.38, width: 0.3, height: 0.16 },
    ]);
  }, []);
  const updateBlurBox = useCallback((id: string, patch: Partial<BlurBox>) => {
    setBlurBoxes((prev) => prev.map((box) => box.id === id ? { ...box, ...patch } : box));
  }, []);
  const removeBlurBox = useCallback((id: string) => {
    setBlurBoxes((prev) => prev.filter((box) => box.id !== id));
  }, []);
  const clearBlurBoxes = useCallback(() => setBlurBoxes([]), []);

  const clearAll = useCallback(() => {
    overlayRequests.current.logo++;
    overlayRequests.current.banner++;
    setOverlays({ logo: null, banner: null });
    setSegmentsState([]);
    setSelectionState([]);
    setHistory([]);
    setBlurBoxes([]);
    setVideoAds([]);
    setSubtitleSizeState(12);
    setVideoFile(null);
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setVideoDuration(0);
    removeBgm();
    setIsOriginalAudioMuted(false);
  }, [removeBgm]);

  // --------------------------------------------------------------- srt i/o
  const importSrt = useCallback(
    async (file: File) => {
      const content = await file.text();
      const parsed = parseSrt(content);
      setSegmentsState((prev) => {
        pushHistory(prev);
        return parsed;
      });
      pushToast(`Imported ${parsed.length} subtitle lines.`, "success");
    },
    [pushHistory, pushToast],
  );

  const exportSrt = useCallback(async () => {
    if (segments.length === 0) {
      pushToast("No subtitles to export.", "warning");
      return;
    }
    const exportSegments = segments.flatMap((segment) =>
      mapSourceRangeToTimeline(
        parseTimeToSeconds(segment.textStart),
        parseTimeToSeconds(segment.textEnd),
        videoAds,
        videoDuration,
      ).map((range, index) => ({
        ...segment,
        id: `${segment.id}-${index}`,
        textStart: range.start.toFixed(3),
        textEnd: range.end.toFixed(3),
      })),
    );
    const content = buildSrt(exportSegments);
    const fileName = videoFile ? `${videoFile.name.replace(/\.[^/.]+$/, "")}.srt` : "project_subtitles.srt";

    const w = window as unknown as {
      showSaveFilePicker?: (options: unknown) => Promise<{ createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }> }>;
    };

    if (w.showSaveFilePicker) {
      try {
        const handle = await w.showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: "SRT Subtitles File", accept: { "text/plain": [".srt"] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return;
      } catch (error) {
        if ((error as DOMException).name === "AbortError") return;
      }
    }

    const blob = new Blob([content], { type: "text/srt;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [segments, videoAds, videoDuration, videoFile, pushToast]);

  // -------------------------------------------------------------- transcribe
  const startTranscription = useCallback(async () => {
    if (!videoFile) {
      pushToast("Please upload a video first.", "error");
      return;
    }
    if (settings.apiKeys.length === 0) {
      pushToast("Please add at least one Gemini API Key in Settings.", "error");
      setSettingsOpen(true);
      return;
    }

    setIsTranscribing(true);
    const controller = new AbortController();
    transcribeController.current = controller;

    try {
      pushToast("Analyzing video with Gemini...", "info");
      const result = await transcribeVideo({
        videoFile,
        apiKeys: settings.apiKeys,
        model: settings.model,
        videoDuration,
        signal: controller.signal,
      });
      setSegmentsState((prev) => {
        pushHistory(prev);
        return result;
      });
      pushToast("Transcription complete.", "success");
    } catch (error) {
      if (error instanceof TranscriptionCancelled) {
        pushToast("Transcription cancelled.", "info");
      } else {
        pushToast(error instanceof Error ? error.message : "Transcription failed.", "error");
      }
    } finally {
      setIsTranscribing(false);
      transcribeController.current = null;
    }
  }, [videoFile, settings.apiKeys, settings.model, videoDuration, pushHistory, pushToast]);

  const cancelTranscription = useCallback(() => {
    transcribeController.current?.abort();
    setIsTranscribing(false);
  }, []);

  // ----------------------------------------------------------- audio gen
  const retimeSegments = useCallback((items: SubtitleSegment[], duration: number): SubtitleSegment[] => {
    const sorted = [...items].sort(
      (a, b) => parseTimeToSeconds(a.textStart) - parseTimeToSeconds(b.textStart),
    );
    const copy = items.map((segment) => ({ ...segment }));

    sorted.forEach((segment, index) => {
      if (segment.audioStatus !== "ready" || !segment.baseAudioDuration) return;
      const next = sorted[index + 1];
      const start = parseTimeToSeconds(segment.textStart);
      const available = next ? parseTimeToSeconds(next.textStart) - start : duration - start;
      const scaled = segment.baseAudioDuration / (segment.speed || 1);
      if (scaled > available && available > 0.1) {
        let speed = segment.baseAudioDuration / available;
        speed = Math.max(0.5, Math.min(2.5, speed));
        const target = copy.find((item) => item.id === segment.id);
        if (target) {
          let end = start + segment.baseAudioDuration / speed;
          if (duration > 0 && end > duration) end = duration;
          target.speed = speed;
          target.audioEnd = end.toFixed(2);
        }
      }
    });

    return copy;
  }, []);

  const generateSelectedAudio = useCallback(async () => {
    const selected = segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => selection.includes(`text-${segment.id}`) || selection.includes(`audio-${segment.id}`));

    if (selected.length === 0) {
      pushToast("Please select at least one subtitle block.", "warning");
      return;
    }

    setIsGeneratingAudio(true);
    stopFlag.current = false;

    const concurrency = 3;
    let fatal = false;

    const worker = async ({ segment, index }: { segment: SubtitleSegment; index: number }) => {
      setSegmentsState((prev) =>
        prev.map((item, i) => (i === index ? { ...item, audioStatus: "generating" } : item)),
      );

      try {
        const response = await generateAudio({
          text: segment.text,
          gender: segment.gender,
          tempPath: settings.tempPath,
          index: segment.id,
          speed: segment.speed,
        });

        if (!response.success || !response.url) {
          setSegmentsState((prev) =>
            prev.map((item, i) => (i === index ? { ...item, audioStatus: "idle" } : item)),
          );
          return { success: false, fatal: true, error: response.error || "Audio generation failed." };
        }

        const url = `${response.url}&t=${Date.now()}`;
        const duration = await fetchAudioDuration(url);

        if (audioCache.current[segment.id]) {
          audioCache.current[segment.id].pause();
          audioCache.current[segment.id].src = "";
          delete audioCache.current[segment.id];
        }

        setSegmentsState((prev) =>
          prev.map((item, i) =>
            i === index
              ? {
                  ...item,
                  audioStatus: "ready",
                  audioUrl: url,
                  baseAudioDuration: duration,
                  audioStart: item.textStart,
                  audioEnd: (parseTimeToSeconds(item.textStart) + duration / (item.speed || 1)).toFixed(2),
                }
              : item,
          ),
        );
        return { success: true, fatal: false };
      } catch (error) {
        setSegmentsState((prev) =>
          prev.map((item, i) => (i === index ? { ...item, audioStatus: "idle" } : item)),
        );
        return {
          success: false,
          fatal: true,
          error: error instanceof Error ? error.message : "Audio generation failed.",
        };
      }
    };

    for (let i = 0; i < selected.length; i += concurrency) {
      if (stopFlag.current || fatal) break;
      const batch = selected.slice(i, i + concurrency);
      const results = await Promise.all(batch.map((entry) => worker(entry)));
      const failed = results.find((result) => result.fatal);
      if (failed) {
        pushToast(failed.error || "Audio generation failed.", "error");
        fatal = true;
      }
    }

    setSegmentsState((prev) => retimeSegments(prev, videoDuration));
    setIsGeneratingAudio(false);
  }, [segments, selection, settings.tempPath, videoDuration, retimeSegments, pushToast]);

  const stopAudioGeneration = useCallback(() => {
    stopFlag.current = true;
    setIsGeneratingAudio(false);
  }, []);

  const playSegment = useCallback(
    (segment: SubtitleSegment) => {
      if (segment.audioUrl) {
        let audio = audioCache.current[segment.id];
        if (!audio) {
          audio = new Audio(mediaUrl(segment.audioUrl));
          audioCache.current[segment.id] = audio;
        }
        audio.playbackRate = segment.speed || 1;
        void audio.play();
        return;
      }

      if (typeof window === "undefined" || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(segment.text);
      const profile = getVoiceProfile(segment.gender);
      utterance.lang = "km-KH";
      utterance.pitch = profile.previewPitch;
      utterance.rate = (segment.speed || 1) * profile.previewRate;
      window.speechSynthesis.speak(utterance);
    },
    [],
  );

  // ------------------------------------------------------------------ render
  const openRenderModal = useCallback(() => {
    if (!videoFile) {
      pushToast("Please load a video first to render.", "error");
      return;
    }
    setRender({
      isOpen: true,
      title: `${videoFile.name.replace(/\.[^/.]+$/, "")}.mp4`,
      progress: 0,
      isRendering: false,
      success: false,
      error: null,
      downloadUrl: null,
    });
  }, [videoFile, pushToast]);

  const closeRenderModal = useCallback(() => {
    setRender((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const setRenderTitle = useCallback((title: string) => {
    setRender((prev) => ({ ...prev, title }));
  }, []);

  const startRender = useCallback(async () => {
    if (!videoFile) return;

    setRender((prev) => ({ ...prev, isRendering: true, progress: 0, error: null }));

    const bgmTrack: RenderBgm | null = bgm.src
      ? { name: bgm.name, start: bgm.start, volume: bgm.volume, isMuted: bgm.isMuted }
      : null;

    const payload: RenderPayload = {
      audioTracks: segments
        .filter((segment) => segment.audioStatus === "ready" && segment.audioUrl)
        .map((segment) => ({
          file: segment.audioUrl!.split("&t=")[0],
          start: sourceTimeToTimelineTime(parseFloat(segment.audioStart), videoAds, videoDuration),
          speed: segment.speed || 1,
          duration: segment.baseAudioDuration
            ? segment.baseAudioDuration / (segment.speed || 1)
            : parseTimeToSeconds(segment.audioEnd) - parseTimeToSeconds(segment.audioStart),
        })),
      bgmTrack,
      blurBoxes,
      overlayPlacements: {
        ...(logo?.placement ? { logo: logo.placement } : {}),
        ...(banner?.placement ? { banner: banner.placement } : {}),
      },
      videoAds: videoAds.map((ad) => ({ start: ad.start, duration: ad.duration })),
      isOriginalAudioMuted,
      outputFileName: render.title,
      exportPath,
    };

    const formData = new FormData();
    formData.append("videoFile", videoFile);
    formData.append("data", JSON.stringify(payload));
    if (bgm.file) formData.append("bgmFile", bgm.file);
    if (logo) formData.append("logoFile", logo.file);
    if (banner) formData.append("bannerFile", banner.file);
    videoAds.forEach((ad) => formData.append("videoAdFiles", ad.file));

    let progress = 0;
    const timer = setInterval(() => {
      progress += (100 - progress) * 0.1;
      setRender((prev) => ({ ...prev, progress: Math.min(90, Math.floor(progress)) }));
    }, 500);

    try {
      const result = await renderVideo(formData);
      clearInterval(timer);
      if (!result.success) {
        setRender((prev) => ({
          ...prev,
          isRendering: false,
          error: result.error || "Render failed.",
        }));
        return;
      }
      setRender((prev) => ({
        ...prev,
        isRendering: false,
        progress: 100,
        success: true,
        downloadUrl: result.downloadUrl ?? null,
      }));
    } catch (error) {
      clearInterval(timer);
      setRender((prev) => ({
        ...prev,
        isRendering: false,
        error: error instanceof Error ? error.message : "Failed to connect to the render engine.",
      }));
    }
  }, [videoFile, bgm, videoAds, logo, banner, blurBoxes, segments, isOriginalAudioMuted, render.title, exportPath]);

  const revealExportFolder = useCallback(async () => {
    try {
      await openFolder(exportPath || DEFAULT_EXPORT_PATH);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : `Could not open folder: ${exportPath}`, "error");
    }
  }, [exportPath, pushToast]);

  const value: AppContextValue = {
    isDark,
    theme,
    toggleMode,
    updateThemeColor,
    resetTheme,
    settings,
    exportPath,
    setModel,
    setTempPath,
    setExportPath,
    addApiKey,
    removeApiKey,
    videoFile,
    videoUrl,
    videoDuration,
    timelineDuration,
    setVideoDuration,
    loadVideo,
    bgm,
    loadBgm,
    removeBgm,
    updateBgm,
    videoAds,
    loadVideoAd,
    updateVideoAd,
    removeVideoAd,
    clearVideoAds,
    logo,
    banner,
    loadOverlay,
    removeOverlay,
    updateOverlayPlacement,
    blurBoxes,
    addBlurBox,
    updateBlurBox,
    removeBlurBox,
    clearBlurBoxes,
    isOriginalAudioMuted,
    toggleOriginalAudio,
    showSubtitles,
    toggleShowSubtitles,
    subtitleSize,
    setSubtitleSize,
    clearAll,
    segments,
    setSegments,
    activeSegment,
    history,
    restoreSnapshot,
    updateSegment,
    setAllVoices,
    importSrt,
    exportSrt,
    selection,
    setSelection,
    isTranscribing,
    startTranscription,
    cancelTranscription,
    isGeneratingAudio,
    generateSelectedAudio,
    stopAudioGeneration,
    playSegment,
    render,
    openRenderModal,
    closeRenderModal,
    setRenderTitle,
    startRender,
    revealExportFolder,
    settingsOpen,
    setSettingsOpen,
    toasts,
    pushToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used within an AppProvider");
  return context;
}
