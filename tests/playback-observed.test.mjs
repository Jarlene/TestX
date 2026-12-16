import { expect, it, vi } from 'vitest';
import { PlayerController } from '../src/domain/player';
import { SynthDriver } from '../src/platform/media';

it('observed playback: explicit teardown stops and disconnects nodes before suspend and release', async () => {
  const log = [];
  let host;
  const original = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  class ObservedContext {
    state = 'suspended'; currentTime = 2; destination = {};
    async resume() { log.push('resume'); this.state = 'running'; }
    async suspend() { log.push('suspend'); await Promise.resolve(); this.state = 'suspended'; }
    async close() { if (this.state !== 'closed') log.push('close'); this.state = 'closed'; }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; }, disconnect() { log.push('gain-disconnect'); return this; } }; }
    createOscillator() { return { type: 'sine', frequency: { value: 0 }, connect() { return this; }, start() { if (!this.running) log.push('start'); this.running = true; }, stop() { if (this.running) { this.running = false; log.push('stop'); } }, disconnect() { log.push('osc-disconnect'); return this; } }; }
  }
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: class extends ObservedContext { constructor() { super(); host = this; } } });
  try {
    const player = new PlayerController(new SynthDriver());
    expect((await player.dispatch({ type: 'start', trackId: 'golden-hour' })).result).toBe('accepted');
    expect(log.filter(x => x === 'resume')).toHaveLength(1);
    expect(log.filter(x => x === 'start')).toHaveLength(3);
    expect((await player.dispatch({ type: 'toggle' })).result).toBe('accepted');
    expect(log.filter(x => x === 'stop')).toHaveLength(3);
    expect(log.filter(x => x === 'osc-disconnect')).toHaveLength(3);
    expect(log.filter(x => x === 'gain-disconnect')).toHaveLength(3);
    expect(log.indexOf('suspend')).toBeGreaterThan(log.lastIndexOf('gain-disconnect'));
    player.dispose(); await vi.waitFor(() => expect(host.state).toBe('closed'));
    // A controlled browser host, not native output or a physical stop observation.
  } finally { if (original) Object.defineProperty(window, 'AudioContext', original); else Reflect.deleteProperty(window, 'AudioContext'); }
});
