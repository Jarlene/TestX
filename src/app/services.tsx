import { createContext, useContext, useRef } from 'react';
import type { PropsWithChildren } from 'react';
import { PlayerController } from '../domain/player';
import { PlayerReader } from '../domain/player/PlayerReader';
import { PlaybackCommands } from './commands';
import { CollectionController } from '../domain/collection';
import { SilentFallback, SynthDriver, type AudioDriver } from '../platform/media';

export type Session = { driver: AudioDriver; player: PlayerController | null; reader?: PlayerReader };
// Test cleanup may call resetSessions between independent cases (never in app code).
let sessions = new Map<string, Session>();
export const resetSession = (tab: string) => { const session = sessions.get(tab); if (!session) return; session.player?.dispose(); sessions.delete(tab); };
const storage = { read: () => window.localStorage.getItem('echo-music:v1'), write: (value: string) => {
  try { window.localStorage.setItem('echo-music:v1', value); return true; } catch { return false; }
} };

export interface Services { player: PlayerController; reader: PlayerReader; commands: PlaybackCommands; collection: CollectionController; }
export const ServicesContext = createContext<Services | null>(null);
/** App-private mounting seam; not exported through the production barrel or public control API. */
let mountObserver: ((services: Services) => void) | null = null;
export function observeProviders(observer: ((services: Services) => void) | null) { mountObserver = observer; }
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('缺少音乐服务');
  return services;
}
export function MusicProviders({ children }: PropsWithChildren) {
  const ref = useRef<{ services: Services; unsubscribe: () => void }>(null);
  if (!ref.current) {
    const tab = window.name;
    const recycled = tab ? sessions.get(tab) : undefined;
    const synth = !!(window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    const owned = recycled?.player && (!recycled.reader || recycled.player.snapshot().phase === 'playing' || recycled.player.snapshot().phase === 'stopping' || recycled.player.snapshot().phase === 'checking') ? recycled : undefined;
    let session: Session = { driver: owned?.driver ?? (synth ? new SynthDriver() : new SilentFallback()), player: owned?.player ?? null };
    if (tab) sessions.set(tab, session);
    const player = session.player ?? (session.player = new PlayerController(session.driver));
    // Reader ownership follows this React mount; a remount starts with no old
    // receipts. The tab-scoped backend/controller retain their live slot.
    const reader = new PlayerReader(player.snapshot());
    const commands = new PlaybackCommands({ dispatch: (intent, before = reader.stateToken()) => reader.publish(before, player.dispatch(intent, before)) });
    session.reader = reader;
    const services = { player, reader, commands, collection: new CollectionController(storage) };
    const unsubscribe = player.subscribe(() => reader.preview(player.snapshot()));
    reader.preview(player.snapshot());
    ref.current = { services, unsubscribe }; mountObserver?.(services);
  }
  // Provider lifetime does not own command completion. PlayerController.dispose
  // is the explicit ownership boundary, invoked by host teardown.
  return <ServicesContext.Provider value={ref.current.services}>{children}</ServicesContext.Provider>;
}
