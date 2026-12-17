import { createContext, useContext, useEffect, useRef } from 'react';
import type { PropsWithChildren } from 'react';
import { PlayerController, playerBoundary } from '../domain/player';
import type { PlayerIntent, PlayerProjection, PlayerReceipt } from '../domain/player';
import { PlayerReader } from '../domain/player/PlayerReader';
import { PlaybackCommands, PlaybackProjectionPort } from './commands';
import { createPlaybackRuntime, type PlaybackRuntime } from './playback';
import { CollectionController } from '../domain/collection';
import { SilentFallback, SynthDriver, type AudioDriver } from '../platform/media';
import type { PlayerEventPort } from '../contracts/events';

export type Session = { player: PlayerController; reader?: PlayerReader; collection: CollectionController };
// Test cleanup may call resetSessions between independent cases (never in app code).
const sessions = new Map<string, Session>();
export const resetSession = async (tab: string) => { sessions.get(tab)?.reader?.dispose(); sessions.delete(tab); await playerBoundary.release(tab); };
const storage = { read: () => window.localStorage.getItem('echo-music:v1'), write: (value: string) => {
  try { window.localStorage.setItem('echo-music:v1', value); return true; } catch { return false; }
} };

export interface PlaybackPort {
  release?(): Promise<void>;
  dispatch(intent: PlayerIntent): Promise<PlayerReceipt>;
  read(): ReturnType<PlaybackProjectionPort['read']>;
  projection(): PlayerProjection;
  events?: PlayerEventPort<PlayerReceipt>;
}
export interface Services extends PlaybackServices { release(): Promise<void>; collection: CollectionController; }
export const ServicesContext = createContext<Services | null>(null);
export const CollectionContext = createContext<CollectionController | null>(null);
export type PlaybackServices = { player: PlayerController; reader: PlayerReader; commands: PlaybackCommands; playback: PlaybackPort };
export const PlaybackContext = createContext<PlaybackServices | null>(null);
/** App-private mounting seam; not exported through the production barrel or public control API. */
let mountObserver: ((services: Services) => void) | null = null;
export function observeProviders(observer: ((services: Services) => void) | null) { mountObserver = observer; }
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('缺少音乐服务');
  return services;
}
export function useCollection(): CollectionController {
  const collection = useContext(CollectionContext);
  if (!collection) throw new Error('缺少音乐服务');
  return collection;
}
export function MusicProviders({ children }: PropsWithChildren) {
  const ref = useRef<{ services: Services; runtime: PlaybackRuntime; release(): Promise<void> }>(null);
  if (!ref.current) {
    const tab = window.name;
    const recycled = tab ? sessions.get(tab) : undefined;
    const synth = !!(window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    // Player ownership belongs to the tab host, not to a transient surface or a React layout effect.
    const freshCollection = new CollectionController(storage);
    const live: { player: PlayerController; collection: CollectionController } = recycled ? playerBoundary.get(tab, () => ({ player: recycled.player, driver: recycled.player.driver, collection: recycled.collection })) as { player: PlayerController; collection: CollectionController } :
      playerBoundary.get(tab, () => { const driver: AudioDriver = synth ? new SynthDriver() : new SilentFallback(); return { player: new PlayerController(driver), driver, collection: freshCollection }; }) as { player: PlayerController; collection: CollectionController };
    const collection = live.collection as CollectionController;
    const session: Session = { player: live.player, collection, ...(recycled ? { reader: recycled.reader } : {}) };
    if (tab) sessions.set(tab, session);
    const player = live.player;
    // Each mount owns its own reader, command sequence and public port. A
    // remount starts with no old receipts; the tab-scoped backend keeps its slot.
    const runtime = createPlaybackRuntime(player, () => playerBoundary.release(tab));
    session.reader = runtime.reader;
    const playback: PlaybackPort = { events: runtime.events, dispatch: (intent: PlayerIntent) => runtime.commands.dispatch(intent), read: runtime.events.read, projection: runtime.reader.snapshot };
    const services: Services = { player, reader: runtime.reader, commands: runtime.commands, playback, collection, release: runtime.release };
    ref.current = { services, runtime, release: runtime.release };
    mountObserver?.(services);
  }
  const current = ref.current;
  useEffect(() => {
    return () => { void current.release().catch(() => {}); };
  }, [current]);
  useEffect(() => {
    const runtime = current.runtime;
    const player = runtime.player;
    let timer: number | undefined;
    const stop = () => { if (timer !== undefined) { window.clearInterval(timer); timer = undefined; } };
    const sync = () => {
      if (runtime.reader.snapshot().phase === 'playing') {
        if (timer === undefined) {
          timer = window.setInterval(() => {
            const from = player.driver.transportPosition?.();
            player.elapsed(from !== undefined ? from : player.snapshot().position + .25);
          }, 250);
        }
      } else stop();
    };
    const unsubscribe = runtime.reader.subscribe(sync);
    sync();
    return () => { unsubscribe(); stop(); };
  }, [current]);
  return <ServicesContext.Provider value={current.services}><CollectionContext.Provider value={current.services.collection}>{children}</CollectionContext.Provider></ServicesContext.Provider>;
}
