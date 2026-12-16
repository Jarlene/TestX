export class GameAudio {
  constructor() { this.ctx = null; this.music = null; }

  unlock() {
    if (this.ctx) return;
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (Context) this.ctx = new Context();
  }

  tone(frequency, duration, type = 'triangle', gain = 0.06, offset = 0) {
    if (!this.ctx) return;
    const start = this.ctx.currentTime + offset;
    const oscillator = this.ctx.createOscillator();
    const level = this.ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    level.gain.setValueAtTime(0.0001, start);
    level.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    level.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(level).connect(this.ctx.destination);
    oscillator.start(start); oscillator.stop(start + duration + 0.03);
  }

  play(name) {
    const cues = {
      jump: [[380, .08], [570, .08]], coin: [[880, .06], [1320, .13]], stomp: [[260, .07], [150, .11]],
      hurt: [[240, .12], [130, .18]], clear: [[523, .10], [659, .10], [784, .10], [1046, .25]],
      start: [[330, .09], [440, .13]], checkpoint: [[660, .07], [990, .12]], failed: [[330, .12], [220, .15], [165, .25]],
    };
    if (!this.ctx || !cues[name]) return;
    let offset = 0;
    for (const [frequency, duration] of cues[name]) {
      this.tone(frequency, duration, name === 'hurt' || name === 'failed' ? 'sawtooth' : 'triangle', 0.045, offset);
      offset += duration * .65;
    }
  }

  setMusic(active, mode) {
    if (!active || !this.ctx) {
      if (this.music) { clearInterval(this.music); this.music = null; }
      return;
    }
    if (this.music) return;
    const notes = mode === 'night' ? [220, 261, 330, 293] : mode === 'sunset' ? [262, 330, 392, 330] : [330, 392, 494, 392];
    let cursor = 0;
    this.music = setInterval(() => {
      if (!this.ctx) return;
      this.tone(notes[cursor % notes.length], .19, 'sine', .012);
      if (cursor % 4 === 0) this.tone(notes[0] / 2, .35, 'sine', .016);
      cursor++;
    }, 320);
  }
}
