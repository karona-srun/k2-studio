const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/video-ads.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const videoAds = { exports: {} };
new Function("exports", compiled.outputText)(videoAds.exports);
const {
  findActiveVideoAd,
  getTimelineDuration,
  mapSourceRangeToTimeline,
  mergeVideoAdRanges,
  placeVideoAds,
  subtractTimeRanges,
  timelineTimeToSourceTime,
} = videoAds.exports;

test("video ads replace merged timeline intervals without destroying surrounding clips", () => {
  const ranges = mergeVideoAdRanges([
    { start: 8, duration: 5 },
    { start: 4, duration: 5 },
    { start: 19, duration: 5 },
  ], 20);
  assert.deepEqual(ranges, [{ start: 4, end: 13 }, { start: 19, end: 20 }]);
  assert.deepEqual(subtractTimeRanges(2, 18, ranges), [{ start: 2, end: 4 }, { start: 13, end: 18 }]);
  assert.deepEqual(subtractTimeRanges(5, 7, ranges), []);
});

test("the latest overlapping video ad wins preview playback", () => {
  const ads = [{ id: "first", start: 2, duration: 4 }, { id: "second", start: 4, duration: 4 }];
  assert.equal(findActiveVideoAd(ads, 3).id, "first");
  assert.equal(findActiveVideoAd(ads, 5).id, "second");
  assert.equal(findActiveVideoAd(ads, 8), undefined);
});

test("inserted video ads extend the timeline and shift later source content", () => {
  const ads = [{ id: "first", start: 10, duration: 5 }, { id: "second", start: 20, duration: 10 }];
  assert.equal(getTimelineDuration(ads, 60), 75);
  assert.deepEqual(
    placeVideoAds(ads, 60).map(({ id, timelineStart, timelineEnd }) => ({ id, timelineStart, timelineEnd })),
    [
      { id: "first", timelineStart: 10, timelineEnd: 15 },
      { id: "second", timelineStart: 25, timelineEnd: 35 },
    ],
  );
  assert.deepEqual(mapSourceRangeToTimeline(8, 22, ads, 60), [
    { start: 8, end: 10 },
    { start: 15, end: 25 },
    { start: 35, end: 37 },
  ]);
  assert.equal(timelineTimeToSourceTime(30, ads, 60), 20);
});
