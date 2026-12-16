import { afterEach, expect, it } from 'vitest';
import { PlayerController } from '../src/domain/player';
import { SynthDriver } from '../src/platform/media';

let restore;
afterEach(() => { restore?.(); restore = null; });

it('observed playback: previous output stops before next context resumes', async () => {
  const log = [];
  const contexts = [];
  const original = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    value: class {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      constructor() { this.label = `ctx${contexts.length}`; contexts.push(this); }
      async resume() { log.push(`${this.label}.resume`); await Promise.resolve(); this.state = 'running'; }
      async suspend() { log.push(`${this.label}.suspend`); await Promise.resolve(); this.state = 'suspended'; }
      async close() { log.push(`${this.label}.close`); this.state = 'closed'; }
      createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; } }; }
      createOscillator() {
        const label = this.label;
        return { frequency: { value: 0 }, connect() { return this; }, start() { log.push(`${label}.start`); }, stop() { log.push(`${label}.stop`); }, disconnect() {} };
      }
    },
  });
  restore = () => { if (original) Object.defineProperty(window, 'AudioContext', original); else Reflect.deleteProperty(window, 'AudioContext'); };
  const player = new PlayerController(new SynthDriver());
  expect((await player.dispatch({ type: 'start', trackId: 'golden-hour' })).result).toBe('accepted');
  expect(contexts).toHaveLength(1);
  expect(contexts[0].state).toBe('running');
  const second = await player.dispatch({ type: 'start', trackId: 'blue-hour' });
  console.log('OBSERVED_TRANSITION', JSON.stringify({ stages: contexts.map(c => c.state), log, second, snapshot: player.snapshot() }));
  expect(second.result).toBe('accepted');
  expect(contexts[0].state).toBe('suspended');
  expect(contexts).toHaveLength(1);
  expect(log.filter(entry => entry.endsWith('.resume'))).toHaveLength(1);
  player.dispose();
});
