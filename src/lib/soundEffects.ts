/**
 * Lightweight zero-dependency Web Audio API game-show sound effects synthesizer.
 * Automatically resumes AudioContext on user interaction.
 */

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio(): void {
  getCtx();
}

function playTone(
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  options?: {
    type?: OscillatorType;
    gain?: number;
    endFreq?: number;
  }
): void {
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = options?.type ?? 'triangle';
  osc.frequency.setValueAtTime(freq, now);
  if (options?.endFreq) {
    osc.frequency.exponentialRampToValueAtTime(options.endFreq, now + durationSec);
  }

  const peak = options?.gain ?? 0.14;
  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.linearRampToValueAtTime(peak, now + 0.015);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Cheerful pop when a player joins the lobby. */
export function playJoinPop(enabled = true): void {
  if (!enabled) return;
  playTone(440, 0, 0.1, { type: 'sine', gain: 0.12, endFreq: 660 });
  playTone(660, 0.07, 0.14, { type: 'triangle', gain: 0.11, endFreq: 880 });
}

/** Upbeat 4-note game-show fanfare for starting a round. */
export function playRoundStart(enabled = true): void {
  if (!enabled) return;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  notes.forEach((n, i) => {
    playTone(n, i * 0.09, i === 3 ? 0.36 : 0.14, { type: 'triangle', gain: 0.15 });
  });
}

/** Punchy slam/pop when an answer card animates onto the stage. */
export function playRevealPop(enabled = true): void {
  if (!enabled) return;
  playTone(220, 0, 0.12, { type: 'sine', gain: 0.16, endFreq: 540 });
  playTone(540, 0.06, 0.16, { type: 'triangle', gain: 0.12 });
}

/** Cheeky two-note comedy zing when a Host Quip comeback triggers. */
export function playComebackSting(enabled = true): void {
  if (!enabled) return;
  playTone(587.33, 0, 0.1, { type: 'sawtooth', gain: 0.08 }); // D5
  playTone(880, 0.11, 0.24, { type: 'triangle', gain: 0.14 }); // A5
}

/** Crisp clock tick for the final 5 seconds of a timer. */
export function playTick(enabled = true, urgent = false): void {
  if (!enabled) return;
  playTone(urgent ? 980 : 720, 0, 0.06, { type: 'square', gain: urgent ? 0.08 : 0.05 });
}

/** Celebratory chord when voting results appear. */
export function playVoteResult(enabled = true): void {
  if (!enabled) return;
  [523.25, 659.25, 783.99].forEach((n, i) => {
    playTone(n, i * 0.05, 0.32, { type: 'triangle', gain: 0.12 });
  });
}

/** Huge celebratory arpeggio for a 100% SWEEP! */
export function playSweepFanfare(enabled = true): void {
  if (!enabled) return;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
  notes.forEach((n, i) => {
    playTone(n, i * 0.065, i === notes.length - 1 ? 0.55 : 0.18, {
      type: 'triangle',
      gain: 0.16,
    });
  });
}

/** Grand finale fanfare for crowning the Quip Night champion. */
export function playWinnerFanfare(enabled = true): void {
  if (!enabled) return;
  const melody: Array<[number, number, number]> = [
    [523.25, 0, 0.15],
    [523.25, 0.16, 0.12],
    [659.25, 0.3, 0.16],
    [783.99, 0.48, 0.18],
    [1046.5, 0.68, 0.6],
  ];
  melody.forEach(([freq, offset, dur]) => {
    playTone(freq, offset, dur, { type: 'triangle', gain: 0.17 });
    playTone(freq / 2, offset, dur, { type: 'sine', gain: 0.09 });
  });
}
