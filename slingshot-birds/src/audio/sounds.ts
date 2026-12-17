import type { BgmTrack, ReturnState } from '../core/stateMachine';
import type { TopState } from '../core/types';

export const SFX_KEYS = [
  'sfx.launch',
  'sfx.collision',
  'sfx.blockDestroy',
  'sfx.pigDefeat',
  'sfx.skill',
  'sfx.button',
  'sfx.result',
  'sfx.star',
] as const;

export type SfxKey = (typeof SFX_KEYS)[number];

export const BGM_KEYS = ['audio.bgm.menu', 'audio.bgm.level'] as const;

export type BgmAssetKey = (typeof BGM_KEYS)[number];

export const BGM_TRACK_ASSET_KEYS: Readonly<Record<BgmTrack, BgmAssetKey>> = {
  menu: 'audio.bgm.menu',
  level: 'audio.bgm.level',
};

export const AUDIO_ASSET_KEYS = [...BGM_KEYS, ...SFX_KEYS] as const;

export type AudioAssetKey = (typeof AUDIO_ASSET_KEYS)[number];

export const COLLISION_SFX_KEY: SfxKey = 'sfx.collision';
export const COLLISION_THROTTLE_MS = 50;
export const MAX_CONCURRENT_SFX = 8;

export interface BgmResolutionContext {
  readonly returnState?: ReturnState | null;
}

export function resolveBgmTrack(
  topState: TopState,
  context: BgmResolutionContext = {},
): BgmTrack | null {
  switch (topState) {
    case 'main_menu':
    case 'level_select':
      return 'menu';
    case 'settings':
    case 'help':
      return context.returnState === 'paused' ? null : 'menu';
    case 'playing':
    case 'level_complete':
    case 'level_failed':
      return 'level';
    case 'loading':
    case 'paused':
      return null;
  }
}
