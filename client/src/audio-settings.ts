export interface AudioSettings {
  volume: number;
  muted: boolean;
  sfx: number;
  ambience: number;
}

const STORAGE_KEY = "coratide-audio";
const DEFAULTS: AudioSettings = { volume: 0.7, muted: false, sfx: 0.85, ambience: 0.55 };

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function loadAudioSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      volume: clamp01(parsed.volume ?? DEFAULTS.volume),
      muted: Boolean(parsed.muted),
      sfx: clamp01(parsed.sfx ?? DEFAULTS.sfx),
      ambience: clamp01(parsed.ambience ?? DEFAULTS.ambience),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
