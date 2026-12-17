import { computeGains } from '../core/settings';
import type { AudioSettings } from '../core/settings';
import type { BgmTrack } from '../core/stateMachine';
import {
  AUDIO_ASSET_KEYS,
  BGM_TRACK_ASSET_KEYS,
  COLLISION_SFX_KEY,
  COLLISION_THROTTLE_MS,
  MAX_CONCURRENT_SFX,
  SFX_KEYS,
} from './sounds';
import type { SfxKey } from './sounds';

export interface AudioBufferLike {
  readonly duration: number;
}

export interface AudioParamLike {
  value: number;
  setValueAtTime?(value: number, startTime: number): void;
  linearRampToValueAtTime?(value: number, endTime: number): void;
}

export interface GainNodeLike {
  readonly gain: AudioParamLike;
  connect(destination: unknown): unknown;
}

export interface AudioSourceLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly destination: unknown;
  createGain(): GainNodeLike;
  createBufferSource(): AudioSourceLike;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike>;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

export interface AudioClockPort {
  nowMs(): number;
}

export interface AudioLoggerPort {
  warn(module: string, errorType: string, message: string): void;
}

export interface AudioAssetProvider {
  get(key: string): ArrayBuffer | undefined;
}

export interface AudioEngineOptions {
  readonly settings: AudioSettings;
  readonly assets: AudioAssetProvider;
  readonly createContext?: () => AudioContextLike | null | undefined;
  readonly clock?: AudioClockPort;
  readonly logger?: AudioLoggerPort;
}

function defaultCreateContext(): AudioContextLike | null {
  const scope = globalThis as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Context = scope.AudioContext ?? scope.webkitAudioContext;
  return Context ? new Context() : null;
}

export class AudioEngine {
  private settings: AudioSettings;
  private readonly assets: AudioAssetProvider;
  private readonly createContext: () => AudioContextLike | null | undefined;
  private readonly clock: AudioClockPort;
  private readonly logger: AudioLoggerPort | undefined;

  private context: AudioContextLike | null = null;
  private musicGain: GainNodeLike | null = null;
  private sfxGain: GainNodeLike | null = null;
  private unlocked = false;
  private unlockPromise: Promise<void> | null = null;
  private currentTrack: BgmTrack | null = null;
  private bgmSource: AudioSourceLike | null = null;
  private bgmStartedAt = 0;
  private bgmOffset = 0;
  private bgmPaused = false;
  private readonly buffers = new Map<string, AudioBufferLike>();
  private readonly activeSfx = new Set<AudioSourceLike>();
  private lastCollisionMs: number | null = null;

