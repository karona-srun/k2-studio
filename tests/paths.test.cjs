const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { resolveDirectory, resolveOutputPath } = require("../electron/dist/paths");

test("old Windows defaults resolve to native directories on macOS and Linux", () => {
  for (const platform of ["darwin", "linux"]) {
    const expected = path.join(os.homedir(), "Downloads", "AIDubber");
    for (const value of [undefined, "", "  ", "C:\\Export\\AIDubber", " c:/export/aidubber/ "]) {
      assert.equal(resolveDirectory(value, "export", platform), expected);
    }
    assert.equal(resolveDirectory("C:\\Temp\\AIDubber", "audio", platform), path.join(os.tmpdir(), "dai-dubber-audio"));
  }
});

test("Windows keeps its native defaults and custom drive/UNC paths", () => {
  assert.equal(resolveDirectory("", "export", "win32"), "C:\\Export\\AIDubber");
  assert.equal(resolveDirectory("", "audio", "win32"), "C:\\Temp\\AIDubber");
  assert.equal(resolveDirectory("D:\\My Videos", "export", "win32"), "D:\\My Videos");
  assert.equal(resolveDirectory("\\\\server\\share", "export", "win32"), "\\\\server\\share\\");
});

test("custom local paths remain usable and incompatible paths fail clearly", () => {
  assert.equal(resolveDirectory(" /tmp/My Videos ", "export", "darwin"), "/tmp/My Videos");
  assert.equal(resolveDirectory("~/Movies", "export", "darwin"), path.join(os.homedir(), "Movies"));
  assert.equal(resolveDirectory("renders", "export", "darwin"), path.resolve("renders"));
  for (const value of ["D:\\Videos", "C:/custom", "\\\\server\\share"]) {
    assert.throws(() => resolveDirectory(value, "export", "darwin"), /Windows folder path/);
  }
  assert.equal(resolveOutputPath("/tmp/My Videos", "clip"), "/tmp/My Videos/clip.mp4");
  assert.equal(resolveOutputPath("/tmp", "clip.MP4"), "/tmp/clip.MP4");
  assert.equal(resolveOutputPath("/tmp", "  "), "/tmp/output.mp4");
  for (const name of ["../clip", "..\\clip", "/tmp/clip", "C:\\clip"]) {
    assert.throws(() => resolveOutputPath("/tmp", name), /must be a filename/);
  }
});

test("saved legacy settings migrate without losing custom settings", (t) => {
  const ts = require("typescript");
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/storage.ts"), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const storageModule = { exports: {} };
  new Function("exports", compiled.outputText)(storageModule.exports);
  const saved = new Map([
    ["aiDubberTempPath", "C:\\Temp\\AIDubber"],
    ["aiDubberExportPath", "C:\\Export\\AIDubber"],
    ["aiDubberModel", "custom-model"],
  ]);
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key) => saved.get(key) ?? null,
    removeItem: (key) => saved.delete(key),
  } });
  t.after(() => {
    for (const [key, descriptor] of [["window", originalWindow], ["localStorage", originalStorage]]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const settings = storageModule.exports.loadSettings();
  assert.equal(settings.tempPath, "");
  assert.equal(settings.exportPath, "");
  assert.equal(settings.model, "custom-model");
  assert.equal(saved.has("aiDubberExportPath"), false);
  saved.set("aiDubberExportPath", "/Users/example/My Videos");
  assert.equal(storageModule.exports.loadExportPath(), "/Users/example/My Videos");
});

test("render API exports a real video with the previously failing Windows default", {
  skip: process.platform === "win32" || ["ffmpeg", "ffprobe"].some((tool) => spawnSync(tool, ["-version"]).status !== 0),
}, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-path-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, "homedir", () => root);
  t.mock.method(os, "tmpdir", () => root);
  let openedFolder;
  const electronId = require.resolve("electron");
  const cachedElectron = require.cache[electronId];
  require.cache[electronId] = { exports: {
    app: { getAppPath: () => path.resolve(__dirname, "..") },
    shell: { openPath: async (folder) => { openedFolder = folder; return ""; } },
  } };
  t.after(() => {
    if (cachedElectron) require.cache[electronId] = cachedElectron;
    else delete require.cache[electronId];
  });
  const input = path.join(root, "input.mp4");
  const generated = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=32x32:r=1", "-t", "1", "-c:v", "libx264", input]);
  assert.equal(generated.status, 0, generated.stderr.toString());
  const { createServer } = require("../electron/dist/server");
  const server = createServer(root).listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const render = async (exportPath) => {
    const form = new FormData();
    form.append("videoFile", new Blob([fs.readFileSync(input)]), "input.mp4");
    form.append("data", JSON.stringify({ exportPath, outputFileName: "YTDown.com_YouTube_Media_oJuOECGxcY4_001_1080p.mp4", audioTracks: [], isOriginalAudioMuted: true }));
    return fetch(`${base}/api/render`, { method: "POST", body: form });
  };
  for (const exportPath of ["C:\\Export\\AIDubber", "", path.join(root, "Custom Videos")]) {
    const response = await render(exportPath);
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.success, true);
    const output = new URL(result.downloadUrl, base).searchParams.get("file");
    assert.ok(fs.statSync(output).size > 0);
    const downloaded = await fetch(new URL(result.downloadUrl, base));
    assert.equal(downloaded.status, 200);
    assert.equal((await downloaded.arrayBuffer()).byteLength, fs.statSync(output).size);
  }
  const folderResponse = await fetch(`${base}/api/open-folder`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderPath: "" }),
  });
  assert.equal(folderResponse.status, 200);
  assert.equal(openedFolder, path.join(root, "Downloads", "AIDubber"));
  for (const exportPath of ["D:\\Custom", input]) {
    const response = await render(exportPath);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Could not prepare export folder/);
    assert.deepEqual(fs.readdirSync(path.join(root, "dai-dubber-uploads")), []);
  }
});
