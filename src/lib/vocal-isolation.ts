export interface VocalReducer {
  setStrength: (strength: number) => void;
  setOutputVolume: (volume: number) => void;
  resume: () => Promise<void>;
  dispose: () => void;
}

/**
 * Builds a mid/side vocal-reduction graph around a media element.
 * Centered content is reduced by subtracting a controlled amount of the
 * opposite channel. A strength of zero is a transparent stereo pass-through.
 */
export function createVocalReducer(media: HTMLMediaElement, initialStrength: number): VocalReducer {
  const AudioContextClass = window.AudioContext;
  const context = new AudioContextClass();
  const source = context.createMediaElementSource(media);
  const splitter = context.createChannelSplitter(2);
  const merger = context.createChannelMerger(2);
  const left = context.createGain();
  const right = context.createGain();
  const leftCancellation = context.createGain();
  const rightCancellation = context.createGain();
  const makeup = context.createGain();
  const output = context.createGain();

  source.connect(splitter);
  splitter.connect(left, 0);
  splitter.connect(leftCancellation, 1);
  splitter.connect(right, 1);
  splitter.connect(rightCancellation, 0);
  left.connect(merger, 0, 0);
  leftCancellation.connect(merger, 0, 0);
  right.connect(merger, 0, 1);
  rightCancellation.connect(merger, 0, 1);
  merger.connect(makeup).connect(output).connect(context.destination);

  const setStrength = (value: number) => {
    const strength = Math.max(0, Math.min(1, value));
    const now = context.currentTime;
    leftCancellation.gain.setTargetAtTime(-strength, now, 0.015);
    rightCancellation.gain.setTargetAtTime(-strength, now, 0.015);
    makeup.gain.setTargetAtTime(1 / (1 + strength * 0.18), now, 0.015);
  };

  setStrength(initialStrength);

  return {
    setStrength,
    setOutputVolume: (value: number) => {
      output.gain.setTargetAtTime(Math.max(0, Math.min(1, value)), context.currentTime, 0.01);
    },
    resume: async () => {
      if (context.state === "suspended") await context.resume();
    },
    dispose: () => {
      source.disconnect();
      splitter.disconnect();
      left.disconnect();
      right.disconnect();
      leftCancellation.disconnect();
      rightCancellation.disconnect();
      merger.disconnect();
      makeup.disconnect();
      output.disconnect();
      void context.close();
    },
  };
}
