import * as os from "os";
import * as path from "path";

type DirectoryKind = "export" | "audio";

const legacyDefaults = {
  export: "C:\\Export\\AIDubber",
  audio: "C:\\Temp\\AIDubber",
};

/** Resolve settings on the machine running FFmpeg, including old saved defaults. */
export function resolveDirectory(
  value: string | undefined,
  kind: DirectoryKind,
  platform: NodeJS.Platform = process.platform,
): string {
  const paths = platform === "win32" ? path.win32 : path.posix;
  let directory = (value || "").trim();
  if (directory.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() ===
      legacyDefaults[kind].replace(/\\/g, "/").toLowerCase()) {
    directory = "";
  }

  if (!directory) {
    return platform === "win32"
      ? legacyDefaults[kind]
      : kind === "export"
        ? paths.join(os.homedir(), "Downloads", "AIDubber")
        : paths.join(os.tmpdir(), "dai-dubber-audio");
  }

  if (platform !== "win32" && (/^[a-z]:/i.test(directory) || /^\\\\/.test(directory))) {
    throw new Error("This Windows folder path cannot be used on this system. Choose a local folder in Settings, or leave the path blank to use the default.");
  }
  if (directory === "~" || directory.startsWith("~/")) {
    directory = paths.join(os.homedir(), directory.slice(2));
  }
  // Absolute paths also prevent FFmpeg from treating a relative name as a URL.
  return paths.resolve(directory);
}

export function resolveOutputPath(directory: string, filename?: string): string {
  let name = (filename || "").trim() || "output.mp4";
  if (/[\\/]/.test(name) || name === "." || name === "..") {
    throw new Error("Export Filename must be a filename, not a folder path. Set the output folder in Settings.");
  }
  if (!name.toLowerCase().endsWith(".mp4")) name += ".mp4";
  return path.join(directory, name);
}
