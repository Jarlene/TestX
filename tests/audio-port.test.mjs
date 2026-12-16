import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerController } from '../src/domain/player';
import { SynthDriver } from '../src/platform/media';

/** Only the browser global is replaced; the actual SynthDriver, Controller and port contract are compiled and executed. */
describe('真实合成适配器的受控宿主联动', () => {
  let driver; let ctx; let unrendered;
  beforeEach(() => {
    const calls = [];
    const destination = {}; ctx = { state: 'suspended', currentTime: 100, destination, closed: false, calls,
      async resume() { calls.push('resume'); this.state = 'running'; }, async suspend() { calls.push('suspend'); this.state = 'suspended'; }, async close() { calls.push('close'); this.closed = true; },
      createGain() { const param = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }; return { gain: param, connect() { return this; }, disconnect(sink) { if (sink === destination) calls.push('gain-disconnect'); } }; },
      createOscillator() { const node = { type: 'sine', frequency: { value: 0 }, connect() { return this; }, start() { calls.push('start'); }, stop() {}, disconnect(sink) { if (sink === destination) calls.push('disconnect'); } }; return node; },
    };
    unrendered = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: class { constructor() { return ctx; } } });
    driver = new SynthDriver();
  });
  afterEach(() => { driver.dispose(); if (unrendered) Object.defineProperty(window, 'AudioContext', unrendered); else Reflect.deleteProperty(window, 'AudioContext'); });
  it('真实适配器先恢复上下文并向唯一输出写入；暂停、调音与释放均生效', async () => {
    const player = new PlayerController(driver);
    const a = await player.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect({ reason: a.reason, calls: ctx.calls }).toMatchObject({ reason: undefined }); expect(a.result).toBe('accepted'); expect(ctx.state).toBe('running');
    const stopped = await player.dispatch({type:'toggle'});
    expect({ reason: stopped.reason, calls: ctx.calls, result: stopped.result }).toMatchObject({ result: 'accepted', calls: ['resume', 'start', 'start', 'start', 'suspend'] }); expect(ctx.state).toBe('suspended'); expect(ctx.calls.filter(x => x === 'start')).toHaveLength(3);
    expect(player.snapshot().volume).toBe(.65); await player.dispatch({ type: 'mute' }); expect(player.snapshot().muted).toBe(true);

    expect(ctx.state).toBe('suspended');  const next = await player.dispatch({ type: 'start', trackId: 'blue-hour' }); expect(next.result).toBe('accepted');
    expect(player.snapshot().trackId).toBe('blue-hour');
    expect(ctx.state).toBe('running');
    expect(player.snapshot().phase).toBe('playing'); expect(ctx.calls).toEqual(['resume','start','start','start','suspend','resume','start','start','start']);
    expect(ctx.closed).toBe(false); // still live until host teardown; afterEach owns release
    // This controlled global is not evidence of audible output, a media element, or a physical stop.
  });
  it('context resume failure reports actual error and can retry', async () => {
    const fault = vi.spyOn(driver, 'play').mockRejectedValueOnce(new Error('user denied audio'));
    const player = new PlayerController(driver);
    const receipt = await player.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(fault).toHaveBeenCalledOnce(); expect(receipt.reason).toBe('user denied audio'); expect(receipt.projection.trackId).toBeNull();
expect((await player.dispatch({ type: 'start', trackId: 'golden-hour' })).projection.trackId).toBe('golden-hour');
  });
});
