/** Shared by the editor and TTS backend. Character profiles are pitch/rate presets. */
export const VOICE_PROFILES = [
  { id: "Male", label: "Man", description: "Natural adult male", voice: "km-KH-PisethNeural", pitch: "+0Hz", rate: "+0%", previewPitch: 0.8, previewRate: 1 },
  { id: "Female", label: "Woman", description: "Natural adult female", voice: "km-KH-SreymomNeural", pitch: "+0Hz", rate: "+0%", previewPitch: 1.2, previewRate: 1 },
  { id: "Grandfather", label: "Grandfather", description: "Lower pitch, slower pace", voice: "km-KH-PisethNeural", pitch: "-20Hz", rate: "-12%", previewPitch: 0.6, previewRate: 0.88 },
  { id: "Grandmother", label: "Grandmother", description: "Lower pitch, slower pace", voice: "km-KH-SreymomNeural", pitch: "-15Hz", rate: "-12%", previewPitch: 0.95, previewRate: 0.88 },
  { id: "Girl", label: "Girl", description: "High pitch, lively pace", voice: "km-KH-SreymomNeural", pitch: "+30Hz", rate: "+8%", previewPitch: 1.5, previewRate: 1.08 },
  { id: "Boy", label: "Boy", description: "High pitch, lively pace", voice: "km-KH-PisethNeural", pitch: "+35Hz", rate: "+8%", previewPitch: 1.3, previewRate: 1.08 },
  { id: "YoungMan", label: "Young man", description: "Slightly higher pitch, brisk pace", voice: "km-KH-PisethNeural", pitch: "+12Hz", rate: "+5%", previewPitch: 1, previewRate: 1.05 },
  { id: "YoungWoman", label: "Young woman", description: "Slightly higher pitch, brisk pace", voice: "km-KH-SreymomNeural", pitch: "+12Hz", rate: "+5%", previewPitch: 1.35, previewRate: 1.05 },
  { id: "MaleNarrator", label: "Male narrator", description: "Deep pitch, measured pace", voice: "km-KH-PisethNeural", pitch: "-10Hz", rate: "-5%", previewPitch: 0.7, previewRate: 0.95 },
  { id: "FemaleNarrator", label: "Female narrator", description: "Lower pitch, measured pace", voice: "km-KH-SreymomNeural", pitch: "-6Hz", rate: "-5%", previewPitch: 1.1, previewRate: 0.95 },
] as const;

export type VoiceProfileId = (typeof VOICE_PROFILES)[number]["id"];

export function getVoiceProfile(id: unknown) {
  const normalized = typeof id === "string" ? id.trim().toLowerCase() : "";
  return VOICE_PROFILES.find((profile) =>
    profile.id.toLowerCase() === normalized || profile.label.toLowerCase() === normalized,
  ) ?? VOICE_PROFILES[1];
}
