const { spawnSync } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const isWindows = process.platform === "win32";
const base = process.env.DAI_SEPARATION_BASE_PYTHON || (isWindows ? "python" : "python3.11");
const env = path.join(root, ".venv-separation");
const python = path.join(env, isWindows ? "Scripts/python.exe" : "bin/python");
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, TORCH_HOME: path.join(env, "models") } });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
run(base, ["-m", "venv", env]);
run(python, ["-m", "pip", "install", "-r", "electron/python/requirements-separation.txt"]);
run(python, ["-c", "import os, certifi; os.environ.setdefault('SSL_CERT_FILE', certifi.where()); from demucs.pretrained import get_model; get_model('htdemucs'); print('Vocal separation is ready.')"]);
