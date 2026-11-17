const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

test("transcription preparation extracts a compact mono speech track", {
  skip: process.platform === "win32" || ["ffmpeg", "ffprobe"].some((tool) => spawnSync(tool, ["-version"]).status !== 0),
}, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-transcription-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, "tmpdir", () => root);

  const electronId = require.resolve("electron");
  const cachedElectron = require.cache[electronId];
  require.cache[electronId] = { exports: {
    app: { getAppPath: () => path.resolve(__dirname, "..") },
    shell: {},
  } };
  t.after(() => {
    if (cachedElectron) require.cache[electronId] = cachedElectron;
    else delete require.cache[electronId];
  });

  const input = path.join(root, "input.mp4");
  const generated = spawnSync("ffmpeg", [
    "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=320x180:r=24",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "3",
    "-c:v", "libx264", "-c:a", "aac", "-b:a", "192k", input,
  ]);
  assert.equal(generated.status, 0, generated.stderr.toString());

  const { createServer } = require("../electron/dist/server");
  const server = createServer(root).listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));

  const form = new FormData();
  form.append("videoFile", new Blob([fs.readFileSync(input)]), "input.mp4");
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/transcription-audio`, {
    method: "POST",
    body: form,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /audio\/mpeg/);

  const output = path.join(root, "speech.mp3");
  fs.writeFileSync(output, Buffer.from(await response.arrayBuffer()));
  assert.ok(fs.statSync(output).size < fs.statSync(input).size / 2, "speech upload should be much smaller than video");
  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels,sample_rate",
    "-of", "json", output,
  ]);
  assert.equal(probe.status, 0, probe.stderr.toString());
  const stream = JSON.parse(probe.stdout.toString()).streams[0];
  assert.equal(stream.channels, 1);
  assert.equal(stream.sample_rate, "16000");
});
