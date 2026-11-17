const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const pkg = require(path.join(root, "package.json"));
const releaseDir = path.join(root, "release");
const appPath = path.join(releaseDir, "mac", `${pkg.productName}.app`);
const architecture = process.arch === "arm64" ? "arm64" : "x64";
const baseName = `${pkg.productName}-${pkg.version}-mac-${architecture}`;
const zipPath = path.join(releaseDir, `${baseName}.zip`);
const dmgPath = path.join(releaseDir, `${baseName}.dmg`);
const entitlements = path.join(root, "build", "entitlements.mac.plist");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", ...options });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${command} exited with code ${result.status}`);
  }
  return result.stdout || "";
}

function findSigningIdentity() {
  if (process.env.CSC_NAME) return process.env.CSC_NAME;
  const output = run("security", ["find-identity", "-v", "-p", "codesigning"]);
  return output.match(/^\s*\d+\)\s+([A-F0-9]{40})\s+"Developer ID Application:/m)?.[1] ?? null;
}

function main() {
  if (process.platform !== "darwin") throw new Error("The macOS finalizer must run on macOS.");
  if (!fs.existsSync(appPath)) throw new Error(`Packaged app was not found: ${appPath}`);
  const identity = findSigningIdentity();
  if (!identity) throw new Error("A Developer ID Application signing identity is required.");

  console.log("Applying the final signature with Electron JIT entitlements...");
  run("codesign", [
    "--force", "--deep", "--strict", "--options", "runtime", "--timestamp",
    "--entitlements", entitlements, "--sign", identity, appPath,
  ]);
  run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", appPath]);

  fs.rmSync(zipPath, { force: true });
  fs.rmSync(dmgPath, { force: true });
  console.log(`Creating ${path.basename(zipPath)}...`);
  run("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", appPath, zipPath]);

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "k2-studio-dmg-"));
  const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), "k2-studio-verify-"));
  try {
    run("ditto", [appPath, path.join(staging, `${pkg.productName}.app`)]);
    fs.symlinkSync("/Applications", path.join(staging, "Applications"));
    console.log(`Creating ${path.basename(dmgPath)}...`);
    run("hdiutil", [
      "create", "-volname", `${pkg.productName} ${pkg.version}`,
      "-srcfolder", staging, "-ov", "-format", "UDZO", dmgPath,
    ]);

    run("ditto", ["-x", "-k", zipPath, verifyDir]);
    const archivedApp = path.join(verifyDir, `${pkg.productName}.app`);
    run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", archivedApp]);
    run(path.join(archivedApp, "Contents", "Resources", "tools", "python", "bin", "python3"), [
      "-B", "-c", "import edge_tts; print('Archived Edge TTS:', edge_tts.__version__)",
    ]);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmSync(verifyDir, { recursive: true, force: true });
  }
  console.log(`macOS installers are ready:\n${dmgPath}\n${zipPath}`);
}

try {
  main();
} catch (error) {
  console.error(`Failed to finalize macOS installers: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
