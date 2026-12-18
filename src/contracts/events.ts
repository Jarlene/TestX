/**
 * Independent public UI event contract. This module never imports domain
 * state, controllers, readers or storage: adapters, transports and tests can
 * consume it without depending on a concrete playback or collection backend.
 */

/** Playback vocabulary authored by UI controls. */
export type PlaybackUiIntent =
  | { readonly type: 'start'; readonly trackId: string }
  | { readonly type: 'toggle' }
  | { readonly type: 'seek'; readonly seconds: number }
  | { readonly type: 'volume'; readonly value: number }
  | { readonly type: 'mute' };

export type PlaybackUiPhase = 'idle' | 'checking' | 'playing' | 'stopping' | 'error' | 'exhausted';

/** Versioned read model shape a public playback consumer may render. */
export interface PlaybackUiProjection {
  readonly revision: number;
  readonly phase: PlaybackUiPhase;
  readonly trackId: string | null;
  readonly requestedId: string | null;
  readonly position: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly message: string;
  readonly failedId: string | null;
  readonly requestId: string;
  readonly actionId: string;
}

/** Versioned receipt shape; the adapter always hands back the domain's original object. */
export interface PlaybackUiReceipt {
  readonly actionId: string;
  readonly kind: 'player';
  readonly version: number;
  readonly result: 'accepted' | 'no-change' | 'rejected';
  readonly reason?: string;
  readonly projection: PlaybackUiProjection;
}

/** Collection vocabulary authored by UI controls. */
export type CollectionScope = 'favorites' | 'preferences' | 'both';

export type CollectionPreferenceValue =
  | { readonly volume: number }
  | { readonly soundEffect: 'loud' | 'subtle' }
  | { readonly reduceMotion: boolean };

export type CollectionIntent =
  | {
      readonly actionId: string;
      readonly kind: 'favorite' | 'unfavorite';
      readonly scope: 'favorites' | 'both';
      readonly expectedUserRevision: number;
      readonly targetId: string;
    }
  | {
      readonly actionId: string;
      readonly kind: 'setPreference';
      readonly scope: 'preferences' | 'both';
      readonly expectedUserRevision: number;
      readonly value: CollectionPreferenceValue;
    }
  | {
      readonly actionId: string;
      readonly kind: 'clearAll';
      readonly scope: CollectionScope;
      readonly expectedUserRevision: number;
    };

/** Versioned read model shape a public collection consumer may render. */
export interface CollectionUiState {
  readonly songs: readonly string[];
  readonly playlists: readonly string[];
  readonly albums: readonly string[];
  readonly artists: readonly string[];
  readonly preferences: {
    readonly volume: number;
    readonly soundEffect: 'loud' | 'subtle';
    readonly reduceMotion: boolean;
  };
  readonly revision: number;
  readonly status: 'ready' | 'unavailable';
  readonly message: string;
}

export interface CollectionUiReceipt {
  readonly actionId: string;
  readonly kind: 'collection';
  readonly domain: 'collection';
  readonly scope: CollectionScope;
  readonly version: number;
  readonly result: 'accepted' | 'no-change' | 'rejected';
  readonly reason?: string;
}

export type PlayerEvent =
  | { readonly type: 'player'; readonly intent: PlaybackUiIntent }
  | { readonly type: 'collection'; readonly intent: CollectionIntent }
  | { readonly type: 'read' }
  | { readonly type: 'release' };

export type EventEnvelope<E = PlayerEvent> = {
  readonly event: E;
  /** Per-channel sequence, independent of domain action ids. */
  readonly sequence: number;
  readonly scope: 'player' | 'collection';
  /** Channel correlation; defaults to a shared primary channel when omitted. */
  readonly channelId?: string;
  readonly requestId?: string;
};

/** The receipt is the domain's original object, not a UI acknowledgement. */
export type EventReturn<R, P = unknown> = {
  readonly actionId: string | null;
  readonly domain: 'player' | 'collection';
  /** Playback uses its domain scope; collection echoes the command's own scope. */
  readonly scope: 'player' | CollectionScope;
  readonly channelId?: string;
  readonly requestId?: string;
  readonly sequence?: number;
  readonly version: number;
  readonly result?: 'accepted' | 'no-change' | 'rejected';
  readonly reason?: string;
  readonly failedId?: string | null;
  readonly receipt?: R;
  readonly projection?: P;
};

export interface PlayerEventPort<R = PlaybackUiReceipt, P = PlaybackUiProjection> {
  send(envelope: EventEnvelope): Promise<EventReturn<R, P>>;
  read(): EventReturn<R, P>;
}

/** Structural seam consumed by a control adapter; no module-global binding. */
export interface PlaybackCommandChannel {
  send(intent: PlaybackUiIntent): Promise<{
    answer: EventReturn<PlaybackUiReceipt, PlaybackUiProjection>;
    sequence: number;
    requestId: string;
  }>;
}

export interface CollectionCommandChannel {
  send(intent: CollectionIntent): Promise<{
    answer: EventReturn<CollectionUiReceipt>;
    sequence: number;
    requestId: string;
  }>;
}

