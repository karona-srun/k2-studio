import type { VoiceProfileId, GeminiModelGroup } from "./types";
import { getVoiceProfile } from "../../electron/voice-profiles";
export { VOICE_PROFILES, getVoiceProfile } from "../../electron/voice-profiles";

export const GEMINI_MODELS: GeminiModelGroup[] = [
  {
    label: "Current Gemini models",
    options: [
      { value: "gemini-3.8-flash", label: "Gemini 3.8 Flash (Recommended)" },
      { value: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Fast & economical)" },
      { value: "gemini-3.7-flash", label: "Gemini 3.7 Flash" },
      { value: "gemini-3.6-flash", label: "Gemini 3.6 Flash" },
      { value: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
    ],
  },
  {
    label: "Automatic aliases",
    options: [
      { value: "gemini-flash-latest", label: "Gemini Flash Latest (Auto-updates)" },
      { value: "gemini-flash-lite-latest", label: "Gemini Flash-Lite Latest (Auto-updates)" },
      { value: "gemini-pro-latest", label: "Gemini Pro Latest (Auto-updates)" },
    ],
  },
  {
    label: "Specialized & preview",
    options: [
      { value: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview" },
      { value: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview" },
      { value: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
    ],
  },
  {
    label: "Legacy Gemini 2.5",
    options: [
      { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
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
