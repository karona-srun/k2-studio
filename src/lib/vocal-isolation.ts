import { VOCAL_HIGH_CUT_HZ, VOCAL_LOW_CUT_HZ, vocalReductionGains } from "../../electron/vocal-reduction";

export interface VocalReducer {
  setStrength: (strength: number) => void;
  setOutputVolume: (volume: number) => void;
  resume: () => Promise<void>;
  dispose: () => void;
}

/**
 * Builds a mid/side vocal-reduction graph around a media element.
 * Blend stereo with an in-phase difference signal to avoid inverted audio in
 * one ear. Band limiting reduces residual hiss and rumble while enabled.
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
  const lowCut = context.createBiquadFilter();
  const highCut = context.createBiquadFilter();
  lowCut.type = "highpass";
  highCut.type = "lowpass";
  lowCut.Q.value = highCut.Q.value = Math.SQRT1_2;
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
  merger.connect(lowCut).connect(highCut).connect(output).connect(context.destination);

  const setStrength = (value: number, immediate = false) => {
    const gains = vocalReductionGains(value);
    const now = context.currentTime;
    const set = (param: AudioParam, target: number) => {
      param.cancelScheduledValues(now);
      if (immediate) param.setValueAtTime(target, now);
      else param.setTargetAtTime(target, now, 0.03);
    };
    set(left.gain, gains.left);
    set(right.gain, gains.right);
    set(leftCancellation.gain, gains.leftCancellation);
    set(rightCancellation.gain, gains.rightCancellation);
    set(lowCut.frequency, value > 0 ? VOCAL_LOW_CUT_HZ : 0);
    set(highCut.frequency, value > 0 ? Math.min(VOCAL_HIGH_CUT_HZ, context.sampleRate / 2) : context.sampleRate / 2);
  };

  // Initialize before playback so default +1 cancellation gains cannot burst.
  setStrength(initialStrength, true);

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
      lowCut.disconnect();
      highCut.disconnect();
      output.disconnect();
      void context.close();
    },
  };
}
