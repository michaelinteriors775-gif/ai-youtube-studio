/** Shared limits for the ElevenLabs sound-effect and music routes. */

export const SFX_TEXT_MAX = 450;
export const SFX_DURATION_MIN = 0.5;
export const SFX_DURATION_MAX = 30;
export const MUSIC_PROMPT_MAX = 2000;
/** The API accepts 3 s–10 min; the studio caps at 3 min to keep requests within a serverless time limit. */
export const MUSIC_SECONDS_MIN = 10;
export const MUSIC_SECONDS_MAX = 180;

export interface SfxRequest {
  text: string;
  /** Null lets ElevenLabs choose the length. */
  duration: number | null;
  loop: boolean;
  /** 0–1: how closely to follow the text (ElevenLabs default 0.3). */
  influence: number;
}

export interface MusicRequest {
  prompt: string;
  seconds: number;
  instrumental: boolean;
}
