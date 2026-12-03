// Tiny synthesized move sounds (no audio files needed).
let ctx: AudioContext | null = null;

function tone(freq: number, duration: number, gain: number, type: OscillatorType = 'triangle') {
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + duration);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  } catch {
    /* audio not available */
  }
}

export const sound = {
  move: () => tone(420, 0.08, 0.25),
  capture: () => { tone(300, 0.1, 0.3); tone(520, 0.06, 0.15, 'square'); },
  correct: () => { tone(660, 0.09, 0.12, 'sine'); setTimeout(() => tone(880, 0.12, 0.12, 'sine'), 80); },
  wrong: () => tone(160, 0.25, 0.2, 'sawtooth'),
};

export function playMoveSound(san: string) {
  if (san.includes('x')) sound.capture();
  else sound.move();
}
