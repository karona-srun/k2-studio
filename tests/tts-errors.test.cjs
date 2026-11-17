const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ttsErrorMessage } = require("../electron/dist/tts-errors");

test("old Edge-TTS tracebacks become a short retry message", () => {
  const traceback = "Traceback (most recent call last):\n\u001b[31medge_tts.exceptions.NoAudioReceived\u001b[0m: No audio was received.";
  assert.equal(
    ttsErrorMessage(traceback, 1),
    "Speech generation received no audio after retrying. Check the connection and subtitle text, then try this clip again.",
  );
});

test("new helper errors preserve their readable final message", () => {
  assert.equal(
    ttsErrorMessage("internal details\nSpeech generation failed: service unavailable", 1),
    "Speech generation failed: service unavailable",
  );
});
