import { createContext, useContext, useEffect, useRef } from 'react';
import type { PropsWithChildren } from 'react';
import { PlayerController } from '../domain/player';
import { CollectionController } from '../domain/collection';
import { SilentDriver, SynthDriver, type AudioDriver } from '../platform/media';

const sessions = new Map<string, AudioDriver>();
const storage = { read: () => window.localStorage.getItem('echo-music:v1'), write: (value: string) => {
  try { window.localStorage.setItem('echo-music:v1', value); return true; } catch { return false; }
} };
export interface Services { player: PlayerController; collection: CollectionController; }
export const ServicesContext = createContext<Services | null>(null);
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('缺少音乐服务');
  return services;
}
export function MusicProviders({ children }: PropsWithChildren) {
  // Stable across rerenders; browsers join their tab-local session, JavaScript timers are separate.
  const ref = useRef<Services | null>(null);
  if (!ref.current) {
    const tab = window.name;
    let driver = tab ? sessions.get(tab) : undefined;
    const synth = !!(window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!driver) { driver = synth ? new SynthDriver() : new SilentDriver(); if (tab) sessions.set(tab, driver); }
    ref.current = { player: new PlayerController(driver), collection: new CollectionController(storage) };
  }
  useEffect(() => () => { ref.current?.player.dispose(); if (window.name) sessions.delete(window.name); }, []);
  return <ServicesContext.Provider value={ref.current}>{children}</ServicesContext.Provider>;
}
