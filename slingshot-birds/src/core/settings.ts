export interface AudioSettings {
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
  readonly muted: boolean;
}

export interface AudioGains {
  readonly musicGain: number;
  readonly sfxGain: number;
}

export function computeGains(settings: AudioSettings): AudioGains {
  if (settings.muted) {
    return { musicGain: 0, sfxGain: 0 };
  }
  const master = settings.master / 100;
  return {
    musicGain: master * (settings.music / 100),
    sfxGain: master * (settings.sfx / 100),
  };
}

export function clampVolume(value: number, defaultValue: number): number {
  if (!Number.isFinite(value)) {
    return defaultValue;
  }
  const rounded = Math.round(value / 10) * 10;
  return Math.min(100, Math.max(0, rounded));
}
