import {z} from 'zod';
import {mapCueBodySchema, mapCueSchema} from './maps';
import {overlayCueBodySchema, overlayCueSchema} from './overlays';
import {CAPTION_SETS, CAPTION_STYLES, INTRO_STYLES, MOTIONS} from './types';

// Input format for the History composition. Most fields are optional; lib/metadata.ts resolves
// defaults, rotates caption sets, cycles motions and reads missing durations from the audio.
// Asset paths are relative to public/ (or http(s) URLs).

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, {message: 'must be a 6-digit hex colour like #d4a24e'});
const assetPath = z.string().min(1);
const imagePath = z
  .string()
  .refine((p) => /^https?:\/\//i.test(p) || /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i.test(p), {
    message: 'Image must be jpg, png, webp, gif, avif, bmp or svg (convert HEIC/TIFF to JPEG first)',
  });
const sec = z.number().min(0);
const unit = z.number().min(0).max(1);

const wordSchema = z.object({text: z.string(), startSec: sec, endSec: sec});

/**
 * Timing for a map or overlay placed INSIDE a segment (relative to that segment's start):
 * - atText: starts when this phrase is spoken (matched against the segment's words, case/punctuation-insensitive),
 *   shifted by offsetSec (negative = lead in early). Otherwise atSec (default 0).
 * - untilText: ends when this phrase finishes (its first occurrence still being spoken at or after the cue's start,
 *   never before the atText phrase; clamped to the segment's end). Otherwise durationInSeconds, otherwise the end of the segment.
 */
export const segmentCueTiming = {
  atSec: sec.optional(),
  atText: z.string().min(1).optional(),
  offsetSec: z.number().optional(),
  untilText: z.string().min(1).optional(),
  durationInSeconds: z.number().positive().optional(),
};
const segmentMapSchema = mapCueBodySchema.extend(segmentCueTiming);
const segmentOverlaySchema = z.intersection(z.object(segmentCueTiming), overlayCueBodySchema);
export type SegmentMapInput = z.infer<typeof segmentMapSchema>;
export type SegmentOverlayInput = z.infer<typeof segmentOverlaySchema>;

const segmentSchema = z
  .object({
    /** What was narrated (metadata only). */
    text: z.string().optional(),
    image: imagePath.nullable().optional(),
    audio: assetPath.nullable().optional(),
    words: z.array(wordSchema).optional(),
    /** Omit to use the audio length + padSeconds. */
    durationInSeconds: z.number().positive().optional(),
    padSeconds: sec.optional(),
    audioStartSec: sec.optional(),
    audioEndSec: sec.optional(),
    captionStyle: z.enum(CAPTION_STYLES).optional(),
    motion: z.enum(MOTIONS).optional(),
    nameLabel: z.string().optional(),
    /** Animated maps and documentary overlays timed against this segment (see segmentCueTiming). */
    maps: z.array(segmentMapSchema).optional(),
    overlays: z.array(segmentOverlaySchema).optional(),
  })
  .refine((s) => s.durationInSeconds !== undefined || !!s.audio, {
    message: 'a segment needs durationInSeconds or audio',
  })
  .refine((s) => s.audioEndSec === undefined || s.audioEndSec > (s.audioStartSec ?? 0), {
    message: 'audioEndSec must be after audioStartSec',
  });

const videoTrackSchema = z.object({
  startSec: sec,
  clips: z.array(z.object({src: assetPath, durationInSeconds: z.number().positive()})).min(1),
});

const partSchema = z.object({
  title: z.string().optional(),
  introStyle: z.enum(INTRO_STYLES).optional(),
  /** Default 3.2; 0 = no chapter card. */
  introDurationInSeconds: sec.optional(),
  accent: hex.optional(),
  segments: z.array(segmentSchema).min(1),
  videoTracks: z.array(videoTrackSchema).optional(),
});

const shotSchema = z.object({
  atSec: sec,
  durationInSeconds: z.number().positive(),
  src: assetPath,
  kind: z.enum(['image', 'video']),
  move: z
    .object({
      dir: z.enum(['push', 'pull', 'panLeft', 'panRight', 'hold']),
      zoom: z.number().optional(),
      focusX: unit.optional(),
      focusY: unit.optional(),
      pan: z.number().optional(),
      from: z.number().optional(),
      txFrom: z.number().optional(),
      ease: z.enum(['inOut', 'in', 'out', 'linear']).optional(),
    })
    .optional(),
  rate: z.number().positive().optional(),
  inset: z.object({w: z.number().positive()}).optional(),
  transitionIn: z.enum(['cut', 'dissolve', 'fadeBlack', 'fadeWhite']).optional(),
  transitionSec: sec.optional(),
  clipStartSec: sec.optional(),
  dim: unit.optional(),
  grade: z.object({sat: z.number().optional(), warm: z.number().optional(), gain: z.number().optional()}).optional(),
});

const sfxSchema = z.object({
  src: assetPath,
  atSec: sec,
  durationInSeconds: z.number().positive(),
  volume: unit.optional(),
  fadeInSec: sec.optional(),
  fadeOutSec: sec.optional(),
  loop: z.boolean().optional(),
  duck: z.boolean().optional(),
  name: z.string().optional(),
});

export const historyManifestSchema = z.object({
  title: z.string().optional(),
  format: z.enum(['landscape', 'portrait', 'square']).optional(),
  fps: z.number().int().min(1).max(60).optional(),
  theme: z
    .object({accent: hex.optional(), captionColor: hex.optional(), imageDim: unit.optional(), sepia: unit.optional(), grain: unit.optional(), vignette: unit.optional(), tone: unit.optional()})
    .optional(),
  /** Named set or list of styles that segments without their own captionStyle rotate through. */
  captionSet: z
    .union([z.enum(Object.keys(CAPTION_SETS) as [string, ...string[]]), z.array(z.enum(CAPTION_STYLES)).min(1)])
    .optional(),
  defaultCaptionStyle: z.enum(CAPTION_STYLES).optional(),
  defaultIntroStyle: z.enum(INTRO_STYLES).optional(),
  /** Silence after each segment when its duration comes from the audio. Default 0.35. */
  segmentPadSeconds: sec.optional(),
  music: assetPath.nullable().optional(),
  musicVolume: unit.optional(),
  duckMusic: z.boolean().optional(),
  sfx: z.array(sfxSchema).optional(),
  shots: z.array(shotSchema).optional(),
  /** Maps and overlays at absolute times (seconds from the start of the video). */
  maps: z.array(mapCueSchema).optional(),
  overlays: z.array(overlayCueSchema).optional(),
  parts: z.array(partSchema).min(1),
  chapterLabel: z.string().optional(),
  showChapterNumbers: z.boolean().optional(),
  /** null = no sound at part changes. Default: the bundled ding. */
  transitionSfx: assetPath.nullable().optional(),
  transitionSfxVolume: unit.optional(),
  transitionSfxDurationInSeconds: z.number().positive().optional(),
  transitionSfxLeadSeconds: sec.optional(),
  crossfadeSeconds: sec.optional(),
  ducking: z.object({floor: unit.optional(), attackSeconds: z.number().positive().optional(), releaseSeconds: z.number().positive().optional()}).optional(),
  outro: z.object({title: z.string(), subtitle: z.string().optional(), button: z.string().optional()}).nullable().optional(),
  outroDurationInSeconds: z.number().positive().optional(),
});

export const historyPropsSchema = z.object({manifest: historyManifestSchema});

export type HistoryManifestInput = z.infer<typeof historyManifestSchema>;
export type HistoryProps = z.infer<typeof historyPropsSchema>;
