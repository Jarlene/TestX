/**
 * Core layer domain types shared by the domain rules modules.
 */

export type { LevelId } from './levelOrder';

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type EntityId = string;

export type BirdTypeId = 'red' | 'chuck' | 'blues' | 'bomb';
export type PigTypeId = 'small' | 'big';
export type BlockMaterialId = 'glass' | 'wood' | 'stone';

export type BirdAbility = 'none' | 'sprint' | 'split' | 'explode';

export type TopState =
  | 'loading'
  | 'main_menu'
  | 'level_select'
  | 'playing'
  | 'paused'
  | 'level_complete'
  | 'level_failed'
  | 'settings'
  | 'help';

export type Phase = 'ready' | 'aiming' | 'flying' | 'settling';

export type BirdState = 'queued' | 'on_sling' | 'aiming' | 'flying' | 'spent';
export type PigState = 'alive' | 'defeated';
export type BlockState = 'intact' | 'damaged' | 'destroyed';

export type EntityCategory = 'bird' | 'pig' | 'block' | 'ground';
