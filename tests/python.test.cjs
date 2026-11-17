const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

test("Python resolution uses the project environment and honors explicit overrides", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dai-python-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const electronId = require.resolve("electron");
  const cachedElectron = require.cache[electronId];
  const previousOverride = process.env.DAI_PYTHON_PATH;
  const previousTools = process.env.DAI_TOOLS_DIR;
  delete process.env.DAI_PYTHON_PATH;
  process.env.DAI_TOOLS_DIR = path.join(root, "tools");
  require.cache[electronId] = { exports: { app: { getAppPath: () => root } } };
  t.after(() => {
    if (cachedElectron) require.cache[electronId] = cachedElectron;
    else delete require.cache[electronId];
    for (const [key, value] of [["DAI_PYTHON_PATH", previousOverride], ["DAI_TOOLS_DIR", previousTools]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const { getPythonPath } = require("../electron/dist/tools");
  const windows = process.platform === "win32";
  const bundled = path.join(root, "tools", "python", windows ? "python.exe" : "bin/python3");
  fs.mkdirSync(path.dirname(bundled), { recursive: true });
  fs.writeFileSync(path.join(root, "tools", windows ? "ffmpeg.exe" : "ffmpeg"), "");
  fs.writeFileSync(bundled, "");
  assert.equal(getPythonPath(), bundled);

  const local = path.join(root, ".venv", windows ? "Scripts" : "bin", windows ? "python.exe" : "python");
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, "");
  assert.equal(getPythonPath(), local);

  process.env.DAI_PYTHON_PATH = path.join(root, "Custom Python", "python");
  assert.equal(getPythonPath(), process.env.DAI_PYTHON_PATH);
});
