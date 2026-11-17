const ANSI_SEQUENCE = /\u001b\[[0-?]*[ -/]*[@-~]/g;

/** Convert Python/Edge-TTS diagnostics into a short message suitable for the editor. */
export function ttsErrorMessage(stderr: string, exitCode: number | null): string {
  const clean = stderr.replace(ANSI_SEQUENCE, "").trim();
  const friendly = clean.split(/\r?\n/).reverse().find((line) => line.startsWith("Speech generation failed:"));
  if (friendly) return friendly;
  if (/NoAudioReceived|No audio was received/i.test(clean)) {
    return "Speech generation received no audio after retrying. Check the connection and subtitle text, then try this clip again.";
  }
  if (/Edge TTS is not installed/i.test(clean)) {
    return clean.split(/\r?\n/).find((line) => line.includes("Edge TTS is not installed")) ?? clean;
  }
  return clean ? clean.split(/\r?\n/).slice(-3).join("\n") : `Edge TTS exited with code ${exitCode}`;
}