  constructor(options: AudioEngineOptions) {
    this.settings = options.settings;
    this.assets = options.assets;
    this.createContext = options.createContext ?? defaultCreateContext;
    this.clock = options.clock ?? { nowMs: () => Date.now() };
    this.logger = options.logger;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get currentBgmTrack(): BgmTrack | null {
    return this.currentTrack;
  }

  get activeSfxCount(): number {
    return this.activeSfx.size;
  }

  getSettings(): AudioSettings {
    return this.settings;
  }

  getBgmOffsetSeconds(): number {
    if (!this.bgmSource || !this.context) {
      return this.bgmOffset;
    }
    return this.bgmOffset + (this.context.currentTime - this.bgmStartedAt);
  }

  unlock(): Promise<void> {
    if (this.unlocked) {
      return Promise.resolve();
    }
    if (!this.unlockPromise) {
      this.unlockPromise = this.performUnlock().finally(() => {
        this.unlockPromise = null;
      });
    }
    return this.unlockPromise;
  }

  private async performUnlock(): Promise<void> {
    let context: AudioContextLike | null | undefined;
    try {
      context = this.createContext();
    } catch (error) {
      this.logger?.warn('audio', 'CONTEXT_FAILED', String(error));
      return;
    }
    if (!context) {
      return;
    }

    let musicGain: GainNodeLike;
    let sfxGain: GainNodeLike;
    try {
      musicGain = context.createGain();
      musicGain.connect(context.destination);
      sfxGain = context.createGain();
      sfxGain.connect(context.destination);
    } catch (error) {
      this.logger?.warn('audio', 'GAIN_FAILED', String(error));
      return;
    }

    this.context = context;
    this.musicGain = musicGain;
    this.sfxGain = sfxGain;
    this.applyGains();

    try {
      await context.resume?.();
    } catch {
      // Context is already created; playback stays silent if resume fails.
    }

    for (const key of AUDIO_ASSET_KEYS) {
      const data = this.assets.get(key);
      if (!data) {
        continue;
      }
      try {
        this.buffers.set(key, await context.decodeAudioData(data));
      } catch (error) {
        this.logger?.warn('audio', 'DECODE_FAILED', String(error));
      }
    }

    this.unlocked = true;

    if (this.currentTrack && !this.bgmPaused && !this.bgmSource) {
      this.startBgm(this.currentTrack, this.bgmOffset);
    }
  }

  async setBgmTrack(track: BgmTrack | null): Promise<void> {
    if (track === this.currentTrack) {
      return;
    }
    this.stopSource();
    this.bgmPaused = false;
    this.bgmOffset = 0;
    this.currentTrack = track;
    if (track === null || !this.unlocked || !this.context) {
      return;
    }
    this.startBgm(track, 0);
  }

  playSfx(key: SfxKey | string): boolean {
    if (!this.unlocked || !this.context || !this.sfxGain) {
      return false;
    }
    if (!(SFX_KEYS as readonly string[]).includes(key)) {
      return false;
    }
    const sfxKey = key as SfxKey;
    const buffer = this.buffers.get(sfxKey);
    if (!buffer) {
      return false;
    }
    if (this.activeSfx.size >= MAX_CONCURRENT_SFX) {
      return false;
    }
    let collisionTime = 0;
    if (sfxKey === COLLISION_SFX_KEY) {
      collisionTime = this.clock.nowMs();
      if (
        this.lastCollisionMs !== null &&
        collisionTime - this.lastCollisionMs < COLLISION_THROTTLE_MS
      ) {
        return false;
      }
    }

    let source: AudioSourceLike | null = null;
    try {
      source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = false;
      source.connect(this.sfxGain);
      source.onended = () => {
        this.activeSfx.delete(source!);
      };
      this.activeSfx.add(source);
      source.start(this.context.currentTime);
    } catch (error) {
      if (source) {
        this.activeSfx.delete(source);
      }
      this.logger?.warn('audio', 'SFX_FAILED', String(error));
      return false;
    }

    if (sfxKey === COLLISION_SFX_KEY) {
      this.lastCollisionMs = collisionTime;
    }
    return true;
  }

  updateSettings(settings: AudioSettings): void {
    this.settings = settings;
    this.applyGains();
  }

  pauseBgm(): void {
    if (!this.bgmSource || !this.context) {
      return;
    }
    this.bgmOffset = this.getBgmOffsetSeconds();
    this.stopSource();
    this.bgmPaused = true;
  }

  async resumeBgm(): Promise<void> {
    if (!this.bgmPaused || !this.currentTrack || !this.unlocked || !this.context) {
      return;
    }
    this.bgmPaused = false;
    this.startBgm(this.currentTrack, this.bgmOffset);
  }

  stopBgm(): void {
    this.stopSource();
    this.bgmPaused = false;
    this.bgmOffset = 0;
  }

  dispose(): void {
    this.stopBgm();
    this.currentTrack = null;
    this.unlocked = false;
    this.activeSfx.clear();
    this.buffers.clear();
    const context = this.context;
    this.context = null;
    this.musicGain = null;
    this.sfxGain = null;
    try {
      const closing = context?.close?.();
      if (closing) {
        void closing.catch(() => {});
      }
    } catch {
      // Ignore close failures during disposal.
    }
  }

  private applyGains(): void {
    const gains = computeGains(this.settings);
    if (this.musicGain) {
      this.musicGain.gain.value = gains.musicGain;
    }
    if (this.sfxGain) {
      this.sfxGain.gain.value = gains.sfxGain;
    }
  }

  private startBgm(track: BgmTrack, offset: number): void {
    const context = this.context;
    const musicGain = this.musicGain;
    if (!context || !musicGain) {
      return;
    }
    const buffer = this.buffers.get(BGM_TRACK_ASSET_KEYS[track]);
    if (!buffer) {
      return;
    }

    let source: AudioSourceLike;
    try {
      source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(musicGain);
      source.start(context.currentTime, offset);
    } catch (error) {
      this.logger?.warn('audio', 'BGM_FAILED', String(error));
      return;
    }

    this.bgmSource = source;
    this.bgmStartedAt = context.currentTime;
    this.bgmOffset = offset;
    this.bgmPaused = false;
  }

  private stopSource(): void {
    if (!this.bgmSource) {
      return;
    }
    try {
      this.bgmSource.stop();
    } catch {
      // Ignore stop failures from an already ended source.
    }
    this.bgmSource = null;
  }
}
