const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const toolsDir = path.join(root, "tools");
const runtimeDir = path.join(toolsDir, "python");
const requirements = path.join(root, "electron", "python", "requirements.txt");
const metadataUrl = "https://raw.githubusercontent.com/astral-sh/uv/main/crates/uv-python-managed/download-metadata.json";

function pythonExecutable(base = runtimeDir) {
  return process.platform === "win32"
    ? path.join(base, "python.exe")
    : path.join(base, "bin", "python3");
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${command} exited with code ${result.status}`);
  }
}

function runtimeIsReady() {
  const python = pythonExecutable();
  if (!fs.existsSync(python)) return false;
  const result = spawnSync(python, ["-B", "-c", "import edge_tts; print(edge_tts.__version__)"], {
    cwd: root,
    stdio: "inherit",
  });
  return !result.error && result.status === 0;
}

async function fetchBuffer(url) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

function targetDetails() {
  const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : null;
  const osName = process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "windows" : process.platform;
  const libc = process.platform === "linux" ? "gnu" : "none";
  if (!arch || !["darwin", "windows", "linux"].includes(osName)) {
    throw new Error(`Unsupported build platform: ${process.platform}/${process.arch}`);
  }
  return { arch, osName, libc };
}

function selectPython(metadata) {
  const { arch, osName, libc } = targetDetails();
  const matches = Object.values(metadata).filter((item) =>
    item && item.name === "cpython" && item.major === 3 && item.minor === 12 &&
    item.prerelease === "" && item.variant == null && item.arch?.family === arch &&
    item.os === osName && item.libc === libc && item.url && item.sha256,
  );
  matches.sort((a, b) => b.patch - a.patch || String(b.build).localeCompare(String(a.build)));
  if (!matches[0]) throw new Error(`No portable Python 3.12 runtime found for ${osName}/${arch}.`);
  return matches[0];
}

async function main() {
  if (runtimeIsReady()) {
    console.log(`Bundled Python is already ready: ${pythonExecutable()}`);
    return;
  }

  console.log("Preparing portable Python and Edge TTS for the installer...");
  const metadata = JSON.parse((await fetchBuffer(metadataUrl)).toString("utf8"));
  const selected = selectPython(metadata);
  const archive = await fetchBuffer(selected.url);
  const digest = createHash("sha256").update(archive).digest("hex");
  if (digest !== selected.sha256) throw new Error("Portable Python checksum verification failed.");

  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "dai-python-runtime-"));
  const archivePath = path.join(temporary, "python.tar.gz");
  try {
    fs.writeFileSync(archivePath, archive);
    fs.mkdirSync(toolsDir, { recursive: true });
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    // Extract directly into the final parent directory. Copying an extracted macOS
    // runtime can turn its relative interpreter symlinks into absolute temp paths.
    run("tar", ["-xzf", archivePath, "-C", toolsDir]);
    if (!fs.existsSync(pythonExecutable())) throw new Error("Portable Python archive has an unexpected layout.");

    const python = pythonExecutable();
    if (process.platform !== "win32") fs.chmodSync(python, 0o755);
    run(python, ["-m", "pip", "install", "--disable-pip-version-check", "--no-cache-dir", "-r", requirements]);
    run(python, ["-B", "-c", "import edge_tts; print('Bundled Edge TTS is ready:', edge_tts.__version__)"]);
    fs.writeFileSync(path.join(runtimeDir, ".dai-runtime.json"), JSON.stringify({
      source: selected.url,
      sha256: selected.sha256,
      preparedAt: new Date().toISOString(),
    }, null, 2));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Failed to prepare the installer runtime: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
