import { createContext, useContext, useEffect, useRef } from 'react';
import type { PropsWithChildren } from 'react';
import { PlayerController, playerBoundary } from '../domain/player';
import { PlayerReader } from '../domain/player/PlayerReader';
import { PlaybackCommands, PlaybackProjectionPort } from './commands';
import { CollectionController } from '../domain/collection';
import { SilentFallback, SynthDriver, type AudioDriver } from '../platform/media';
import type { PlayerIntent } from '../domain/player';
import { bindPlaybackEvents, type PlayerEventPort } from '../contracts/events';
import type { PlayerReceipt } from '../domain/player';

export type Session = { player: PlayerController; reader?: PlayerReader; collection: CollectionController };
// Test cleanup may call resetSessions between independent cases (never in app code).
const sessions = new Map<string, Session>();
export const resetSession = async (tab: string) => { sessions.get(tab)?.reader?.dispose(); sessions.delete(tab); await playerBoundary.release(tab); };
const storage = { read: () => window.localStorage.getItem('echo-music:v1'), write: (value: string) => {
  try { window.localStorage.setItem('echo-music:v1', value); return true; } catch { return false; }
} };

export interface PlaybackPort { release?(): Promise<void>; dispatch(intent: PlayerIntent): Promise<import('../domain/player').PlayerReceipt>; read(): ReturnType<PlaybackProjectionPort['read']>; projection(): ReturnType<PlayerReader['snapshot']>; collectionState?(): ReturnType<CollectionController['snapshot']>;
  events?: import('../contracts/events').PlayerEventPort<import('../domain/player').PlayerReceipt>; }
export interface Services extends PlaybackServices { release(): Promise<void>; collection: CollectionController; }
export const ServicesContext = createContext<Services | null>(null);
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
export function PlaybackEventHost({ port, children }: PropsWithChildren<{ port: PlayerEventPort<PlayerReceipt> }>) {
  useEffect(() => {
    const unbind = bindPlaybackEvents(port);
    return () => { unbind(); };
  }, [port]);
  return children;
}
export function MusicProviders({ children }: PropsWithChildren) {
  const ref = useRef<{ services: Services; unsubscribe: () => void; release(): Promise<void>; events: PlayerEventPort<PlayerReceipt> }>(null);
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
    // Reader ownership follows this React mount; a remount starts with no old
    // receipts. The tab-scoped backend/controller retain their live slot.
    const reader = new PlayerReader(player.snapshot());
    const port = new PlaybackProjectionPort(player, reader);
    const commands = new PlaybackCommands(port);
    const events: PlayerEventPort<PlayerReceipt> = port;
    const playback: PlaybackPort = { events, dispatch: (intent: PlayerIntent) => commands.dispatch(intent), read: events.read, projection: reader.snapshot };
    session.reader = reader;
    const unsubscribe = player.subscribe(() => reader.preview(player.snapshot()));
    const release = async () => { reader.dispose(); unsubscribe(); sessions.get(tab)?.reader?.dispose(); sessions.delete(tab); await playerBoundary.release(tab); };

    reader.preview(player.snapshot());
    const services: Services = { player, reader, commands, playback, collection, release };
    ref.current = { services, release, unsubscribe, events };
    mountObserver?.(services);
  }
  useEffect(() => {
    const current = ref.current;
    return () => { void current?.release().catch(() => {}); };
  }, []);
  return <ServicesContext.Provider value={ref.current.services}><PlaybackEventHost port={ref.current.events}>{children}</PlaybackEventHost></ServicesContext.Provider>;
}
