const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const childProcess = require("node:child_process");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { VOICE_PROFILES, getVoiceProfile } = require("../electron/dist/voice-profiles");

test("age presets retain the correct base voice and differ from adult voices", () => {
  for (const label of ["Boy", "Girl", "Grandfather", "Grandmother", "Man", "Woman", "Young man", "Young woman", "Male narrator", "Female narrator"]) {
    assert.ok(VOICE_PROFILES.some((profile) => profile.label === label), `Missing ${label}`);
  }
  assert.equal(new Set(VOICE_PROFILES.map(({ voice, pitch, rate }) => `${voice}/${pitch}/${rate}`)).size, VOICE_PROFILES.length,
    "Every profile must produce different synthesis settings");
  for (const [adult, elder, child] of [["Male", "Grandfather", "Boy"], ["Female", "Grandmother", "Girl"]]) {
    const base = getVoiceProfile(adult);
    assert.equal(base.pitch, "+0Hz");
    assert.equal(base.rate, "+0%");
    assert.equal(getVoiceProfile(elder).voice, base.voice);
    assert.equal(getVoiceProfile(child).voice, base.voice);
    assert.ok(parseInt(getVoiceProfile(elder).pitch) < 0);
    assert.ok(parseInt(getVoiceProfile(elder).rate) < 0);
    assert.ok(parseInt(getVoiceProfile(child).pitch) > 0);
    assert.ok(parseInt(getVoiceProfile(child).rate) > 0);
  }
  assert.equal(getVoiceProfile(undefined).id, "Female");
  assert.equal(getVoiceProfile("unknown").id, "Female");
  assert.equal(getVoiceProfile(" man ").id, "Male");
  assert.equal(getVoiceProfile("GRANDFATHER").id, "Grandfather");
  assert.equal(getVoiceProfile("Young woman").id, "YoungWoman");
  assert.equal(getVoiceProfile({}).id, "Female");
});

test("transcription requests all profiles and preserves the returned speaker choices", async (t) => {
  const ts = require("typescript");
  function loadSource(file) {
    const source = fs.readFileSync(file, "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
    const exports = {};
    new Function("exports", "require", compiled.outputText)(exports, (name) =>
      loadSource(path.resolve(path.dirname(file), `${name}.ts`)));
    return exports;
  }
  const { transcribeVideo } = loadSource(path.join(__dirname, "../src/lib/gemini.ts"));
  const choices = [...VOICE_PROFILES.map(({ id }) => id), "man", "Young woman", "unknown", undefined];
  let prompt;
  // Skip polling delay and substitute only the external Gemini responses.
  t.mock.method(globalThis, "setTimeout", (callback) => { callback(); return 0; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    let body;
    if (url.includes("/upload/")) body = { file: { uri: "mock://video", name: "files/test" } };
    else if (url.includes(":generateContent")) {
      prompt = JSON.parse(options.body).contents[0].parts[0].text;
      body = { candidates: [{ content: { parts: [{ text: JSON.stringify(choices.map((gender) => ({
        start: "00:00:01.000", end: "00:00:02.000", text: "សួស្តី", gender,
      }))) }] } }] };
    } else body = { state: "ACTIVE" };
    return { ok: true, status: 200, json: async () => body };
  });
  const segments = await transcribeVideo({
    videoFile: { type: "video/mp4" }, apiKeys: ["test-key"], model: "test-model",
    videoDuration: 10, signal: new AbortController().signal,
  });
  assert.deepEqual(segments.map(({ gender }) => gender), [...VOICE_PROFILES.map(({ id }) => id), "Male", "YoungWoman", "Female", "Female"]);
  for (const { id } of VOICE_PROFILES) assert.ok(prompt.includes(`'${id}'`), `Prompt missing ${id}`);
});

test("transcription randomizes API keys and switches immediately after HTTP 503", async (t) => {
  const ts = require("typescript");
  function loadSource(file) {
    const source = fs.readFileSync(file, "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
    const exports = {};
    new Function("exports", "require", compiled.outputText)(exports, (name) =>
      loadSource(path.resolve(path.dirname(file), `${name}.ts`)));
    return exports;
  }
  const { transcribeVideo } = loadSource(path.join(__dirname, "../src/lib/gemini.ts"));
  const uploadAttempts = [];
  const keyAttempts = [];
  t.mock.method(Math, "random", () => 0);
  t.mock.method(globalThis, "setTimeout", (callback) => { callback(); return 0; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const key = new URL(String(url)).searchParams.get("key");
    if (String(url).includes("/upload/")) {
      uploadAttempts.push(key);
      return { ok: true, status: 200, json: async () => ({ file: { uri: `mock://${key}`, name: `files/${key}` } }) };
    }
    if (String(url).includes(":generateContent") && key === "key-b") {
      return {
        ok: false,
        status: 503,
        text: async () => JSON.stringify({ error: { message: "This model is currently experiencing high demand." } }),
      };
    }
    if (String(url).includes(":generateContent")) {
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify([
        { start: "00:00:01.000", end: "00:00:02.000", text: "សួស្តី", gender: "Female" },
      ]) }] } }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ state: "ACTIVE" }) };
  });

  const segments = await transcribeVideo({
    videoFile: { type: "video/mp4" }, apiKeys: ["key-a", "key-b"], model: "test-model",
    videoDuration: 10, signal: new AbortController().signal,
    onKeyAttempt: (attempt, total, reason) => keyAttempts.push({ attempt, total, reason }),
  });

  assert.deepEqual(uploadAttempts, ["key-b", "key-a"]);
  assert.equal(keyAttempts.length, 2);
  assert.match(keyAttempts[1].reason, /503/);
  assert.equal(segments[0].text, "សួស្តី");

  uploadAttempts.length = 0;
  await transcribeVideo({
    videoFile: { type: "video/mp4" }, apiKeys: ["key-a", "key-b"], model: "test-model",
    videoDuration: 10, signal: new AbortController().signal, apiKeyOffset: 0,
  });
  assert.deepEqual(uploadAttempts, ["key-a"], "the first parallel route should start with the first key");

  uploadAttempts.length = 0;
  await transcribeVideo({
    videoFile: { type: "video/mp4" }, apiKeys: ["key-a", "key-b"], model: "test-model",
    videoDuration: 10, signal: new AbortController().signal, apiKeyOffset: 1,
  });
  assert.deepEqual(uploadAttempts, ["key-b", "key-a"], "the second route should start with the next key and retain failover");
});

