"use client";

import {
  MAX_ADDITIONAL_CLIPS,
  MAX_EPISODES,
  MEDIA_IMPORT_CONCURRENCY,
  VOICE_CONCURRENCY,
  getTranscriptionConcurrency,
} from "../../electron/processing-limits";
import { isVideoFile, prepareVideo, settleInBatches, releaseImportedVideos } from "@/lib/media-import";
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
  ThemeMode,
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
  loadAppearance,
  loadTheme,
  resetTheme as persistResetTheme,
  saveApiKeys,
  saveExportPath,
  saveModel,
  saveTempPath,
  saveTheme,
  saveThemeMode,
  saveGlassBlur,
  saveReduceMotion,
} from "@/lib/storage";
import { fetchAudioDuration, generateAudio, mediaUrl, openFolder, prepareTranscriptionAudio, renderVideo, separateVideoVocals } from "@/lib/api";
import { transcribeVideo, TranscriptionCancelled } from "@/lib/gemini";
import { parseTimeToSeconds, clampSeconds } from "@/lib/time";
import {
  getTimelineDuration,
  mapSourceRangeToTimeline,
  placeVideoAds,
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

export interface OperationProgress {
  completed: number;
  total: number;
}

interface AppContextValue {
  // theme
  isDark: boolean;
  themeMode: ThemeMode;
  theme: ThemeColors;
  toggleMode: () => void;
  setThemeMode: (mode: ThemeMode) => void;
  updateThemeColor: (key: keyof ThemeColors, value: string) => void;
  resetTheme: () => void;
  glassBlur: number;
  setGlassBlur: (value: number) => void;
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;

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
  loadVideos: (files: File[]) => Promise<void>;
  bgm: BgmTrack;
  loadBgm: (file: File) => void;
  removeBgm: () => void;
  updateBgm: (patch: Partial<BgmTrack>) => void;
  videoAds: VideoAd[];
  loadVideoAd: (file: File, start?: number) => Promise<void>;
  loadVideoAds: (files: File[], start?: number) => Promise<void>;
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
  isVocalReductionEnabled: boolean;
  vocalReductionVolume: number;
  setVocalReductionVolume: (volume: number) => void;
  toggleVocalReduction: () => Promise<void>;
  isSeparatingVocals: boolean;
  separationProgress: number; // 0–1 overall progress during vocal separation
  separationStage: string;    // human-readable stage label
  vocalReductionSources: Record<string, string>;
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
  deleteSegments: (ids: string[]) => void;
  setAllVoices: (gender: VoiceProfileId) => void;
  importSrt: (file: File) => Promise<void>;
  exportSrt: () => Promise<void>;

  // selection
  selection: string[];
  setSelection: (updater: string[] | ((prev: string[]) => string[])) => void;

  // transcription
  isTranscribing: boolean;
  transcriptionProgress: OperationProgress;
  transcriptionStatus: string;
  activeGeminiRoutes: Record<string, number>;
  startTranscription: (sourceVideoIds?: string[]) => Promise<void>;
  cancelTranscription: () => void;

  // audio generation
  isGeneratingAudio: boolean;
  audioGenerationProgress: OperationProgress;
  generateSelectedAudio: (sourceVideoIds?: string[]) => Promise<void>;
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
  geminiRouterOpen: boolean;
  setGeminiRouterOpen: (open: boolean) => void;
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
  const [themeMode, setThemeModeState] = useState<ThemeMode>("dark");
  const [systemIsDark, setSystemIsDark] = useState(true);
  const [darkTheme, setDarkTheme] = useState<ThemeColors>(DEFAULT_THEME_DARK);
  const [lightTheme, setLightTheme] = useState<ThemeColors>(DEFAULT_THEME_LIGHT);
  const [glassBlur, setGlassBlurState] = useState(8);
  const [reduceMotion, setReduceMotionState] = useState(false);
  const isDark = themeMode === "system" ? systemIsDark : themeMode === "dark";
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
  const [isVocalReductionEnabled, setIsVocalReductionEnabled] = useState(false);
  const [vocalReductionVolume, setVocalReductionVolumeState] = useState(1);
  const [isSeparatingVocals, setIsSeparatingVocals] = useState(false);
  const [separationProgress, setSeparationProgress] = useState(0);
  const [separationStage, setSeparationStage] = useState("");
  const [vocalReductionSources, setVocalReductionSources] = useState<Record<string, string>>({});
  const separationController = useRef<AbortController | null>(null);
  const mainSourceKey = videoAds.filter((video) => video.track === "main").map((video) => video.url).join("|");
  useEffect(() => {
    separationController.current?.abort();
    separationController.current = null;
    setIsSeparatingVocals(false);
    setIsVocalReductionEnabled(false);
    setSeparationProgress(0);
    setSeparationStage("");
    return () => { separationController.current?.abort(); };
  }, [videoUrl, mainSourceKey]);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [subtitleSize, setSubtitleSizeState] = useState(12);
  const [blurBoxes, setBlurBoxes] = useState<BlurBox[]>([]);

  const [segments, setSegmentsState] = useState<SubtitleSegment[]>([]);
  const [history, setHistory] = useState<SubtitleSegment[][]>([]);
  const [selection, setSelectionState] = useState<string[]>([]);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [transcriptionProgress, setTranscriptionProgress] = useState<OperationProgress>({ completed: 0, total: 0 });
  const [transcriptionStatus, setTranscriptionStatus] = useState("");
  const [activeGeminiRoutes, setActiveGeminiRoutes] = useState<Record<string, number>>({});
  const [audioGenerationProgress, setAudioGenerationProgress] = useState<OperationProgress>({ completed: 0, total: 0 });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [geminiRouterOpen, setGeminiRouterOpen] = useState(false);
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

  const importRevision = useRef(0);
  useEffect(() => () => { importRevision.current++; transcribeController.current?.abort(); }, []);
  const transcribeController = useRef<AbortController | null>(null);
  const stopFlag = useRef(false);
  const generationActiveRef = useRef(false);
  const audioCache = useRef<Record<string, HTMLAudioElement>>({});
  const toastTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const storedTheme = loadTheme();
    const storedSettings = loadSettings();

    const storedAppearance = loadAppearance();
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    setThemeModeState(storedTheme.mode);
    setSystemIsDark(media.matches);
    setDarkTheme(storedTheme.dark);
    setLightTheme(storedTheme.light);
    setGlassBlurState(storedAppearance.glassBlur);
    setReduceMotionState(storedAppearance.reduceMotion);
    setSettings(storedSettings);
    setExportPathState(storedSettings.exportPath);

    const syncSystemTheme = (event: MediaQueryListEvent) => setSystemIsDark(event.matches);
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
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
    const next: ThemeMode = isDark ? "light" : "dark";
    saveThemeMode(next);
    setThemeModeState(next);
  }, [isDark]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    saveThemeMode(mode);
    setThemeModeState(mode);
  }, []);

  const setGlassBlur = useCallback((value: number) => {
    const next = Math.min(24, Math.max(0, value));
    saveGlassBlur(next);
    setGlassBlurState(next);
  }, []);

  const setReduceMotion = useCallback((value: boolean) => {
    saveReduceMotion(value);
    setReduceMotionState(value);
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

  const deleteSegments = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    ids.forEach((id) => {
      const audio = audioCache.current[id];
      if (audio) {
        audio.pause();
        audio.src = "";
        delete audioCache.current[id];
      }
    });
    setSegmentsState((previous) => {
      pushHistory(previous);
      return previous.filter((segment) => !idSet.has(segment.id));
    });
    setSelectionState((previous) => previous.filter(
      (item) => !idSet.has(item.replace(/^(text|audio)-/, "")),
    ));
    pushToast(`Deleted ${ids.length} subtitle${ids.length === 1 ? "" : "s"}.`, "success");
  }, [pushHistory, pushToast]);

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
      importRevision.current++;
      transcribeController.current?.abort();
      stopFlag.current = true;
      setHistory([]);
      setVideoFile(file);
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setVideoDuration(0);
      setVideoAds((prev) => prev.filter((video) => video.track === "ad"));
      setSegmentsState([]);
      setSelectionState([]);
    },
    [],
  );

  const loadVideos = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const episodeFiles = files.slice(0, MAX_EPISODES);
    const skippedCount = files.length - episodeFiles.length;
    const revision = ++importRevision.current;
    const results = await settleInBatches(episodeFiles, prepareVideo, MEDIA_IMPORT_CONCURRENCY, () => revision === importRevision.current);
    if (revision !== importRevision.current) { releaseImportedVideos(results); return; }
    const main = results[0];
    if (main.status === "rejected") {
      for (const result of results.slice(1)) {
        if (result.status === "fulfilled") URL.revokeObjectURL(result.value.url);
      }
      pushToast("Could not read the first video. Choose another video file.", "error");
      return;
    }

    transcribeController.current?.abort();
    stopFlag.current = true;
    setHistory([]);
    setVideoFile(main.value.file);
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return main.value.url;
    });
    setVideoDuration(main.value.duration);
    setSegmentsState([]);
    setSelectionState([]);

    const additionalVideos = results.slice(1).flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    setVideoAds((prev) => [
      ...prev.filter((video) => video.track === "ad"),
      ...additionalVideos.map(({ file, url, duration }) => ({
        id: uid(),
        file,
        url,
        name: file.name,
        track: "main" as const,
        start: main.value.duration,
        duration,
        sourceDuration: duration,
      })),
    ]);

    const failedCount = results.length - 1 - additionalVideos.length;
    if (failedCount > 0) pushToast(`${failedCount} video${failedCount === 1 ? "" : "s"} could not be loaded.`, "warning");
    if (skippedCount > 0) pushToast(`Loaded the first ${MAX_EPISODES} episodes. ${skippedCount} additional file${skippedCount === 1 ? " was" : "s were"} skipped.`, "warning");
    pushToast(`Loaded ${1 + additionalVideos.length} video${additionalVideos.length === 0 ? "" : "s"}.`, "success");
  }, [pushToast]);

  const loadVideoAd = useCallback(async (file: File, start = 0) => {
    const revision = importRevision.current;
    let url: string | undefined;
    try {
      const prepared = await prepareVideo(file);
      url = prepared.url;
      const duration = prepared.duration;
      if (revision !== importRevision.current) { URL.revokeObjectURL(url); return; }
      const safeStart = timelineTimeToSourceTime(start, videoAds, videoDuration);
      setVideoAds((prev) => [...prev, {
        id: uid(),
        file,
        url: prepared.url,
        name: file.name,
        track: "ad",
        start: safeStart,
        duration,
        sourceDuration: duration,
      }]);
    } catch {
      if (url) URL.revokeObjectURL(url);
      pushToast("Could not read this video ad. Choose another video file.", "error");
    }
  }, [pushToast, videoAds, videoDuration]);

  const loadVideoAds = useCallback(async (files: File[], start = 0) => {
    if (files.length === 0) return;
    const revision = importRevision.current;
    const results = await settleInBatches(files, prepareVideo, 3, () => revision === importRevision.current);
    if (revision !== importRevision.current) { releaseImportedVideos(results); return; }
    const videos = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    if (videos.length > 0) {
      const safeStart = timelineTimeToSourceTime(start, videoAds, videoDuration);
      setVideoAds((prev) => [
        ...prev,
        ...videos.map(({ file, url, duration }) => ({
          id: uid(),
          file,
          url,
          name: file.name,
          track: "ad" as const,
          start: safeStart,
          duration,
          sourceDuration: duration,
        })),
      ]);
    }
    const failedCount = results.length - videos.length;
    if (failedCount > 0) pushToast(`${failedCount} video${failedCount === 1 ? "" : "s"} could not be loaded.`, "warning");
  }, [pushToast, videoAds, videoDuration]);

  const updateVideoAd = useCallback((id: string, patch: Partial<Pick<VideoAd, "start" | "duration">>) => {
    setVideoAds((prev) => prev.map((ad) => ad.id === id ? { ...ad, ...patch } : ad));
  }, []);

  const removeVideoAd = useCallback((id: string) => {
    transcribeController.current?.abort();
    setVideoAds((prev) => prev.filter((ad) => ad.id !== id));
    setSegmentsState((prev) => prev.filter((segment) => segment.sourceVideoId !== id));
    setSelectionState((prev) => prev.filter((item) => !segments.some(
      (segment) => segment.sourceVideoId === id && (item === `text-${segment.id}` || item === `audio-${segment.id}`),
    )));
  }, [segments]);
  const clearVideoAds = useCallback(() => {
    setVideoAds((prev) => prev.filter((video) => video.track === "main"));
  }, []);

  const loadBgm = useCallback((file: File) => {
    const isAudio = file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.name);
    const isVideo = isVideoFile(file);
    if (!isAudio && !isVideo) {
      pushToast("Choose an audio file or a video containing the background music.", "error");
      return;
    }
    const url = URL.createObjectURL(file);
    setBgm((prev) => {
      if (prev.src?.startsWith("blob:")) URL.revokeObjectURL(prev.src);
      return {
        src: url,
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

    const media = document.createElement(isVideo ? "video" : "audio");
    media.preload = "metadata";
    media.onloadedmetadata = () => {
      const duration = Number.isFinite(media.duration) ? media.duration : 0;
      setBgm((prev) => prev.src === url ? { ...prev, duration } : prev);
      media.removeAttribute("src");
      media.load();
    };
    media.onerror = () => {
      setBgm((prev) => prev.src === url ? { ...DEFAULT_BGM } : prev);
      URL.revokeObjectURL(url);
      pushToast("Could not read the selected BGM media file.", "error");
    };
    media.src = url;
  }, [pushToast]);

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
  const setVocalReductionVolume = useCallback((volume: number) => {
    if (Number.isFinite(volume)) setVocalReductionVolumeState(Math.max(0, Math.min(1, volume)));
  }, []);
  const toggleVocalReduction = useCallback(async () => {
    if (isVocalReductionEnabled) { setIsVocalReductionEnabled(false); return; }
    if (!videoFile || !videoUrl || separationController.current) return;
    const controller = new AbortController();
    separationController.current = controller;
    setIsSeparatingVocals(true);
    setSeparationProgress(0);
    setSeparationStage("loading");
    const prepared = { ...vocalReductionSources };

    // Stage weights (loading 10%, extracting 5%, separating 80%, muxing 5%)
    const STAGE_BASE: Record<string, number> = {
      loading: 0,
      extracting: 0.10,
      separating: 0.15,
      muxing: 0.95,
    };
    const STAGE_RANGE: Record<string, number> = {
      loading: 0.10,
      extracting: 0.05,
      separating: 0.80,
      muxing: 0.05,
    };

    const handleProgress = (stage: string, pct: number) => {
      const base = STAGE_BASE[stage] ?? 0;
      const range = STAGE_RANGE[stage] ?? 0;
      setSeparationProgress(Math.min(1, base + range * pct));
      setSeparationStage(stage);
    };

    try {
      const sources = [{ file: videoFile, url: videoUrl }, ...videoAds.filter((video) => video.track === "main")];
      for (const source of sources) {
        if (!prepared[source.url]) {
          prepared[source.url] = await separateVideoVocals(source.file, controller.signal, handleProgress);
        }
      }
      if (controller.signal.aborted) return;
      setVocalReductionSources(prepared);
      setIsVocalReductionEnabled(true);
      setSeparationProgress(1);
      pushToast("Instrumental tracks are ready. Vocal removal is enabled.", "success");
    } catch (error) {
      if (!controller.signal.aborted) pushToast(error instanceof Error ? error.message : "Vocal separation failed.", "error");
    } finally {
      if (separationController.current === controller) {
        separationController.current = null;
        setIsSeparatingVocals(false);
        setSeparationProgress(0);
        setSeparationStage("");
      }
    }
  }, [videoFile, videoUrl, videoAds, vocalReductionSources, isVocalReductionEnabled, pushToast]);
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
    importRevision.current++;
    transcribeController.current?.abort();
    stopFlag.current = true;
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
    setIsVocalReductionEnabled(false);
    setVocalReductionVolumeState(1);
    setVocalReductionSources({});
    separationController.current?.abort();
    separationController.current = null;
    setIsSeparatingVocals(false);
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
    const placedVideos = placeVideoAds(videoAds, videoDuration);
    const exportSegments = segments.flatMap((segment) => {
      const start = parseTimeToSeconds(segment.textStart);
      const end = parseTimeToSeconds(segment.textEnd);
      const sourceVideo = segment.sourceVideoId
        ? placedVideos.find((video) => video.id === segment.sourceVideoId)
        : undefined;
      const ranges = sourceVideo
        ? [{ start: sourceVideo.timelineStart + start, end: sourceVideo.timelineStart + end }]
        : mapSourceRangeToTimeline(start, end, videoAds, videoDuration);
      return ranges.map((range, index) => ({
        ...segment,
        id: `${segment.id}-${index}`,
        textStart: range.start.toFixed(3),
        textEnd: range.end.toFixed(3),
      }));
    });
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
  const startTranscription = useCallback(async (sourceVideoIds?: string[]) => {
    if (transcribeController.current) return;
    if (!videoFile) {
      pushToast("Please upload a video first.", "error");
      return;
    }
    if (settings.apiKeys.length === 0) {
      pushToast("Please add at least one Gemini API Key in Settings.", "error");
      setSettingsOpen(true);
      return;
    }

    const controller = new AbortController();
    transcribeController.current = controller;
    setIsTranscribing(true);
    let completedVideos = 0;
    let subtitleCount = 0;

    try {
      const allMainVideos = [
        { id: undefined, sourceKey: "primary", file: videoFile, duration: videoDuration },
        ...videoAds
          .filter((video) => video.track === "main")
          .map((video) => ({ id: video.id, sourceKey: video.id, file: video.file, duration: video.sourceDuration })),
      ];
      const requestedSources = sourceVideoIds?.length ? new Set(sourceVideoIds) : null;
      const mainVideos = requestedSources
        ? allMainVideos.filter((video) => requestedSources.has(video.sourceKey))
        : allMainVideos;
      if (mainVideos.length === 0) {
        pushToast("The selected main video is no longer available.", "warning");
        return;
      }
      pushHistory(segments);
      setTranscriptionProgress({ completed: 0, total: mainVideos.length });
      const transcriptionConcurrency = getTranscriptionConcurrency(settings.apiKeys.length, mainVideos.length);
      setTranscriptionStatus(`Routing ${mainVideos.length} episode${mainVideos.length === 1 ? "" : "s"} through ${transcriptionConcurrency} Gemini worker${transcriptionConcurrency === 1 ? "" : "s"}.`);
      pushToast(`Transcribing ${mainVideos.length} main video${mainVideos.length === 1 ? "" : "s"}...`, "info");

      let processedVideos = 0;
      const sourceOrder = new Map(allMainVideos.map((video, index) => [video.sourceKey, index]));
      const outcomes = await settleInBatches(Array.from(mainVideos.entries()), async ([index, video]) => {
        try {
          if (controller.signal.aborted) throw new TranscriptionCancelled();
          setTranscriptionStatus(`Preparing audio ${index + 1} of ${mainVideos.length}: ${video.file.name}`);
          const transcriptionFile = await prepareTranscriptionAudio(video.file, controller.signal);
          if (controller.signal.aborted) throw new TranscriptionCancelled();
          setTranscriptionStatus(`Uploading compact audio ${index + 1} of ${mainVideos.length}: ${video.file.name}`);
          const videoSegments = await transcribeVideo({
            videoFile: transcriptionFile,
            apiKeys: settings.apiKeys,
            model: settings.model,
            videoDuration: video.duration,
            signal: controller.signal,
            apiKeyOffset: index,
            onKeyAttempt: (keyAttempt, keyTotal, reason, keyIndex) => {
              setActiveGeminiRoutes((previous) => {
                const next = { ...previous };
                if (keyIndex === undefined) delete next[video.sourceKey];
                else next[video.sourceKey] = keyIndex;
                return next;
              });
              setTranscriptionStatus(
                `${reason ? `${reason} ` : ""}Transcribing video ${index + 1} of ${mainVideos.length}: ${video.file.name} · API key ${keyAttempt}/${keyTotal}`,
              );
            },
          });
          if (controller.signal.aborted) throw new TranscriptionCancelled();
          const result = videoSegments.map((segment) => ({ ...segment, sourceVideoId: video.id }));
          setSegmentsState((previous) => [
            ...previous.filter((segment) => (segment.sourceVideoId ?? "primary") !== video.sourceKey),
            ...result,
          ].sort((a, b) => (sourceOrder.get(a.sourceVideoId ?? "primary") ?? 0) - (sourceOrder.get(b.sourceVideoId ?? "primary") ?? 0)
            || parseTimeToSeconds(a.textStart) - parseTimeToSeconds(b.textStart)));
          const resultSelection = result.flatMap((segment) => [`text-${segment.id}`, `audio-${segment.id}`]);
          setSelectionState((previous) => {
            const previousSourceIds = new Set(segments
              .filter((segment) => (segment.sourceVideoId ?? "primary") === video.sourceKey)
              .map((segment) => segment.id));
            return [
              ...previous.filter((item) => !previousSourceIds.has(item.replace(/^(text|audio)-/, ""))),
              ...resultSelection,
            ];
          });
          completedVideos++;
          subtitleCount += result.length;

          pushToast(`${video.file.name}: ${result.length} subtitle${result.length === 1 ? "" : "s"} displayed in the table and timeline.`, "success");
        } finally {
          setActiveGeminiRoutes((previous) => {
            const next = { ...previous };
            delete next[video.sourceKey];
            return next;
          });
          processedVideos++;
          if (!controller.signal.aborted) setTranscriptionProgress({ completed: processedVideos, total: mainVideos.length });
        }
      }, transcriptionConcurrency, () => !controller.signal.aborted);
      if (controller.signal.aborted) throw new TranscriptionCancelled();
      const failures = outcomes.flatMap((outcome, index) => outcome.status === "rejected"
        ? [`${mainVideos[index].file.name}: ${outcome.reason instanceof Error ? outcome.reason.message : "Transcription failed"}`] : []);
      const message = `Transcribed ${completedVideos} of ${mainVideos.length} videos. ${subtitleCount} subtitles. ${failures.length ? `${failures.length} failed. Select the failed clips to retry. ${failures[0]}` : ""}`;
      setTranscriptionStatus(message);
      pushToast(message, failures.length ? "warning" : "success");
    } catch (error) {
      controller.abort();
      const retainedResults = completedVideos > 0
        ? ` Results from ${completedVideos} completed video${completedVideos === 1 ? "" : "s"} remain in the table and timeline (${subtitleCount} subtitles).`
        : "";
      if (error instanceof TranscriptionCancelled) {
        const message = `Transcription cancelled.${retainedResults}`;
        setTranscriptionStatus(message);
        pushToast(message, "info");
      } else {
        const message = `${error instanceof Error ? error.message : "Transcription failed."}${retainedResults}`;
        setTranscriptionStatus(message);
        pushToast(message, "error");
      }
    } finally {
      setIsTranscribing(false);
      setActiveGeminiRoutes({});
      setTranscriptionProgress({ completed: 0, total: 0 });
      transcribeController.current = null;
    }
  }, [videoFile, videoAds, settings.apiKeys, settings.model, videoDuration, segments, pushHistory, pushToast]);

  const cancelTranscription = useCallback(() => {
    if (transcribeController.current) {
      setTranscriptionStatus("Stopping transcription…");
      transcribeController.current.abort();
    }
  }, []);

  // ----------------------------------------------------------- audio gen
  const retimeSegments = useCallback((items: SubtitleSegment[], duration: number): SubtitleSegment[] => {
    const copy = items.map((segment) => ({ ...segment }));
    const copyById = new Map(copy.map((segment) => [segment.id, segment]));
    const segmentsBySource = new Map<string, SubtitleSegment[]>();

    items.forEach((segment) => {
      const sourceId = segment.sourceVideoId ?? "primary";
      const group = segmentsBySource.get(sourceId);
      if (group) group.push(segment);
      else segmentsBySource.set(sourceId, [segment]);
    });

    segmentsBySource.forEach((sourceSegments, sourceId) => {
      const sorted = sourceSegments.sort(
        (a, b) => parseTimeToSeconds(a.textStart) - parseTimeToSeconds(b.textStart),
      );
      const sourceDuration = sourceId === "primary"
        ? duration
        : videoAds.find((video) => video.id === sourceId)?.sourceDuration ?? duration;

      sorted.forEach((segment, index) => {
        if (segment.audioStatus !== "ready" || !segment.baseAudioDuration) return;
        const next = sorted[index + 1];
        const start = parseTimeToSeconds(segment.textStart);
        const available = next ? parseTimeToSeconds(next.textStart) - start : sourceDuration - start;
        const scaled = segment.baseAudioDuration / (segment.speed || 1);
        if (scaled > available && available > 0.1) {
          let speed = segment.baseAudioDuration / available;
          speed = Math.max(0.5, Math.min(2.5, speed));
          const target = copyById.get(segment.id);
          if (target) {
            let end = start + segment.baseAudioDuration / speed;
            if (sourceDuration > 0 && end > sourceDuration) end = sourceDuration;
            target.speed = speed;
            target.audioEnd = end.toFixed(2);
          }
        }
      });
    });

    return copy;
  }, [videoAds]);

  const generateSelectedAudio = useCallback(async (sourceVideoIds?: string[]) => {
    if (generationActiveRef.current) return;
    const requestedSources = sourceVideoIds?.length ? new Set(sourceVideoIds) : null;
    const selectedIds = new Set(selection.map((item) => item.replace(/^(text|audio)-/, "")));
    const selectedByUser = segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => selectedIds.has(segment.id));
    const selected = requestedSources
      ? segments
          .map((segment, index) => ({ segment, index }))
          .filter(({ segment }) => requestedSources.has(segment.sourceVideoId ?? "primary"))
      : selectedByUser.length > 0
        ? selectedByUser
        : segments.map((segment, index) => ({ segment, index }));

    if (selected.length === 0) {
      pushToast("Transcribe or import subtitles before generating audio.", "warning");
      return;
    }

    generationActiveRef.current = true;
    setIsGeneratingAudio(true);
    setAudioGenerationProgress({ completed: 0, total: selected.length });
    stopFlag.current = false;

    const concurrency = Math.min(VOICE_CONCURRENCY, selected.length);
    let failureCount = 0;
    let firstError = "";
    let nextIndex = 0;

    const selectedIdSet = new Set(selected.map(({ segment }) => segment.id));
    setSegmentsState((prev) => prev.map((item) =>
      selectedIdSet.has(item.id) ? { ...item, audioStatus: "generating" } : item,
    ));

    const worker = async ({ segment }: { segment: SubtitleSegment }) => {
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
            prev.map((item) => (item.id === segment.id ? { ...item, audioStatus: "idle" } : item)),
          );
          return { success: false, failed: true, error: response.error || "Audio generation failed." };
        }

        const url = `${response.url}&t=${Date.now()}`;
        const duration = await fetchAudioDuration(url);

        if (audioCache.current[segment.id]) {
          audioCache.current[segment.id].pause();
          audioCache.current[segment.id].src = "";
          delete audioCache.current[segment.id];
        }

        setSegmentsState((prev) =>
          prev.map((item) =>
            item.id === segment.id && item.text === segment.text && item.gender === segment.gender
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
        return { success: true, failed: false };
      } catch (error) {
        setSegmentsState((prev) =>
          prev.map((item) => (item.id === segment.id ? { ...item, audioStatus: "idle" } : item)),
        );
        return {
          success: false,
          failed: true,
          error: error instanceof Error ? error.message : "Audio generation failed.",
        };
      }
    };

    const runQueue = async () => {
      while (!stopFlag.current && nextIndex < selected.length) {
        const entry = selected[nextIndex++];
        const result = await worker(entry);
        setAudioGenerationProgress((prev) => ({ ...prev, completed: prev.completed + 1 }));
        if (result.failed) {
          failureCount++;
          firstError ||= result.error || "Audio generation failed.";
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => runQueue()));
    if (failureCount) pushToast(`${failureCount} speech clips failed; completed clips are preserved. ${firstError}`, "error");

    setSegmentsState((prev) => retimeSegments(prev.map((item) =>
      selectedIdSet.has(item.id) && item.audioStatus === "generating"
        ? { ...item, audioStatus: "idle" }
        : item,
    ), videoDuration));
    generationActiveRef.current = false;
    setIsGeneratingAudio(false);
    setAudioGenerationProgress({ completed: 0, total: 0 });
  }, [segments, selection, settings.tempPath, videoDuration, retimeSegments, pushToast]);

  const stopAudioGeneration = useCallback(() => {
    stopFlag.current = true;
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
    if (isSeparatingVocals) { pushToast("Wait for vocal removal to finish before exporting.", "info"); return; }

    if (videoAds.length > MAX_ADDITIONAL_CLIPS) {
      pushToast(`Export supports up to ${MAX_ADDITIONAL_CLIPS} additional clips. Remove clips before exporting.`, "warning");
      return;
    }

    setRender((prev) => ({ ...prev, isRendering: true, progress: 0, error: null }));

    const bgmTrack: RenderBgm | null = bgm.src
      ? { name: bgm.name, start: bgm.start, volume: bgm.volume, isMuted: bgm.isMuted }
      : null;

    const placedVideos = placeVideoAds(videoAds, videoDuration);
    const payload: RenderPayload = {
      audioTracks: segments
        .filter((segment) => segment.audioStatus === "ready" && segment.audioUrl)
        .map((segment) => ({
          file: segment.audioUrl!.split("&t=")[0],
          start: segment.sourceVideoId
            ? (placedVideos.find((video) => video.id === segment.sourceVideoId)?.timelineStart ?? 0) + parseFloat(segment.audioStart)
            : sourceTimeToTimelineTime(parseFloat(segment.audioStart), videoAds, videoDuration),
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
      videoAds: videoAds.map((ad) => ({ start: ad.start, duration: ad.duration, track: ad.track,
        vocalReductionVideo: isVocalReductionEnabled && ad.track === "main" ? vocalReductionSources[ad.url] : undefined,
      })),
      isOriginalAudioMuted,
      vocalReductionStrength: 0,
      vocalReductionVideo: isVocalReductionEnabled && videoUrl ? vocalReductionSources[videoUrl] : undefined,
      vocalReductionVolume: isVocalReductionEnabled ? vocalReductionVolume : 1,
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
  }, [videoFile, videoUrl, bgm, videoAds, logo, banner, blurBoxes, segments, isOriginalAudioMuted, isVocalReductionEnabled, vocalReductionSources, vocalReductionVolume, isSeparatingVocals, pushToast, render.title, exportPath]);

  const revealExportFolder = useCallback(async () => {
    try {
      await openFolder(exportPath || DEFAULT_EXPORT_PATH);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : `Could not open folder: ${exportPath}`, "error");
    }
  }, [exportPath, pushToast]);

  const value: AppContextValue = {
    isDark,
    themeMode,
    theme,
    toggleMode,
    setThemeMode,
    updateThemeColor,
    resetTheme,
    glassBlur,
    setGlassBlur,
    reduceMotion,
    setReduceMotion,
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
    loadVideos,
    bgm,
    loadBgm,
    removeBgm,
    updateBgm,
    videoAds,
    loadVideoAd,
    loadVideoAds,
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
    isVocalReductionEnabled,
    vocalReductionVolume,
    setVocalReductionVolume,
    toggleVocalReduction,
    isSeparatingVocals,
    separationProgress,
    separationStage,
    vocalReductionSources,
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
    deleteSegments,
    setAllVoices,
    importSrt,
    exportSrt,
    selection,
    setSelection,
    isTranscribing,
    transcriptionProgress,
    transcriptionStatus,
    activeGeminiRoutes,
    startTranscription,
    cancelTranscription,
    isGeneratingAudio,
    audioGenerationProgress,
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
    geminiRouterOpen,
    setGeminiRouterOpen,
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
