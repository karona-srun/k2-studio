import type { AppSettings, ThemeColors, ThemeMode } from "./types";

// An empty setting lets the backend choose a native folder on its host OS.
export const DEFAULT_TEMP_PATH = "";
export const DEFAULT_EXPORT_PATH = "";
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";

export const DEFAULT_THEME_DARK: ThemeColors = {
  bgBase: "#0f1115",
  bgPanel: "#171a21",
  accentPrimary: "#6366f1",
  textPrimary: "#e5e7eb",
};

export const DEFAULT_THEME_LIGHT: ThemeColors = {
  bgBase: "#f4f5f7",
  bgPanel: "#ffffff",
  accentPrimary: "#4f46e5",
  textPrimary: "#1f2937",
};

const KEYS = {
  apiKeys: "aiDubberApiKeys",
  model: "aiDubberModel",
  tempPath: "aiDubberTempPath",
  exportPath: "aiDubberExportPath",
  themeDark: "aiDubberThemeDark",
  themeLight: "aiDubberThemeLight",
  mode: "aiDubberMode",
  glassBlur: "aiDubberGlassBlur",
  reduceMotion: "aiDubberReduceMotion",
};

const hasWindow = () => typeof window !== "undefined";

function loadDirectory(key: string, legacyDefault: string): string {
  const value = localStorage.getItem(key) || "";
  if (value.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === legacyDefault.toLowerCase()) {
    localStorage.removeItem(key);
    return "";
  }
  return value;
}

export function loadSettings(): AppSettings {
  if (!hasWindow()) {
    return { model: DEFAULT_MODEL, tempPath: DEFAULT_TEMP_PATH, exportPath: DEFAULT_EXPORT_PATH, apiKeys: [] };
  }

  let apiKeys: string[] = [];
  try {
    const raw = localStorage.getItem(KEYS.apiKeys);
    if (raw) apiKeys = JSON.parse(raw) as string[];
  } catch {
    apiKeys = [];
  }

  return {
    model: localStorage.getItem(KEYS.model) || DEFAULT_MODEL,
    tempPath: loadDirectory(KEYS.tempPath, "C:/Temp/AIDubber"),
    exportPath: loadExportPath(),
    apiKeys,
  };
}

export function saveApiKeys(keys: string[]): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.apiKeys, JSON.stringify(keys));
}

export function saveModel(model: string): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.model, model);
}

export function saveTempPath(path: string): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.tempPath, path);
}

export function saveExportPath(path: string): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.exportPath, path);
}

export function loadTheme(): { mode: ThemeMode; dark: ThemeColors; light: ThemeColors } {
  if (!hasWindow()) {
    return { mode: "dark", dark: DEFAULT_THEME_DARK, light: DEFAULT_THEME_LIGHT };
  }

  const readTheme = (key: string, fallback: ThemeColors): ThemeColors => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return { ...fallback, ...(JSON.parse(raw) as Partial<ThemeColors>) };
    } catch {
      return fallback;
    }
  };

  const storedMode = localStorage.getItem(KEYS.mode);
  const mode: ThemeMode = storedMode === "light" || storedMode === "system" ? storedMode : "dark";

  return {
    mode,
    dark: readTheme(KEYS.themeDark, DEFAULT_THEME_DARK),
    light: readTheme(KEYS.themeLight, DEFAULT_THEME_LIGHT),
  };
}

export function saveThemeMode(mode: ThemeMode): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.mode, mode);
}

export function loadAppearance(): { glassBlur: number; reduceMotion: boolean } {
  if (!hasWindow()) return { glassBlur: 8, reduceMotion: false };
  const rawBlur = localStorage.getItem(KEYS.glassBlur);
  const storedBlur = rawBlur === null ? Number.NaN : Number(rawBlur);
  return {
    glassBlur: Number.isFinite(storedBlur) ? Math.min(24, Math.max(0, storedBlur)) : 8,
    reduceMotion: localStorage.getItem(KEYS.reduceMotion) === "true",
  };
}

export function saveGlassBlur(value: number): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.glassBlur, String(value));
}

export function saveReduceMotion(value: boolean): void {
  if (!hasWindow()) return;
  localStorage.setItem(KEYS.reduceMotion, String(value));
}

export function saveTheme(isDark: boolean, colors: ThemeColors): void {
  if (!hasWindow()) return;
  localStorage.setItem(isDark ? KEYS.themeDark : KEYS.themeLight, JSON.stringify(colors));
}

export function resetTheme(isDark: boolean): void {
  if (!hasWindow()) return;
  localStorage.removeItem(isDark ? KEYS.themeDark : KEYS.themeLight);
}

export function loadExportPath(): string {
  if (!hasWindow()) return DEFAULT_EXPORT_PATH;
  return loadDirectory(KEYS.exportPath, "C:/Export/AIDubber");
}
