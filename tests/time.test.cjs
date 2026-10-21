const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/time.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const time = { exports: {} };
new Function("exports", compiled.outputText)(time.exports);
const { buildTimelineRulerMarks } = time.exports;

test("timeline ruler automatically uses minute marks for longer media", () => {
  assert.deepEqual(buildTimelineRulerMarks(600, 100), [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600]);
});

test("timeline ruler adds detail when zoomed in and always includes the media end", () => {
  const normal = buildTimelineRulerMarks(125, 100);
  const zoomed = buildTimelineRulerMarks(125, 500);
  assert.ok(zoomed.length > normal.length);
  assert.equal(zoomed.at(-1), 125);
  assert.deepEqual(buildTimelineRulerMarks(0, 100), []);
});
