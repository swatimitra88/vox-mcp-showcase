import {interpolate} from 'remotion';
import type {MotionPreset, Part, ResolvedManifest, Segment, Word} from './types';

export const secToFrames = (sec: number, fps: number): number => Math.round(sec * fps);

/**
 * interpolate() that never throws: Remotion requires a strictly increasing input range, which
 * fades built from user durations (0-length fade, cue shorter than its fades) can violate.
 * Duplicate stops are nudged apart; a degenerate range returns the last output value.
 */
export const safeInterpolate = (
  value: number,
  input: number[],
  output: number[],
  options: Parameters<typeof interpolate>[3] = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
): number => {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const x = xs.length ? Math.max(input[i], xs[xs.length - 1] + 1e-6) : input[i];
    xs.push(x);
    ys.push(output[i]);
  }
  if (xs.length < 2) return ys[0] ?? 0;
  return interpolate(value, xs, ys, options);
};

export type Block =
  | {kind: 'intro'; part: Part; start: number; duration: number; bgImage: string | null; bgMotion: MotionPreset}
  | {kind: 'segment'; part: Part; segment: Segment; seed: number; start: number; duration: number};

export type Timeline = {
  blocks: Block[];
  /** Total frames including the outro. */
  total: number;
  outroStart: number;
  outroDuration: number;
  /** Frame where each part's segments begin (after its intro), indexed by part position. */
  partSegmentStart: number[];
};

/**
 * Lay the manifest out in frames. Block boundaries are rounded from the CUMULATIVE time, not
 * per block, so a long film doesn't drift away from absolute-time cues (sfx, shots).
 */
export const buildTimeline = (m: ResolvedManifest): Timeline => {
  const {fps} = m;
  const blocks: Block[] = [];
  const partSegmentStart: number[] = [];
  let tSec = 0;
  let seed = 0;
  const push = (durSec: number, make: (start: number, duration: number) => Block | null) => {
    const start = secToFrames(tSec, fps);
    tSec += durSec;
    const duration = secToFrames(tSec, fps) - start;
    const block = duration > 0 ? make(start, duration) : null;
    if (block) blocks.push(block);
  };
  m.parts.forEach((part, pi) => {
    if (part.introDurationInSeconds > 0) {
      push(part.introDurationInSeconds, (start, duration) => ({
        kind: 'intro', part, start, duration, bgImage: part.segments[0]?.image ?? null,
        // A still first segment keeps its card still too, so the hand-off from card to segment doesn't jump.
        bgMotion: part.segments[0]?.motion === 'hold' ? 'hold' : 'zoomIn',
      }));
    }
    partSegmentStart[pi] = secToFrames(tSec, fps);
    for (const segment of part.segments) {
      push(segment.durationInSeconds, (start, duration) => ({kind: 'segment', part, segment, seed: seed++, start, duration}));
    }
  });
  const outroStart = secToFrames(tSec, fps);
  const outroDuration = m.outro ? secToFrames(tSec + m.outroDurationInSeconds, fps) - outroStart : 0;
  return {blocks, total: Math.max(outroStart + outroDuration, fps), outroStart, outroDuration, partSegmentStart};
};

/* ---- caption pagination (words are segment-relative seconds) ---- */

export type Page = {words: Word[]; startSec: number; endSec: number};

/**
 * Group words into caption pages of a few words, breaking early at sentence punctuation.
 * Each page holds until the next starts (no flicker while the narrator breathes); the last page
 * holds 30 s, so callers must render captions inside a Sequence bounded to the segment.
 */
export const paginate = (words: Word[], maxWords = 5): Page[] => {
  const pages: Page[] = [];
  let current: Word[] = [];
  const flush = () => {
    pages.push({words: current, startSec: current[0].startSec, endSec: current[current.length - 1].endSec});
    current = [];
  };
  for (const w of words) {
    current.push(w);
    const endsSentence = /[.!?:—]$/.test(w.text);
    if (current.length >= maxWords || (endsSentence && current.length >= 2)) flush();
  }
  if (current.length > 0) flush();
  for (let i = 0; i < pages.length - 1; i++) pages[i].endSec = pages[i + 1].startSec;
  if (pages.length > 0) pages[pages.length - 1].endSec += 30;
  return pages;
};

/** Lines for line-based styles (cinematic, slideUp). */
export const toLines = (words: Word[], maxWords = 7): Page[] => paginate(words, maxWords);

/** The page whose time range contains `sec`, or null between/outside pages. */
export const pageAt = (pages: Page[], sec: number): Page | null => {
  for (const p of pages) {
    if (sec >= p.startSec && sec < p.endSec + 0.01) return p;
  }
  return null;
};

export const romanNumeral = (n: number): string => {
  const table: Array<[number, string]> = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let result = '';
  let rest = n;
  for (const [value, glyph] of table) {
    while (rest >= value) {
      result += glyph;
      rest -= value;
    }
  }
  return result || 'I';
};

/** `${hex}${alpha}` with a valid 2-digit alpha (0-1). Accent colours are validated as #RRGGBB. */
export const withAlpha = (hex: string, alpha: number): string =>
  `${hex}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0')}`;
