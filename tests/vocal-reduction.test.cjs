const assert = require("node:assert/strict");
const { test } = require("node:test");
const { vocalReductionGains, vocalReductionFilter } = require("../electron/dist/vocal-reduction");

function processFrame(left, right, strength) {
  const gains = vocalReductionGains(strength);
  return [
    gains.left * left + gains.leftCancellation * right,
    gains.right * right + gains.rightCancellation * left,
  ];
}

test("full reduction cancels centered vocals and keeps accompaniment in phase", () => {
  const vocal = 0.4;
  const accompaniment = 0.2;
  assert.deepEqual(processFrame(vocal, vocal, 1), [0, 0]);
  const [left, right] = processFrame(vocal + accompaniment, vocal - accompaniment, 1);
  assert.ok(Math.abs(left - accompaniment) < 1e-10);
  assert.equal(left, right, "headphones must not receive inverted copies");
});

test("turning reduction off restores stereo; partial reduction retains some centered audio", () => {
  assert.deepEqual(processFrame(0.3, -0.8, 0), [0.3, -0.8]);
  assert.deepEqual(processFrame(0.4, 0.4, 0.5), [0.20000000000000004, 0.2]);
  for (const strength of [0, 0.25, 0.5, 0.75, 1]) {
    for (const frame of [[1, -1], [-1, 1], [1, 1], [-1, -1]]) {
      assert.ok(processFrame(...frame, strength).every((sample) => Math.abs(sample) <= 1));
    }
  }
});

test("export applies noise cleanup only with vocal reduction", () => {
  assert.equal(vocalReductionFilter(0), "");
  assert.match(vocalReductionFilter(1), /c0=0\.5\*c0-0\.5\*c1\|c1=-0\.5\*c1\+0\.5\*c0/);
  assert.match(vocalReductionFilter(1), /highpass=f=70,lowpass=f=10000/);
});

test("reduction output volume supports attenuation and mute, including zero reduction strength", () => {
  assert.match(vocalReductionFilter(1, 0.4), /,volume=0\.4$/);
  assert.match(vocalReductionFilter(1, 0), /,volume=0$/);
  assert.equal(vocalReductionFilter(0, 0.4), "volume=0.4");
  assert.equal(vocalReductionFilter(0, 0), "volume=0");
  assert.equal(vocalReductionFilter(0), "");
  assert.equal(vocalReductionFilter(1, 4), vocalReductionFilter(1));
});
