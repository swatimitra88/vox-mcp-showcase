// Palette and timing for the mandala demo. Everything is derived from the frame number (no Math.random / Date).
import {Easing, interpolate} from 'remotion';

export const MANDALA_FPS = 30;
export const MANDALA_FRAMES = 450; // 15 s

export const COLORS = {
  gold: '#e0a63a',
  goldLight: '#f3d58a',
  goldPale: '#fff1c9',
  saffron: '#f4963a',
  vermilion: '#e2452b',
  amberDeep: '#b4561f',
  indigo: '#1c1448',
  indigoMid: '#0e0a2a',
  night: '#05040f',
} as const;

/** Drawing ease: slow start, long soft landing (like a hand finishing a stroke). */
export const EASE_DRAW = Easing.bezier(0.5, 0.05, 0.2, 1);
/** Un-draw ease: gentle start, quiet finish. */
export const EASE_UNDRAW = Easing.bezier(0.45, 0, 0.35, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);

/** 0 to 1 between start and start + dur, clamped and eased. */
export const ramp = (frame: number, start: number, dur: number, easing: (t: number) => number = EASE_IN_OUT): number =>
  interpolate(frame, [start, start + dur], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing});

/** interpolate with both ends clamped. */
export const interpolateClamped = (frame: number, input: number[], output: number[]): number =>
  interpolate(frame, input, output, {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

/** Smooth 0-1-0 window: rises over [a, a + rise], falls over [b, b + fall]. */
export const windowed = (frame: number, a: number, rise: number, b: number, fall: number): number =>
  ramp(frame, a, rise) * (1 - ramp(frame, b, fall));

/** Deterministic hash in [0, 1). */
export const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

/** One ring's life: when its outline draws in and when it leaves (frames). */
export type RingTiming = {in: number; inDur: number; out: number; outDur: number};

/** Outline progress for evolvePath: draws in, holds at 1, retracts back to its start. */
export const drawProgress = (frame: number, t: RingTiming): number =>
  ramp(frame, t.in, t.inDur, EASE_DRAW) * (1 - ramp(frame, t.out, t.outDur, EASE_UNDRAW));

/** Draw-in only (for rings that leave by fading rather than un-drawing). */
export const drawInProgress = (frame: number, t: RingTiming): number => ramp(frame, t.in, t.inDur, EASE_DRAW);

/** Exit of a ring that dissolves: 0 while present, 1 once gone (eased). */
export const exitProgress = (frame: number, t: RingTiming): number => ramp(frame, t.out, t.outDur, EASE_UNDRAW);

/** Soft fill: fades in after the outline completes, fades out as the ring starts to leave. */
export const fillProgress = (frame: number, t: RingTiming): number =>
  ramp(frame, t.in + t.inDur * 0.8, 28) * (1 - ramp(frame, t.out - 6, 20));

// Ring schedule, centre outwards. Drawing runs 1.2 s to 6.5 s, then the finished mandala is held.
const DRAW_STARTS = [36, 44, 52, 64, 72, 84, 92, 108, 116, 124, 130, 146, 152, 158];
const DRAW_DURS = [36, 30, 36, 28, 36, 28, 40, 28, 36, 28, 40, 28, 30, 36];
// Exit, outermost first, in four calm bands so only a few rings move at once (frames after OUT_FIRST).
// Circles and stars un-draw with evolvePath; petals and dots dissolve with a slight inward drift.
const OUT_FIRST = 346;
const OUT_OFFSETS = [46, 42, 34, 32, 28, 28, 18, 18, 14, 14, 4, 6, 2, 0];
const OUT_DUR = 26;

export const RING: RingTiming[] = DRAW_STARTS.map((start, i) => ({
  in: start,
  inDur: DRAW_DURS[i],
  out: OUT_FIRST + OUT_OFFSETS[i],
  outDur: OUT_DUR,
}));

export const RINGS = {
  shatkona: 0,
  circle112: 1,
  lotus12: 2,
  dots24: 3,
  star16: 4,
  circle222: 5,
  lotus8: 6,
  dots32: 7,
  wave32: 8,
  circle348: 9,
  outer16: 10,
  circle449: 11,
  dots48: 12,
  crown32: 13,
} as const;

// Centre: bindu bloom, release into the ring around Om, and the reverse at the end (loops to frame 0).
export const CENTER = {
  releaseStart: 20,
  releaseDur: 30,
  omIn: 26,
  omInDur: 32,
  omOut: 426,
  omOutDur: 16,
  gatherStart: 428,
  gatherDur: 16,
  binduBack: 430, // bindu re-forms 430-446 and rests at its frame-0 size for the loop
};

// 6.5-11.5 s: hold, breath, shimmer and the lotus-to-rays morph of the outer petals.
export const MIDDLE = {
  breathStart: 186,
  breathPeriod: 120, // 4 s, a calm breath
  breathEnd: 340,
  shimmerStart: 198,
  shimmerDur: 146,
  morphTo: 256,
  morphBack: 306,
  morphDur: 38,
};
