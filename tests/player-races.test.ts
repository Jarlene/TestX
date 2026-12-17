// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { PlayerController } from '../src/domain/player';
import type { AudioDriver } from '../src/platform/media';
import { SynthDriver } from '../src/platform/media';
type Defer = { resolve: () => void; reject: (e: Error) => void };
function deferredPort(options: { wait: string[] }) {
  const waiting = new Map<string, Defer>(); const calls: unknown[][] = [];
  const make = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args]);
    const index = calls.filter(c => c[0] === name).length;
    if (!options.wait.includes(name)) return Promise.resolve(name === 'state' ? 'ready' : undefined);
    return new Promise((resolve, reject) => waiting.set(name + index, { resolve: () => resolve(undefined), reject }));
  };
  const port: AudioDriver & { waiting: Map<string, Defer> } = { waiting, calls, state: make('state'), play: make('play'), pause: make('pause'), setTime: make('setTime'), dispose: make('dispose'),
    setVolume: () => {}, setMuted: () => {}, cancel: () => {} };
  return port;
}
describe('新意图使旧意图失效', () => {
  it('切换成功后是独占的新曲目', async () => {
    const port = deferredPort({ wait: [] }); const player = new PlayerController(port);
    expect((await player.dispatch({ type: 'start', trackId: 'golden-hour' })).result).toBe('accepted');
    expect((await player.dispatch({ type: 'start', trackId: 'night-drive' })).result).toBe('accepted');
    expect(player.snapshot().trackId).toBe('night-drive');
});
  it('pause stays active until its own fence', async () => {
    const waiting: Defer[] = []; const port = deferredPort({ wait: [] });
    let pauses = 0; port.pause = () => { pauses++; return new Promise<void>(r => waiting.push({ resolve: () => r(undefined), reject: r })); };
    const player = new PlayerController(port); await player.dispatch({ type: 'start', trackId: 'golden-hour' });
    const pause = player.dispatch({ type: 'toggle' }); await vi.waitFor(() => expect(pauses).toBe(1));
    expect(waiting).toHaveLength(1); expect(player.snapshot().phase).toBe('stopping');
    const again = player.dispatch({ type: 'start', trackId: 'night-drive' });
    expect(port.calls.filter(c => c[0] === 'play')).toHaveLength(1);
    waiting[0]!.resolve();
    const ar = await again; const pr = await pause;
    expect(pr.result).toBe('rejected'); expect(ar.result).toBe('accepted');
    expect(port.calls.filter(c => c[0] === 'play')).toHaveLength(2);
    expect(pauses).toBe(1); expect(player.snapshot().phase).toBe('playing');
  });
  it('failed resource is cleared and retry works', async () => {
    const port = deferredPort({ wait: [] }); port.play = () => Promise.reject(new Error('resource failure'));
    const player = new PlayerController(port); const r = await player.dispatch({type:'start',trackId:'golden-hour'});
    expect(r.result).toBe('rejected');expect(player.snapshot().trackId).toBeNull();expect(r.projection.failedId).toBe('golden-hour');
    player.dispose();
  });
});
