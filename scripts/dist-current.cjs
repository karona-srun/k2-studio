const { spawnSync } = require("node:child_process");

const script = process.platform === "darwin" ? "dist:mac" : process.platform === "win32" ? "dist:win" : null;
if (!script) {
  console.error(`No installer workflow is configured for ${process.platform}.`);
  process.exit(1);
}
const result = spawnSync("npm", ["run", script], { stdio: "inherit", shell: process.platform === "win32" });
if (result.error || result.status !== 0) process.exit(result.status || 1);
