/**
 * Application-layer domain events (design §3.7.3) and a weakly typed
 * dispatcher supporting subscription, cancellation and dispatch with
 * per-listener exception isolation.
 */

import type { LevelId } from '../core/levelOrder';
import type {
  BirdAbility,
  BirdTypeId,
  BlockMaterialId,
  BlockState,
  EntityCategory,
  Phase,
  PigState,
  PigTypeId,
  TopState,
  Vec2,
} from '../core/types';
import type { ResourceFailure, ResourceProgress } from '../platform/resources';
import type { SaveMode, Settings } from './GameSession';

export interface ContactActor {
  readonly entityId?: string;
  readonly category: EntityCategory;
}

export interface ContactStartEvent {
  readonly stepIndex: number;
  readonly substepIndex: number;
  readonly pairKey: string;
  readonly a: ContactActor;
  readonly b: ContactActor;
  readonly vRel: number;
  readonly normal: Vec2;
  readonly point: Vec2;
}

export interface ScoreDetails {
  readonly pigScore: number;
  readonly blockScore: number;
  readonly remainingBirdScore: number;
  readonly finalScore: number;
}

export type RoundSettlingStartedPayload = Record<string, never>;

export interface TutorialEventPayload {
  readonly kind: string;
  readonly birdType?: BirdTypeId;
}

export interface DomainEventMap {
  LoadingProgress: ResourceProgress;
  LoadingFailed: ResourceFailure;
  TopStateChanged: {
    readonly from: TopState;
    readonly to: TopState;
    readonly levelId?: LevelId;
  };
  PhaseChanged: {
    readonly from: Phase;
    readonly to: Phase;
  };
  BirdLoaded: {
    readonly birdId: string;
    readonly birdType: BirdTypeId;
    readonly queueRemaining: number;
  };
  BirdLaunched: {
    readonly birdId: string;
    readonly birdType: BirdTypeId;
    readonly speed: number;
    readonly direction: Vec2;
  };
  AbilityTriggered: {
    readonly birdId: string;
    readonly birdType: BirdTypeId;
    readonly ability: BirdAbility;
  };
  ContactDamageSettled: {
    readonly events: readonly ContactStartEvent[];
  };
  EntityDamaged: {
    readonly entityId: string;
    readonly kind: 'pig' | 'block';
    readonly hp: number;
    readonly maxHp: number;
    readonly state: PigState | BlockState;
  };
  EntityDestroyed: {
    readonly entityId: string;
    readonly material: BlockMaterialId;
  };
  EntityDefeated: {
    readonly entityId: string;
    readonly pigType: PigTypeId;
  };
  ScoreChanged: {
    readonly score: number;
    readonly breakdown: ScoreDetails;
  };
  BirdSpent: {
    readonly birdId: string;
    readonly reason: 'out_of_bounds' | 'quiet' | 'exploded';
  };
  RoundSettlingStarted: RoundSettlingStartedPayload;
  LevelCompleted: {
    readonly levelId: LevelId;
    readonly finalScore: number;
    readonly details: ScoreDetails;
    readonly stars: 1 | 2 | 3;
    readonly newRecord: boolean;
    readonly unlockedLevelId: LevelId;
  };
  LevelFailed: {
    readonly levelId: LevelId;
  };
  SettingsChanged: {
    readonly settings: Settings;
  };
  SaveStateChanged: {
    readonly mode: SaveMode;
    readonly readonly: boolean;
    readonly degraded: boolean;
  };
  NoticeRaised: {
    readonly key: string;
    readonly params?: Readonly<Record<string, string>>;
  };
  TutorialShown: TutorialEventPayload;
  TutorialSeen: TutorialEventPayload;
}

export const DOMAIN_EVENT_NAMES = [
  'LoadingProgress',
  'LoadingFailed',
  'TopStateChanged',
  'PhaseChanged',
  'BirdLoaded',
  'BirdLaunched',
  'AbilityTriggered',
  'ContactDamageSettled',
  'EntityDamaged',
  'EntityDestroyed',
  'EntityDefeated',
  'ScoreChanged',
  'BirdSpent',
  'RoundSettlingStarted',
  'LevelCompleted',
  'LevelFailed',
  'SettingsChanged',
  'SaveStateChanged',
  'NoticeRaised',
  'TutorialShown',
  'TutorialSeen',
] as const satisfies readonly (keyof DomainEventMap)[];

export type DomainEventName = keyof DomainEventMap;

export type EventListener<K extends DomainEventName> = (payload: DomainEventMap[K]) => void;

export class EventDispatcher {
  private readonly listeners = new Map<DomainEventName, EventListener<DomainEventName>[]>();

  subscribe<K extends DomainEventName>(name: K, listener: EventListener<K>): () => void {
    const bucket = this.listeners.get(name) ?? [];
    bucket.push(listener as EventListener<DomainEventName>);
    this.listeners.set(name, bucket);
    return () => {
      this.unsubscribe(name, listener);
    };
  }

  unsubscribe<K extends DomainEventName>(name: K, listener: EventListener<K>): boolean {
    const bucket = this.listeners.get(name);
    if (!bucket) return false;
    const index = bucket.indexOf(listener as EventListener<DomainEventName>);
    if (index === -1) return false;
    bucket.splice(index, 1);
    if (bucket.length === 0) this.listeners.delete(name);
    return true;
  }

  dispatch<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): void {
    const bucket = this.listeners.get(name);
    if (!bucket) return;
    for (const listener of [...bucket]) {
      try {
        (listener as EventListener<K>)(payload);
      } catch {
        // isolate individual listener failures
      }
    }
  }
}
