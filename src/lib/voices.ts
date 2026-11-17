import type { VoiceProfileId, GeminiModelGroup } from "./types";
import { getVoiceProfile } from "../../electron/voice-profiles";
export { VOICE_PROFILES, getVoiceProfile } from "../../electron/voice-profiles";

export const GEMINI_MODELS: GeminiModelGroup[] = [
  {
    label: "Gemini 3.5 / 3.8",
    options: [
      { value: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Recommended & Fast)" },
      { value: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
      { value: "gemini-flash-latest", label: "Gemini Flash Latest" },
    ],
  },
  {
    label: "Gemini 3.1 / 3.6",
    options: [
      { value: "gemini-3.6-flash", label: "Gemini 3.6 Flash" },
      { value: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
      { value: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite" },
    ],
  },
  {
    label: "Gemini 2.5",
    options: [
      { value: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite" },
      { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    ],
  },
];

/**
 * Maps the UI voice profile to an Edge-TTS Khmer neural voice.
 * Uses the same profile definitions as the Electron backend.
 */
export function genderToVoice(gender: VoiceProfileId): string {
  return getVoiceProfile(gender).voice;
}
