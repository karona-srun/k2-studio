const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const isWindows = process.platform === "win32";
const basePython = process.env.DAI_PYTHON_PATH || (isWindows ? "python" : "python3");
const environment = path.join(root, ".venv");
const python = path.join(environment, isWindows ? "Scripts" : "bin", isWindows ? "python.exe" : "python");

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) console.error(`Could not run ${command}: ${result.error.message}`);
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}

run(basePython, ["-m", "venv", environment]);
run(python, ["-m", "pip", "install", "-r", path.join(root, "electron", "python", "requirements.txt")]);
run(python, ["-c", "import edge_tts; print('Edge TTS is ready. Restart Dai Dubber to use it.')"]);
