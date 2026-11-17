const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
function loadSource(file) {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  new Function('exports', 'require', compiled.outputText)(exports, name =>
    loadSource(path.resolve(path.dirname(file), `${name}.ts`)));
  return exports;
}
for (const stage of ['upload', 'processing', 'generation']) {
  test(`switches keys after ${stage} rate limit and recovers on retry`, async t => {
    const { transcribeVideo } = loadSource(path.join(__dirname, '../src/lib/gemini.ts'));
    const uploads = [];
    t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); return 0; });
    t.mock.method(globalThis, 'fetch', async url => {
      const key = new URL(url).searchParams.get('key');
      const currentStage = url.includes('/upload/') ? 'upload' : url.includes(':generateContent') ? 'generation' : 'processing';
      if (currentStage === 'upload') uploads.push(key);
      if (currentStage === stage && uploads.length <= 2) {
        return { ok: false, status: 429, text: async () => 'Rate limited' };
      }
      const body = currentStage === 'upload' ? { file: { uri: `mock://${key}`, name: `files/${key}` } }
        : currentStage === 'processing' ? { state: 'ACTIVE' }
        : { candidates: [{ content: { parts: [{ text: JSON.stringify([{ start: 0, end: 1, text: 'Recovered' }]) }] } }] };
      return { ok: true, status: 200, json: async () => body };
    });
    const result = await transcribeVideo({ videoFile: { type: 'video/mp4' }, apiKeys: ['a', 'b'],
      apiKeyOffset: 0, model: 'test', videoDuration: 2, signal: new AbortController().signal });
    assert.deepEqual(uploads, ['a', 'b', 'a']);
    assert.equal(result[0].text, 'Recovered');
  });
}
test('persistent temporary failures stop after two rounds and cancellation stops retry', async t => {
  const { transcribeVideo, TranscriptionCancelled } = loadSource(path.join(__dirname, '../src/lib/gemini.ts'));
  let calls = 0;
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); return 0; });
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return { ok: false, status: 503, text: async () => 'Busy' };
  });
  const options = { videoFile: { type: 'video/mp4' }, apiKeys: ['a', 'b'], apiKeyOffset: 0,
    model: 'test', videoDuration: 2, signal: new AbortController().signal };
  await assert.rejects(transcribeVideo(options), /All configured Gemini API keys/);
  assert.equal(calls, 4);
  calls = 0;
  const controller = new AbortController();
  await assert.rejects(transcribeVideo({ ...options, signal: controller.signal,
    onKeyAttempt: (_attempt, _total, reason) => { if (reason?.includes('short pause')) controller.abort(); },
  }), TranscriptionCancelled);
  assert.equal(calls, 2);
});
