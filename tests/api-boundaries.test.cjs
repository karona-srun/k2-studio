const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseRenderPayload } = require('../electron/dist/validation');
const valid = { audioTracks: [], bgmTrack: null, isOriginalAudioMuted: false, exportPath: '', outputFileName: 'output.mp4' };

test('render validation rejects malformed nested inputs before media processing', () => {
  assert.deepEqual(parseRenderPayload(valid), valid);
  for (const payload of [null, [], { ...valid, audioTracks: {} },
    { ...valid, audioTracks: [null] }, { ...valid, videoAds: [{}] },
    { ...valid, exportPath: 42 }, { ...valid, blurBoxes: [null] },
    { ...valid, vocalReductionStrength: Infinity },
    { ...valid, audioTracks: [{ file: 'a.mp3', start: 0, duration: 1, speed: 0 }] },
    { ...valid, overlayPlacements: { logo: null } }]) {
    assert.throws(() => parseRenderPayload(payload));
  }
});

test('API rejects unrelated origins, arbitrary downloads, and invalid render uploads', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dai-boundaries-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(os, 'tmpdir', () => root);
  const electronId = require.resolve('electron');
  const cached = require.cache[electronId];
  require.cache[electronId] = { exports: { app: { getAppPath: () => path.resolve(__dirname, '..') }, shell: {} } };
  t.after(() => { if (cached) require.cache[electronId] = cached; else delete require.cache[electronId]; });
  const { createServer } = require('../electron/dist/server');
  const server = createServer(path.join(root, 'public')).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const privateFile = path.join(root, 'private.txt');
  fs.writeFileSync(privateFile, 'private');
  assert.equal((await fetch(`${base}/api/download?file=${encodeURIComponent(privateFile)}`)).status, 404);
  assert.equal((await fetch(`${base}/api/generate-audio`, { method: 'POST', headers: { Origin: 'https://unrelated.example' } })).status, 403);
  const allowed = await fetch(`${base}/api/generate-audio`, { method: 'POST', headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(allowed.status, 400);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  const form = new FormData();
  form.append('videoFile', new Blob(['invalid']), 'video.mp4');
  form.append('data', JSON.stringify({ ...valid, audioTracks: [null] }));
  assert.equal((await fetch(`${base}/api/render`, { method: 'POST', body: form })).status, 400);
  assert.deepEqual(fs.readdirSync(path.join(root, 'dai-dubber-uploads')), []);
});

 test('render contract accepts 100 additional clips and rejects overflow', () => {
  const clips = Array.from({ length: 100 }, () => ({ start: 0, duration: 1 }));
  assert.equal(parseRenderPayload({ ...valid, videoAds: clips }).videoAds.length, 100);
  assert.throws(() => parseRenderPayload({ ...valid, videoAds: [...clips, clips[0]] }), /Too many/);
});