test("audio API passes every profile through the Python CLI to Edge TTS", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-voices-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, "tmpdir", () => root);
  const electronId = require.resolve("electron");
  const cachedElectron = require.cache[electronId];
  require.cache[electronId] = { exports: { app: { getAppPath: () => process.cwd() }, shell: {} } };
  t.after(() => {
    if (cachedElectron) require.cache[electronId] = cachedElectron;
    else delete require.cache[electronId];
  });

  // Substitute only the remote service; execute the real Python argument parser.
  fs.writeFileSync(path.join(root, "edge_tts.py"), `
import json
class Communicate:
    def __init__(self, text, voice, **kwargs):
        self.payload = dict(text=text, voice=voice, **kwargs)
    async def save(self, output):
        with open(output, "w") as file:
            json.dump(self.payload, file)
`);
  const spawnSync = childProcess.spawnSync;
  t.mock.method(childProcess, "spawn", (python, args) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    process.nextTick(() => {
      const result = spawnSync(python, args, {
        env: { ...process.env, PYTHONPATH: root }, encoding: "utf8", timeout: 10000,
      });
      if (result.error) child.emit("error", result.error);
      if (result.stderr) child.stderr.emit("data", result.stderr);
      child.emit("close", result.status);
    });
    return child;
  });

  const { createServer } = require("../electron/dist/server");
  const app = createServer(root);
  const route = app._router.stack.find((layer) => layer.route?.path === "/api/generate-audio");
  for (const profile of VOICE_PROFILES) {
    const response = await new Promise((resolve) => {
      const res = { statusCode: 200, headersSent: false,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.headersSent = true; resolve({ status: this.statusCode, body }); },
      };
      route.route.stack[0].handle({ body: {
        text: "សួស្តី", gender: profile.id, tempPath: root, index: profile.id,
      } }, res);
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const file = path.basename(response.body.url.split("?")[0]);
    const payload = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
    assert.deepEqual(payload, {
      text: "សួស្តី", voice: profile.voice, rate: profile.rate, pitch: profile.pitch,
    });
  }
});
