const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const childProcess = require("node:child_process");
const { test } = require("node:test");

const hasFfmpeg = childProcess.spawnSync("ffmpeg", ["-version"]).status === 0;
test("separation errors recover, and export uses the prepared track instead of original vocals", { skip: !hasFfmpeg }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-separation-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, "tmpdir", () => root);
  const electronId = require.resolve("electron");
  const cached = require.cache[electronId];
  require.cache[electronId] = { exports: { app: { getAppPath: () => path.resolve(__dirname, "..") }, shell: {} } };
  t.after(() => { if (cached) require.cache[electronId] = cached; else delete require.cache[electronId]; });
  const tools = require("../electron/dist/tools");
  t.mock.method(tools, "getSeparationPythonPath", () => "test-separator");
  const { createServer } = require("../electron/dist/server");
  const spawn = childProcess.spawn;
  const prepared = path.join(root, "prepared.mp4");
  const original = path.join(root, "original.mp4");
  function ffmpeg(args) {
    const result = childProcess.spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
    assert.equal(result.status, 0, result.stderr?.toString());
    return result.stdout;
  }
  for (const [file, audio] of [[original, "sine=frequency=440:duration=1"], [prepared, "anullsrc=r=44100:cl=stereo:d=1"]]) {
    ffmpeg(["-f", "lavfi", "-i", "color=s=160x90:r=5:d=1", "-f", "lavfi", "-i", audio, "-c:v", "libx264", "-c:a", "aac", "-shortest", file]);
  }
  const worker = path.join(root, "worker.cjs");
  fs.writeFileSync(worker, `const fs = require('node:fs'); const args = process.argv.slice(2); const input = args[args.indexOf('--input') + 1]; if (fs.readFileSync(input).toString() === 'fail') { console.error('Separation failed'); process.exit(1); } fs.copyFileSync(${JSON.stringify(prepared)}, args[args.indexOf('--output') + 1]);`);
  t.mock.method(childProcess, "spawn", (executable, args, options) => executable === "test-separator"
    ? spawn(process.execPath, [worker, ...args.slice(1)], options) : spawn(executable, args, options));
  const server = createServer(root).listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function separate(data) {
    const form = new FormData();
    form.append("videoFile", new Blob([data]), "video.mp4");
    return fetch(`${base}/api/separate-vocals`, { method: "POST", body: form });
  }
  assert.equal((await separate("fail")).status, 500);
  const response = await separate(fs.readFileSync(original));
  assert.equal(response.status, 200);
  const { url } = await response.json();
  assert.match(url, /instrumental-.*\.mp4$/);
  assert.equal((await fetch(`${base}${url}`)).status, 200);
  const form = new FormData();
  form.append("videoFile", new Blob([fs.readFileSync(original)]), "original.mp4");
  form.append("data", JSON.stringify({ audioTracks: [], bgmTrack: null, isOriginalAudioMuted: false,
    vocalReductionVideo: url, vocalReductionStrength: 0, vocalReductionVolume: 0.5,
    exportPath: path.join(root, "exports"), outputFileName: "result.mp4" }));
  const rendered = await fetch(`${base}/api/render`, { method: "POST", body: form });
  assert.equal(rendered.status, 200, JSON.stringify(await rendered.json()));
  const samples = ffmpeg(["-i", path.join(root, "exports", "result.mp4"), "-vn", "-f", "f32le", "pipe:1"]);
  assert.ok(samples.length > 0);
  for (let offset = 0; offset < samples.length; offset += 4) {
    assert.ok(Math.abs(samples.readFloatLE(offset)) < 0.0001, "Original vocal audio leaked into export");
  }
  assert.deepEqual(fs.readdirSync(path.join(root, "dai-dubber-uploads")), []);
});
