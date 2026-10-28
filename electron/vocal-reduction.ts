export const VOCAL_LOW_CUT_HZ = 70;
export const VOCAL_HIGH_CUT_HZ = 10000;

/** Blend dry stereo with a normalized L-R signal sent in phase to both ears. */
export function vocalReductionGains(value: number) {
  const strength = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return {
    left: 1 - strength / 2,
    leftCancellation: -strength / 2,
    right: 1 - 1.5 * strength,
    rightCancellation: strength / 2,
  };
}

export function vocalReductionFilter(strength: number, volume = 1): string {
  const outputVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
  const volumeFilter = outputVolume === 1 ? "" : `volume=${outputVolume}`;
  if (!Number.isFinite(strength) || strength <= 0) return volumeFilter;
  const gains = vocalReductionGains(strength);
  return `aformat=channel_layouts=stereo,pan=stereo|c0=${gains.left}*c0${gains.leftCancellation}*c1|c1=${gains.right}*c1+${gains.rightCancellation}*c0,highpass=f=${VOCAL_LOW_CUT_HZ},lowpass=f=${VOCAL_HIGH_CUT_HZ}${volumeFilter ? `,${volumeFilter}` : ""}`;
}
