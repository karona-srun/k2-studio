const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const toolsDir = path.join(root, "tools");
const runtimeDir = path.join(toolsDir, "python-separation");
const requirements = path.join(root, "electron", "python", "requirements-separation.txt");
const metadataUrl = "https://raw.githubusercontent.com/astral-sh/uv/main/crates/uv-python-managed/download-metadata.json";

function pythonExecutable(base = runtimeDir) {
  return process.platform === "win32" ? path.join(base, "python.exe") : path.join(base, "bin", "python3");
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", TORCH_HOME: path.join(runtimeDir, "models") },
    ...options,
  });
  if (result.error || result.status !== 0) throw result.error || new Error(`${command} exited with code ${result.status}`);
}

function runtimeIsReady() {
  const python = pythonExecutable();
  const model = path.join(runtimeDir, "models", "hub", "checkpoints", "955717e8-8726e21a.th");
  if (!fs.existsSync(python) || !fs.existsSync(model)) return false;
  const result = spawnSync(python, ["-B", "-c", "import numpy, torch, demucs, soundfile; print('Bundled vocal separator is ready.')"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", TORCH_HOME: path.join(runtimeDir, "models") },
  });
  return !result.error && result.status === 0;
}

async function fetchBuffer(url) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

function selectPython(metadata) {
  const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : null;
  const osName = process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "windows" : process.platform;
  const libc = process.platform === "linux" ? "gnu" : "none";
  if (!arch || !["darwin", "windows", "linux"].includes(osName)) throw new Error(`Unsupported build platform: ${process.platform}/${process.arch}`);
  const matches = Object.values(metadata).filter((item) =>
    item && item.name === "cpython" && item.major === 3 && item.minor === 11 &&
    item.prerelease === "" && item.variant == null && item.arch?.family === arch &&
    item.os === osName && item.libc === libc && item.url && item.sha256,
  );
  matches.sort((a, b) => b.patch - a.patch || String(b.build).localeCompare(String(a.build)));
  if (!matches[0]) throw new Error(`No portable Python 3.11 runtime found for ${osName}/${arch}.`);
  return matches[0];
}

async function main() {
  if (runtimeIsReady()) return;
  console.log("Preparing portable Python, Demucs, and the vocal-separation model...");
  const metadata = JSON.parse((await fetchBuffer(metadataUrl)).toString("utf8"));
  const selected = selectPython(metadata);
  const archive = await fetchBuffer(selected.url);
  if (createHash("sha256").update(archive).digest("hex") !== selected.sha256) {
    throw new Error("Portable separation Python checksum verification failed.");
  }

  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "dai-separation-runtime-"));
  const archivePath = path.join(temporary, "python.tar.gz");
  try {
    fs.writeFileSync(archivePath, archive);
    fs.mkdirSync(toolsDir, { recursive: true });
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    const extractDir = path.join(toolsDir, ".python-separation-extract");
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    // The archive contains `python/`; rename it after extraction so relative
    // interpreter symlinks stay intact and the runtime remains relocatable.
    run("tar", ["-xzf", archivePath, "-C", extractDir]);
    fs.renameSync(path.join(extractDir, "python"), runtimeDir);
    fs.rmSync(extractDir, { recursive: true, force: true });
    const python = pythonExecutable();
    if (!fs.existsSync(python)) throw new Error("Portable separation Python archive has an unexpected layout.");
    if (process.platform !== "win32") fs.chmodSync(python, 0o755);
    run(python, ["-m", "pip", "install", "--disable-pip-version-check", "--no-cache-dir", "-r", requirements]);
    run(python, ["-B", "-c", "import os, certifi; os.environ['SSL_CERT_FILE']=certifi.where(); from demucs.pretrained import get_model; get_model('htdemucs'); print('Bundled vocal separator and model are ready.')"]);
    fs.writeFileSync(path.join(runtimeDir, ".dai-separation-runtime.json"), JSON.stringify({
      source: selected.url,
      sha256: selected.sha256,
      preparedAt: new Date().toISOString(),
    }, null, 2));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Failed to prepare the vocal separator: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
