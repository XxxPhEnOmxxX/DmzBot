/** What both Fish Audio (transcribe-1-pro) and ElevenLabs Scribe hear as it is, with the ending each upload is named by.
 * https://docs.fish.audio/features/speech-to-text lists them; Scribe takes "all major audio and video formats". */
const HEARD_TYPES: ReadonlyMap<string, string> = new Map([
  ["audio/wav", "wav"], ["audio/x-wav", "wav"], ["audio/wave", "wav"], ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"],
  ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"], ["audio/aac", "aac"], ["audio/flac", "flac"], ["audio/x-flac", "flac"],
  ["audio/ogg", "ogg"], ["audio/opus", "ogg"], ["audio/webm", "webm"],
]);

export const isHeardType = (mime: string): boolean => HEARD_TYPES.has(mime);
export const speechFileName = (mime: string): string => `speech.${HEARD_TYPES.get(mime) ?? "wav"}`;
