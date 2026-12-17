import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  computeGains,
  type AudioGains,
  type AudioSettings,
} from '../../../src/core/settings';

function settingsOf(master: number, music: number, sfx: number, muted = false): AudioSettings {
  return { master, music, sfx, muted };
}

function expectGains(actual: AudioGains, expectedMusic: number, expectedSfx: number): void {
  expect(actual.musicGain).toBeCloseTo(expectedMusic, 10);
  expect(actual.sfxGain).toBeCloseTo(expectedSfx, 10);
}

describe('AC-20 / DR-06 computeGains 增益公式', () => {
  it('默认 80/60/80、未静音：musicGain=0.48、sfxGain=0.64', () => {
    const gains = computeGains(settingsOf(80, 60, 80));

    expect(gains.musicGain).toBeCloseTo(0.48, 10);
    expect(gains.sfxGain).toBeCloseTo(0.64, 10);
    expectGains(gains, 0.48, 0.64);
  });

  it('master=50、music=60、sfx=80：musicGain=0.3、sfxGain=0.4', () => {
    const gains = computeGains(settingsOf(50, 60, 80));

    expect(gains.musicGain).toBeCloseTo(0.3, 10);
    expect(gains.sfxGain).toBeCloseTo(0.4, 10);
    expectGains(gains, 0.3, 0.4);
  });

  it('满足公式 musicGain=(master/100)*(music/100)、sfxGain=(master/100)*(sfx/100)', () => {
    const cases: readonly AudioSettings[] = [
      settingsOf(0, 0, 0),
      settingsOf(100, 100, 100),
      settingsOf(33, 33, 77),
      settingsOf(25, 40, 90),
      settingsOf(100, 0, 100),
      settingsOf(75, 20, 60),
    ];

    for (const settings of cases) {
      const gains = computeGains(settings);
      const expectedMusic = (settings.master / 100) * (settings.music / 100);
      const expectedSfx = (settings.master / 100) * (settings.sfx / 100);
      expectGains(gains, expectedMusic, expectedSfx);
    }
  });

  it('边界音量：master=100、music=100 得 1，master=100、sfx=0 得 0', () => {
    expectGains(computeGains(settingsOf(100, 100, 100)), 1, 1);
    expectGains(computeGains(settingsOf(100, 0, 0)), 0, 0);
    expectGains(computeGains(settingsOf(0, 100, 100)), 0, 0);
  });

  it('muted===true 时无论音量多少都返回 {musicGain:0, sfxGain:0}', () => {
    expect(computeGains(settingsOf(80, 60, 80, true))).toEqual({ musicGain: 0, sfxGain: 0 });
    expect(computeGains(settingsOf(100, 100, 100, true))).toEqual({ musicGain: 0, sfxGain: 0 });
    expect(computeGains(settingsOf(0, 0, 0, true))).toEqual({ musicGain: 0, sfxGain: 0 });
    expect(computeGains(settingsOf(50, 60, 80, true)).musicGain).toBe(0);
    expect(computeGains(settingsOf(50, 60, 80, true)).sfxGain).toBe(0);
  });

  it('muted===false 时按公式计算，不受静音分支影响', () => {
    expectGains(computeGains(settingsOf(80, 60, 80, false)), 0.48, 0.64);
    expectGains(computeGains(settingsOf(50, 60, 80, false)), 0.3, 0.4);
  });

  it('静音调用不修改输入 settings，结果不是入参引用', () => {
    const muted = settingsOf(80, 60, 80, true);
    const snapshot = { ...muted };
    const gains = computeGains(muted);

    expect(gains).toEqual({ musicGain: 0, sfxGain: 0 });
    expect(muted).toEqual(snapshot);
    expect(muted).toEqual({ master: 80, music: 60, sfx: 80, muted: true });
    expect(gains).not.toBe(muted);
  });

  it('冻结的 settings 入参调用无异常且不被修改', () => {
    const frozenMuted: AudioSettings = Object.freeze({
      master: 80,
      music: 60,
      sfx: 80,
      muted: true,
    });
    const frozenActive: AudioSettings = Object.freeze({
      master: 50,
      music: 60,
      sfx: 80,
      muted: false,
    });

    expect(() => computeGains(frozenMuted)).not.toThrow();
    expect(() => computeGains(frozenActive)).not.toThrow();

    expect(computeGains(frozenMuted)).toEqual({ musicGain: 0, sfxGain: 0 });
    expectGains(computeGains(frozenActive), 0.3, 0.4);
    expect(frozenMuted).toEqual({ master: 80, music: 60, sfx: 80, muted: true });
    expect(frozenActive).toEqual({ master: 50, music: 60, sfx: 80, muted: false });
  });
});

describe('AC-20 / DR-06 clampVolume 音量取整与钳制', () => {
  it('非有限值返回 defaultValue', () => {
    expect(clampVolume(Number.NaN, 75)).toBe(75);
    expect(clampVolume(Number.POSITIVE_INFINITY, 75)).toBe(75);
    expect(clampVolume(Number.NEGATIVE_INFINITY, 75)).toBe(75);
    expect(clampVolume(Number.NaN, 0)).toBe(0);
    expect(clampVolume(Number.POSITIVE_INFINITY, 100)).toBe(100);
    expect(clampVolume(Number.NEGATIVE_INFINITY, 50)).toBe(50);
  });

  it('先 Math.round(v/10)*10 四舍五入到十位：35→40、53→50', () => {
    expect(clampVolume(35, 50)).toBe(40);
    expect(clampVolume(53, 50)).toBe(50);
  });

  it('结果钳制在 [0,100]：150→100、-5→0', () => {
    expect(clampVolume(150, 50)).toBe(100);
    expect(clampVolume(-5, 50)).toBe(0);
    expect(clampVolume(1000, 50)).toBe(100);
    expect(clampVolume(-999, 50)).toBe(0);
  });

  it('边界值与十位步长：0→0、100→100、4→0、5→10、104→100、105→100', () => {
    expect(clampVolume(0, 50)).toBe(0);
    expect(clampVolume(100, 50)).toBe(100);
    expect(clampVolume(4, 50)).toBe(0);
    expect(clampVolume(5, 50)).toBe(10);
    expect(clampVolume(104, 50)).toBe(100);
    expect(clampVolume(105, 50)).toBe(100);
  });

  it('任意有限输入的结果始终为 [0,100] 内的 10 的倍数', () => {
    const values = [-100, -11, -6, -5, 0, 1, 9, 10, 15, 25, 49, 55, 99, 109, 250];

    for (const value of values) {
      const result = clampVolume(value, 42);
      expect(result).toBeGreaterThanOrEqual(0);
      expect(result).toBeLessThanOrEqual(100);
      expect(result % 10).toBe(0);
    }
  });

  it('取整后再钳制：例如 150 取整为 150 后钳制为 100，-6 取整为 -10 后钳制为 0', () => {
    expect(clampVolume(144, 50)).toBe(100);
    expect(clampVolume(145, 50)).toBe(100);
    expect(clampVolume(-4, 50)).toBe(0);
    expect(clampVolume(-6, 50)).toBe(0);
  });
});
