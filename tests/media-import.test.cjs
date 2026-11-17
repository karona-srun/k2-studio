const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/lib/media-import.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const api = {};
new Function('exports', compiled.outputText)(api);

test('large imports bound active decoders and preserve order through failures', async () => {
  let active = 0;
  let maximum = 0;
  const results = await api.settleInBatches(Array.from({length: 60}, (_, i) => i), async (i) => {
    maximum = Math.max(maximum, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    if (i === 7) throw new Error('bad file');
    return i;
  });
  assert.equal(maximum, 3);
  assert.equal(results.length, 60);
  assert.equal(results[7].status, 'rejected');
  assert.equal(results[59].value, 59);
});

test('superseded imports stop opening queued files', async () => {
  let current = true;
  let calls = 0;
  const results = await api.settleInBatches([1, 2, 3, 4], async value => {
    calls++;
    current = false;
    return value;
  }, 1, () => current);
  assert.equal(calls, 1);
  assert.equal(results.filter(r => r.status === 'rejected').length, 3);
});

test('metadata reader releases its decoder and failed object URL', async t => {
  let released = 0;
  let revoked = 0;
  const video = { duration: 12, preload: '', removeAttribute() { released++; }, load() {},
    set src(value) { queueMicrotask(() => this.onloadedmetadata()); } };
  t.mock.method(URL, 'createObjectURL', () => 'blob:test');
  t.mock.method(URL, 'revokeObjectURL', () => { revoked++; });
  const previous = global.document;
  global.document = { createElement: () => video };
  t.after(() => { if (previous === undefined) delete global.document; else global.document = previous; });
  const file = { name: 'movie.mp4', type: 'video/mp4' };
  assert.equal((await api.prepareVideo(file)).duration, 12);
  assert.equal(video.onloadedmetadata, null);
  assert.equal(released, 1);
  assert.equal(revoked, 0);
  video.duration = Infinity;
  await assert.rejects(api.prepareVideo(file), /Invalid duration/);
  assert.equal(released, 2);
  assert.equal(revoked, 1);
});