/** One channel owns its own monotone sequence; two consumers never share state. */
export class PlaybackEventChannel {
  private sequence = 0;
  readonly channelId: string;
  constructor(
    private readonly port: PlayerEventPort<PlaybackUiReceipt, PlaybackUiProjection>,
    channelId = 'primary',
  ) {
    if (!channelId) throw new Error('无效的公开事件通道');
    this.channelId = channelId;
  }
  async send(intent: PlaybackUiIntent) {
    if (!isPlaybackUiIntent(intent)) throw new Error('无效的公开播放意图');
    const sequence = ++this.sequence;
    const requestId = `${this.channelId}:${sequence}`;
    const envelope: EventEnvelope = {
      event: { type: 'player', intent }, scope: 'player', sequence, channelId: this.channelId, requestId,
    };
    const answer = await this.port.send(envelope);
    return { answer, sequence, requestId };
  }
  read() { return this.port.read(); }
}

export function isPlaybackUiIntent(value: unknown): value is PlaybackUiIntent {
  if (!value || typeof value !== 'object') return false;
  const intent = value as Record<string, unknown>;
  switch (intent.type) {
    case 'start': return typeof intent.trackId === 'string' && intent.trackId.length > 0;
    case 'toggle':
    case 'mute': return true;
    case 'seek': return typeof intent.seconds === 'number';
    case 'volume': return typeof intent.value === 'number';
    default: return false;
  }
}

export function isCollectionIntent(value: unknown): value is CollectionIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const intent = value as Record<string, unknown>;
  if (typeof intent.actionId !== 'string' || !intent.actionId) return false;
  if (typeof intent.expectedUserRevision !== 'number' || !Number.isSafeInteger(intent.expectedUserRevision) || intent.expectedUserRevision < 0) return false;
  if (typeof intent.scope !== 'string' || !intent.scope) return false;
  const keys = Object.keys(intent).filter(key => intent[key] !== undefined);
  switch (intent.kind) {
    case 'favorite':
    case 'unfavorite':
      return typeof intent.targetId === 'string' && intent.targetId.length > 0
        && keys.every(key => ['actionId', 'kind', 'scope', 'expectedUserRevision', 'targetId'].includes(key));
    case 'setPreference':
      return !!intent.value && typeof intent.value === 'object' && !Array.isArray(intent.value)
        && keys.every(key => ['actionId', 'kind', 'scope', 'expectedUserRevision', 'value'].includes(key));
    case 'clearAll':
      return keys.every(key => ['actionId', 'kind', 'scope', 'expectedUserRevision'].includes(key));
    default:
      return false;
  }
}

export function isCollectionPreferenceValue(value: unknown): value is CollectionPreferenceValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  const keys = Object.keys(entry).filter(key => entry[key] !== undefined);
  if (keys.length !== 1) return false;
  if (keys[0] === 'volume') return typeof entry.volume === 'number' && Number.isFinite(entry.volume) && entry.volume >= 0 && entry.volume <= 1;
  if (keys[0] === 'soundEffect') return entry.soundEffect === 'loud' || entry.soundEffect === 'subtle';
  if (keys[0] === 'reduceMotion') return typeof entry.reduceMotion === 'boolean';
  return false;
}

/** Check the public return envelope and hand back the domain's original receipt. */
export function validatePlaybackAnswer(
  answer: EventReturn<PlaybackUiReceipt, PlaybackUiProjection>,
  sequence: number,
  requestId?: string,
): PlaybackUiReceipt {
  if (!answer || answer.domain !== 'player' || answer.scope !== 'player' || answer.sequence !== sequence
    || (requestId !== undefined && answer.requestId !== requestId)
    || !answer.receipt || !answer.actionId || answer.actionId !== answer.receipt.actionId
    || answer.version !== answer.receipt.version
    || (answer.result !== undefined && answer.result !== answer.receipt.result)
    || (answer.reason !== undefined && answer.reason !== answer.receipt.reason)
    || answer.failedId !== answer.receipt.projection.failedId) {
    throw new Error('无效的公开事件回执');
  }
  const view = answer.projection;
  const receipt = answer.receipt.projection;
  if (view && (view.revision !== receipt.revision || view.phase !== receipt.phase
    || view.trackId !== receipt.trackId || view.failedId !== receipt.failedId
    || view.actionId !== receipt.actionId)) {
    throw new Error('无效的公开事件回执');
  }
  return answer.receipt;
}

/** Check a public collection answer pair and hand back the original receipt. */
export function validateCollectionAnswer(
  answer: EventReturn<CollectionUiReceipt>,
  sequence: number,
  requestId?: string,
): CollectionUiReceipt {
  if (!answer || answer.domain !== 'collection' || answer.sequence !== sequence
    || (requestId !== undefined && answer.requestId !== requestId)
    || !answer.receipt || !answer.actionId || answer.actionId !== answer.receipt.actionId
    || answer.receipt.domain !== 'collection' || answer.scope !== answer.receipt.scope
    || (answer.scope !== 'favorites' && answer.scope !== 'preferences' && answer.scope !== 'both')
    || answer.version !== answer.receipt.version
    || (answer.result !== undefined && answer.result !== answer.receipt.result)
    || (answer.reason !== undefined && answer.reason !== answer.receipt.reason)) {
    throw new Error('无效的公开收藏回执');
  }
  return answer.receipt;
}
